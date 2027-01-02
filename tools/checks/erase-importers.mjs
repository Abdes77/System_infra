// Fails when a file imports the function that empties a record and is not allowed to. It
// (`@erp/records/erase`, packages/records/src/store/erase.ts) takes no policy and asks no
// permission: who may erase is asked by its callers, so only the files listed in
// tools/checks/erase-importers.json (`[{ files, reason }]`; `*` within a folder, `**` across
// folders) and tests may reach it. Whoever adds a file to the list says there who asks.
//
// Read are apps, packages, tools and templates, without tests. Every quoted path counts, in
// whatever way it is loaded (import, export from, import(), require, a type import, a comment that
// quotes one): the package entry, a relative path to the file, and a path written out from the
// root. The record store itself is read like any other code: through one `export ... from` in its
// index the function would reach every importer of `@erp/records` unseen.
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
const ALLOW_FILE = 'tools/checks/erase-importers.json';
const ENTRY = '@erp/records/erase';
const FILE = 'packages/records/src/store/erase';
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

/** True when `path`, from the root, names the file, with or without its extension. */
const isFile = (path) => path.replace(/\.[cm]?[jt]s$/, '') === FILE;

function reaches(rel, spec) {
  if (spec === ENTRY || spec.startsWith(`${ENTRY}/`)) return true;
  if (/^\.{1,2}\//.test(spec)) return isFile(posix.join(posix.dirname(rel), spec));
  const path = posix.normalize(spec.replace('@erp/records/', 'packages/records/'));
  const at = path.lastIndexOf('packages/records/');
  return at !== -1 && isFile(path.slice(at));
}

const files = sourceFiles(root, {
  folders: ['apps', 'packages', 'tools', 'templates'],
  extensions: codeExtensions,
  skip: (rel) => rel === 'tools/checks' || isFile(rel) || isTest(rel),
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
      `${rel}:${lineOf(text, m.index)}: imports ${m[2]}, which empties a record without asking for a permission (allowed: ${ALLOW_FILE})`,
    );
  }
}
finish('erase-importers', errors, `${files.length} files, ${importers} allowed importers`);
