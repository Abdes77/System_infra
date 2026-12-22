// The plan's checks of track TADL. Run from the repository root by the step gates:
//   node autobuild/steps/tadl-checks.mjs <command> [arguments]
// scope                 only the files the track may touch were changed since the plan commit
// contract              src/wire.ts is autobuild/specs/part-41/wire.ts.txt byte for byte
// research              the research document has its sections, addresses and dates
// package               package.json, tsconfig.json, the layout and import lines, the public surface
// fixtures <op>...      a build, an answer and an error fixture per operation, each with its members
// tests <file>...       the package's tests pass, none skipped, and each named test file ran
// notes <op>...         `wire` has the operation and WIRE_NOTES its complete entry
// limit                 maxResults is what the gate's body limit allows, and WIRE_NOTES says so
// words                 every entry of src/vendor/words.json would be refused by no-crm-code, and is used
// report <step> <l>...  the step report has a line that starts with each given text
// save <step>           (builder) runs the full `pnpm verify` to its end and records exit, time, counts and a hash
//                       of the track's code in autobuild/reports/<step>.verify.json
// verified <step>       that record says exit 0, and is of the code as it is now (or as the reviewer left it)
// kad14                 all 28 operations and the notification, fixtures and notes complete
// k6                    `pnpm kpi:k6 --gate` ran on this branch and met its target
// clean                 nothing imports the package; no file was deleted since origin/main
// docs                  the documents of Q41.1028; nothing another track wrote was removed
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PKG = 'packages/ads-wire-linkedin';
const SUM = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';
const DOC = 'https://learn.microsoft.com/en-us/linkedin/';
const RESEARCH = 'docs/research/advertising-wire-linkedin.md';
const OPS = [
  'listAccounts', 'getAccount', 'listIdentities', 'listObjects', 'getObject', 'findByMarker',
  'findTargets', 'readFigures', 'createCampaign', 'createAdGroup', 'createAd', 'setStatus',
  'setBudget', 'setEndDay', 'setBid', 'uploadImage', 'startImageUpload', 'listLeadForms',
  'createLeadForm', 'listLeads', 'listConversions', 'createConversion', 'sendResults',
];
const MANAGER = ['createAccount', 'findAccounts', 'requestIdentity', 'identityState', 'closeAccount'];
const READS = [
  'listAccounts', 'getAccount', 'listIdentities', 'listObjects', 'getObject', 'findByMarker', 'findTargets',
  'readFigures', 'listLeadForms', 'listLeads', 'listConversions', 'manager.findAccounts', 'manager.identityState',
];
const ALL = [...OPS, ...MANAGER.map((m) => `manager.${m}`)];

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const json = (f) => { try { return JSON.parse(read(f)); } catch { bad.push(`${f} is not JSON`); return null; } };
const load = (f) => import(pathToFileURL(resolve(f)).href);
/** SHA-256 per file of the track's code: the package and the three shared files. */
const codeFiles = () => {
  const names = git('ls-files', '-co', '--exclude-standard', '--', PKG, 'tools/checks/layout.mjs', '.dependency-cruiser.cjs', 'pnpm-lock.yaml');
  const out = {};
  for (const f of [...new Set(names.split('\n').filter(Boolean))].sort()) {
    if (existsSync(f)) out[f] = createHash('sha256').update(readFileSync(f)).digest('hex');
  }
  return out;
};
const hashOf = (files) => createHash('sha256').update(JSON.stringify(files)).digest('hex');
/** The commit `ab.mjs init` made for this plan. */
const base = () => {
  const all = git('log', '--format=%H', '--grep=^autobuild: plan for erp-final-TADL').trim().split('\n');
  const first = all[all.length - 1];
  if (!first) throw new Error('no commit "autobuild: plan for erp-final-TADL" found');
  return first;
};

/** What the branch adds to `main`: lines other tracks brought in by a merge of `main` are not ours. */
const mainBase = () => git('merge-base', 'origin/main', 'HEAD').trim();

