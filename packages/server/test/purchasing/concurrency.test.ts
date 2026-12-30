// KP4 (step T17OS11; design part 17, section 9): what many do to the same orders at once. 100
// receipts are posted at the same moment on one order that cannot take them all; then receipts,
// reversals, closings, placings, line saves and the job run into each other on four orders. And what
// a placing and a posting cost: but for two statements an event, as many with 50 lines as with 5
// (KP2 times them, in `post-latency.slow.test.ts`; here they are counted, which no busy machine
// changes).
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { placeOrder } from '../../src/purchasing/orders.ts';
import { PURCHASING_RECALC_JOB } from '../../src/purchasing/recalc.ts';
import { postReceipt } from '../../src/purchasing/receipts.ts';
import { testApp } from '../../src/testing.ts';
import { type DriverWatch, watchDriver } from '../support/driver-watch.ts';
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
  recalcAsJob,
  seeded,
  storedLines,
  storedOrder,
  storedReceipt,
  valuesOf,
} from './support.ts';

// The last hook ends the connections of the file's modules, so it has modules of its own.
vi.hoisted(() => vi.resetModules());

/** `deadlock_detected`: what the server ends one of the two with. */
const DEADLOCK = '40P01';
/** The deadlocks of the whole test database since it counts, those of other files too. */
const deadlocksOfAll = () =>
  withConn('admin', 'tenant', async (c) => {
    const [row] = await c.query<{ n: string }>(
      `select deadlocks::text as n from pg_stat_database where datname = current_database()`,
    );
    return Number(row?.n);
  });

let w: PurchasingWorkspace;
let tenantId = '';
let deadlocksBefore = 0;
/** What the server answered on the connections of this process while the file runs. */
let watch: DriverWatch;
/** The deadlocks of this file. A hook takes them out of `watch.met`, so each turns only its own case red. */
let deadlocks = 0;
const takeDeadlocks = (): string[] => {
  const met = watch.met.splice(0);
  deadlocks += met.length;
  return met;
};
/** What the 100 came to, for the line the run prints. */
const came = { accepted: 0, refused: 0 };

beforeAll(async () => {
  watch = watchDriver(DEADLOCK);
  deadlocksBefore = await deadlocksOfAll();
  w = await purchasingWorkspace();
  tenantId = w.ws.tenantId;
}, 120_000);
afterEach(async () => {
  expect(takeDeadlocks(), 'statements of this case that ended in a deadlock').toEqual([]);
  await expectConsistentOrders(tenantId);
});
afterAll(async () => {
  let ofAll: number;
  try {
    await purgeTenant(tenantId);
    await closeConnections();
    ofAll = (await deadlocksOfAll()) - deadlocksBefore;
  } finally {
    // Whatever failed above: the files after this one get neither the listeners nor the modules.
    watch.stop();
    vi.resetModules();
  }
  const late = takeDeadlocks();
  // The second number is for the reader only: other files run beside this one, and one of them makes a
  // deadlock on purpose (`packages/server-admin/test/restore/swap.test.ts`).
  process.stdout.write(
    `KP4: ${came.accepted} accepted, ${came.refused} refused, ${deadlocks} deadlocks ` +
      `(${ofAll} in the whole test database meanwhile, other files included)\n`,
  );
  expect(late, 'statements after the last case that ended in a deadlock').toEqual([]);
  expect(deadlocks, 'deadlocks of the whole file').toBe(0);
}, 60_000);

describe('a deadlock of this file', () => {
  it('would be noted, on a connection of the product and on one of the test', async () => {
    const text = `do $$ begin raise exception 'as a deadlock' using errcode = '${DEADLOCK}'; end $$`;
    for (const run of [
      () => w.ws.db.read((tx) => tx.query(text)),
      () => withConn('admin', 'tenant', (c) => c.query(text)),
    ]) {
      await expect(run()).rejects.toMatchObject({ code: DEADLOCK });
      // Taken out again: the hook asks for those nobody made on purpose.
      expect(watch.met.splice(0)).toContain(text);
    }
    await expect(w.ws.db.read((tx) => tx.query('select 1 / 0'))).rejects.toThrow();
    expect(watch.met, 'another error is none').toEqual([]);
  });
});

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

