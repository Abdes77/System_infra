// KP4 (step T17OS11; design part 17, section 9): what many do to the same orders at once. 100
// receipts are posted at the same moment on one order that cannot take them all; then receipts,
// reversals, closings, placings, line saves and the job run into each other on four orders. And what
// a placing and a posting cost: but for two statements an event, as many with 50 lines as with 5
// (KP2 times them, in `post-latency.slow.test.ts`; here they are counted, which no busy machine
// changes).
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { placeOrder } from '../../src/purchasing/orders.ts';
import { PURCHASING_RECALC_JOB, recalcOrders } from '../../src/purchasing/recalc.ts';
import { postReceipt } from '../../src/purchasing/receipts.ts';
import { testApp } from '../../src/testing.ts';
import { statementTexts } from '../support/statements.ts';
import {
  asOwner,
  expectConsistentOrders,
  leftIn,
  type Planted,
  type PurchasingWorkspace,
  plantOrders,
  plantReceipts,
  purchasingWorkspace,
  seeded,
  storedLines,
  storedOrder,
  storedReceipt,
  valuesOf,
} from './support.ts';

// The last hook ends the connections of the file's modules, so it has modules of its own.
vi.hoisted(() => vi.resetModules());

/** The deadlocks PostgreSQL broke in the database of the workspace since it counts. */
const deadlocks = () =>
  withConn('admin', 'tenant', async (c) => {
    const [row] = await c.query<{ n: string }>(
      `select deadlocks::text as n from pg_stat_database where datname = current_database()`,
    );
    return Number(row?.n);
  });

let w: PurchasingWorkspace;
let tenantId = '';
let deadlocksBefore = 0;
/** What the 100 came to, for the line the run prints. */
const came = { accepted: 0, refused: 0 };

beforeAll(async () => {
  deadlocksBefore = await deadlocks();
  w = await purchasingWorkspace();
  tenantId = w.ws.tenantId;
}, 120_000);
afterEach(async () => {
  await expectConsistentOrders(tenantId);
});
afterAll(async () => {
  await purgeTenant(tenantId);
  await closeConnections();
  // A backend hands in what it counted when it ends, so this is asked after all of them did. The
  // number is the whole database's: with every answer below as listed, one that is counted here
  // was another file's.
  const met = (await deadlocks()) - deadlocksBefore;
  vi.resetModules();
  process.stdout.write(
    `KP4: ${came.accepted} accepted, ${came.refused} refused, ${met} deadlocks\n`,
  );
  expect(
    met,
    'deadlocks in the whole test database while this file ran: with every case of this file green, ' +
      'another file that ran beside it caused them; run this file alone to see',
  ).toBe(0);
}, 60_000);

// ---------- calls ----------

interface Answer {
  status: number;
  data: unknown;
}
interface Issue {
  path: string;
  code: string;
  available?: string;
}
/** Calls a procedure as the admin, each call on a connection of the pool of its own. */
const call = (path: string, input: unknown): Promise<Answer> =>
  testApp().as(w.ws.members.admin.session, w.ws.host).call(path, input);
const issuesOf = ({ data }: Answer): Issue[] =>
  (data as { data?: { issues?: Issue[] } } | null)?.data?.issues ?? [];
/** An answer in one word: `200`, or the status and why. A deadlock would be a 500. */
function said(answer: Answer): string {
  if (answer.status === 200) return '200';
  const { code, data } = (answer.data ?? {}) as { code?: string; data?: { reason?: string } };
  const codes = [...new Set(issuesOf(answer).map((issue) => issue.code))].sort().join('+');
  return [answer.status, code, data?.reason ?? codes].filter(Boolean).join(' ');
}
const REFUSED = ['422 VALIDATION over_receipt', '422 VALIDATION order_not_open'];
const POSTED = '422 VALIDATION document_posted';

const post = (id: string) =>
  call('purchasing.receipts.post', { id, expectedVersion: 1, commandId: newId() });
const place = (id: string) => placeOrder(w.admin, { id, expectedVersion: 1, commandId: newId() });

/** Received, cancelled and open of each line of an order, by position. */
const counters = async (id: string) =>
  (await storedLines(tenantId, id)).map((line) =>
    [line.received_quantity, line.cancelled_quantity, line.open_quantity].map(Number),
  );
const only = <T>([one]: T[]): T => one as T;

/** The backends that wait for the backend $1, and those that wait for one of them. */
const BEHIND = `
  with recursive waits as (
    select pid, unnest(pg_blocking_pids(pid)) as by_pid from pg_stat_activity
  ), behind (pid) as (
    select pid from waits where by_pid = $1::int
    union
    select waits.pid from waits join behind on waits.by_pid = behind.pid
  )
  select count(*)::int as n from behind`;

