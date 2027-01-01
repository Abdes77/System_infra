// Fails when a file names the mark `erp.checklist_removal` in code. The mark lets the rows of a locked
// checklist go (migrations 5002 and 5004), so only one file sets it:
// packages/server/src/checklists/erase.ts, which also lets go of the files, and whose callers write the
// audit row a restore needs. In TypeScript and JavaScript only strings are read (comments are not
// code), in SQL the text without `--` comments. Capital letters do not matter, as PostgreSQL takes
// the name of a setting in any case. Tests may set the mark, for they prove what it does.
import {
  codeExtensions,
  finish,
  isTestPath,
  lineOf,
  read,
  rootFromArgs,
  sourceFiles,
  tokens,
} from './lib.mjs';

const root = rootFromArgs();
const MARK = /\bchecklist_removal\b/gi;
const HOME = 'packages/server/src/checklists/erase.ts';
const ALLOWED = new Set([
  HOME,
  'packages/db/migrations/tenant/5002_checklists.sql',
  'packages/db/migrations/tenant/5004_checklist_answers.sql',
]);
const allowed = (rel) => ALLOWED.has(rel) || isTestPath(rel) || rel.startsWith('tools/checks/');

/** SQL without its `--` comments; two dashes inside a string begin none. */
const withoutComments = (sql) =>
  sql.replace(/'[^']*'|--[^\n]*/g, (m) => (m.startsWith('--') ? ' '.repeat(m.length) : m));

/** The offsets in `text` at which the mark is named. */
function hits(rel, text) {
  const parts = rel.endsWith('.sql')
    ? [{ at: 0, text: withoutComments(text) }]
    : tokens(text).filter((t) => t.string);
  return parts.flatMap((part) => [...part.text.matchAll(MARK)].map((m) => part.at + m.index));
}

const errors = [];
const files = sourceFiles(root, {
  extensions: [...codeExtensions, '.sql'],
  folders: ['apps', 'packages', 'tools', 'templates'],
});
for (const rel of files) {
  if (allowed(rel)) continue;
  const text = read(root, rel);
  for (const at of hits(rel, text)) {
    errors.push(`${rel}:${lineOf(text, at)}: names the mark of a removal; only ${HOME} sets it`);
  }
}
finish('checklist-erase-mark', errors, `${files.length} files`);
