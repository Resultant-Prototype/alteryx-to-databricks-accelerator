// =============================================================
// METRIC VIEW GENERATOR — Unity Catalog metric views (Databricks)
// One metric view per Gold entity. Source = the Silver table
// (current SCD rows), dimensions = the Alteryx Summarize group-by
// fields, measures = the Summarize metrics. Genie and Databricks
// SQL/dashboards resolve KPIs from these certified definitions
// before falling back to column comments.
//
// Ratio KPIs: when a Summarize metric aggregates a Formula field
// shaped like [A] / [B] (per cap, average ticket price, fill rate),
// the measure is written as SUM(A) / SUM(B). That is the correct
// rollup at any grain; averaging the row-level ratio is not.
//
// Syntax: CREATE OR REPLACE VIEW ... WITH METRICS LANGUAGE YAML,
// YAML version 1.1 (comment, display_name, synonyms supported).
// =============================================================

const METRIC_VIEW_YAML_VERSION = '1.1';

// YAML double-quoted scalar (JSON strings are valid YAML)
function yamlStr(s) { return JSON.stringify(String(s == null ? '' : s)); }

// Display label: SAP codes get the short glossary label (WERKS -> Plant code), others are humanized
function displayLabel(name) {
  const sap = lookupSapField(name);
  if (sap) return sap.replace(/^SAP[^:]*:\s*/, '').split(/\s[(—]|,| of /)[0].trim();
  return humanizeName(name);
}

function humanizeName(name) {
  const s = String(name || '').replace(/[_\s]+/g, ' ').trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Find a [A] / [B] formula that produces this field, if any
function findRatioFormula(workflow, fieldName) {
  const f = (workflow.formulas || []).find(x => x.field && x.field.toUpperCase() === String(fieldName).toUpperCase());
  if (!f || !f.expression) return null;
  const m = f.expression.match(/^\s*\[([^\]]+)\]\s*\/\s*\[([^\]]+)\]\s*$/);
  return m ? { numerator: m[1], denominator: m[2] } : null;
}

function metricViewMeasure(metric, workflow, sql) {
  const q     = name => forceQuoteField(name, sql);
  const name  = goldAlias(metric.rename || metric.field);
  const ratio = findRatioFormula(workflow, metric.field);
  if (ratio) {
    return {
      name,
      expr: `SUM(${q(ratio.numerator)}) / NULLIF(SUM(${q(ratio.denominator)}), 0)`,
      comment: `${lookupFieldComment(metric.field) || humanizeName(metric.field)}. Ratio of sums (SUM(${ratio.numerator}) / SUM(${ratio.denominator})), correct at any grain. The Alteryx workflow used ${metric.action}(${metric.field}), an average of row-level ratios.`,
      ratio: true,
    };
  }
  let expr;
  switch (metric.action) {
    case 'CountDistinct': expr = `COUNT(DISTINCT ${q(metric.field)})`; break;
    case 'Count':         expr = `COUNT(${q(metric.field)})`; break;
    case 'Avg':
    case 'Average':       expr = `AVG(${q(metric.field)})`; break;
    case 'AvgNo0':        expr = `AVG(NULLIF(${q(metric.field)}, 0))`; break;
    case 'Median':        expr = `MEDIAN(${q(metric.field)})`; break;
    default:              expr = `${mapAggFunction(metric.action, sql)}(${q(metric.field)})`;
  }
  const base = lookupFieldComment(metric.field) || `Source field: ${metric.field}`;
  return {
    name,
    expr,
    comment: `${base}. Aggregation: ${expr.split('(')[0].trim()}${metric.action === 'CountDistinct' ? ' DISTINCT' : ''}. Migrated from Alteryx Summarize.`,
    ratio: false,
  };
}

// Names used in the UI and export list
function metricViewName(baseName) {
  return `${baseName.replace(/_gold(_\d+)?$/, '$1')}_metrics`;
}