/** Sends what `send` sends while the order is held, and lets go when `count` of it stand before it. */
async function meeting<T>(order: string, count: number, send: () => Promise<T>): Promise<T> {
  let sent: Promise<T> | undefined;
  await withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const held = await c.query<{ pid: number }>(
      `select pg_backend_pid() as pid from tenant.rt_purchase_order
        where tenant_id = $1::uuid and id = $2::uuid for update`,
      [tenantId, order],
    );
    const pid = Number(only(held).pid);
    // The other connection sees a transaction as it is now: `c` keeps what it read first.
    await withConn('admin', 'tenant', async (watch) => {
      sent = send();
      // Awaited below; until then a refusal is not one nobody handles.
      sent.catch(() => {});
      const until = performance.now() + 10_000;
      for (;;) {
        const { n } = only(await watch.query<{ n: number }>(BEHIND, [pid]));
        if (Number(n) >= count) return;
        if (performance.now() > until) throw new Error(`${n} stood before the order, not ${count}`);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    });
    await c.query('rollback');
  });
  return sent as Promise<T>;
}

// ---------- one order ----------

describe('100 receipts of one order at once, more than it can take', () => {
  const ORDERED_QTY = [40, 60, 90];

  it('never receive more than was ordered, and the accepted ones come to the same one after another', async () => {
    const random = seeded(17_104);
    const upTo = (n: number) => 1 + Math.floor(random() * n);
    const entity = (await w.addEntity()).id;
    const [order, second] = (await plantOrders(w, 2, ORDERED_QTY, { entity })) as [
      Planted,
      Planted,
    ];
    await place(order.id);
    await place(second.id);
    /** By the place of the line in the order: each receipt has one line to three, of 1 to 5 pieces. */
    const wanted = Array.from({ length: 100 }, () => {
      const some = ORDERED_QTY.map((_, line) => line).filter(() => random() < 0.7);
      return (some.length > 0 ? some : [upTo(3) - 1]).map((line) => ({ line, quantity: upTo(5) }));
    });
    for (const [line, ordered] of ORDERED_QTY.entries()) {
      const asked = wanted.flat().filter((one) => one.line === line);
      expect(asked.reduce((sum, { quantity }) => sum + quantity, 0)).toBeGreaterThan(ordered);
    }
    const draftsOf = ({ id, lines }: Planted, some: typeof wanted) =>
      plantReceipts(
        w,
        some.map((receipt) => ({
          order: id,
          lines: receipt.map(({ line, quantity }) => [lines[line] as string, quantity] as const),
        })),
      );
    const drafts = await draftsOf(order, wanted);

    // The order is held until several stand before it, so they do meet; then it is let go.
    const answers = await meeting(order.id, 5, () => Promise.all(drafts.map(({ id }) => post(id))));

    const refused = answers.filter(({ status }) => status !== 200);
    for (const answer of refused) expect(REFUSED, JSON.stringify(answer)).toContain(said(answer));
    came.accepted = answers.length - refused.length;
    came.refused = refused.length;
    expect(came.accepted).toBeGreaterThan(10);
    expect(came.refused).toBeGreaterThan(20);

    // What stands is what the accepted ones add up to, and never more than was ordered.
    const accepted = wanted.filter((_, i) => answers[i]?.status === 200);
    const received = ORDERED_QTY.map((_, line) =>
      accepted
        .flat()
        .filter((one) => one.line === line)
        .reduce((sum, { quantity }) => sum + quantity, 0),
    );
    const now = await counters(order.id);
    expect(now).toEqual(
      ORDERED_QTY.map((n, line) => [received[line], 0, n - (received[line] ?? 0)]),
    );
    for (const [, , open] of now) expect(open).toBeGreaterThanOrEqual(0);
    // Nobody was refused who still fits: nothing came back, so less was open afterwards than then.
    for (const [i, answer] of answers.entries()) {
      if (answer.status === 200) continue;
      const over = (wanted[i] ?? []).some(({ line, quantity }) => quantity > (now[line]?.[2] ?? 0));
      expect(over, JSON.stringify(answer)).toBe(true);
      expect((await storedReceipt(tenantId, (drafts[i] as Planted).id)).header).toMatchObject({
        status: 'draft',
        number: null,
        version: 1,
      });
    }

    // The numbers of the accepted ones, which are the order they were posted in.
    const posted = await asOwner(tenantId, (c) =>
      c.query<{ id: string; number: string }>(
        `select id, number from tenant.rt_purchase_receipt
          where tenant_id = $1::uuid and order_id = $2::uuid and number is not null order by number`,
        [tenantId, order.id],
      ),
    );
    expect(posted.map(({ number }) => number)).toEqual(
      accepted.map((_, i) => `GR-2026-${String(i + 1).padStart(6, '0')}`),
    );

    // The same receipts on the second order, one after another in that order: none is refused.
    const placeOf = new Map(drafts.map(({ id }, i) => [id, i]));
    const replay = await draftsOf(
      second,
      posted.map(({ id }) => wanted[placeOf.get(id) ?? -1] ?? []),
    );
    for (const { id } of replay) {
      await postReceipt(w.admin, { id, expectedVersion: 1, commandId: newId() });
    }
    expect(await counters(second.id)).toEqual(now);
    expect((await storedOrder(tenantId, second.id)).receipt_state).toBe(
      (await storedOrder(tenantId, order.id)).receipt_state,
    );
  }, 60_000);
});

