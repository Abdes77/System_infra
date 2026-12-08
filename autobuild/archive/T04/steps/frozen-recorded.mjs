// Plan tooling of track T04 (not product code; archived with the briefs when the track closes).
//
//   node autobuild/steps/frozen-recorded.mjs [--final]
//
// The frozen contract files are every file under packages/<any>/test/contract/ and every
// docs/contracts/*.md. For each one that differs from the commit the track started on, the last
// record line for that file in docs/DECISIONS.md must have the form of docs/design/part-00.md
// and carry the SHA-256 of the file as it is now:
//
//   - CONTRACT 2026-12-08 | file: `<path>` | sha256: <64 hex, or "removed"> | clause: <which> | reason: <one sentence> | review: autobuild/reports/T04S<nn>.review.md
//
// The review report a line names is written after the step's build gate. So: when the report
// exists it must name the file (the gate after the review sees that); with --final (the
// acceptance step) it must exist. This does the work of `pnpm contract:record` and
// `tools/checks/frozen.mjs` of track T00 while they are not merged; the lines it asks for are
// the ones that check accepts.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The commit branch claude/final-build-t04 started on. */
const BASE = '4550b658d7d8bc528ec744801a4be8aeed1f52a5';
const final = process.argv.includes('--final');

const git = (...args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) {
    console.error(`frozen-recorded: git ${args.join(' ')} failed: ${r.stderr}`);
    process.exit(1);
  }
  return r.stdout.split('\n').filter(Boolean);
};
const isFrozen = (p) =>
  /^packages\/[^/]+\/test\/contract\//.test(p) || /^docs\/contracts\/[^/]+\.md$/.test(p);

const changed = [
  ...new Set([
    ...git('diff', '--name-only', BASE, '--', 'packages', 'docs/contracts'),
    ...git('ls-files', '--others', '--exclude-standard', '--', 'packages', 'docs/contracts'),
  ]),
]
  .filter(isFrozen)
  .sort();

const decisions = readFileSync(join(root, 'docs', 'DECISIONS.md'), 'utf8').split('\n');
const LINE =
  /^- CONTRACT (\d{4}-\d{2}-\d{2}) \| file: `([^`]+)` \| sha256: ([0-9a-f]{64}|removed) \| clause: (.+?) \| reason: (.+?) \| review: (\S+)\s*$/;
const records = new Map();
const errors = [];
for (const line of decisions) {
  if (!line.startsWith('- CONTRACT ')) continue;
  const m = LINE.exec(line);
  if (!m) {
    if (!/\| merge of: /.test(line)) errors.push(`a record line does not have the form: ${line.slice(0, 120)}`);
    continue;
  }
  const [, , file, sha256, clause, reason, review] = m;
  records.set(file, { sha256, clause, reason, review });
}

const empty = (s) => s.trim() === '' || /\bTODO\b/i.test(s);
for (const file of changed) {
  const path = join(root, file);
  const now = existsSync(path)
    ? createHash('sha256').update(readFileSync(path)).digest('hex')
    : 'removed';
  const rec = records.get(file);
  if (!rec) {
    errors.push(`${file}: changed, but docs/DECISIONS.md has no "- CONTRACT" line for it (sha256 ${now})`);
    continue;
  }
  if (rec.sha256 !== now) {
    errors.push(`${file}: its last record line carries ${rec.sha256.slice(0, 12)}…, the file is ${now}`);
  }
  if (empty(rec.clause) || empty(rec.reason)) errors.push(`${file}: clause or reason is empty or TODO`);
  if (!/^autobuild\/reports\/T04S\d{2}[a-z]*\.review\.md$/.test(rec.review)) {
    errors.push(`${file}: review must be autobuild/reports/<step id>.review.md of this track, found ${rec.review}`);
  } else {
    const report = join(root, rec.review);
    if (!existsSync(report)) {
      if (final) errors.push(`${file}: the review report ${rec.review} does not exist`);
    } else if (!readFileSync(report, 'utf8').includes(file)) {
      errors.push(`${file}: the review report ${rec.review} does not name the file`);
    }
  }
}

if (errors.length > 0) {
  console.error(`frozen-recorded: FAILED\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(
  `frozen-recorded: ${changed.length} frozen file(s) changed since the track started, each with its record line${final ? ' and its review report' : ''}`,
);
