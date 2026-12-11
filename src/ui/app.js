// =============================================================
// APP — State, UI wiring, renderers, session save/load
// PLATFORM constant is injected by build.py at build time.
// SQL_CONFIG is the platform JSON .sql object, also injected.
// =============================================================

// STATE — injected PLATFORM constant drives all SQL dialect decisions
const state = {
  workflows: {},
  macros: {},
  catalog: {
    sources:       {},
    conflicts:     [],
    mergedAliases: {},
    quarantined:   []
  }
};

function getConfig() {
  const nsFld = document.getElementById('cfg-namespace') || document.getElementById('cfg-database') || document.getElementById('cfg-catalog');
  return {
    clientName:                 document.getElementById('cfg-client').value  || 'CLIENT',
    [SQL_CONFIG.namespaceConfigKey]: nsFld ? nsFld.value : 'CLIENT_DB',
    source:                     document.getElementById('cfg-source').value  || 'Source system',
    bronze:                     document.getElementById('cfg-bronze').value  || 'bronze',
    silver:                     document.getElementById('cfg-silver').value  || 'silver',
    gold:                       document.getElementById('cfg-gold').value    || 'gold'
  };
}

// =============================================================
// FILE HANDLING
// =============================================================
function handleFiles(event) { processFiles(Array.from(event.target.files)); event.target.value = ''; }

function processFiles(files) {
  const readers = files.map(file => new Promise(resolve => {
    const reader  = new FileReader();
    reader.onload = e => resolve({ name: file.name, content: e.target.result });
    reader.readAsText(file);
  }));
  Promise.all(readers).then(results => {
    results.forEach(({ name, content }) => {
      const parsed = parseAlteryxFile(content, name);
      if (name.toLowerCase().endsWith('.yxmc')) { state.macros[name] = parsed; }
      else { state.workflows[name] = parsed; }
      addFileToList(name, parsed);
    });
    consolidateSources(state, SQL_CONFIG);
    updateAllUI();
  });
}

function addFileToList(filename, parsed) {
  const list   = document.getElementById('file-list');
  const div    = document.createElement('div');
  const safeId = btoa(filename).replace(/=/g,'').slice(0,10);
  div.className = `file-item ${parsed.error ? 'error' : 'parsed'}`;
  div.id        = `file-${safeId}`;
  div.innerHTML = `
    <div class="file-icon">${parsed.isMacro ? '⚗️' : '📋'}</div>
    <div class="file-info">
      <div class="file-name">${filename}</div>
      <div class="file-meta">${parsed.error ? `⚠ ${parsed.error}` : `${parsed.isMacro ? 'Macro' : 'Workflow'} — parsed successfully`}</div>
      ${!parsed.error ? `<div class="file-stats" style="margin-top:6px">
        <span class="stat-chip highlight">📥 ${parsed.sources.length} sources</span>
        <span class="stat-chip">🔗 ${parsed.joins.length} joins</span>
        <span class="stat-chip">⚙️ ${parsed.formulas.length} formulas</span>
        <span class="stat-chip">📊 ${parsed.aggregations.length} aggs</span>
        ${parsed.macroRefs.length > 0 ? `<span class="stat-chip" style="color:#7C3AED">⚗️ ${parsed.macroRefs.length} macro refs</span>` : ''}
        ${openReviewCount(parsed) > 0 ? `<span class="stat-chip" style="color:#92400E;background:#FFFBEB;border-color:#FCD34D">🔎 ${openReviewCount(parsed)} to review</span>` : ''}
      </div>` : ''}
    </div>
    <button class="btn btn-danger btn-sm btn-icon" onclick="removeFile('${filename}')" title="Remove">✕</button>`;
  list.appendChild(div);
}

function removeFile(filename) {
  delete state.workflows[filename]; delete state.macros[filename];
  const el = document.getElementById(`file-${btoa(filename).replace(/=/g,'').slice(0,10)}`);
  if (el) el.remove();
  consolidateSources(state, SQL_CONFIG); updateAllUI();
}

