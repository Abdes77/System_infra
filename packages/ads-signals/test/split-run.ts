// Registers the tests of `splitBudget`: every case of its file, and 10,000 generated splits against the
// promises of spec Q41.209 and the reference. `split.test.ts` (happy-dom) and `split.node.test.ts`
// (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULTS, type SplitItem, splitBudget } from '../src/index.ts';
import { compareText, round6 } from '../src/number.ts';
import { partsOf } from '../src/split.ts';
import { CASES } from './cases/splitBudget.ts';
import { registerCases } from './cases-run.ts';
import { seeded } from './random.ts';
import { REFERENCE } from './reference.ts';
import { type SplitCase, splitCase } from './split-generate.ts';

const SEED = 4106;
const SPLITS = 10000;
/** One test per block, each with a seed of its own, so that every test can run alone. */
const PER_BLOCK = 500;
const BLOCKS = SPLITS / PER_BLOCK;

type Params = NonNullable<SplitCase['p']>;
const paramsOf = (c: SplitCase): Params => c.p ?? (DEFAULTS.splitBudget as unknown as Params);

const total = (list: readonly number[]): number => list.reduce((sum, x) => sum + x, 0);

/** An unlocked item with its answer and the bounds of step 4, written out from the spec. */
interface Row {
  item: SplitItem;
  got: number;
  lo: number;
  hi: number;
}

function rowsOf(c: SplitCase, amounts: ReadonlyMap<string, number>): Row[] {
  const { maxShift } = paramsOf(c);
  return c.items
    .filter((item) => !item.locked)
    .map((item) => {
      const { id, dailyMinor, minMinor, maxMinor } = item;
      const fit = (x: number) => Math.max(minMinor, Math.min(maxMinor, x));
      return {
        item,
        got: amounts.get(id) ?? Number.NaN,
        lo: fit(Math.ceil(round6(dailyMinor * (1 - maxShift)))),
        hi: fit(Math.floor(round6(dailyMinor * (1 + maxShift)))),
      };
    });
}

interface Judged {
  rows: Row[];
  pool: number;
  /** Whether the lower bounds of step 4 fit into the pool. */
  isEnough: boolean;
}

function judge(c: SplitCase, result: readonly { id: string; dailyMinor: number }[]): Judged {
  const rows = rowsOf(c, new Map(result.map(({ id, dailyMinor }) => [id, dailyMinor])));
  const locked = c.items.filter((item) => item.locked);
  const pool = c.totalMinor - total(locked.map((item) => item.dailyMinor));
  return { rows, pool, isEnough: total(rows.map(({ lo }) => lo)) <= pool };
}

const isDropped = ({ item, got }: Row): boolean => got === 0 && item.minMinor > 0;

/** The promises of Q41.209 that `result` breaks; empty when it keeps them all. */
function broken(c: SplitCase, result: readonly { id: string; dailyMinor: number }[]): string[] {
  const { rows, pool, isEnough } = judge(c, result);
  const faults: string[] = [];
  const ids = c.items.map(({ id }) => id).sort(compareText);
  if (result.map(({ id }) => id).join('\n') !== ids.join('\n')) faults.push('ids or their order');
  for (const { id, dailyMinor } of result) {
    if (!Number.isSafeInteger(dailyMinor) || dailyMinor < 0 || Object.is(dailyMinor, -0)) {
      faults.push(`${id}: no whole amount`);
    }
  }
  const sum = total(result.map(({ dailyMinor }) => dailyMinor));
  if (!(sum <= c.totalMinor)) faults.push(`${sum} is above the total ${c.totalMinor}`);
  const amounts = new Map(result.map(({ id, dailyMinor }) => [id, dailyMinor]));
  for (const { id, dailyMinor, locked } of c.items) {
    if (locked && amounts.get(id) !== dailyMinor) faults.push(`${id}: locked, but changed`);
  }
  for (const row of rows) {
    const { item, got, lo, hi } = row;
    const isInside = got >= (isEnough ? lo : item.minMinor) && got <= hi;
    if (!isInside && (isEnough || got !== 0)) faults.push(`${item.id}: ${got} is out of bounds`);
  }
  const kept = isEnough ? rows : rows.filter((row) => !isDropped(row));
  const wanted = Math.min(pool, total(kept.map(({ hi }) => hi)));
  const given = total(rows.map(({ got }) => got));
  if (given !== wanted) faults.push(`the unlocked items get ${given}, not ${wanted}`);
  return faults;
}

