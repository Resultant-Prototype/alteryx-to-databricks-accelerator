// =============================================================
// PARSER — Alteryx XML
// Platform-agnostic. No SQL dialect here.
// =============================================================

// XML DOM HELPERS
// querySelector/querySelectorAll are unreliable on text/xml documents.
// Use these wrappers throughout.
function xmlFirst(el, tag) {
  if (!el) return null;
  const found = el.getElementsByTagName(tag);
  return found.length > 0 ? found[0] : null;
}
function xmlAll(el, tag) {
  if (!el) return [];
  return Array.from(el.getElementsByTagName(tag));
}

// connections[] preserved for Phase 1.5 — DO NOT REMOVE
function parseAlteryxFile(xmlString, filename) {
  const parser = new DOMParser();
  // Older Alteryx versions save with a UTF-8 byte order mark, which some XML parsers reject
  const doc = parser.parseFromString(String(xmlString).replace(/^\uFEFF/, ''), 'text/xml');
  const isMacro = filename.toLowerCase().endsWith('.yxmc');
  const result = {
    filename, name: filename.replace(/\.(yxmd|yxmc|yxwz)$/i, ''), isMacro,
    sources: [], joins: [], formulas: [], aggregations: [], filters: [],
    selects: [], unions: [], macroRefs: [],
    reviewItems: [],  // tools not converted to SQL, each with a reason (see quarantine.js)
    connections: [],  // DO NOT REMOVE — used by Phase 1.5 graph traversal
    error: null
  };
  const parseError = doc.querySelector('parsererror');
  if (parseError) { result.error = 'XML parse error — file may be corrupt'; return result; }

  xmlAll(doc, 'Connection').forEach(conn => {
    const origin = xmlFirst(conn, 'Origin');
    const dest   = xmlFirst(conn, 'Destination');
    if (origin && dest) {
      result.connections.push({
        fromId: origin.getAttribute('ToolID'), fromPort: origin.getAttribute('Connection') || '',
        toId:   dest.getAttribute('ToolID'),   toPort:   dest.getAttribute('Connection') || ''
      });
    }
  });

  xmlAll(doc, 'Node').forEach(node => {
    const toolId      = node.getAttribute('ToolID');
    const guiSettings = xmlFirst(node, 'GuiSettings');
    const plugin      = guiSettings ? (guiSettings.getAttribute('Plugin') || '') : '';
    if (plugin.includes('DbFileInput') || plugin.includes('InputData') ||
        plugin.includes('SAP.Table') || plugin.includes('SAPTable') ||
        plugin.includes('ODBCInput') || plugin.includes('OleDbInput') ||
        plugin.includes('MongoDbInput') || plugin.includes('GoogleBigQuery') ||
        plugin.includes('SalesforceInput') || plugin.includes('SharePoint')) {
      const src = parseDbInput(node, toolId); if (src) result.sources.push(src);
    } else if (plugin.includes('Join')) {
      result.joins.push(parseJoin(node, toolId));
    } else if (plugin.includes('Formula') && !plugin.includes('Multi')) {
      result.formulas.push(...parseFormula(node, toolId));
    } else if (plugin.includes('MultiRowFormula') || plugin.includes('MultiFieldFormula')) {
      result.formulas.push(...parseFormula(node, toolId));
    } else if (plugin.includes('Summarize')) {
      const agg = parseSummarize(node, toolId); if (agg) result.aggregations.push(agg);
    } else if (plugin.includes('Filter')) {
      result.filters.push(parseFilter(node, toolId));
    } else if (plugin.includes('AlteryxSelect')) {
      const sel = parseSelect(node, toolId); if (sel) result.selects.push(sel);
    } else if (plugin.includes('Union')) {
      result.unions.push({ toolId });
    } else if (!plugin) {
      // Macro calls carry no Plugin attribute; the macro file is on EngineSettings
      const engine    = xmlFirst(node, 'EngineSettings');
      const macroFile = engine ? (engine.getAttribute('Macro') || '') : '';
      if (macroFile) {
        const macroName = macroFile.split(/[/\\]/).pop().replace(/\.yxmc$/i, '');
        result.macroRefs.push({ toolId, macroFile, macroName, plugin: '' });
        addReviewItem(result, node, toolId, { impact: 'review', label: 'Macro call',
          action: 'Load the macro file too, or rebuild its logic as a SQL view or function.', detail: `Macro: ${macroName}.` });
      }
    } else {
      const rule = classifyUnconvertedTool(plugin);
      if (!rule.known && isMacroPlugin(plugin)) {
        const macroRef = parseMacroRef(node, toolId); if (macroRef) result.macroRefs.push(macroRef);
      }
      addReviewItem(result, node, toolId, rule);
    }

    // Converted, but only partly: flag for review
    if (plugin.includes('MultiRowFormula')) {
      result.formulas.forEach(f => { if (f.toolId === toolId) f.multiRow = true; });
      addReviewItem(result, node, toolId, classifyUnconvertedTool(plugin));
    } else if (plugin.includes('JoinMultiple')) {
      addReviewItem(result, node, toolId, classifyUnconvertedTool(plugin));
    }
  });
  return result;
}

