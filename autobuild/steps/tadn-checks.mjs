// Gate checks of track TADN (plan file: builders and reviewers read and run it, never edit it).
//   package                      shape of the package and its lines in the shared lists
//   rows <function>              prints the spec's rows as object literals for test/cases (S02, S02b copy them)
//   round6                       the rounding table of Q41.203 against src/number.ts
//   tables <function> ...        the spec's rows and some refusals against src/index.ts
//   cases <function> ...         every such row stands in test/cases/<function>.ts, every refusal path has a case
//   exports <value> ...          src/index.ts exports these and nothing outside the contract
//   tests <file>[:min] ...       all package tests pass, none skipped; each file has min passed tests and, for a
//                                function's test file, every case name of its case files
//   golden                       golden.json: seed, count, 90 digests; two blocks repeated by child processes
//   files <step id>              uncommitted changes stay inside the step's paths
//   proof <step id> [--amend]    after a full pnpm verify: writes autobuild/reports/<id>.verify.json; --amend: a
//                                reviewer's small edit, proven by the package's own tests
//   report <step id> [label ...] report labels; the Verify line and its proof where the step needs them
//   docs                         the documents of Q41.212
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspect } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);
const PKG = 'packages/ads-signals';
const [cmd, ...args] = process.argv.slice(2);
const bad = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const load = (f) => import(pathToFileURL(join(root, f)).href);
const canon = (v) =>
  JSON.stringify(v, (_k, x) => {
    if (typeof x === 'number' && (!Number.isFinite(x) || Object.is(x, -0))) return `!${Object.is(x, -0) ? '-0' : x}`;
    if (x === undefined) return '!undefined';
    if (x && typeof x === 'object' && !Array.isArray(x)) return Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)));
    return x;
  });

// ---------- the rows of autobuild/SPEC.md ----------

const pt = (day, f = {}) => ({ day, spendMinor: 0, impressions: 0, clicks: 0, leads: 0, customers: 0, valueMinor: 0, ...f });
const days = (from, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10));
const series = (rows) => ({ id: 's', days: rows });
const R = [2010, 1980, 2050, 1900, 2100, 2000, 1950, 2040, 1990, 2020, 1970, 2060, 1930, 2080];
const nov = days('2026-11-01', 14);
const an = (state, score, median) => ({ state, score, median });
const withX = (member, values, x, first = 0) => series([...nov.map((d, i) => pt(d, { [member]: values[i] })).slice(first), pt('2026-11-15', { [member]: x })]);
const cpc = series([...nov.map((d, i) => pt(d, { spendMinor: R[i], clicks: i === 3 ? 0 : 20 + i })), pt('2026-11-15', { spendMinor: 1000, clicks: 21 }), pt('2026-11-16', { spendMinor: 4000, clicks: 20 })]);
const flat = (v) => Array(14).fill(v);
// `today` 2026-06-29: recent 2026-06-22 to 28, before 2026-06-01 to 21.
const tired = (ri, rc, bi, bc) => [series([pt('2026-06-29', { impressions: 9e9, clicks: 0 }), pt('2026-06-22', { impressions: ri, clicks: rc }), pt('2026-06-21', { impressions: bi, clicks: bc })]), '2026-06-29'];
const it = (id, dailyMinor, minMinor, maxMinor, [clicks, leads, customers, spendMinor], locked = false) => ({ id, dailyMinor, minMinor, maxMinor, locked, clicks, leads, customers, spendMinor });
const FA = [400, 20, 2, 30000];
const FB = [400, 8, 0, 30000];
const Z = [0, 0, 0, 0];
const A = (o = {}) => ({ ...it('a', 1000, 100, 5000, FA), ...o });
const B = (o = {}) => ({ ...it('b', 1000, 100, 5000, FB), ...o });
const SP = { maxShift: 0.2, customerWeight: 5, weight: 50, floor: 0.05 };
const FULL = { ...SP, maxShift: 1 };
const res = (o) => Object.entries(o).map(([id, dailyMinor]) => ({ id, dailyMinor }));
const T = (message) => ({ throws: message });

