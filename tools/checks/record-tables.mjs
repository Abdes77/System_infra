// Fails when a file outside the record seam names one of the four record tables in code. The
// record tables (tenant.records, tenant.records_v2, tenant.record_index, tenant.record_index_v2)
// are named only through tableOf / indexTableOf of @erp/records, which follow each tenant's
// storage state; SQL that names them anywhere else would read or write the wrong table for a
// tenant in the other layout. In TypeScript and JavaScript only string and template-literal
// contents are read (comments are not code); in SQL the text without `--` comments is read.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { finish, lineOf, read, rootFromArgs, tokens } from './lib.mjs';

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

const errors = [];
const files = scanned();
for (const rel of files) {
  if (allowed(rel)) continue;
  const text = read(root, rel);
  for (const hit of hits(rel, text)) {
    errors.push(
      `${rel}:${lineOf(text, hit.at)}: names ${hit.table} outside the record seam (use tableOf / indexTableOf of @erp/records)`,
    );
  }
}
finish('record-tables', errors, `${files.length} files`);
