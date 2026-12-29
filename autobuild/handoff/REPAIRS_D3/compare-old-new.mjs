// Compares `fieldHash`, `decideField` and `decideRecord` of this tree with those of a commit
// before the repair, over generated inputs of mixed kinds; exits 1 when one answer differs.
//   node autobuild/handoff/REPAIRS_D3/compare-old-new.mjs [records] [seed] [commit]
// Both must give the same answer or throw the same error, and leave their input as it was.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '../../..');
const RECORDS = Number(process.argv[2] ?? 60_000);
const SEED = Number(process.argv[3] ?? 40_614);
const BEFORE = process.argv[4] ?? 'b0f3c081fd0b56b33c32b39f9362f22602d895a1';
const FILE = 'packages/server/src/intake/decide/fields.ts';

const dir = mkdtempSync(join(tmpdir(), 'decide-old-'));
const canonical = pathToFileURL(join(root, 'packages/workflow/src/canonical.ts')).href;
const text = execFileSync('git', ['show', `${BEFORE}:${FILE}`], { cwd: root, encoding: 'utf8' });
writeFileSync(join(dir, 'fields.ts'), text.replace("'@erp/workflow/canonical'", `'${canonical}'`));
const before = await import(pathToFileURL(join(dir, 'fields.ts')).href);
rmSync(dir, { recursive: true });
const after = await import(pathToFileURL(join(root, FILE)).href);

// mulberry32: the same seed gives the same inputs.
let state = SEED >>> 0;
function random() {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}
const int = (n) => Math.floor(random() * n);
const pick = (list) => list[int(list.length)];

const TEXTS = ['', 'a', 'A', 'null', '0', 'EUR', 'é', 'e\u0301', '"', '\\', '\n', '\u0000', '\u2028',
  '\ud800', '\udc00x', '😀', 'a\tb', '{"a":1}', '[]', 'x'.repeat(300)]; // prettier-ignore
const NUMBERS = [0, -0, 1, -1, 0.1, 0.1 + 0.2, 1e21, 1e-7, 2 ** 53, Number.MAX_VALUE, 5e-324];
const NAMES = ['amount', 'currency', 'a', 'b', 'B', 'id', '10', '2', '', 'é', '"', '__proto__x'];
const scalar = () =>
  pick([() => pick(TEXTS), () => pick(NUMBERS), () => int(50), () => random() < 0.5, () => null])();
const money = () => {
  const amount = pick(NUMBERS.concat(int(9)));
  const currency = pick(['EUR', 'USD', 'eur']);
  return random() < 0.5 ? { amount, currency } : { currency, amount };
};
const object = (depth) => {
  const made = {};
  for (let n = int(5); n > 0; n--) made[pick(NAMES)] = nested(depth - 1);
  return made;
};
const list = (depth) => Array.from({ length: int(5) }, () => nested(depth - 1));
function nested(depth) {
  const kind = depth <= 0 ? 0 : int(6);
  if (kind < 3) return scalar();
  return kind === 3 ? money() : kind === 4 ? list(depth) : object(depth);
}
/** What is no stored value: both sides must still do the same with it. */
const ODD = [
  () => undefined, () => NaN, () => Infinity, () => 1n, () => new Date(0), () => () => 1,
  () => [undefined, 1], () => [, 1], () => [NaN], () => ({ a: undefined, b: 1 }), () => ({ a: 1n }),
  () => ({ currency: 'EUR', amount: NaN }), () => ({ currency: undefined, amount: 1 }),
  () => ({ currency: 'EUR', amount: [1] }), () => ({ amount: 1, currency: 'EUR', toJSON: () => 1 }),
  () => ({ currency: 'EUR', amount: 1, toJSON: () => 1 }), () => ({ toJSON: 1, z: 2 }),
  () => Object.assign([1], { toJSON: () => 2 }), () => Object.assign([1], { extra: 2 }),
  () => Object.assign(Object.create(null), { b: 1, a: 2 }), () => Object.create({ a: 1 }),
  () => Object.assign(Object.create({ toJSON: () => 3 }), { a: 1 }), () => new Number(5),
  () => new String('x'), () => new Map([[1, 2]]), () => ({ [Symbol('s')]: 1, a: 1 }),
  () => { const loop = []; loop.push(loop); return loop; },
]; // prettier-ignore

/** The same value again as another object, the members of its objects in another order. */
function again(value) {
  if (Array.isArray(value)) return value.map(again);
  if (typeof value !== 'object' || value === null) return value;
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, again(v)]));
}

const counts = { fields: 0, hashes: 0, records: 0, oddHashes: 0, threw: 0 };
const kinds = {};
const does = {};
let differed = 0;
let shown = 0;

function outcome(work) {
  try {
    return { gave: work() };
  } catch (error) {
    return { threw: `${error?.name}: ${error?.message}` };
  }
}
function same(what, a, b, input) {
  if ('threw' in a) counts.threw++;
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  differed++;
  if (shown++ < 10) console.log(`DIFFERS ${what}`, input, a, b);
}

const PROJECT = 'project-1';
function facts(i) {
  const fieldId = `field-${i}`;
  const make = () => nested(3);
  const there = make();
  const side = (other) => {
    const how = int(4);
    return how === 0 ? other : how === 1 ? again(other) : how === 2 ? null : make();
  };
  const here = side(there);
  const base = pick([
    () => null,
    () => before.fieldHash(PROJECT, fieldId, there),
    () => before.fieldHash(PROJECT, fieldId, here),
    () => before.fieldHash(PROJECT, fieldId, make()),
  ])();
  for (const v of [there, here]) {
    const kind = v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v;
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  return {
    fieldId,
    required: random() < 0.3,
    wins: pick([null, 'source', 'here', 'ask']),
    source: random() < 0.05 ? { read: false } : { read: true, value: there },
    here,
    base,
  };
}

for (let r = 0; r < RECORDS; r++) {
  const record = Array.from({ length: 1 + int(5) }, (_, i) => facts(i));
  const input = JSON.stringify(record);
  counts.records++;
  const [a, b] = [before, after].map((m) => outcome(() => m.decideRecord(PROJECT, record)));
  same('decideRecord', a, b, input);
  if (JSON.stringify(record) !== input) same('input changed', input, record, input);
  for (const f of record) {
    counts.fields++;
    const [x, y] = [before, after].map((m) => outcome(() => m.decideField(PROJECT, f)));
    same('decideField', x, y, f);
    does[x.gave?.does ?? 'threw'] = (does[x.gave?.does ?? 'threw'] ?? 0) + 1;
    counts.hashes++;
    const [h, g] = [before, after].map((m) => outcome(() => m.fieldHash(PROJECT, 'x', f.here)));
    same('fieldHash', h, g, f.here);
  }
}
for (const make of ODD) {
  counts.oddHashes++;
  const value = make();
  const [h, g] = [before, after].map((m) => outcome(() => m.fieldHash(PROJECT, 'x', value)));
  same('fieldHash of what is no stored value', h, g, value);
}
console.log(JSON.stringify({ before: BEFORE, seed: SEED, ...counts, kinds, does, differed }));
process.exit(differed === 0 ? 0 : 1);
