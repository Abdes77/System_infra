// Checks of track TADK (`@erp/ads`), written by the planning agent. Builders and reviewers do not
// edit files under autobuild/ (autobuild/RULES.md, builder rule 11), so these are fixed for the
// whole run. Each subcommand exits 1 with one line per problem, or 0 with one short line. Every
// expected number is taken from autobuild/SPEC.md or docs/design/part-41.md 14.4, 14.5, 14.7.
//
//   package                    package.json, tsconfig, the shared lists, the import rules (Q41.101)
//   types                      every type of design 14.4 and 14.5 stands in src, comments included (Q41.102)
//   signatures <name>...       the function signatures of design 14.4 and 14.5 stand in src
//   exports <step>             the value exports of src/index.ts at the end of that step, nothing else
//   capabilities               CAPABILITIES against the tables of 14.4, 14.7 and Q41.103
//   hardlimit                  `hardLimit` is named in src/capabilities.ts only (Q41.103)
//   spot <topic>...            worked examples: keys, landing, item, spend, guard, watch, budget
//   cases <kind> [<step>]      the fixed cases: spend, item, guard, watch (count, names, why, coverage)
//   show <kind> <name> [--expected]   prints one case, the answer only when asked
//   run <kind>...              every fixed case through src/index.ts, whole answers compared
//   kept <kind>...             no fixed case is gone; a changed one is named in a report or a decision line
//   mended <step>              a changed src or reference file the step does not own is named
//   report <step> <text>...    the report's lines, `Verify:` among them; the duties of a review once written
//   reviewed <step>            every finished step before it was really reviewed
//   time <seconds>             the package's tests, run three times: all pass every time; the median within the seconds, no case over 1.5 s
//   speed <ms>                 guardChanges for the size of Q41.132, also at a month end: best median of five series
//   play <ms> <chunks>         worker.ts on every processor: no violation, speed, share with the watchdog
//   proof-imports [independent]   what the checks and the independent proof may import
//   once kad1 <step> <seed> | planted <seed> | plants | independent <seed>
//                              a heavy proof, alone on the machine; a pass is stored under a hash of the
//                              command and of everything it runs, and only then not run again
//   kad1 <step> <seed>         the KAD1 reading and row, every share worked out again from raw counts
//   planted <seed>             the eleven planted faults, from raw counts
//   base <test file>... | --verify    does it fail without this track? (worktree of the start commit; to find a cause, no step closes on it)
//   verified                   the full `pnpm verify` of TADKS19, from vitest's own report
//   docs                       the documents of Q41.134, added lines only
//   seal                       track session only: writes this file's SHA-256 into autobuild/plan.json
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** What the track is built on: `main` as merged into ours by 10c66fffe. Nothing of `@erp/ads` is in it. */
const START = '4a3dfb7ef';
const root = resolve(new URL('../..', import.meta.url).pathname);
const pkg = process.env.TADK_PKG ?? join(root, 'packages', 'ads');
const [cmd, ...rest] = process.argv.slice(2);
const bad = [];
const ok = (cond, text) => { if (!cond) bad.push(text); };
const readRoot = (rel) => { try { return readFileSync(join(root, rel), 'utf8'); } catch { return ''; } };
const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).stdout.trim();
const canon = (v) => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
};
const eq = (got, want, what) => ok(canon(got) === canon(want), `${what}: got ${canon(got)?.slice(0, 400)}, want ${canon(want).slice(0, 400)}`);
const sorted = (list) => [...(list ?? [])].sort();
const load = async (rel = 'src/index.ts') => import(pathToFileURL(join(pkg, rel)).href);
const finish = (line) => {
  if (bad.length) { for (const b of bad.slice(0, 60)) console.error(`tadk ${cmd}: ${b}`); process.exit(1); }
  console.log(`tadk ${cmd}: ${line}`);
};
/** `TADKS10a`, a step that replaces TADKS10, counts as TADKS10. */
const baseId = (step) => step.replace(/[a-z]$/, '');
const TMP = join(root, '.tmp', 'tadk');
const tmpJson = (name) => { try { return JSON.parse(readFileSync(join(TMP, name), 'utf8')); } catch { return null; } };
const putJson = (name, value) => { mkdirSync(TMP, { recursive: true }); writeFileSync(join(TMP, name), `${JSON.stringify(value, null, 1)}\n`); };
/** The lines a step wrote: its report, its review, and its lines in docs/DECISIONS.md, without list marks. */
const plain = (text) => text.split('\n').map((l) => l.replace(/^[-*\s`]+/, '').replace(/`+\s*$/, ''));
const decisions = () => plain(readRoot('docs/DECISIONS.md')).filter((l) => /^TADKS\d/.test(l));
const stepLines = (step) => [
  ...plain(readRoot(`autobuild/reports/${step}.md`)), ...plain(readRoot(`autobuild/reports/${step}.review.md`)),
  ...decisions().filter((l) => baseId(/^TADKS\w+/.exec(l)[0]) === baseId(step)).map((l) => l.replace(/^TADKS\w+( review)?: /, '')),
];
const tree = (dir) => !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => e.isDirectory() ? tree(join(dir, e.name)) : [join(dir, e.name)]);

// ---------- package ----------
async function checkPackage() {
  const p = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
  eq([p.name, p.private, p.type, p.sideEffects], ['@erp/ads', true, 'module', false], 'package.json name, private, type, sideEffects');
  eq(p.exports, { '.': './src/index.ts', './simulate': './src/simulate/index.ts' }, 'package.json exports');
  eq(p.dependencies, { '@erp/money': 'workspace:*', '@erp/workflow': 'workspace:*', '@noble/hashes': 'catalog:', 'get-east-asian-width': 'catalog:', zod: 'catalog:' }, 'dependencies');
  eq(p.devDependencies, { 'fast-check': 'catalog:', typescript: 'catalog:', vitest: 'catalog:' }, 'devDependencies');
  eq(p.scripts, { typecheck: 'tsc --noEmit' }, 'scripts');
  const ts = JSON.parse(readFileSync(join(pkg, 'tsconfig.json'), 'utf8'));
  eq(ts, { extends: '../../tsconfig.base.json', compilerOptions: { types: ['node'] }, include: ['src', 'test'] }, 'tsconfig.json');
  ok(!existsSync(join(pkg, 'test', 'contract')), 'packages/ads/test/contract must not exist (it would be a frozen contract)');
  ok(/'ads',/.test(readRoot('tools/checks/layout.mjs')), "tools/checks/layout.mjs lacks 'ads'");
  const ws = readRoot('pnpm-workspace.yaml');
  ok(/^ {2}"fast-check": 5\.0\.1$/m.test(ws), 'catalog line `"fast-check": 5.0.1`');
  ok(/^ {2}"get-east-asian-width": 1\.7\.0$/m.test(ws), 'catalog line `"get-east-asian-width": 1.7.0`');
  const pins = readRoot('tools/checks/pins.mjs');
  ok(/^ {2}'fast-check': '5',$/m.test(pins), "tools/checks/pins.mjs, allowedMajor: 'fast-check': '5',");
  ok(/^ {2}'get-east-asian-width': '1',$/m.test(pins), "tools/checks/pins.mjs, allowedMajor: 'get-east-asian-width': '1',");
  const c = createRequire(import.meta.url)(join(root, '.dependency-cruiser.cjs'));
  const names = new Set(c.forbidden.map((r) => r.name));
  ok(c.folders.includes('packages/ads'), '.dependency-cruiser.cjs: packages/ads not in folders');
  for (const f of c.folders) {
    const s = f.split('/')[1];
    if (s === 'ads') continue;
    const may = ['money', 'workflow', 'script-sdk'].includes(s);
    ok(names.has(`not-allowed:ads->${s}`) === !may, `ads -> ${s} must be ${may ? 'allowed' : 'refused'}`);
    ok(names.has(`not-allowed:${s}->ads`) === !['apps/client', 'apps/admin'].includes(f), `${f} -> ads: only apps/client and apps/admin get it (from the loop)`);
  }
  ok(names.has('subpath:ads->workflow'), 'ads -> workflow must be limited to the subpath canonical');
  // Later steps protect some of these; ab.mjs watches nothing at all when one protected path is missing.
  for (const f of ['src/model.ts', 'src/plan.ts', 'src/capabilities.ts', 'src/change.ts', 'src/diff.ts', 'src/guard.ts', 'src/watch.ts', 'src/landing.ts', 'src/simulate/index.ts', 'src/index.ts', 'test/imports.test.ts', 'test/exports.test.ts']) ok(existsSync(join(pkg, f)), `packages/ads/${f} is missing`);
  finish('package and shared lists ok');
}

// ---------- the design's declarations ----------
const squeeze = (s) => s.replace(/"/g, "'").replace(/[\s;,]+/g, '').replace(/([=({:<])\|/g, '$1');
function declarations() {
  const text = readRoot('docs/design/part-41.md');
  const part = text.slice(text.indexOf('### 14.4 '), text.indexOf('### 14.6 '));
  const out = [];
  for (const [, block] of part.matchAll(/```ts\n([\s\S]*?)```/g)) {
    const lines = block.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const m = /^export (interface|type|function|const) (\w+)/.exec(lines[i]);
      if (!m) continue;
      const doc = i > 0 && lines[i - 1].startsWith('/**') ? lines[i - 1] : '';
      const body = [lines[i]];
      while (i + 1 < lines.length && lines[i + 1] !== '' && !/^(export |\/\*\*)/.test(lines[i + 1])) body.push(lines[++i]);
      // Design 14.5 writes `Platform` in LiveObject; the kernel's name for that type is AdsPlatform (14.4).
      out.push({ kind: m[1], name: m[2], doc, body: body.join('\n').replace(/\bplatform: Platform;/, 'platform: AdsPlatform;') });
    }
  }
  return out;
}
const source = () => tree(join(pkg, 'src')).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(f, 'utf8'));
function checkTypes() {
  const src = source().map(squeeze);
  let n = 0;
  for (const d of declarations()) {
    if (d.kind !== 'interface' && d.kind !== 'type') continue;
    n++;
    ok(src.some((s) => s.includes(squeeze(d.doc + d.body))), `type ${d.name} is not in src word for word (comments included)`);
  }
  ok(n === 35, `only ${n} types found in the design; the check is broken`);
  finish(`${n} types word for word`);
}
function checkSignatures() {
  const src = source().map(squeeze);
  const decl = new Map(declarations().map((d) => [d.name, d]));
  for (const name of rest) {
    const d = decl.get(name);
    ok(d, `${name} is not declared in the design`);
    if (d) ok(src.some((s) => s.includes(squeeze(d.body))), `the signature of ${name} differs from the design (parameter names included)`);
  }
  finish(`${rest.length} signatures`);
}