export const BRANCHES = [
  'locked',
  'not enough money',
  'item dropped to 0',
  'floor applied',
  'nothing to learn from',
  'held at hi',
  'held at lo',
  'units left over',
  'proportion compared by the reference',
] as const;
type Branch = (typeof BRANCHES)[number];

/** Whether any unlocked item has a score above 0 (step 2). */
function hasScore(items: readonly SplitItem[], p: Params): boolean {
  const hits = (item: SplitItem) => item.leads + p.customerWeight * item.customers;
  const known = items.filter((item) => item.spendMinor > 0);
  const hasPrior = known.some((item) => hits(item) > 0) && p.weight > 0;
  return known.some((item) => item.clicks > 0 && (hits(item) > 0 || hasPrior));
}

/** The branches of Q41.209 a split went through. */
export function branchesOf(
  c: SplitCase,
  result: readonly { id: string; dailyMinor: number }[],
): Branch[] {
  const p = paramsOf(c);
  const { rows, pool, isEnough } = judge(c, result);
  const unlocked = rows.map(({ item }) => item).sort((a, b) => compareText(a.id, b.id));
  const parts = partsOf(unlocked, pool, p);
  const floor = Math.min(p.floor, 1 / unlocked.length);
  const isLearning = hasScore(unlocked, p);
  const kept = isEnough ? rows : rows.filter((row) => !isDropped(row));
  const lowest = ({ item, lo }: Row) => (isEnough ? lo : item.minMinor);
  const between = kept.filter((row) => row.got > lowest(row) && row.got < row.hi);
  // As in `reference.ts`: up to 4 unlocked items of up to 10^6. Only two or more items strictly inside
  // their bounds have a proportion that can be wrong.
  const isCompared =
    rows.length <= 4 && kept.every(({ got }) => got <= 1_000_000) && between.length > 1;
  const found: Record<Branch, boolean> = {
    locked: rows.length < c.items.length,
    'not enough money': !isEnough,
    'item dropped to 0': !isEnough && rows.some(isDropped),
    'floor applied':
      isLearning && parts.some((a) => a.share === floor && parts.some((b) => b.share > floor)),
    'nothing to learn from': unlocked.length > 0 && !isLearning,
    'held at hi': kept.some((row) => row.got === row.hi && row.hi > lowest(row)),
    'held at lo': kept.some((row) => row.got === lowest(row) && row.hi > lowest(row)),
    'units left over':
      total(rows.map(({ got }) => got)) >
      total(parts.map(({ exact }) => Math.floor(round6(exact)))),
    'proportion compared by the reference': isCompared,
  };
  return BRANCHES.filter((branch) => found[branch]);
}

interface Block {
  splits: number;
  faults: string[];
  counts: Map<Branch, number>;
}

function runBlock(block: number): Block {
  const random = seeded(SEED + block);
  const faults: string[] = [];
  const counts = new Map<Branch, number>();
  for (let i = 0; i < PER_BLOCK; i += 1) {
    const index = block * PER_BLOCK + i;
    const c = splitCase(random, index);
    const { items, totalMinor, p } = c;
    const result = splitBudget(items, totalMinor, p);
    const found = broken(c, result);
    const again = splitBudget(random.shuffle(items), totalMinor, p);
    if (JSON.stringify(again) !== JSON.stringify(result))
      found.push('another answer when shuffled');
    const args = p === undefined ? [items, totalMinor] : [items, totalMinor, p];
    found.push(...(REFERENCE.splitBudget?.(args, result) ?? ['not checked by the reference']));
    faults.push(...found.map((fault) => `split ${index}: ${fault}`));
    for (const branch of branchesOf(c, result)) counts.set(branch, (counts.get(branch) ?? 0) + 1);
  }
  return { splits: PER_BLOCK, faults, counts };
}

