// The checks of track TWEM. The gate runs them (autobuild/plan.json); builders and reviewers may run them, nobody edits them.
//   code <step>             the step's tests with their tags, and what must be true of the tree
//   report <step> [draft]   the lines of the report (or of a draft of it) and the record of the full verify
//   verify <step>           one full `pnpm verify`, its record kept in .tmp/twem/; red files of others are run alone
//   wait <step>             waits up to 9.5 minutes for `verify` and says how it stands
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
process.chdir(root);
const PKG = 'packages/inbox-widget-client';
const REAL = 'packages/server/test/inbox/widget/client-contract.test.ts';
const BUNDLE = 'tools/build/test/widget.test.ts';
const KEEP = '.tmp/twem';
const MIN_FILES = 1200;
const UNKNOWN = '(no file named)';
/** TINB2's branch head as merged into this branch (c56cd73f2), before `main` had it. */
const TINB2 = 'b9abb275cb1281f17a4d87e14a2413ad1c61ceba';

const words = (s) => s.trim().split(/\s+/).map((w) => `${w}:`);
const W = Array.from({ length: 19 }, (_, i) => `W${String(i + 1).padStart(2, '0')}`);
const TAGS = {
  TWEMS01: words('input-text input-profile input-base-url store-scope store-broken store-token-only transport-request transport-outcomes transport-timeout transport-body imports no-dom'),
  TWEMS02: [...W.map((w) => `fake ${w}`), ...words('samples bite browser')],
  TWEMS03: words(`start start-shared start-input start-profile token-reuse storage-scope storage-broken send send-order send-input send-limited
    send-lost-answer send-lost-asleep retry discard receive poll-visibility poll-one-at-a-time poll-repeats poll-late poll-stuck poll-catch-up
    poll-429 poll-backoff list-down-session-up offline-and-back expired-in-browser expired-readable refused-stops one-new-session renew
    other-tab clock-jump stop stop-start`),
  TWEMS04: words('bundle-size bundle-one-global bundle-only-create-client bundle-runs bundle-quiet bundle-no-storage bundle-self-contained bundle-same-twice'),
  TWEMS05: [...W.map((w) => `real ${w}`), ...words('constants shapes client-real')],
  TWEMS06: words('attack-other-origin attack-token-visible attack-storage attack-answers attack-markup attack-two-visitors attack-flood attack-globals attack-revoked-early'),
};
const FILES = {
  TWEMS01: [PKG], TWEMS02: [PKG], TWEMS03: [PKG], TWEMS04: [PKG, BUNDLE],
  TWEMS05: [PKG, BUNDLE, REAL], TWEMS06: [PKG, BUNDLE, REAL],
};
const ORDER = Object.keys(TAGS);
const upTo = (id) => ORDER.slice(0, id === 'TWEMS07' ? ORDER.length : ORDER.indexOf(id) + 1).flatMap((s) => TAGS[s]);
const LINES = {
  TWEMS01: ['Rule 14:', 'Copied files:'],
  TWEMS02: ['Rule 14:', 'Copied files:'],
  TWEMS03: ['Copied files:', 'Shared ground changed:'],
  TWEMS04: ['Copied files:', 'KW2:', 'Plan changes needed:'],
  TWEMS05: ['Contract drift:', 'Drift proof:', 'For the chain session:', 'Plan changes needed:'],
  TWEMS06: ['Findings:', 'Early revocation:'],
  TWEMS07: ['Whole suite:', 'KW1:', 'KW2:', 'Not verified:', 'Copied files:', 'Owed at closing: pnpm test:e2e', 'Deploy: nothing'],
  TWEMS08: [],
};

const [cmd, step, draft] = process.argv.slice(2);
/** TWEMS08a is TWEMS08 again, after this script was corrected (`GENERATED`). */
const id = step === 'TWEMS08a' ? 'TWEMS08' : step;
const bad = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const list = (s) => s.split('\n').filter(Boolean);
const grep = (pattern, ...paths) => list(spawnSync('git', ['grep', '--untracked', '-nE', pattern, '--', ...paths], { encoding: 'utf8' }).stdout);
const untracked = () => list(git('ls-files', '-o', '--exclude-standard'));
const isAncestor = (a, b) => spawnSync('git', ['merge-base', '--is-ancestor', a, b]).status === 0;
const unshallow = () => { if (git('rev-parse', '--is-shallow-repository').trim() === 'true') git('fetch', '-q', '--unshallow', 'origin'); };
let found;
/**
 * What the track stands on: everything of others that was merged into this branch. That is TINB2's commit while `main` has not got it,
 * and the merge base with `main` once that contains it. If neither contains the other, it is the two merged, as git does it.
 */