// ---------- exports ----------
const GROWS = [
  ['TADKS01', []], ['TADKS02', ['CAPABILITIES']], ['TADKS03', ['checkPlan', 'planHash']], ['TADKS04', []],
  ['TADKS05', ['changeKey', 'objectMarker', 'parseLanding', 'landingUrl']], ['TADKS06', ['planChanges']],
  ['TADKS07', ['planVersionProblems']], ['TADKS07A', []], ['TADKS08', []], ['TADKS09', []], ['TADKS09B', []], ['TADKS10', ['itemAfter']],
  ['TADKS11', ['worstCase']], ['TADKS12', ['guardChanges']], ['TADKS13', ['watchSpend']], ['TADKS13A', []], ['TADKS13B', []], ['TADKS13C', []],
  ['TADKS14', ['largestDaily', 'largestBudget', 'largestMovableDaily', 'fundedUntil']],
];
async function checkExports() {
  const at = GROWS.findIndex(([id]) => id === baseId(rest[0] ?? ''));
  ok(at >= 0 || rest[0] === 'all', `unknown step ${rest[0]}`);
  // A step that was blocked or skipped adds no name, so the rest of the track is not held up by it.
  const state = JSON.parse(readRoot('autobuild/state.json') || '{}').steps ?? {};
  const left = (id) => ['blocked', 'skipped'].includes(state[id]?.status) && !Object.entries(state).some(([k, x]) => new RegExp(`^${id}[a-z]$`).test(k) && x.status === 'done');
  const want = GROWS.slice(0, at < 0 ? GROWS.length : at + 1).filter(([id]) => !left(id)).flatMap(([, n]) => n);
  eq(sorted(Object.keys(await load())), sorted(want), 'value exports of src/index.ts');
  const index = readFileSync(join(pkg, 'src', 'index.ts'), 'utf8');
  ok(!/export \*/.test(index), 'src/index.ts exports by name, never `export *`');
  ok(!/simulate/.test(index.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), 'src/index.ts reaches simulate');
  for (const d of declarations()) {
    if (['interface', 'type'].includes(d.kind) && d.name !== 'SimPlatform') ok(new RegExp(`\\b${d.name}\\b`).test(index), `type ${d.name} is not exported by src/index.ts`);
  }
  if (at < 0) eq(Object.keys(await load('src/simulate/index.ts')), ['createSimPlatform'], 'exports of ./simulate');
  finish(`${want.length} values and every type`);
}