// =============================================================
// UI RENDERERS
// =============================================================
function updateAllUI() {
  const allWf       = Object.values(state.workflows);
  const wfCount     = Object.keys(state.workflows).length + Object.keys(state.macros).length;
  const srcCount    = Object.keys(state.catalog.sources).length;
  const qCount      = (state.catalog.quarantined || []).length;

  document.getElementById('badge-files').textContent      = wfCount;
  document.getElementById('badge-sources').textContent    = srcCount;
  document.getElementById('badge-transforms').textContent = Object.keys(state.workflows).length;
  document.getElementById('badge-metrics').textContent    = allWf.reduce((a, w) => a + w.aggregations.length, 0);
  document.getElementById('stat-workflows').textContent   = wfCount;
  document.getElementById('stat-sources').textContent     = srcCount;
  document.getElementById('stat-joins').textContent       = allWf.reduce((a, w) => a + w.joins.length, 0);
  document.getElementById('stat-formulas').textContent    = allWf.reduce((a, w) => a + w.formulas.length, 0);
  document.getElementById('stat-aggs').textContent        = allWf.reduce((a, w) => a + w.aggregations.length, 0);
  document.getElementById('stat-macros').textContent      = allWf.reduce((a, w) => a + w.macroRefs.length, 0);
  document.getElementById('stat-conflicts').textContent   = state.catalog.conflicts.length;
  document.getElementById('stat-merged').textContent      = Object.keys(state.catalog.mergedAliases || {}).length;
  document.getElementById('stat-quarantined').textContent = qCount;

  if (wfCount > 0) document.getElementById('upload-stats').style.display = 'block';

  // Quarantine warning
  const qWarn = document.getElementById('quarantine-warning');
  if (qCount > 0) {
    qWarn.style.display = 'block';
    document.getElementById('quarantine-list').innerHTML = state.catalog.quarantined
      .map(q => `<br>&nbsp;&nbsp;• <strong>${q.primaryTable}</strong> [${q.workflow}] — ${q.reason}`)
      .join('');
  } else { qWarn.style.display = 'none'; }

  // Macro warning
  const allMacroRefs  = new Set(allWf.flatMap(w => w.macroRefs.map(m => m.macroName)));
  const loadedMacros  = new Set(Object.values(state.macros).map(m => m.name));
  const missingMacros = [...allMacroRefs].filter(m => m && !loadedMacros.has(m));
  const macroWarn     = document.getElementById('macro-warning');
  macroWarn.style.display = missingMacros.length > 0 ? 'block' : 'none';
  if (missingMacros.length > 0) document.getElementById('macro-missing-list').textContent = missingMacros.join(', ');

  document.getElementById('conflict-warning').style.display = state.catalog.conflicts.length > 0 ? 'block' : 'none';
  renderCatalog(); renderTransforms(); renderMetrics(); renderExport();
}