const base = () => {
  if (found) return found;
  unshallow();
  const all = list(git('merge-base', '--all', 'origin/main', 'HEAD'));
  if (isAncestor(TINB2, 'HEAD') && !all.includes(TINB2)) all.push(TINB2);
  const [first, ...rest] = all.filter((a) => !all.some((b) => b !== a && isAncestor(a, b)));
  found = first;
  for (const other of rest) {
    // Ends with 1 on a conflict; the tree then holds both sides between markers.
    const tree = spawnSync('git', ['merge-tree', '--write-tree', found, other], { encoding: 'utf8' }).stdout.split('\n')[0];
    found = git('-c', 'user.name=twem-checks', '-c', 'user.email=twem-checks@invalid', 'commit-tree', tree, '-p', found, '-p', other, '-m', 'base').trim();
  }
  return found;
};
/** The lines of others that are no longer in a file: taken out or changed, not moved. An empty line says nothing (the merge of TINB2 itself dropped three). */
/** The summary line `tools/checks/findings.mjs --report --write` generates: a track that adds a finding must rewrite it (CHAIN.md, rule 8); `pnpm check` holds it to the register. */
const GENERATED = { 'docs/BUILD_REPORT.md': /^- Security: \d+ findings, / };
const goneFrom = (file) => {
  const now = new Map();
  for (const l of read(file).split('\n')) now.set(l, (now.get(l) ?? 0) + 1);
  const gone = [];
  for (const l of git('show', `${base()}:${file}`).split('\n')) {
    if (!l.trim() || /^(<{7} |={7}$|>{7} )/.test(l)) continue;
    const left = now.get(l) ?? 0;
    if (left) now.set(l, left - 1);
    else if (GENERATED[file]?.test(l) && [...now.keys()].filter((x) => GENERATED[file].test(x)).length === 1) continue;
    else gone.push(l);
  }
  return gone;
};
const trackFiles = () => new Set([UNKNOWN, ...list(git('diff', '--name-only', base())), ...untracked()]);
const isCode = (f) => !/^(docs|autobuild)\//.test(f) && !f.endsWith('.md');
const stepCode = () => [...new Set([...list(git('diff', '--name-only', 'HEAD')), ...untracked()])].filter(isCode).sort();
const digest = () => {
  const h = createHash('sha256');
  for (const f of stepCode()) h.update(`${f}\0`).update(existsSync(f) ? readFileSync(f) : 'gone').update('\0');
  return h.digest('hex');
};
const cases = (j) => j.testResults.flatMap((f) => f.assertionResults.map((a) => ({ file: relative(root, f.name), title: a.fullName, status: a.status })));