// ---------- four orders ----------

describe('receipts, reversals, closings, placings, line saves and the job, all at once', () => {
  /** What the runner gives the job for a run asked for by the id of an order. */
  function asked(id: string): JobContext {
    const payload = { typeId: w.types.order.id, id };
    const event = {
      id: newId(),
      topic: `job.${PURCHASING_RECALC_JOB}`,
      payload,
      createdAt: new Date(),
    };
    return {
      job: PURCHASING_RECALC_JOB,
      tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: w.ws.db,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      event,
      idempotencyKey: `${PURCHASING_RECALC_JOB}:${event.id}`,
      commit: (change) => commitChange(w.ws.db, change),
    };
  }
  const versionOf = async (type: string, id: string) =>
    ((await w.admin.store.get(type, id)) as RecordRow).version;
  /**
   * Sends what a person sends again while the record changed since they read it, as the page does.
   * The job writes a draft a few times here, so this ends.
   */
  async function insist(send: () => Promise<Answer>): Promise<Answer> {
    for (let tries = 1; ; tries += 1) {
      const answer = await send();
      if (answer.status !== 409 || tries === 60) return answer;
    }
  }
  const tally = (answers: Answer[]) => {
    const counts: Record<string, number> = {};
    for (const answer of answers) counts[said(answer)] = (counts[said(answer)] ?? 0) + 1;
    return counts;
  };

  it('end without a deadlock, with counters of the receipts and totals of the lines', async () => {
    const { orderLine, order } = w.types;
    const entity = (await w.addEntity()).id;
    const placed = await plantOrders(w, 2, [60, 60, 60], { entity });
    for (const { id } of placed) await place(id);
    const random = seeded(17_105);
    const upTo = (n: number) => 1 + Math.floor(random() * n);
    /** Draft receipts, on the two placed orders in turn, of two lines each. */
    const receipts = (count: number) =>
      plantReceipts(
        w,
        Array.from({ length: count }, (_, i) => {
          const { id, lines } = placed[i % 2] as Planted;
          const skip = upTo(3) - 1;
          const some = lines.filter((_line, n) => n !== skip);
          return { order: id, lines: some.map((line) => [line, upTo(4)] as const) };
        }),
      );
    const standing = await receipts(20);
    for (const { id } of standing) {
      await postReceipt(w.admin, { id, expectedVersion: 1, commandId: newId() });
    }
    const coming = await receipts(40);
    /** 25 lines each: 15 are saved, 4 taken away, 6 left alone. */
    const drafts = await plantOrders(
      w,
      2,
      Array.from({ length: 25 }, () => 10),
      { entity },
    );

    /** A new quantity by line: every line gets one of its own, so the total tells which are in. */
    const saves = [...drafts.flatMap(({ lines }) => lines.slice(0, 15))].map((id, i) => ({
      id,
      quantity: 11 + i,
    }));
    const lateSaves = placed.flatMap(({ lines }) => [...lines, ...lines.slice(0, 2)]);
    expect(saves.length + lateSaves.length).toBe(40);
    const save = (id: string, quantity: number) =>
      insist(async () =>
        call('records.update', {
          typeId: orderLine.id,
          id,
          expectedVersion: await versionOf(orderLine.id, id),
          values: valuesOf(orderLine, { quantity }),
        }),
      );
    const add = (to: string, position: number) =>
      call('records.create', {
        typeId: orderLine.id,
        values: valuesOf(orderLine, {
          order: to,
          position,
          description: 'One more',
          quantity: 7,
          unit: 'C62',
          unit_price: { amount: 6000, currency: 'SEK' },
        }),
      });
    const remove = (id: string) =>
      insist(async () =>
        call('records.remove', {
          typeId: orderLine.id,
          id,
          expectedVersion: await versionOf(orderLine.id, id),
        }),
      );
    const four = [0, 1, 2, 3];
    const removals = drafts.flatMap(({ lines }) => lines.slice(15, 19));
    const lateRemovals = placed.map(({ lines }) => lines[2] as string);

    // A placing starts when the first save of its order is in and the last five have not been sent:
    // so both sides of it have something to do, however fast the machine is.
    const placing = drafts.map(({ id }, n) => {
      const mine = saves.slice(n * 15, n * 15 + 15);
      const first = mine.slice(0, 10).map((one) => save(one.id, one.quantity));
      const done = Promise.race(first).then(() =>
        insist(async () =>
          call('purchasing.orders.place', {
            id,
            expectedVersion: await versionOf(order.id, id),
            commandId: newId(),
          }),
        ),
      );
      const rest = Promise.race(first).then(() =>
        Promise.all(mine.slice(10).map((one) => save(one.id, one.quantity))),
      );
      return { done, saved: Promise.all([Promise.all(first), rest]).then((both) => both.flat()) };
    });
    const [p1, p2] = placed as [Planted, Planted];
    const closings = [
      { id: p1.id, lineIds: [p1.lines[0]] },
      { id: p2.id, lineIds: [p2.lines[0]] },
      { id: p1.id, lineIds: [p1.lines[1]] },
      { id: p2.id, lineIds: [p2.lines[1], p2.lines[2]] },
      { id: p1.id },
    ];
    const [
      placings,
      saved,
      savedLate,
      added,
      addedLate,
      removed,
      removedLate,
      arrived,
      back,
      closed,
    ] = await Promise.all([
      Promise.all(placing.map(({ done }) => done)),
      Promise.all(placing.map((one) => one.saved)).then((both) => both.flat()),
      Promise.all(lateSaves.map((id) => save(id, 1))),
      Promise.all(drafts.flatMap(({ id }) => four.map((n) => add(id, 100 + n)))),
      Promise.all(placed.map(({ id }) => add(id, 100))),
      Promise.all(removals.map(remove)),
      Promise.all(lateRemovals.map(remove)),
      Promise.all(coming.map(({ id }) => post(id))),
      Promise.all(
        standing.map(({ id }) => call('purchasing.receipts.reverse', { id, commandId: newId() })),
      ),
      Promise.all(
        closings.map((one) => call('purchasing.orders.close', { ...one, commandId: newId() })),
      ),
      // The job answers nothing: a run that fails is thrown here.
      Promise.all(
        [...drafts, ...placed].flatMap(({ id }) => four.map(() => recalcOrders(asked(id)))),
      ),
    ]);

    // What each kind may answer, and nothing else: no 500, which a deadlock would be.
    expect(tally(placings)).toEqual({ 200: 2 });
    expect(tally(back)).toEqual({ 200: 20 });
    expect(tally(closed)).toEqual({ 200: 5 });
    for (const answer of arrived) expect(['200', ...REFUSED]).toContain(said(answer));
    // On an order that was placed before, every write of a line is refused.
    expect(tally(savedLate)).toEqual({ [POSTED]: 10 });
    expect(tally(addedLate)).toEqual({ [POSTED]: 2 });
    expect(tally(removedLate)).toEqual({ [POSTED]: 2 });
    // On the others it depends on who was first.
    expect([saved.length, added.length, removed.length]).toEqual([30, 8, 8]);
    for (const answer of [...saved, ...added, ...removed]) {
      expect(['200', POSTED]).toContain(said(answer));
    }
    expect(tally(saved)['200']).toBeGreaterThanOrEqual(2);

    // Each order placed meanwhile holds exactly the writes that were accepted, and its total is that
    // of its lines: a write that slipped past the placing would show in either.
    for (const [n, { id, lines }] of drafts.entries()) {
      const quantities = new Map(lines.map((line) => [line, 10]));
      for (const [i, one] of saves.entries()) {
        if (saved[i]?.status === 200) quantities.set(one.id, one.quantity);
      }
      for (const [i, line] of removals.entries()) {
        if (removed[i]?.status === 200) quantities.delete(line);
      }
      for (const answer of added.slice(n * 4, n * 4 + 4)) {
        if (answer.status === 200) quantities.set((answer.data as { id: string }).id, 7);
      }
      const mine = [...quantities].filter(
        ([line]) => lines.includes(line) || !drafts.some((other) => other.lines.includes(line)),
      );
      const now = await storedLines(tenantId, id);
      expect(new Map(now.map((line) => [line.id, Number(line.quantity)]))).toEqual(new Map(mine));
      const total = mine.reduce((sum, [, quantity]) => sum + quantity * 6000, 0);
      expect(now.reduce((sum, line) => sum + Number(line.net_amount), 0)).toBe(total);
      const header = await storedOrder(tenantId, id);
      expect([header.status, Number(header.net_total)]).toEqual(['posted', total]);
      expect(await counters(id)).toEqual(now.map((line) => [0, 0, Number(line.quantity)]));
    }
    // The two placed before keep their lines and their total, and end as the closings left them.
    for (const { id, lines } of placed) {
      const now = await storedLines(tenantId, id);
      expect(now.map((line) => [line.id, Number(line.quantity)])).toEqual(
        lines.map((line) => [line, 60]),
      );
      expect(Number((await storedOrder(tenantId, id)).net_total)).toBe(3 * 60 * 6000);
    }
    expect((await storedOrder(tenantId, p1.id)).closed_at).not.toBeNull();
    // Taken out again by the 20 reversals: only the receipts posted in the run count.
    const counted = await asOwner(tenantId, (c) =>
      c.query<{ id: string }>(
        `select id from tenant.rt_purchase_receipt
          where tenant_id = $1::uuid and order_id = any($2::uuid[]) and status = 'posted'`,
        [tenantId, placed.map(({ id }) => id)],
      ),
    );
    expect(counted.map(({ id }) => id).sort()).toEqual(
      coming
        .filter((_, i) => arrived[i]?.status === 200)
        .map(({ id }) => id)
        .sort(),
    );
  }, 60_000);
});

