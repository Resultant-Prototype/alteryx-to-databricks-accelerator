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
// Deterministic: every rewrite is a fixed rule. Anything it cannot map is
// left in place and tagged with a REVIEW comment so a person (or the
// optional LLM assist) can finish it.
// =============================================================

// Alteryx functions with no rule below. If one survives translation, the
// expression is tagged for review instead of failing silently on the warehouse.
const ALTERYX_ONLY_FUNCTIONS = [
  'DateTime\\w*', 'ToDate', 'ToDateTime', 'ToNumber', 'ToString', 'IIF', 'IsEmpty', 'IsNull',
  'IsNumber', 'IsString', 'IsInteger', 'FindString', 'PadLeft', 'PadRight', 'Substring',
  'Contains', 'StartsWith', 'EndsWith', 'REGEX_\\w+', 'Switch', 'TitleCase', 'ReplaceChar',
  'ReplaceFirst', 'GetWord', 'CountWords', 'StripQuotes', 'ReverseString', 'GetVal', 'GetPart',
  'CharFromInt', 'CharToInt', 'HexToNumber', 'IntToHex', 'UrlEncode', 'MD5_ASCII', 'MD5_UNICODE',
  'MD5_UTF8', 'UuidCreate', 'RandInt', 'SmartRound', 'CompareDigits', 'ConvertToCodePage',
  'ConvertFromCodePage', 'Binary\\w+', 'ShiftLeft', 'ShiftRight', 'File\\w+', 'Message',
  'DecomposeUnicodeForMatch', 'Average', 'Median', 'Mode'
];

// Split the argument list of the call whose "(" is at openIdx.
// Respects nested parens and '...', "...", `...` quoting. Returns { args, end } or null.
function splitCallArgs(s, openIdx) {
  const args = [];
  let depth = 0, quote = null, start = openIdx + 1;
  for (let i = openIdx + 1; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') {
      if (depth === 0) {
        const last = s.slice(start, i).trim();
        if (last !== '' || args.length > 0) args.push(last);
        return { args, end: i };
      }
      depth--;
    } else if (c === ',' && depth === 0) { args.push(s.slice(start, i).trim()); start = i + 1; }
  }
  return null;
}

// Rewrite every call to `name` (case-insensitive), innermost and rightmost first,
// so nested calls are already translated when their parent is rewritten.
// fn(args) returns replacement text, or null to leave that call untouched.
function rewriteCalls(s, name, fn) {
  const re = new RegExp(`(^|[^\\w.\`"])(${name})\\s*\\(`, 'gi');
  const hits = [];
  let m;
  while ((m = re.exec(s)) !== null) {
    hits.push({ start: m.index + m[1].length, open: re.lastIndex - 1 });
    re.lastIndex = m.index + m[1].length + 1;
  }
  for (let i = hits.length - 1; i >= 0; i--) {
    const call = splitCallArgs(s, hits[i].open);
    if (!call) continue;
    const out = fn(call.args);
    if (out == null) continue;
    s = s.slice(0, hits[i].start) + out + s.slice(call.end + 1);
  }
  return s;
}

// Apply fn to the parts of s outside quoted literals and quoted identifiers.
function mapOutsideQuotes(s, fn) {
  return s.split(/('(?:[^']|'')*'|"[^"]*"|`[^`]*`)/).map((part, i) => i % 2 ? part : fn(part)).join('');
}

// Replace top-level (depth 0) occurrences of `+` outside quotes with `||`.
function topLevelPlusToConcat(s) {
  let out = '', depth = 0, quote = null;
  for (const c of s) {
    if (quote) { if (c === quote) quote = null; out += c; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; out += c; continue; }
    if (c === '(') depth++;
    if (c === ')') depth--;
    out += (c === '+' && depth === 0) ? '||' : c;
  }
  return out;
}

const isLiteral = a => /^'(?:[^']|'')*'$/.test(a);
const literalValue = a => a.slice(1, -1).replace(/''/g, "'");
const ALTERYX_UNITS = { year: 'YEAR', month: 'MONTH', week: 'WEEK', day: 'DAY', hour: 'HOUR', minute: 'MINUTE', second: 'SECOND' };
function dateUnit(arg) {
  if (!isLiteral(arg)) return null;
  const u = literalValue(arg).trim().toLowerCase().replace(/s$/, '');
  return ALTERYX_UNITS[u] || null;
}