/**
 * Runs `fn` while the orders are held, and lets go of them when it is done. `standing(n)` waits until
 * `n` calls stand before them: PostgreSQL lets them through in the order they came. What `fn` sent
 * and did not wait for goes into its answer, inside an object.
 */
async function holding<T>(
  orders: string[],
  fn: (standing: (count: number) => Promise<void>) => Promise<T>,
): Promise<T> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const held = await c.query<{ pid: number }>(
      `select pg_backend_pid() as pid from tenant.rt_purchase_order
        where tenant_id = $1::uuid and id = any($2::uuid[]) order by id for update`,
      [tenantId, orders],
    );
    expect(held).toHaveLength(orders.length);
    const pid = Number(held[0]?.pid);
    // The other connection sees a transaction as it is now: `c` keeps what it read first.
    const answer = await withConn('admin', 'tenant', (other) =>
      fn(async (count) => {
        const until = performance.now() + 10_000;
        for (;;) {
          const { n } = only(await other.query<{ n: number }>(BEHIND, [pid]));
          if (Number(n) >= count) return;
          if (performance.now() > until) throw new Error(`${n} stood before them, not ${count}`);
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }),
    );
    await c.query('rollback');
    return answer;
  });
}
/** Starts a call somebody waits for later; until then its failure is not one nobody handles. */
function start<T>(send: () => Promise<T>): Promise<T> {
  const sent = send();
  sent.catch(() => {});
  return sent;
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
    const earlier = watch.held.length;
    const { sent } = await holding([order.id], async (standing) => {
      const all = start(() => Promise.all(drafts.map(({ id }) => post(id))));
      await standing(5);
      return { sent: all };
    });
    const answers = await sent;
    const longest = Math.round(Math.max(...watch.held.slice(earlier)));
    process.stdout.write(`KP4 longest change of the 100: ${longest} ms\n`);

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
  const versionOf = async (type: string, id: string) =>
    ((await w.admin.store.get(type, id)) as RecordRow).version;
  /** How often one call may be sent again: more than the few runs of the job can move a draft. */
  const AGAIN_MAX = 10;
  let mostAgain = 0;
  /**
   * Sends what a person sends again while somebody else changed the record since they read it, as the
   * page does. Only for `CONFLICT`; any other answer stands, another 409 too.
   */
  async function insist(send: () => Promise<Answer>): Promise<Answer> {
    for (let again = 0; ; again += 1) {
      mostAgain = Math.max(mostAgain, again);
      const answer = await send();
      const { code } = (answer.data ?? {}) as { code?: string };
      if (answer.status !== 409 || code !== 'CONFLICT' || again > AGAIN_MAX) return answer;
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
    const received = await receipts(20);
    for (const { id } of received) {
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
    const draftIds = drafts.map(({ id }) => id);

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
    const placeAsMember = (id: string) =>
      insist(async () =>
        call('purchasing.orders.place', {
          id,
          expectedVersion: await versionOf(order.id, id),
          commandId: newId(),
        }),
      );
    /** What the drafts should hold: the quantity by line, moved by every write that was accepted. */
    const wanted = drafts.map(({ lines }) => new Map(lines.map((line) => [line, 10])));
    const said200 = (answer: Answer) => said(answer) === '200';
    const saveOn = async (n: number, at: number, quantity: number): Promise<Answer> => {
      const line = drafts[n]?.lines[at] as string;
      const answer = await save(line, quantity);
      if (said200(answer)) wanted[n]?.set(line, quantity);
      return answer;
    };
    const addOn = async (n: number, position: number): Promise<Answer> => {
      const answer = await add(draftIds[n] as string, position);
      if (said200(answer)) wanted[n]?.set((answer.data as { id: string }).id, 7);
      return answer;
    };
    const removeOn = async (n: number, at: number): Promise<Answer> => {
      const line = drafts[n]?.lines[at] as string;
      const answer = await remove(line);
      if (said200(answer)) wanted[n]?.delete(line);
      return answer;
    };
    /** How often the job wrote on an order: a run that finds everything right leaves no trace. */
    const jobWrites = async (id: string): Promise<number> => {
      const rows = await asOwner(tenantId, (c) =>
        c.query<{ n: number }>(
          `select count(*)::int as n
             from (select tenant_id, action, object_id from tenant.audit_log
                   union all
                   select tenant_id, action, object_id from tenant.audit_log_v2) a
            where tenant_id = $1::uuid and object_id = $2 and action = $3`,
          [tenantId, id, PURCHASING_RECALC_JOB],
        ),
      );
      return Number(only(rows).n);
    };
    const both = [0, 1];

    // First while nobody places: 18 saves, 4 lines more and 4 lines less beside the job, all at once.
    const free = await Promise.all([
      ...both.flatMap((n) =>
        Array.from({ length: 9 }, (_, at) => saveOn(n, at, 11 + at)).concat(
          [100, 101].map((position) => addOn(n, position)),
          [15, 16].map((at) => removeOn(n, at)),
        ),
      ),
      // The job answers nothing: a run that fails is thrown here.
      ...draftIds.flatMap((id) => [recalcAsJob(w, id), recalcAsJob(w, id)]),
    ]);
    expect(tally(free.filter((answer) => answer !== undefined))).toEqual({ 200: 26 });

    // Then the meeting. The figures are brought up to date, and two lines moved against each other: so
    // the job has two lines to write and leaves the header, whose version the placing names, alone.
    for (const n of both) {
      await recalcAsJob(w, draftIds[n] as string);
      expect(tally([await saveOn(n, 9, 12), await saveOn(n, 10, 8)])).toEqual({ 200: 2 });
    }
    const wrote = await Promise.all(draftIds.map(jobWrites));
    const [p1, p2] = placed as [Planted, Planted];
    const closings = [
      { id: p1.id, lineIds: [p1.lines[0]] },
      { id: p2.id, lineIds: [p2.lines[0]] },
      { id: p1.id, lineIds: [p1.lines[1]] },
      { id: p2.id, lineIds: [p2.lines[1], p2.lines[2]] },
      { id: p1.id },
    ];
    const lateSaves = placed.flatMap(({ lines }) => [...lines, ...lines.slice(0, 2)]);
    const met = await holding(draftIds, async (standing) => {
      // One after another before each draft: the job, a save, the placing, a save. Eight of the ten
      // connections of the pool stand then, and what is sent next goes on with the other two.
      const jobs = draftIds.map((id) => start(() => recalcAsJob(w, id)));
      await standing(2);
      const before = both.map((n) => start(() => saveOn(n, 11, 30)));
      await standing(4);
      const placings = draftIds.map((id) => start(() => placeAsMember(id)));
      await standing(6);
      const after = both.map((n) => start(() => saveOn(n, 12, 31)));
      await standing(8);
      // Everything else at once, and the drafts are let go of. Two kinds wait for their draft: between
      // the end of one that held the row and the waking of the next the row is free, and who comes just
      // then takes it. A write before the first job would give that job a header to write; a run of the
      // job before the placing would write what the save changed, and the placing would come too late.
      const onceWorked = <T>(n: number, run: () => Promise<T>): Promise<T> =>
        (jobs[n] as Promise<unknown>).then(run);
      const oncePlaced = <T>(n: number, run: () => Promise<T>): Promise<T> =>
        (placings[n] as Promise<unknown>).then(run);
      const rest = start(() =>
        Promise.all([
          Promise.all(
            both.flatMap((n) => [
              onceWorked(n, () => saveOn(n, 13, 32)),
              onceWorked(n, () => saveOn(n, 14, 33)),
            ]),
          ),
          Promise.all(
            both.flatMap((n) => [
              onceWorked(n, () => addOn(n, 102)),
              onceWorked(n, () => addOn(n, 103)),
            ]),
          ),
          Promise.all(
            both.flatMap((n) => [
              onceWorked(n, () => removeOn(n, 17)),
              onceWorked(n, () => removeOn(n, 18)),
            ]),
          ),
          Promise.all(lateSaves.map((id) => save(id, 1))),
          Promise.all(placed.map(({ id }) => add(id, 100))),
          Promise.all(placed.map(({ lines }) => remove(lines[2] as string))),
          Promise.all(coming.map(({ id }) => post(id))),
          Promise.all(
            received.map(({ id }) =>
              call('purchasing.receipts.reverse', { id, commandId: newId() }),
            ),
          ),
          Promise.all(
            closings.map((one) => call('purchasing.orders.close', { ...one, commandId: newId() })),
          ),
          Promise.all([
            ...both.map((n) => oncePlaced(n, () => recalcAsJob(w, draftIds[n] as string))),
            ...[p1.id, p2.id, p1.id, p2.id].map((id) => recalcAsJob(w, id)),
          ]),
        ]),
      );
      return { jobs, before, placings, after, rest };
    });
    await Promise.all(met.jobs);
    const [before, placings, after] = await Promise.all([
      Promise.all(met.before),
      Promise.all(met.placings),
      Promise.all(met.after),
    ]);
    const [saved, added, removed, savedLate, addedLate, removedLate, arrived, back, closed] =
      await met.rest;
    process.stdout.write(`KP4 most repeats of one call: ${mostAgain}\n`);
    expect(mostAgain, 'how often one call was sent again').toBeLessThanOrEqual(AGAIN_MAX);

    // On each draft: the job wrote while a save stood behind it, the save was in before the placing
    // that stood behind that, and the save behind the placing was refused.
    for (const [n, id] of draftIds.entries()) {
      expect((await jobWrites(id)) - (wrote[n] as number), 'runs of the job that wrote').toBe(1);
      expect([before[n], placings[n], after[n]].map((answer) => said(answer as Answer))).toEqual([
        '200',
        '200',
        POSTED,
      ]);
    }
    // What each kind may answer, and nothing else: no 500.
    expect(tally(back)).toEqual({ 200: 20 });
    expect(tally(closed)).toEqual({ 200: 5 });
    expect(arrived).toHaveLength(40);
    for (const answer of arrived) expect(['200', ...REFUSED]).toContain(said(answer));
    // On an order that was placed before, every write of a line is refused.
    expect(tally(savedLate)).toEqual({ [POSTED]: 10 });
    expect(tally(addedLate)).toEqual({ [POSTED]: 2 });
    expect(tally(removedLate)).toEqual({ [POSTED]: 2 });
    // On the drafts it depends on who was first.
    expect([saved.length, added.length, removed.length]).toEqual([4, 4, 4]);
    for (const answer of [...saved, ...added, ...removed]) {
      expect(['200', POSTED]).toContain(said(answer));
    }

    // Each order placed meanwhile holds exactly the writes that were accepted, and its total is that
    // of its lines: a write that slipped past the placing would show in either.
    for (const [n, id] of draftIds.entries()) {
      const mine = wanted[n] as Map<string, number>;
      const now = await storedLines(tenantId, id);
      expect(new Map(now.map((line) => [line.id, Number(line.quantity)]))).toEqual(mine);
      const total = [...mine.values()].reduce((sum, quantity) => sum + quantity * 6000, 0);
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
  /** Each statement sent, and how often in each of the runs. */
  const timesOf = (runs: Cost[]): Map<string, number[]> =>
    new Map(
      [...new Set(runs.flatMap(({ others }) => others))]
        .sort()
        .map((text) => [text, runs.map((run) => run.others.filter((one) => one === text).length)]),
    );
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
  /** The statements every run needs, with `how` often; one that a run or two sent besides has 0. */
  const usual = (runs: Cost[], how: (xs: number[]) => number) =>
    Object.fromEntries(
      [...timesOf(runs)].map(([text, times]) => [text, how(times)]).filter(([, n]) => n !== 0),
    );
  /** The runs counted for each number of lines, after one that warms the caches. */
  const RUNS = 5;

  it('are two for each event, and all others as many with 50 lines as with 5', async () => {
    const entity = (await w.addEntity()).id;
    const cost = async (count: number) => {
      const quantities = Array.from({ length: count }, () => 10);
      const order = only(await plantOrders(w, 1, quantities, { entity }));
      // As a screen sends them: with the total and the lines it shows, which are compared too.
      const expectedTotal = { amount: count * 10 * 6000, currency: 'SEK' };
      const placing = await costOf(() =>
        placeOrder(w.admin, {
          id: order.id,
          expectedVersion: 1,
          commandId: newId(),
          expectedTotal,
        }),
      );
      const receipt = only(
        await plantReceipts(w, [
          { order: order.id, lines: order.lines.map((line) => [line, 4] as const) },
        ]),
      );
      const posting = await costOf(() =>
        postReceipt(w.admin, {
          id: receipt.id,
          expectedVersion: 1,
          commandId: newId(),
          expectedLines: receipt.lines.map((id, i) => ({
            id,
            orderLineId: order.lines[i] as string,
            quantity: '4',
          })),
        }),
      );
      return { placing, posting };
    };
    // The first of a process also reads what is kept afterwards, and the first of a company makes
    // its counters.
    await cost(5);
    const few: Awaited<ReturnType<typeof cost>>[] = [];
    const many: typeof few = [];
    for (let run = 0; run < RUNS; run += 1) few.push(await cost(5));
    for (let run = 0; run < RUNS; run += 1) many.push(await cost(50));
    /** The events of `lines` lines: one for each version of a record, and the command's own. */
    const EVENTS = {
      // Each line, the header; `purchasing.order.placed`.
      placing: (lines: number) => lines + 2,
      // Each receipt line and order line, the order, the receipt twice; `purchasing.receipt.posted`.
      posting: (lines: number) => 2 * lines + 4,
    };
    for (const command of ['placing', 'posting'] as const) {
      const [a, b] = [few.map((run) => run[command]), many.map((run) => run[command])];
      for (const [lines, runs] of [
        [5, a],
        [50, b],
      ] as const) {
        const events = EVENTS[command](lines);
        for (const run of runs) {
          expect(
            { events: run.events, outbox: run.outbox, pointers: run.pointers },
            `${command} of ${lines} lines`,
          ).toEqual({ events, outbox: events, pointers: events });
        }
      }
      const [with5, with50] = [a, b].map((runs) => runs.map(({ others }) => others.length));
      process.stdout.write(
        `KP2 other statements of a ${command}: 5 lines ${with5?.join(', ')}; 50 lines ${with50?.join(', ')}\n`,
      );
      // As in `../workflows/triggers.test.ts` (KW5): a statement of the command's own is in every run,
      // one of a cache that ran out by the clock in one or two, so the typical run (the median) and the
      // leanest one (the minimum) are compared: in number, and text by text.
      for (const how of [median, (xs: number[]) => Math.min(...xs)]) {
        expect(how(with5 ?? [])).toBeGreaterThan(5);
        expect(usual(b, how), `${command} with 50 lines, as with 5`).toEqual(usual(a, how));
        expect(how(with50 ?? []), `${command} with 50 lines, as with 5`).toBe(how(with5 ?? []));
      }
    }
  }, 60_000);
});