function renderCatalog() {
  const container = document.getElementById('catalog-container');
  const sources   = Object.values(state.catalog.sources);
  if (sources.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="icon">📂</div><p>Upload Alteryx files to populate the source catalog</p></div>';
    return;
  }
  container.innerHTML = sources.map(src => {
    const fields = Object.values(src.fields);
    return `<div class="source-table">
      <div class="source-table-header" onclick="toggleAccordion('src-body-${src.key}', this)">
        <span class="toggle-icon">▶</span>
        <span class="source-table-name">${src.key}</span>
        <div style="display:flex;gap:6px;align-items:center">
          ${src.fieldConflicts.length > 0 ? `<span class="conflict-badge">⚠ ${src.fieldConflicts.length} conflicts</span>` : ''}
          ${src.mergedFrom.length > 0 ? `<span class="stat-chip" style="color:#7C3AED;border-color:#DDD6FE;background:#F5F3FF">🔀 ${src.mergedFrom.length} merged</span>` : ''}
          <span class="stat-chip">${fields.length} fields</span>
          <span class="stat-chip">${src.workflows.length} workflow${src.workflows.length > 1 ? 's' : ''}</span>
        </div>
      </div>
      <div class="source-table-body" id="src-body-${src.key}">
        <div class="workflow-tags" style="margin-bottom:12px">
          ${src.workflows.map(w => `<span class="workflow-tag">${w}</span>`).join('')}
          ${src.mergedFrom.map(a => `<span class="macro-tag">🔀 merged: ${a.toLowerCase()}</span>`).join('')}
        </div>
        <div class="section-label">Fields (${fields.length})</div>
        <div class="field-list">${fields.map(f => `
          <div class="field-row">
            <span class="field-name">${f.name}</span>
            <span class="field-type">${f.platformType}</span>
            <span class="field-source">${f.workflows.join(', ')}</span>
            ${f.conflict ? '<span class="conflict-badge">⚠ type conflict</span>' : ''}
          </div>`).join('')}</div>
        ${src.queries.length > 0 ? `<div style="margin-top:12px"><div class="section-label">Source Query</div>
          <div class="sql-preview" style="max-height:150px">${escapeHtml(src.queries[0].includes('|||') ? src.queries[0].split('|||').slice(1).join('|||').trim() : src.queries[0])}</div></div>` : ''}
      </div>
    </div>`;
  }).join('');
}

function renderTransforms() {
  const container = document.getElementById('transforms-container');
  const workflows  = Object.values(state.workflows);
  if (workflows.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="icon">⚙️</div><p>Upload Alteryx files to populate transformation map</p></div>';
    return;
  }
  container.innerHTML = workflows.map(wf => {
    const quarantinedSrcs = (state.catalog.quarantined || []).filter(q => q.workflow === wf.name);
    const bodyId = `tf-body-${btoa(wf.name).slice(0,8)}`;
    return `<div class="transform-card">
      <div class="transform-header" onclick="toggleAccordion('${bodyId}', this)">
        <span class="toggle-icon">▶</span>
        <span style="font-size:14px;font-weight:600;color:var(--color-primary, #333);flex:1">${wf.name}</span>
        <div style="display:flex;gap:6px">
          <span class="stat-chip">🔗 ${wf.joins.length} joins</span>
          <span class="stat-chip">⚙️ ${wf.formulas.length} formulas</span>
          <span class="stat-chip">🔽 ${wf.filters.length} filters</span>
          ${wf.macroRefs.length > 0 ? `<span class="stat-chip" style="color:#7C3AED">⚗️ ${wf.macroRefs.length} macros</span>` : ''}
          ${quarantinedSrcs.length > 0 ? `<span class="stat-chip" style="color:#92400E;background:#FFFBEB;border-color:#FCD34D">⚠ ${quarantinedSrcs.length} quarantined</span>` : ''}
        </div>
      </div>
      <div class="transform-body" id="${bodyId}">
        ${quarantinedSrcs.length > 0 ? `<div class="quarantine-alert" style="margin-bottom:12px">⚠ Quarantined: ${quarantinedSrcs.map(q => `<span class="quarantine-tag">${q.primaryTable}</span>`).join(' ')}</div>` : ''}
        ${wf.sources.length > 0 ? `<div class="section-label">Sources</div><div class="join-list">${wf.sources.map(s => {
          const cls = classifySource(s);
          return `<div class="join-row"><span style="font-family:monospace;color:${cls.type==='quarantine'?'#D97706':'#36A594'};font-weight:600">${s.primaryTable}</span><span style="color:#6B7280;margin-left:8px;font-size:11px">${s.fields.length} fields${cls.type==='quarantine' ? ' — ⚠ quarantined':''}</span></div>`;
        }).join('')}</div>` : ''}
        ${wf.joins.length > 0 ? `<div class="section-label">Joins</div><div class="join-list">${wf.joins.slice(0,10).map(j => `<div class="join-row"><div class="join-keys"><span>${j.leftKeys.join(', ')||'?'}</span><span class="join-arrow">⟷</span><span>${j.rightKeys.join(', ')||'?'}</span></div></div>`).join('')}${wf.joins.length > 10 ? `<div style="font-size:11px;color:#9CA3AF;padding:4px 8px">... and ${wf.joins.length-10} more</div>`:''}</div>` : ''}
        ${wf.formulas.length > 0 ? `<div class="section-label">Calculated Fields</div><div class="formula-list">${wf.formulas.slice(0,25).map(f => `<div class="formula-row"><span class="formula-field">${f.field}</span><span class="formula-expr">${escapeHtml(f.expression)}</span></div>`).join('')}${wf.formulas.length > 25 ? `<div style="font-size:11px;color:#9CA3AF;padding:4px 8px">... and ${wf.formulas.length-25} more</div>`:''}</div>` : ''}
        ${wf.filters.length > 0 ? `<div class="section-label">Filters</div><div class="join-list">${wf.filters.map(f => `<div class="join-row" style="font-family:monospace;font-size:11px">${escapeHtml(f.expression)}</div>`).join('')}</div>` : ''}
      </div>
    </div>`;
  }).join('');
}

