// =============================================================
// SQL COMMON — Platform-aware helpers
// All functions accept a `sql` config object (from platform JSON)
// which drives dialect differences.
// =============================================================

// Quote a field name using the platform's quoting character
function quoteField(name, sql) {
  const q = sql.fieldQuote;
  if (!name) return `${q}${q}`;
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return name; // plain identifier — no quoting needed
  return `${q}${name}${q}`;
}

// Force-quote a field (always wrap, even plain identifiers) — used in GROUP BY, INSERT lists
function forceQuoteField(name, sql) {
  const q = sql.fieldQuote;
  return `${q}${name}${q}`;
}

// Sanitize a name to a safe SQL identifier (uppercase, no spaces/brackets)
function sanitizeTableName(name) {
  if (!name) return '';
  const clean = name.replace(/\[|\]/g, '').replace(/\s+/g, '_');
  const parts = clean.split('.');
  return parts[parts.length - 1].toUpperCase();
}

// Sanitize to lowercase identifier for table names in DDL
function sanitizeId(name) {
  return sanitizeTableName(name).toLowerCase();
}

// Map Alteryx Summarize action → platform aggregate function
function mapAggFunction(action, sql) {
  const fn = sql.aggFunctions[action] || sql.aggFunctions._default || 'SUM';
  return fn;
}

// Get the result SQL type for an aggregation action
function getAggResultType(action, sql) {
  return sql.aggResultTypes[action] || sql.aggResultTypes._default || 'DOUBLE';
}

// Build a fully qualified table reference
// Snowflake: DATABASE.SCHEMA.TABLE  |  Databricks: CATALOG.SCHEMA.TABLE
function qualifiedTable(namespace, schema, table) {
  return `${namespace}.${schema}.${table}`;
}

