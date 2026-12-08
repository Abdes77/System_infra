// pnpm contract:record: rebuilds tools/contract-frozen.json from the frozen files on disk and
// prints the record lines the check asks for (docs/HOWTO.md, "How to change a frozen contract").
//   node tools/contract/record.mjs [root] [--init]
// It never writes docs/DECISIONS.md: you append the printed lines (after filling in clause,
// reason and review). `--init` writes tools/contract-baseline.json, once, and exits.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BASELINE,
  completeHashes,
  DECISIONS,
  hashesAt,
  hashesOnDisk,
  isRepositoryRoot,
  lastRecords,
  MANIFEST,
  manifestText,
  readManifest,
  readRecords,
} from '../checks/frozen.mjs';
import { repoRoot } from '../checks/lib.mjs';

const write = (root, rel, text) => {
  const file = join(root, rel);
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

const oid = (root, rev) => {
  const r = spawnSync('git', ['rev-parse', '-q', '--verify', rev], { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};

/** The two parents of a merge in progress (MERGE_HEAD) or of a merge commit at HEAD, else null. */
function mergeParents(root) {
  if (!isRepositoryRoot(root)) return null;
  const head = oid(root, 'HEAD');
  if (!head) return null;
  const other = oid(root, 'MERGE_HEAD');
  if (other) return [head, other];
  const [first, second] = [oid(root, 'HEAD^1'), oid(root, 'HEAD^2')];
  return first && second ? [first, second] : null;
}

/**
 * Rebuilds the manifest and returns { lines }: one skeleton (or merge line) per frozen file whose
 * hash differs from the baseline and is not the sha256 of the file's last record line.
 */
export function record({ root, init = false, today }) {
  const date = today ?? new Date().toISOString().slice(0, 10);
  const exists = existsSync(join(root, BASELINE));
  if (init) {
    if (exists) throw new Error(`${BASELINE} exists; it is written once`);
    const files = hashesOnDisk(root);
    write(root, BASELINE, manifestText(files, 'T00'));
    write(root, MANIFEST, manifestText(files));
    return { lines: [] };
  }
  if (!exists) throw new Error(`${BASELINE} is missing`);
  const baseline = readManifest(root, BASELINE);
  if (baseline.problem) throw new Error(`${BASELINE} ${baseline.problem}`);

  const disk = hashesOnDisk(root);
  write(root, MANIFEST, manifestText(disk));

  const records = readRecords(root);
  const last = lastRecords(records);
  const complete = completeHashes(records);
  const mergeParentsUsed = new Set(
    records
      .filter((r) => r.kind === 'merge' && r.problems.length === 0)
      .flatMap((r) => r.parents.map((h) => `${r.path} ${h}`)),
  );
  let parents; // looked up on the first path that needs it
  const lines = [];
  for (const path of [...new Set([...Object.keys(disk), ...Object.keys(baseline.files)])].sort()) {
    const now = disk[path] ?? 'removed';
    if (now === (baseline.files[path] ?? 'removed') || last[path]?.sha === now) continue;
    if (parents === undefined) parents = mergeParents(root);
    if (parents && now !== 'removed') {
      const held = hashesAt(root, parents, path);
      const [a, b] = parents.map((p) => held.get(p));
      const known = complete.get(path) ?? new Set();
      if (
        a &&
        b &&
        a !== b &&
        known.has(a) &&
        known.has(b) &&
        !mergeParentsUsed.has(`${path} ${a}`) &&
        !mergeParentsUsed.has(`${path} ${b}`)
      ) {
        lines.push(
          `- CONTRACT ${date} | file: \`${path}\` | sha256: ${now} | merge of: ${a}, ${b}`,
        );
        continue;
      }
    }
    lines.push(
      `- CONTRACT ${date} | file: \`${path}\` | sha256: ${now} | clause: TODO | reason: TODO | review: TODO`,
    );
  }
  return { lines };
}

// Run as a command only when this file is the main script; importing it runs nothing, even from
// a process whose argv[1] is no file (`node -e ... arg`).
const isMain = () => {
  try {
    return pathToFileURL(realpathSync(process.argv[1] ?? '')).href === import.meta.url;
  } catch {
    return false;
  }
};
if (isMain()) {
  const args = process.argv.slice(2);
  const given = args.find((a) => !a.startsWith('--'));
  const root = given === undefined ? repoRoot : resolve(given);
  try {
    const { lines } = record({ root, init: args.includes('--init') });
    if (args.includes('--init')) {
      console.log(`contract:record: wrote ${BASELINE} and ${MANIFEST}`);
    } else if (lines.length === 0) {
      console.log('contract:record: nothing to record');
    } else {
      console.error(
        `contract:record: append these lines to the end of ${DECISIONS} and fill in clause, reason and review:`,
      );
      for (const line of lines) console.log(line);
    }
  } catch (e) {
    console.error(`contract:record: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
