// =============================================================
// AUTO-MERGE HEURISTICS + CONSOLIDATOR
// Platform-agnostic.
// PHASE 1.5 EXTENSION POINT: graph traversal injects join-chain
// data per workflow after buildMergeMap call in consolidateSources()
// =============================================================

const STRIP_PREFIXES  = ['tbl_', 'dim_', 'fact_', 'stg_', 'src_', 'raw_', 'vw_', 'view_', 'tmp_', 'temp_', 'lkp_', 'lookup_'];
const MERGE_THRESHOLD = 0.85;

function normalizeForMerge(name) {
  if (!name) return [];
  let s = name.toLowerCase().trim();
  const dotParts = s.split('.');
  s = dotParts[dotParts.length - 1];
  let changed = true;
  while (changed) {
    changed = false;
    for (const prefix of STRIP_PREFIXES) {
      if (s.startsWith(prefix)) { s = s.slice(prefix.length); changed = true; break; }
    }
  }
  return s.split(/[_\s]+/).filter(t => t.length > 0);
}

function jaccardSimilarity(tokensA, tokensB) {
  if (tokensA.length === 0 && tokensB.length === 0) return 1;
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA         = new Set(tokensA), setB = new Set(tokensB);
  const intersection = [...setA].filter(t => setB.has(t)).length;
  return intersection / new Set([...setA, ...setB]).size;
}

function buildMergeMap(sourceKeys) {
  const tokens = {};
  sourceKeys.forEach(k => { tokens[k] = normalizeForMerge(k); });
  const parent = {};
  sourceKeys.forEach(k => { parent[k] = k; });
  function find(x) { if (parent[x] !== x) parent[x] = find(parent[x]); return parent[x]; }
  function union(a, b) { parent[find(a)] = find(b); }

  for (let i = 0; i < sourceKeys.length; i++) {
    for (let j = i + 1; j < sourceKeys.length; j++) {
      const sim = jaccardSimilarity(tokens[sourceKeys[i]], tokens[sourceKeys[j]]);
      if (sim >= MERGE_THRESHOLD) {
        console.log(`[AutoMerge] Merging "${sourceKeys[i]}" + "${sourceKeys[j]}" (Jaccard: ${sim.toFixed(3)})`);
        union(sourceKeys[i], sourceKeys[j]);
      }
    }
  }

  const groups = {};
  sourceKeys.forEach(k => {
    const root = find(k);
    if (!groups[root]) groups[root] = [];
    groups[root].push(k);
  });

  const mergeMap = {};
  Object.values(groups).forEach(group => {
    if (group.length < 2) return;
    group.sort();
    const canonical = group[0];
    group.slice(1).forEach(alias => {
      mergeMap[alias] = canonical;
      console.log(`[AutoMerge] "${alias}" → canonical "${canonical}"`);
    });
  });

  if (Object.keys(mergeMap).length === 0) {
    console.log('[AutoMerge] No tables merged (threshold: ' + MERGE_THRESHOLD + ')');
  } else {
    console.log(`[AutoMerge] Summary: ${Object.keys(mergeMap).length} table(s) merged into ${new Set(Object.values(mergeMap)).size} canonical table(s)`);
  }
  return mergeMap;
}

// sanitizeTableName is platform-neutral — just normalizes identifier characters
function sanitizeTableName(name) {
  if (!name) return '';
  const clean = name.replace(/\[|\]/g, '').replace(/\s+/g, '_');
  const parts = clean.split('.');
  return parts[parts.length - 1].toUpperCase();
}

