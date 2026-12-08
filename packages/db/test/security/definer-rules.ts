// The two rules of QSEC1.3 (autobuild/SPEC.md, step TSEC1S03) for every function that is
// SECURITY DEFINER or sets a search_path, whatever its schema and owner:
//
// Rule 1, the path: a search_path setting whose last entry is pg_temp, pg_temp nowhere else,
// every other entry a schema that exists, never "$user", in which no role but its owner (nor
// PUBLIC) may create.
// Rule 2, the types: the body names no type without its schema (2a to 2j below), so that no
// type a caller creates in its own temporary schema is ever looked up by the function.
//
// The rules read `prosrc` as text on purpose: they must also read dynamic SQL inside string
// literals, which a SQL parser does not look into. `definerFindings` is pure; `readCatalog`
// reads what it needs from one database.
import type { SqlRunner } from '../../src/contract.ts';

/** One function in scope, as `readCatalog` reads it from `pg_proc`. */
export interface ScopedFunction {
  /** `oid::regprocedure` printed with only `pg_catalog` on the search path. */
  name: string;
  language: string;
  definer: boolean;
  /** `proconfig`: `name=value` entries, or null. */
  config: string[] | null;
  /** `prosrc`. */
  src: string;
  /** `prosqlbody is not null`: a body stored parsed (`begin atomic`). */
  parsed: boolean;
}

export interface SchemaInfo {
  /** A temporary schema (`pg_temp_<n>`, `pg_toast_temp_<n>`). */
  temporary: boolean;
  /** The roles other than the owner (and `PUBLIC`) that may create objects in it. */
  creators: string[];
}

/** What the rules need to know of one database. */
export interface DatabaseInfo {
  schemas: Record<string, SchemaInfo>;
  /** Names of the non-composite, non-array types of `pg_type`. */
  types: string[];
}

export interface Catalog {
  functions: ScopedFunction[];
  db: DatabaseInfo;
}

const FUNCTIONS = `
  select p.oid::regprocedure::text as name, l.lanname::text as language,
         p.prosecdef as definer, p.proconfig::text[] as config, p.prosrc::text as src,
         p.prosqlbody is not null as parsed
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_language l on l.oid = p.prolang
   where n.nspname not in ('pg_catalog', 'information_schema')
     and n.nspname !~ '^pg_(toast_)?temp_'
     and (p.prosecdef
          or exists (select 1 from unnest(p.proconfig) c where c like 'search\\_path=%'))
   order by 1`;

// Who may create in a schema: grants in its ACL (PUBLIC included), and every role that is not
// a superuser and holds CREATE in effect (through a grant or a membership), the owner aside.
const SCHEMAS = `
  select n.nspname::text as name,
         n.nspname ~ '^pg_(toast_)?temp_' as temporary,
         array(
           select distinct x.who from (
             select case when a.grantee = 0 then 'PUBLIC'
                         else pg_get_userbyid(a.grantee)::text end as who
               from aclexplode(n.nspacl) a
              where a.privilege_type = 'CREATE' and a.grantee <> n.nspowner
             union
             select r.rolname::text
               from pg_roles r
              where not r.rolsuper and r.oid <> n.nspowner
                and has_schema_privilege(r.oid, n.oid, 'CREATE')
           ) x order by 1
         ) as creators
    from pg_namespace n
   order by 1`;

const TYPES = `
  select distinct t.typname::text as name
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
   where t.typtype <> 'c'
     and not exists (select 1 from pg_type e where e.typarray = t.oid)
     and n.nspname !~ '^pg_(toast_)?temp_'
   order by 1`;

/** Reads the functions in scope and the schema and type names of the connected database. */
export async function readCatalog(conn: SqlRunner): Promise<Catalog> {
  // With only pg_catalog on the path, regprocedure prints every other schema.
  await conn.query('set search_path = pg_catalog');
  const functions = await conn.query<ScopedFunction & Record<string, unknown>>(FUNCTIONS);
  const schemaRows = await conn.query<{ name: string; temporary: boolean; creators: string[] }>(
    SCHEMAS,
  );
  const typeRows = await conn.query<{ name: string }>(TYPES);
  const schemas: Record<string, SchemaInfo> = {};
  for (const s of schemaRows) schemas[s.name] = { temporary: s.temporary, creators: s.creators };
  return {
    functions: functions.map((f) => ({
      name: f.name,
      language: f.language,
      definer: f.definer,
      config: f.config,
      src: f.src,
      parsed: f.parsed,
    })),
    db: { schemas, types: typeRows.map((t) => t.name) },
  };
}

