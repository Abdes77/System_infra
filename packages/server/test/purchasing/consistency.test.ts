// KP3 (step T17OS11; design part 17, section 9): the counters of orders are what their receipts say.
// First, that every test file of this folder asks it after each of its cases. Then a seeded run of
// 300 steps over five orders, compared after every step with a model of its own: what a line has
// received is the sum of the accepted receipts that were not reversed, worked out here from the steps
// and never with `rules.ts`. The whole run is decided before the first step reaches the product.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cancelOrder, closeOrder, placeOrder } from '../../src/purchasing/orders.ts';
import { postReceipt, reverseReceipt } from '../../src/purchasing/receipts.ts';
import { errorOf } from '../invoicing/support.ts';
import {
  asOwner,
  expectConsistentOrders,
  type Planted,
  type PurchasingWorkspace,
  plantOrders,
  plantReceipts,
  purchasingWorkspace,
  seeded,
} from './support.ts';

let w: PurchasingWorkspace;
let tenantId = '';
beforeAll(async () => {
  w = await purchasingWorkspace();
  tenantId = w.ws.tenantId;
}, 120_000);
afterEach(async () => {
  await expectConsistentOrders(tenantId);
});
afterAll(async () => {
  await purgeTenant(tenantId);
}, 60_000);

// ---------- every file asks it ----------

/**
 * The files that write no order through the product, by name: the rules without a database, the
 * reading of the configuration, and the test of the check itself, which makes wrong counters on
 * purpose. No other file is left out.
 */
const EXEMPT = ['context.test.ts', 'rules.test.ts', 'stock-hooks.test.ts', 'support.test.ts'];

