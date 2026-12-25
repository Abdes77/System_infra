// The case checks of track T15P (autobuild/plan.json). Run from the repository root, with the
// local database started (`pg_ctlcluster 16 main start`). Builders run it as it is and never edit
// it (every step protects it).
//
// It runs the shared cases of the tax-provider adapter with vitest's JSON reporter and counts the
// tests of packages/server/test/adapters/tax-provider.test.ts per driver: a test belongs to a
// driver when the first describe around it is named exactly `fake` or `stripe_tax`, and its
// title is the case id (`it(case.id, ...)`). It also reads the case data itself:
// `TAX_PROVIDER_CASES` of packages/server/test/adapters/tax-provider-cases.ts (imported by node's
// type stripping, so that file imports only types and vitest).
//
//   node autobuild/steps/t15p-cases.mjs fake          the case data has every required id with its
//                                                     kind and the facts below (CASE FACTS), every
//                                                     id is a passing test on the fake, every test
//                                                     of the file passed
//   node autobuild/steps/t15p-cases.mjs stripe-calc   as fake, and every calc case id is a passing
//                                                     test on stripe_tax, each stripe_tax title
//                                                     also a fake title
//   node autobuild/steps/t15p-cases.mjs both          as fake, the same set of titles on both
//                                                     drivers, and every test of
//                                                     tax-provider-stripe.test.ts passed, among them
//                                                     one titled exactly LEAK_TITLE
//   node autobuild/steps/t15p-cases.mjs ktp1 [--write] as both, then prints the KTP1 reading; with
//                                                     --write it also stores it in autobuild/kpi.json
//   node autobuild/steps/t15p-cases.mjs kept <step> <file>...
//                                                     (no tests) no line of the files that existed at
//                                                     the newest commit whose subject starts with
//                                                     "<step>: " was removed or changed since then
//                                                     (working tree included); lines may be added
//   node autobuild/steps/t15p-cases.mjs doc-lines     (no tests) since the commit of T15PS07, no line
//                                                     was removed from the five shared documents of
//                                                     T15PS08, except rows of the "## Suites" table of
//                                                     docs/BUILD_REPORT.md whose first cell is a suite
//                                                     id of docs/acceptance/suites.json (their result
//                                                     cells follow that file) and its generated
//                                                     `- Security:` line
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const SHARED = 'packages/server/test/adapters/tax-provider.test.ts';
const STRIPE = 'packages/server/test/adapters/tax-provider-stripe.test.ts';
const CASES_FILE = 'packages/server/test/adapters/tax-provider-cases.ts';
const CALC_IDS = [
  'state-ca',
  'state-ny',
  'state-wa',
  'exempt-tax-code',
  'nontaxable-code',
  'exempt-customer',
  'rounding-half-away',
  'invalid-address',
  'not-registered',
  'account-registrations',
  'tax-date-window',
  'unavailable-recovery',
  'bad-account',
];
const TRANSACTION_IDS = ['record-repeat', 'record-other-account', 'reverse-full-repeat', 'reverse-partial'];
const ALL_IDS = [...CALC_IDS, ...TRANSACTION_IDS];
/** The exact title of the leak test of tax-provider-stripe.test.ts (KTP1, "0 secrets or addresses in logs"). */
const LEAK_TITLE = 'leak: the key nowhere, the address only in the request body, the account only in its header';
const TARGET = '100 % of shared cases on both drivers; 0 secrets or addresses in logs';

const mode = process.argv[2];
const write = process.argv.includes('--write');
const MODES = ['fake', 'stripe-calc', 'both', 'ktp1', 'kept', 'doc-lines'];
if (!MODES.includes(mode)) {
  console.error('usage: node autobuild/steps/t15p-cases.mjs fake|stripe-calc|both|ktp1 [--write]|kept <step> <file>...|doc-lines');
  process.exit(2);
}

const fail = (message) => {
  console.error(`t15p-cases ${mode}: ${message}`);
  process.exit(1);
};

const git = (...args) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) fail(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
};

