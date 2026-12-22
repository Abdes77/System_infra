// Gate checks of track TADB. The first check of every step in autobuild/plan.json holds this file's
// SHA-256: a replan that changes this file writes the new sum there too (`sha256sum`).
// `node autobuild/checks/tadb-checks.mjs <command> [args]`
//   scope [frozen]        code changes stay inside the package; shared lists got only our lines; what
//                         judges the track is as in HEAD (frozen: contract and frozen tests too)
//   research first|all    docs/research/advertising-wire-microsoft.md names the operations and open points
//   wire                  src/wire.ts is autobuild/specs/part-41/wire.ts.txt byte for byte
//   fixtures <op>...      build, answer and error fixture of each operation, with page, date, confirmed
//   fixtures all          the same for all 31 operations
//   changed               a fixture or fixtures.ts changed after its fixture step has its row in CORRECTIONS.md
//   tests <file:n>...     the package's tests: all pass, none skipped, at least n in each file (all:n in all)
//   surface               the exports, the exact operations, the constants, WIRE_NOTES
//   kpi                   the KAD14 line and the plain-data line of the conformance test
//   report <step> <l>...  the step report holds each of the lines (by their beginning)
//   added <file>...       the documents got only added lines since the branch left main
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);
const PKG = 'packages/ads-wire-microsoft';
const FIX = `${PKG}/test/fixtures`;
const DOC = 'docs/research/advertising-wire-microsoft.md';
const COPY = 'autobuild/specs/part-41/wire.ts.txt';
const SUM = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';
const OPERATIONS = [
  'listAccounts', 'getAccount', 'listObjects', 'getObject', 'findByMarker', 'findTargets',
  'submitReport', 'pollReport', 'downloadReport', 'createCampaign', 'createAdGroup', 'createAd',
  'createKeywords', 'addNegativeKeywords', 'setStatus', 'setBudget', 'setEndDay', 'setBid',
  'uploadImage', 'listConversions', 'createConversion', 'sendResults',
];
const MANAGER = ['createAccount', 'findAccounts'];
const TARGETING = ['setTargets', 'readTargets', 'setIntent', 'placesFileUrl', 'placesFile'];
const CALL = ['createPhone', 'attachPhone'];
const ALL = [...OPERATIONS, ...MANAGER, ...TARGETING, ...CALL];
const FIRST = ['listAccounts', 'getAccount', 'listObjects', 'getObject', 'findByMarker', 'findTargets', ...MANAGER];
const OPEN = {
  first: ['fault body', 'partial errors', 'status of refusals', 'payment codes'],
  all: [
    'answer of a change', 'location intent', 'campaign time zone', 'report time zone', 'leads column',
    'e-mail normalisation', 'duplicate results', 'click id tagging', 'image size', 'places file',
  ],
};
const HEADINGS = {
  first: ['## Common', '## What this track uses', '## Error codes', '## Time zones', '## Languages', '## Corrections to the spec', '## Insertion orders'],
  all: ['## Sensitive categories'],
};
const MAX_RESULTS_TEST = 'maxResults is measured: the longest entries fit, 50 more do not';
const JUDGES = ['autobuild/checks', 'autobuild/specs', 'docs/design', 'docs/plan', 'docs/contracts', 'docs/REQUIREMENTS.md'];
const FROZEN = [`${PKG}/src/wire.ts`, `${PKG}/test/wire.test.ts`, `${PKG}/test/imports.test.ts`];