// =============================================================
// FORMULA TRANSLATOR — Alteryx expression → platform SQL
// =============================================================
function translateAlteryxFormula(expr, sql) {
  if (!expr) return 'NULL';
  let s = expr;

  // 1. Unwrap [Field Name] → quoted identifier or plain name
  const identifierTokens = new Set();
  s = s.replace(/\[([^\]]+)\]/g, (_, name) => {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return name;
    identifierTokens.add(name);
    return quoteField(name, sql);
  });

  // 2. Convert double-quoted string literals → single-quoted (both platforms use single quotes for literals)
  //    Skip anything already produced as a field identifier by step 1
  if (sql.fieldQuote === '"') {
    // Snowflake: double-quoted identifiers are already field refs — skip them
    s = s.replace(/"([^"]*)"/g, (match, inner) => {
      if (identifierTokens.has(inner)) return match;
      return `'${inner.replace(/'/g, "''")}'`;
    });
  }
  // Databricks: [Field] became `Field` — double-quotes in remaining text are literals
  if (sql.fieldQuote === '`') {
    s = s.replace(/"([^"]*)"/g, (_, inner) => `'${inner.replace(/'/g, "''")}'`);
  }

  // 3. Control flow
  s = s.replace(/\bIF\b/gi, 'CASE WHEN').replace(/\bTHEN\b/gi, 'THEN')
       .replace(/\bELSEIF\b/gi, 'WHEN').replace(/\bENDIF\b/gi, 'END');

  // 4. Conditional IIF — platform-specific function name
  const iifFn = sql.iifFn || 'IFF';
  s = s.replace(/\bIif\(([^,]+),\s*([^,]+),\s*([^)]+)\)/gi, `${iifFn}($1, $2, $3)`);

  // 5. DateTime functions — date format style differs by platform
  function remapDateFmt(fmt) {
    if (sql.dateFormatFmtStyle === 'spark') {
      return fmt.replace(/%Y/g,'yyyy').replace(/%y/g,'yy').replace(/%m/g,'MM').replace(/%d/g,'dd')
                .replace(/%H/g,'HH').replace(/%M/g,'mm').replace(/%S/g,'ss');
    }
    return fmt; // Snowflake uses format strings as-is
  }
  const dateFmtFn = sql.dateFormatFn
    .replace('{arg}', '$1').replace('{fmt}', "'$2'");
  s = s.replace(/DateTimeParse\(([^,]+),\s*'([^']+)'\)/gi, (_, a, f) => `TRY_TO_DATE(${a}, '${remapDateFmt(f)}')`.replace('TRY_TO_DATE', sql.fieldQuote === '`' ? 'TO_DATE' : 'TRY_TO_DATE'))
       .replace(/DateTimeYear\(([^)]+)\)/gi,   'YEAR($1)')
       .replace(/DateTimeMonth\(([^)]+)\)/gi,  'MONTH($1)')
       .replace(/DateTimeDay\(([^)]+)\)/gi,    'DAY($1)')
       .replace(/DateTimeFormat\(([^,]+),\s*'([^']+)'\)/gi, (_, a, f) => {
         return sql.dateFormatFn.replace('{arg}', a.trim()).replace('{fmt}', `'${remapDateFmt(f)}'`);
       })
       .replace(/DateTimeToday\(\)/gi, sql.currentDate)
       .replace(/DateTimeNow\(\)/gi,   sql.currentTimestamp);

  // 6. String functions
  s = s.replace(/\bTrimLeft\(([^,]+),\s*'([^']*)'\)/gi,  sql.fieldQuote === '`' ? "LTRIM('$2', $1)" : "LTRIM($1, '$2')")
       .replace(/\bTrimLeft\(([^)]+)\)/gi,   'LTRIM($1)')
       .replace(/\bTrimRight\(([^,]+),\s*'([^']*)'\)/gi, sql.fieldQuote === '`' ? "RTRIM('$2', $1)" : "RTRIM($1, '$2')")
       .replace(/\bTrimRight\(([^)]+)\)/gi,  'RTRIM($1)')
       .replace(/\bTrim\(([^)]+)\)/gi,       'TRIM($1)')
       .replace(/\bLeft\(([^,]+),\s*(\d+)\)/gi,  'LEFT($1, $2)')
       .replace(/\bRight\(([^,]+),\s*(\d+)\)/gi, 'RIGHT($1, $2)')
       .replace(/\bMid\(([^,]+),\s*(\d+),\s*(\d+)\)/gi, 'SUBSTR($1, $2, $3)')
       .replace(/\bLength\(([^)]+)\)/gi,     'LENGTH($1)')
       .replace(/\bUpper\(([^)]+)\)/gi,      'UPPER($1)')
       .replace(/\bLower\(([^)]+)\)/gi,      'LOWER($1)');

  // Contains — platform differs slightly
  if (sql.fieldQuote === '`') {
    s = s.replace(/\bContains\(([^,]+),\s*"([^"]+)"\)/gi, "($1 LIKE '%$2%')")
         .replace(/\bContains\(([^,]+),\s*'([^']+)'\)/gi, "($1 LIKE '%$2%')");
  } else {
    s = s.replace(/\bContains\(([^,]+),\s*'([^']+)'\)/gi,  "CONTAINS($1, '$2')")
         .replace(/\bContains\(([^,]+),\s*"([^"]+)"\)/gi,  "CONTAINS($1, '$2')");
  }

  // 7. String concatenation: + → ||
  const concatPattern = /(\w+|'[^']*'|`[^`]*`|"[^"]*")\s*\+\s*(\w+|'[^']*'|`[^`]*`|"[^"]*")/g;
  let prev;
  do { prev = s; s = s.replace(concatPattern, '$1 || $2'); } while (s !== prev);

  // 8. Type conversion
  s = s.replace(/\bToNumber\(([^)]+)\)/gi, sql.castNumberFn.replace('{arg}', '$1'))
       .replace(/\bToString\(([^)]+)\)/gi, sql.castStringFn.replace('{arg}', '$1'));

  // 9. Null / empty checks
  s = s.replace(/\bIsNull\(([^)]+)\)/gi,  '($1 IS NULL)')
       .replace(/\bIsEmpty\(([^)]+)\)/gi, "($1 IS NULL OR $1 = '')");

  return s;
}

// Alteryx filter expressions use the same syntax as formulas ([Field], "literal", IIF, IsEmpty)
function translateFilterExpression(expr, sql) {
  if (!expr) return '';
  return sql ? translateAlteryxFormula(expr, sql) : expr;
}

// Escape a value for use inside a single-quoted SQL string literal
function sqlString(value) {
  return String(value == null ? '' : value).replace(/'/g, "''");
}

// Table-level COMMENT clause, written after the column list.
// Databricks: COMMENT '...'   Snowflake: COMMENT = '...'
function tableCommentClause(text, sql) {
  const tmpl = sql.tableCommentSyntax || "COMMENT = '{c}'";
  return tmpl.replace('{c}', sqlString(text));
}

// TBLPROPERTIES clause (Databricks). Returns '' on platforms without it.
// props: ordered [key, value] pairs. sql.tblpropertiesExtra (object) is appended.
function buildTblProperties(sql, props) {
  if (!sql.tblproperties) return '';
  const all = [...props, ...Object.entries(sql.tblpropertiesExtra || {})];
  return `\nTBLPROPERTIES (\n    ${all.map(([k, v]) => `'${sqlString(k)}' = '${sqlString(v)}'`).join(',\n    ')}\n)`;
}

// Safe lowercase column alias for Gold / metric view names
function goldAlias(name) {
  return String(name || '').replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
}
