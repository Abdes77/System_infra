// Fails when a file outside the log seam names one of the four log tables in code. The log tables
// (tenant.audit_log, tenant.outbox, tenant.audit_log_v2, tenant.outbox_v2) are reached only through
// the helpers of `logs.ts` in @erp/db, which follow the database's flag; SQL that names them
// anywhere else would read only one of the two tables in the other flag state. In TypeScript and
// JavaScript only string and template-literal contents are read (comments are not code); in SQL
// the text without `--` comments is read.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { finish, lineOf, read, rootFromArgs, tokens } from './lib.mjs';

const root = rootFromArgs();
const TABLE = /\btenant\.(audit_log|outbox|audit_log_v2|outbox_v2)\b/g;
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

// The places allowed to name a log table: @erp/db (its helpers, migrations and online steps), the
// tools that measure or rehearse, the checks with their fixtures, and every test. A folder named
// `test`, `tests`, `e2e` or `__tests__` counts as tests only outside a `src` folder: product code
// such as the test channel of the inbox (`packages/server/src/inbox/channels/test/`) is checked.
export function allowed(rel) {
  if (rel.startsWith('packages/db/src/')) return true;
  if (rel.startsWith('packages/db/migrations/')) return true;
  if (rel.startsWith('packages/db/online/')) return true;
  if (rel.startsWith('tools/perf/')) return true;
  if (rel.startsWith('tools/rehearse/')) return true;
  if (rel.startsWith('tools/kpi/')) return true;
  if (rel.startsWith('tools/checks/')) return true;
  const segments = rel.split('/');
  const firstSrc = segments.indexOf('src');
  const dirs = firstSrc === -1 ? segments.slice(0, -1) : segments.slice(0, firstSrc);
  if (dirs.some((s) => ['test', 'tests', 'e2e', '__tests__'].includes(s))) return true;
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

// The places a log table is named in a file, as `{ at, table }` offsets into `text`.
function hits(rel, text) {
  const out = [];
  const add = (source, offset) => {
    for (const m of source.matchAll(TABLE)) out.push({ at: offset + m.index, table: m[1] });
  };
  if (rel.endsWith('.sql')) add(sqlWithoutComments(text), 0);
  else for (const t of tokens(text)) if (t.string) add(t.text, t.at);
  return out;
}

const errors = [];
const files = scanned();
for (const rel of files) {
  if (allowed(rel)) continue;
  const text = read(root, rel);
  for (const hit of hits(rel, text)) {
    errors.push(
      `${rel}:${lineOf(text, hit.at)}: names ${hit.table} outside the log seam (use the helpers of logs.ts in @erp/db)`,
    );
  }
}
finish('log-tables', errors, `${files.length} files`);