/** Whether a hook `afterEach` at the top level of a test file calls `expectConsistentOrders`. */
function asksAfterEach(source: string): boolean {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  return [...text.matchAll(/^afterEach\(/gm)].some(({ index }) => {
    let depth = 0;
    for (let at = text.indexOf('(', index); at < text.length; at += 1) {
      if (text[at] === '(') depth += 1;
      if (text[at] === ')') depth -= 1;
      if (depth === 0) return /\bexpectConsistentOrders\(/.test(text.slice(index, at));
    }
    return false;
  });
}

describe('the test files of this folder', () => {
  const files = readdirSync(import.meta.dirname).filter((file) => file.endsWith('.test.ts'));

  it('each compare the counters after every case, but for the four named', () => {
    const silent = files
      .filter((file) => !EXEMPT.includes(file))
      .filter((file) => !asksAfterEach(readFileSync(join(import.meta.dirname, file), 'utf8')));
    expect(silent, 'call expectConsistentOrders in an afterEach of these files').toEqual([]);
    // A name that stands for no file any more would leave out a new one that takes it.
    expect(files).toEqual(expect.arrayContaining(EXEMPT));
    expect(files.length).toBeGreaterThan(EXEMPT.length);
  });

  it('are searched for the call in the hook, not for the word', () => {
    const hook = (body: string) => `afterEach(async () => {\n  ${body}\n});\n`;
    const call = 'await expectConsistentOrders(id);';
    expect(asksAfterEach(hook(`for (const id of ids) ${call}`))).toBe(true);
    expect(asksAfterEach(`${hook('clean();')}${hook(call)}`)).toBe(true);
    for (const text of [
      '',
      `import { expectConsistentOrders } from './support.ts';\n${hook('clean();')}`,
      hook(`// ${call}`),
      hook(`/* ${call} */ clean();`),
      `${hook('clean();')}it('x', async () => {\n  ${call}\n});`,
      hook(call).replace('afterEach', 'afterAll'),
    ]) {
      expect(asksAfterEach(text), text).toBe(false);
    }
  });
});

// ---------- the model ----------

/** Quantities are counted in halves of a piece, so every sum here is a whole number. */
type Halves = number;
interface ModelLine {
  ordered: Halves;
  /** What closings and cancellings took off, and what came back after the order had ended. */
  cancelled: Halves;
}
interface ModelOrder {
  cancelled: boolean;
  /** Closed: nothing is received on it any more. */
  ended: boolean;
  lines: ModelLine[];
}
interface ModelReceipt {
  order: number;
  lines: { line: number; quantity: Halves }[];
  state: 'draft' | 'posted' | 'reversed';
}
type Step =
  | { act: 'post'; receipt: number }
  | { act: 'reverse'; receipt: number }
  | { act: 'close'; order: number; line: number | null }
  | { act: 'cancel'; order: number };

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

class Model {
  readonly orders: ModelOrder[];
  readonly receipts: ModelReceipt[] = [];
  constructor(ordered: Halves[][]) {
    this.orders = ordered.map((lines) => ({
      cancelled: false,
      ended: false,
      lines: lines.map((quantity) => ({ ordered: quantity, cancelled: 0 })),
    }));
  }
  order(at: number): ModelOrder {
    return this.orders[at] as ModelOrder;
  }
  receipt(at: number): ModelReceipt {
    return this.receipts[at] as ModelReceipt;
  }
  received(order: number, line: number): Halves {
    const counted = this.receipts.filter((r) => r.state === 'posted' && r.order === order);
    return sum(
      counted.flatMap((r) => r.lines.filter((l) => l.line === line)).map((l) => l.quantity),
    );
  }
  open(order: number, line: number): Halves {
    const { ordered, cancelled } = this.order(order).lines[line] as ModelLine;
    return ordered - cancelled - this.received(order, line);
  }
  private allOf(order: number): number[] {
    return this.order(order).lines.map((_, line) => line);
  }

  /** Carries the step out and answers nothing, or answers why it is refused and changes nothing. */
  play(step: Step): string[] {
    if (step.act === 'post') return this.post(this.receipt(step.receipt));
    if (step.act === 'reverse') return this.reverse(this.receipt(step.receipt));
    const order = this.order(step.order);
    if (order.cancelled) return ['not_placed'];
    const all = this.allOf(step.order);
    if (step.act === 'cancel' && all.some((line) => this.received(step.order, line) > 0)) {
      return ['has_receipts'];
    }
    const named = step.act === 'close' && step.line !== null ? [step.line] : all;
    for (const line of named) {
      (order.lines[line] as ModelLine).cancelled += this.open(step.order, line);
    }
    if (step.act === 'cancel') order.cancelled = true;
    if (all.every((line) => this.open(step.order, line) === 0)) order.ended = true;
    return [];
  }
  private post(receipt: ModelReceipt): string[] {
    const { cancelled, ended } = this.order(receipt.order);
    if (cancelled || ended) return ['order_not_open'];
    const over = receipt.lines.filter(
      ({ line, quantity }) => quantity > this.open(receipt.order, line),
    );
    if (over.length > 0) {
      return over.map(({ line }) => `over_receipt ${line} ${this.open(receipt.order, line) / 2}`);
    }
    receipt.state = 'posted';
    return [];
  }
  private reverse(receipt: ModelReceipt): string[] {
    if (receipt.state === 'draft') return ['not_posted'];
    if (receipt.state === 'reversed') return ['already_reversed'];
    receipt.state = 'reversed';
    const order = this.order(receipt.order);
    if (order.ended) {
      for (const { line, quantity } of receipt.lines) {
        (order.lines[line] as ModelLine).cancelled += quantity;
      }
    }
    return [];
  }

  /** Every order as the product should have stored it; quantities in pieces. */
  states(): OrderState[] {
    return this.orders.map((order, at) => {
      const lines = this.allOf(at).map((line) => {
        const { cancelled, ordered } = order.lines[line] as ModelLine;
        return { received: this.received(at, line), cancelled, ordered };
      });
      const none = lines.every(({ received }) => received === 0);
      const full = lines.every(
        ({ received, cancelled, ordered }) => received + cancelled >= ordered,
      );
      return {
        status: order.cancelled ? 'reversed' : 'posted',
        ended: order.ended,
        receiptState: none ? 'none' : full ? 'full' : 'partial',
        lines: lines.map(({ received, cancelled, ordered }) =>
          [received, cancelled, ordered - cancelled - received].map((n) => n / 2),
        ),
      };
    });
  }
}

interface OrderState {
  status: string;
  ended: boolean;
  receiptState: string;
  /** Received, cancelled and open of each line, by position. */
  lines: number[][];
}
interface Planned {
  step: Step;
  /** Why it is refused, sorted; none when it is carried out. */
  refused: string[];
  after: OrderState[];
}

const STEPS = 300;
const ORDERS = 5;

/** The run: the steps, what each comes to and what stands after it, all of it from the seed. */
function plan(seed: number): { ordered: Halves[][]; model: Model; steps: Planned[] } {
  const random = seeded(seed);
  const upTo = (n: number) => 1 + Math.floor(random() * n);
  const pick = <T>(from: readonly T[]): T => from[upTo(from.length) - 1] as T;
  // One order of each length from one line to four, and one more; 20 to 80 pieces a line.
  const ordered = Array.from({ length: ORDERS }, (_, i) =>
    Array.from({ length: (i % 4) + 1 }, () => 40 + upTo(120)),
  );
  const model = new Model(ordered);
  const orders = ordered.map((_, i) => i);

  /**
   * A new receipt; one in eight, and any on an order with nothing open, is too large on a line, one in
   * twenty-five on every line it has.
   */
  const receive = (): Step => {
    const live = orders.filter((o) => !model.order(o).cancelled && !model.order(o).ended);
    const order = live.length > 0 && random() < 0.95 ? pick(live) : pick(orders);
    const all = model.order(order).lines.map((_, line) => line);
    const some = all.filter(() => random() < 0.6);
    const lines = (some.length > 0 ? some : [pick(all)])
      .filter((line) => model.open(order, line) > 0)
      .map((line) => ({ line, quantity: upTo(Math.min(12, model.open(order, line))) }));
    if (lines.length === 0) lines.push({ line: pick(all), quantity: 0 });
    const last = lines.at(-1) as { line: number; quantity: Halves };
    const large = random();
    for (const one of large < 0.04 ? lines : [last]) {
      if (last.quantity === 0 || large < 0.12) {
        one.quantity = model.open(order, one.line) + upTo(6);
      }
    }
    model.receipts.push({ order, lines, state: 'draft' });
    return { act: 'post', receipt: model.receipts.length - 1 };
  };
  const next = (): Step => {
    const what = random();
    if (what < 0.62 || model.receipts.length === 0) return receive();
    if (what < 0.9) {
      const all = model.receipts.map((_, i) => i);
      const posted = all.filter((i) => model.receipt(i).state === 'posted');
      return { act: 'reverse', receipt: pick(posted.length > 0 && random() < 0.85 ? posted : all) };
    }
    const order = pick(orders);
    if (what < 0.96) {
      return { act: 'close', order, line: upTo(model.order(order).lines.length) - 1 };
    }
    return what < 0.97 ? { act: 'close', order, line: null } : { act: 'cancel', order };
  };
  const steps = Array.from({ length: STEPS }, (): Planned => {
    const step = next();
    return { step, refused: model.play(step).sort(), after: model.states() };
  });
  return { ordered, model, steps };
}

// ---------- the run ----------

/** The orders as they are stored, in the order of `ids`. */
async function stored(ids: string[]): Promise<OrderState[]> {
  const rows = await w.ws.db.read((tx) =>
    tx.query<{ id: string; state: OrderState }>(
      `select o.id, jsonb_build_object(
                'status', o.status, 'ended', o.closed_at is not null,
                'receiptState', o.receipt_state,
                'lines', (select jsonb_agg(jsonb_build_array(l.received_quantity,
                                   l.cancelled_quantity, l.open_quantity) order by l.position)
                            from tenant.rt_purchase_order_line l
                           where l.tenant_id = o.tenant_id and l.order_id = o.id)) as state
         from tenant.rt_purchase_order o
        where o.tenant_id = $1::uuid and o.id = any($2::uuid[])`,
      [tenantId, ids],
    ),
  );
  const byId = new Map(rows.map((row) => [row.id, row.state]));
  return ids.map((id) => byId.get(id) as OrderState);
}

describe('300 steps over five orders, by a seed', () => {
  it('leave after every step what the accepted steps add up to', async () => {
    // Seed 8 is the first one, counted from 1, of which everything asked of the run below holds.
    const { ordered, model, steps } = plan(8);
    // The run meets every kind of step, carried out and refused; else it would prove little.
    const count = (act: Step['act'], refused: string | null) =>
      steps.filter(
        (one) =>
          one.step.act === act &&
          (refused === null ? one.refused.length === 0 : one.refused[0]?.startsWith(refused)),
      ).length;
    expect(count('post', null)).toBeGreaterThan(80);
    expect(count('post', 'over_receipt')).toBeGreaterThan(15);
    expect(count('post', 'order_not_open')).toBeGreaterThan(0);
    expect(count('reverse', null)).toBeGreaterThan(40);
    expect(count('reverse', 'already_reversed')).toBeGreaterThan(0);
    expect(count('close', null)).toBeGreaterThan(10);
    expect(count('cancel', null)).toBeGreaterThan(0);
    expect(count('cancel', 'has_receipts')).toBeGreaterThan(0);
    const large = steps.filter(({ refused }) => refused.length > 1);
    expect(large.length, 'receipts too large on two lines or more').toBeGreaterThan(3);
    /** The orders a step changes, by their place. */
    const changed = steps.map(({ after }, n) => {
      const before = steps[n - 1]?.after ?? new Model(ordered).states();
      return after.flatMap((order, at) => (isDeepStrictEqual(order, before[at]) ? [] : [at]));
    });
    const late = steps.filter(
      ({ step, after }, n) =>
        step.act === 'reverse' && changed[n]?.some((at) => after[at]?.ended === true),
    );
    expect(late.length, 'reversals on an order that has ended').toBeGreaterThan(5);
    // It goes on to the end: most steps of every fifty change something, and an order is left open.
    for (let from = 0; from < steps.length; from += 50) {
      const some = changed.slice(from, from + 50).filter((orders) => orders.length > 0);
      expect(some.length, `the 50 steps after ${from}`).toBeGreaterThanOrEqual(30);
    }
    expect(steps.at(-1)?.after.some(({ status, ended }) => status === 'posted' && !ended)).toBe(
      true,
    );

    const orders: Planted[] = [];
    for (const lines of ordered) {
      const [made] = await plantOrders(
        w,
        1,
        lines.map((n) => n / 2),
      );
      orders.push(made as Planted);
    }
    for (const { id } of orders) {
      await placeOrder(w.admin, { id, commandId: newId(), expectedVersion: 1 });
    }
    const orderAt = (at: number) => orders[at] as Planted;
    // Every receipt of the run waits as a draft: a draft counts nothing.
    const receipts = await plantReceipts(
      w,
      model.receipts.map(({ order, lines }) => ({
        order: orderAt(order).id,
        lines: lines.map(
          ({ line, quantity }) => [orderAt(order).lines[line] as string, quantity / 2] as const,
        ),
      })),
    );
    const receiptAt = (at: number) => receipts[at] as Planted;
    const carryOut = (step: Step): Promise<unknown> => {
      const commandId = newId();
      if (step.act === 'post') {
        const { id } = receiptAt(step.receipt);
        return postReceipt(w.admin, { id, commandId, expectedVersion: 1 });
      }
      if (step.act === 'reverse') {
        return reverseReceipt(w.admin, { id: receiptAt(step.receipt).id, commandId });
      }
      const { id, lines } = orderAt(step.order);
      if (step.act === 'cancel') return cancelOrder(w.admin, { id, commandId });
      const lineIds = step.line === null ? {} : { lineIds: [lines[step.line] as string] };
      return closeOrder(w.admin, { id, commandId, ...lineIds });
    };
    /** Why a step was refused, in the words of the model: a line by its place in the order. */
    const reasons = (step: Step, error: unknown): string[] => {
      if (error === 'no error was thrown') return [];
      if (!(error instanceof ValidationError)) throw error;
      return error.issues
        .map((issue) => {
          const { path, code, available } = issue as { available?: string } & typeof issue;
          if (code !== 'over_receipt' || step.act !== 'post') return code;
          const at = receiptAt(step.receipt).lines.indexOf(path.split('.')[1] ?? '');
          return `${code} ${model.receipt(step.receipt).lines[at]?.line} ${available}`;
        })
        .sort();
    };

    const ids = orders.map(({ id }) => id);
    for (const [n, { step, refused, after }] of steps.entries()) {
      const said = reasons(step, await errorOf(() => carryOut(step)));
      const label = `step ${n + 1} ${JSON.stringify(step)}`;
      expect(said, label).toEqual(refused);
      expect(await stored(ids), label).toEqual(after);
    }
    const states = await asOwner(tenantId, (c) =>
      c.query<{ id: string; status: string }>(
        'select id, status from tenant.rt_purchase_receipt where tenant_id = $1::uuid',
        [tenantId],
      ),
    );
    expect(new Map(states.map(({ id, status }) => [id, status]))).toEqual(
      new Map(receipts.map(({ id }, i) => [id, model.receipt(i).state])),
    );
    process.stdout.write(`KP3: 0 differences over ${steps.length} steps\n`);
  }, 120_000);

  it('are compared with what is stored: a counter that is wrong by a half shows', async () => {
    const [order] = await plantOrders(w, 1, [10, 4]);
    const { id, lines } = order as Planted;
    await placeOrder(w.admin, { id, commandId: newId(), expectedVersion: 1 });
    const right = new Model([[20, 8]]).states();
    expect(await stored([id])).toEqual(right);
    const move = (by: number) =>
      asOwner(
        tenantId,
        (c) =>
          c.query(
            `update tenant.rt_purchase_order_line set open_quantity = open_quantity + $2::numeric
              where tenant_id = $1::uuid and id = $3::uuid`,
            [tenantId, String(by), lines[1]],
          ),
        true,
      );
    await move(0.5);
    expect(await stored([id])).not.toEqual(right);
    await move(-0.5);
    expect(await stored([id])).toEqual(right);
  });
});