/** The removed lines of `git diff -U0 <base> -- <file>` (working tree), with their old line numbers. */
function removedLines(base, file) {
  const out = [];
  let oldLine = 0;
  for (const line of git('diff', '-U0', base, '--', file).split('\n')) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+/.exec(line);
    if (hunk) {
      oldLine = Number(hunk[1]);
      continue;
    }
    if (line.startsWith('---') || line.startsWith('+++')) continue;
    if (!line.startsWith('-')) continue;
    out.push({ at: oldLine, line });
    oldLine += 1;
  }
  return out;
}

if (mode === 'kept') {
  const [step, ...files] = process.argv.slice(3).filter((a) => a !== '--write');
  if (!step || !/^T15PS\d\d$/.test(step) || files.length === 0) fail('usage: kept <step id> <file>...');
  const base = git('log', '-1', '--format=%H', `--grep=^${step}: `).trim();
  if (!base) fail(`no commit of ${step} yet`);
  const bad = [];
  for (const file of files) {
    if (spawnSync('git', ['cat-file', '-e', `${base}:${file}`]).status !== 0) continue; // new since
    if (!fs.existsSync(file)) {
      bad.push(`${file}: removed`);
      continue;
    }
    for (const r of removedLines(base, file)) bad.push(`${file}:${r.at}: ${r.line.slice(1, 120)}`);
  }
  if (bad.length) fail(`lines removed or changed since ${step} (${base.slice(0, 12)}):\n  ${bad.slice(0, 20).join('\n  ')}`);
  console.log(`t15p-cases kept: no line of ${files.join(', ')} removed since ${step} (${base.slice(0, 12)})`);
  process.exit(0);
}

if (mode === 'doc-lines') {
  const base = git('log', '-1', '--format=%H', '--grep=^T15PS07: ').trim() || 'HEAD';
  const suites = new Set(JSON.parse(fs.readFileSync('docs/acceptance/suites.json', 'utf8')).map((x) => x.id));
  const DOCS = ['docs/ARCHITECTURE.md', 'docs/BUILD_REPORT.md', 'docs/HUMAN_TODO.md', 'docs/RUNBOOK.md', 'docs/DECISIONS.md'];
  const bad = [];
  for (const doc of DOCS) {
    // The old file's "## Suites" section, by line number (only BUILD_REPORT.md has one that counts).
    let from = 0;
    let to = 0;
    if (doc === 'docs/BUILD_REPORT.md') {
      const old = git('show', `${base}:${doc}`).split('\n');
      const start = old.findIndex((l) => l === '## Suites');
      if (start >= 0) {
        from = start + 1;
        const next = old.findIndex((l, i) => i > start && l.startsWith('## '));
        to = next < 0 ? old.length : next;
      }
    }
    for (const { at, line } of removedLines(base, doc)) {
      const cell = /^-\| ([^|]+?) \|/.exec(line);
      // The security summary line is generated (`node tools/checks/findings.mjs --report --write`).
      const security = doc === 'docs/BUILD_REPORT.md' && line.startsWith('-- Security:');
      const allowed = security || (at >= from + 1 && at <= to && cell && suites.has(cell[1].trim()));
      if (!allowed) bad.push(`${doc}:${at}: ${line.slice(1, 120)}`);
    }
  }
  if (bad.length) fail(`lines removed or reworded since ${base.slice(0, 12)}:\n  ${bad.slice(0, 20).join('\n  ')}`);
  console.log(`t15p-cases doc-lines: no line removed since ${base.slice(0, 12)} but rows of the suites table`);
  process.exit(0);
}

// ---------- CASE FACTS: the case data says what the brief of T15PS02 asks ----------