function renderMetrics() {
  const container = document.getElementById('metrics-container');
  const workflows  = Object.values(state.workflows).filter(w => w.aggregations.length > 0);
  if (workflows.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="icon">📊</div><p>No aggregation tools found in uploaded workflows</p></div>';
    return;
  }
  container.innerHTML = workflows.flatMap(wf => wf.aggregations.map((agg, idx) => {
    const bodyId = `agg-body-${btoa(wf.name).slice(0,8)}-${idx}`;
    return `<div class="transform-card">
      <div class="transform-header" onclick="toggleAccordion('${bodyId}', this)">
        <span class="toggle-icon">▶</span>
        <span style="font-size:14px;font-weight:600;flex:1">${wf.name} — Aggregation ${idx+1}</span>
        <div style="display:flex;gap:6px"><span class="stat-chip">📐 ${agg.groupBy.length} dimensions</span><span class="stat-chip">📊 ${agg.metrics.length} metrics</span>${SQL_CONFIG.metricViews ? `<span class="stat-chip" style="color:#7C3AED;border-color:#DDD6FE;background:#F5F3FF">🧭 metric view</span>` : ''}</div>
      </div>
      <div class="transform-body" id="${bodyId}">
        ${agg.groupBy.length > 0 ? `<div class="section-label">Group By</div><div class="join-list">${agg.groupBy.map(g => `<div class="join-row"><span style="font-family:monospace">${g}</span></div>`).join('')}</div>` : ''}
        ${agg.metrics.length > 0 ? `<div class="section-label">Metrics</div><div class="formula-list">${agg.metrics.map(m => `<div class="formula-row"><span class="formula-field">${m.rename||m.field}</span><span style="font-family:monospace;width:120px;flex-shrink:0">${mapAggFunction(m.action, SQL_CONFIG)}()</span><span style="color:#6B7280;font-size:11px">${m.field}</span><span style="color:#9CA3AF;font-size:10px;margin-left:auto">→ ${getAggResultType(m.action, SQL_CONFIG)}</span>${SQL_CONFIG.metricViews && findRatioFormula(wf, m.field) ? `<span class="stat-chip" style="margin-left:8px;color:#7C3AED;border-color:#DDD6FE;background:#F5F3FF" title="Written as a ratio of sums in the metric view">÷ ratio KPI</span>` : ''}</div>`).join('')}</div>` : ''}
      </div>
    </div>`;
  })).join('');
}

