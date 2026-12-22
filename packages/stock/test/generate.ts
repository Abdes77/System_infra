// The generated sequences of moves and reversals (spec Q16.7, KPI KV1): 5,000 from a seeded
// generator, the same on every call. Each has up to 3 warehouses and 3 products, starts that
// posting could reach (empty, positive, negative, now and then a quantity near QTY_LIMIT), and 1
// to 10 steps: moves of all five kinds with 1 to 6 lines, reversals of the move just before (about
// a quarter of the steps), of an earlier move, and of steps that cannot be reversed. Quantities are
// 0.000001 to 1,000,000 with 0 to 6 decimals, values and unit costs 0 to 10^9 minor units. About 2 %
// of the lines are out of range on purpose and as many lack a field, so every issue code appears.
// The generator follows the quantities it expects so issues mostly stay within stock, receipts
// bring negative stock to exactly 0, and reversals are sometimes refused. Only `import type`:
// plain `node` loads this file in `autobuild/checks/t16v-generated.mjs`.
import type { MoveKind, PlanInput, PlanLine, StockState } from '../src/index.ts';
import type { GenSequence, GenStep } from './sequence.ts';

export const GENERATED_COUNT = 5000;
export const GENERATED_SEED = 160705;

const U = 1_000_000n; // one unit of quantity
const QTY_LIMIT = 10n ** 15n;
const MAX = 9_007_199_254_740_991n;
const KINDS: readonly MoveKind[] = ['receipt', 'issue', 'transfer', 'adjustment', 'count'];
const WAREHOUSES = ['A', 'B', 'C'];
/** `null` where the type says absent: the plan treats both as absent. */
const ABSENT = null as unknown as undefined;
const PRODUCTS = ['p', 'q', 'r'];

