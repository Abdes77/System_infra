// Fails when a file outside the record seam names one of the four record tables in code. The
// record tables (tenant.records, tenant.records_v2, tenant.record_index, tenant.record_index_v2)
// are named only through tableOf / indexTableOf of @erp/records, which follow each tenant's
// storage state; SQL that names them anywhere else would read or write the wrong table for a
// tenant in the other layout. In TypeScript and JavaScript only string and template-literal
// contents are read (comments are not code); in SQL the text without `--` comments is read.
//
// It also refuses a migration that adds to tenant.records or tenant.records_v2 a column the renderer
// of generated tables (packages/db/src/generated/render.ts) does not hold: every such column is
// copied onto every generated table by its type, `not null` and default (docs/contracts/tenancy.md
// 8.4), so one outside the renderer's sets would fail that for every tenant.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { finish, lineOf, read, repoRoot, rootFromArgs, tokens } from './lib.mjs';

const root = rootFromArgs();
const TABLE = /\btenant\.(records|records_v2|record_index|record_index_v2)\b/g;
const folders = ['apps', 'packages', 'tools', 'templates'];
const skipDirs = new Set([
  'node_modules',
  'dist',
  '.turbo',
  'coverage',
  '.vite',
  'build',
  '.vercel',
]);
const codeExtensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'];

// The places allowed to name a record table: the record store and its copy engine, the
// migrations, the tools that measure or rehearse the layouts, the self-test's planted fault, the
// fixtures of the checks, and every test. The move list of @erp/db names every tenant table, both
// layouts of the record tables too, with its move policy; it builds no statement from the names.
export function allowed(rel) {
  if (rel.startsWith('packages/records/src/')) return true;
  if (rel === 'packages/db/src/records-split.ts') return true;
  if (rel === 'packages/db/src/copy/policies.ts') return true;
  if (rel.startsWith('packages/db/migrations/')) return true;
  if (rel.startsWith('tools/perf/')) return true;
  if (rel.startsWith('tools/records/')) return true;
  if (rel.startsWith('tools/rehearse/')) return true;
  if (rel === 'tools/kpi/k1-selftest.mjs') return true;
  if (rel.startsWith('tools/checks/')) return true;
  const segments = rel.split('/');
  if (segments.some((s) => ['test', 'tests', 'e2e', '__tests__'].includes(s))) return true;
  const name = segments[segments.length - 1];
  return /\.(test|spec)\./.test(name);
}

// Files under the four folders (never following symlinks), as paths relative to root.
function scanned() {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (!skipDirs.has(e.name)) walk(full);
      } else if (
        e.isFile() &&
        (e.name.endsWith('.sql') || codeExtensions.some((x) => e.name.endsWith(x)))
      ) {
        out.push(relative(root, full).split('\\').join('/'));
      }
    }
  };
  for (const d of folders) {
    const base = join(root, d);
    if (existsSync(base) && statSync(base).isDirectory()) walk(base);
  }
  return out;
}

// The SQL text with each `--` comment blanked out, line breaks kept so line numbers hold.
const sqlWithoutComments = (text) => text.replace(/--[^\n]*/g, (m) => ' '.repeat(m.length));

// The places a record table is named in a file, as `{ at, table }` offsets into `text`.
function hits(rel, text) {
  const out = [];
  const add = (source, offset) => {
    for (const m of source.matchAll(TABLE)) out.push({ at: offset + m.index, table: m[1] });
  };
  if (rel.endsWith('.sql')) add(sqlWithoutComments(text), 0);
  else for (const t of tokens(text)) if (t.string) add(t.text, t.at);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Columns added to the json records tables

const RENDERER = 'packages/db/src/generated/render.ts';

// The renderer's own sets, read from its source (always the repository's, also for a fixture):
// the column types and the defaults as the catalog spells them.
function rendererSets() {
  const text = read(repoRoot, RENDERER);
  const strings = (block) =>
    [...(block ?? '').matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)].map((m) => m[1] ?? m[2]);
  const types = /const BASE_TYPES\b[^{]*\{([^}]*)\}/.exec(text)?.[1];
  const names = [...(types ?? '').matchAll(/^\s*(?:'([^']+)'|(\w+)):/gm)].map((m) => m[1] ?? m[2]);
  const defaults = strings(/const FIXED_DEFAULTS = new Set\(\[([^\]]*)\]\)/.exec(text)?.[1]);
  const integer = /const INTEGER_DEFAULT = \/(.+)\/;/.exec(text)?.[1];
  if (names.length === 0 || defaults.length === 0 || !integer) {
    throw new Error(`${RENDERER}: BASE_TYPES, FIXED_DEFAULTS or INTEGER_DEFAULT cannot be read`);
  }
  return { types: new Set(names), defaults: new Set(defaults), integer: new RegExp(integer) };
}

const ALTER =
  /\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:"tenant"|tenant)\s*\.\s*(?:"(records|records_v2)"|(records_v2|records)\b)\s*\*?\s*/gi;