const ROWS = {
  totals: [
    [[series([pt('2026-03-02', { spendMinor: 500, impressions: 1000, clicks: 20, leads: 0.1 }), pt('2026-02-28', { spendMinor: 1000, impressions: 2000, clicks: 31, leads: 0.2, customers: 1, valueMinor: 5000 }), pt('2026-03-05', { spendMinor: 9, impressions: 9, clicks: 9, leads: 9, customers: 9, valueMinor: 9 })]), '2026-02-28', '2026-03-04'], { days: 2, spendMinor: 1500, impressions: 3000, clicks: 51, leads: 0.3, customers: 1, valueMinor: 5000 }],
  ],
  rates: [
    [[{ days: 1, spendMinor: 123456, impressions: 48000, clicks: 960, leads: 37.5, customers: 6, valueMinor: 900000 }], { clickRate: 0.02, leadRate: 0.039063, customerRate: 0.16, costPerClick: 128.6, costPerLead: 3292.16, costPerCustomer: 20576, returnOnSpend: 7.290047 }],
    [[{ days: 0, spendMinor: 0, impressions: 0, clicks: 0, leads: 0, customers: 0, valueMinor: 0 }], { clickRate: null, leadRate: null, customerRate: null, costPerClick: null, costPerLead: null, costPerCustomer: null, returnOnSpend: null }],
  ],
  smoothedRate: [[[3, 40, 0.05, 50], 0.061111], [[0, 0, 0.05, 50], 0.05], [[0, 0, 0.05, 0], 0.05], [[7.5, 210, 0.031, 50], 0.034808]],
  pacing: [
    [60000, 20000, 10, 30, 2000, 20000, 1, 60000, 2000, 'on_course'],
    [60000, 14000, 10, 30, 2000, 20000, 0.7, 54000, 2300, 'under'],
    [60000, 17000, 10, 30, 2000, 20000, 0.85, 57000, 2150, 'on_course'],
    [60000, 22000, 10, 30, 2000, 20000, 1.1, 62000, 1900, 'on_course'],
    [60000, 22001, 10, 30, 2000, 20000, 1.10005, 62001, 1899, 'over'],
    [60000, 30000, 10, 31, 1999, 19354.83871, 1.55, 71979, 1428, 'over'],
    [50000, 12345, 17, 31, 1613, 27419.354839, 0.450229, 34927, 2689, 'under'],
    [60000, 59000, 31, 31, 2000, 60000, 0.983333, 59000, 0, 'on_course'],
    [60000, 61000, 20, 30, 2000, 40000, 1.525, 81000, 0, 'over'],
    [0, 0, 5, 30, 0, 0, 1, 0, 0, 'on_course'],
    [0, 40, 5, 30, 10, 0, 41, 290, 0, 'over'],
  ].map(([limitMinor, spentMinor, dayOfMonth, daysInMonth, currentDailyMinor, expectedMinor, ratio, projectedMinor, dailyToFinishMinor, state]) => [[{ limitMinor, spentMinor, dayOfMonth, daysInMonth, currentDailyMinor }], { expectedMinor, ratio, projectedMinor, dailyToFinishMinor, state }]),
  waste: [
    [22500, 0, 5000, 3, 0.049787, true], [22468, 0, 5000, 2.995733, 0.05, false], [22400, 0, 5000, 2.986667, 0.050455, false],
    [37500, 1, 5000, 5, 0.040428, true], [35000, 1, 5000, 4.666667, 0.053287, false], [60000, 3, 5000, 8, 0.04238, true],
    [60000, 3.9, 5000, 8, 0.04238, true], [60000, 4, 5000, 8, 0.099632, false], [750000, 80, 5000, 100, 0.022649, true],
    [750000, 84, 5000, 100, 0.057545, false], [1999, 0, 100, 13.326667, 0.000002, false], [2000, 0, 100, 13.333333, 0.000002, true],
    [0, 0, 5000, 0, 1, false], [100000000, 60000, 1000, 66666.666667, 0, true],
  ].map(([spendMinor, leads, targetCostMinor, expected, probability, wasteful]) => [[{ spendMinor, leads, targetCostMinor }], { wasteful, probability, expected }]),
  anomaly: [
    ...[[2005, 0, 'normal'], [2200, 3.288188, 'normal'], [2234, 3.861513, 'high'], [2300, 4.974438, 'high'], [1700, -5.143063, 'low'], [0, -33.809313, 'low']].map(([x, s, st]) => [[withX('spendMinor', R, x), 'spend', '2026-11-15'], an(st, s, 2005)]),
    [[withX('spendMinor', R, 2300, 1), 'spend', '2026-11-15'], an('insufficient_data', null, null)],
    ...[[1000, 0, 'normal'], [1500, 0, 'normal'], [500, 0, 'normal'], [1501, 3.5, 'high'], [499, -3.5, 'low']].map(([x, s, st]) => [[withX('spendMinor', flat(1000), x), 'spend', '2026-11-15'], an(st, s, 1000)]),
    ...[[0, 0, 'normal'], [1, 3.5, 'high']].map(([x, s, st]) => [[withX('leads', flat(0), x), 'leads', '2026-11-15'], an(st, s, 0)]),
    [[cpc, 'costPerClick', '2026-11-16'], an('high', 9.857851, 73.035714)],
  ],
  fatigue: [
    [5000, 50, 20000, 400, 0.01, 0.02, true], [5000, 70, 20000, 400, 0.014, 0.02, true], [5000, 71, 20000, 400, 0.0142, 0.02, false],
    [2000, 28, 6000, 120, 0.014, 0.02, false], [1999, 10, 20000, 400, 0.005003, 0.02, false], [13683, 138, 39909, 575, 0.010086, 0.014408, true], [5000, 0, 20000, 0, 0, 0, false], [0, 0, 20000, 400, null, 0.02, false],
  ].map(([ri, rc, bi, bc, recentRate, beforeRate, t]) => [tired(ri, rc, bi, bc), { tired: t, recentRate, beforeRate }]),
  compareRates: [
    [1000, 50, 1000, 80, 14, 2.721095, 0.461538, 'insufficient_data'], [1000, 50, 1000, 70, 28, 1.883109, 0.333333, 'inconclusive'],
    [1000, 50, 1000, 52, 28, 0.203281, 0.039216, 'no_difference'], [1000, 9, 1000, 11, 28, 0.449467, 0.2, 'inconclusive'],
    [1000, 9, 1000, 10, 28, null, null, 'insufficient_data'], [199, 50, 1000, 70, 28, null, null, 'insufficient_data'],
    [1000, 50, 1000, 80, 6, null, null, 'insufficient_data'], [400, 20, 900, 81, 21, 2.486638, 0.514851, 'insufficient_data'],
    [300, 300, 300, 300, 28, 0, 0, 'no_difference'], [1000, 1200, 1000, 900, 14, -10.259784, -0.105263, 'a_better'],
  ].map(([at, ah, bt, bh, d, z, difference, verdict]) => [[{ tries: at, hits: ah }, { tries: bt, hits: bh }, d], { verdict, z, difference }]),
  splitBudget: [
    [[[A(), B()], 2000], res({ a: 1200, b: 800 })],
    [[[A(), B()], 2000, FULL], res({ a: 1515, b: 485 })],
    [[[A(), B()], 1000], res({ a: 757, b: 243 })],
    [[[A(), B()], 9000], res({ a: 1200, b: 1200 })],
    [[[A(), B(), it('n', 0, 300, 5000, Z)], 2300], res({ a: 1200, b: 800, n: 300 })],
    [[[A({ locked: true }), B(), it('c', 1000, 100, 5000, [100, 9, 1, 30000])], 3000], res({ a: 1000, b: 913, c: 1087 })],
    [[[A({ minMinor: 600 }), B({ minMinor: 600 })], 1000], res({ a: 1000, b: 0 })],
    [[[A({ minMinor: 500 }), B({ minMinor: 500 }), it('c', 1000, 500, 5000, [400, 1, 0, 30000])], 1200], res({ a: 700, b: 500, c: 0 })],
    [[[A({ minMinor: 0, maxMinor: 1050 }), B({ minMinor: 0 }), it('c', 1000, 0, 5000, [400, 0, 0, 30000])], 3000], res({ a: 1050, b: 1150, c: 800 })],
    [[[it('a', 1000, 0, 5000, [500, 40, 5, 20000]), it('b', 1000, 0, 5000, [300, 0, 0, 20000]), it('c', 1000, 0, 5000, [200, 10, 1, 20000])], 3000, FULL], res({ a: 2000, b: 212, c: 788 })],
    [[[it('a', 1000, 100, 5000, [400, 0, 0, 30000]), it('b', 500, 100, 5000, [400, 0, 0, 30000])], 1500], res({ a: 1000, b: 500 })],
    [[['c', 'a', 'b'].map((id) => it(id, 100, 0, 5000, Z)), 280], res({ a: 94, b: 93, c: 93 })],
    [[['a', 'b', 'c'].map((id) => it(id, 0, 1, 5000, Z)), 100], res({ a: 1, b: 1, c: 1 })],
    [[[A({ locked: true }), B()], 999], T('splitBudget: totalMinor')],
    [[[], 5], []],
    [[[A(), B()], 1600], res({ a: 800, b: 800 })],
    [[[A(), B()], 1599], res({ a: 1200, b: 399 })],
  ],
};
// A few refusals per function (autobuild/steps/TADN-contract.md section 3), run with the rows.
const oneDay = series([pt('2026-11-01')]);
const REFUSED = {
  totals: [[[oneDay, '2026-11-02', '2026-11-01'], 'totals: from'], [[series([pt('2026-02-29')]), '2026-01-01', '2026-12-31'], 'totals: series.days[0].day'], [[series([pt('2026-01-01'), pt('2026-01-02', { clicks: 0.5 })]), '2026-03-01', '2026-03-01'], 'totals: series.days[1].clicks'], [[series([pt('2026-01-01'), pt('2026-01-01')]), '2026-03-01', '2026-03-01'], 'totals: series.days[1].day']],
  rates: [[[{ days: 1, spendMinor: 1, impressions: -1, clicks: 0, leads: 0, customers: 0, valueMinor: 0 }], 'rates: t.impressions']],
  smoothedRate: [[[1, NaN, 0, 0], 'smoothedRate: tries'], [[1, 1, 1, 1e13], 'smoothedRate: weight']],
  pacing: [[[{ limitMinor: 1, spentMinor: 1, dayOfMonth: 31, daysInMonth: 30, currentDailyMinor: 1 }], 'pacing: input.dayOfMonth'], [[{ limitMinor: 1, spentMinor: 1, dayOfMonth: 1, daysInMonth: 30, currentDailyMinor: 1 }, { under: 0.8 }], 'pacing: p.over']],
  waste: [[[{ spendMinor: 1, leads: 0, targetCostMinor: 0 }], 'waste: input.targetCostMinor'], [[{ spendMinor: 1, leads: 0, targetCostMinor: 1 }, { alpha: 1, tolerance: 1, minSpendMinor: 0 }], 'waste: p.alpha']],
  anomaly: [[[oneDay, 'cost', '2026-11-01'], 'anomaly: metric'], [[oneDay, 'spend', '2026-11-1'], 'anomaly: day'], [[oneDay, 'spend', '2026-11-01', { window: 5, minPoints: 6, threshold: 1 }], 'anomaly: p.minPoints']],
  fatigue: [[[oneDay, '1969-12-31'], 'fatigue: today'], [[oneDay, '2026-11-01', { recent: 7, before: 21, drop: 0.3, minImpressions: 2000, z: 2.33, extra: 1 }], 'fatigue: p.extra']],
  compareRates: [[[{ tries: 1, hits: 0 }, { tries: 1.5, hits: 0 }, 1], 'compareRates: b.tries'], [[{ tries: 1, hits: 0 }, { tries: 1, hits: 0 }, -1], 'compareRates: days']],
  splitBudget: [[[[A(), A()], 1], 'splitBudget: items[1].id'], [[[A({ minMinor: 6, maxMinor: 5 })], 1], 'splitBudget: items[0].minMinor']],
};