function consolidateSources(state, platformSql) {
  state.catalog.sources       = {};
  state.catalog.conflicts     = [];
  state.catalog.mergedAliases = {};
  state.catalog.quarantined   = [];

  const allWorkflows = { ...state.workflows, ...state.macros };

  // --- PASS 1: Collect valid source keys, quarantine bad sources ---
  const rawKeys = [];
  Object.values(allWorkflows).forEach(workflow => {
    workflow.sources.forEach(src => {
      const cls = classifySource(src);
      if (cls.type === 'quarantine') {
        const already = state.catalog.quarantined.some(q => q.primaryTable === src.primaryTable && q.workflow === workflow.name);
        if (!already) {
          state.catalog.quarantined.push({ primaryTable: src.primaryTable, rawName: src.primaryTable, workflow: workflow.name, reason: cls.reason });
          console.warn(`[Quarantine] "${src.primaryTable}" in "${workflow.name}": ${cls.reason}`);
        }
        return;
      }
      const key = sanitizeTableName(src.primaryTable);
      if (key && !rawKeys.includes(key)) rawKeys.push(key);
    });
  });

  const mergeMap = buildMergeMap(rawKeys);
  state.catalog.mergedAliases = mergeMap;

  // PHASE 1.5: graph traversal — resolve join chains and orphaned tools per workflow
  Object.values(allWorkflows).forEach(workflow => {
    workflow._joinChain = resolveJoinChain(workflow);
    workflow._orderedSources = orderedSources(workflow);
    workflow._orphanedTools = findOrphanedTools(workflow);
    if (workflow._orphanedTools.length > 0) {
      console.warn(`[Graph] Orphaned tools in "${workflow.name}": ${workflow._orphanedTools.join(', ')}`);
    }
    if (workflow._joinChain.length > 0) {
      console.log(`[Graph] Join chain for "${workflow.name}":`, workflow._joinChain.map(j =>
        `${j.leftSourceTable} ⟶ JOIN(${j.joinToolId}) ⟵ ${j.rightSourceTable}`
      ).join(' | '));
    }
  });

  // --- PASS 2: Consolidate valid sources ---
  Object.values(allWorkflows).forEach(workflow => {
    workflow.sources.forEach(src => {
      if (classifySource(src).type === 'quarantine') return;
      let key = sanitizeTableName(src.primaryTable);
      if (!key) return;
      const canonicalKey = mergeMap[key] || key;
      if (!state.catalog.sources[canonicalKey]) {
        state.catalog.sources[canonicalKey] = {
          key:          canonicalKey,
          rawTable:     src.primaryTable,
          tableId:      canonicalKey.toLowerCase(),  // used by both platforms (no CLUSTER BY / USING DELTA here)
          fields:       {},
          workflows:    [],
          queries:      [],
          fieldConflicts: [],
          mergedFrom:   []
        };
      }
      const entry = state.catalog.sources[canonicalKey];
      if (key !== canonicalKey && !entry.mergedFrom.includes(key)) { entry.mergedFrom.push(key); }
      if (!entry.workflows.includes(workflow.name)) { entry.workflows.push(workflow.name); }
      if (src.rawQuery && !entry.queries.includes(src.rawQuery)) { entry.queries.push(src.rawQuery); }
      src.fields.forEach(f => {
        if (!f.name) return;
        const fKey  = f.name.toUpperCase();
        const pType = mapToPlatformType(f.type, f.size, f.scale, platformSql);
        if (!entry.fields[fKey]) {
          entry.fields[fKey] = { name: f.name, alteryxType: f.type, platformType: pType, size: f.size, scale: f.scale, workflows: [workflow.name], conflict: false };
        } else {
          if (!entry.fields[fKey].workflows.includes(workflow.name)) { entry.fields[fKey].workflows.push(workflow.name); }
          if (entry.fields[fKey].platformType !== pType) {
            entry.fields[fKey].conflict = true;
            const conflict = { table: canonicalKey, field: f.name, type1: entry.fields[fKey].platformType, type2: pType };
            state.catalog.conflicts.push(conflict);
            entry.fieldConflicts.push(conflict);
            entry.fields[fKey].platformType = resolveTypeConflict(entry.fields[fKey].platformType, pType, platformSql);
          }
        }
      });
    });
  });
}

function resolveTypeConflict(type1, type2, platformSql) {
  // Prefer the wider / more permissive type
  const isString = t => /^(VARCHAR|STRING)/i.test(t);
  if (isString(type1)) return type1;
  if (isString(type2)) return type2;
  return type1; // fallback: keep existing
}

// Map Alteryx field type → platform-specific SQL type
function mapToPlatformType(alteryxType, size, scale, sql) {
  const types = sql.types;
  const maxSize = parseInt(size) || (sql._varcharMax ? parseInt(sql._varcharMax) : null);

  switch (alteryxType) {
    case 'V_WString': case 'V_String': {
      const sz = Math.min(parseInt(size) || (sql.types._varcharDef ? parseInt(sql.types._varcharDef) : 65535), sql.types._varcharMax ? parseInt(sql.types._varcharMax) : 65535);
      if (types.V_WString === 'STRING') return 'STRING';
      return `VARCHAR(${sz})`;
    }
    case 'WString': case 'String': {
      const sz = Math.min(parseInt(size) || 255, sql.types._varcharMax ? parseInt(sql.types._varcharMax) : 65535);
      if (types.WString === 'STRING') return 'STRING';
      return `VARCHAR(${sz})`;
    }
    case 'FixedDecimal': {
      const tmpl = types.FixedDecimal;
      return tmpl.replace('{size}', size || 38).replace('{scale}', scale || 10);
    }
    default: {
      const mapped = types[alteryxType];
      if (mapped) return mapped;
      return types._default || 'STRING';
    }
  }
}
