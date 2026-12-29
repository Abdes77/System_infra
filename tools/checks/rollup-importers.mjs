// Fails when a file imports the maintenance code of stored totals and is not allowed to. That code
// (`@erp/records/rollup-maintenance`, packages/records/src/store/rollup/) reads every record of a
// type without a policy, so only the jobs, the staff procedures and the tools listed in
// tools/checks/rollup-importers.json (`[{ files, reason }]`; `*` within a folder, `**` across
// folders) may reach it. The entry answers counts, never values: whoever adds a file to the list
// keeps it so, and whoever adds an export to the entry too.
//
// Read are apps, packages, tools and templates, without tests. Every quoted path counts, in
// whatever way it is loaded (import, export from, import(), require, a type import, a comment that
// quotes one): the package entry, a relative path into the folder, and a path written out from the
// root. The record store itself (packages/records/src/store/, outside the folder) may load the two
// files a request needs, `store-totals.ts` and `switch-off.ts`, and nothing else of the folder:
// through one `export ... from` in a file of the store the maintenance code would otherwise reach
// every importer of `@erp/records` unseen.
import { readFileSync } from 'node:fs';
import { join, matchesGlob, posix } from 'node:path';
import {
  codeExtensions,
  finish,
  isTestPath,
  lineOf,
  read,
  repoRoot,
  rootFromArgs,
  sourceFiles,
} from './lib.mjs';

const root = rootFromArgs();
const ALLOW_FILE = 'tools/checks/rollup-importers.json';
const ENTRY = '@erp/records/rollup-maintenance';
const STORE = 'packages/records/src/store/';
const FOLDER = `${STORE}rollup`;
/** What the record store loads of the folder: the answer of a request, and the switch-off of a save. */
const REQUEST_SIDE = new Set([`${FOLDER}/store-totals.ts`, `${FOLDER}/switch-off.ts`]);
// The closing quote is not consumed: an apostrophe earlier in the line cannot hide a path.
const quoted = /(?<=(['"`]))([^'"`\n]+)(?=\1)/g;

const errors = [];

// The list stands beside this script, so the fixtures are judged by the real one.
const allowed = JSON.parse(readFileSync(join(repoRoot, ALLOW_FILE), 'utf8')).map((entry, i) => {
  for (const member of ['files', 'reason']) {
    if (typeof entry[member] !== 'string' || entry[member].trim() === '') {
      errors.push(`${ALLOW_FILE}: entry ${i + 1} has no ${member}`);
    }
  }
  return String(entry.files);
});

const isTest = (rel) =>
  isTestPath(rel) ||
  (rel.startsWith('tools/') && (/\/test\//.test(rel) || /\.test\.[cm]?[jt]sx?$/.test(rel)));

/** True when `path`, from the root, is the folder or lies in it. */
const inFolder = (path) => path === FOLDER || path.startsWith(`${FOLDER}/`);

function reaches(rel, spec) {
  if (spec === ENTRY || spec.startsWith(`${ENTRY}/`)) return true;
  if (/^\.{1,2}\//.test(spec)) {
    const target = posix.normalize(posix.join(posix.dirname(rel), spec));
    return inFolder(target) && !(rel.startsWith(STORE) && REQUEST_SIDE.has(target));
  }
  const path = spec.replace('@erp/records/', 'packages/records/');
  const at = path.lastIndexOf('packages/records/');
  return at !== -1 && inFolder(path.slice(at));
}

const files = sourceFiles(root, {
  folders: ['apps', 'packages', 'tools', 'templates'],
  extensions: codeExtensions,
  skip: (rel) => rel === 'tools/checks' || rel === FOLDER || isTest(rel),
});
let importers = 0;
for (const rel of files) {
  const text = read(root, rel);
  const hits = [...text.matchAll(quoted)].filter((m) => reaches(rel, m[2]));
  if (hits.length === 0) continue;
  if (allowed.some((p) => matchesGlob(rel, p))) {
    importers++;
    continue;
  }
  for (const m of hits) {
    errors.push(
      `${rel}:${lineOf(text, m.index)}: imports ${m[2]}, which reads every record without a policy (allowed: ${ALLOW_FILE})`,
    );
  }
}
finish('rollup-importers', errors, `${files.length} files, ${importers} allowed importers`);
