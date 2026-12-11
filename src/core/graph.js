// =============================================================
// GRAPH TRAVERSAL — Phase 1.5
// Walks the connections[] array to build:
//   - Ordered join chain per workflow (which table joins to which)
//   - Collapsed Gold aggregations (multiple Summarize → one named table)
//   - Quarantine list for orphaned tools (no downstream connection)
//
// All functions are platform-agnostic. No SQL dialect here.
// Called from consolidateSources() in merger.js (extension point).
// =============================================================

/**
 * Build an adjacency map from the connections[] array.
 * Returns:
 *   downstream: { toolId → [toolId, ...] }   (who does this tool feed into)
 *   upstream:   { toolId → [toolId, ...] }   (who feeds into this tool)
 */
function buildAdjacency(connections) {
  const downstream = {};
  const upstream   = {};

  connections.forEach(({ fromId, toId }) => {
    if (!downstream[fromId]) downstream[fromId] = [];
    if (!upstream[toId])     upstream[toId]     = [];
    if (!downstream[fromId].includes(toId)) downstream[fromId].push(toId);
    if (!upstream[toId].includes(fromId))   upstream[toId].push(fromId);
  });

  return { downstream, upstream };
}

/**
 * Find all terminal nodes — tools with no outgoing connections.
 * These are the "leaves" of the graph (output anchors, Browse tools, etc.)
 */
function findTerminals(connections) {
  const hasDownstream = new Set(connections.map(c => c.fromId));
  const allNodes      = new Set([
    ...connections.map(c => c.fromId),
    ...connections.map(c => c.toId)
  ]);
  return [...allNodes].filter(id => !hasDownstream.has(id));
}

/**
 * Topological sort (Kahn's algorithm) — returns tool IDs in execution order.
 * Source tools come first; terminal tools come last.
 * Handles disconnected subgraphs gracefully.
 */
function topoSort(connections) {
  const { downstream, upstream } = buildAdjacency(connections);
  const allNodes = new Set([
    ...connections.map(c => c.fromId),
    ...connections.map(c => c.toId)
  ]);

  const inDegree = {};
  allNodes.forEach(id => { inDegree[id] = (upstream[id] || []).length; });

  const queue  = [...allNodes].filter(id => inDegree[id] === 0);
  const sorted = [];

  while (queue.length > 0) {
    const node = queue.shift();
    sorted.push(node);
    (downstream[node] || []).forEach(next => {
      inDegree[next]--;
      if (inDegree[next] === 0) queue.push(next);
    });
  }

  // Append any nodes in a cycle (shouldn't happen in valid yxmd, but guard anyway)
  allNodes.forEach(id => { if (!sorted.includes(id)) sorted.push(id); });
  return sorted;
}

/**
 * Resolve join chains for a single workflow.
 *
 * Returns an array of { joinToolId, leftSourceTable, rightSourceTable, leftKeys, rightKeys }
 * by tracing each Join tool's two upstream input ports back to the nearest source node.
 *
 * A "source node" here means any tool that was parsed as a DbInput/InputData source.
 */
function resolveJoinChain(workflow) {
  const { connections, joins, sources } = workflow;
  if (!connections || connections.length === 0 || joins.length === 0) return [];

  const sourceIds  = new Set(sources.map(s => s.toolId));
  const { upstream } = buildAdjacency(connections);

  // Build a set of all "transparent" tool IDs — Formula, Select, Filter, Union, Sort, Sample, etc.
  // These sit between sources and joins but don't change the lineage identity.
  const transparentIds = new Set([
    ...workflow.formulas.map(f => f.toolId),
    ...workflow.selects.map(s => s.toolId),
    ...workflow.filters.map(f => f.toolId),
    ...workflow.unions.map(u => u.toolId),
  ].filter(Boolean));

  // Walk upstream from a given toolId until we find a source tool (or exhaust the graph).
  // Passes through transparent tools (Formula, Select, Filter, Union) automatically.
  // Stops at Join tool boundaries — a Join's *output* is a derived stream, not a traceable source.
  function traceToSource(toolId, visited = new Set()) {
    if (visited.has(toolId)) return null;
    visited.add(toolId);

    // Found a source — done
    if (sourceIds.has(toolId)) {
      return sources.find(s => s.toolId === toolId) || null;
    }

    // Stop at Join tool boundaries (when not our starting point) —
    // a Join's output is a derived stream, not a traceable source.
    const isJoin = workflow.joins.some(j => j.toolId === toolId);
    if (isJoin && visited.size > 1) return null;

    // All other tool types (known transparent + unknown unparsed nodes like
    // Browse, Sort, TextInput, Output, AppendFields, etc.) — keep walking upstream.
    const parents = upstream[toolId] || [];
    for (const parent of parents) {
      const found = traceToSource(parent, visited);
      if (found) return found;
    }
    return null;
  }

  // Build full set of all known tool IDs (parsed tools only)
  const knownToolIds = new Set([
    ...sources.map(s => s.toolId),
    ...joins.map(j => j.toolId),
    ...workflow.formulas.map(f => f.toolId),
    ...workflow.selects.map(s => s.toolId),
    ...workflow.filters.map(f => f.toolId),
    ...workflow.unions.map(u => u.toolId),
    ...(workflow.aggregations || []).map(a => a.toolId),
    ...(workflow.macroRefs || []).map(m => m.toolId),
  ].filter(Boolean));

  // Any tool in connections[] that we never parsed is "unknown" — log it once for debugging
  const unknownIds = new Set();
  connections.forEach(c => {
    if (!knownToolIds.has(c.fromId)) unknownIds.add(c.fromId);
    if (!knownToolIds.has(c.toId))   unknownIds.add(c.toId);
  });
  if (unknownIds.size > 0) {
    console.log(`[Graph] Unknown tool IDs in "${workflow.name}" (unparsed nodes — Browse/Sort/Output/etc.): ${[...unknownIds].slice(0, 10).join(', ')}${unknownIds.size > 10 ? ` ...+${unknownIds.size - 10} more` : ''}`);
  }

  return joins.map(join => {
    // Connections into a Join tool use port names "Left" and "Right"
    // (stored in conn.toPort — already parsed in parser.js)
    const incomingLeft  = connections.filter(c => c.toId === join.toolId && c.toPort.toLowerCase() === 'left');
    const incomingRight = connections.filter(c => c.toId === join.toolId && c.toPort.toLowerCase() === 'right');

    const leftSrc  = incomingLeft.length  > 0 ? traceToSource(incomingLeft[0].fromId)  : null;
    const rightSrc = incomingRight.length > 0 ? traceToSource(incomingRight[0].fromId) : null;

    return {
      joinToolId:       join.toolId,
      leftKeys:         join.leftKeys,
      rightKeys:        join.rightKeys,
      leftSourceTable:  leftSrc  ? leftSrc.primaryTable  : null,
      rightSourceTable: rightSrc ? rightSrc.primaryTable : null,
      leftToolId:       leftSrc  ? leftSrc.toolId        : null,
      rightToolId:      rightSrc ? rightSrc.toolId       : null,
    };
  });
}