const ADD =
  /^add\s+(?!(?:constraint|primary|unique|check|foreign|exclude)\b)(?:column\s+)?(?:if\s+not\s+exists\s+)?("[^"]+"|\w+)\s+([\s\S]+)$/i;
const CLAUSE =
  'not\\s+null|null|default|collate|references|check|constraint|unique|primary|generated|storage|compression';
const TYPE = new RegExp(`^([\\s\\S]+?)(?=\\s+(?:${CLAUSE})\\b|$)`, 'i');
const DEFAULT = new RegExp(
  `^default\\s+('(?:[^']|'')*'(?:::\\w+)?|[^\\s'(]+(?:\\([^)]*\\))?|[\\s\\S]+?)(?=\\s+(?:${CLAUSE})\\b|$)`,
  'i',
);
// Other names of a type, to the one the catalog gives it.
const TYPE_NAMES = {
  int: 'integer',
  int4: 'integer',
  int8: 'bigint',
  bool: 'boolean',
  decimal: 'numeric',
  timestamptz: 'timestamp with time zone',
};
// Defaults the catalog writes in another way than a migration may, by the column's type.
const DEFAULT_TEXTS = { jsonb: { "'{}'": "'{}'::jsonb" }, text: { "''": "''::text" } };
const INT4_MAX = 2147483647;

// The actions of an `alter table` whose first one starts `body`, as `{ at, text }`: split at the
// commas outside quotes and parentheses, up to the statement's end.
function actions(body) {
  const out = [];
  let depth = 0;
  let quote = null;
  let from = 0;
  let k = 0;
  for (; k < body.length; k++) {
    const ch = body[k];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && (ch === ';' || ch === '$')) break;
    else if (depth === 0 && ch === ',') {
      out.push({ at: from, text: body.slice(from, k) });
      from = k + 1;
    }
  }
  out.push({ at: from, text: body.slice(from, k) });
  return out;
}

// Why the renderer does not hold a column of this definition (what follows its name), or null.
function notHeld(definition, sets) {
  let rest = definition.replace(/\s+/g, ' ').trim();
  const written = TYPE.exec(rest)[1];
  const type = TYPE_NAMES[written.toLowerCase()] ?? written.toLowerCase();
  if (!sets.types.has(type)) return `the type "${written}"`;
  rest = rest.slice(written.length).trim();
  let notNull = false;
  let fallback = null;
  while (rest !== '') {
    const nullable = /^(not )?null\b/i.exec(rest);
    const value = DEFAULT.exec(rest);
    if (nullable) notNull = nullable[1] !== undefined;
    else if (value) fallback = value[1];
    else return `the clause "${rest}"`;
    rest = rest.slice((nullable ?? value)[0].length).trim();
  }
  if (fallback === null || /^null$/i.test(fallback)) {
    // No default to copy; the rows a table holds would have no value for it.
    return notNull ? 'the default "none" beside not null' : null;
  }
  const text = DEFAULT_TEXTS[type]?.[fallback] ?? fallback.toLowerCase();
  const held = sets.integer.test(text) ? Number(text) <= INT4_MAX : sets.defaults.has(text);
  return held ? null : `the default "${fallback}"`;
}

function addedColumns(rel, text, sets) {
  const out = [];
  const sql = sqlWithoutComments(text).replace(/\/\*[\s\S]*?\*\//g, (m) =>
    m.replace(/[^\n]/g, ' '),
  );
  for (const m of sql.matchAll(ALTER)) {
    const start = m.index + m[0].length;
    // Inside a string (`execute '…'`) the statement ends with it and its quotes are doubled.
    const inString = (sql.slice(0, m.index).match(/'/g) ?? []).length % 2 === 1;
    const body = inString
      ? /^(?:[^']|'')*/.exec(sql.slice(start))[0].replaceAll("''", "'")
      : sql.slice(start);
    for (const action of actions(body)) {
      const lead = /^\s*/.exec(action.text)[0].length;
      const added = ADD.exec(action.text.trim());
      const why = added && notHeld(added[2], sets);
      if (!why) continue;
      const line =
        lineOf(text, start) + (body.slice(0, action.at + lead).match(/\n/g) ?? []).length;
      out.push(
        `${rel}:${line}: adds ${added[1].replaceAll('"', '')} to tenant.${(m[1] ?? m[2]).toLowerCase()} with ${why}, which the renderer of generated tables does not hold (${RENDERER})`,
      );
    }
  }
  return out;
}

const errors = [];
const files = scanned();
const sets = rendererSets();
for (const rel of files) {
  if (rel.startsWith('packages/db/migrations/') && rel.endsWith('.sql')) {
    errors.push(...addedColumns(rel, read(root, rel), sets));
  }
  if (allowed(rel)) continue;
  const text = read(root, rel);
  for (const hit of hits(rel, text)) {
    errors.push(
      `${rel}:${lineOf(text, hit.at)}: names ${hit.table} outside the record seam (use tableOf / indexTableOf of @erp/records)`,
    );
  }
}
finish('record-tables', errors, `${files.length} files`);
