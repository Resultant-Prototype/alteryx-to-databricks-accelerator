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
