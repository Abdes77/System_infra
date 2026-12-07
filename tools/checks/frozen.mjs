// The guard of the frozen contract files (docs/design/part-00.md, "Q0.1").
//   node tools/checks/frozen.mjs [root] [--reviewed]
// Frozen files: every regular file under packages/<name>/test/contract/ (any depth, no
// node_modules, no symlinks) and every docs/contracts/*.md. The manifest
// tools/contract-frozen.json holds their SHA-256; the baseline tools/contract-baseline.json is a
// copy written once, whose own hash is BASELINE_SHA256. A frozen file may change only with a
// record line at the end of docs/DECISIONS.md (`pnpm contract:record` prints it).
// `--reviewed` also asks for the review reports and, for merge lines, for the merge in git.
// Other options (`--no-build`, `--dist=...` of the check selftest) mean nothing here.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { finish, repoRoot } from './lib.mjs';

// SHA-256 of tools/contract-baseline.json, written once by step P00S02 of track T00.
export const BASELINE_SHA256 = '184a6fc504e2204152bf9ec6b84bc87eb5b5e1f76aadf157c6c14754f162ef91';

export const MANIFEST = 'tools/contract-frozen.json';
export const BASELINE = 'tools/contract-baseline.json';
export const DECISIONS = 'docs/DECISIONS.md';
export const HOWTO = 'how to record a change: docs/HOWTO.md, "How to change a frozen contract"';

const HEX64 = /^[0-9a-f]{64}$/;
const REVIEW = /^autobuild\/reports\/[A-Za-z0-9]+\.review\.md$/;

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------------- files

const isDir = (p) => {
  try {
    return lstatSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** The frozen files of a root, as sorted paths relative to it with `/`. */
export function frozenFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isSymbolicLink() || e.name === 'node_modules') continue;
      if (e.isDirectory()) walk(join(dir, e.name), `${rel}/${e.name}`);
      else if (e.isFile()) out.push(`${rel}/${e.name}`);
    }
  };
  const packages = join(root, 'packages');
  if (isDir(packages)) {
    for (const name of readdirSync(packages)) {
      const contract = join(packages, name, 'test', 'contract');
      if (isDir(join(packages, name)) && isDir(join(packages, name, 'test')) && isDir(contract)) {
        walk(contract, `packages/${name}/test/contract`);
      }
    }
  }
  const docs = join(root, 'docs', 'contracts');
  if (isDir(docs)) {
    for (const e of readdirSync(docs, { withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith('.md')) out.push(`docs/contracts/${e.name}`);
    }
  }
  return out.sort(byCodeUnit);
}

/** The hashes of the frozen files on disk: { path: sha256 }, sorted by path. */
export function hashesOnDisk(root) {
  return Object.fromEntries(frozenFiles(root).map((p) => [p, sha256(readFileSync(join(root, p)))]));
}

/** The text of a manifest (or, with `run`, of a baseline) holding these hashes. */
export function manifestText(files, run) {
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => byCodeUnit(a, b)));
  const head = run === undefined ? { version: 1 } : { version: 1, run };
  return `${JSON.stringify({ ...head, hash: 'sha256', files: sorted }, null, 2)}\n`;
}

/** Reads a manifest or a baseline: { files } or { problem } ("is missing", "is not JSON", ...). */
export function readManifest(root, rel) {
  const file = join(root, rel);
  if (!existsSync(file)) return { problem: 'is missing' };
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { problem: 'is not JSON' };
  }
  const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const ok =
    plain(data) &&
    data.version === 1 &&
    data.hash === 'sha256' &&
    plain(data.files) &&
    Object.values(data.files).every((h) => typeof h === 'string' && HEX64.test(h)) &&
    (data.run === undefined || typeof data.run === 'string');
  return ok ? { files: data.files } : { problem: 'does not have the shape of a manifest' };
}

// ------------------------------------------------------------------------ record lines

const realDate = (text) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === text;
};