// ---------- capabilities ----------
const T = (s) => { const [n, chars] = s.split('x').map((x) => x.trim()); const [min, max] = n.split('-').map(Number); return { min, max: max ?? min, chars: Number(chars) }; };
const G = ['1.91:1', '1:1', '4:5'];
const ALL_BIDS = ['max_clicks', 'max_conversions', 'target_cost'];
const search = { headlines: T('3-15x30'), descriptions: T('2-4x90'), paths: T('0-2x15'), businessName: T('1x25') };
const CAPS = {
  google: { kinds: ['search', 'performance_max', 'demand_gen'], goals: ['leads', 'calls', 'sales', 'visits'], bids: ALL_BIDS, budgetOn: 'campaign', maxAdGroups: 20, minDailyUsdCents: { search: 100, performance_max: 100, demand_gen: 500 }, spend: { dayPerMille: 2000, period: { kind: 'month', fullMonthMilliDays: 30400 }, settleHours: 24, effectMinutes: 30 }, edits: { maxBudgetEdits: 10, perMinutes: 1440, gapSeconds: 0 }, figureDelayMinutes: 180, leadForms: true, results: true, resultMaxAgeDays: 90, facets: ['interest'], managed: { possible: true, needsIdentity: false, hardLimit: 'cap' }, texts: { search, performance_max: { headlines: T('3-15x30'), longHeadlines: T('1-5x90'), descriptions: T('2-5x90'), paths: T('0-2x15'), businessName: T('1x25') }, demand_gen: { headlines: T('1-5x40'), descriptions: T('1-5x90'), businessName: T('1x25') } }, media: { search: [0, 0], performance_max: [2, 0], demand_gen: [1, 0] }, ratios: G },
  meta: { kinds: ['feed'], goals: ['leads', 'calls', 'sales', 'visits'], bids: ALL_BIDS, budgetOn: 'campaign', maxAdGroups: 20, minDailyUsdCents: { feed: 500 }, spend: { dayPerMille: 1750, period: { kind: 'week', startsOn: 0 }, settleHours: 48, effectMinutes: 30 }, edits: { maxBudgetEdits: 4, perMinutes: 60, gapSeconds: 30 }, figureDelayMinutes: 60, leadForms: true, results: true, resultMaxAgeDays: 7, facets: ['interest'], managed: { possible: true, needsIdentity: true, hardLimit: 'cap' }, texts: { feed: { headlines: T('1-5x255'), descriptions: T('0-5x255'), primaryTexts: T('1-5x2200'), businessName: T('1x75') } }, media: { feed: [1, 0] }, ratios: [...G, '9:16'] },
  microsoft: { kinds: ['search'], goals: ['visits', 'sales', 'leads', 'calls'], bids: ALL_BIDS, budgetOn: 'campaign', maxAdGroups: 20, minDailyUsdCents: { search: 100 }, spend: { dayPerMille: 2000, period: { kind: 'month', fullMonthMilliDays: null }, settleHours: 24, effectMinutes: 60 }, edits: { maxBudgetEdits: 10, perMinutes: 1440, gapSeconds: 0 }, figureDelayMinutes: 180, leadForms: false, results: true, resultMaxAgeDays: 90, facets: [], managed: { possible: true, needsIdentity: false, hardLimit: null }, texts: { search }, media: { search: [0, 0] }, ratios: [] },
  tiktok: { kinds: ['feed'], goals: ['leads', 'visits', 'sales'], bids: ALL_BIDS, budgetOn: 'campaign', maxAdGroups: 1, minDailyUsdCents: { feed: 5000 }, spend: { dayPerMille: 1250, period: { kind: 'week', startsOn: 0 }, settleHours: 48, effectMinutes: 60 }, edits: { maxBudgetEdits: 1, perMinutes: 1440, gapSeconds: 0 }, figureDelayMinutes: 1440, leadForms: true, results: true, resultMaxAgeDays: 28, facets: ['interest'], managed: { possible: true, needsIdentity: true, hardLimit: 'balance' }, texts: { feed: { primaryTexts: T('1-5x100'), businessName: T('1x40') } }, media: { feed: [1, 1] }, ratios: ['9:16', '1:1', '16:9'] },
  linkedin: { kinds: ['feed'], goals: ['leads', 'visits'], bids: ALL_BIDS, budgetOn: 'ad_group', maxAdGroups: 1, minDailyUsdCents: { feed: 1000 }, spend: { dayPerMille: 2000, period: { kind: 'week', startsOn: 1 }, settleHours: 48, effectMinutes: 60 }, edits: { maxBudgetEdits: 10, perMinutes: 1440, gapSeconds: 0 }, figureDelayMinutes: 180, leadForms: true, results: true, resultMaxAgeDays: 90, facets: ['industry', 'job_function', 'seniority', 'firm_size'], managed: { possible: true, needsIdentity: true, hardLimit: null }, texts: { feed: { headlines: T('1x200'), descriptions: T('0-1x300'), primaryTexts: T('1x3000'), businessName: T('1x25') } }, media: { feed: [1, 0] }, ratios: G },
  amazon: { kinds: ['product'], goals: ['sales'], bids: ['max_clicks'], budgetOn: 'campaign', maxAdGroups: 20, minDailyUsdCents: { product: 100 }, spend: { dayPerMille: 2000, period: { kind: 'month', fullMonthMilliDays: null }, settleHours: 72, effectMinutes: 60 }, edits: { maxBudgetEdits: 10, perMinutes: 1440, gapSeconds: 0 }, figureDelayMinutes: 1440, leadForms: false, results: false, resultMaxAgeDays: 0, facets: [], managed: { possible: false, needsIdentity: false, hardLimit: null }, texts: {}, media: { product: [0, 0] }, ratios: [] },
};
async function checkCapabilities() {
  const { CAPABILITIES } = await load();
  const frozen = (v) => v === null || typeof v !== 'object' || (Object.isFrozen(v) && Object.values(v).every(frozen));
  ok(frozen(CAPABILITIES), 'CAPABILITIES is not deep-frozen');
  eq(sorted(Object.keys(CAPABILITIES)), sorted(Object.keys(CAPS)), 'platforms');
  // The builder's report, the reviewer's, the decision lines, and those of a replacement step.
  const report = [...tree(join(root, 'autobuild', 'reports')).filter((f) => /\/TADKS02[a-z]?(\.review)?\.md$/.test(f))
    .flatMap((f) => plain(readFileSync(f, 'utf8'))), ...decisions()].join('\n').toLowerCase();
  for (const [name, w] of Object.entries(CAPS)) {
    const g = CAPABILITIES[name] ?? {};
    eq(g.platform, name, `${name}.platform`);
    for (const k of ['kinds', 'goals', 'bids', 'facets']) eq(sorted(g[k]), sorted(w[k]), `${name}.${k}`);
    const raised = report.includes(`higher than the table: ${name}`);
    for (const k of ['budgetOn', 'maxAdGroups', 'edits', 'leadForms', 'results', 'resultMaxAgeDays', 'managed', 'minDailyUsdCents']) eq(g[k], w[k], `${name}.${k}`);
    if (raised) {
      // A page allows more than the table: every number may only be higher (Q41.103).
      const num = (x) => [x?.spend?.dayPerMille, x?.spend?.settleHours, x?.spend?.effectMinutes, x?.figureDelayMinutes];
      num(w).forEach((v, i) => { ok(num(g)[i] >= v, `${name}: ${['dayPerMille', 'settleHours', 'effectMinutes', 'figureDelayMinutes'][i]} is lower than the table`); });
      const p = g.spend?.period, q = w.spend.period;
      if (p?.kind === 'month' && q.kind === 'month') ok((p.fullMonthMilliDays ?? 31000) >= (q.fullMonthMilliDays ?? 31000), `${name}: a full month lower than the table`);
    } else eq([g.spend, g.figureDelayMinutes], [w.spend, w.figureDelayMinutes], `${name}: spend and figureDelayMinutes (more than the table only with the report line "Higher than the table: ${name}: ...")`);
    for (const k of w.kinds) {
      eq(g.texts?.[k] ?? {}, w.texts[k] ?? {}, `${name}.texts.${k}`);
      const m = g.media?.[k];
      eq([m?.minImages, m?.minVideos], w.media[k], `${name}.media.${k}`);
      if (k !== 'search') eq(sorted(m?.ratios), sorted(w.ratios), `${name}.media.${k}.ratios`);
    }
    ok((g.sources ?? []).length >= 1, `${name}.sources is empty`);
    for (const s of g.sources ?? []) ok(/^https:\/\//.test(s.page) && /^202[67]-\d\d-\d\d$/.test(s.read) && typeof s.confirmed === 'boolean', `${name}.sources: ${canon(s)}`);
  }
  finish('six platforms as the tables');
}

// ---------- worked examples ----------
const sha = (v) => createHash('sha256').update(canon(v)).digest();
const b32 = (buf) => { let bits = ''; for (const x of buf) bits += x.toString(2).padStart(8, '0'); return bits.match(/.{1,5}/g).map((g) => 'abcdefghijklmnopqrstuvwxyz234567'[Number.parseInt(g.padEnd(5, '0'), 2)]).join(''); };
const jan = (d) => `2027-01-${String(d).padStart(2, '0')}`;
const row = (a, z, v) => Array.from({ length: z - a + 1 }, (_, i) => [jan(a + i), v]);
/** One managed account with one item of ours, zone UTC, as the tables of Q41.115 describe it. */
function one({ platform = 'google', now, days = [], spend = [], item = {}, limit = 1e9, total = 1e9, readAt = now, origin = 'managed' }) {
  return {
    now, stopped: false, total: { limitMinor: total, currency: 'USD', rates: {} },
    funds: { receivedMinor: 1e10, currency: 'USD' }, inFlight: [],
    accounts: [{
      id: 'acc', platform, origin, currency: 'USD', timeZone: 'UTC', mode: 'automatic', stopped: false,
      limitMinor: limit, figuresReadAt: readAt, from: '2027-01-01', spentBeforeMinor: 0,
      spend: spend.map(([day, minor]) => ({ itemId: 'c', day, minor })),
      items: [{ id: 'c', ours: true, status: 'active', dailyMinor: 1000, lifetimeLeftMinor: null, endDay: '2027-02-10', days: days.map(([day, maxMinor]) => ({ day, maxMinor })), since: null, edits: [], ...item }],
    }],
  };
}
/** The rules of TADKS13A hold once its build is committed, and in its own gate (`spot ... turns`). */
const TURNS = rest.includes('turns') || git('log', '-1', '--format=%H', '-E', '--grep=^TADKS13A[a-z]?: ') !== '';
const SPOT = {
  turns() {},
  keys(m) {
    const plan = { kind: 'plan', planId: 'p1', version: 3 };
    const camp = { key: 'c1', accountId: 'a1', platform: 'google', kind: 'search', name: 'N', dailyMinor: 1000 };
    const cases = [
      ['a1', plan, { kind: 'create_campaign', planKey: 'c1', marker: 'abcdefghijkl', endDay: '2027-01-31', campaign: camp }, ['plan', 'p1'], { kind: 'create_campaign', planKey: 'c1', marker: 'abcdefghijkl' }],
      ['a1', plan, { kind: 'create_ad_group', planKey: 'c1/g1', marker: 'abcdefghijkm', parentKey: 'c1', endDay: '2027-01-31', group: { key: 'g1', name: 'G' } }, ['plan', 'p1'], { kind: 'create_ad_group', planKey: 'c1/g1', parentKey: 'c1', marker: 'abcdefghijkm' }],
      ['a1', plan, { kind: 'create_keywords', parentKey: 'c1/g1', keywords: [{ text: 'b', match: 'phrase' }, { text: 'z', match: 'broad' }, { text: 'a', match: 'phrase' }] }, ['plan', 'p1'], { kind: 'create_keywords', parentKey: 'c1/g1', keywords: [{ text: 'z', match: 'broad' }, { text: 'a', match: 'phrase' }, { text: 'b', match: 'phrase' }] }],
      ['a2', plan, { kind: 'set_status', objectId: null, planKey: 'c1', status: 'active' }, plan, { kind: 'set_status', objectId: null, planKey: 'c1', status: 'active' }],
      ['a2', { kind: 'staff', requestId: 'r' }, { kind: 'set_budget', objectId: 'o', fromMinor: 1, toMinor: 2 }, { kind: 'staff', requestId: 'r' }, { kind: 'set_budget', objectId: 'o', fromMinor: 1, toMinor: 2 }],
      ['a2', { kind: 'test', testId: 't' }, { kind: 'create_lead_form', planKey: 'f1', marker: 'abcdefghijkn', form: {} }, { kind: 'test', testId: 't' }, { kind: 'create_lead_form', planKey: 'f1', marker: 'abcdefghijkn' }],
    ];
    for (const [a, basis, action, id, hashed] of cases) eq(m.changeKey(a, basis, action), sha([1, a, id, hashed]).toString('hex'), `changeKey ${action.kind}`);
    for (const args of [['a1', 'p1', 'c1', null], ['a1', 'p1', 'c1/g1/a1', 'ff']]) eq(m.objectMarker(...args), b32(sha([1, ...args]).subarray(0, 8)).slice(0, 12), `objectMarker ${args[2]}`);
  },
  landing(m) {
    const q = { platform: 'meta', campaignMarker: 'abcdefghijkl', adMarker: 'mnopqrstuvwx' };
    const want = 'https://x.test/a%20b?b=1&c&utm_source=meta&utm_medium=paid&utm_campaign=abcdefghijkl&utm_content=mnopqrstuvwx#f?utm_source=z';
    const once = m.landingUrl('https://x.test/a%20b?b=1&UTM_Source=old&c&utm_content=q#f?utm_source=z', q);
    eq(once, want, 'landingUrl');
    eq(m.landingUrl(once, q), want, 'landingUrl twice');
    try { m.landingUrl('http://x.test/', q); bad.push('landingUrl accepts http'); } catch (e) { ok(e instanceof TypeError, 'landingUrl: TypeError for http'); }
    const l = m.parseLanding(once);
    eq([l.platform, l.marker, l.utm.source, l.utm.medium], ['meta', 'mnopqrstuvwx', 'meta', 'paid'], 'parseLanding of landingUrl');
    const two = m.parseLanding(`https://x.test/?fbclid=F&GCLID=G&gclid=H&utm_medium=&msclkid=${'x'.repeat(501)}`);
    eq([two.platform, two.clickIds, two.utm, two.marker], ['google', { fbclid: 'F', gclid: 'G' }, {}, null], 'parseLanding click ids');
    for (const u of ['', 'http://[', `https://x.test/?gclid=${'a'.repeat(8200)}`]) eq(m.parseLanding(u), { clickIds: {}, utm: {}, platform: null, marker: null }, `parseLanding(${u.slice(0, 20)})`);
  },
  item(m) {
    const it = one({ now: '2027-01-10T12:00:00Z', days: row(1, 10, 1000) }).accounts[0].items[0];
    const at = (t) => ({ sentAt: t, confirmedAt: t, platform: 'google', timeZone: 'UTC' });
    const cut = m.itemAfter(it, { kind: 'set_budget', objectId: 'c', fromMinor: 1000, toMinor: 950 }, at('2027-01-10T12:00:00Z'));
    eq([cut.dailyMinor, cut.since, cut.edits.length], [950, { day: '2027-01-10', previousMaxMinor: 1000 }, 1], 'itemAfter: a cut at noon');
    const late = m.itemAfter(it, { kind: 'set_budget', objectId: 'c', fromMinor: 1000, toMinor: 2000 }, at('2027-01-10T23:50:00Z'));
    // t0 = 10, t1 = 11 (30 minutes of effect); x = 1,000; p = 1000 + ceil(2000 * 1000 / 2000) = 2000.
    eq(late.since, { day: '2027-01-11', previousMaxMinor: 2000 }, 'itemAfter: a raise that crosses midnight');
    eq(Object.fromEntries(late.days.filter((d) => d.day >= jan(10)).map((d) => [d.day, d.maxMinor])), { [jan(10)]: 2000, [jan(11)]: 2000 }, 'itemAfter: days');
    const off = m.itemAfter(it, { kind: 'set_status', objectId: 'c', planKey: null, status: 'paused' }, at('2027-01-10T12:00:00Z'));
    eq([off.status, off.since, off.edits], ['paused', null, []], 'itemAfter: a status change does not move since');
    const move = { kind: 'set_end_day', objectId: 'c', fromDay: '2027-02-10', toDay: '2027-02-08' };
    const near = m.itemAfter(it, move, at('2027-01-10T12:00:00Z'));
    eq([near.endDay, near.since, near.edits], ['2027-02-08', { day: '2027-01-10', previousMaxMinor: 1000, endDayMoved: true }, []], 'itemAfter: a moved end day starts the month anew at Google');
    const cutAfter = (t) => m.itemAfter(near, { kind: 'set_budget', objectId: 'c', fromMinor: 1000, toMinor: 950 }, at(t)).since;
    eq(cutAfter('2027-01-12T12:00:00Z'), { day: '2027-01-12', previousMaxMinor: 1000 }, 'itemAfter: a budget change after a moved end day takes endDayMoved away');
    // Cut and end day on one day: the highest budget of the day stays in previousMaxMinor.
    eq(m.itemAfter(cut, move, at('2027-01-10T14:00:00Z')).since, { day: '2027-01-10', previousMaxMinor: 1000, endDayMoved: true }, 'itemAfter: an end day moved on the day of a cut');
    eq(m.itemAfter(it, move, { ...at('2027-01-10T12:00:00Z'), platform: 'microsoft' }).since, null, 'itemAfter: not at Microsoft');
    // Meta, 30 minutes of effect. Within a week x = 1,000: 1000 + ceil(2000 * 1000 / 1750) = 2143. From
    // Saturday 16 to Sunday 17 a whole week is left, so x = 0.
    const raise = { kind: 'set_budget', objectId: 'c', fromMinor: 1000, toMinor: 2000 };
    eq(m.itemAfter(it, raise, { ...at('2027-01-12T23:50:00Z'), platform: 'meta' }).since, { day: '2027-01-13', previousMaxMinor: 2143 }, 'itemAfter: Meta, over midnight within a week');
    eq(m.itemAfter(it, raise, { ...at('2027-01-16T23:50:00Z'), platform: 'meta' }).since, { day: '2027-01-17', previousMaxMinor: 1000 }, 'itemAfter: Meta, over midnight into a new week');
  },
  /** E1 to E12 of Q41.115. Google and Microsoft settle after 24 h: `now` is noon of the day the table
   *  names. Meta and LinkedIn settle after 48 h, so the table's last settled day is only settled at
   *  noon of the next day (autobuild/steps/TADKS09.md, "Settled by the plan"). */
  spend(m) {
    const E = {
      E1: [16, row(16, 16, 1000), [], {}, [30400, 30400, 31000, 28000, 17500, 29750, 18000, 30750, 32000, 56000]],
      E2: [13, row(1, 13, 1000), row(1, 11, 1000), {}, [30400, 30400, 31000, 28000, 31750, 29750, 32500, 30750, 51000, 56000]],
      E3: [10, row(1, 10, 1000), row(1, 8, 2000), {}, [30400, 30400, 31000, 28000, 38750, 29750, 39500, 30750, 62000, 56000]],
      E4: [10, row(1, 10, 1000), row(1, 8, 2000), { dailyMinor: 950, since: { day: jan(10), previousMaxMinor: 1000 } }, [40900, 28880, 40900, 26600, 41350, 28263, 41825, 29213, 59900, 53200]],
      E5: [20, [...row(1, 19, 1000), ...row(20, 20, 1200)], row(1, 18, 1000), { dailyMinor: 1200, since: { day: jan(20), previousMaxMinor: 1000 } }, [36400, 36480, 36400, 33600, 37100, 35700, 37400, 36900, 48800, 67200]],
      E6: [20, row(1, 20, 1000), row(1, 18, 1000), { status: 'paused' }, [22000, 0, 22000, 0, 21500, 0, 21500, 0, 22000, 0]],
      E7: [20, row(1, 20, 1000), row(1, 18, 500), { since: { day: jan(20), previousMaxMinor: 0 } }, [35000, 30400, 35000, 28000, 26500, 29750, 26750, 30750, 35000, 56000]],
      // E2 and E3 with the end day moved today: Google starts the month anew (5c).
      E8: [13, row(1, 13, 1000), row(1, 11, 1000), { since: { day: jan(13), previousMaxMinor: 1000, endDayMoved: true } }, [34000, 30400]],
      E9: [10, row(1, 10, 1000), row(1, 8, 2000), { since: { day: jan(10), previousMaxMinor: 1000, endDayMoved: true } }, [42000, 30400]],
      E10: [1, row(1, 1, 1000), [], { since: { day: jan(1), previousMaxMinor: 1000, endDayMoved: true } }, [33000, 30400]],
      // The budget was cut after the move: the member is gone. E12 and the last: without it 5d, as before.
      E11: [16, row(1, 16, 1000), row(1, 14, 1000), { dailyMinor: 900, since: { day: jan(16), previousMaxMinor: 1000 } }, [32400, 27360]],
      E12: [16, row(1, 16, 1000), row(1, 14, 1000), { since: { day: jan(16), previousMaxMinor: 1000 } }, [48000, 30400]],
      'E8 without endDayMoved': [13, row(1, 13, 1000), row(1, 11, 1000), { since: { day: jan(13), previousMaxMinor: 1000 } }, [46000, 30400]],
    };
    for (const [name, [today, days, spend, item, want]] of Object.entries(E)) {
      // Meta stands twice: without an end day (a connected account) and with one.
      [['google'], ['microsoft'], ['meta', true], ['meta'], ['linkedin']].forEach(([platform, open], i) => {
        if (want.length <= 2 * i) return;
        const next = i < 2 ? 0 : 1;
        const list = next && item.status !== 'paused' ? [...days, [jan(today + 1), item.dailyMinor ?? 1000]] : days;
        const got = m.worstCase(one({ platform, now: `${jan(today + next)}T12:00:00Z`, days: list, spend, item: open ? { ...item, endDay: null } : item, origin: open ? 'connected' : 'managed' })).acc;
        eq([got?.minor, got?.nextMinor], want.slice(2 * i, 2 * i + 2), `${name} ${platform}${open ? ' without an end day' : ''} (this month, next month)`);
      });
    }
  },
  guard(m) {
    const change = (action, basis, key) => ({ key, accountId: 'acc', platform: 'google', action, basis, reason: { code: 'x', figures: {} } });
    const start = change({ kind: 'set_status', objectId: 'c', planKey: null, status: 'active' }, { kind: 'runner', day: jan(16) }, 'k1');
    const at = { now: `${jan(16)}T12:00:00Z`, item: { status: 'paused' } };
    const ask = (input, changes) => m.guardChanges({ ...input, changes, approved: [] }).map((v) => [v.verdict, v.reasons]);
    eq(ask(one({ ...at, limit: 30400, total: 30400 }), [start]), [['allowed', []]], 'a worst case equal to the limit is allowed');
    eq(ask(one({ ...at, limit: 30399 }), [start]), [['refused', ['month_cap', 'next_month_cap']]], 'one minor unit over the account limit');
    eq(ask({ ...one(at), stopped: true }, [start]), [['refused', ['stopped']]], 'a start while stopped');
    const pause = change({ kind: 'set_status', objectId: 'nobody', planKey: null, status: 'paused' }, { kind: 'safety', cause: 'limit', at: at.now }, 'k2');
    const broken = one({ ...at, item: { status: 'paused', days: [{ day: 'no day', maxMinor: 1 }] } });
    const [p, q] = ask(broken, [pause, start]);
    eq(p, ['allowed', []], 'broken data: a safety pause passes');
    ok(q?.[0] === 'refused' && q[1].includes('unknown_budget'), `broken data: a start is refused with unknown_budget, got ${canon(q ?? null)}`);
    // E4: a cut that raises the worst case from 30,400 to 40,900 is judged like a raise.
    const e4 = { now: `${jan(10)}T12:00:00Z`, days: row(1, 10, 1000), spend: row(1, 8, 2000) };
    const cut = change({ kind: 'set_budget', objectId: 'c', fromMinor: 1000, toMinor: 950 }, { kind: 'runner', day: jan(10) }, 'k3');
    eq(ask(one({ ...e4, limit: 40899 }), [cut]), [['refused', ['month_cap']]], 'E4: the cut is refused at 40,899');
    eq(ask(one({ ...e4, limit: 40900 }), [cut]), [['allowed', []]], 'E4: the cut is allowed at 40,900');
    // E8: at Google an end day moved nearer is judged like one moved later.
    const e8 = { now: `${jan(13)}T12:00:00Z`, days: row(1, 13, 1000), spend: row(1, 11, 1000) };
    for (const toDay of ['2027-02-08', '2027-02-12']) {
      const move = change({ kind: 'set_end_day', objectId: 'c', fromDay: '2027-02-10', toDay }, { kind: 'runner', day: jan(13) }, 'k4');
      eq(ask(one({ ...e8, limit: 33999 }), [move]), [['refused', ['month_cap']]], `E8: the end day to ${toDay} is refused at 33,999`);
      eq(ask(one({ ...e8, limit: 34000 }), [move]), [['allowed', []]], `E8: the end day to ${toDay} is allowed at 34,000`);
    }
    // A month end with accounts in two months (Q41.114). From TADKS13A on.
    if (!TURNS) return;
    const to = (accountId, objectId, toMinor) => ({ ...change({ kind: 'set_budget', objectId, fromMinor: 100, toMinor }, { kind: 'runner', day: jan(31) }, 'k5'), accountId });
    const at2 = (now, over, changes) => m.guardChanges({ ...turn(now, over), changes }).map((v) => [v.verdict, v.reasons, v.worstCase && [v.worstCase.totalMinor, v.worstCase.totalNextMinor]]);
    eq(at2(`${jan(31)}T22:30:00Z`, false, [to('nyc', 'n', 2500)]), [['refused', ['total_cap'], [100800, 79040]]], 'month end, both in January');
    eq(at2(`${jan(31)}T23:30:00Z`, true, [to('nyc', 'n', 2500)]), [['refused', ['total_cap'], null]], 'month end, a raise where it is still January');
    eq(at2(`${jan(31)}T23:30:00Z`, true, [to('ams', 'a', 200)]), [['allowed', [], [7040, 9120]]], 'month end, a raise where it is February');
    const stop = { ...change({ kind: 'set_status', objectId: 'n', planKey: null, status: 'paused' }, { kind: 'runner', day: jan(31) }, 'k6'), accountId: 'nyc' };
    eq(at2(`${jan(31)}T23:30:00Z`, true, [stop]), [['allowed', [], null]], 'month end, a pause');
  },
  watch(m) {
    const at = (known, hour) => m.watchSpend(one({ now: `${jan(20)}T${hour}:00:00Z`, days: row(1, 20, 1000), spend: [[jan(1), known - 900], [jan(20), 900]], limit: 60000 }));
    const v = (verdict, cause, knownMinor, couldComeMinor, nextCheckMinutes) => [{ accountId: 'acc', verdict, cause, knownMinor, couldComeMinor, nextCheckMinutes }];
    eq(at(45000, 12), v('ok', null, 45000, 1100, 60), 'watch: known 45,000 at noon');
    eq(at(59200, 12), v('pause', 'limit', 59200, 1100, 15), 'watch: known 59,200 at noon');
    eq(at(45000, 23), v('ok', null, 45000, 3100, 60), 'watch: known 45,000 at 23:00');
    if (!TURNS) return;
    // Never read, running since yesterday: 2 x 1,000 for each of the two days.
    const unread = (limit) => m.watchSpend(one({ now: `${jan(20)}T12:00:00Z`, days: row(19, 20, 1000), readAt: null, limit }));
    eq(unread(3999), v('pause', 'limit', 0, 4000, 15), 'watch: never read, 4,000 over 3,999');
    eq(unread(4000), v('near', null, 0, 4000, 15), 'watch: never read, 4,000 of 4,000');
  },
  budget(m) {
    const want = { '2027-01-01': [1973, 1751, 1935, 1889, 967, 1935], '2027-01-28': [1973, 1951, 2142, 2051, 1071, 2142] };
    for (const [startDay, list] of Object.entries(want)) {
      ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'].forEach((platform, i) => {
        eq(m.largestDaily({ platform, limitMinor: 60000, spentThisMonthMinor: 0, startDay }), list[i], `largestDaily ${platform} ${startDay}`);
      });
    }
    eq(m.largestDaily({ platform: 'google', limitMinor: 100, spentThisMonthMinor: 200, startDay: '2027-01-01' }), 0, 'largestDaily with nothing left');
    const plan = (platform, moveBy) => m.largestMovableDaily({ platform, limitMinor: 60000, spentThisMonthMinor: 0, startDay: '2027-01-01', moveBy });
    for (const [moveBy, b] of [[1, 1818], [2, 1764], [3, 1714], [5, 1621], [10, 1428], [15, 1276], [28, 1224], [0, 0], [29, 0], [1.5, 0]]) eq(plan('google', moveBy), b, `largestMovableDaily google, moveBy ${moveBy}`);
    ['meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'].forEach((platform, i) => { eq(plan(platform, 3), want['2027-01-01'][i + 1], `largestMovableDaily ${platform}`); });
  },
};
/** Two accounts at the end of January: Amsterdam (its month over from 23:00 UTC) and New York; total 100,000. */
function turn(now, over) {
  const item = (id, last) => ({ id, ours: true, status: 'active', dailyMinor: 100, lifetimeLeftMinor: null, endDay: '2027-02-10', days: [...row(1, 31, 100), ...(last ? [['2027-02-01', 100]] : [])].map(([day, maxMinor]) => ({ day, maxMinor })), since: null, edits: [] });
  const account = (id, timeZone, more) => ({ id, platform: 'google', origin: 'connected', currency: 'EUR', timeZone, mode: 'automatic', stopped: false, limitMinor: 1e7, figuresReadAt: now, from: '2027-01-01', spentBeforeMinor: 0, ...more });
  const spent = (id, first, a, z) => [...(first ? [{ itemId: `${id}-old`, day: jan(1), minor: first }] : []), ...row(a, z, 100).map(([day, minor]) => ({ itemId: id, day, minor }))];
  const ams = over ? { from: jan(30), spentBeforeMinor: 92800, spend: spent('a', 0, 30, 31) } : { spend: spent('a', 89900, 1, 31) };
  const a = account('ams', 'Europe/Amsterdam', { ...ams, items: [item('a', over)] });
  if (over) a.items[0].days = a.items[0].days.filter((d) => d.day >= jan(30));
  return { now, stopped: false, total: { limitMinor: 100000, currency: 'EUR', rates: {} }, funds: null, accounts: [a, account('nyc', 'America/New_York', { spend: spent('n', 2000, 1, 30), items: [item('n')] })], inFlight: [], approved: [] };
}
/** 6 accounts of 20 items and 35 days, 10 raises (Q41.132). */
function large(now, zones) {
  const add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const accounts = PLATFORMS.map((platform, a) => {
    const timeZone = zones[a % zones.length];
    const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
    const from = add(today, -34), items = [], spend = [];
    for (let i = 0; i < 20; i++) {
      const id = `i${a}-${i}`, days = [];
      for (let day = from; day <= today; day = add(day, 1)) { days.push({ day, maxMinor: 1000 + i }); if (day < today) spend.push({ itemId: id, day, minor: 900 + i }); }
      items.push({ id, ours: true, status: 'active', dailyMinor: 1000 + i, lifetimeLeftMinor: null, endDay: add(today, 25), days, since: null, edits: [] });
    }
    return { id: `a${a}`, platform, origin: 'connected', currency: 'EUR', timeZone, mode: 'automatic', stopped: false, limitMinor: 1e9, figuresReadAt: now, from, spend, spentBeforeMinor: 0, items };
  });
  const changes = Array.from({ length: 10 }, (_, c) => ({ key: `k${c}`, accountId: `a${c % 6}`, platform: PLATFORMS[c % 6], action: { kind: 'set_budget', objectId: `i${c % 6}-${c}`, fromMinor: 1000 + c, toMinor: 1500 + c }, basis: { kind: 'runner', day: jan(31) }, reason: { code: 'x', figures: {} } }));
  return { now, stopped: false, total: { limitMinor: 1e10, currency: 'EUR', rates: {} }, funds: null, accounts, inFlight: [], changes, approved: [] };
}
async function checkSpeed() {
  const m = await load(), most = Number(rest[0]), said = [];
  for (const [name, input] of [['one month', large('2027-01-20T12:00:00Z', ['UTC'])], ['two months', large('2027-01-31T23:30:00Z', ['Europe/Amsterdam', 'America/New_York', 'Asia/Tokyo'])]]) {
    for (let i = 0; i < 30; i++) m.guardChanges(input);
    const medians = Array.from({ length: 5 }, () => {
      const times = Array.from({ length: 101 }, () => { const t = process.hrtime.bigint(); m.guardChanges(input); return Number(process.hrtime.bigint() - t) / 1e6; });
      return times.sort((a, b) => a - b)[50];
    });
    const best = Math.min(...medians);
    ok(best <= most, `guardChanges, ${name}: ${medians.map((x) => x.toFixed(2)).join(', ')} ms; the best median at most ${most}`);
    said.push(`${name} ${best.toFixed(2)} ms`);
  }
  finish(said.join(', '));
}
async function checkSpot() {
  const m = await load();
  for (const topic of rest) { try { SPOT[topic](m); } catch (e) { bad.push(`${topic} threw: ${e?.stack ?? e}`); } }
  finish(rest.join(', '));
}

