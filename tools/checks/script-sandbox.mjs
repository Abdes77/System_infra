// The local stand-in of the script sandbox and process spawning stay out of production code
// (design section 5, spec Q19.7). It complements `egress-only` (which refuses child_process in
// server code outside its allow list): this check is stricter, two files only. It fails on an
// import, `export ... from`, `require(...)` or literal `import(...)` of
//  1. `@erp/script-sandbox/testing` in any file of apps/** or packages/** outside test code, and
//  2. `child_process` or `node:child_process` in packages/*/src, apps/*/server, apps/*/api,
//     apps/*/src and apps/worker, outside the two files named in CHILD_PROCESS_HOMES.
// Comments do not count, nor do strings that are not the argument of an import. Test code is
// decided by `isTestPath` of lib.mjs, the rule `egress-only` uses.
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
const TESTING = '@erp/script-sandbox/testing';
const CHILD_PROCESS = new Set(['child_process', 'node:child_process']);
// The files that spawn a process, each by its full path; no other file of the scope imports
// child_process, so nothing else is excused.
const CHILD_PROCESS_HOMES = new Set([
  // The local stand-in process, for development and tests only (T19AS06).
  'packages/script-sandbox/src/local.ts',
  // The reading process of documents, in production too: the owner allowed this one file on
  // 22 December 2026 (docs/DECISIONS.md, track TIMPU1; TIMPU1S14).
  'packages/intake-docs/src/process/host.ts',
]);

/** Production code that may not spawn processes. */
function inSpawnScope(rel) {
  const [top, name, sub] = rel.split('/');
  if (top === 'packages') return sub === 'src';
  if (top === 'apps') return name === 'worker' || ['server', 'api', 'src'].includes(sub);
  return false;
}

/** The module names a source text imports, as `{ at, name }` (comments and other strings out). */
function moduleNames(text) {
  const toks = tokens(text);
  const out = [];
  for (let i = 1; i < toks.length; i++) {
    const t = toks[i];
    const prev = toks[i - 1];
    if (!t.string || prev.string) continue;
    // Text between the keyword and the opening quote, comments out (`import(/* c */ 'x')`):
    // spaces only, or spaces around one `(`.
    const gap = text
      .slice(prev.at + prev.text.length, t.at - 1)
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
    if (['from', 'import'].includes(prev.text) && /^\s*$/.test(gap))
      out.push({ at: t.at, name: t.text });
    else if (['require', 'import'].includes(prev.text) && /^\s*\(\s*$/.test(gap)) {
      out.push({ at: t.at, name: t.text });
    }
  }
  return out;
}

const errors = [];
let scanned = 0;
for (const rel of sourceFiles(root, { extensions: codeExtensions })) {
  if (isTestPath(rel)) continue;
  const text = read(root, rel);
  if (!text.includes(TESTING) && !text.includes('child_process')) continue;
  scanned++;
  for (const { at, name } of moduleNames(text)) {
    const where = `${rel}:${lineOf(text, at)}`;
    if (name === TESTING) {
      errors.push(`${where}: imports ${TESTING} outside test code`);
    } else if (CHILD_PROCESS.has(name) && inSpawnScope(rel) && !CHILD_PROCESS_HOMES.has(rel)) {
      errors.push(
        `${where}: imports ${name}; only ${[...CHILD_PROCESS_HOMES].join(' and ')} may spawn processes`,
      );
    }
  }
}

finish(
  'script-sandbox',
  errors,
  `${scanned} files that name the stand-in or child_process, none misplaced`,
);