// Alteryx %-style date format → platform format string
function remapDateFmt(fmt, sql) {
  const spark = { Y: 'yyyy', y: 'yy', m: 'MM', d: 'dd', e: 'd', H: 'HH', I: 'hh', M: 'mm', S: 'ss', p: 'a',
                  B: 'MMMM', b: 'MMM', h: 'MMM', A: 'EEEE', a: 'EEE', j: 'DDD' };
  const snow  = { Y: 'YYYY', y: 'YY', m: 'MM', d: 'DD', H: 'HH24', I: 'HH12', M: 'MI', S: 'SS', p: 'AM',
                  B: 'MMMM', b: 'MON', h: 'MON', a: 'DY' };
  const map = sql.dateFormatFmtStyle === 'spark' ? spark : snow;
  return fmt.replace(/%([A-Za-z])/g, (whole, k) => map[k] || whole);
}

// opts.stringResult: the formula's output field is a string, so a top-level `+` is concatenation
function translateAlteryxFormula(expr, sql, opts = {}) {
  if (!expr) return 'NULL';
  let s = expr;
  const dbx = sql.fieldQuote === '`';

  // 0. Alteryx comments (// to end of line) carry no logic
  s = s.split('\n').map(line => line.replace(/\/\/.*$/, '')).join('\n').trim();
  if (!s) return 'NULL';

  // 1-2. Split into Alteryx string literals and code. In code, [Field Name] becomes a
  //      quoted identifier; every literal ("x" or 'x') becomes a single-quoted SQL literal.
  //      Doing both in one pass keeps brackets inside literals (regex classes) intact.
  //      Field names may themselves contain quotes ([Mat 100" Steel]), so brackets are tokens too.
  s = s.split(/(\[[^\]]*\]|"[^"]*"|'[^']*')/).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part[0] === '[') return quoteField(part.slice(1, -1), sql);
    return `'${part.slice(1, -1).replace(/'/g, "''")}'`;
  }).join('');

  // 3. Logical operators and control flow (outside literals)
  s = mapOutsideQuotes(s, part => part
    .replace(/&&/g, ' AND ').replace(/\|\|/g, ' OR ').replace(/!(?!=)/g, 'NOT ')
    .replace(/\bELSEIF\b/gi, 'WHEN').replace(/\bIF\b/gi, 'CASE WHEN').replace(/\bENDIF\b/gi, 'END'));
  // ELSEIF was turned into WHEN before IF, so "CASE WHEN" only opens real IF blocks

  // 4. Functions. Each rule is fixed; null means "leave it for review".
  const castNum = a => sql.castNumberFn.replace('{arg}', a);
  const castStr = a => sql.castStringFn.replace('{arg}', a);
  const rules = [
    // Conditionals and nulls
    ['IIF',      a => a.length === 3 ? `${sql.iifFn || 'IFF'}(${a[0]}, ${a[1]}, ${a[2]})` : null],
    ['Switch',   a => {
      if (a.length < 2) return null;
      const whens = [];
      for (let i = 2; i + 1 < a.length; i += 2) whens.push(`WHEN ${a[i]} THEN ${a[i + 1]}`);
      return `CASE ${a[0]} ${whens.join(' ')} ELSE ${a[1]} END`;
    }],
    ['IsNull',   a => a.length === 1 ? `(${a[0]} IS NULL)` : null],
    ['IsEmpty',  a => a.length === 1 ? `(${a[0]} IS NULL OR ${castStr(a[0])} = '')` : null],
    ['Null',     a => a.length === 0 ? 'NULL' : null],
    // Type conversion
    ['ToNumber', a => a.length >= 1 ? castNum(a[0]) : null],
    ['ToString', a => a.length === 1 ? castStr(a[0]) : a.length === 2 ? castStr(`ROUND(${a[0]}, ${a[1]})`) : null],
    ['ToDate',   a => a.length === 1 ? `TO_DATE(${a[0]})` : null],
    ['ToDateTime', a => a.length === 1 ? `TO_TIMESTAMP(${a[0]})` : null],
    // Dates
    ['DateTimeToday', a => a.length === 0 ? sql.currentDate : null],
    ['DateTimeNow',   a => a.length === 0 ? sql.currentTimestamp : null],
    ['DateTimeStart', a => a.length === 0 ? sql.currentTimestamp : null],
    ['DateTimeFirstOfMonth', a => a.length === 0 ? `DATE_TRUNC('MONTH', ${sql.currentDate})` : null],
    ['DateTimeLastOfMonth',  a => a.length === 0 ? `LAST_DAY(${sql.currentDate})` : null],
    ['DateTimeYear',   a => a.length === 1 ? `YEAR(${a[0]})` : null],
    ['DateTimeMonth',  a => a.length === 1 ? `MONTH(${a[0]})` : null],
    ['DateTimeDay',    a => a.length === 1 ? `DAY(${a[0]})` : null],
    ['DateTimeHour',   a => a.length === 1 ? `HOUR(${a[0]})` : null],
    ['DateTimeMinutes', a => a.length === 1 ? `MINUTE(${a[0]})` : null],
    ['DateTimeSeconds', a => a.length === 1 ? `SECOND(${a[0]})` : null],
    ['DateTimeAdd',  a => { const u = a.length === 3 && dateUnit(a[2]); return u ? `DATEADD(${u}, ${a[1]}, ${a[0]})` : null; }],
    // Alteryx DateTimeDiff(a, b) is a minus b, so b is the start date
    ['DateTimeDiff', a => { const u = a.length === 3 && dateUnit(a[2]); return u ? `DATEDIFF(${u}, ${a[1]}, ${a[0]})` : null; }],
    ['DateTimeTrim', a => {
      if (a.length !== 2 || !isLiteral(a[1])) return null;
      const t = literalValue(a[1]).toLowerCase();
      if (t === 'firstofmonth' || t === 'month') return `DATE_TRUNC('MONTH', ${a[0]})`;
      if (t === 'lastofmonth') return `LAST_DAY(${a[0]})`;
      const u = ALTERYX_UNITS[t.replace(/s$/, '')];
      return u ? `DATE_TRUNC('${u}', ${a[0]})` : null;
    }],
    ['DateTimeParse', a => {
      if (a.length !== 2 || !isLiteral(a[1])) return null;
      const fmt = remapDateFmt(literalValue(a[1]), sql);
      return `${dbx ? 'TO_DATE' : 'TRY_TO_DATE'}(${a[0]}, '${fmt}')`;
    }],
    ['DateTimeFormat', a => {
      if (a.length !== 2 || !isLiteral(a[1])) return null;
      const f = literalValue(a[1]);
      // %w = weekday number, 0 = Sunday
      if (f === '%w') return castStr(dbx ? `DAYOFWEEK(${a[0]}) - 1` : `DAYOFWEEK(${a[0]})`);
      return sql.dateFormatFn.replace('{arg}', a[0]).replace('{fmt}', `'${remapDateFmt(f, sql)}'`);
    }],
    // Strings (Alteryx positions are 0-based, SQL is 1-based)
    ['FindString', a => a.length === 2 ? `(POSITION(${a[1]} IN ${a[0]}) - 1)` : null],
    ['Substring',  a => {
      if (a.length < 2) return null;
      const start = /^\d+$/.test(a[1]) ? String(Number(a[1]) + 1) : `(${a[1]}) + 1`;
      return a.length === 3 ? `SUBSTR(${a[0]}, ${start}, ${a[2]})` : `SUBSTR(${a[0]}, ${start})`;
    }],
    ['PadLeft',   a => a.length === 3 ? `LPAD(${a[0]}, ${a[1]}, ${a[2]})` : null],
    ['PadRight',  a => a.length === 3 ? `RPAD(${a[0]}, ${a[1]}, ${a[2]})` : null],
    ['TitleCase', a => a.length === 1 ? `INITCAP(${a[0]})` : null],
    ['Trim',      a => a.length === 1 ? `TRIM(${a[0]})` : a.length === 2 ? (dbx ? `TRIM(BOTH ${a[1]} FROM ${a[0]})` : `TRIM(${a[0]}, ${a[1]})`) : null],
    ['TrimLeft',  a => a.length === 1 ? `LTRIM(${a[0]})` : a.length === 2 ? (dbx ? `TRIM(LEADING ${a[1]} FROM ${a[0]})` : `LTRIM(${a[0]}, ${a[1]})`) : null],
    ['TrimRight', a => a.length === 1 ? `RTRIM(${a[0]})` : a.length === 2 ? (dbx ? `TRIM(TRAILING ${a[1]} FROM ${a[0]})` : `RTRIM(${a[0]}, ${a[1]})`) : null],
    ['Length',    a => a.length === 1 ? `LENGTH(${a[0]})` : null],
    ['Upper',     a => a.length === 1 ? `UPPER(${a[0]})` : null],
    ['Lower',     a => a.length === 1 ? `LOWER(${a[0]})` : null],
    ['Left',      a => a.length === 2 ? `LEFT(${a[0]}, ${a[1]})` : null],
    ['Right',     a => a.length === 2 ? `RIGHT(${a[0]}, ${a[1]})` : null],
    // Contains/StartsWith/EndsWith ignore case unless the third argument is 0
    ['Contains',   a => {
      if (a.length < 2 || a.length > 3) return null;
      return a[2] === '0' ? `(POSITION(${a[1]} IN ${a[0]}) > 0)` : `(POSITION(LOWER(${a[1]}) IN LOWER(${a[0]})) > 0)`;
    }],
    ['StartsWith', a => {
      if (a.length < 2 || a.length > 3) return null;
      const [x, t] = a[2] === '0' ? [a[0], a[1]] : [`LOWER(${a[0]})`, `LOWER(${a[1]})`];
      return `(LEFT(${x}, LENGTH(${t})) = ${t})`;
    }],
    ['EndsWith', a => {
      if (a.length < 2 || a.length > 3) return null;
      const [x, t] = a[2] === '0' ? [a[0], a[1]] : [`LOWER(${a[0]})`, `LOWER(${a[1]})`];
      return `(RIGHT(${x}, LENGTH(${t})) = ${t})`;
    }],
    // Regex (Alteryx REGEX_Match is a full match and ignores case by default)
    ['REGEX_Match', a => {
      if (a.length < 2 || !isLiteral(a[1])) return null;
      const ci = a[2] !== '0';
      const pat = literalValue(a[1]).replace(/'/g, "\\'");
      if (dbx) return `(${a[0]} RLIKE r'${ci ? '(?i)' : ''}^(?:${pat})$')`;
      return `REGEXP_LIKE(${a[0]}, '${pat.replace(/\\/g, '\\\\')}'${ci ? ", 'i'" : ''})`;
    }],
    ['REGEX_Replace', a => {
      if (!dbx || a.length < 3 || !isLiteral(a[1])) return null;
      const ci = a[3] !== '0';
      return `REGEXP_REPLACE(${a[0]}, r'${ci ? '(?i)' : ''}${literalValue(a[1]).replace(/'/g, "\\'")}', ${a[2]})`;
    }],
    // Numbers. Alteryx Round(x, 0.01) rounds to a multiple, not to N decimals.
    ['Round', a => a.length === 2 ? `(ROUND((${a[0]}) / (${a[1]})) * (${a[1]}))` : null],
    ['Min',   a => a.length >= 2 ? `LEAST(${a.join(', ')})` : null],
    ['Max',   a => a.length >= 2 ? `GREATEST(${a.join(', ')})` : null],
  ];
  for (const [name, fn] of rules) s = rewriteCalls(s, name, fn);

  // 5. String concatenation. A `+` next to a string literal is always concatenation;
  //    when the output field is a string, every top-level `+` is.
  const parts = s.split(/('(?:[^']|'')*'|"[^"]*"|`[^`]*`)/);
  const isStr = i => i >= 0 && i < parts.length && /^'/.test(parts[i]);
  s = parts.map((part, i) => {
    if (i % 2) return part;
    if (isStr(i - 1)) part = part.replace(/^\s*\+\s*/, ' || ');
    if (isStr(i + 1)) part = part.replace(/\s*\+\s*$/, ' || ');
    return part;
  }).join('');
  if (opts.stringResult) s = topLevelPlusToConcat(s);

  // 6. Anything Alteryx-specific that is left gets a REVIEW tag
  const leftovers = untranslatedFunctions(s);
  if (leftovers.length) s += ` /* REVIEW: Alteryx function not translated: ${leftovers.join(', ')} */`;
  return s;
}

// Alteryx-only function names still present in translated SQL (outside literals)
function untranslatedFunctions(s) {
  const found = new Set();
  const re = new RegExp(`(^|[^\\w.])(${ALTERYX_ONLY_FUNCTIONS.join('|')})\\s*\\(`, 'gi');
  mapOutsideQuotes(s, part => { let m; while ((m = re.exec(part)) !== null) found.add(m[2]); return part; });
  return [...found];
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