function renderExport() {
  const sources   = Object.values(state.catalog.sources);
  const workflows = Object.values(state.workflows);
  if (sources.length === 0 && workflows.length === 0) {
    document.getElementById('export-empty').style.display   = 'block';
    document.getElementById('export-content').style.display = 'none';
    return;
  }
  document.getElementById('export-empty').style.display   = 'none';
  document.getElementById('export-content').style.display = 'block';

  const qNote = document.getElementById('export-quarantine-note');
  const q     = state.catalog.quarantined || [];
  if (q.length > 0) {
    qNote.style.display = 'block';
    qNote.innerHTML     = `⚠️ <strong>${q.length} source(s) quarantined</strong> — excluded from all Bronze DDL. Manual mapping required: ${q.map(qr => `<span class="quarantine-tag">${qr.primaryTable}</span>`).join(' ')}`;
  } else { qNote.style.display = 'none'; }

  document.getElementById('export-bronze-files').innerHTML =
    sources.map(s => `<div class="export-file">📄 <span>${s.tableId}.sql</span> — ${Object.keys(s.fields).length} fields, ${s.workflows.length} workflow${s.workflows.length>1?'s':''}</div>`).join('');
  document.getElementById('export-silver-files').innerHTML =
    workflows.map(w => `<div class="export-file">📄 <span>${sanitizeId(w.name)}_silver.sql</span></div>`).join('');
  const aggWfs = workflows.filter(w => w.aggregations.length > 0);
  document.getElementById('export-gold-files').innerHTML = aggWfs.length > 0
    ? aggWfs.map(w => `<div class="export-file">📄 <span>${sanitizeId(w.name)}_gold.sql</span></div>`).join('')
    : '<div style="font-size:12px;color:#9CA3AF">No aggregations found in workflows</div>';

  renderReviewList();

  const mvCard = document.getElementById('export-card-metricviews');
  const mvBtn  = document.getElementById('preview-btn-metricviews');
  if (mvCard) mvCard.style.display = SQL_CONFIG.metricViews ? '' : 'none';
  if (mvBtn)  mvBtn.style.display  = SQL_CONFIG.metricViews ? '' : 'none';
  if (SQL_CONFIG.metricViews) {
    document.getElementById('export-metricview-files').innerHTML = aggWfs.length > 0
      ? aggWfs.flatMap(w => consolidateGoldAggregations(w).map(g => `<div class="export-file">🧭 <span>${metricViewName(g.goldName)}</span></div>`)).join('')
      : '<div style="font-size:12px;color:#9CA3AF">No aggregations found in workflows</div>';
  }
}

function openReviewCount(parsed) {
  return (parsed.reviewItems || []).filter(i => i.impact !== 'skip').length;
}

function escapeHtml(t) {
  return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Export tab: every tool that was not converted, grouped, with what to do about it
function renderReviewList() {
  const card  = document.getElementById('export-review');
  const items = collectReviewItems(state);
  if (!card) return;
  if (items.length === 0) { card.style.display = 'none'; return; }
  card.style.display = '';
  const nReview = items.filter(i => i.impact === 'review').length;
  const nManual = items.filter(i => i.impact === 'manual').length;
  const nSkip   = items.length - nReview - nManual;
  document.getElementById('export-review-summary').innerHTML =
    `Everything else was converted to SQL by fixed rules, in this browser, with nothing sent anywhere. ` +
    `<strong>${nReview}</strong> tool${nReview === 1 ? '' : 's'} change results and need a finish, ` +
    `<strong>${nManual}</strong> have no SQL equivalent, and ${nSkip} were skipped on purpose. ` +
    `Formulas with a function that has no fixed rule carry a <code>REVIEW:</code> comment in the SQL.`;
  const labels = { review: 'Changes results', manual: 'No SQL equivalent', skip: 'Safe to skip' };
  document.getElementById('export-review-table').innerHTML =
    '<tr><th>Tool</th><th>Impact</th><th>Count</th><th>What to do</th><th>Workflows</th></tr>' +
    summarizeReviewItems(items).map(g => `<tr class="impact-${g.impact}">
      <td><strong>${escapeHtml(g.label)}</strong></td>
      <td><span class="impact-pill ${g.impact}">${labels[g.impact]}</span></td>
      <td>${g.count}</td>
      <td>${escapeHtml(g.action)}</td>
      <td>${g.workflows.map(escapeHtml).join(', ')}</td></tr>`).join('');
}

function downloadReview() {
  const cfg = getConfig();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([reviewMarkdown(state, cfg)], { type: 'text/markdown' }));
  a.download = `${cfg.clientName || 'client'}_REVIEW.md`; a.click();
}