/** Every finding of every function in scope of the connected database. */
export async function catalogFindings(conn: SqlRunner): Promise<string[]> {
  const { functions, db } = await readCatalog(conn);
  return functions.flatMap((fn) => definerFindings(fn, db));
}

// ---------- the pure rules ----------

type Add = (rule: string, what: string) => void;

/** The SQL spellings of types that `pg_type` does not hold under these names. */
const SQL_TYPE_WORDS = [
  'int',
  'integer',
  'bigint',
  'smallint',
  'boolean',
  'decimal',
  'dec',
  'float',
  'real',
  'timestamp',
  'time',
  'interval',
  'character',
  'varchar',
  'char',
  'nchar',
  'bit',
];

/** Words that may stand between `)` and `(` without making the `(` a column definition list. */
const NOT_ALIAS = new Set(
  `all and any array as asc at between by case cast check collate conflict constraint cross
   current default delete desc distinct do else elsif end escape except exclude exists fetch
   filter first following for foreach foreign from full group groups having if ilike in include
   inner insert intersect into is isnull join key lateral left like limit loop natural next not
   notnull null nulls offset on only or order ordinality outer over overlaps partition perform
   preceding primary query raise range references return returning right row rows select set
   similar some tablesample then to unbounded union unique update using values when where while
   window with within without`.split(/\s+/),
);

const IDENT = String.raw`(?:"(?:[^"]|"")*"|[A-Za-z_\u0080-￿][\w$\u0080-￿]*)`;
const TAIL_IDENT = new RegExp(`${IDENT}$`);
const LIT = '\u0001';

/** A quoted identifier unquoted, an unquoted one in lower case (as PostgreSQL folds it). */
function identName(token: string): string {
  return token.startsWith('"') ? token.slice(1, -1).replaceAll('""', '"') : token.toLowerCase();
}

const isIdentChar = (c: string | undefined): boolean => c !== undefined && /[\w$\u0080-￿]/.test(c);

interface Literal {
  /** The text between the quotes, as written. */
  raw: string;
  /** The text the literal stands for (`''` read as `'`). */
  value: string;
  /** Where the literal stands in `code`. */
  at: number;
}

interface Lexed {
  /** The text outside literals and comments; each literal is one `\u0001`, a comment a space. */
  code: string;
  literals: Literal[];
}

/** Splits SQL or plpgsql text into code and string literals and drops the comments. */
function lex(src: string): Lexed {
  let code = '';
  const literals: Literal[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '-' && n === '-') {
      const end = src.indexOf('\n', i);
      i = end < 0 ? src.length : end;
      code += ' ';
      continue;
    }
    if (c === '/' && n === '*') {
      let depth = 1;
      let j = i + 2;
      while (j < src.length && depth > 0) {
        if (src.startsWith('/*', j)) {
          depth++;
          j += 2;
        } else if (src.startsWith('*/', j)) {
          depth--;
          j += 2;
        } else j++;
      }
      code += ' ';
      i = j;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      code += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === "'") {
      const last = code[code.length - 1];
      const escaped = (last === 'e' || last === 'E') && !isIdentChar(code[code.length - 2]);
      if (escaped) code = code.slice(0, -1);
      // A Unicode literal (`U&'…'`) is a string literal like any other: its prefix is no code.
      else if (/(?<![\w$\u0080-\uffff])u&$/i.test(code)) code = code.slice(0, -2);
      let j = i + 1;
      let value = '';
      while (j < src.length) {
        const ch = src[j] as string;
        if (escaped && ch === '\\') {
          value += src[j + 1] ?? '';
          j += 2;
          continue;
        }
        if (ch === "'") {
          if (src[j + 1] === "'") {
            value += "'";
            j += 2;
            continue;
          }
          break;
        }
        value += ch;
        j++;
      }
      literals.push({ raw: src.slice(i + 1, Math.min(j, src.length)), value, at: code.length });
      code += LIT;
      i = j + 1;
      continue;
    }
    if (c === '$' && !isIdentChar(src[i - 1])) {
      const tag = /^\$(?:[A-Za-z_\u0080-￿][\w\u0080-￿]*)?\$/.exec(src.slice(i))?.[0];
      if (tag) {
        const start = i + tag.length;
        const end = src.indexOf(tag, start);
        const content = end < 0 ? src.slice(start) : src.slice(start, end);
        literals.push({ raw: content, value: content, at: code.length });
        code += LIT;
        i = end < 0 ? src.length : end + tag.length;
        continue;
      }
    }
    code += c;
    i++;
  }
  return { code, literals };
}