/** The failed tests of a vitest report and of the log beside it: a file that does not load and an unhandled error count too. */
function redOf(j, log) {
  const red = [];
  for (const f of j.testResults) {
    const file = relative(root, f.name);
    const failed = f.assertionResults.filter((a) => a.status === 'failed');
    for (const a of failed) red.push({ file, test: a.fullName });
    if (f.status === 'failed' && failed.length === 0) red.push({ file, test: '(the file)' });
  }
  const plain = log.replace(/\u001b\[[0-9;]*m/g, '');
  for (const m of plain.matchAll(/This error originated in "([^"]+)" test file/g)) red.push({ file: m[1], test: '(unhandled error)' });
  if (plain.includes('Unhandled Errors') && !plain.includes('This error originated in "')) red.push({ file: UNKNOWN, test: '(unhandled error)' });
  return red.filter((r, i) => red.findIndex((x) => x.file === r.file && x.test === r.test) === i);
}

function wantTags(j, tags) {
  const all = cases(j);
  for (const c of all) if (c.status === 'failed') bad.push(`failed: ${c.file} > ${c.title}`);
  for (const f of j.testResults) if (f.status === 'failed' && !f.assertionResults.some((a) => a.status === 'failed')) bad.push(`does not load: ${relative(root, f.name)}`);
  const skipped = all.filter((c) => !['passed', 'failed'].includes(c.status));
  if (skipped.length) bad.push(`skipped: ${skipped.map((c) => c.title).join('; ')}`);
  for (const t of tags) if (!all.some((c) => c.status === 'passed' && ` ${c.title}`.includes(` ${t}`))) bad.push(`no passed test has the tag "${t}" at the start of a word`);
}

function runTests(files, tags) {
  mkdirSync(KEEP, { recursive: true });
  const out = `${KEEP}/code.json`;
  rmSync(out, { force: true });
  const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const j = json(out);
  if (!j) return bad.push(`vitest wrote no report:\n${`${r.stdout}${r.stderr}`.slice(-1500)}`);
  wantTags(j, tags);
  if (r.status !== 0 && !bad.length) bad.push(`vitest ended with ${r.status}:\n${`${r.stdout}${r.stderr}`.slice(-1500)}`);
  console.log(`${cases(j).length} tests in ${j.testResults.length} files`);
}

const row = (file) => { if (!read('THIRD_PARTY.md').includes(`\n| ${file} |`)) bad.push(`THIRD_PARTY.md has no row for ${file}`); };
const groupA = () => {
  const hits = grep('@erp/server|/server/(src|test)/', PKG, 'tools/build/widget.mjs', BUNDLE);
  if (hits.length) bad.push(`group A names server code: ${hits.join(', ')}`);
};
const notOurs = (what, ...paths) => {
  const hits = [...list(git('diff', '--name-only', base(), '--', ...paths)), ...list(git('ls-files', '-o', '--exclude-standard', '--', ...paths))];
  if (hits.length) bad.push(`${what}: ${hits.join(', ')}`);
};
const serverUntouched = () => {
  const hits = git('status', '--porcelain', 'packages/server/src', 'packages/db').trim();
  if (hits) bad.push(`left changed in the server: ${hits}`);
};

const code = {
  TWEMS01() {
    groupA();
    const doc = read('docs/DECISIONS.md');
    for (let i = 1; i <= 12; i++) if (!new RegExp(`^- TWEMS01: D${i}\\b`, 'm').test(doc)) bad.push(`docs/DECISIONS.md has no line "- TWEMS01: D${i}"`);
  },
  TWEMS02: groupA,
  TWEMS03() { groupA(); row(`${PKG}/src/client.ts`); },
  TWEMS04() { groupA(); row('tools/build/widget.mjs'); notOurs('the catalog changed', 'pnpm-workspace.yaml'); },
  TWEMS05() {
    if (!existsSync('packages/server/src/routes/inbox-widget.ts')) bad.push('TINB2 is not in this branch');
    serverUntouched();
  },
  TWEMS06: serverUntouched,
  TWEMS07() {
    unshallow();
    notOurs('browser tests changed', 'e2e');
    notOurs('frozen contracts changed', 'docs/contracts', ':(glob)packages/*/test/contract/**');
    const users = grep('@erp/inbox-widget-client', 'apps', ':(glob)packages/*/src/**', `:!${PKG}`);
    if (users.length) bad.push(`imported by ${users.join(', ')}`);
    for (const k of ['KW1', 'KW2']) if (!new RegExp(`^\\|[^|]*\\| TWEMS07 \\| ${k} \\|.*target met`, 'm').test(read('docs/KPI_LOG.md'))) bad.push(`docs/KPI_LOG.md has no row of TWEMS07 with ${k} and "target met"`);
  },
  TWEMS08() {
    const need = {
      'docs/ARCHITECTURE.md': ['\n## Website chat client (track TWEM)\n', '\n| `packages/inbox-widget-client` |'],
      'docs/HOWTO.md': ['\n## Use the widget client\n'],
      'docs/BUILD_REPORT.md': ['\n## Final build, track TWEM\n'],
      'autobuild/UI_DEFERRED.md': ['\n| TWEM |'],
    };
    for (const [f, texts] of Object.entries(need)) for (const t of texts) if (!read(f).includes(t)) bad.push(`${f} lacks "${t.trim()}"`);
    const how = read('docs/HOWTO.md').split('\n## ').find((s) => s.startsWith('Use the widget client')) ?? '';
    for (const w of ['unproven', 'visibilitychange', 'retry', 'discard', 'profileTaken', 'invalid_input', 'not_started', 'limited', 'refused', 'unreachable', 'stopped']) if (!how.includes(w)) bad.push(`"Use the widget client" does not mention ${w}`);
    const last = read('docs/BUILD_REPORT.md').split('\n').filter((l) => l.startsWith('## ')).pop();
    if (last !== '## Final build, track TWEM') bad.push(`the last section of docs/BUILD_REPORT.md is "${last}"`);
    if (!/^\| TWEM \|.*second origin/m.test(read('autobuild/UI_DEFERRED.md'))) bad.push('the TWEM row of UI_DEFERRED does not name the first check in a real browser on a second origin');
    row(`${PKG}/src/client.ts`);
    row('tools/build/widget.mjs');
    // Against what the track stands on, not HEAD: the reviewer may correct what the builder wrote, nobody what others wrote.
    const docs = [...Object.keys(need), 'THIRD_PARTY.md', 'docs/DECISIONS.md'];
    for (const f of docs) { const gone = goneFrom(f); if (gone.length) bad.push(`${f}: ${gone.length} lines of others removed or changed: "${gone[0].slice(0, 120)}"`); }
  },
};

/** One full `pnpm verify`; its log, vitest's report and a record are kept where a later verify does not empty them. */
function verify() {
  mkdirSync(KEEP, { recursive: true });
  const [rec, tests, log] = ['json', 'vitest.json', 'log'].map((x) => `${KEEP}/${id}.${x}`);
  for (const f of [rec, tests, log]) rmSync(f, { force: true });
  writeFileSync(`${KEEP}/${id}.pid`, String(process.pid));
  spawnSync('pg_ctlcluster', ['16', 'main', 'start']);
  const at = { head: git('rev-parse', 'HEAD').trim(), digest: digest(), started: Date.now() };
  const fd = openSync(log, 'w');
  const exit = spawnSync('pnpm', ['verify'], { stdio: ['ignore', fd, fd] }).status ?? 1;
  closeSync(fd);
  const seconds = Math.round((Date.now() - at.started) / 1000);
  const text = read(log);
  const phases = Object.fromEntries(['typecheck', 'lint', 'check'].map((p) => [p, text.includes(`verify: pnpm ${p} ok in `)]));
  const from = '.tmp/verify/vitest.json';
  const j = json(from);
  if (j) copyFileSync(from, tests);
  const red = j ? redOf(j, text) : [];
  const mine = trackFiles();
  if (j && exit !== 0 && red.length && red.every((r) => !mine.has(r.file))) {
    for (const file of new Set(red.map((r) => r.file))) {
      const out = `${KEEP}/alone.json`;
      rmSync(out, { force: true });
      const r = spawnSync('pnpm', ['exec', 'vitest', 'run', file, '--reporter=json', `--outputFile.json=${out}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
      const k = json(out);
      const again = k ? cases(k) : [];
      for (const x of red.filter((y) => y.file === file)) {
        const t = again.find((c) => c.title === x.test);
        x.alone = (x.test.startsWith('(') ? r.status === 0 : t?.status === 'passed') ? 'pass' : 'fail';
      }
    }
  }
  writeFileSync(rec, `${JSON.stringify({ step: id, ...at, exit, seconds, phases, files: j?.testResults.length ?? 0, tests: j?.numTotalTests ?? 0, red }, null, 2)}\n`);
  tell();
}

const lineOf = (r) => `Verify: outside red: ${r.file} > ${r.test} (alone: ${r.alone})`;
function tell() {
  const r = json(`${KEEP}/${id}.json`);
  if (!r) return console.log('no record');
  console.log(`exit ${r.exit} after ${r.seconds} s; ${r.files} test files, ${r.tests} tests; ${JSON.stringify(r.phases)}; log ${KEEP}/${id}.log`);
  if (r.exit === 0) return console.log('Report line:\nVerify: exit 0');
  const mine = trackFiles();
  const own = r.red.filter((x) => mine.has(x.file));
  if (!r.red.length || own.length || Object.values(r.phases).includes(false)) return console.log(`This is a failure to repair${own.length ? `:\n${own.map((x) => `${x.file} > ${x.test}`).join('\n')}` : '; read the log'}`);
  console.log(`Only tests of others are red. Report lines:\n${r.red.map(lineOf).join('\n')}`);
}

async function wait() {
  const pid = Number(read(`${KEEP}/${id}.pid`));
  const alive = () => { try { process.kill(pid, 0); return pid > 0; } catch { return false; } };
  const end = Date.now() + 570_000;
  while (!existsSync(`${KEEP}/${id}.json`) && alive() && Date.now() < end) await new Promise((r) => setTimeout(r, 2000));
  if (existsSync(`${KEEP}/${id}.json`)) tell();
  else console.log(alive() ? 'still running: run wait again' : 'verify is not running and left no record: start it again');
}

/** The record says it, the typed line only repeats it. */
function verified(text, mustBeGreen) {
  const lines = text.split('\n').filter((l) => l.startsWith('Verify:'));
  if (id === 'TWEMS06' && !stepCode().some((f) => !f.includes('/test/'))) {
    if (lines.length === 1 && lines[0] === 'Verify: not run, tests only') return;
  }
  const r = json(`${KEEP}/${id}.json`);
  if (!r) return bad.push(`no record of a full verify: node autobuild/steps/twem-checks.mjs verify ${id}`);
  if (r.step !== id || r.head !== git('rev-parse', 'HEAD').trim()) bad.push('the full verify ran on another commit');
  if (r.digest !== digest()) bad.push('code changed after the full verify');
  for (const [p, ok] of Object.entries(r.phases)) if (!ok) bad.push(`${p} was not ok in the full verify`);
  if (r.files < MIN_FILES) bad.push(`only ${r.files} test files ran in the full verify`);
  if (r.exit === 0) {
    if (r.red.length) bad.push('the record is green and names red tests');
    if (lines.length !== 1 || lines[0] !== 'Verify: exit 0') bad.push('the report needs the one line "Verify: exit 0"');
    return;
  }
  if (mustBeGreen) return bad.push(`the full verify ended with ${r.exit}; this step needs exit 0`);
  if (!r.red.length) return bad.push(`the full verify ended with ${r.exit} and no red test explains it`);
  const mine = trackFiles();
  const findings = read('autobuild/FINDINGS.md').split('\n').filter((l) => l.includes('track TWEM'));
  for (const x of r.red) {
    if (mine.has(x.file)) { bad.push(`red in a file of the track: ${x.file} > ${x.test}`); continue; }
    if (!lines.includes(lineOf(x))) bad.push(`the report lacks the line "${lineOf(x)}"`);
    const f = findings.find((l) => l.includes(x.file) && l.includes(x.test));
    if (!f) bad.push(`autobuild/FINDINGS.md has no TWEM line with ${x.file} and "${x.test}"`);
    else if (x.alone !== 'pass' && !f.includes('Not caused by the track:')) bad.push(`${x.file} fails alone too: its FINDINGS line must say "Not caused by the track:" and why`);
  }
  const known = new Set(r.red.map(lineOf));
  for (const l of lines) if (!known.has(l)) bad.push(`the record does not know "${l}"`);
}

function report() {
  const file = draft ?? `autobuild/reports/${step}.md`;
  const text = read(file);
  if (!text) return bad.push(`${file} is missing`);
  const lines = text.split('\n');
  for (const l of LINES[id]) if (!lines.some((x) => x.startsWith(l) && (l.includes(': ') || x.length > l.length + 1 || lines[lines.indexOf(x) + 1]?.trim()))) bad.push(`${file} lacks the line "${l}"`);
  if (id === 'TWEMS06') {
    const at = lines.findIndex((l) => l.startsWith('Findings:'));
    const none = /^Findings: none\b/.test(lines[at] ?? '');
    const found = lines.slice(at + 1).filter((l) => /^- TWEM-06-\d+ \((critical|high|medium|low), (repaired|open)\): /.test(l));
    if (!none && !found.length) bad.push('under "Findings:" stands neither "none" nor a line "- TWEM-06-<n> (<severity>, repaired|open): <text>"');
    if (found.some((l) => /\((critical|high), open\)/.test(l))) bad.push('a finding of high severity is open');
  }
  // In the review the build's gate has read the record already; the commit is newer by then.
  const now = json('autobuild/state.json')?.current;
  if (id !== 'TWEMS08' && !(now?.id === id && now.phase === 'review')) verified(text, id === 'TWEMS07');
}

if (!code[id] || !['code', 'report', 'verify', 'wait'].includes(cmd)) {
  console.error('usage: node autobuild/steps/twem-checks.mjs code|report|verify|wait TWEMS01..TWEMS08');
  process.exit(2);
}
if (cmd === 'verify') verify();
else if (cmd === 'wait') await wait();
else if (cmd === 'report') report();
else {
  code[id]();
  if (id === 'TWEMS07') {
    const j = json(`${KEEP}/${id}.vitest.json`);
    if (!j) bad.push('no kept vitest report of the full verify');
    else wantTags({ testResults: j.testResults.filter((f) => FILES.TWEMS06.some((x) => relative(root, f.name).startsWith(x))) }, upTo(id));
  } else if (FILES[id]) runTests(FILES[id], upTo(id));
}
if (bad.length) {
  console.error(`${cmd} ${id} failed:\n${bad.map((b) => `  ${b}`).join('\n')}`);
  process.exit(1);
}
if (['code', 'report'].includes(cmd)) console.log(`${cmd} ${id} ok`);