/** mulberry32: a 32-bit seeded generator returning numbers in [0, 1) (as packages/tax/test/calc-generate.ts). */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Half away from zero of n / d, d > 0 (the generator's own, to give start states their rate). */
function roundHalf(n: bigint, d: bigint): bigint {
  const q = n / d;
  const r = n - q * d;
  const twice = r < 0n ? -2n * r : 2n * r;
  if (twice >= d) return n < 0n ? q - 1n : q + 1n;
  return q;
}

/** What the generator expects of a key: its quantity and whether it has a rate. */
interface Guess {
  qty: bigint;
  rated: boolean;
}

export function generateSequences(): GenSequence[] {
  const random = mulberry32(GENERATED_SEED);
  const chance = (p: number): boolean => random() < p;
  const below = (count: number): number => Math.floor(random() * count);
  const pick = <T>(list: readonly T[]): T => list[below(list.length)] as T;
  /** A whole number with at most `count` digits. */
  const digits = (count: number): bigint => {
    let s = '0';
    for (let i = 0; i < count; i += 1) s += String(below(10));
    return BigInt(s);
  };
  /** A quantity from 0.000001 to 1,000,000 with 0 to 6 decimals, spread over the magnitudes. */
  const quantity = (): bigint => {
    if (chance(0.01)) return 1_000_000n * U;
    const decimals = below(7);
    const whole = digits(below(7));
    const part = digits(decimals) * 10n ** BigInt(6 - decimals);
    const q = whole * U + part;
    return q > 0n ? q : 10n ** BigInt(6 - decimals);
  };
  /** A value or unit cost from 0 to 10^9 minor units. */
  const money = (): bigint => (chance(0.01) ? 1_000_000_000n : digits(below(10)));
  /** A quantity from 0.000001 to `q` (q > 0). */
  const upTo = (q: bigint): bigint => {
    const f = BigInt(Math.floor(random() * 1_000_000));
    const x = (q * f) / 1_000_000n;
    return x > 0n ? x : 1n;
  };
  const rateOf = (v: bigint, q: bigint): bigint => roundHalf(v * 10n ** 18n, q);

  function startState(): StockState {
    const r = random();
    if (r < 0.03) {
      // near QTY_LIMIT: a receipt of more than a few units leaves the bounds
      const qty = QTY_LIMIT - BigInt(1 + below(1000)) * U;
      const value = money();
      return { qty, value, rate: rateOf(value, qty) };
    }
    if (r < 0.3) {
      return { qty: 0n, value: 0n, rate: chance(0.5) ? null : rateOf(money() + 1n, quantity()) };
    }
    if (r < 0.75) {
      const qty = quantity();
      const value = money();
      return { qty, value, rate: rateOf(value, qty) };
    }
    // negative: issued beyond stock at its rate, or later moved by a receipt of another value
    const qty = -quantity();
    if (chance(0.2)) return { qty, value: chance(0.5) ? 0n : -money(), rate: null };
    const rate = rateOf(money() + 1n, quantity());
    const value = chance(0.8) ? -roundHalf(-qty * rate, 10n ** 18n) : money();
    return { qty, value, rate };
  }

  const sequences: GenSequence[] = [];
  for (let n = 0; n < GENERATED_COUNT; n += 1) {
    const warehouses = WAREHOUSES.slice(0, 1 + below(3));
    const products = PRODUCTS.slice(0, 1 + below(3));
    const allow: Record<string, boolean> = {};
    for (const w of warehouses) {
      const r = random();
      if (r < 0.4) allow[w] = true;
      else if (r < 0.7) allow[w] = false;
    }
    const fallback: Record<string, bigint | null> = {};
    for (const p of products) {
      const r = random();
      if (r < 0.35) fallback[p] = rateOf(money() + 1n, U);
      else if (r < 0.55) fallback[p] = null;
    }
    const start: Record<string, StockState> = {};
    const guess = new Map<string, Guess>();
    for (const w of warehouses) {
      for (const p of products) {
        if (chance(0.35)) continue;
        const s = startState();
        start[`${w}|${p}`] = s;
        guess.set(`${w}|${p}`, { qty: s.qty, rated: s.rate !== null });
      }
    }
    const read = (key: string): Guess => guess.get(key) ?? { qty: 0n, rated: false };

    const steps: GenStep[] = [];
    // per move step: whether it is expected to pass, its quantity changes and its allowNegative
    const done = new Map<
      number,
      { changes: Map<string, bigint>; allow: Record<string, boolean> }
    >();
    const reversed = new Set<number>();
    const stepCount = 1 + below(10);
    for (let i = 0; i < stepCount; i += 1) {
      const r = random();
      let of = -1;
      if (i > 0 && r < 0.27) of = i - 1;
      else if (i > 1 && r < 0.37) of = below(i - 1);
      else if (i > 0 && r < 0.39) of = chance(0.5) ? i + below(3) : below(i);
      if (of >= 0) {
        steps.push({ op: 'reverse', of });
        const m = done.get(of);
        if (m && of < i && !reversed.has(of)) {
          let refused = false;
          for (const [k, dq] of m.changes) {
            const w = k.split('|')[0] as string;
            if (-dq < 0n && read(k).qty - dq < 0n && !(m.allow[w] ?? false)) refused = true;
          }
          if (!refused) {
            reversed.add(of);
            for (const [k, dq] of m.changes) guess.set(k, { ...read(k), qty: read(k).qty - dq });
          }
        }
        continue;
      }

      const kind = pick(KINDS);
      const warehouse = pick(warehouses);
      const moveAllow: Record<string, boolean> = chance(0.1)
        ? { ...allow, [warehouse]: chance(0.5) }
        : allow;
      const move: Omit<PlanInput, 'balances'> = {
        kind,
        warehouse,
        lines: [],
        allowNegative: moveAllow,
        fallbackRate: fallback,
      };
      let fails = false;
      if (kind === 'transfer') {
        const t = random();
        if (t < 0.03) {
          if (chance(0.5)) move.toWarehouse = '';
          fails = true;
        } else if (t < 0.06) {
          move.toWarehouse = warehouse;
          fails = true;
        } else {
          const others = WAREHOUSES.filter((w) => w !== warehouse);
          const known = others.filter((w) => warehouses.includes(w));
          move.toWarehouse = known.length > 0 && chance(0.8) ? pick(known) : pick(others);
        }
      }
      const changes = new Map<string, bigint>();
      const moved = new Map<string, Guess>();
      const at = (key: string): Guess => moved.get(key) ?? read(key);
      const change = (key: string, dq: bigint, rates: boolean): void => {
        const g = at(key);
        moved.set(key, { qty: g.qty + dq, rated: g.rated || rates });
        changes.set(key, (changes.get(key) ?? 0n) + dq);
      };
      const lines: PlanLine[] = [];
      const lineCount = 1 + below(6);
      for (let l = 0; l < lineCount; l += 1) {
        // goods going out mostly come from a product the warehouse has
        const stocked = products.filter((p) => at(`${warehouse}|${p}`).qty > 0n);
        const outgoing = kind === 'issue' || kind === 'transfer';
        const product =
          outgoing && stocked.length > 0 && chance(0.75) ? pick(stocked) : pick(products);
        const key = `${warehouse}|${product}`;
        const g = at(key);
        const line: PlanLine = { key: `l${l + 1}`, product };
        const allowed = moveAllow[warehouse] ?? false;
        const hasCost = (fallback[product] ?? null) !== null || g.rated;
        /** The quantity going out of the key, mostly within the expected stock. */
        const outQty = (): bigint => {
          const t = random();
          if (g.qty > 0n && t < 0.15) return g.qty;
          if (g.qty > 0n && t < 0.8) return upTo(g.qty);
          return quantity();
        };
        const outFails = (q: bigint): boolean => (q > g.qty && !allowed) || (q > g.qty && !hasCost);
        const cost = (): void => {
          const t = random();
          if (t < 0.45) line.unitCost = money();
          else if (t < 0.55) line.unitCost = null;
        };
        const fault = random();
        if (fault < 0.02) {
          // a field missing or not positive: the input issue codes of each kind
          fails = true;
          const t = random();
          if (kind === 'count') {
            if (t < 0.5) line.unitCost = money();
            if (chance(0.5)) line.counted = ABSENT;
          } else if (kind === 'receipt' && t < 0.4) {
            line.qty = quantity();
            if (chance(0.5)) line.value = ABSENT;
          } else if (kind === 'adjustment' && t < 0.5) {
            line.qty = 0n;
          } else if (kind !== 'adjustment' && t < 0.7) {
            line.qty = chance(0.5) ? 0n : -quantity();
          } else if (chance(0.5)) {
            line.qty = ABSENT;
          }
        } else if (fault < 0.04) {
          // out of range on purpose
          fails = true;
          const big = QTY_LIMIT + digits(below(4));
          if (kind === 'count') {
            if (chance(0.5)) line.counted = chance(0.5) ? -1n : big;
            else {
              line.counted = quantity();
              line.unitCost = chance(0.5) ? -1n - money() : MAX + 1n;
            }
          } else if (kind === 'adjustment') {
            if (chance(0.5)) line.qty = chance(0.5) ? big : -big;
            else {
              line.qty = quantity();
              line.unitCost = chance(0.5) ? -1n : MAX + 1n + money();
            }
          } else {
            line.qty = chance(0.3) || kind !== 'receipt' ? big : quantity();
            if (kind === 'receipt')
              line.value = line.qty === big ? money() : chance(0.5) ? -1n - money() : MAX + 1n;
          }
        } else if (kind === 'receipt') {
          const q = g.qty < 0n && chance(0.3) ? -g.qty : quantity();
          line.qty = q;
          line.value = chance(0.05) ? 0n : money();
          if (g.qty + q >= QTY_LIMIT) fails = true;
          change(key, q, true);
        } else if (kind === 'issue' || kind === 'transfer') {
          const q = outQty();
          line.qty = q;
          if (outFails(q)) fails = true;
          change(key, -q, false);
          if (kind === 'transfer' && move.toWarehouse)
            change(`${move.toWarehouse}|${product}`, q, true);
        } else if (kind === 'adjustment') {
          cost();
          if (chance(0.5)) {
            const q = quantity();
            line.qty = q;
            if (!hasCost && !(line.unitCost !== null && line.unitCost !== undefined)) fails = true;
            change(key, q, true);
          } else {
            const q = outQty();
            line.qty = -q;
            if (outFails(q)) fails = true;
            change(key, -q, false);
          }
        } else {
          cost();
          const t = random();
          const counted =
            t < 0.15 && g.qty >= 0n
              ? g.qty
              : t < 0.3
                ? 0n
                : t < 0.6 && g.qty > 0n
                  ? upTo(g.qty)
                  : quantity();
          line.counted = counted;
          const delta = counted - g.qty;
          if (delta > 0n && !hasCost && !(line.unitCost !== null && line.unitCost !== undefined))
            fails = true;
          if (delta < 0n && outFails(-delta)) fails = true;
          change(key, delta, delta > 0n);
        }
        lines.push(line);
      }
      move.lines = lines;
      steps.push({ op: 'move', move });
      if (!fails) {
        for (const [k, g] of moved) guess.set(k, g);
        done.set(i, { changes, allow: moveAllow });
      }
    }
    sequences.push({ start, steps });
  }
  return sequences;
}