/** Code as a finding shows it: literals as `'…'`, white space collapsed. */
function show(text: string): string {
  const shown = text.replaceAll(LIT, "'…'").replace(/\s+/g, ' ').trim();
  return shown.length > 80 ? `${shown.slice(0, 77)}...` : shown;
}

function showLiteral(raw: string): string {
  const shown = raw.replace(/\s+/g, ' ').trim();
  return `'${shown.length > 60 ? `${shown.slice(0, 57)}...` : shown}'`;
}

/** The index of the `(` that the `)` at `close` closes, or -1. */
function openOf(text: string, close: number): number {
  let depth = 0;
  for (let k = close; k >= 0; k--) {
    if (text[k] === ')') depth++;
    else if (text[k] === '(') {
      depth--;
      if (depth === 0) return k;
    }
  }
  return -1;
}

/** The index of the `)` that closes the `(` at `open`, or the end of the text. */
function closeOf(text: string, open: number): number {
  let depth = 0;
  for (let k = open; k < text.length; k++) {
    if (text[k] === '(') depth++;
    else if (text[k] === ')') {
      depth--;
      if (depth === 0) return k;
    }
  }
  return text.length;
}

/** Splits at the commas outside parentheses and brackets. */
function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let k = 0; k < text.length; k++) {
    const ch = text[k];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(text.slice(from, k));
      from = k + 1;
    }
  }
  parts.push(text.slice(from));
  return parts;
}

/** The identifier that ends `text` (white space aside), and the text before it. */
function lastIdent(text: string): { token: string; before: string } | null {
  const trimmed = text.trimEnd();
  // Only the tail is searched: an identifier is at most 63 bytes, quoted ones a little more.
  const from = Math.max(0, trimmed.length - 300);
  const m = TAIL_IDENT.exec(trimmed.slice(from));
  if (!m) return null;
  const index = from + m.index;
  // A word that is the tail of a longer identifier is not a word of its own.
  if (!m[0].startsWith('"') && isIdentChar(trimmed[index - 1])) return null;
  return { token: m[0], before: trimmed.slice(0, index) };
}

class Rules {
  private readonly types: Set<string>;

  constructor(
    private readonly db: DatabaseInfo,
    private readonly add: Add,
  ) {
    this.types = new Set(db.types);
  }

  /** A schema that a type may be qualified with: one of this database, not a temporary one. */
  schemaOk(name: string): boolean {
    const s = this.db.schemas[name];
    return s !== undefined && !s.temporary && name !== 'pg_temp';
  }

  /** True when `text` starts with `<schema>.<name>` and the schema is one `schemaOk` allows. */
  qualified(text: string): boolean {
    const m = new RegExp(`^\\s*(${IDENT})\\s*\\.\\s*["A-Za-z_\\u0080-\\uffff]`).exec(text);
    return m !== null && this.schemaOk(identName(m[1] as string));
  }

  // ---------- rule 1 ----------