const FUNCTIONS = Object.keys(ROWS);
const allRows = (fn) => [...ROWS[fn], ...REFUSED[fn].map(([a, message]) => [a, T(message)])];
function known(list) {
  if (!list.length) bad.push(`name at least one of ${FUNCTIONS.join(', ')}`);
  return list.filter((fn) => ROWS[fn] || (bad.push(`${fn} is no function of the contract`), false));
}

function rows() {
  for (const fn of known(args)) {
    allRows(fn).forEach(([a, want], i) => {
      const body = 'throws' in Object(want) ? want : { result: want };
      console.log(`${inspect({ name: `${fn}: spec row ${i + 1}`, args: a, ...body }, { depth: null, maxArrayLength: null, breakLength: 160, compact: 8 })},`);
    });
  }
  return 'rows printed';
}

const ROUND6 = [[0.0000005, 0.000001], [-0.0000005, -0.000001], [1.0000005, 1.000001], [-1.0000005, -1.000001], [2 / 3, 0.666667], [-0.0000004, 0], [1234567.8901235, 1234567.890124], [0.1 + 0.2, 0.3], [4503599627.4, 4503599627.4], [0, 0], [-0, 0], [4503599627.370495, 4503599627.370495], [4503599627.370496, 4503599627.370496], [2 ** 52, 2 ** 52], [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER], [-1e15, -1e15]];
async function round6() {
  const m = await load(`${PKG}/src/number.ts`);
  for (const [x, want] of ROUND6) if (!Object.is(m.round6(x), want)) bad.push(`round6(${x}): ${Object.is(m.round6(x), -0) ? '-0' : m.round6(x)}, want ${want}`);
  return `${ROUND6.length} values`;
}