// =============================================================
// EXPORT / DOWNLOAD
// =============================================================
function generateLayer(layer, cfg) {
  if (layer === 'bronze')      return generateBronzeSQL(state, cfg, SQL_CONFIG);
  if (layer === 'silver')      return generateSilverSQL(state, cfg, SQL_CONFIG);
  if (layer === 'metricviews') return generateMetricViewSQL(state, cfg, SQL_CONFIG);
  return generateGoldSQL(state, cfg, SQL_CONFIG);
}

function previewLayer(layer) {
  const box = document.getElementById('sql-preview-box');
  try {
    const cfg = getConfig();
    if (Object.keys(state.workflows).length === 0) { box.textContent = 'No workflows loaded.'; return; }
    const sql = generateLayer(layer, cfg);
    box.textContent = (sql && sql.trim()) ? sql : '-- Generator returned empty output.';
  } catch(e) {
    box.textContent = 'ERROR: ' + e.message + '\n\n' + e.stack;
  }
}

function downloadLayer(layer) {
  const cfg = getConfig();
  const sql = generateLayer(layer, cfg);
  downloadFile(sql, `${cfg.clientName || 'client'}_${layer}.sql`);
}

async function downloadAllZip() {
  if (typeof JSZip === 'undefined') { downloadLayer('bronze'); downloadLayer('silver'); downloadLayer('gold'); return; }
  const cfg = getConfig();
  const zip = new JSZip();
  const folder = zip.folder(`${cfg.clientName || 'client'}_medallion`);
  folder.folder('Bronze').file(`${cfg.clientName}_bronze.sql`, generateBronzeSQL(state, cfg, SQL_CONFIG));
  folder.folder('Silver').file(`${cfg.clientName}_silver.sql`, generateSilverSQL(state, cfg, SQL_CONFIG));
  folder.folder('Gold').file(`${cfg.clientName}_gold.sql`,   generateGoldSQL(state, cfg, SQL_CONFIG));
  if (SQL_CONFIG.metricViews) folder.folder('MetricViews').file(`${cfg.clientName}_metric_views.sql`, generateMetricViewSQL(state, cfg, SQL_CONFIG));
  folder.file('REVIEW.md', reviewMarkdown(state, cfg));
  folder.file('session.json', JSON.stringify({ workflows: state.workflows, macros: state.macros, catalog: state.catalog, config: cfg }, null, 2));
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${cfg.clientName}_medallion_${new Date().toISOString().split('T')[0]}.zip`;
  a.click();
}

function copyAllSQL() {
  const cfg = getConfig();
  navigator.clipboard.writeText([
    generateBronzeSQL(state, cfg, SQL_CONFIG),
    generateSilverSQL(state, cfg, SQL_CONFIG),
    generateGoldSQL(state, cfg, SQL_CONFIG),
    ...(SQL_CONFIG.metricViews ? [generateMetricViewSQL(state, cfg, SQL_CONFIG)] : [])
  ].join('\n\n')).then(() => alert('All SQL copied to clipboard!'));
}

function downloadFile(content, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/sql' }));
  a.download = filename; a.click();
}

// =============================================================
// SESSION SAVE / LOAD
// =============================================================
function saveSession() {
  downloadFile(
    JSON.stringify({ version: '1.0', platform: PLATFORM, savedAt: new Date().toISOString(), config: getConfig(), workflows: state.workflows, macros: state.macros }, null, 2),
    `alteryx_${PLATFORM}_session_${new Date().toISOString().split('T')[0]}.json`
  );
}

function loadSessionFile() { document.getElementById('session-file-input').click(); }

function loadSessionFromFile(event) {
  const file = event.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const data = JSON.parse(e.target.result);
      if (data.config) {
        document.getElementById('cfg-client').value = data.config.clientName || '';
        document.getElementById('cfg-source').value = data.config.source     || 'SAP';
        document.getElementById('cfg-bronze').value = data.config.bronze     || 'bronze';
        document.getElementById('cfg-silver').value = data.config.silver     || 'silver';
        document.getElementById('cfg-gold').value   = data.config.gold       || 'gold';
        const nsFld = document.getElementById('cfg-namespace') || document.getElementById('cfg-database') || document.getElementById('cfg-catalog');
        if (nsFld) nsFld.value = data.config[SQL_CONFIG.namespaceConfigKey] || '';
      }
      if (data.workflows) Object.assign(state.workflows, data.workflows);
      if (data.macros)    Object.assign(state.macros,    data.macros);
      Object.entries({ ...data.workflows, ...data.macros }).forEach(([fname, parsed]) => addFileToList(fname, parsed));
      consolidateSources(state, SQL_CONFIG); updateAllUI();
      alert(`Session loaded: ${Object.keys(data.workflows||{}).length} workflows`);
    } catch (err) { alert('Error loading session: ' + err.message); }
  };
  reader.readAsText(file); event.target.value = '';
}

function clearSession() {
  if (!confirm('Clear all loaded files and reset the session?')) return;
  state.workflows = {}; state.macros = {};
  state.catalog   = { sources: {}, conflicts: [], mergedAliases: {}, quarantined: [] };
  document.getElementById('file-list').innerHTML = '';
  document.getElementById('upload-stats').style.display = 'none';
  updateAllUI();
}

// =============================================================
// UI HELPERS
// =============================================================
function showTab(tabName) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.getElementById(`tab-${tabName}`).classList.add('active');
  document.getElementById(`panel-${tabName}`).classList.add('active');
}

function toggleAccordion(bodyId, headerEl) {
  const body = document.getElementById(bodyId);
  const icon = headerEl.querySelector('.toggle-icon');
  if (!body) return;
  const isOpen = body.classList.contains('open');
  body.classList.toggle('open', !isOpen);
  if (icon) icon.classList.toggle('open', !isOpen);
}

function expandAll(type) {
  document.querySelectorAll(`.${type === 'source' ? 'source-table-body' : 'transform-body'}`).forEach(el => {
    el.classList.add('open');
    const icon = el.previousElementSibling?.querySelector('.toggle-icon');
    if (icon) icon.classList.add('open');
  });
}

function collapseAll(type) {
  document.querySelectorAll(`.${type === 'source' ? 'source-table-body' : 'transform-body'}`).forEach(el => {
    el.classList.remove('open');
    const icon = el.previousElementSibling?.querySelector('.toggle-icon');
    if (icon) icon.classList.remove('open');
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// Drag and drop
document.addEventListener('DOMContentLoaded', () => {
  const dropZone = document.getElementById('drop-zone');
  if (!dropZone) return;
  dropZone.addEventListener('dragover',  e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', e => {
    e.preventDefault(); dropZone.classList.remove('drag-over');
    const files = Array.from(e.dataTransfer.files).filter(f => /\.(yxmd|yxmc|yxwz)$/i.test(f.name));
    if (files.length > 0) processFiles(files);
    else alert('Please drop .yxmd, .yxmc, or .yxwz files');
  });
});

// PHASE 2 EXTENSION POINT: "Review with AI" button and Anthropic API key field injected here