  path(fn: ScopedFunction): void {
    const entry = (fn.config ?? []).find((c) => c.toLowerCase().startsWith('search_path='));
    if (entry === undefined) {
      this.add('1', 'no search_path');
      return;
    }
    const value = entry.slice('search_path='.length);
    const entries = splitPath(value);
    const last = entries.length - 1;
    if (entries[last] !== 'pg_temp') {
      this.add('1', `search_path "${value}" does not end with pg_temp`);
    }
    entries.forEach((name, k) => {
      if (name === 'pg_temp') {
        if (k !== last) this.add('1', `pg_temp before the end of search_path "${value}"`);
        return;
      }
      const schema = this.db.schemas[name];
      if (name === '$user') this.add('1', `"$user" in search_path "${value}"`);
      else if (schema === undefined) {
        this.add('1', `schema "${name}" of search_path "${value}" does not exist`);
      } else if (schema.temporary) {
        this.add('1', `temporary schema "${name}" in search_path "${value}"`);
      } else if (schema.creators.length > 0) {
        this.add(
          '1',
          `${schema.creators.join(', ')} may create in schema "${name}" of search_path "${value}"`,
        );
      }
    });
  }

  // ---------- rule 2 ----------

  body(src: string, plpgsql: boolean): void {
    const top = lex(src);
    // 2e reads everything but comments.
    if (top.code.includes('\\')) this.add('2e', 'a backslash outside string literals');
    for (const lit of top.literals) {
      if (lit.raw.includes('\\')) this.add('2e', `a backslash in ${showLiteral(lit.raw)}`);
    }
    // 2a, 2b and 2i read code and the text of every literal (dynamic SQL runs with the same
    // path); a literal's text holds the literals nested in it.
    this.textRules(top.code, '');
    for (const lit of top.literals) this.textRules(lit.raw, ' inside a string literal');
    this.codeRules(top, plpgsql, '', 0);
  }