async function tables() {
  const m = await load(`${PKG}/src/index.ts`);
  let n = 0;
  for (const fn of known(args)) {
    if (typeof m[fn] !== 'function') { bad.push(`${fn}: not exported`); continue; }
    allRows(fn).forEach(([a, want], i) => {
      n += 1;
      let got;
      try { got = m[fn](...structuredClone(a)); } catch (e) { got = { throws: e instanceof TypeError ? e.message : `not a TypeError: ${e}` }; }
      if (canon(got) !== canon(want)) bad.push(`${fn} row ${i + 1}: got ${canon(got)}, want ${canon(want)}`);
    });
  }
  return `${n} rows of the spec`;
}

// Every refusal path of contract section 3; a path named twice there needs two cases.
const SERIES = ['series', 'series.id', 'series.days', 'series.days[i]', 'series.days[i].day', 'series.days[i].day', ...['spendMinor', 'impressions', 'clicks', 'leads', 'customers', 'valueMinor'].map((m) => `series.days[i].${m}`)];
const params = (...names) => ['p', ...names.map((n) => `p.${n}`), 'p.<unknown>'];
const PATHS = {
  totals: [...SERIES, 'from', 'to', 'from'],
  rates: ['t', ...['spendMinor', 'impressions', 'clicks', 'leads', 'customers', 'valueMinor', 'days'].map((m) => `t.${m}`)],
  smoothedRate: ['hits', 'tries', 'tries', 'priorRate', 'weight'],
  pacing: ['input', 'input.limitMinor', 'input.spentMinor', 'input.dayOfMonth', 'input.dayOfMonth', 'input.daysInMonth', 'input.currentDailyMinor', ...params('under', 'over')],
  waste: ['input', 'input.spendMinor', 'input.leads', 'input.targetCostMinor', ...params('alpha', 'tolerance', 'minSpendMinor')],
  anomaly: [...SERIES, 'metric', 'day', ...params('window', 'minPoints', 'minPoints', 'threshold')],
  fatigue: [...SERIES, 'today', ...params('recent', 'before', 'drop', 'minImpressions', 'z')],
  compareRates: ['a', 'a.tries', 'a.hits', 'b', 'b.tries', 'b.hits', 'days', ...params('minTries', 'minHits', 'minDays', 'maxDays', 'maxDays', 'z', 'sameWithin')],
  splitBudget: ['items', 'items[i]', 'items[i].id', 'items[i].id', ...['dailyMinor', 'minMinor', 'maxMinor', 'minMinor', 'locked', 'clicks', 'leads', 'customers', 'spendMinor'].map((m) => `items[i].${m}`), 'totalMinor', 'totalMinor', ...params('maxShift', 'customerWeight', 'weight', 'floor')],
};

