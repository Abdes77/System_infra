// No running server can read a document (question D12; TAS12): `node autobuild/checks/reader-off.mjs`.
// In the sources of the packages and apps, new files included, tests left out:
//   1. nothing outside @erp/intake-docs names its reading process;
//   2. nothing but the adapter names `registerDocumentReading`, and that only defines it;
//   3. @erp/intake-docs is imported for its types alone, never as a value, by `import()` or by a path.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ADAPTER = 'packages/server/src/adapters/document-reader.ts';
const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'packages/*/src/**', 'apps/**'],
  { maxBuffer: 1 << 28 },
)
  .toString()
  .split('\0')
  .filter((f) => /\.[cm]?[jt]sx?$/.test(f))
  .filter((f) => !f.startsWith('packages/intake-docs/') && !/\.(test|spec)\.|\/tests?\//.test(f));

const problems = [];
let read = 0;
for (const file of new Set(files)) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue; // Deleted, and not yet committed.
  }
  read++;
  if (!/intake-docs|registerDocumentReading|processRunner/.test(text)) continue;
  const say = (what) => problems.push(`${file}: ${what}`);
  if (/intake-docs\/(?:src\/)?process|\bprocessRunner\b/.test(text)) say('names the reading process');
  // In the adapter it stands once with a bracket: where it is defined.
  if (file !== ADAPTER && /registerDocumentReading/.test(text)) say('names registerDocumentReading');
  if (file === ADAPTER && text.match(/\bregisterDocumentReading\s*\(/g)?.length !== 1)
    say('calls registerDocumentReading');
  // A statement from its first word to its module; `import { type X }` still loads the module.
  for (const [statement, word] of text.matchAll(
    /^\s*(import|export)\b[^;'"]*['"][^'"\n]*intake-docs[^'"\n]*['"]/gm,
  ))
    if (!new RegExp(`^\\s*${word}\\s+type\\b`).test(statement)) say('imports a value of @erp/intake-docs');
  if (/\b(?:import|require|resolve)\s*\(\s*['"`][^'"`\n]*intake-docs/.test(text))
    say('loads @erp/intake-docs by a call');
}
if (read < 1000) problems.push(`only ${read} sources were found: the search itself is broken`);
if (problems.length) {
  console.log(`a running server could read documents:\n${problems.join('\n')}`);
  process.exit(1);
}