/**
 * The lines of docs/DECISIONS.md that start with `- CONTRACT `, parsed. Each is
 * { n, kind: 'record' | 'merge' | 'form', path?, sha?, problems: [...], complete }.
 * `form` is a line that is neither form; it has a problem and no path.
 */
export function readRecords(root) {
  const file = join(root, DECISIONS);
  if (!existsSync(file)) return [];
  const out = [];
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((raw, i) => {
      const line = raw.trimEnd();
      if (!line.startsWith('- CONTRACT ')) return;
      const n = i + 1;
      const bad = (what) => out.push({ n, kind: 'form', problems: [what], complete: false });
      const parts = line.split(' | ');
      const head = /^- CONTRACT (\S+)$/.exec(parts[0] ?? '');
      const path = /^file: `([^`]+)`$/.exec(parts[1] ?? '');
      const sha = /^sha256: (\S+)$/.exec(parts[2] ?? '');
      if (!head || !path || !sha) {
        bad('not the form of a record line');
        return;
      }
      const problems = [];
      if (!realDate(head[1])) problems.push(`"${head[1]}" is not a real date (YYYY-MM-DD)`);
      const base = { n, path: path[1], sha: sha[1], problems };
      const merge = /^merge of: (\S+), (\S+)$/.exec(parts[3] ?? '');
      if (parts.length === 4 && merge) {
        if (!HEX64.test(sha[1])) problems.push('the sha256 is not 64 hex digits');
        for (const h of [merge[1], merge[2]]) {
          if (!HEX64.test(h)) problems.push(`merge of "${h}": not 64 hex digits`);
        }
        out.push({ ...base, kind: 'merge', parents: [merge[1], merge[2]], complete: false });
        return;
      }
      if (parts.length !== 6) {
        bad('not the form of a record line');
        return;
      }
      const clause = /^clause:\s*(.*)$/.exec(parts[3]);
      const reason = /^reason:\s*(.*)$/.exec(parts[4]);
      const review = /^review:\s*(.*)$/.exec(parts[5]);
      if (!clause || !reason || !review) {
        bad('not the form of a record line');
        return;
      }
      if (!HEX64.test(sha[1]) && sha[1] !== 'removed') {
        problems.push('the sha256 is neither 64 hex digits nor "removed"');
      }
      for (const [name, m] of [
        ['clause', clause],
        ['reason', reason],
      ]) {
        const text = m[1].trim();
        if (text === '' || /^TODO$/i.test(text)) problems.push(`the ${name} is empty or TODO`);
      }
      const rev = review[1].trim();
      if (!REVIEW.test(rev)) {
        problems.push(
          rev === '' || /^TODO$/i.test(rev)
            ? 'the review is empty or TODO'
            : 'the review is not autobuild/reports/<letters and digits>.review.md',
        );
      }
      out.push({ ...base, kind: 'record', review: rev, complete: false });
    });
  for (const r of out) r.complete = r.kind !== 'form' && r.problems.length === 0;
  return out;
}

/** The last record line (record or merge form) of each path: { path: line }. */
export function lastRecords(records) {
  const last = {};
  for (const r of records) if (r.kind !== 'form') last[r.path] = r;
  return last;
}

/** The hashes (of complete lines, merge lines included) per path that a merge may name. */
export function completeHashes(records, before = Infinity) {
  const out = new Map();
  for (const r of records) {
    if (r.n >= before || !r.complete || r.kind === 'form' || !HEX64.test(r.sha)) continue;
    if (!out.has(r.path)) out.set(r.path, new Set());
    out.get(r.path).add(r.sha);
  }
  return out;
}

// ------------------------------------------------------------------------------- git

function git(root, args, { binary = false, input } = {}) {
  const r = spawnSync('git', args, {
    cwd: root,
    input,
    encoding: binary ? undefined : 'utf8',
    maxBuffer: 1 << 30,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return r.error ? { status: 1, stdout: '' } : r;
}

/** True when `root` is the top folder of a git repository (a folder inside one has no merge). */
export function isRepositoryRoot(root) {
  const r = git(root, ['rev-parse', '--show-toplevel']);
  if (r.status !== 0) return false;
  try {
    return realpathSync(r.stdout.trim()) === realpathSync(root);
  } catch {
    return false;
  }
}

/** SHA-256 of `<commit>:<path>` for each commit, from one `git cat-file --batch`; null if absent. */
export function hashesAt(root, commits, path) {
  const out = new Map();
  if (commits.length === 0) return out;
  const r = git(root, ['cat-file', '--batch'], {
    binary: true,
    input: `${commits.map((c) => `${c}:${path}`).join('\n')}\n`,
  });
  const buf = r.stdout ?? Buffer.alloc(0);
  let at = 0;
  for (const commit of commits) {
    const eol = buf.indexOf(0x0a, at);
    if (eol < 0) break;
    const header = buf.subarray(at, eol).toString('utf8');
    at = eol + 1;
    const m = /^\S+ (\S+) (\d+)$/.exec(header);
    if (!m) {
      out.set(commit, null);
      continue;
    }
    const size = Number(m[2]);
    out.set(commit, m[1] === 'blob' ? sha256(buf.subarray(at, at + size)) : null);
    at += size + 1;
  }
  return out;
}

/** Some merge commit reachable from HEAD holds `path` in two parents at exactly these hashes. */
function mergeHolds(root, path, a, b, cache) {
  if (!cache.merges) {
    cache.merges = [];
    if (isRepositoryRoot(root)) {
      const r = git(root, ['rev-list', '--merges', '--parents', 'HEAD']);
      if (r.status === 0) {
        for (const line of r.stdout.split('\n')) {
          const [, ...parents] = line.trim().split(/\s+/);
          if (parents.length >= 2) cache.merges.push(parents);
        }
      }
    }
  }
  if (!cache.at) cache.at = new Map();
  if (!cache.at.has(path)) {
    const commits = [...new Set(cache.merges.flat())];
    cache.at.set(path, hashesAt(root, commits, path));
  }
  const at = cache.at.get(path);
  return cache.merges.some((parents) => {
    const held = parents.map((p) => at.get(p));
    return held.includes(a) && held.includes(b);
  });
}

// ------------------------------------------------------------------------------ checks

/** Errors of the record lines themselves (rules 6 and 7). */
function recordLineErrors(records) {
  const errors = [];
  const seen = new Map(); // path -> Set of hashes of earlier complete lines
  const parentOf = new Map(); // `${path} ${hash}` -> line number of the merge line
  for (const r of records) {
    const where = `${DECISIONS} line ${r.n}`;
    for (const p of r.problems) errors.push(`${where}: ${p}`);
    if (r.kind === 'form') continue;
    const known = seen.get(r.path) ?? new Set();
    if (r.kind === 'merge') {
      const [a, b] = r.parents;
      if (a === b) {
        errors.push(`${where}: a merge line needs two different hashes`);
        continue;
      }
      let valid = true;
      for (const h of [a, b]) {
        if (!HEX64.test(h)) continue;
        if (!known.has(h)) {
          errors.push(`${where}: merge of ${h} has no complete record line for ${r.path}`);
          valid = false;
        } else if (parentOf.has(`${r.path} ${h}`)) {
          errors.push(
            `${where}: ${h} is already a parent of the merge line ${parentOf.get(`${r.path} ${h}`)}`,
          );
          valid = false;
        }
      }
      if (valid && r.problems.length === 0) {
        for (const h of [a, b]) parentOf.set(`${r.path} ${h}`, r.n);
      }
    }
    if (r.complete && HEX64.test(r.sha)) {
      known.add(r.sha);
      seen.set(r.path, known);
    }
  }
  return errors;
}

function core({ root, baselineSha256 }) {
  const errors = [];
  const manifest = readManifest(root, MANIFEST);
  const baseline = readManifest(root, BASELINE);
  for (const [rel, m] of [
    [MANIFEST, manifest],
    [BASELINE, baseline],
  ]) {
    if (m.problem) errors.push(`${rel} ${m.problem}`);
  }
  if (baselineSha256 !== undefined && existsSync(join(root, BASELINE))) {
    if (sha256(readFileSync(join(root, BASELINE))) !== baselineSha256) {
      errors.push(`${BASELINE} was edited`);
    }
  }
  const records = readRecords(root);
  if (manifest.files) {
    for (const [path, hash] of Object.entries(manifest.files)) {
      const file = join(root, path);
      let isFile = false;
      try {
        isFile = lstatSync(file).isFile();
      } catch {
        // gone
      }
      if (!isFile) errors.push(`${path} is listed in the manifest but does not exist`);
      else if (sha256(readFileSync(file)) !== hash)
        errors.push(`${path} differs from the manifest`);
    }
    for (const path of frozenFiles(root)) {
      if (!(path in manifest.files)) errors.push(`${path} is not listed in the manifest`);
    }
  }
  if (manifest.files && baseline.files) {
    const last = lastRecords(records);
    const paths = [...new Set([...Object.keys(manifest.files), ...Object.keys(baseline.files)])];
    for (const path of paths.sort(byCodeUnit)) {
      const now = manifest.files[path] ?? 'removed';
      if (now === (baseline.files[path] ?? 'removed')) continue;
      if (!last[path]) {
        errors.push(`${path} changed since the baseline and has no record line in ${DECISIONS}`);
      } else if (last[path].sha !== now) {
        errors.push(
          `${path}: the last record line has sha256 ${last[path].sha}, the manifest has ${now}`,
        );
      }
    }
  }
  errors.push(...recordLineErrors(records));
  return errors;
}

/** Errors of the frozen files, the manifest, the baseline and the record lines (rules 1 to 9). */
export function checkFrozen({ root, baselineSha256 }) {
  const errors = core({ root, baselineSha256 });
  if (errors.length > 0) errors.push(HOWTO);
  return errors;
}

/** Errors of the review reports and, for merge lines, of the merge in git (`--reviewed`). */
export function checkReviewed({ root }) {
  const errors = [];
  const cache = {};
  const archive = join(root, 'autobuild', 'archive');
  const reportAt = (review) => {
    const name = review.slice(review.lastIndexOf('/') + 1);
    const found = [];
    if (existsSync(join(root, review))) found.push(join(root, review));
    if (isDir(archive)) {
      for (const run of readdirSync(archive)) {
        const candidate = join(archive, run, 'reports', name);
        if (existsSync(candidate)) found.push(candidate);
      }
    }
    return found;
  };
  for (const r of readRecords(root)) {
    const where = `${DECISIONS} line ${r.n}`;
    if (r.kind === 'merge') {
      const [a, b] = r.parents;
      if (a !== b && HEX64.test(a) && HEX64.test(b) && !mergeHolds(root, r.path, a, b, cache)) {
        errors.push(`${where}: no merge commit holds ${r.path} at ${a} and ${b}`);
      }
    } else if (r.kind === 'record' && REVIEW.test(r.review)) {
      const reports = reportAt(r.review);
      if (reports.length === 0) errors.push(`${r.review} (${where}) does not exist`);
      else if (!reports.some((f) => readFileSync(f, 'utf8').includes(r.path))) {
        errors.push(`${r.review} (${where}) does not name ${r.path}`);
      }
    }
  }
  return errors;
}

// -------------------------------------------------------------------------- the command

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
  const forRepository = resolve(root) === resolve(repoRoot);
  const errors = core({ root, baselineSha256: forRepository ? BASELINE_SHA256 : undefined });
  if (args.includes('--reviewed')) errors.push(...checkReviewed({ root }));
  if (errors.length > 0) errors.push(HOWTO);
  const count = frozenFiles(root).length;
  finish(
    'frozen',
    errors,
    `${count} frozen files match the manifest${args.includes('--reviewed') ? ' and are reviewed' : ''}`,
  );
}