// Record a tool the parser did not (fully) convert. Settings XML is kept for
// review and manual items so a person or the LLM assist can finish the job.
function addReviewItem(result, node, toolId, rule) {
  const item = { toolId, impact: rule.impact, label: rule.label, action: rule.action };
  if (rule.detail) item.detail = rule.detail;
  if (rule.impact !== 'skip' && typeof XMLSerializer !== 'undefined') {
    const config = xmlFirst(node, 'Configuration');
    if (config) {
      const xml = new XMLSerializer().serializeToString(config);
      item.config = xml.length > 1500 ? xml.slice(0, 1500) + ' ...(truncated)' : xml;
    }
  }
  result.reviewItems.push(item);
}

function isMacroPlugin(plugin) {
  return plugin.includes('Macro') || plugin.includes('AlteryxGuiToolkit.Questions') ||
    (!plugin.includes('Alteryx') && !plugin.includes('Spatial') && plugin.length > 5 && plugin.includes('.'));
}

// Extract SAP connector metadata from ACSV2 KeyValueOfstringstring config format.
// Returns { tableName, serverPrefix } or null if not a SAP connector.
function parseSapConnectorConfig(config) {
  const kvPairs = {};
  // Newer ACSV2 configs prefix these tags (a:KeyValueOfstringstring), so match on local name.
  Array.from(config.getElementsByTagNameNS('*', 'KeyValueOfstringstring')).forEach(kv => {
    const keyEls = kv.getElementsByTagNameNS('*', 'Key');
    const valEls = kv.getElementsByTagNameNS('*', 'Value');
    if (keyEls.length > 0 && valEls.length > 0) {
      kvPairs[keyEls[0].textContent] = valEls[0].textContent || '';
    }
  });
  const tableName = kvPairs['txtObjectID'] || '';
  if (!tableName) return null;
  // Derive a short server prefix from ddnServer (e.g. "PR1 Finance/Costing" → "pr1")
  const server = kvPairs['ddnServer'] || '';
  const serverPrefix = server.match(/^([A-Za-z0-9]+)/)
    ? server.match(/^([A-Za-z0-9]+)/)[1].toLowerCase()
    : '';
  return { tableName, serverPrefix };
}

function parseDbInput(node, toolId) {
  const config  = xmlFirst(node, 'Configuration');
  if (!config) return null;

  // --- SAP connector (ACSV2.SAP.Table.SAPTable) ---
  const sapMeta = parseSapConnectorConfig(config);
  if (sapMeta && sapMeta.tableName) {
    const primaryTable = sapMeta.serverPrefix
      ? `${sapMeta.serverPrefix}.${sapMeta.tableName}`
      : sapMeta.tableName;
    const fields = [];
    const metaInfoEl = xmlFirst(xmlFirst(node, 'MetaInfo'), 'RecordInfo');
    if (metaInfoEl) {
      xmlAll(metaInfoEl, 'Field').forEach(f => {
        fields.push({ name: f.getAttribute('name'), type: f.getAttribute('type') || 'V_WString', size: f.getAttribute('size'), scale: f.getAttribute('scale') });
      });
    }
    return { toolId, rawQuery: '', rawText: '', tables: [primaryTable], primaryTable, label: sapMeta.tableName, fields };
  }

  // --- Standard DbFileInput / InputData ---
  const fileElem = xmlFirst(config, 'File');
  const rawText  = fileElem ? (fileElem.textContent || fileElem.getAttribute('value') || '') : '';
  let query = rawText;
  if (rawText.includes('|||')) { query = rawText.split('|||').slice(1).join('|||').trim(); }
  const annotation  = xmlFirst(node, 'AnnotationText');
  const label       = annotation ? annotation.textContent.trim() : '';
  const tables      = extractTablesFromQuery(query);
  const primaryTable = tables[0] || label || `source_${toolId}`;
  const fields = [];
  const metaInfoEl = xmlFirst(xmlFirst(node, 'MetaInfo'), 'RecordInfo');
  if (metaInfoEl) {
    xmlAll(metaInfoEl, 'Field').forEach(f => {
      fields.push({ name: f.getAttribute('name'), type: f.getAttribute('type') || 'V_WString', size: f.getAttribute('size'), scale: f.getAttribute('scale') });
    });
  }
  if (fields.length === 0 && query.toLowerCase().includes('select')) {
    extractFieldsFromSQL(query).forEach(f => fields.push(f));
  }
  return { toolId, rawQuery: query, rawText, tables, primaryTable, label, fields };
}