function generateMetricViewSQL(state, cfg, sql) {
  const ns    = cfg[sql.namespaceConfigKey] || 'CLIENT_CATALOG';
  const lines = [];
  lines.push(`-- ================================================================`);
  lines.push(`-- METRIC VIEWS — ${cfg.clientName || 'CLIENT'} — Unity Catalog Business Semantics`);
  lines.push(`-- ${sql.namespaceKeyword}: ${ns}`);
  lines.push(`-- Generated: ${new Date().toISOString().split('T')[0]}`);
  lines.push(`-- One certified metric view per Gold entity. Genie, AI/BI dashboards,`);
  lines.push(`-- and SQL all read the same KPI definition. Requires DBR 16.4+ or a`);
  lines.push(`-- current SQL warehouse. Query with MEASURE(), e.g.`);
  lines.push(`--   SELECT dim, MEASURE(kpi) FROM <view> GROUP BY ALL;`);
  lines.push(`-- ================================================================`);
  lines.push('');
  lines.push(`${sql.useKeyword} ${ns};`);
  lines.push(`USE SCHEMA ${cfg.gold};`);
  lines.push('');

  let count = 0;
  Object.values(state.workflows).forEach(workflow => {
    const silverSrc = qualifiedTable(ns, cfg.silver, sanitizeId(workflow.name));
    consolidateGoldAggregations(workflow).forEach(({ goldName: baseName, aggregations: aggs }) => {
      const groupBy = [...new Set(aggs.flatMap(a => a.groupBy))];
      const seen    = new Set();
      const metrics = [];
      aggs.flatMap(a => a.metrics).forEach(m => {
        const key = `${m.action}::${m.field}`;
        if (!seen.has(key)) { seen.add(key); metrics.push(m); }
      });
      if (metrics.length === 0) return;
      count++;

      const mvName   = qualifiedTable(ns, cfg.gold, metricViewName(baseName));
      const measures = metrics.map(m => metricViewMeasure(m, workflow, sql));

      lines.push(`-- ----------------------------------------------------------------`);
      lines.push(`-- Metric view: ${metricViewName(baseName)}  (from Alteryx workflow: ${workflow.name})`);
      measures.filter(m => m.ratio).forEach(m =>
        lines.push(`-- Note: ${m.name} is a ratio KPI, written as a ratio of sums. Check it against the Alteryx output.`));
      lines.push(`-- ----------------------------------------------------------------`);
      lines.push(`CREATE OR REPLACE VIEW ${mvName}`);
      lines.push(`WITH METRICS`);
      lines.push(`LANGUAGE YAML`);
      lines.push(`AS $$`);
      lines.push(`version: ${METRIC_VIEW_YAML_VERSION}`);
      lines.push(`comment: ${yamlStr(`KPIs migrated from the Alteryx workflow "${workflow.name}". Generated by the Resultant Alteryx Migration Tool.`)}`);
      lines.push(`source: ${silverSrc}`);
      lines.push(`filter: _is_current = TRUE`);
      if (groupBy.length > 0) {
        lines.push(`dimensions:`);
        groupBy.forEach(g => {
          lines.push(`  - name: ${goldAlias(g)}`);
          lines.push(`    expr: ${yamlStr(forceQuoteField(g, sql))}`);
          lines.push(`    display_name: ${yamlStr(displayLabel(g))}`);
          lines.push(`    comment: ${yamlStr(lookupFieldComment(g) || `Group-by dimension from Alteryx Summarize: ${g}`)}`);
        });
      }
      lines.push(`measures:`);
      measures.forEach(m => {
        lines.push(`  - name: ${m.name}`);
        lines.push(`    expr: ${yamlStr(m.expr)}`);
        lines.push(`    display_name: ${yamlStr(humanizeName(m.name))}`);
        lines.push(`    comment: ${yamlStr(m.comment)}`);
      });
      lines.push(`$$;`);
      lines.push('');
    });
  });

  if (count === 0) lines.push(`-- No Summarize tools found, so there are no KPIs to define as metric views.`);
  return lines.join('\n');
}