if (!fs.existsSync(CASES_FILE)) fail(`${CASES_FILE} is missing`);
let cases;
try {
  cases = (await import(pathToFileURL(CASES_FILE).href)).TAX_PROVIDER_CASES;
} catch (error) {
  fail(`${CASES_FILE} does not load in node (it may import only types and vitest): ${String(error?.message ?? error).slice(0, 300)}`);
}
if (!Array.isArray(cases)) fail(`${CASES_FILE} does not export the array TAX_PROVIDER_CASES`);
const byId = new Map(cases.map((c) => [c?.id, c]));
if (byId.size !== cases.length) fail('two cases share an id');
for (const id of ALL_IDS) if (!byId.has(id)) fail(`case ${id} is missing from TAX_PROVIDER_CASES`);
for (const c of cases) {
  const want = CALC_IDS.includes(c.id) ? 'calc' : TRANSACTION_IDS.includes(c.id) ? 'transaction' : null;
  if (want && c.kind !== want) fail(`case ${c.id} has kind ${c.kind}, not ${want}`);
  if (!want && c.kind !== 'calc' && c.kind !== 'transaction') fail(`case ${c.id} has kind ${c.kind}`);
  if (!Array.isArray(c.calls) || c.calls.length === 0) fail(`case ${c.id} has no calls`);
  for (const call of c.calls) {
    if (!['calculate', 'recordTransaction', 'reverseTransaction'].includes(call?.call)) fail(`case ${c.id}: a call is not calculate, recordTransaction or reverseTransaction`);
    if (!call.expect || typeof call.expect.ok !== 'boolean') fail(`case ${c.id}: a call has no expect.ok`);
    if (call.expect.ok === false && !['unavailable', 'invalid_address', 'not_registered', 'rejected'].includes(call.expect.kind)) fail(`case ${c.id}: a failure expects kind ${call.expect.kind}`);
  }
}
const okCalcs = (id) => byId.get(id).calls.filter((x) => x.call === 'calculate' && x.expect.ok === true);
const levels = (id) => new Set(okCalcs(id).flatMap((x) => (x.expect.lines ?? []).flatMap((l) => (l.breakdown ?? []).map((b) => b.level))));
for (const id of ['state-ca', 'state-ny', 'state-wa']) {
  const l = levels(id);
  for (const level of ['state', 'county', 'city']) if (!l.has(level)) fail(`case ${id} expects no ${level} entry`);
}
if (!levels('state-wa').has('district')) fail('case state-wa expects no district entry');
if (!okCalcs('state-ca').some((x) => Array.isArray(x.input?.lines) && x.input.lines.length === 2)) fail('case state-ca has no ok calculation of two lines');
{
  const calls = byId.get('unavailable-recovery').calls;
  const first = calls[0];
  if (!(first.down === true && first.expect.ok === false && first.expect.kind === 'unavailable')) fail('case unavailable-recovery does not start with a down call expecting unavailable');
  if (!calls.slice(1).some((x) => x.expect.ok === true)) fail('case unavailable-recovery has no ok call after the down call');
}
for (const [id, kind] of [['invalid-address', 'invalid_address'], ['not-registered', 'not_registered'], ['tax-date-window', 'rejected'], ['bad-account', 'rejected']]) {
  if (!byId.get(id).calls.some((x) => x.expect.ok === false && x.expect.kind === kind)) fail(`case ${id} expects no ${kind}`);
}
if (!byId.get('nontaxable-code').calls.some((x) => x.call === 'calculate' && x.expect.ok === true)) fail('case nontaxable-code must be an ok calculation (never not_registered)');
{
  const c = byId.get('account-registrations').calls.filter((x) => x.call === 'calculate');
  if (new Set(c.map((x) => x.account)).size < 2 || !c.some((x) => x.expect.ok) || !c.some((x) => x.expect.kind === 'not_registered')) fail('case account-registrations needs two accounts, one ok and one not_registered');
}

// ---------- the test runs ----------