  /** 2a, 2b, 2i: rules over code and literal text alike. */
  private textRules(text: string, where: string): void {
    // 2a: every `::` is followed by `<schema>.`.
    for (const m of text.matchAll(/::\s*/g)) {
      const rest = text.slice((m.index ?? 0) + m[0].length);
      if (!this.qualified(rest)) {
        const target = /^(?:"(?:[^"]|"")*"|[\w$.\u0080-\uffff]|\[\s*\])+/.exec(rest)?.[0];
        this.add('2a', `::${show(target ?? rest.slice(0, 20))}${where}`);
      }
    }
    // 2b: a cast is `::`.
    for (const m of text.matchAll(/(?<![\w$"\u0080-￿])cast\s*\(/gi)) {
      this.add('2b', `${m[0].replace(/\s+/g, '').toLowerCase()}${where}`);
    }
    // 2i: no statement that defines a type-bearing object.
    const defines = [
      /\bcreate\s+(?:or\s+replace\s+)?(?:(?:global|local)\s+)?(?:(?:temp|temporary|unlogged)\s+)?(?:recursive\s+)?(?:table|type|domain|function|procedure|aggregate|cast|operator|view|materialized\s+view|sequence)\b/gi,
      /\bcreate\s+foreign\s+table\b/gi,
      /\badd\s+(?:column|attribute)\b/gi,
      /\bprepare\s+(?:"(?:[^"]|"")*"|[\w$]+)\s*\(/gi,
      /\balter\s+table\b[^;]*?\badd\s+(?!column\b|constraint\b|primary\b|unique\b|check\b|foreign\b|exclude\b)[\w$"]/gi,
      /\balter\s+(?:(?:column|attribute)\s+)?(?:"(?:[^"]|"")*"|[\w$]+)\s+(?:set\s+data\s+)?type\b/gi,
      /\binto\s+(?:(?:temp|temporary|unlogged)\s+)(?:table\b)?|\binto\s+table\b/gi,
    ];
    for (const re of defines) {
      for (const m of text.matchAll(re)) this.add('2i', `"${show(m[0])}"${where}`);
    }
  }

  /** 2c, 2d, 2f, 2g, 2h, 2j: rules over code; also run over the SQL inside literals. */
  private codeRules(lexed: Lexed, plpgsql: boolean, where: string, depth: number): void {
    const { code } = lexed;
    if (plpgsql) this.declarations(code, where);
    for (const lit of lexed.literals) this.typedLiteral(code, lit.at, where);
    this.columnDefinitions(code, where);
    for (const m of code.matchAll(/(?<![\w$"])(xmltable|json_table)\s*\(/gi)) {
      this.add('2g', `${(m[1] as string).toLowerCase()}(${where}`);
    }
    this.typeClauses(code, where);
    for (const m of code.matchAll(/(?<![\w$"])cursor\s*\(/gi)) {
      const open = (m.index ?? 0) + m[0].length - 1;
      const params = code.slice(m.index, closeOf(code, open) + 1);
      this.add('2h', `cursor with parameters "${show(params)}"${where}`);
    }
    for (const m of code.matchAll(/\bis\s+(not\s+)?of\s*\(/gi)) {
      this.add('2j', `"${show(m[0]).toLowerCase()}"${where}`);
    }
    // The SQL inside each literal (dynamic SQL), read with the same rules; the body of a `do`
    // statement in it is plpgsql. 2a, 2b and 2i also read it without its comments, so that a
    // comment (`cast/**/(`) does not hide a breach from the reading of the raw text.
    if (depth >= 4) return;
    for (const lit of lexed.literals) {
      const before = code.slice(0, lit.at);
      const isDo = /(?<![\w$])do(?:\s+language\s+(?:plpgsql|"plpgsql"))?\s*$/i.test(before);
      const inner = lex(lit.value);
      this.textRules(inner.code, ' inside a string literal');
      this.codeRules(inner, isDo, ' inside a string literal', depth + 1);
    }
  }

  /** 2c: each declaration of each `declare … begin` section names its type with a schema. */
  private declarations(code: string, where: string): void {
    const word = (w: string) =>
      new RegExp(`(?<![\\w$"\\u0080-\\uffff])${w}(?![\\w$\\u0080-\\uffff])`, 'gi');
    for (const m of code.matchAll(word('declare'))) {
      const start = (m.index ?? 0) + m[0].length;
      const next = word('begin');
      next.lastIndex = start;
      const end = next.exec(code)?.index ?? code.length;
      for (const piece of code.slice(start, end).split(';')) {
        const decl = piece.trim();
        if (decl === '') continue;
        const d = new RegExp(`^(${IDENT})\\s+([\\s\\S]*)$`).exec(decl);
        const rest = (d?.[2] ?? '').replace(/^constant\s+/i, '');
        if (d && /^alias\s+for\b/i.test(rest)) continue;
        // A cursor; one with parameters is rule 2h.
        if (d && /^(?:no\s+)?(?:scroll\s+)?cursor\b/i.test(rest)) continue;
        if (!d || !this.qualified(rest)) this.add('2c', `declaration "${show(decl)}"${where}`);
      }
    }
  }

  /** 2d: no type name directly before the opening quote of a literal. */
  private typedLiteral(code: string, at: number, where: string): void {
    let before = code.slice(0, at).trimEnd();
    let mod = '';
    if (before.endsWith(')')) {
      const open = openOf(before, before.length - 1);
      if (open < 0) return;
      mod = before.slice(open);
      before = before.slice(0, open);
    }
    const last = lastIdent(before);
    if (!last) return;
    const prior = last.before.trimEnd();
    if (prior.endsWith('.')) return;
    const name = identName(last.token);
    const quoted = last.token.startsWith('"');
    let typeName = '';
    if (!quoted && name === 'zone' && /\b(?:with|without)\s+time$/i.test(prior)) {
      typeName = `${/(with|without)\s+time$/i.exec(prior)?.[1]?.toLowerCase()} time zone`;
    } else if (!quoted && name === 'precision' && /\bdouble$/i.test(prior)) {
      typeName = 'double precision';
    } else if (!quoted && name === 'varying' && /\b(?:character|char|bit)$/i.test(prior)) {
      typeName = `${/(\w+)$/.exec(prior)?.[1]} varying`;
    } else if (this.types.has(name) || (!quoted && SQL_TYPE_WORDS.includes(name))) {
      typeName = last.token;
    }
    if (typeName !== '') {
      this.add('2d', `${show(typeName + mod)} before a string literal${where}`);
    }
  }

  /** 2f: every type of a column definition list (`as t(a int4)`) carries a schema. */
  private columnDefinitions(code: string, where: string): void {
    for (let p = code.indexOf('('); p >= 0; p = code.indexOf('(', p + 1)) {
      const last = lastIdent(code.slice(0, p));
      if (!last) continue;
      const name = identName(last.token);
      const quoted = last.token.startsWith('"');
      let list = !quoted && name === 'as';
      if (!list) {
        const prior = last.before.trimEnd();
        const word = lastIdent(prior);
        // After `as` or `ordinality` any word is an alias, a keyword too (`as first(a int4)`);
        // after `)` a keyword (`over (`, `filter (`) is not.
        list =
          (word !== null &&
            !word.token.startsWith('"') &&
            ['as', 'ordinality'].includes(identName(word.token))) ||
          (prior.endsWith(')') && (quoted || !NOT_ALIAS.has(name)));
      }
      if (!list) continue;
      const content = code.slice(p + 1, closeOf(code, p));
      if (/^\s*(?:select|values|with|table|insert|update|delete|merge|\()/i.test(content)) continue;
      // A window definition (`window w as (partition by x order by y)`) is no column list.
      const windowSpec = new RegExp(
        `^\\s*(?:${IDENT}\\s+)?(?:(?:partition|order)\\s+by\\b|(?:rows|range|groups)\\s+(?:between|unbounded|current)\\b|$)`,
        'i',
      );
      if (windowSpec.test(content)) continue;
      for (const item of splitTop(content)) {
        const m = new RegExp(`^\\s*${IDENT}\\s+(\\S[\\s\\S]*)$`).exec(item);
        if (m && !this.qualified(m[1] as string)) {
          this.add('2f', `column definition "${show(item)}"${where}`);
        }
      }
    }
  }

  /** 2g, beside xmltable and json_table: the type clauses of xmlserialize and the JSON constructors. */
  private typeClauses(code: string, where: string): void {
    const opener =
      /(?<![\w$".])(xmlserialize|json_object|json_array|json_objectagg|json_arrayagg|json_serialize|json_scalar|json_query|json_value|json_exists|json)\s*\(/gi;
    for (const m of code.matchAll(opener)) {
      const fn = (m[1] as string).toLowerCase();
      const open = (m.index ?? 0) + m[0].length - 1;
      const content = code.slice(open + 1, closeOf(code, open));
      const clause = fn === 'xmlserialize' ? /\bas\s+/gi : /\breturning\s+/gi;
      for (const c of content.matchAll(clause)) {
        const rest = content.slice((c.index ?? 0) + c[0].length);
        if (!this.qualified(rest)) {
          this.add('2g', `${fn}(… ${show(c[0] + rest.split(/[\s,)]/)[0])}${where}`);
        }
      }
    }
  }
}

/** The entries of a search_path value: quoted ones as written, the others in lower case. */
function splitPath(value: string): string[] {
  const entries: string[] = [];
  let k = 0;
  while (k <= value.length) {
    while (value[k] === ' ') k++;
    let entry = '';
    if (value[k] === '"') {
      let j = k + 1;
      while (j < value.length) {
        if (value[j] === '"') {
          if (value[j + 1] === '"') {
            entry += '"';
            j += 2;
            continue;
          }
          break;
        }
        entry += value[j];
        j++;
      }
      k = j + 1;
      const comma = value.indexOf(',', k);
      k = comma < 0 ? value.length + 1 : comma + 1;
    } else {
      const comma = value.indexOf(',', k);
      const end = comma < 0 ? value.length : comma;
      entry = value.slice(k, end).trim().toLowerCase();
      k = end + 1;
    }
    entries.push(entry);
  }
  return entries;
}

/**
 * The findings of one function, one line each: `rule <id>: <what> in <function>`. Empty when
 * the function follows both rules.
 */
export function definerFindings(fn: ScopedFunction, db: DatabaseInfo): string[] {
  const out: string[] = [];
  const add: Add = (rule, what) => {
    const line = `rule ${rule}: ${what} in ${fn.name}`;
    if (!out.includes(line)) out.push(line);
  };
  const rules = new Rules(db, add);
  rules.path(fn);
  // A body stored parsed names its types by oid: nothing in it is looked up at run time.
  if (fn.parsed) return out;
  if (fn.language !== 'sql' && fn.language !== 'plpgsql') {
    add('2', `a body in language ${fn.language}, which the rules cannot read`);
    return out;
  }
  rules.body(fn.src, fn.language === 'plpgsql');
  return out;
}