function extractTablesFromQuery(query) {
  if (!query) return [];
  const tables   = [];
  const patterns = [/from\s+\[?(\w+)\]?\.\[?(\w+)\]?/gi, /join\s+\[?(\w+)\]?\.\[?(\w+)\]?/gi, /from\s+(\w+\.\w+)/gi, /join\s+(\w+\.\w+)/gi];
  patterns.forEach(pattern => {
    let m;
    while ((m = pattern.exec(query)) !== null) {
      const table = m[2] ? `${m[1]}.${m[2]}` : m[1];
      if (!tables.includes(table)) tables.push(table);
    }
  });
  return tables;
}

function extractFieldsFromSQL(query) {
  const fields       = [];
  const selectMatch  = query.match(/select\s+([\s\S]+?)\s+from/i);
  if (!selectMatch) return fields;
  selectMatch[1].split(',').forEach(col => {
    const parts = col.trim().replace(/\[/g, '').replace(/\]/g, '').split('.');
    const name  = parts[parts.length - 1].trim();
    if (name && !name.includes('*')) { fields.push({ name, type: 'V_WString', size: '255', scale: null }); }
  });
  return fields;
}

function parseJoin(node, toolId) {
  const config   = xmlFirst(node, 'Configuration');
  const joinInfo = { toolId, leftKeys: [], rightKeys: [], joinType: 'inner' };
  if (!config) return joinInfo;
  Array.from(config.getElementsByTagName('JoinInfo')).forEach(ji => {
    const connection = ji.getAttribute('connection');
    const keys       = Array.from(ji.getElementsByTagName('Field')).map(f => f.getAttribute('field')).filter(Boolean);
    if (connection === 'Left') joinInfo.leftKeys = keys;
    else if (connection === 'Right') joinInfo.rightKeys = keys;
  });
  return joinInfo;
}

function parseFormula(node, toolId) {
  const config   = xmlFirst(node, 'Configuration');
  const formulas = [];
  if (!config) return formulas;
  Array.from(config.getElementsByTagName('FormulaField')).forEach(ff => {
    const field = ff.getAttribute('field');
    const expr  = ff.getAttribute('expression') || ff.getAttribute('Expression');
    const type  = ff.getAttribute('type') || 'V_WString';
    if (field) { formulas.push({ toolId, field, expression: expr || '', type }); }
  });
  return formulas;
}

function parseSummarize(node, toolId) {
  const config = xmlFirst(node, 'Configuration');
  const agg    = { toolId, groupBy: [], metrics: [] };
  if (!config) return agg;
  Array.from(config.getElementsByTagName('SummarizeField')).forEach(sf => {
    const action = sf.getAttribute('action');
    const field  = sf.getAttribute('field');
    const rename = sf.getAttribute('rename') || field;
    if (!field || !action) return;
    if (action === 'GroupBy') { agg.groupBy.push(field); }
    else { agg.metrics.push({ field, action, rename }); }
  });
  return agg;
}

function parseFilter(node, toolId) {
  const config  = xmlFirst(node, 'Configuration');
  const exprEl  = config ? (xmlFirst(config, 'Expression') || xmlFirst(config, 'FilterExpression')) : null;
  const expr    = exprEl ? (exprEl.textContent || '') : '';
  return { toolId, expression: expr };
}

function parseSelect(node, toolId) {
  const config = xmlFirst(node, 'Configuration');
  if (!config) return null;
  const fields = [];
  xmlAll(config, 'SelectField').forEach(sf => {
    const name     = sf.getAttribute('field');
    const selected = sf.getAttribute('selected') !== 'False';
    const rename   = sf.getAttribute('rename');
    const type     = sf.getAttribute('type');
    if (name) fields.push({ name, selected, rename: rename || name, type });
  });
  return { toolId, fields };
}

function parseMacroRef(node, toolId) {
  const config     = xmlFirst(node, 'Configuration');
  let macroFile    = '';
  if (config) {
    const macroFileEl = xmlFirst(config, 'MacroFileName');
    const macroEl     = xmlFirst(config, 'Macro');
    macroFile = (macroFileEl && macroFileEl.textContent) || (macroEl && macroEl.getAttribute('file')) || '';
  }
  const guiSettings = xmlFirst(node, 'GuiSettings');
  const plugin      = guiSettings?.getAttribute('Plugin') || '';
  const macroName   = macroFile.split(/[/\\]/).pop().replace(/\.yxmc$/i, '') || plugin.split('.').pop();
  return { toolId, macroFile, macroName, plugin };
}