export function registerSplitTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  // Each block runs once, in its own test; the count over all blocks reads what they found.
  const done = new Map<number, Block>();
  const blockOf = (block: number): Block => {
    const found = done.get(block) ?? runBlock(block);
    done.set(block, found);
    return found;
  };

  describe('splitBudget', () => {
    registerCases(splitBudget, CASES, windowType);

    it.each(Array.from({ length: BLOCKS }, (_, block) => [block * PER_BLOCK, block] as const))(
      `keeps every promise in ${PER_BLOCK} generated splits, from number %i on`,
      (_, block) => {
        expect(blockOf(block).faults).toEqual([]);
      },
    );

    it(`goes through every branch in the ${SPLITS} generated splits`, () => {
      const blocks = Array.from({ length: BLOCKS }, (_, block) => blockOf(block));
      const counts = Object.fromEntries(
        BRANCHES.map((branch) => [branch, total(blocks.map((b) => b.counts.get(branch) ?? 0))]),
      );
      const splits = total(blocks.map((b) => b.splits));
      const faults = total(blocks.map((b) => b.faults.length));
      console.info(
        `splitBudget, seeds ${SEED} to ${SEED + BLOCKS - 1}: ${splits} splits, ` +
          `${faults} broken promises, ${JSON.stringify(counts)}`,
      );
      expect(splits).toBe(SPLITS);
      expect(BRANCHES.filter((branch) => counts[branch] === 0)).toEqual([]);
    });

    it('finds a broken promise when there is one', () => {
      const figures = { clicks: 0, leads: 0, customers: 0, spendMinor: 0 };
      const item = { dailyMinor: 100, minMinor: 50, maxMinor: 500, locked: false, ...figures };
      const items = [
        { ...item, id: 'a' },
        { ...item, id: 'b' },
        { ...item, id: 'c', locked: true },
      ];
      const faults = (totalMinor: number, a: number, b: number, c = 100) =>
        broken({ items, totalMinor }, [
          { id: 'a', dailyMinor: a },
          { id: 'b', dailyMinor: b },
          { id: 'c', dailyMinor: c },
        ]);
      expect(faults(300, 100, 100)).toEqual([]);
      expect(faults(150, 50, 0)).toEqual([]);
      expect(faults(300, 101, 100)).toHaveLength(2); // the total and the sum of the unlocked items
      expect(faults(300, 100, 99)).toHaveLength(1);
      expect(faults(300, 121, 79)).toHaveLength(2); // above hi, below lo
      expect(faults(250, 101, 49)).toHaveLength(1); // below the minimum, and not 0
      expect(faults(300, 100, 100, 99)).toHaveLength(1);
      expect(faults(300, 100.5, 99.5)).toHaveLength(2);
      expect(faults(100, 0, -0)).toHaveLength(1);
      const swapped = [...splitBudget(items, 300)].reverse();
      expect(broken({ items, totalMinor: 300 }, swapped)).toEqual(['ids or their order']);
    });

    it('never passes the largest total with the most items and thirds of a unit', () => {
      const digits = seeded(SEED);
      const items = Array.from({ length: 1000 }, (_, i) => ({
        id: `i${i}`,
        dailyMinor: 1_000_000_000,
        minMinor: 0,
        maxMinor: 1_000_000_000_000,
        locked: false,
        clicks: digits.size(9),
        leads: digits.below(1000) / 3,
        customers: digits.below(100) / 7,
        spendMinor: digits.size(9),
      }));
      for (const maxShift of [0, 0.2, 1]) {
        const p = { maxShift, customerWeight: 5, weight: 50, floor: 0.0001 };
        for (const totalMinor of [999_999_999_999, 1_000_000_000_000]) {
          const c = { items, totalMinor, p };
          expect(broken(c, splitBudget(items, totalMinor, p))).toEqual([]);
        }
      }
    });

    it('leaves out the larger ids first when the floor makes all shares even', () => {
      // From 20 items on the default floor of 0.05 is an even part or more, whatever the figures say.
      const random = seeded(SEED);
      for (const count of [20, 24, 25, 34]) {
        const items = Array.from({ length: count }, (_, i) => ({
          id: `c${10 + i}`,
          dailyMinor: 1000,
          minMinor: 500,
          maxMinor: 5000,
          locked: false,
          clicks: random.between(50, 900),
          leads: random.between(1, 40),
          customers: random.below(5),
          spendMinor: random.between(5000, 60000),
        }));
        for (let kept = 1; kept < count; kept += 1) {
          const wanted = items.map(({ id }, i) => ({ id, dailyMinor: i < kept ? 500 : 0 }));
          expect(splitBudget(items, 500 * kept)).toStrictEqual(wanted);
        }
      }
    });

    it('gives new objects and leaves the items and p as they are', () => {
      const p = { maxShift: 0.2, customerWeight: 5, weight: 50, floor: 0.05 };
      const { items } = splitCase(seeded(SEED), 100); // 200 items, in no order
      const before = structuredClone({ items, p });
      const first = splitBudget(items, 1_000_000_000_000, p);
      expect(first).toHaveLength(200);
      expect(splitBudget(items, 1_000_000_000_000)).toStrictEqual(first);
      for (const entry of first) entry.dailyMinor = -1;
      expect({ items, p }).toStrictEqual(before);
    });
  });
}