async function readCases(fn) {
  const file = `${PKG}/test/cases/${fn}.ts`;
  if (!existsSync(file)) { bad.push(`missing ${file}`); return []; }
  const list = (await load(file)).CASES;
  if (!Array.isArray(list)) { bad.push(`${file}: no CASES array`); return []; }
  return list;
}

async function cases() {
  let n = 0;
  for (const fn of known(args)) {
    const list = await readCases(fn);
    if (!list.length) continue;
    n += list.length;
    const seen = new Set();
    for (const c of list) {
      if (typeof c.name !== 'string' || seen.has(c.name)) bad.push(`${fn}: a case without a name of its own: ${c.name}`);
      seen.add(c.name);
      if ('result' in c === 'throws' in c) bad.push(`${fn}: "${c.name}" needs exactly one of result and throws`);
    }
    const have = new Set(list.map((c) => canon([c.args, 'throws' in c ? T(c.throws) : c.result])));
    allRows(fn).forEach(([a, want], i) => { if (!have.has(canon([a, want]))) bad.push(`${fn}: spec row ${i + 1} is not among the cases (see: rows ${fn})`); });
    const members = new Set(PATHS[fn].filter((p) => p.startsWith('p.')));
    const counts = new Map();
    for (const c of list) {
      if (!('throws' in c)) continue;
      const path = String(c.throws).startsWith(`${fn}: `) ? c.throws.slice(fn.length + 2).replace(/\[\d+\]/g, '[i]') : null;
      const key = path?.startsWith('p.') && !members.has(path) ? 'p.<unknown>' : path;
      if (!key || !PATHS[fn].includes(key)) bad.push(`${fn}: "${c.name}" throws "${c.throws}", no path of contract section 3`);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const p of new Set(PATHS[fn])) {
      const need = PATHS[fn].filter((x) => x === p).length;
      if ((counts.get(p) ?? 0) < need) bad.push(`${fn}: ${counts.get(p) ?? 0} cases refused at ${p}, at least ${need} needed`);
    }
  }
  return `${n} cases hold every row and refusal path`;
}

const VALUES = ['DEFAULTS', 'anomaly', 'compareRates', 'fatigue', 'pacing', 'rates', 'smoothedRate', 'splitBudget', 'totals', 'waste'];
async function exportsCheck() {
  const got = Object.keys(await load(`${PKG}/src/index.ts`));
  for (const n of args) if (!got.includes(n)) bad.push(`src/index.ts does not export ${n}`);
  for (const n of got) if (!VALUES.includes(n)) bad.push(`src/index.ts exports ${n}, which the contract does not name`);
  return `${got.length} runtime exports`;
}

function packageCheck() {
  const p = JSON.parse(read(`${PKG}/package.json`) || '{}');
  const eq = (name, got, want) => { if (canon(got) !== canon(want)) bad.push(`package.json ${name}: ${canon(got)}`); };
  eq('name', p.name, '@erp/ads-signals');
  eq('sideEffects', p.sideEffects, false);
  eq('exports', p.exports, { '.': './src/index.ts' });
  eq('scripts', p.scripts, { typecheck: 'tsc --noEmit' });
  eq('dependencies', p.dependencies, undefined);
  eq('devDependencies', p.devDependencies, { 'simple-statistics': 'catalog:', typescript: 'catalog:', vitest: 'catalog:' });
  if (!/^ {2}"?simple-statistics"?: 8\.0\.0$/m.test(read('pnpm-workspace.yaml'))) bad.push('pnpm-workspace.yaml: no catalog line simple-statistics 8.0.0');
  if (!/^ {4}'ads-signals',$/m.test(read('tools/checks/layout.mjs'))) bad.push('tools/checks/layout.mjs: no entry ads-signals');
  if (!/^ {2}'simple-statistics': '8',$/m.test(read('tools/checks/pins.mjs'))) bad.push('tools/checks/pins.mjs: no line simple-statistics');
  const dc = read('.dependency-cruiser.cjs');
  if (!/^ {2}'packages\/ads-signals',$/m.test(dc) || !/^ {2}'packages\/ads-signals': \[\],$/m.test(dc)) bad.push('.dependency-cruiser.cjs: folders or allowed lacks packages/ads-signals');
  const users = spawnSync('git', ['grep', '-l', '@erp/ads-signals', '--', 'apps', 'packages', `:!${PKG}`], { encoding: 'utf8' }).stdout.trim();
  if (users) bad.push(`imported by ${users}`);
  return 'package and shared lists';
}