// ---------- what it costs ----------

describe('the statements of a placing and of a posting', () => {
  /** The two statements the write path sends for each event of a change (`packages/db`). */
  const OUTBOX = /^\s*insert\s+into\s+tenant\.outbox(_v2)?\b/i;
  const POINTER = /^\s*insert\s+into\s+jobs\.due\b/i;
  const events = async () => ((await leftIn(tenantId)) as { events: number }).events;

  interface Cost {
    /** The rows the command left in the outbox. */
    events: number;
    outbox: number;
    pointers: number;
    /** The text of every other statement. */
    others: string[];
  }
  /** What `run` sends; nothing else writes in this workspace meanwhile. */
  async function costOf(run: () => Promise<unknown>): Promise<Cost> {
    const before = await events();
    const texts = await statementTexts(async () => {
      await run();
    });
    return {
      events: (await events()) - before,
      outbox: texts.filter((text) => OUTBOX.test(text)).length,
      pointers: texts.filter((text) => POINTER.test(text)).length,
      others: texts.filter((text) => !OUTBOX.test(text) && !POINTER.test(text)),
    };
  }
  /** The statements one of the two sent more often than the other, for the message of a failure. */
  function apart(few: string[], many: string[]): string {
    const times = (list: string[], text: string) => list.filter((one) => one === text).length;
    return [...new Set([...few, ...many])]
      .filter((text) => times(few, text) !== times(many, text))
      .map((text) => `${times(few, text)} and ${times(many, text)} times: ${text}`)
      .join('\n');
  }

  it('are two for each event, and all others as many with 50 lines as with 5', async () => {
    const entity = (await w.addEntity()).id;
    const cost = async (count: number) => {
      const quantities = Array.from({ length: count }, () => 10);
      const order = only(await plantOrders(w, 1, quantities, { entity }));
      const placing = await costOf(() => place(order.id));
      const receipt = only(
        await plantReceipts(w, [
          { order: order.id, lines: order.lines.map((line) => [line, 4] as const) },
        ]),
      );
      const posting = await costOf(() =>
        postReceipt(w.admin, { id: receipt.id, expectedVersion: 1, commandId: newId() }),
      );
      return { placing, posting };
    };
    // The first of a process also reads what is kept afterwards, and the first of a company makes
    // its counters.
    await cost(5);
    const few = await cost(5);
    const many = await cost(50);
    for (const command of ['placing', 'posting'] as const) {
      for (const [lines, spent] of [
        [5, few[command]],
        [50, many[command]],
      ] as const) {
        const { events, outbox, pointers } = spent;
        expect({ outbox, pointers }, `${command} of ${lines} lines`).toEqual({
          outbox: events,
          pointers: events,
        });
        // An event for each line at least: the counts above are of something.
        expect(events, `${command} of ${lines} lines`).toBeGreaterThan(lines);
        expect(spent.others.length).toBeGreaterThan(5);
      }
      const [a, b] = [few[command].others, many[command].others];
      expect(b.length, `${command}, with 5 and with 50 lines\n${apart(a, b)}`).toBe(a.length);
    }
  }, 30_000);
});
