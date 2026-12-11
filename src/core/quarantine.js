// =============================================================
// QUARANTINE — Source classification
// Detects non-SQL / unmappable sources and blocks them from
// Bronze DDL generation to prevent invalid SQL output.
// Platform-agnostic.
// =============================================================

function isExcelSource(rawText) {
  if (!rawText) return false;
  if (/`[^`]+\$`/.test(rawText)) return true;
  if (/\.(xlsx|xls|xlsm|xlsb)/i.test(rawText)) return true;
  return false;
}

function isEmptySource(src) {
  const hasQuery  = src.rawQuery && src.rawQuery.toLowerCase().includes('select');
  const hasTables = src.tables && src.tables.length > 0;
  const hasFields = src.fields && src.fields.length > 0;
  // SAP connector sources have no rawQuery but do have a primaryTable — not empty
  const hasPrimaryTable = src.primaryTable && !src.primaryTable.startsWith('source_');
  return !hasQuery && !hasTables && !hasFields && !hasPrimaryTable;
}

function classifySource(src) {
  if (isExcelSource(src.rawText || src.rawQuery || '')) {
    return { type: 'quarantine', reason: 'Excel source — cannot auto-generate Bronze DDL. Map manually.' };
  }
  if (isEmptySource(src)) {
    return { type: 'quarantine', reason: 'No SQL query or table reference found — source may be a flat file or unsupported connector.' };
  }
  return { type: 'sql', reason: '' };
}

// =============================================================
// REVIEW LIST — Alteryx tools the page does not convert to SQL
// Every tool in a workflow ends up in exactly one place: converted
// (sources, joins, formulas, filters, selects, unions, summarizes) or
// on this list with a reason. Nothing is dropped without a note.
//
// impact: 'review' = changes results; finish by hand or with the LLM assist
//         'manual' = no SQL equivalent (APIs, scripts, email, app prompts)
//         'skip'   = no effect on the target tables
// =============================================================
const TOOL_REVIEW_RULES = [
  // pattern on the Plugin attribute, impact, label, what to do
  [/MultiRowFormula/,       'review', 'Multi-Row Formula', 'Reads values from other rows. Rewrite with LAG/LEAD window functions.'],
  [/MultiFieldFormula/,     'review', 'Multi-Field Formula', 'Applies one expression to many columns. Check the generated column list.'],
  [/CrossTab/,              'review', 'Cross Tab', 'Pivot. Rewrite with PIVOT or SUM(CASE WHEN ...).'],
  [/Transpose/,             'review', 'Transpose', 'Unpivot. Rewrite with UNPIVOT or stack().'],
  [/\.Unique\./,            'review', 'Unique', 'Dedupe. Rewrite with QUALIFY ROW_NUMBER() OVER (PARTITION BY ...) = 1.'],
  [/JoinMultiple/,          'review', 'Join Multiple', 'Multi-way join on record position or keys. Check the join keys in Silver.'],
  [/AppendFields/,          'review', 'Append Fields', 'Cartesian append. Rewrite as CROSS JOIN.'],
  [/GenerateRows/,          'review', 'Generate Rows', 'Row generator. Rewrite with sequence() and explode(), or a date dimension.'],
  [/\.DateTime\./,          'review', 'DateTime', 'Converts a string to a date in a new column. Add TO_DATE/TO_TIMESTAMP with the right format.'],
  [/RecordID/,              'review', 'Record ID', 'Row number. Rewrite with ROW_NUMBER() OVER (ORDER BY ...).'],
  [/TextInput/,             'review', 'Text Input', 'Static lookup data typed into the workflow. Load it as a seed table.'],
  [/RegEx/,                 'review', 'RegEx', 'Regex parse or replace. Rewrite with REGEXP_EXTRACT / REGEXP_REPLACE.'],
  [/TextToColumns/,         'review', 'Text to Columns', 'Split a column. Rewrite with SPLIT() or explode().'],
  [/\.Sample\./,            'review', 'Sample', 'First/last N rows or every Nth row. Rewrite with ROW_NUMBER() and a filter.'],
  [/Tile/,                  'review', 'Tile', 'Buckets rows. Rewrite with NTILE() or CASE ranges.'],
  [/FindReplace/,           'review', 'Find Replace', 'Lookup-based replace. Rewrite as a join to the lookup table.'],
  [/Dynamic(Rename|Select|Replace|Input)/, 'review', 'Dynamic tool', 'Column names or inputs decided at run time. Needs a person to pin down the final columns.'],
  [/FuzzyMatch|MakeGroup/,  'review', 'Fuzzy Match', 'Fuzzy matching. Rewrite with a similarity function or an ML matching step.'],
  [/XMLParse|JSONParse/,    'review', 'Parse (JSON/XML)', 'Parse nested text. Rewrite with from_json / xpath functions.'],
  [/Download|RunCommand|JupyterCode|Python|\.R\.|RTool/, 'manual', 'API or script', 'Calls an API or runs code. Move to a Lakeflow job, notebook, or connector; no SQL equivalent.'],
  [/Email|ComposerTable|Render|Report|Layout/, 'manual', 'Report or email', 'Formatted report or email. Rebuild in AI/BI dashboards or a job notification.'],
  [/Questions\.|\.Action\.|\.Condition\.|ControlParam|MacroInput|MacroOutput|\.Detour/, 'manual', 'App or macro interface', 'User prompts and macro plumbing. Becomes job parameters or SQL variables.'],
  [/Spatial|Geocod|CASS|TradeArea|Distance|CreatePoints/, 'manual', 'Spatial or address tool', 'Spatial and address tools. Use Databricks spatial SQL (ST_ functions) or a partner service.'],
  [/Predictive|Regression|Score|Forest|Boost|Cluster/, 'manual', 'Predictive tool', 'Model training or scoring. Move to MLflow and a model serving endpoint.'],
  [/Tableau|PowerBI|Publish/,                      'skip', 'BI publish', 'Reporting output. Point the BI tool at the Gold tables.'],
  [/DbFileOutput|OutputData|Output/,               'skip', 'Output', 'Replaced by the Bronze/Silver/Gold target tables.'],
  [/SAPLogon/,                                     'skip', 'SAP logon', 'Connection setup for SAP inputs. Handled by the source connection.'],
  [/Browse|ToolContainer|TextBox|Comment|BlockUntilDone|AutoField|\.Sort\.|Message|Test/, 'skip', 'No effect on tables', 'Viewer, layout, ordering, or type tidy-up. Nothing to migrate.'],
];

function classifyUnconvertedTool(plugin) {
  for (const [re, impact, label, action] of TOOL_REVIEW_RULES) {
    if (re.test(plugin)) return { impact, label, action, known: true };
  }
  const short = plugin.split('.').filter(Boolean).slice(-2, -1)[0] || plugin;
  return { impact: 'review', label: short || 'Unknown tool', action: 'Not recognized. Check what it does before relying on the SQL.', known: false };
}

// One flat list across all loaded workflows and macros
function collectReviewItems(state) {
  const items = [];
  [...Object.values(state.workflows || {}), ...Object.values(state.macros || {})].forEach(wf => {
    (wf.reviewItems || []).forEach(it => items.push({ ...it, workflow: wf.name }));
  });
  return items;
}

// Grouped by tool for the Export tab: [{ label, impact, action, count, workflows[] }]
function summarizeReviewItems(items) {
  const groups = {};
  items.forEach(it => {
    const g = groups[it.label] || (groups[it.label] = { label: it.label, impact: it.impact, action: it.action, count: 0, workflows: new Set() });
    g.count++; g.workflows.add(it.workflow);
  });
  const order = { review: 0, manual: 1, skip: 2 };
  return Object.values(groups)
    .map(g => ({ ...g, workflows: [...g.workflows] }))
    .sort((a, b) => order[a.impact] - order[b.impact] || b.count - a.count);
}

// REVIEW.md for the ZIP. Written for a person, and laid out so it can be handed
// to an LLM along with the SQL to finish the open items.
function reviewMarkdown(state, cfg) {
  const items = collectReviewItems(state);
  const open  = items.filter(i => i.impact !== 'skip');
  const label = { review: 'Changes results', manual: 'No SQL equivalent', skip: 'Safe to skip' };
  const out = [];
  out.push(`# Migration review list: ${cfg.clientName || 'client'}`);
  out.push('');
  out.push(`Generated ${new Date().toISOString().split('T')[0]} by the Alteryx migration accelerator. Everything not listed here was converted to SQL by fixed rules.`);
  out.push('');
  out.push(`- Open items: ${open.length} (${items.filter(i => i.impact === 'review').length} change results, ${items.filter(i => i.impact === 'manual').length} have no SQL equivalent)`);
  out.push(`- Skipped on purpose: ${items.length - open.length}`);
  out.push('- Also search the SQL for "REVIEW:" comments: formulas with a function that has no fixed rule.');
  out.push('');
  out.push('Tool settings below come straight from the workflow files and can include connection strings, file paths, or API keys. Check them before sharing this file.');
  out.push('');
  out.push('## Summary');
  out.push('');
  out.push('| Tool | Impact | Count | What to do |');
  out.push('|---|---|---|---|');
  summarizeReviewItems(items).forEach(g => out.push(`| ${g.label} | ${label[g.impact]} | ${g.count} | ${g.action} |`));
  out.push('');
  out.push('## Open items by workflow');
  const byWf = {};
  open.forEach(i => (byWf[i.workflow] = byWf[i.workflow] || []).push(i));
  Object.entries(byWf).forEach(([wf, list]) => {
    out.push('');
    out.push(`### ${wf}`);
    list.forEach(i => {
      out.push('');
      out.push(`- **Tool ${i.toolId}: ${i.label}** (${label[i.impact]}). ${i.action}${i.detail ? ` ${i.detail}` : ''}`);
      if (i.config) { out.push(''); out.push('  ```xml'); out.push('  ' + i.config.replace(/\n/g, '\n  ')); out.push('  ```'); }
    });
  });
  return out.join('\n') + '\n';
}