function runPackage() {
  mkdirSync('.tmp/tadn', { recursive: true });
  rmSync('.tmp/tadn/package.json', { force: true });
  const r = spawnSync('pnpm', ['exec', 'vitest', 'run', PKG, '--reporter=json', '--outputFile=.tmp/tadn/package.json'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const j = JSON.parse(read('.tmp/tadn/package.json') || 'null');
  if (!j) { bad.push(`vitest wrote no report (exit ${r.status}): ${(r.stderr || r.stdout || '').slice(-1500)}`); return []; }
  const all = j.testResults.flatMap((f) => f.assertionResults.map((t) => ({ file: f.name, ...t })));
  for (const t of all) if (t.status !== 'passed') bad.push(`${t.status}: ${t.file.split('/test/')[1]} ${t.fullName}`);
  if (r.status !== 0 || !j.success) bad.push(`vitest exit ${r.status}`);
  for (const f of j.testResults) if (f.status !== 'passed') bad.push(`${f.name}: ${f.message || f.status}`);
  return all;
}

const CASES_OF = { rates: ['totals', 'rates', 'smoothedRate'], pacing: ['pacing'], waste: ['waste'], anomaly: ['anomaly'], fatigue: ['fatigue'], compare: ['compareRates'], split: ['splitBudget'] };
async function tests() {
  const all = runPackage();
  for (const a of args) {
    const [file, min = '1'] = a.split(':');
    const mine = all.filter((t) => t.file.endsWith(`/${PKG}/test/${file}`) && t.status === 'passed');
    if (mine.length < Number(min)) bad.push(`${file}: ${mine.length} passed tests, at least ${min} needed`);
    if (file.endsWith('.node.test.ts') && !read(`${PKG}/test/${file}`).startsWith('// @vitest-environment node\n')) bad.push(`${file}: line 1 is not "// @vitest-environment node"`);
    const titles = new Set(mine.map((t) => t.title));
    for (const fn of CASES_OF[file.split('.')[0]] ?? []) for (const c of await readCases(fn)) if (!titles.has(c.name)) bad.push(`${file}: no passed test named "${c.name}" (case of ${fn})`);
  }
  return `${all.length} tests of ${PKG}`;
}

function golden() {
  const want = JSON.parse(read(`${PKG}/test/golden.json`) || '{}');
  if (want.seed !== 4106 || want.count !== 10000 || !Array.isArray(want.blocks) || want.blocks.length !== 10) bad.push(`golden.json: seed ${want.seed}, count ${want.count}, ${want.blocks?.length} blocks`);
  for (const [i, b] of (want.blocks ?? []).entries()) if (canon(Object.keys(b).sort()) !== canon([...FUNCTIONS].sort()) || Object.values(b).some((d) => !/^[0-9a-f]{64}$/.test(d))) bad.push(`golden.json: block ${i} has not nine SHA-256 digests`);
  if (new Set((want.blocks ?? []).flatMap((b) => Object.values(b))).size !== 90) bad.push('golden.json: the 90 digests are not all different');
  if (bad.length) return '';
  for (const [block, flags, env] of [[0, [], { TZ: 'Asia/Kathmandu', LC_ALL: 'tr_TR.UTF-8' }], [9, ['--no-opt', '--no-maglev', '--no-sparkplug'], { TZ: 'America/St_Johns' }]]) {
    const r = spawnSync(process.execPath, ['--experimental-strip-types', ...flags, 'test/golden-run.ts', '--block', String(block)], { cwd: PKG, encoding: 'utf8', env: { ...process.env, ...env } });
    let got = null;
    try { got = JSON.parse(r.stdout); } catch { /* reported below */ }
    if (canon(got) !== canon(want.blocks[block])) bad.push(`golden-run.ts --block ${block} prints other digests (exit ${r.status}) ${(r.stderr || '').slice(-600)}`);
  }
  return '90 digests, blocks 0 and 9 repeated';
}

// ---------- paths, proof and report ----------

const SHARED = ['tools/checks/layout.mjs', 'tools/checks/pins.mjs', '.dependency-cruiser.cjs', 'pnpm-workspace.yaml', 'pnpm-lock.yaml'];
const IDX = `${PKG}/src/index.ts`;
const BASE = [`${PKG}/src/check.ts`, `${PKG}/src/day.ts`, `${PKG}/src/number.ts`, `${PKG}/test/basics`, `${PKG}/test/reference.ts`];
const own = (src, test) => [IDX, ...BASE, ...src.map((f) => `${PKG}/src/${f}.ts`), ...test.map((f) => `${PKG}/test/${f}`)];
const ALLOWED = {
  TADNS01: [`${PKG}/`, ...SHARED],
  TADNS02: [`${PKG}/test/`],
  TADNS02b: [`${PKG}/test/`],
  TADNS03: own(['rates', 'pacing', 'waste'], ['rates', 'pacing', 'waste']),
  TADNS05: own(['anomaly', 'fatigue', 'compare'], ['anomaly', 'fatigue', 'compare']),
  TADNS06: own(['split'], ['split']),
  TADNS07: [`${PKG}/src/`, `${PKG}/test/`],
  TADNS08: [`${PKG}/src/`, `${PKG}/test/`],
  TADNS09: ['docs/KPI_LOG.md', 'docs/acceptance/suites.json'],
  TADNS10: ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/BUILD_REPORT.md'],
};
const DENIED = { TADNS07: [`${PKG}/test/cases/`] };
const NO_VERIFY = ['TADNS02', 'TADNS02b', 'TADNS10'];
// Tests with generated input or child processes: a reviewer who edits one runs the full verify again.
const TIMED = { TADNS06: true, TADNS07: true, TADNS08: true };
const isTimed = (f) => /\/test\/([^/]*generate[^/]*|golden[^/]*|determinism[^/]*|reference\.test|random|split-run|split\.(node\.)?test)\.ts$/.test(f);
// A rescue step (TADNS03a) follows the lists of the step it replaces.
const stepOf = (id = '') => (ALLOWED[id] ? id : id.replace(/[a-z]$/, ''));
const reviewing = (id) => { const c = JSON.parse(read('autobuild/state.json') || '{}').current; return c?.id === id && c.phase === 'review'; };
const changedFiles = () => spawnSync('git', ['status', '--porcelain', '-uall', '--no-renames', '-z'], { encoding: 'utf8' }).stdout.split('\0').filter(Boolean).map((l) => l.slice(3));
const hashed = () => spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', PKG, ...SHARED], { encoding: 'utf8' }).stdout.split('\0').filter((f) => f && existsSync(f)).sort();
function treeHash() {
  const h = createHash('sha256');
  for (const f of new Set(hashed())) h.update(`${f}\0${createHash('sha256').update(readFileSync(f)).digest('hex')}\n`);
  return h.digest('hex');
}
/** Of a reviewer's uncommitted changes, those that ask for a full verify again (contract section 6). */
const needFull = (id) => changedFiles().filter((f) => !f.startsWith('autobuild/') && !f.startsWith('docs/') && (!f.startsWith(`${PKG}/`) || (TIMED[stepOf(id)] && isTimed(f))));

function files() {
  const id = stepOf(args[0]);
  if (!ALLOWED[id]) { bad.push(`no list of paths for "${args[0]}"`); return ''; }
  const ok = ['docs/DECISIONS.md', ...ALLOWED[id], 'autobuild/reports/TADN', 'autobuild/state.json', 'autobuild/kpi.json', 'autobuild/failed/'];
  const changed = changedFiles();
  for (const f of changed) if (!ok.some((p) => f.startsWith(p)) || (DENIED[id] ?? []).some((p) => f.startsWith(p))) bad.push(`${f} is outside this step's paths`);
  return `${changed.length} changed files`;
}

const proofFile = (id) => `autobuild/reports/${id}.verify.json`;
function proof() {
  const [id, flag] = args;
  if (!ALLOWED[stepOf(id)]) { bad.push(`no step "${id}"`); return ''; }
  if (flag === '--amend') {
    const p = JSON.parse(read(proofFile(id)) || 'null');
    if (!p) { bad.push(`${proofFile(id)} is missing: only a full pnpm verify can start a proof`); return ''; }
    if (!reviewing(id)) bad.push('--amend is for the reviewer of this step; a builder runs the full pnpm verify again');
    const full = needFull(id);
    if (full.length) bad.push(`these changes ask for a full pnpm verify: ${full.join(', ')}`);
    if (bad.length) return '';
    const before = treeHash();
    const all = runPackage();
    if (bad.length) return '';
    if (treeHash() !== before) { bad.push('files changed while the tests ran'); return ''; }
    p.amended = [...(p.amended ?? []), { at: new Date().toISOString(), hash: before, packageTests: all.length }];
    writeFileSync(proofFile(id), `${JSON.stringify(p, null, 2)}\n`);
    return `proof amended with ${all.length} package tests`;
  }
  const j = JSON.parse(read('.tmp/verify/vitest.json') || 'null');
  if (!j) { bad.push('.tmp/verify/vitest.json is missing: run the full pnpm verify to its end first (a --only run empties it)'); return ''; }
  if (!j.success || j.numFailedTests || j.numFailedTestSuites) bad.push(`the last test phase failed: ${j.numFailedTests} tests`);
  if (j.testResults.length < 1000) bad.push(`only ${j.testResults.length} test files: not a full run`);
  const mine = j.testResults.filter((f) => f.name.includes(`/${PKG}/test/`));
  if (!mine.length) bad.push(`the run holds no test of ${PKG}`);
  for (const f of hashed()) if (statSync(f).mtimeMs > j.startTime) bad.push(`${f} was changed after the run started`);
  if (bad.length) return '';
  const p = { step: id, startedAt: new Date(j.startTime).toISOString(), files: j.testResults.length, passed: j.numPassedTests, failed: j.numFailedTests, skipped: j.numPendingTests + (j.numTodoTests ?? 0), packageTests: mine.reduce((n, f) => n + f.assertionResults.length, 0), hash: treeHash() };
  mkdirSync('autobuild/reports', { recursive: true });
  writeFileSync(proofFile(id), `${JSON.stringify(p, null, 2)}\n`);
  return `${p.passed} tests in ${p.files} files, ${proofFile(id)} written`;
}

function report() {
  const [id, ...labels] = args;
  const file = `autobuild/reports/${id}.md`;
  const text = read(file);
  for (const l of labels) if (!text.split('\n').some((x) => x.startsWith(l))) bad.push(`${file}: no line that starts with "${l}"`);
  if (NO_VERIFY.includes(stepOf(id))) return 'report';
  if (!/^Verify: exit 0\b/m.test(text)) bad.push(`${file}: no line "Verify: exit 0 in <s> s" from a full pnpm verify run to its end`);
  const p = JSON.parse(read(proofFile(id)) || 'null');
  if (!p) { bad.push(`${proofFile(id)} is missing: after a full pnpm verify that exits 0 run: node autobuild/steps/tadn-checks.mjs proof ${id}`); return ''; }
  if (p.step !== id || p.failed !== 0 || !(p.files >= 1000)) bad.push(`${proofFile(id)} is not the proof of a full run of ${id}`);
  const now = treeHash();
  if (p.hash === now) return 'report and proof of the full verify';
  if (!reviewing(id)) { bad.push(`${proofFile(id)}: the package or a shared file changed after the full verify; run it again, then: proof ${id}`); return ''; }
  const full = needFull(id);
  if (full.length) bad.push(`review changed ${full.join(', ')}: run the full pnpm verify, then: proof ${id}`);
  else if (p.amended?.at(-1)?.hash !== now) bad.push(`review changed the package: run: node autobuild/steps/tadn-checks.mjs proof ${id} --amend`);
  return 'report and amended proof';
}

function docs() {
  const section = (text, head) => {
    const lines = text.split('\n');
    const at = lines.findIndex((l) => head.test(l));
    if (at < 0) return null;
    const level = lines[at].match(/^#+/)[0].length;
    const end = lines.findIndex((l, i) => i > at && /^#+ /.test(l) && l.match(/^#+/)[0].length <= level);
    return lines.slice(at, end < 0 ? undefined : end).join('\n');
  };
  const need = (file, head, words) => {
    const s = section(read(file), head);
    if (s === null) { bad.push(`${file}: no heading ${head}`); return; }
    for (const w of words) if (!s.includes(w)) bad.push(`${file}: the section lacks "${w}"`);
  };
  const arch = read('docs/ARCHITECTURE.md');
  if (!/^ads-signals +-> \(none\)$/m.test(arch)) bad.push('docs/ARCHITECTURE.md: no line "ads-signals -> (none)"');
  if (!arch.includes('- `packages/ads-signals` imports nothing')) bad.push('docs/ARCHITECTURE.md: no import note for packages/ads-signals');
  need('docs/ARCHITECTURE.md', /^## .*\(track TADN\)$/, ['totals', 'rates', 'smoothedRate', 'pacing', 'waste', 'anomaly', 'fatigue', 'compareRates', 'splitBudget', 'DEFAULTS', 'golden.json', 'reference.ts', 'pnpm test packages/ads-signals']);
  need('docs/HOWTO.md', /^## Change a formula or a default of the advertising signals$/, ['test/cases', 'golden-run.ts --write', 'docs/DECISIONS.md']);
  need('docs/BUILD_REPORT.md', /^## Final build, track TADN$/, ['TADNS01', 'TADNS10', 'KAD6', 'K6', 'pnpm verify', 'Deploy: nothing', 'Not verified']);
  need('docs/DECISIONS.md', /^## Final build, track TADN$/, ['TADNS10', 'maxDays', 'notify_anomaly', 'locked', 'params', '1599']);
  if (!read('docs/KPI_LOG.md').split('\n').some((l) => /^\| [\d-]+ \| TADNS09[a-z]? \| KAD6 \|/.test(l))) bad.push('docs/KPI_LOG.md: no KAD6 row of TADNS09');
  const base = spawnSync('git', ['log', '-1', '-E', '--format=%H', '--grep=^TADNS09[a-z]?: '], { encoding: 'utf8' }).stdout.trim();
  const diff = spawnSync('git', ['diff', '--numstat', base || 'HEAD', '--', 'docs'], { encoding: 'utf8' }).stdout;
  for (const l of diff.split('\n').filter(Boolean)) { const [, removed, f] = l.split('\t'); if (removed !== '0') bad.push(`${f}: ${removed} lines removed; this step only adds lines`); }
  return 'documents';
}

const commands = { package: packageCheck, rows, round6, tables, cases, exports: exportsCheck, tests, golden, files, proof, report, docs };
if (!commands[cmd]) { console.error(`usage: node autobuild/steps/tadn-checks.mjs ${Object.keys(commands).join('|')}`); process.exit(2); }
const done = await commands[cmd]();
if (bad.length) { console.error(`tadn-checks ${cmd}: ${bad.length} problem(s)\n${bad.slice(0, 40).map((b) => `  ${b}`).join('\n')}`); process.exit(1); }
if (cmd !== 'rows') console.log(`tadn-checks ${cmd}: ok, ${done}`);