function run(files, out) {
  fs.mkdirSync('.tmp', { recursive: true });
  fs.rmSync(out, { force: true });
  const r = spawnSync(
    'pnpm',
    ['exec', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${out}`],
    { stdio: ['ignore', 'ignore', 'inherit'], timeout: 600_000 },
  );
  if (!fs.existsSync(out)) fail(`vitest wrote no report (exit ${r.status}, signal ${r.signal})`);
  return JSON.parse(fs.readFileSync(out, 'utf8'));
}

const files = mode === 'fake' || mode === 'stripe-calc' ? [SHARED] : [SHARED, STRIPE];
for (const f of files) if (!fs.existsSync(f)) fail(`${f} is missing`);
const report = run(files, '.tmp/t15p-cases.json');

const results = (suffix) => {
  const file = report.testResults.find((t) => t.name.replaceAll('\\', '/').endsWith(suffix));
  if (!file) fail(`${suffix} is not in the report`);
  if (file.status === 'failed' && file.assertionResults.length === 0) {
    fail(`${suffix} did not load: ${String(file.message).slice(0, 400)}`);
  }
  return file.assertionResults;
};

const shared = results(SHARED);
const byDriver = { fake: [], stripe_tax: [] };
for (const a of shared) {
  const d = a.ancestorTitles[0];
  if (d === 'fake' || d === 'stripe_tax') byDriver[d].push(a);
}
const notPassed = shared.filter((a) => a.status !== 'passed');
if (notPassed.length) {
  fail(`${notPassed.length} test(s) of ${SHARED} did not pass: ${notPassed.map((a) => [...a.ancestorTitles, a.title].join(' > ')).slice(0, 10).join('; ')}`);
}
const titles = (d) => new Set(byDriver[d].map((a) => a.title));
const fake = titles('fake');
const stripe = titles('stripe_tax');
if (byDriver.fake.length !== fake.size) fail('two fake tests share a title; each case id is one test');
if (byDriver.stripe_tax.length !== stripe.size) fail('two stripe_tax tests share a title; each case id is one test');

const missing = (set, ids) => ids.filter((id) => !set.has(id));
const fakeMissing = missing(fake, [...byId.keys()]);
if (fakeMissing.length) fail(`case ids without a passing test on the fake: ${fakeMissing.join(', ')}`);

if (mode === 'stripe-calc') {
  const calcIds = cases.filter((c) => c.kind === 'calc').map((c) => c.id);
  const m = missing(stripe, calcIds);
  if (m.length) fail(`calc case ids missing on stripe_tax: ${m.join(', ')}`);
  const extra = [...stripe].filter((t) => !fake.has(t));
  if (extra.length) fail(`stripe_tax titles that are no fake case: ${extra.join(', ')}`);
}

let stripeTests = [];
if (mode === 'both' || mode === 'ktp1') {
  const onlyFake = [...fake].filter((t) => !stripe.has(t));
  const onlyStripe = [...stripe].filter((t) => !fake.has(t));
  if (onlyFake.length || onlyStripe.length) {
    fail(`the drivers ran different cases: only fake ${onlyFake.join(', ') || '-'}; only stripe_tax ${onlyStripe.join(', ') || '-'}`);
  }
  stripeTests = results(STRIPE);
  const bad = stripeTests.filter((a) => a.status !== 'passed');
  if (stripeTests.length === 0) fail(`${STRIPE} holds no test`);
  if (bad.length) fail(`${bad.length} test(s) of ${STRIPE} did not pass: ${bad.map((a) => a.title).slice(0, 10).join('; ')}`);
  if (!stripeTests.some((a) => a.title === LEAK_TITLE && a.status === 'passed')) {
    fail(`${STRIPE} has no passing test titled exactly "${LEAK_TITLE}"`);
  }
}

const line = `fake ${fake.size} cases, stripe_tax ${stripe.size} cases` +
  (stripeTests.length ? `, ${stripeTests.length} driver tests` : '') + ', all passed';
console.log(`t15p-cases ${mode}: ${line}`);

if (mode === 'ktp1' && write) {
  const file = 'autobuild/kpi.json';
  const kpi = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  kpi.KTP1 = {
    value: { cases: cases.length, fake: fake.size, stripe_tax: stripe.size, driverTests: stripeTests.length, failed: 0, leakTest: 'passed' },
    target: TARGET,
    pass: true,
    detail: `${line} (${SHARED}, ${STRIPE}); the leak test "${LEAK_TITLE}" passed`,
  };
  fs.writeFileSync(file, `${JSON.stringify(kpi, null, 2)}\n`);
  console.log(`t15p-cases ktp1: KTP1 written to ${file}`);
}