const commands = {
  scope() {
    const allowed = [
      /^packages\/ads-wire-linkedin\//, /^docs\/research\/advertising-wire-linkedin\.md$/,
      /^tools\/checks\/layout\.mjs$/, /^\.dependency-cruiser\.cjs$/, /^pnpm-lock\.yaml$/, /^THIRD_PARTY\.md$/,
      /^docs\/(ARCHITECTURE|HOWTO|BUILD_REPORT|HUMAN_TODO|DECISIONS)\.md$/,
      // the run's own files, and what `pnpm accept:run` and `pnpm kpi:k6` write themselves
      /^autobuild\/(plan\.json|state\.json|kpi\.json|SPEC\.md|PLAN_REVIEW\.md|FABLE_OWED\.md|FINDINGS\.md|steps\/|reports\/|failed\/)/,
      /^docs\/KPI_LOG\.md$/, /^docs\/acceptance\/suites\.json$/,
    ];
    const files = new Set(
      git('log', '--first-parent', '--no-merges', '--format=', '--name-only', `${base()}..HEAD`).split('\n'),
    );
    for (const l of git('status', '--porcelain', '--untracked-files=all', '--no-renames').split('\n')) files.add(l.slice(3));
    files.delete('');
    for (const f of files) need(allowed.some((re) => re.test(f)), `${f} is not a file of this track`);
    need(!files.has('THIRD_PARTY.md') || read('THIRD_PARTY.md').includes(PKG), 'THIRD_PARTY.md changed without a row for the package');
  },

  contract() {
    const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
    need(sum(`${PKG}/src/wire.ts`) === SUM, 'src/wire.ts is not the contract file');
    const spec = 'autobuild/specs/part-41/wire.ts.txt';
    if (existsSync(spec)) need(sum(spec) === SUM, `${spec} changed: stop and report`);
  },

  research() {
    const t = read(RESEARCH);
    need(t.length > 0, `${RESEARCH} is missing`);
    const parts = new Map(t.split(/^### /m).slice(1).map((s) => s.split(/^## /m)[0]).map((s) => [s.split('\n')[0].replace(/`/g, '').trim(), s]));
    for (const op of [...ALL, 'leadHook']) {
      const s = parts.get(op);
      if (!s) { bad.push(`no section "### ${op}"`); continue; }
      // "**page**: <address>", "- read: 2026-12-22", "confirmed: yes": a label at the start of a line
      const label = (name) => (s.split('\n').map((l) => l.replace(/[*`]/g, '').replace(/^[-\s]+/, '')).find((l) => l.toLowerCase().startsWith(`${name}:`)) ?? '').slice(name.length + 1).trim();
      need(label('page').includes(DOC), `${op}: no line "page:" with the address`);
      need(/^202[67]-\d\d-\d\d/.test(label('read')), `${op}: no line "read:" with the day`);
      need(/^(yes|no)\b/i.test(label('confirmed')), `${op}: no line "confirmed:" with yes or no`);
    }
    for (const h of ['What this package reuses', 'Common to every request', 'Settled questions', 'Not confirmed'])
      need(new RegExp(`^## ${h}`, 'm').test(t), `no section "## ${h}"`);
  },

  async package() {
    const p = json(`${PKG}/package.json`) ?? {};
    const eq = (a, b, what) => need(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}`);
    eq([p.name, p.type, p.sideEffects, p.private], ['@erp/ads-wire-linkedin', 'module', false, true], 'package head');
    eq(p.exports, { '.': './src/index.ts' }, 'exports');
    eq(p.dependencies, { '@noble/hashes': 'catalog:' }, 'dependencies');
    eq(p.devDependencies, { typescript: 'catalog:', vitest: 'catalog:' }, 'devDependencies');
    eq(p.scripts, { typecheck: 'tsc --noEmit' }, 'scripts');
    need(p.peerDependencies === undefined && p.optionalDependencies === undefined, 'other dependencies');
    need((read('tools/checks/layout.mjs').match(/'ads-wire-linkedin'/g) ?? []).length === 1, 'layout.mjs: one line');
    const c = read('.dependency-cruiser.cjs');
    need((c.match(/^ {2}'packages\/ads-wire-linkedin',$/gm) ?? []).length === 1, '.dependency-cruiser.cjs: folders');
    need((c.match(/^ {2}'packages\/ads-wire-linkedin': \[\],$/gm) ?? []).length === 1, '.dependency-cruiser.cjs: allowed');
    const lines = git('diff', '--numstat', mainBase(), '--', 'tools/checks/layout.mjs', '.dependency-cruiser.cjs');
    need(/^2\t0\t\.dependency-cruiser\.cjs$/m.test(lines), 'more or less than two added lines in .dependency-cruiser.cjs');
    need(/^1\t0\ttools\/checks\/layout\.mjs$/m.test(lines), 'more or less than one added line in layout.mjs');
    const m = await load(`${PKG}/src/index.ts`);
    eq(Object.keys(m).sort(), ['WIRE_NOTES', 'wire'], 'exported values');
    eq([m.wire.platform, m.wire.apiVersion, m.wire.apiVersionSunset, m.wire.hosts, m.wire.mediaBy, m.wire.maxResults],
      ['linkedin', '202611', '2027-11-16', ['api.linkedin.com', 'www.linkedin.com'], 'uploadUrl', 300], 'constants');
  },

  fixtures(...ops) {
    for (const op of ops.length ? ops : ALL) {
      const dir = `${PKG}/test/fixtures/${op}`;
      const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
      for (const kind of ['build', 'answer', 'error']) {
        need(files.some((f) => new RegExp(`^${kind}(-[a-z0-9-]+)?\\.json$`).test(f)), `${op}: no ${kind} fixture`);
      }
      for (const f of files) {
        const at = `${dir}/${f}`;
        const x = json(at);
        if (!x) continue;
        need(String(x.page).startsWith(DOC), `${at}: page`);
        need(/^202[67]-\d\d-\d\d$/.test(String(x.read)), `${at}: read`);
        need(typeof x.confirmed === 'boolean', `${at}: confirmed`);
        need(typeof x.note === 'string' && (x.confirmed || x.note.length > 0), `${at}: note`);
        need(x.ctx !== undefined && x.input !== undefined, `${at}: ctx or input`);
        if (f.startsWith('build')) need(x.request && x.response === undefined, `${at}: request`);
        else need(x.response && typeof x.response.status === 'number' && x.expected && x.expected.ok === !f.startsWith('error'), `${at}: response or expected`);
      }
    }
  },

  tests(...files) {
    mkdirSync('.tmp', { recursive: true });
    const out = '.tmp/tadl-tests.json';
    rmSync(out, { force: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', PKG, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const j = existsSync(out) ? json(out) : null;
    if (!j || r.status !== 0) { console.error(`${r.stdout ?? ''}${r.stderr ?? ''}`.slice(-6000)); bad.push(`vitest ended with ${r.status}`); }
    if (!j) return;
    const lines = `${r.stdout}`.split('\n').filter((l) => /KAD14|Plain personal data|Exceptions of parse/.test(l));
    for (const l of [...new Set(lines)]) console.log(l.trim());
    if (files.includes('results-generated.test.ts')) {
      const n = Number(/Plain personal data in a request: 0 of (\d+)/.exec(lines.join('\n'))?.[1] ?? -1);
      need(n >= 2000, 'no line "Plain personal data in a request: 0 of <at least 2000>"');
    }
    if (files.includes('parse-never-throws.test.ts')) need(/Exceptions of parse: 0 of 5000\b/.test(lines.join('\n')), 'no line "Exceptions of parse: 0 of 5000"');
    need(j.success === true && j.numFailedTests === 0 && j.numFailedTestSuites === 0, `failed tests: ${j.numFailedTests}`);
    need(j.numPendingTests === 0 && j.numTodoTests === 0, 'skipped or todo tests');
    for (const f of files) {
      const e = j.testResults.find((t) => String(t.name).endsWith(`${PKG}/test/${f}`));
      need(e && e.status === 'passed' && e.assertionResults.length > 0, `test/${f} did not run and pass`);
    }
    console.log(`${j.numPassedTests} tests passed`);
  },

  async notes(...ops) {
    const { wire, WIRE_NOTES } = await load(`${PKG}/src/index.ts`);
    for (const op of ops) {
      const [holder, name] = op.startsWith('manager.') ? [wire.manager, op.slice(8)] : [wire.operations, op];
      if (op === 'leadHook') need(typeof wire.leadHook?.verify === 'function' && typeof wire.leadHook?.read === 'function', 'wire has no leadHook');
      else need(typeof holder?.[name]?.build === 'function' && typeof holder?.[name]?.parse === 'function', `wire has no ${op}`);
      if (op !== 'leadHook') need(holder?.[name]?.effect === (READS.includes(op) ? 'read' : 'change'), `${op}: effect is ${holder?.[name]?.effect}`);
      const n = WIRE_NOTES[op];
      need(n && String(n.page).startsWith(DOC) && /^202[67]-\d\d-\d\d$/.test(n.read) && typeof n.confirmed === 'boolean' && typeof n.note === 'string', `WIRE_NOTES.${op} is missing or incomplete`);
    }
  },

  // autobuild/CHAIN_E.md difference 11: the largest multiple of 50 full entries the gate's body takes.
  async limit() {
    const { wire, WIRE_NOTES } = await load(`${PKG}/src/index.ts`);
    const ctx = { accountId: '510000001', managerId: null, currency: 'USD', currencyDigits: 2, timeZone: 'UTC', identityId: '2414183', now: '2026-12-21T10:00:00.000Z' };
    const full = (i) => ({
      key: String(i).padEnd(100, 'k'), kind: 'qualified', at: '2026-12-20T10:00:00.000Z', valueMinor: Number.MAX_SAFE_INTEGER, currency: 'USD',
      clickIds: { li_fat_id: 'a'.repeat(100) }, platformLeadId: 'a'.repeat(100), email: 'someone@example.com', phone: '+16505551212', consent: 'granted',
    });
    const bytes = (n) => Buffer.byteLength(wire.operations.sendResults.build(ctx, { conversionId: '9'.repeat(30), results: Array.from({ length: n }, (_, i) => full(i + 1)) }).body);
    const one = bytes(1);
    const each = bytes(2) - one; // with its comma
    const most = Math.floor((262144 - (one - each)) / each);
    const want = Math.floor(most / 50) * 50;
    need(wire.maxResults === want, `maxResults is ${wire.maxResults}; ${most} full entries of ${each} bytes fit, so it is ${want}`);
    need(bytes(wire.maxResults) <= 262144, 'maxResults full entries do not fit');
    const note = String(WIRE_NOTES.sendResults?.note);
    need(note.includes(String(wire.maxResults)) && note.includes('max-results.test.ts'), 'WIRE_NOTES.sendResults lacks the measured number or the name max-results.test.ts');
  },

  words() {
    const f = `${PKG}/src/vendor/words.json`;
    if (!existsSync(f)) return;
    const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
    const code = walk(`${PKG}/src`).filter((x) => x.endsWith('.ts')).map(read).join('\n');
    for (const [k, v] of Object.entries(json(f) ?? {})) {
      need(typeof v === 'string' && /(?<![A-Za-z0-9_])(deal|contact|company|companies)(?![A-Za-z0-9_])/i.test(v), `words.json ${k}: the check would accept this value, so it belongs in the code`);
      need(new RegExp(`\\bwords\\.${k}\\b`).test(code), `words.json ${k}: not used in src`);
    }
  },

  report(step, ...lines) {
    const t = read(`autobuild/reports/${step}.md`);
    for (const l of lines) need(t.split('\n').some((x) => x.replace(/^[-*\s`]+/, '').startsWith(l)), `the report of ${step} has no line "${l}"`);
  },

  save(step) {
    if (!/^TADLS\d\d[a-z]?$/.test(step ?? '')) throw new Error('save <step id>');
    const out = `autobuild/reports/${step}.verify.json`;
    rmSync(out, { force: true });
    mkdirSync('.tmp', { recursive: true });
    mkdirSync('autobuild/reports', { recursive: true });
    const report = '.tmp/verify/vitest.json';
    rmSync(report, { force: true });
    const before = codeFiles();
    const at = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > .tmp/tadl-verify-${step}.log 2>&1`]);
    const seconds = Math.round((Date.now() - at) / 1000);
    const j = existsSync(report) ? json(report) : null;
    const same = hashOf(before) === hashOf(codeFiles());
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    const own = (j?.testResults ?? []).find((x) => String(x.name).endsWith(`${PKG}/test/imports.test.ts`))?.status ?? null;
    const record = {
      step, at: new Date(at).toISOString(), exit: r.status, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0,
      failedTests: j?.numFailedTests ?? null, failedFiles: failed, importsTest: own, hash: hashOf(before), code: before,
    };
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (.tmp/tadl-verify-${step}.log)`);
    need(same, 'files of the package changed while it ran: run it again');
    if (same) writeFileSync(out, `${JSON.stringify(record, null, 1)}\n`);
    if (!bad.length) console.log(`Verify: exit 0 in ${seconds} s (${record.files} test files, ${record.tests} tests)`);
  },

  verified(step) {
    const f = `autobuild/reports/${step}.verify.json`;
    const x = existsSync(f) ? json(f) : null;
    if (!x) { bad.push(`${f} is missing: the builder runs "node autobuild/steps/tadl-checks.mjs save ${step}"`); return; }
    need(x.step === step && x.exit === 0 && x.failedTests === 0, `${f}: exit ${x.exit}, failed tests ${x.failedTests}`);
    need(x.files > 1000, `${f}: only ${x.files} test files, so it is not a full run`);
    need(x.importsTest === 'passed', `${f}: ${PKG}/test/imports.test.ts did not pass`);
    need(hashOf(x.code) === x.hash, `${f} was edited`);
    const line = /^Verify: exit 0 in ([0-9]+) s/m.exec(read(`autobuild/reports/${step}.md`));
    need(line && Number(line[1]) === x.seconds, `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    const now = codeFiles();
    if (hashOf(now) === x.hash) return;
    const changed = [...new Set([...Object.keys(now), ...Object.keys(x.code)])].filter((k) => now[k] !== x.code[k]).sort();
    // Only the review gate may see other code than the full run saw, and then the review report says so.
    const current = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current : null;
    if (current?.id !== step || current?.phase !== 'review') {
      bad.push(`the code changed after the full run (${changed.join(', ')}): run save again`);
      return;
    }
    const review = read(`autobuild/reports/${step}.review.md`);
    need(/^Changed after the full run:/m.test(review), `the review report of ${step} lacks "Changed after the full run:"`);
    for (const k of changed) need(review.includes(k), `the review report of ${step} does not name ${k}`);
    console.log(`changed by the review after the full run, not covered by it (the next step's full run is): ${changed.join(', ')}`);
  },

  async kad14() {
    commands.fixtures();
    await commands.notes(...ALL, 'leadHook');
    const { wire, WIRE_NOTES } = await load(`${PKG}/src/index.ts`);
    const have = [...Object.keys(wire.operations), ...Object.keys(wire.manager ?? {}).map((m) => `manager.${m}`)].sort();
    need(have.join() === [...ALL].sort().join(), `operations of wire: ${have.join()}`);
    need(Object.keys(WIRE_NOTES).length === 29, `WIRE_NOTES has ${Object.keys(WIRE_NOTES).length} entries, 29 expected`);
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', `${PKG}/test/conformance.test.ts`, '--reporter=default'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    need(r.status === 0, 'the conformance test fails');
    need(/KAD14 28 of 28/.test(`${r.stdout}${r.stderr}`), 'the conformance test does not print "KAD14 28 of 28"');
  },

  k6() {
    const added = git('diff', mainBase(), '--', 'docs/KPI_LOG.md').split('\n').filter((l) => /^\+\|/.test(l) && l.includes('| K6 |'));
    need(added.length > 0, 'docs/KPI_LOG.md has no K6 row since the plan commit: run pnpm kpi:k6 --gate');
    need(json('autobuild/kpi.json')?.K6?.pass === true, 'autobuild/kpi.json: K6 is not at target');
  },

  /** Nothing imports the package, and no file of another track was deleted. */
  clean() {
    const g = spawnSync('git', ['grep', '-n', '-I', '@erp/ads-wire-linkedin', '--', 'apps', 'packages', `:!${PKG}`], { encoding: 'utf8' });
    need(g.status === 1, `git grep ended with ${g.status}: ${g.stdout}${g.stderr}`);
    git('rev-parse', '--verify', '--quiet', 'origin/main^{commit}');
    git('merge-base', 'origin/main', 'HEAD');
    const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive');
    need(gone === '', `deleted files:\n${gone}`);
  },

  docs() {
    const files = ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/BUILD_REPORT.md', 'docs/HUMAN_TODO.md', 'docs/DECISIONS.md'];
    for (const l of git('diff', '--numstat', mainBase(), '--', ...files).split('\n').filter(Boolean)) {
      const [, del, f] = l.split('\t');
      need(del === '0', `${f}: ${del} lines removed`);
    }
    const section = (f, heading) => {
      const lines = read(f).split('\n');
      const i = lines.indexOf(heading);
      need(i >= 0, `${f}: no heading "${heading}"`);
      if (i < 0) return '';
      const n = lines.findIndex((l, k) => k > i && /^## /.test(l));
      return lines.slice(i, n < 0 ? undefined : n).join('\n');
    };
    const has = (t, where, words) => { for (const w of words) need(t.includes(w), `${where}: "${w}" is missing`); };
    has(section('docs/ARCHITECTURE.md', '## LinkedIn ads wire (track TADL)'), 'ARCHITECTURE', ['@erp/ads-wire-linkedin', 'wire.ts', 'DRAFT', 'maxResults', 'WIRE_NOTES', 'src/group-budget.ts', 'member', 'accountOf']);
    has(section('docs/HOWTO.md', '## Move the LinkedIn wire to a new monthly version'), 'HOWTO', ['apiVersion', 'apiVersionSunset', 'WIRE_NOTES', 'pnpm test packages/ads-wire-linkedin']);
    has(section('docs/BUILD_REPORT.md', '## Final build, track TADL'), 'BUILD_REPORT', ['KAD14', '28 of 28', 'K6', 'TADLS01', 'TADLS15', 'pnpm verify', 'Not verified', 'Deploy: nothing']);
    const arch = read('docs/ARCHITECTURE.md').split(/^## /m);
    need(/^\| `packages\/ads-wire-linkedin` \|/m.test(arch.find((s) => s.startsWith('1. Components')) ?? ''), 'ARCHITECTURE section 1: no table row for the package');
    need(/^ads-wire-linkedin +-> \(none\)/m.test(arch.find((s) => s.startsWith('2. Dependency rules')) ?? ''), 'ARCHITECTURE section 2: no line "ads-wire-linkedin -> (none)"');
    const d = section('docs/DECISIONS.md', '## Final build, track TADL');
    need((d.match(/^- TADLS\d\d/gm) ?? []).length >= 5, 'DECISIONS: fewer than five lines of the track');
    has(d, 'DECISIONS', ['202611', 'wire.ts', 'DRAFT', 'setEndDay', 'maxResults']);
    const todo = read('docs/HUMAN_TODO.md');
    const line = (id) => todo.split('\n').find((l) => l.includes(`**${id}**`)) ?? '';
    has(line('41-TADL-1'), 'HUMAN_TODO 41-TADL-1', ['node tools/ads/live-linkedin.mjs']);
    has(line('41-TADL-2'), 'HUMAN_TODO 41-TADL-2', ['16 November 2027', 'rw_ads', 'r_ads_reporting', 'rw_organization_admin', 'w_organization_social', 'rw_conversions', 'r_marketing_leadgen_automation']);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) { console.error(`usage: tadl-checks.mjs ${Object.keys(commands).join(' | ')}`); process.exit(2); }
try { await commands[name](...args); } catch (e) { bad.push(String(e?.stack ?? e)); }
if (bad.length) { console.error(`tadl ${name}:\n${bad.map((b) => `  ${b}`).join('\n')}`); process.exit(1); }
console.log(`tadl ${name} ok`);