/**
 * Determine the ordered list of Bronze source tables that feed a Silver entity.
 * Returns sources in join-chain order: [primary, joined-table-1, joined-table-2, ...]
 *
 * Falls back to original workflow.sources order if graph resolution fails.
 */
function orderedSources(workflow) {
  const { connections, sources } = workflow;
  if (!connections || connections.length === 0 || sources.length <= 1) return sources;

  const sourceIds  = new Set(sources.map(s => s.toolId));
  const sorted     = topoSort(connections);

  // Return sources in the order they appear in the topo sort
  const ordered = sorted
    .filter(id => sourceIds.has(id))
    .map(id => sources.find(s => s.toolId === id))
    .filter(Boolean);

  // Append any sources not in the connection graph (orphaned inputs)
  sources.forEach(s => {
    if (!ordered.includes(s)) ordered.push(s);
  });

  return ordered.length > 0 ? ordered : sources;
}

/**
 * Collapse multiple Summarize tools in a workflow into a single Gold entity
 * when they share a common output path (i.e., they're on the same branch leading
 * to the same terminal).
 *
 * Returns: { goldName: string, aggregations: agg[] }[]
 * (Usually one entry per workflow, but multi-output workflows may produce more.)
 *
 * If graph data is insufficient, returns one entry per aggregation (current behaviour).
 */
function consolidateGoldAggregations(workflow) {
  const { connections, aggregations, name } = workflow;

  if (!aggregations || aggregations.length === 0) return [];
  if (!connections  || connections.length  === 0 || aggregations.length === 1) {
    // No graph data or single agg — return one entry per agg (legacy behaviour)
    return aggregations.map((agg, idx) => ({
      goldName:     `${sanitizeId(name)}_gold${aggregations.length > 1 ? `_${idx + 1}` : ''}`,
      aggregations: [agg],
    }));
  }

  const { downstream } = buildAdjacency(connections);
  const aggToolIds     = new Set(aggregations.map(a => a.toolId));
  const terminals      = new Set(findTerminals(connections));

  // Group Summarize tools by the terminal they eventually feed
  const groupByTerminal = {};
  aggregations.forEach(agg => {
    const terminal = _findTerminalFor(agg.toolId, downstream, terminals, new Set());
    const key      = terminal || `_orphan_${agg.toolId}`;
    if (!groupByTerminal[key]) groupByTerminal[key] = [];
    groupByTerminal[key].push(agg);
  });

  const groups = Object.values(groupByTerminal);

  if (groups.length === 1) {
    // All aggs share the same output → single Gold table, no number suffix
    return [{
      goldName:     `${sanitizeId(name)}_gold`,
      aggregations: groups[0],
    }];
  }

  // Multiple output branches → one Gold table per branch, numbered
  return groups.map((group, idx) => ({
    goldName:     `${sanitizeId(name)}_gold_${idx + 1}`,
    aggregations: group,
  }));
}

function _findTerminalFor(toolId, downstream, terminals, visited) {
  if (visited.has(toolId)) return null;
  visited.add(toolId);
  if (terminals.has(toolId)) return toolId;
  for (const next of (downstream[toolId] || [])) {
    const found = _findTerminalFor(next, downstream, terminals, visited);
    if (found) return found;
  }
  return null;
}

/**
 * Identify orphaned tools — present in a workflow's tool list but with no
 * downstream connection. These represent dead-end branches and should be
 * surfaced as warnings rather than generating SQL.
 *
 * Returns: string[] of toolIds that are orphaned
 */
function findOrphanedTools(workflow) {
  const { connections } = workflow;
  if (!connections || connections.length === 0) return [];

  const terminals = new Set(findTerminals(connections));
  const allToolIds = new Set([
    ...workflow.sources.map(s => s.toolId),
    ...workflow.joins.map(j => j.toolId),
    ...workflow.formulas.map(f => f.toolId),
    ...workflow.aggregations.map(a => a.toolId),
    ...workflow.filters.map(f => f.toolId),
  ].filter(Boolean));

  const connectedNodes = new Set([
    ...connections.map(c => c.fromId),
    ...connections.map(c => c.toId)
  ]);

  // A tool is orphaned if it exists in the workflow but has no connections at all
  return [...allToolIds].filter(id => !connectedNodes.has(id));
}