// ---------- the fixed cases ----------
const PLATFORMS = Object.keys(CAPS);
const RULE6 = ['no_limit', 'no_rate', 'below_minimum', 'unknown_budget', 'no_end_day', 'no_figures', 'month_cap', 'next_month_cap', 'total_cap', 'next_total_cap', 'funds'];
const KINDS = {
  spend: { min: 80, tags: ['settled-edge', 'open-past', 'end-day', 'end-day-past', 'week-edge', 'week-cut', 'week-before-from', 'linkedin-no-end', 'linkedin-end', 'month-edge', 'month-before-from', 'month-since-later', 'month-full', 'month-since', 'month-since-zero', 'month-since-equal', 'month-amazon', 'negative-part', 'lifetime', 'lifetime-only', 'unknown', 'no-end-managed', 'no-end-connected', 'flight-status', 'flight-end-day', 'flight-budget-week', 'flight-budget-month', 'flight-crosses-month', 'flight-create', 'february', 'day-23h', 'day-25h', 'late-change-day', 'late-change-month', 'uncertain-two-days', 'figures-null', 'figures-late', 'figures-complete', 'costless', 'malformed', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9', 'E10', 'E11', 'E12', 'end-day-moved-nearer', 'end-day-moved-later', 'end-day-moved-on-the-1st', 'budget-after-moved-end-day', 'moved-without-member', 'meta-no-end-day', 'meta-end-day', 'meta-since', 'meta-since-zero', 'meta-since-equal', 'tiktok-since', 'linkedin-since', 'week-since-later', 'week-since-other-month', 'two-budgets-no-since', 'google-end-day', 'flight-end-day-google'] },
  item: { min: 15, tags: ['same-day', 'crosses-midnight', 'crosses-month', 'two-days', 'status', 'end-day', 'edits-trimmed', 'paused-item', 'other-action', 'google-end-day', 'end-day-elsewhere', 'crosses-week', 'budget-after-moved-end-day', 'end-day-on-the-day-of-a-cut'] },
  guard: { min: 70, tags: ['raise-status', 'raise-costless', 'raise-budget', 'raise-budget-cost', 'raise-budget-unknown', 'raise-end-day', 'end-day-nearer-google', 'end-day-from-null', 'cut-meta-week', 'never-raising', 'limit-equal', 'limit-plus-one', 'two-raises', 'cut-makes-no-room', 'create-and-start', 'start-of-create-in-flight', 'refund', 'pause-broken-data', 'approved'] },
  watch: { min: 40, tags: ['ok', 'near', 'limit', 'total', 'funds', 'blind', 'malformed', 'nothing-active', 'unknown-budget', 'lifetime', 'midnight', 'month-end', 'funds-other-month', 'interval-180', 'interval-60', 'interval-15', 'missing-rate', 'null-limit', 'in-flight', 'effect-60'] },
};
/** Tags of cases that later steps add; they hold from that step on. */
const ADDED = {
  TADKS10: { item: ['removed-item'], spend: ['b-above-rows', 'bad-since-day', 'bad-amount-in-flight', 'create-already-listed'] },
  TADKS11: { spend: ['costless-budget-in-flight'] },
  TADKS13A: {
    guard: ['two-months-older', 'two-months-same-hour-before', 'two-months-later', 'two-months-lowering', 'two-months-costless-now', 'two-months-never-spent', 'two-months-closed', 'two-months-over', 'two-months-no-limit', 'two-months-three-zones', 'two-months-far'],
    watch: ['two-months-far', 'two-months-near', 'never-read-first-day'],
  },
  TADKS13C: { guard: ['later-month-day-platform', 'later-month-week-platform', 'later-month-google', 'later-month-end-day-35', 'later-month-end-day-36', 'later-month-total', 'later-month-lifetime', 'later-month-in-flight', 'connected-never-read', 'connected-never-read-other-account', 'left-never-read', 'left-person-campaign'] },
};
const parseCases = (texts) => texts.flatMap((t) => JSON.parse(t));
const casesNow = (kind) => parseCases(tree(join(pkg, 'test', 'fixtures', kind)).filter((f) => f.endsWith('.json')).sort().map((f) => readFileSync(f, 'utf8')));
function checkCases() {
  const kind = rest[0];
  const { min } = KINDS[kind];
  const upTo = Object.keys(ADDED).filter((id) => rest[1] && id <= baseId(rest[1]));
  const tags = [...KINDS[kind].tags, ...upTo.flatMap((id) => ADDED[id][kind] ?? [])];
  const list = casesNow(kind);
  ok(list.length >= min, `${list.length} cases; at least ${min}`);
  ok(new Set(list.map((c) => c.name)).size === list.length, 'two cases have one name');
  for (const c of list) {
    ok(typeof c.name === 'string' && typeof c.why === 'string' && c.why.length >= 30 && c.input && c.expected !== undefined && Array.isArray(c.tags), `${c.name}: name, why (its arithmetic), tags, input, expected`);
  }
  if (kind === 'spend') for (const c of list) ok(/end day/i.test(c.why ?? ''), `${c.name}: the why says whether the item has an end day`);
  const have = new Set(list.flatMap((c) => c.tags ?? []));
  for (const t of tags) ok(have.has(t), `no case is tagged "${t}"`);
  if (kind === 'spend' || kind === 'watch') for (const p of PLATFORMS) ok(list.filter((c) => c.input.accounts.some((a) => a.platform === p)).length >= (kind === 'spend' ? 5 : 2), `too few cases of ${p}`);
  if (kind === 'item') ok(existsSync(join(pkg, 'test', 'reference', 'spend.ts')), 'test/reference/spend.ts is missing');
  if (kind === 'guard') {
    const verdicts = list.flatMap((c) => c.expected);
    const reasons = new Set(verdicts.flatMap((v) => v.reasons));
    for (const r of [...RULE6, 'stopped', 'not_ours', 'edit_rate', 'not_lowering', 'suggest_only', 'mode_approve']) ok(reasons.has(r), `no case answers ${r}`);
    for (let i = 1; i < RULE6.length; i++) ok(verdicts.some((v) => v.reasons.includes(RULE6[i - 1]) && v.reasons.includes(RULE6[i])), `no case answers ${RULE6[i - 1]} and ${RULE6[i]} together`);
    const pairs = new Set(), stops = new Set();
    for (const c of list) for (const ch of c.input.changes) {
      const a = c.input.accounts.find((x) => x.id === ch.accountId);
      pairs.add(`${a?.mode}/${ch.basis.kind}`);
      if (c.input.stopped || a?.stopped) stops.add(ch.action.kind);
      ok(c.expected.length === c.input.changes.length, `${c.name}: one verdict per change`);
    }
    for (const mode of ['suggest', 'approve', 'automatic']) for (const b of ['plan', 'policy', 'staff', 'undo', 'test', 'runner', 'safety']) ok(pairs.has(`${mode}/${b}`), `no case has mode ${mode} with basis ${b}`);
    for (const k of ['create_campaign', 'create_ad_group', 'create_ad', 'create_lead_form', 'create_keywords', 'add_negative_keywords', 'set_status', 'set_budget', 'set_end_day', 'set_bid', 'set_account_cap']) ok(stops.has(k), `no case has a stop with ${k}`);
  }
  finish(`${list.length} ${kind} cases`);
}
function checkKept() {
  const said = [...tree(join(root, 'autobuild', 'reports')).filter((f) => /TADKS/.test(f)).flatMap((f) => plain(readFileSync(f, 'utf8'))), ...decisions()].join('\n');
  let kept = 0, changed = 0;
  for (const kind of rest) {
    const step = kind === 'spend' || kind === 'item' ? 'TADKS09' : 'TADKS09B';
    const from = git('log', '-1', '--format=%H', '-E', `--grep=^${step}[a-z]?: `);
    if (!from) { bad.push(`no commit of ${step} found`); continue; }
    const files = git('ls-tree', '-r', '--name-only', from, `packages/ads/test/fixtures/${kind}/`).split('\n').filter((f) => f.endsWith('.json'));
    const old = parseCases(files.map((f) => git('show', `${from}:${f}`)));
    ok(old.length > 0, `no ${kind} cases in ${from.slice(0, 9)}`);
    const now = new Map(casesNow(kind).map((c) => [c.name, c]));
    for (const c of old) {
      kept++;
      const n = now.get(c.name);
      ok(n, `case "${kind}/${c.name}" is gone`);
      if (n && canon(n) !== canon(c)) { changed++; ok(said.includes(`Fixture corrected: ${kind}/${c.name}:`), `case "${kind}/${c.name}" changed without a line "Fixture corrected: ${kind}/${c.name}: <arithmetic>" in a report or in docs/DECISIONS.md`); }
    }
  }
  finish(`${kept} cases kept, ${changed} corrected with a reason`);
}
function show() {
  const [kind, name] = rest;
  const c = casesNow(kind).find((x) => x.name === name);
  if (!c) { bad.push(`no case ${kind}/${name}; there are: ${casesNow(kind).map((x) => x.name).join(', ')}`); finish(''); }
  const { why, expected, ...asked } = c;
  console.log(JSON.stringify(rest.includes('--expected') ? { ...asked, why, expected } : asked, null, 1));
}
async function checkRun() {
  const m = await load();
  const call = { spend: (c) => m.worstCase(c.input), item: (c) => m.itemAfter(c.input.item, c.input.action, c.input.at), guard: (c) => m.guardChanges(c.input), watch: (c) => m.watchSpend(c.input) };
  let n = 0;
  for (const kind of rest) for (const c of casesNow(kind)) {
    n++;
    try { eq(call[kind](c), c.expected, `${kind}/${c.name}`); } catch (e) { bad.push(`${kind}/${c.name} threw: ${e}`); }
  }
  ok(n > 0, 'no cases');
  finish(`${n} cases answered as expected`);
}

// ---------- mending ----------
const OWN = {
  TADKS02: ['capabilities'], TADKS03: ['plan', 'hash'], TADKS04: ['plan-rules', 'plan', 'convert'], TADKS05: ['change', 'landing'], TADKS06: ['diff'],
  TADKS07: ['diff'], TADKS07A: ['change', 'guard', 'diff'], TADKS08: ['calendar'], TADKS10: ['spend', 'item'], TADKS11: ['funds', 'spend'], TADKS12: ['guard'], TADKS13: ['watch'], TADKS13A: ['funds', 'guard', 'watch'], TADKS13B: ['spend', 'item', 'funds', 'guard', 'watch', 'calendar', 'convert'], TADKS13C: ['spend', 'funds', 'guard'], TADKS14: ['budget'],
};
/** The reference file before (HEAD) and now give the same answers: every fixed case and generated inputs. */
function sameReference(rel) {
  const old = join(root, rel, '..', `old-check-${basename(rel)}`);
  const at = (f) => JSON.stringify(pathToFileURL(join(root, 'packages', 'ads', f)).href);
  const code = `
    import { readdirSync, readFileSync } from 'node:fs';
    const fc = await import(${at('node_modules/fast-check/lib/fast-check.js')});
    const now = await import(${JSON.stringify(pathToFileURL(join(root, rel)).href)}), was = await import(${JSON.stringify(pathToFileURL(old).href)});
    const { worstCase } = await import(${at('src/index.ts')});
    const { guardInput, broken } = await import(${at('test/guard-inputs.ts')});
    const { watchInput } = await import(${at('test/watch-inputs.ts')});
    const { madeAccount, PLATFORMS } = await import(${at('test/spend-items.ts')});
    const dir = ${JSON.stringify(join(root, 'packages', 'ads', 'test', 'fixtures'))};
    const cases = (kind) => readdirSync(dir + '/' + kind).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(dir + '/' + kind + '/' + f, 'utf8')));
    const draw = (arb, seed, numRuns) => fc.sample(arb, { seed, numRuns });
    const inputs = [...['spend', 'guard', 'watch'].flatMap((k) => cases(k).map((c) => c.input)),
      ...await draw(guardInput(), 71, 700), ...(await draw(guardInput(), 72, 300)).map((x, i) => broken(x, i * 7919, i)), ...await draw(watchInput, 73, 700),
      ...(await Promise.all(PLATFORMS.map((p, i) => draw(madeAccount(p), 80 + i, 300)))).flat().map(({ input }) => ({ stopped: false, total: { limitMinor: null, currency: 'USD', rates: {} }, funds: null, ...input }))];
    const told = (f) => { try { const v = f(); return v === undefined ? 'nothing' : JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x + 'n' : x instanceof Map ? [...x] : x instanceof Set ? [...x] : x); } catch (e) { return 'threw ' + e.name; } };
    let n = 0, other = 0;
    const same = (f) => { n++; if (told(() => f(now)) !== told(() => f(was))) other++; };
    for (const input of inputs) {
      if (now.referenceWorstCase) same((m) => m.referenceWorstCase(input));
      if (now.referenceTotals) { const costs = worstCase(input); same((m) => m.referenceTotals(input, costs)); }
      if (now.referenceItemAfter) for (const c of input.changes ?? []) for (const a of input.accounts) for (const item of a.items) if (item.id === c.action.objectId)
        same((m) => m.referenceItemAfter(item, c.action, { sentAt: input.now, confirmedAt: input.now, platform: a.platform, timeZone: a.timeZone }));
    }
    if (now.referenceItemAfter) for (const c of cases('item')) same((m) => m.referenceItemAfter(c.input.item, c.input.action, c.input.at));
    console.log(JSON.stringify({ n, other }));`;
  writeFileSync(old, git('show', `HEAD:${rel}`));
  const file = join(TMP, 'same-reference.mjs');
  mkdirSync(TMP, { recursive: true });
  writeFileSync(file, code);
  let r;
  try { r = spawnSync(process.execPath, ['--import', 'tsx', file], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }); } finally { rmSync(old, { force: true }); rmSync(file, { force: true }); }
  let got = null;
  try { got = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* told below */ }
  ok(got && got.n >= 2000, `${basename(rel)}: old and new could not be compared: ${r.stderr.slice(-600)}`);
  if (got) { ok(got.other === 0, `${basename(rel)}: ${got.other} of ${got.n} answers differ from those before; that is no change of speed alone`); console.log(`tadk mended: ${basename(rel)}: ${got.n} answers as before`); }
}
const changedNow = (dir) => [...git('diff', '--name-only', 'HEAD', '--', dir).split('\n'), ...git('ls-files', '--others', '--exclude-standard', '--', dir).split('\n')].filter(Boolean);
function checkMended() {
  const step = rest[0], id = baseId(step);
  const lines = stepLines(step);
  let n = 0;
  for (const f of changedNow('packages/ads/src')) {
    if (f === 'packages/ads/src/index.ts' || (id === 'TADKS15' && f.includes('/simulate/'))) continue;
    if ((OWN[id] ?? []).some((x) => f === `packages/ads/src/${x}.ts`)) continue;
    n++;
    ok(id !== 'TADKS15', `${f}: TADKS15 changes src/simulate only; write "Found in an earlier step: ${basename(f)}: <what>" instead`);
    ok(lines.some((l) => l.startsWith('Mended: ') && l.includes(basename(f))), `${f} changed, but ${step} has no line "Mended: ${basename(f)}: <what was wrong>"`);
  }
  // A new file of the reference corrects nothing. A changed one says what: a rule, or its speed alone.
  const reference = id === 'TADKS09' ? [] : git('diff', '--name-only', 'HEAD', '--', 'packages/ads/test/reference').split('\n').filter(Boolean);
  for (const f of reference) {
    n++;
    if (lines.some((l) => /^Reference corrected: \S/.test(l))) continue;
    if (lines.some((l) => l.startsWith('Reference faster: ') && l.includes(basename(f)))) sameReference(f);
    else ok(false, `${f} changed, but ${step} has no line "Reference corrected: <Q41 rule>: <arithmetic>", nor, for speed alone, "Reference faster: ${basename(f)}: <what>"`);
  }
  finish(`${n} mended files named`);
}

// ---------- reports ----------
const OWED = ['TADKS02', 'TADKS09', 'TADKS09B', 'TADKS10', 'TADKS11', 'TADKS12', 'TADKS13', 'TADKS13A', 'TADKS13B', 'TADKS13C', 'TADKS14', 'TADKS15', 'TADKS16', 'TADKS16B', 'TADKS17', 'TADKS17B', 'TADKS18'];
const FULL_REVIEW = ['TADKS01', 'TADKS17B', 'TADKS18'];
const owedLine = (id) => readRoot('autobuild/FABLE_OWED.md').split('\n').some((l) => new RegExp(`\\bTADK\\b.*\\b${id}[a-z]?\\b`).test(l));
/** Only a full verify that ended with exit 0 closes a step (autobuild/CHAIN_E.md, difference 12). */
function verifyLine(lines, where) {
  ok(lines.some((l) => /^Verify: exit 0\b/.test(l)), `${where} lacks a line "Verify: exit 0" (a full pnpm verify run that ended with exit 0)`);
  for (const l of lines.filter((x) => x.startsWith('Outside failure: '))) {
    const id = /\bTADK-F\d+\b/.exec(l)?.[0];
    ok(id && readRoot('autobuild/FINDINGS.md').includes(id), `${where}: "${l.slice(0, 80)}" needs a finding id TADK-F<number> that stands in autobuild/FINDINGS.md`);
  }
}
function checkReport() {
  const [step, ...texts] = rest;
  const id = baseId(step);
  const lines = plain(readRoot(`autobuild/reports/${step}.md`));
  for (const t of texts) ok(lines.some((l) => l.startsWith(t) && l.trim().length > t.length), `autobuild/reports/${step}.md lacks a line "${t} ..."`);
  verifyLine(lines, `autobuild/reports/${step}.md`);
  const review = readRoot(`autobuild/reports/${step}.review.md`);
  if (review) {
    const r = plain(review);
    if (r.some((l) => /^(Verify|Outside failure): /.test(l) && !/^Verify: none/.test(l))) verifyLine(r, `${step}.review.md`);
    else if (FULL_REVIEW.includes(id)) ok(r.some((l) => l.startsWith('No changes needed.')), `${step}.review.md needs "No changes needed." or the line "Verify: exit 0" of its own full verify`);
    else ok(r.some((l) => l.startsWith('No changes needed.') || /^Checks: exit 0\b/.test(l)), `${step}.review.md needs "No changes needed." or the line "Checks: exit 0"`);
    if (OWED.includes(id)) ok(owedLine(id), `autobuild/FABLE_OWED.md has no line "- TADK ${id}: ..."`);
  }
  finish(`${step} ok`);
}
function checkReviewed() {
  const state = JSON.parse(readRoot('autobuild/state.json') || '{}').steps ?? {};
  const plan = JSON.parse(readRoot('autobuild/plan.json'));
  let n = 0;
  for (const s of plan.steps) {
    if (s.id === rest[0]) break;
    const x = state[s.id];
    if (x?.status !== 'done' || !s.review) continue;
    // A dropped or missing review counts as done only through a later review step, <id> and a letter.
    const good = (id) => state[id]?.status === 'done' && state[id].review !== 'dropped' && readRoot(`autobuild/reports/${id}.review.md`) !== '';
    n++;
    ok(good(s.id) || 'abcdefgh'.split('').some((c) => good(`${s.id}${c}`)), `${s.id} was kept without a review; the track session adds a review step ${s.id}a (autobuild/PLAN_REVIEW.md)`);
    if (OWED.includes(baseId(s.id))) ok(owedLine(baseId(s.id)), `autobuild/FABLE_OWED.md has no line for ${s.id}`);
  }
  finish(`${n} steps reviewed`);
}

// ---------- time ----------
function checkTime() {
  const limit = Number(rest[0]);
  ok(limit > 0 && limit <= 30, 'give the seconds, at most 30');
  mkdirSync(TMP, { recursive: true });
  const out = join(TMP, 'time.json');
  const seconds = [], runs = 3;
  let count = 0;
  const long = new Map();
  for (let i = 0; i < runs; i++) {
    rmSync(out, { force: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', 'packages/ads/', '--reporter=json', `--outputFile=${out}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
    const files = tmpJson('time.json')?.testResults ?? [];
    const all = files.flatMap((f) => f.assertionResults.map((a) => ({ ...a, where: `${basename(f.name)}: ${a.fullName}` })));
    ok(r.status === 0, `vitest exited ${r.status}: ${`${r.stdout}${r.stderr}`.slice(-1500)}`);
    for (const f of files) if (f.status === 'failed') bad.push(`${f.name}: ${(f.message ?? '').slice(0, 300)}`);
    for (const a of all) {
      if (a.status !== 'passed') bad.push(`${a.status}: ${a.fullName} ${(a.failureMessages ?? []).join(' ').slice(0, 500)}`);
      else long.set(a.where, [...(long.get(a.where) ?? []), a.duration ?? 0]);
    }
    ok(all.length > 0, 'no tests ran');
    count = all.length;
    // From the first test file's start to the last one's end: the package's tests without vitest's own set-up.
    seconds.push(files.length ? (Math.max(...files.map((f) => f.endTime)) - Math.min(...files.map((f) => f.startTime))) / 1000 : 0);
    // a red test is red: only the seconds are measured three times
    if (bad.length) break;
  }
  const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  for (const [name, list] of long) ok(median(list) <= 1500, `${name}: ${Math.round(median(list))} ms alone (median of ${list.length}); at most 1,500, because the full verify runs it beside everything else with a 5 s limit`);
  // fast-check 5 answers with a promise: a property nobody waits for fails under no test's name.
  for (const f of tree(join(pkg, 'test')).filter((x) => x.endsWith('.ts'))) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/(?<!await |return |=> )\bfc\.assert\(/g)) bad.push(`${basename(f)}:${text.slice(0, m.index).split('\n').length}: fc.assert without await or return`);
  }
  const list = seconds.map((x) => x.toFixed(1)).join(', ');
  ok(median(seconds) <= limit, `the package's tests took ${list} s; the median at most ${limit} s at this step`);
  finish(`${count} tests, ${list} s; median ${median(seconds).toFixed(1)} of ${limit}`);
}

// ---------- the proof ----------
const WORKER = 'packages/ads/test/kad1/worker.ts';
const PLANTS = ['forget_in_flight', 'forget_open_days', 'no_next_month', 'no_total', 'no_funds', 'ignore_since', 'free_lowering', 'linkedin_as_tiktok', 'utc_days', 'half_rate', 'forget_left_month'];
const procs = () => Math.max(1, availableParallelism());
/** Runs worker.ts once per processor; resolves with each exit code and its JSON lines. */
function workers(args, stopAtFirst = false) {
  const running = [];
  return Promise.all(Array.from({ length: procs() }, (_, i) => new Promise((done) => {
    const child = spawn(process.execPath, ['--import', 'tsx', WORKER, ...args(i)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    running.push(child);
    let text = '', err = '';
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      if (stopAtFirst && code === 0) for (const c of running) if (c !== child) c.kill('SIGKILL');
      done({ code, err: err.slice(-1500), rows: text.split('\n').filter((l) => l.startsWith('{')).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) });
    });
  })));
}
async function checkPlay() {
  const [maxMs, chunks] = rest.map(Number);
  const n = procs(), size = 100;
  const t0 = Date.now();
  const got = await workers((i) => ['--seed', '1', '--first', String(i * chunks), '--chunks', String(chunks), '--size', String(size)]);
  const wall = Date.now() - t0;
  const rows = got.flatMap((g) => g.rows);
  for (const g of got) ok(g.code === 0, `worker.ts exited ${g.code}: ${g.err}`);
  const total = rows.reduce((a, r) => a + r.histories, 0), dog = rows.reduce((a, r) => a + r.watchdogHistories, 0);
  ok(total === n * chunks * size, `${total} histories played, ${n * chunks * size} asked`);
  ok(dog >= total * 0.25, `the watchdog ran in ${dog} of ${total} histories; at least a quarter`);
  const per = (wall * n) / Math.max(1, total);
  ok(per <= maxMs, `${per.toFixed(1)} ms of one processor per history with ${n} side by side; at most ${maxMs}. 100,000 histories in 30 minutes allow 72 on 4 processors, nothing to spare. Make the code faster first`);
  finish(`${total} histories, ${per.toFixed(1)} ms each, watchdog in ${dog}`);
}
async function plantsByWorker() {
  for (const name of PLANTS) {
    const per = Math.floor(200 / procs());
    const got = await workers((i) => ['--seed', '1', '--first', String(i * per), '--chunks', String(per), '--size', '100', '--plant', name], true);
    if (!got.some((g) => g.code === 0 && g.rows.some((r) => r.violations > 0))) { console.error(`planted fault ${name} was not found in 20,000 histories`); return 1; }
    console.log(`${name}: found`);
  }
  return 0;
}
const importsOf = (text) => [...text.matchAll(/\b(?:import|export)\s+(?:type\s+)?([^'";]*?\s+from\s+)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => ({ names: m[1] ?? '', from: m[2] ?? m[3] }));
function checkProofImports() {
  const checks = join(pkg, 'test', 'kad1', 'checks.ts');
  if (existsSync(checks)) for (const { from } of importsOf(readFileSync(checks, 'utf8'))) ok(!/\/(convert|spend|funds|item|guard|watch|budget)\.ts$/.test(from), `test/kad1/checks.ts imports ${from}: the checks use their own arithmetic`);
  const own = join(pkg, 'test', 'independent');
  const files = tree(own).filter((f) => f.endsWith('.ts'));
  for (const f of files) for (const { names, from } of importsOf(readFileSync(f, 'utf8'))) {
    const inside = from.startsWith('.') && resolve(f, '..', from).startsWith(own);
    ok(inside || from.startsWith('node:') || ['vitest', 'fast-check'].includes(from) || /\/src\/index\.ts$/.test(from), `${basename(f)} imports ${from}: the independent proof has its own calendar, conversion and constants`);
    ok(!/\bCAPABILITIES\b/.test(names), `${basename(f)} imports CAPABILITIES: the independent proof types its constants from the vendors' pages`);
  }
  if (rest[0] === 'independent') ok(files.length > 0, 'packages/ads/test/independent is empty');
  finish('ok');
}
const alivePid = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** A hash of everything a proof runs: the package, the packages it imports, the command, the lock file. */
function proofTree() {
  const h = createHash('sha256');
  for (const d of ['packages/ads', 'packages/money', 'packages/workflow', 'tools/kpi']) for (const f of tree(join(root, d)).filter((x) => !x.includes('/node_modules')).sort()) h.update(`${f}\0`).update(readFileSync(f)).update('\0');
  for (const f of ['pnpm-lock.yaml', 'tsconfig.base.json', 'autobuild/steps/tadk-checks.mjs']) h.update(readRoot(f));
  return h.update(process.version).update(String(procs())).digest('hex');
}
async function once() {
  const [name, ...a] = rest;
  const run = {
    kad1: () => ({ env: { KL_STEP: a[0] }, args: ['tools/kpi/ads-kernel.mjs', '--histories', '100000', '--seed', a[1], '--gate'], leaves: `kad1-${a[1]}.json` }),
    planted: () => ({ env: {}, args: ['tools/kpi/ads-kernel.mjs', '--plant', 'all', '--histories', '20000', '--seed', a[0], '--gate'], leaves: `planted-${a[0]}.json` }),
    plants: () => ({ env: {}, args: null }),
    independent: () => ({ env: {}, args: ['--import', 'tsx', 'packages/ads/test/independent/run.ts', '--histories', '20000', '--seed', a[0]] }),
  }[name]();
  const command = JSON.stringify([name, run.env, run.args]);
  const file = `once-${createHash('sha256').update(command).digest('hex').slice(0, 16)}.json`;
  const before = proofTree();
  const old = tmpJson(file);
  // A pass counts only while all it left behind is still there (a parked attempt loses its row).
  const there = (!run.leaves || existsSync(join(TMP, run.leaves))) && (name !== 'kad1' || (readRoot('docs/KPI_LOG.md').includes(`| ${a[0]} | KAD1 |`) && readRoot('autobuild/kpi.json').includes('"KAD1"')));
  if (old?.tree === before && old.command === command && there) {
    finish(`${name}: passed on this very tree at ${old.at} in ${old.seconds} s, not run again`);
    return;
  }
  const lock = tmpJson('heavy.lock');
  ok(!lock || !alivePid(lock.pid), `another heavy proof (${lock?.name}) is running; they never run side by side`);
  ok(spawnSync('pgrep', ['-f', 'tools/verify\\.mjs']).status !== 0, 'a verify is running; a heavy proof never runs beside it (look for one left behind)');
  if (bad.length) finish('');
  putJson('heavy.lock', { pid: process.pid, name });
  if (run.leaves) rmSync(join(TMP, run.leaves), { force: true });
  const t0 = Date.now();
  let status = 1;
  try { status = run.args === null ? await plantsByWorker() : spawnSync(process.execPath, run.args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...run.env } }).status; } finally { rmSync(join(TMP, 'heavy.lock'), { force: true }); }
  const seconds = Math.round((Date.now() - t0) / 1000);
  ok(status === 0, `${name} exited ${status} after ${seconds} s`);
  ok(!run.leaves || existsSync(join(TMP, run.leaves)), `${name} did not write .tmp/tadk/${run.leaves}`);
  ok(proofTree() === before, 'a file of the proof changed while it ran');
  if (!bad.length) putJson(file, { command, tree: before, at: new Date().toISOString(), seconds });
  finish(`${name}: passed in ${seconds} s`);
}
function checkKad1() {
  const [step, seed] = rest;
  const r = tmpJson(`kad1-${seed}.json`);
  if (!r) { bad.push(`.tmp/tadk/kad1-${seed}.json is missing`); finish(''); }
  const n = r.histories;
  const share = (count, min, what) => ok(Number.isInteger(count) && count >= n * min && count <= n, `${what}: ${count} of ${n} histories; at least ${min * 100} %`);
  ok(n === 100000 && r.seed === Number(seed), `${n} histories with seed ${r.seed}`);
  ok(r.violations === 0, `${r.violations} violations`);
  ok(r.seconds <= 1800, `${r.seconds} s; at most 1,800`);
  ok(r.months > n && r.moments > n, `only ${r.months} months and ${r.moments} moments checked`);
  share(r.raiseAllowed, 0.8, 'a raise allowed'); share(r.raiseRefused, 0.5, 'a raise refused'); share(r.nearLimit, 0.05, 'an account month of 95 % of its limit or more');
  share(r.watchdogHistories, 0.25, 'the watchdog running'); share(r.heldTwoMonths, 0.01, 'a raise held back while accounts stand in two months');
  ok(r.watchdogPaused > 0, 'the watchdog paused in no history'); ok(r.resumed > 0, 'no history resumed after a safety pause');
  for (const c of ['before_claim', 'after_claim', 'after_sending', 'before_recording', 'after_recording']) share(r.crashes?.[c], 0.01, `crash ${c}`);
  for (const p of PLATFORMS) share(r.platforms?.[p], 0.01, `platform ${p}`);
  for (const x of [...RULE6, 'stopped', 'edit_rate']) share(r.reasons?.[x], 0.01, `reason ${x}`);
  for (const x of ['not_ours', 'suggest_only', 'mode_approve', 'not_lowering']) ok(r.reasons?.[x] >= 1, `reason ${x} never occurred`);
  ok(r.guardMedianMs > 0 && r.guardMedianMs <= 5, `guardChanges median ${r.guardMedianMs} ms; at most 5 (Q41.132)`);
  const k = JSON.parse(readRoot('autobuild/kpi.json') || '{}').KAD1;
  ok(k && k.value === 0 && k.pass === true && /\b100000 histories\b/.test(k.detail ?? ''), `autobuild/kpi.json KAD1: ${canon(k ?? null)}`);
  ok(readRoot('docs/KPI_LOG.md').split('\n').some((l) => l.includes(`| ${step} | KAD1 |`)), `docs/KPI_LOG.md has no row "| ${step} | KAD1 |"`);
  finish(`0 violations in ${n} histories, ${r.seconds} s`);
}
function checkPlanted() {
  const r = tmpJson(`planted-${rest[0]}.json`);
  ok(r?.seed === Number(rest[0]), `.tmp/tadk/planted-${rest[0]}.json is missing or of another seed`);
  eq(sorted(Object.keys(r?.faults ?? {})), sorted(PLANTS), 'the planted faults run');
  for (const name of PLANTS) { const f = r?.faults?.[name]; ok(f?.violations >= 1 && f.histories >= 1 && f.histories <= 20000, `${name}: ${canon(f ?? null)}`); }
  finish(`${PLANTS.length} planted faults found`);
}

// ---------- failures from outside ----------
function base() {
  const dir = '/tmp/tadk-base';
  const step = (c, args, cwd) => { const r = spawnSync(c, args, { cwd, stdio: 'inherit' }); if (r.status !== 0) { console.error(`tadk base: ${c} ${args.join(' ')} exited ${r.status}`); process.exit(1); } };
  if (!rest.length) { bad.push('name a test file, or --verify'); finish(''); }
  if (!existsSync(join(dir, 'package.json'))) step('git', ['worktree', 'add', '--force', '--detach', dir, START], root);
  if (!existsSync(join(dir, 'node_modules'))) step('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], dir);
  const whole = rest[0] === '--verify';
  const out = join(dir, '.tmp', whole ? 'verify/vitest.json' : 'tadk-base.json');
  rmSync(out, { force: true });
  if (whole) spawnSync('node', ['tools/verify.mjs', '--only', 'test'], { cwd: dir, stdio: 'inherit' });
  else spawnSync('pnpm', ['exec', 'vitest', 'run', ...rest, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { cwd: dir, stdio: 'inherit' });
  if (!existsSync(out)) { bad.push('vitest wrote no report'); finish(''); }
  const known = tmpJson('outside.json') ?? {};
  for (const r of JSON.parse(readFileSync(out, 'utf8')).testResults) {
    const f = r.name.replace(`${dir}/`, '');
    const failed = r.status === 'failed';
    if (failed || (!whole && !known[f]?.failed)) known[f] = { start: START, failed, how: whole ? 'in the whole test run' : 'alone', at: new Date().toISOString() };
    if (failed || !whole) console.log(`${failed ? 'FAILS' : 'passes'} without this track: ${f}`);
  }
  putJson('outside.json', known);
  finish('recorded in .tmp/tadk/outside.json');
}

// ---------- the last step ----------
function checkVerified() {
  const j = tmpJson('verify.json');
  if (!j) { bad.push('.tmp/tadk/verify.json is missing (copy .tmp/verify/vitest.json there right after the full pnpm verify)'); finish(''); }
  ok(j.numFailedTests === 0 && j.numFailedTestSuites === 0, `${j.numFailedTests} failed tests`);
  ok(j.numTotalTests > 40000, `only ${j.numTotalTests} tests: not a full run`);
  ok(j.testResults.some((r) => r.name.includes('/packages/ads/test/')), 'the run holds no test of packages/ads');
  const last = Number(git('log', '-1', '--format=%ct', '-E', '--grep=^TADKS18[a-z]?: ')) * 1000;
  ok(last > 0 && j.startTime > last, 'the run is older than the last commit of TADKS18');
  finish(`${j.numTotalTests} tests, none failed`);
}
function checkDocs() {
  const base = git('log', '-1', '--format=%H', '-E', '--grep=^TADKS18[a-z]?: ');
  ok(base, 'no commit of TADKS18');
  const files = ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/DECISIONS.md', 'docs/BUILD_REPORT.md', 'docs/HUMAN_TODO.md', 'docs/KPI_LOG.md'];
  for (const line of git('diff', '--numstat', base || 'HEAD', '--', ...files).split('\n').filter(Boolean)) {
    const [, removed, file] = line.split('\t');
    ok(removed === '0', `${file}: ${removed} lines removed; lines are only added`);
  }
  const section = (rel, heading) => { const t = readRoot(rel); const i = t.indexOf(`\n${heading}\n`); if (i < 0) { bad.push(`${rel} lacks "${heading}"`); return ''; } const e = t.indexOf('\n## ', i + 2); return t.slice(i, e < 0 ? undefined : e); };
  const arch = section('docs/ARCHITECTURE.md', '## The kernel of advertising (track TADK)');
  for (const w of ['guardChanges', 'watchSpend', 'worstCase', 'itemAfter', 'largestBudget', 'largestMovableDaily', 'planVersionProblems', '@erp/ads/simulate', 'KAD1']) ok(arch.includes(w), `the ARCHITECTURE section lacks ${w}`);
  ok(/^ads +-> .*money/m.test(readRoot('docs/ARCHITECTURE.md')) && readRoot('docs/ARCHITECTURE.md').includes('`packages/ads`'), 'ARCHITECTURE section 2 lacks the line and bullet of packages/ads');
  section('docs/HOWTO.md', "## Change a platform's spending rule");
  section('docs/HOWTO.md', '## Read a failing KAD1 history');
  const dec = section('docs/DECISIONS.md', '## Final build, track TADK');
  for (const n of [1, 2, 3, 4, 5, 6]) ok(new RegExp(`^- TADKS19 \\(spec decision ${n}\\): `, 'm').test(dec), `DECISIONS lacks "- TADKS19 (spec decision ${n}): "`);
  const rep = section('docs/BUILD_REPORT.md', '## Final build, track TADK');
  for (const w of ['KAD1', 'K6', 'Not verified', 'planted', 'TADKS07A', 'TADKS09B', 'TADKS13A', 'TADKS13B', 'TADKS13C', 'TADKS16B', 'TADKS17B']) ok(rep.includes(w), `the BUILD_REPORT section lacks ${w}`);
  ok(/\*\*TADK-1\*\*/.test(readRoot('docs/HUMAN_TODO.md')), 'HUMAN_TODO lacks **TADK-1**');
  finish('documents ok');
}

function checkHardLimit() {
  for (const f of tree(join(pkg, 'src'))) ok(basename(f) === 'capabilities.ts' || !/hardLimit/.test(readFileSync(f, 'utf8')), `${basename(f)} names hardLimit; no function may read it (Q41.103)`);
  finish('ok');
}
/** Track session only, in an integrate window: the plan holds this file's hash, so a change here is written there. */
function seal() {
  const hash = createHash('sha256').update(readRoot('autobuild/steps/tadk-checks.mjs')).digest('hex');
  const file = join(root, 'autobuild', 'plan.json');
  const next = readFileSync(file, 'utf8').replace(/[0-9a-f]{64}(?= {2}autobuild\/steps\/tadk-checks\.mjs)/g, hash);
  writeFileSync(file, next);
  finish(`${(next.match(new RegExp(hash, 'g')) ?? []).length} steps carry ${hash.slice(0, 12)}`);
}

const COMMANDS = { package: checkPackage, types: checkTypes, signatures: checkSignatures, exports: checkExports, capabilities: checkCapabilities, hardlimit: checkHardLimit, spot: checkSpot, cases: checkCases, show, run: checkRun, kept: checkKept, mended: checkMended, report: checkReport, reviewed: checkReviewed, time: checkTime, speed: checkSpeed, play: checkPlay, 'proof-imports': checkProofImports, once, kad1: checkKad1, planted: checkPlanted, base, verified: checkVerified, docs: checkDocs, seal };
if (!COMMANDS[cmd]) { console.error(`usage: tadk-checks.mjs ${Object.keys(COMMANDS).join('|')}`); process.exit(2); }
await COMMANDS[cmd]();