const bad = [];
const ok = (cond, text) => { if (!cond) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const base = () => git('merge-base', 'HEAD', 'origin/main').trim();
const lines = (t) => t.split('\n').filter(Boolean);
// A file outside the track passes only when it is, byte for byte, what the chain session's branch gave
// this track in a merge (CHAIN_E "Decisions": a repair of a shared test that is not in main yet).
const CHAIN = 'origin/claude/friendly-knuth-ssi1kl';
const chainBase = () => { try { return git('merge-base', 'HEAD', CHAIN).trim(); } catch { return null; } };
const fromChain = (f) => {
  const c = chainBase();
  if (!c || !existsSync(f)) return false;
  try { return git('rev-parse', '--verify', '-q', `${c}:${f}`).trim() === git('hash-object', '--', f).trim(); } catch { return false; }
};
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

function scope(frozen) {
  // Every gate runs before its commit, so HEAD holds what the step started from. This also covers a
  // reviewer, for whom the plan's `protect` does not count. A replan is committed first, so it passes.
  for (const l of lines(git('status', '--porcelain', '-uall', '--', ...JUDGES, ...(frozen ? FROZEN : [])))) bad.push(`${l.slice(3)} may not change in this step`);
  const files = [
    ...lines(git('diff', '--name-only', base())),
    ...lines(git('ls-files', '--others', '--exclude-standard')),
  ];
  const free = /^(packages\/ads-wire-microsoft|autobuild|docs)\/|^THIRD_PARTY\.md$/;
  const shared = ['tools/checks/layout.mjs', 'tools/checks/pins.mjs', '.dependency-cruiser.cjs', 'pnpm-workspace.yaml', 'pnpm-lock.yaml'];
  for (const f of new Set(files)) ok(free.test(f) || shared.includes(f) || fromChain(f), `${f} is outside this track`);
  if (!existsSync(`${PKG}/package.json`)) {
    for (const f of shared) ok(!files.includes(f), `${f} changed before the package exists`);
    return;
  }
  const diff = (f) => {
    const l = lines(git('diff', '-U0', base(), '--', f)).filter((x) => !/^(\+\+\+|---) /.test(x));
    return { plus: l.filter((x) => x[0] === '+').map((x) => x.slice(1).trim()), minus: l.filter((x) => x[0] === '-') };
  };
  const want = {
    'tools/checks/layout.mjs': ["'ads-wire-microsoft',"],
    'tools/checks/pins.mjs': ["'csv-parse': '7',"],
    '.dependency-cruiser.cjs': ["'packages/ads-wire-microsoft',", "'packages/ads-wire-microsoft': [],"],
  };
  for (const [f, w] of Object.entries(want)) {
    const d = diff(f);
    ok(d.minus.length === 0 && same(d.plus, w), `${f}: expected exactly the added lines ${w.join(' and ')}, got ${d.plus.join(' | ')} (${d.minus.length} removed)`);
  }
  const c = diff('pnpm-workspace.yaml');
  ok(c.minus.length === 0 && c.plus.length === 1 && /^"?csv-parse"?: 7\.\d+\.\d+$/.test(c.plus[0]), `pnpm-workspace.yaml: expected one added line "csv-parse": 7.x.y, got ${c.plus.join(' | ')}`);
}

// The text of a heading's section, up to the next heading of the same or a higher level.
function section(text, heading) {
  const all = text.split('\n');
  const at = all.findIndex((l) => l.trim() === heading);
  if (at < 0) return null;
  const level = heading.match(/^#+/)[0].length;
  const end = all.findIndex((l, i) => i > at && /^#+ /.test(l) && l.match(/^#+/)[0].length <= level);
  return all.slice(at + 1, end < 0 ? undefined : end).join('\n');
}

function research(part) {
  if (part !== 'first' && part !== 'all') { bad.push('say first or all'); return; }
  const both = (x) => (part === 'first' ? x.first : [...x.first, ...x.all]);
  const t = read(DOC);
  ok(t !== '', `${DOC} is missing`);
  for (const op of part === 'first' ? FIRST : ALL) {
    const s = section(t, `### ${op}`);
    if (s === null) { bad.push(`${DOC}: no heading "### ${op}"`); continue; }
    ok(/^Page: https:\/\/learn\.microsoft\.com\/\S+/m.test(s), `${op}: no line "Page: https://learn.microsoft.com/…"`);
    ok(/^Read: 20\d\d-\d\d-\d\d$/m.test(s), `${op}: no line "Read: YYYY-MM-DD"`);
    ok(/^Confirmed: (yes|no)\b/m.test(s), `${op}: no line "Confirmed: yes" or "Confirmed: no, …"`);
    ok(/^Request: (GET|POST|PUT|DELETE) /m.test(s), `${op}: no line "Request: <METHOD> <address>"`);
  }
  for (const o of both(OPEN)) {
    const s = section(t, `### Open: ${o}`);
    ok(s !== null && /^Answer: \S/m.test(s) && /^Confirmed: (yes|no)\b/m.test(s), `${DOC}: "### Open: ${o}" with "Answer:" and "Confirmed:" is missing`);
  }
  for (const h of both(HEADINGS)) ok(section(t, h) !== null, `${DOC}: heading "${h}" is missing`);
}

function wire() {
  const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
  ok(sha(COPY) === SUM, `${COPY} changed`);
  ok(existsSync(`${PKG}/src/wire.ts`) && sha(`${PKG}/src/wire.ts`) === SUM, `${PKG}/src/wire.ts is not ${COPY} byte for byte`);
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
}

function fixtures(ops) {
  for (const op of ops) {
    ok(ALL.includes(op), `unknown operation ${op}`);
    const files = existsSync(`${FIX}/${op}`) ? readdirSync(`${FIX}/${op}`) : [];
    for (const kind of ['build', 'answer', 'error']) ok(files.some((f) => f.startsWith(kind) && f.endsWith('.json')), `${FIX}/${op}: no ${kind}*.json`);
    for (const f of files.filter((x) => x.endsWith('.json'))) {
      let j;
      try { j = JSON.parse(read(`${FIX}/${op}/${f}`)); } catch (e) { bad.push(`${op}/${f}: ${e.message}`); continue; }
      ok(j.operation === op, `${op}/${f}: "operation" is not ${op}`);
      ok(/^https:\/\/learn\.microsoft\.com\//.test(j.page ?? ''), `${op}/${f}: "page" is not a page of learn.microsoft.com`);
      ok(/^20\d\d-\d\d-\d\d$/.test(j.read ?? ''), `${op}/${f}: "read" is not a date`);
      ok(typeof j.confirmed === 'boolean', `${op}/${f}: "confirmed" is not true or false`);
    }
  }
  // Invented values only: addresses under the reserved example domains, tokens as placeholders.
  for (const f of walk(FIX).filter((x) => /\.(json|md|csv)$/.test(x))) {
    const t = read(f);
    for (const m of t.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g)) ok(/(^|\.)(example(\.(com|org|net))?|test|invalid)$/i.test(m[1]), `${f}: the address ${m[0]} is not under an example domain`);
    ok(!/eyJ[A-Za-z0-9_-]{20,}|BBD37VB98/.test(t), `${f}: holds something that looks like a real token`);
  }
}

function changed() {
  const notes = read(`${FIX}/CORRECTIONS.md`);
  const loader = `${PKG}/test/fixtures.ts`;
  const files = lines(git('log', '--format=', '--name-only', `${base()}..HEAD`, '--', FIX, loader));
  for (const f of new Set(files)) {
    if (f.endsWith('CORRECTIONS.md')) continue;
    // The fixture step that wrote the file last; a file a build step added is its own.
    const from = git('log', '-1', '-E', '--format=%H %s', '--grep=^TADBS(03|09)[a-z]*: ', `${base()}..HEAD`, '--', f).trim();
    if (!from || !lines(git('diff', '--name-only', from.split(' ')[0], '--', f)).length) continue;
    const name = f === loader ? 'fixtures.ts' : f.slice(FIX.length + 1);
    const row = notes.split('\n').find((l) => l.startsWith('|') && l.includes(`\`${name}\``));
    ok(row !== undefined && /https:\/\/learn\.microsoft\.com\/|repository rule|contract/.test(row), `${f} changed after "${from.slice(41)}" without a row in ${FIX}/CORRECTIONS.md`);
  }
}

function vitest(extra = []) {
  mkdirSync('.tmp', { recursive: true });
  const out = '.tmp/tadb-tests.json';
  rmSync(out, { force: true });
  const r = spawnSync('pnpm', ['exec', 'vitest', 'run', PKG, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`, ...extra], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  ok(r.status === 0, `vitest exited with ${r.status}\n${text.slice(-3000)}`);
  return { text, report: existsSync(out) ? JSON.parse(read(out)) : null };
}

function tests(wanted) {
  ok(wanted.length > 0 && wanted.every((w) => /^[^:]+:[1-9]\d*$/.test(w)), 'say file:n');
  const { report: j } = vitest();
  if (!j) { bad.push('vitest wrote no report'); return; }
  ok(j.success === true && !j.numFailedTests && !j.numPendingTests && !j.numTodoTests, `failed ${j.numFailedTests}, skipped ${j.numPendingTests}, todo ${j.numTodoTests}`);
  for (const w of wanted) {
    const [f, n] = w.split(':');
    const own = j.testResults.filter((t) => t.name.endsWith(`${PKG}/test/${f}`)).flatMap((t) => t.assertionResults);
    const got = f === 'all' ? j.numPassedTests : own.filter((t) => t.status === 'passed').length;
    ok(got >= Number(n), `${f}: ${got} tests passed, at least ${n} expected`);
  }
  console.log(`${j.numPassedTests} tests passed`);
}

async function surface() {
  const m = await import(pathToFileURL(join(root, PKG, 'src/index.ts')).href);
  const w = m.wire ?? {};
  ok(same(Object.keys(m), ['wire', 'WIRE_NOTES', 'microsoftTargeting', 'microsoftCall', 'IMAGE_LIMITS']), `src/index.ts exports ${Object.keys(m)}`);
  ok(same(Object.keys(w.operations ?? {}), OPERATIONS), `wire.operations is ${Object.keys(w.operations ?? {})}`);
  ok(same(Object.keys(w.manager ?? {}), MANAGER), `wire.manager is ${Object.keys(w.manager ?? {})}`);
  ok(same(Object.keys(m.microsoftTargeting ?? {}), TARGETING), 'microsoftTargeting has other operations');
  ok(same(Object.keys(m.microsoftCall ?? {}), CALL), 'microsoftCall has other operations');
  const want = { platform: 'microsoft', apiVersion: 'v13', apiVersionSunset: null, mediaBy: 'bytes', leadHook: null };
  for (const [k, v] of Object.entries(want)) ok(w[k] === v, `wire.${k} is ${w[k]}`);
  ok(same(w.hosts ?? [], ['campaign.api.bingads.microsoft.com', 'reporting.api.bingads.microsoft.com', 'clientcenter.api.bingads.microsoft.com', '*.blob.core.windows.net']), `wire.hosts is ${w.hosts}`);
  // CHAIN_E difference 11: measured, over the 1,000 of design 14.2.
  const n = w.maxResults;
  const note = m.WIRE_NOTES?.sendResults?.note ?? '';
  ok(Number.isInteger(n) && n % 50 === 0 && n >= 100 && n < 1000, `wire.maxResults is ${n}, not a measured multiple of 50`);
  ok(note.includes(String(n)) && note.includes(MAX_RESULTS_TEST), `WIRE_NOTES.sendResults lacks ${n} or the test name "${MAX_RESULTS_TEST}"`);
  ok(read(`${PKG}/test/results.test.ts`).includes(MAX_RESULTS_TEST), `results.test.ts has no test "${MAX_RESULTS_TEST}"`);
  ok(m.IMAGE_LIMITS && typeof m.IMAGE_LIMITS === 'object', 'IMAGE_LIMITS is not exported');
  ok(same(Object.keys(m.WIRE_NOTES ?? {}), ALL), `WIRE_NOTES has not exactly the ${ALL.length} operations`);
  for (const [k, n] of Object.entries(m.WIRE_NOTES ?? {})) ok(/^https:\/\/learn\.microsoft\.com\//.test(n.page) && /^20\d\d-\d\d-\d\d$/.test(n.read) && typeof n.confirmed === 'boolean' && typeof n.note === 'string' && same(Object.keys(n), ['page', 'read', 'confirmed', 'note']), `WIRE_NOTES.${k} is incomplete`);
}

function kpi() {
  const { text } = vitest();
  const a = text.match(/KAD14: .*/)?.[0];
  const b = text.match(/Plain contact data: .*/)?.[0];
  ok(a !== undefined && a.startsWith(`KAD14: ${ALL.length} of ${ALL.length} operations`), `the KAD14 line is ${a}`);
  ok(b !== undefined && /^Plain contact data: 0 in [1-9]\d* requests/.test(b), `the plain-data line is ${b}`);
  console.log(`${a}\n${b}`);
}

function report(step, wanted) {
  const t = read(`autobuild/reports/${step}.md`).split('\n');
  for (const w of wanted) ok(w === 'Verify: exit 0' ? t.includes(w) : t.some((l) => l.replace(/^[\s>#*`-]+/, '').startsWith(w)), `autobuild/reports/${step}.md lacks the line "${w}"${w.startsWith('Verify') ? ' (a full pnpm verify run to its end)' : ''}`);
}

function added(files) {
  for (const f of files) {
    const [, minus] = (git('diff', '--numstat', base(), '--', f).trim() || '0\t0').split('\t');
    ok(minus === '0', `${f}: ${minus} lines removed or changed`);
  }
}

const [cmd, ...args] = process.argv.slice(2);
const commands = {
  wire, changed, surface, kpi,
  scope: () => scope(args[0] === 'frozen'),
  research: () => research(args[0]),
  fixtures: () => fixtures(args[0] === 'all' ? ALL : args),
  tests: () => tests(args),
  report: () => report(args[0], args.slice(1)),
  added: () => added(args),
};
if (!commands[cmd]) { console.error(`unknown command ${cmd}`); process.exit(2); }
await commands[cmd]();
if (bad.length) { console.error(`tadb ${cmd} failed:\n${bad.map((b) => `  ${b}`).join('\n')}`); process.exit(1); }
console.log(`tadb ${cmd} ok`);
