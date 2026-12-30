// The job `purchasing.recalc` (step T17OS07a; design part 17, 4.3): the nets and the total of a draft
// purchase order follow its lines. Run through the real queue on records of a CRM workspace; a
// delivery is also given to the handler by hand where a case needs one run and no other. A placed
// order is made by the system's own writes: the placing comes with T17OS08.
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import {
  defineJob,
  type JobContext,
  jobByName,
  jobEvent,
  onEvent,
  registeredJobs,
  subscribersOf,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { ConflictError } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { PURCHASING_RECALC_JOB, registerPurchasingJobs } from '../../src/purchasing/jobs.ts';
import { calculateOrder } from '../../src/purchasing/orders.ts';
import { recalcOrders } from '../../src/purchasing/recalc.ts';
import { errorOf, refusal, untilWaiting } from '../invoicing/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { COMPANY, DEAL, objectOf } from '../procedures/support.ts';
import {
  asOwner,
  type DocumentKind,
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  expectEventPerVersion,
  fieldId,
  type PurchasingWorkspace,
  placeBySystem,
  plantLines,
  purchasingWorkspace,
  storedLines,
  storedOrder,
  valuesOf,
} from './support.ts';

const SEK = (amount: number) => ({ amount, currency: 'SEK' });
const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const EXTRA = { description: 'Extra', unit_price: SEK(700) };

let w: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
const tenants: string[] = [];

beforeAll(async () => {
  w = await purchasingWorkspace();
  tenantId = w.ws.tenantId;
  tenants.push(tenantId);
  to = documentMaker(w);
}, 120_000);
beforeEach(() => {
  resetJobs();
  registerPurchasingJobs();
});
afterEach(async () => {
  for (const id of tenants) await expectConsistentOrders(id);
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  for (const id of tenants) await purgeTenant(id);
}, 60_000);

let draining: Promise<unknown> = Promise.resolve();
/**
 * Runs the jobs until nothing is left. One drain at a time: a second one beside it finds the queue
 * empty while the first still runs a job, and would answer before the figures are written.
 */
function drain(id = tenantId) {
  const mine = draining.catch(() => {}).then(() => runJobsUntilIdle({ tenantIds: [id] }));
  draining = mine;
  return mine;
}
/** `drain`, in which every run ended well; answers how many runs of the job there were. */
async function settle(id = tenantId): Promise<number> {
  const ran = await drain(id);
  expect(ran.filter((run) => run.outcome !== 'done')).toEqual([]);
  return ran.filter((run) => run.job === PURCHASING_RECALC_JOB).length;
}

const pair = (row: Record<string, unknown>, column: string) =>
  row[column] === null ? null : [Number(row[column]), row[`${column}_currency`]];
/** The stored total and the stored nets of the lines, by position; money as amount and currency. */
const figures = async (id: string, tenant = tenantId) => ({
  total: pair(await storedOrder(tenant, id), 'net_total'),
  nets: (await storedLines(tenant, id)).map((line) => pair(line, 'net_amount')),
});
const kronor = (amount: number) => [amount, 'SEK'];
const versions = async (id: string) => [
  (await storedOrder(tenantId, id)).version,
  ...(await storedLines(tenantId, id)).map((line) => line.version),
];
/** Everything that is stored of the order, for a comparison. */
const whole = async (id: string) => [
  await storedOrder(tenantId, id),
  await storedLines(tenantId, id),
];

/** The database of the workspace that counts its reads. */
function watched() {
  let reads = 0;
  const db: TenantDb = {
    tenantId,
    read: (fn) => {
      reads += 1;
      return w.ws.db.read(fn);
    },
  };
  return { db, reads: () => reads };
}
/** What the runner gives the handler for a delivery of `topic`. */
function delivery(topic: string, payload: JsonObject, db: TenantDb = w.ws.db): JobContext {
  const event = { id: newId(), topic, payload, createdAt: new Date() };
  return {
    job: PURCHASING_RECALC_JOB,
    tenantId: db.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    event,
    idempotencyKey: `${PURCHASING_RECALC_JOB}:${event.id}`,
    // A write goes past `watched`, which counts reads: only the real handle can commit.
    commit: (change) => commitChange(w.ws.db, change),
  };
}
const updated = async (id: string) =>
  delivery('record.updated', {
    typeId: w.types.order.id,
    id,
    version: (await storedOrder(tenantId, id)).version,
  });
/** A run asked for by name: it is of no version, so none is skipped as the system's own. */
const asked = (id: string) =>
  delivery(`job.${PURCHASING_RECALC_JOB}`, { typeId: w.types.order.id, id });
/** The delivery of the event of a line's removal, by the version the removal made. */
const removed = async (id: string) => {
  const [row] = await asOwner(tenantId, (c) =>
    c.query<{ version: number }>(
      `select version from tenant.rt_purchase_order_line
        where tenant_id = $1::uuid and id = $2::uuid and deleted_at is not null`,
      [tenantId, id],
    ),
  );
  const version = Number(row?.version);
  return delivery('record.deleted', { typeId: w.types.orderLine.id, id, version });
};
/**
 * The same delivery, whose change tells of one line it wrote at most: a change needs an event.
 * `lines` is given how many lines it had told of.
 */
const quiet = (ctx: JobContext, lines: (count: number) => void = () => {}): JobContext => ({
  ...ctx,
  commit: (change) =>
    ctx.commit({
      ...change,
      events: (result) => {
        const events = change.events(result);
        const ofLine = ({ payload }: { payload: unknown }) =>
          (payload as JsonObject).typeId === w.types.orderLine.id;
        lines(events.filter(ofLine).length);
        return events.filter((event, i) => i === 0 || !ofLine(event));
      },
    }),
});
interface Audited {
  action: string;
  object_id: string;
  request_id: string;
  detail: JsonObject;
  actor: string | null;
}
/** The audit rows of the job, all or those of one delivery. */
const audits = (requestId?: string) =>
  asOwner(tenantId, (c) =>
    c.query<Audited & Record<string, unknown>>(
      `select action, object_id::text as object_id, request_id, detail,
              actor_user_id::text as actor
         from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
        where a.tenant_id = $1::uuid and a.action = $2 and ($3::text is null or request_id = $3)`,
      [tenantId, PURCHASING_RECALC_JOB, requestId ?? null],
    ),
  );
const auditsOf = async (id: string) => (await audits()).filter((row) => row.object_id === id);

describe('the job purchasing.recalc', () => {
  it('is registered once, on record events, gated, and goes on for an account that does not pay', () => {
    resetJobs();
    registerServerJobs();
    registerPurchasingJobs();
    const job = jobByName(PURCHASING_RECALC_JOB);
    expect(job).toMatchObject({
      queue: 'automation',
      feature: 'purchasing.orders',
      account: 'records',
      gated: true,
    });
    expect(registeredJobs().filter((j) => j === job)).toHaveLength(1);
    for (const topic of ['record.created', 'record.updated', 'record.deleted']) {
      expect(subscribersOf(topic), topic).toContain(job);
    }
    expect(subscribersOf('config.published')).not.toContain(job);
  });
});

describe('the figures of a draft order', () => {
  it('follow a line that is added, changed and removed, with one write for each', async () => {
    const { id, lines } = await to.order({}, [{ quantity: 2 }]);
    const first = lines[0] as string;
    await settle();
    expect(await figures(id)).toEqual({ total: kronor(12_000), nets: [kronor(12_000)] });
    // One write of the header and one of the line, though two events told of the draft.
    expect(await versions(id)).toEqual([2, 2]);

    const second = await to.make('orderLine', {
      order: id,
      position: 2,
      description: 'Ink',
      quantity: 1,
      unit_price: SEK(9_500),
      discount_percent: 10,
    });
    await settle();
    expect(await figures(id)).toEqual({
      total: kronor(20_550),
      nets: [kronor(12_000), kronor(8_550)],
    });
    expect(await versions(id)).toEqual([3, 2, 2]);

    // The price moves the net of its line and the total, and nothing of the other line.
    await to.change('orderLine', first, { unit_price: SEK(100) });
    await settle();
    expect(await figures(id)).toEqual({ total: kronor(8_750), nets: [kronor(200), kronor(8_550)] });
    expect(await versions(id)).toEqual([4, 4, 2]);

    // A change that says nothing about an amount writes nothing.
    await to.change('orderLine', first, { description: 'Other words' });
    await to.change('order', id, { note: 'x' });
    await settle();
    expect(await versions(id)).toEqual([5, 5, 2]);

    // The order of a removed line is found in the line's history.
    await to.remove('orderLine', first);
    await settle();
    expect(await figures(id)).toEqual({ total: kronor(8_550), nets: [kronor(8_550)] });
    await to.remove('orderLine', second);
    await settle();
    expect(await figures(id)).toEqual({ total: kronor(0), nets: [] });
    await expectEventPerVersion(tenantId, id);
  }, 30_000);

  it('are those of the calculation, a line in another currency and one too large included', async () => {
    const { id, lines } = await to.order({}, [
      { quantity: 1.333333, discount_percent: 2.5 },
      { unit_price: EUR(100) },
      { quantity: 2, unit_price: SEK(Number.MAX_SAFE_INTEGER) },
    ]);
    const same = async () => {
      await settle();
      const said = await calculateOrder(w.admin, id);
      const money = (m: { amount: number; currency: string } | null) =>
        m === null ? null : [m.amount, m.currency];
      expect(await figures(id)).toEqual({
        total: money(said.netTotal),
        nets: said.lines.map((line) => money(line.net)),
      });
      return said;
    };
    const { netTotal, issues } = await same();
    expect(netTotal).toEqual(SEK(7_800));
    expect(issues.map((issue) => issue.code)).toEqual(['currency_mix', 'out_of_range']);
    // The currency of the header: the lines in the old one lose their net, the one in the new gets it.
    await to.change('order', id, { currency: 'EUR' });
    expect(await same()).toMatchObject({ netTotal: EUR(1_000) });
    expect((await figures(id)).nets).toEqual([null, [1_000, 'EUR'], null]);
    // Without one there is no total and no net.
    await to.change('order', id, { currency: null });
    expect((await same()).netTotal).toBeNull();
    await to.change('order', id, { currency: 'SEK' });
    await to.change('orderLine', lines[1] as string, { unit_price: SEK(100) });
    expect((await same()).netTotal).toEqual(SEK(8_800));
    await expectEventPerVersion(tenantId, id);
  }, 30_000);

  it('are empty when the lines together are too large to store, however good the total before', async () => {
    const MOST = Number.MAX_SAFE_INTEGER;
    const { id, lines } = await to.order({}, [{}, { quantity: 1 }]);
    await settle();
    expect(await figures(id)).toEqual({
      total: kronor(66_000),
      nets: [kronor(60_000), kronor(6_000)],
    });
    const is = async (price: number) => {
      await to.change('orderLine', lines[1] as string, { unit_price: SEK(price) });
      await settle();
      return figures(id);
    };
    const nets = (second: number) => [kronor(60_000), kronor(second)];
    // The largest total there is, and one more: the old total goes, and each line has the net of now.
    const last = MOST - 60_000;
    expect(await is(last)).toEqual({ total: kronor(MOST), nets: nets(last) });
    expect(await is(last + 1)).toEqual({ total: null, nets: nets(last + 1) });
    expect(await is(MOST)).toEqual({ total: null, nets: nets(MOST) });
    const { netTotal, issues } = await calculateOrder(w.admin, id);
    expect(netTotal).toBeNull();
    expect(issues).toEqual([{ path: 'net_total', code: 'out_of_range' }]);
    // Nothing is left to write, whatever is saved now.
    const [header = 0, ...ofLines] = await versions(id);
    await to.change('order', id, { note: 'x' });
    await settle();
    expect(await versions(id)).toEqual([header + 1, ...ofLines]);
    // From nothing back to a total, and from a good one straight past the limit.
    expect(await is(100)).toEqual({ total: kronor(60_100), nets: nets(100) });
    expect(await is(MOST)).toEqual({ total: null, nets: nets(MOST) });
    await expectEventPerVersion(tenantId, id);
  }, 30_000);

  // The job computes one order for an event of a line. That rests on this refusal, which the guard of
  // the table gives and the store does not: where a line may move, the old order needs a run too.
  it('stay with their order: a line goes to no other draft, and the refused save starts no run', async () => {
    const from = await to.order({}, [{}, { quantity: 1 }]);
    const into = await to.order({}, [{ quantity: 2 }]);
    await settle();
    const stored = async () => [await whole(from.id), await whole(into.id)];
    const before = await stored();
    const line = from.lines[1] as string;
    // Alone, and beside a change that would be saved without it.
    for (const quantity of [1, 5]) {
      const error = await errorOf(() => to.change('orderLine', line, { quantity, order: into.id }));
      expect(refusal(error)).toEqual([{ path: 'id', code: 'document_parent' }]);
    }
    expect(await settle()).toBe(0);
    expect(await stored()).toEqual(before);
    // Removed, it is taken from the order it was made on.
    await to.remove('orderLine', line);
    await settle();
    expect((await figures(from.id)).total).toEqual(kronor(60_000));
    expect((await figures(into.id)).total).toEqual(kronor(12_000));
    await expectEventPerVersion(tenantId, from.id);
    await expectEventPerVersion(tenantId, into.id);
  }, 30_000);

  it('above 1,000 lines the total is empty, a net that is still true stays, and the job is done', async () => {
    const { id } = await to.order();
    await settle();
    const [line] = await storedLines(tenantId, id);
    await plantLines(w, id, 1000);
    await recalcOrders(asked(id));
    expect((await storedOrder(tenantId, id)).net_total).toBeNull();
    expect((await storedLines(tenantId, id))[0]).toEqual(line);
    await settle();
  }, 30_000);

  it('above 1,000 lines every event takes each net that is wrong and no other; all are back at 1,000', async () => {
    const { id, lines } = await to.order({}, [{}, { quantity: 2 }, {}]);
    await settle();
    await plantLines(w, id, 998);
    const [first = '', second = '', third = ''] = lines;
    const known = async () => (await figures(id)).nets.slice(0, 3);
    const paper = kronor(60_000);
    // Saves that say nothing about an amount, of the header and of a line: every net stays.
    await to.change('order', id, { note: 'x' });
    await to.change('orderLine', first, { description: 'Other words' });
    await settle();
    expect((await figures(id)).total).toBeNull();
    expect(await known()).toEqual([paper, kronor(12_000), paper]);
    await to.change('orderLine', first, { unit_price: SEK(100) });
    expect(await settle()).toBeGreaterThan(0);
    expect(await known()).toEqual([null, kronor(12_000), paper]);
    // With an event for the version the job made, and nothing to do after it.
    await expectEventPerVersion(tenantId, id);
    const stood = await versions(id);
    // The line's versions: made, its net, the words, the price. The last one is told again.
    const again = { typeId: w.types.orderLine.id, id: first, version: 4 };
    await recalcOrders(delivery('record.updated', again));
    await recalcOrders(asked(id));
    expect(await settle()).toBe(0);
    expect(await versions(id)).toEqual(stood);

    // A price saved while the feature is off starts no run; the event of another line heals it.
    await overrideFeatures(tenantId, { 'purchasing.orders': false });
    try {
      await to.change('orderLine', second, { unit_price: SEK(50) });
      await drain();
    } finally {
      await overrideFeatures(tenantId, { 'purchasing.orders': true });
    }
    expect(await known()).toEqual([null, kronor(12_000), paper]);
    await to.change('orderLine', third, { description: 'Other words' });
    await settle();
    expect(await known()).toEqual([null, null, paper]);

    // Within the limit again: the event of the removed line brings every net and the total. By hand
    // and without the events of all lines: the queue would start a run for each of 1,000.
    await to.remove('orderLine', third);
    await recalcOrders(quiet(await removed(third)));
    const back = await figures(id);
    expect(back.total).toEqual(kronor(1_000 + 100 + 99_800));
    expect(back.nets).toHaveLength(1000);
    expect(back.nets.filter((net) => net === null)).toEqual([]);
    expect(back.nets.slice(0, 2)).toEqual([kronor(1_000), kronor(100)]);
    await settle();
  }, 60_000);

  it('more than 1,000 stored nets, written past the product: the right ones stay, and all go with the currency in one change', async () => {
    const { id } = await to.order();
    await settle();
    await plantLines(w, id, 1001);
    await asOwner(
      tenantId,
      (c) =>
        c.query(
          `update tenant.rt_purchase_order_line
              set net_amount = 100, net_amount_currency = 'SEK'
            where tenant_id = $1::uuid and order_id = $2::uuid and net_amount is null`,
          [tenantId, id],
        ),
      true,
    );
    const nets = async () => (await figures(id)).nets.filter((net) => net !== null).length;
    expect(await nets()).toBe(1002);
    await recalcOrders(quiet(asked(id)));
    expect((await figures(id)).total).toBeNull();
    expect(await nets()).toBe(1002);
    await to.change('order', id, { currency: 'EUR' });
    const ctx = await updated(id);
    // Above the 1,000 of one system write: every line it wrote has an event, not only the first part.
    const told: number[] = [];
    await recalcOrders(quiet(ctx, (count) => told.push(count)));
    expect(told).toEqual([1002]);
    expect(await nets()).toBe(0);
    expect((await figures(id)).total).toBeNull();
    expect(await audits(ctx.idempotencyKey)).toHaveLength(1);
    await settle();
  }, 60_000);

  it('above 1,000 lines another currency of the order, or none, takes every net that is wrong by it', async () => {
    const { id, lines } = await to.order({}, [{}, { unit_price: EUR(100) }, {}]);
    await settle();
    await plantLines(w, id, 998);
    const known = async () => (await figures(id)).nets.slice(0, 3);
    expect(await known()).toEqual([kronor(60_000), null, kronor(60_000)]);
    await to.change('order', id, { currency: 'EUR' });
    await settle();
    expect((await figures(id)).total).toBeNull();
    // None is given above the limit either, not even to the line that has the currency now.
    expect(await known()).toEqual([null, null, null]);

    // Within the limit for one run, and above it again: a net is there to be taken.
    await to.remove('orderLine', lines[2] as string);
    await recalcOrders(quiet(await removed(lines[2] as string)));
    expect((await known()).slice(0, 2)).toEqual([null, [1_000, 'EUR']]);
    await to.make('orderLine', { order: id, position: 2000, ...EXTRA, quantity: 1 });
    await to.change('order', id, { currency: null });
    await settle();
    expect((await figures(id)).total).toBeNull();
    expect((await figures(id)).nets.filter((net) => net !== null)).toEqual([]);
  }, 60_000);

  it('are written for 1,000 lines in one change', async () => {
    const { id } = await to.order({}, []);
    await plantLines(w, id, 1000);
    // By hand and without the events of all its lines: the queue would start a run for each of 1,000.
    const ctx = await updated(id);
    await recalcOrders(quiet(ctx));
    const got = await figures(id);
    expect(got.total).toEqual(kronor(100_000));
    expect(got.nets.filter((net) => net?.[0] === 100)).toHaveLength(1000);
    expect(await audits(ctx.idempotencyKey)).toHaveLength(1);
    await settle();
  }, 30_000);
});

describe('the loop', () => {
  it('ends at the second run: the events of the job`s own writes start no computation', async () => {
    await settle();
    const { id } = await to.order({}, [{}]);
    // Two events of a person: the header's and the line's. The first run writes both rows; the
    // second finds nothing to change; the two events of that write end their runs at once.
    expect(await settle()).toBe(4);
    expect(await auditsOf(id)).toHaveLength(1);
    expect(await versions(id)).toEqual([2, 2]);
    expect(await settle()).toBe(0);
  });

  it('a version the system wrote is skipped, with one read of the history and no change', async () => {
    const { id, lines } = await to.order({}, [{}]);
    await settle();
    // Something is to be done: only the version says that this event is not the reason.
    await to.change('orderLine', lines[0] as string, { quantity: 3 });
    const before = await whole(id);
    for (const [typeId, record, version] of [
      [w.types.order.id, id, 2],
      [w.types.orderLine.id, lines[0] as string, 2],
    ] as const) {
      const { db, reads } = watched();
      const ctx = delivery('record.updated', { typeId, id: record, version }, db);
      await recalcOrders(ctx);
      expect(reads()).toBe(1);
      expect(await audits(ctx.idempotencyKey)).toEqual([]);
    }
    expect(await whole(id)).toEqual(before);
    await settle();
    expect((await figures(id)).total).toEqual(kronor(18_000));
  });

  it('a formula that reads the net it leads to: one write for a save, and no run after it', async () => {
    const lineType = objectOf('record_type', 'purchase_order_line').id;
    const field = objectOf('field', 'discount_percent', lineType);
    const computed = {
      ...field,
      base: { layer: w.ws.pin.templateId, rev: field.rev },
      body: {
        ...(field.body as JsonObject),
        computed: { formula: 'IF(AMOUNT(net_amount) > 400, 50, 0)' },
      },
    } as unknown as ConfigObject;
    const own = await purchasingWorkspace([computed]);
    const id = own.ws.tenantId;
    tenants.push(id);
    const maker = documentMaker(own);
    const order = await maker.order();
    await settle(id);
    const stood = async () => {
      const [stored, [row]] = [
        await storedOrder(id, order.id),
        await storedLines(id, order.id),
      ] as const;
      return { net: Number(row?.net_amount), versions: [stored.version, Number(row?.version)] };
    };
    // The formula follows the net in the same write, so each save turns the net over, once.
    for (const _save of [1, 2]) {
      const { net, versions } = await stood();
      const [header = 0, line = 0] = versions;
      await maker.change('order', order.id, { note: `save ${header}` });
      await settle(id);
      const other = net === 60_000 ? 30_000 : 60_000;
      expect(await stood()).toEqual({ net: other, versions: [header + 2, line + 1] });
    }
    await expectEventPerVersion(id, order.id);
  }, 120_000);
});

describe('what the job leaves alone', () => {
  it('a company, a deal, a receipt and what nobody knows, with no read at all', async () => {
    const { db, reads } = watched();
    const options = { schemaOf: async () => w.admin.schema };
    const { id } = await to.order();
    const payloads: JsonObject[] = [
      { typeId: COMPANY, id: w.supplier, version: 1 },
      { typeId: DEAL, id: newId(), version: 1 },
      { typeId: w.types.product.id, id: w.products[0], version: 1 },
      { typeId: w.types.receipt.id, id: newId(), version: 1 },
      { typeId: newId(), id, version: 1 },
      { typeId: w.types.order.id, id: 'no id', version: 1 },
      {},
    ];
    for (const payload of payloads) {
      const ctx = delivery('record.updated', payload, db);
      await recalcOrders(ctx, options);
      expect(await audits(ctx.idempotencyKey)).toEqual([]);
    }
    // A schema without the purchasing types: nothing to look for.
    const types = w.admin.schema.types.filter((type) => type.id !== w.types.receiptLine.id);
    await recalcOrders(
      delivery('record.updated', { typeId: w.types.order.id, id, version: 1 }, db),
      { schemaOf: async () => ({ types }) },
    );
    expect(reads()).toBe(0);
    for (const typeId of [w.types.order.id, w.types.orderLine.id]) {
      const unknown = delivery('record.updated', { typeId, id: newId(), version: 1 }, db);
      await recalcOrders(unknown, options);
      expect(await audits(unknown.idempotencyKey)).toEqual([]);
    }
    await settle();
  });

  it('a placed order', async () => {
    const { id, lines } = await to.order();
    await placeBySystem(w, id, { net_total: SEK(1) });
    const before = await whole(id);
    // The events of the draft are still to come, and more tell of the order and its line now.
    await settle();
    const { order, orderLine } = w.types;
    for (const [typeId, record] of [
      [order.id, id],
      [orderLine.id, lines[0] as string],
    ] as const) {
      await recalcOrders(delivery('record.updated', { typeId, id: record, version: 1 }));
    }
    await recalcOrders(delivery(`job.${PURCHASING_RECALC_JOB}`, { typeId: order.id, id }));
    expect(await whole(id)).toEqual(before);
    expect(await auditsOf(id)).toEqual([]);
  });

  it('an order that was removed meanwhile is no error', async () => {
    const { id } = await to.order();
    await to.remove('order', id);
    await settle();
    expect(await auditsOf(id)).toEqual([]);
    await recalcOrders(delivery(`job.${PURCHASING_RECALC_JOB}`, { typeId: w.types.order.id, id }));
    expect((await storedOrder(tenantId, id)).net_total).toBeNull();
  });

  it('everything while the feature is off, and no run fails', async () => {
    await settle();
    await overrideFeatures(tenantId, { 'purchasing.orders': false });
    let id = '';
    try {
      ({ id } = await to.order());
      const ran = await drain();
      expect(ran.some((run) => run.outcome === 'failed')).toBe(false);
      expect(await versions(id)).toEqual([1, 1]);
    } finally {
      await overrideFeatures(tenantId, { 'purchasing.orders': true });
    }
    await to.change('order', id, { note: 'x' });
    await settle();
    expect((await figures(id)).total).toEqual(kronor(60_000));
  });
});

describe('one run', () => {
  it('writes one audit row of the system, in the form of a record write; the same delivery again writes nothing', async () => {
    const { id } = await to.order();
    const ctx = await updated(id);
    await recalcOrders(ctx);
    expect(await audits(ctx.idempotencyKey)).toEqual([
      {
        action: PURCHASING_RECALC_JOB,
        object_id: id,
        request_id: ctx.idempotencyKey,
        actor: null,
        detail: {
          typeId: w.types.order.id,
          version: 2,
          changes: { [fieldId(w.types.order, 'net_total')]: [null, SEK(60_000)] },
        },
      },
    ]);
    await recalcOrders(ctx);
    const other = asked(id);
    await recalcOrders(other);
    expect(await audits(ctx.idempotencyKey)).toHaveLength(1);
    expect(await audits(other.idempotencyKey)).toEqual([]);
    expect(await versions(id)).toEqual([2, 2]);
    await settle();
    await expectEventPerVersion(tenantId, id);
  });

  it('that dies before its commit leaves nothing, and the next one writes it', async () => {
    const { id } = await to.order();
    const before = await whole(id);
    const ctx = await updated(id);
    const dies: JobContext = {
      ...ctx,
      commit: (change) =>
        ctx.commit({
          ...change,
          apply: async (tx) => {
            await change.apply(tx);
            throw new Error('killed');
          },
        }),
    };
    await expect(recalcOrders(dies)).rejects.toThrow('killed');
    expect(await whole(id)).toEqual(before);
    await recalcOrders(ctx);
    expect((await figures(id)).total).toEqual(kronor(60_000));
    await settle();
  });
});

describe('writes at the same time', () => {
  it('two saves of lines at once give one right total', async () => {
    const { id, lines } = await to.order({}, [{}, {}]);
    await settle();
    await Promise.all([
      to.change('orderLine', lines[0] as string, { quantity: 1 }),
      to.change('orderLine', lines[1] as string, { unit_price: SEK(200) }),
    ]);
    await settle();
    expect(await figures(id)).toEqual({
      total: kronor(8_000),
      nets: [kronor(6_000), kronor(2_000)],
    });
    await expectEventPerVersion(tenantId, id);
  });

  it('two runs of one draft at once: the second waits, and the figures are written once', async () => {
    const { id } = await to.order({}, [{}, { quantity: 4 }]);
    const event = { typeId: w.types.order.id, id };
    const runs = [1, 2].map(() => delivery(`job.${PURCHASING_RECALC_JOB}`, event));
    await Promise.all(runs.map((run) => recalcOrders(run)));
    expect((await figures(id)).total).toEqual(kronor(84_000));
    expect(await versions(id)).toEqual([2, 2, 2]);
    expect((await Promise.all(runs.map((run) => audits(run.idempotencyKey)))).flat()).toHaveLength(
      1,
    );
    await settle();
  });

  it('a line saved while the job holds the order: the save waits, and its own event brings the figures', async () => {
    const { id, lines } = await to.order({}, [{}, {}]);
    await settle();
    await to.change('orderLine', lines[1] as string, { quantity: 1 });
    const ctx = delivery(`job.${PURCHASING_RECALC_JOB}`, { typeId: w.types.order.id, id });
    let save: Promise<unknown> | null = null;
    await recalcOrders({
      ...ctx,
      commit: (change) =>
        ctx.commit({
          ...change,
          // Everything is computed and written, nothing is committed: the save starts now.
          apply: async (tx) => {
            const result = await change.apply(tx);
            const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
            save = to.change('orderLine', lines[0] as string, { quantity: 5 });
            await untilWaiting(Number(own?.pid));
            return result;
          },
        }),
    });
    expect(save).not.toBeNull();
    await save;
    // The job wrote the figures of the lines it held, and nothing of the person's was lost.
    expect((await figures(id)).total).toEqual(kronor(66_000));
    expect((await storedLines(tenantId, id)).map((line) => Number(line.quantity))).toEqual([5, 1]);
    await settle();
    expect((await figures(id)).total).toEqual(kronor(36_000));
    await expectEventPerVersion(tenantId, id);
  }, 30_000);

  it('a member saves, adds and removes lines while the job runs on the order, 40 saves over two connections: no deadlock, and the total is that of the lines', async () => {
    const { id, lines } = await to.order({}, [{}, {}, {}, {}]);
    await settle();
    /** A save again until it is in: the job's write in between raises the version. */
    const saved = async <T>(save: () => Promise<T>): Promise<T> => {
      for (;;) {
        try {
          return await save();
        } catch (error) {
          // Anything else, a deadlock (40P01) above all, fails the test.
          if (!(error instanceof ConflictError)) throw error;
        }
      }
    };
    /** Twenty saves one after another; the two members never touch the same line. */
    const member = async (mine: [string, string], place: number) => {
      const added: string[] = [];
      for (let n = 1; n <= 20; n += 1) {
        const line = mine[n % 2] as string;
        if (n % 5 === 0) {
          const position = place + n;
          added.push(await to.make('orderLine', { order: id, position, ...EXTRA, quantity: n }));
        } else if (n % 7 === 0) {
          const gone = added.pop() as string;
          await saved(() => to.remove('orderLine', gone));
        } else {
          await saved(() => to.change('orderLine', line, { quantity: n }));
        }
      }
    };
    let saving = true;
    const job = async (): Promise<number> => {
      let runs = 0;
      while (saving) {
        await recalcOrders(
          delivery(`job.${PURCHASING_RECALC_JOB}`, { typeId: w.types.order.id, id }),
        );
        runs += 1;
      }
      return runs;
    };
    const [a, b, c, d] = lines as [string, string, string, string];
    const [runs] = await Promise.all([
      job(),
      Promise.all([member([a, b], 100), member([c, d], 200)]).finally(() => {
        saving = false;
      }),
    ]);
    expect(runs).toBeGreaterThan(0);
    await settle();
    const stored = await storedLines(tenantId, id);
    // Of the four lines a member adds, two are removed again.
    expect(stored).toHaveLength(8);
    const nets = stored.map((line) => Number(line.quantity) * Number(line.unit_price));
    const { total, nets: written } = await figures(id);
    expect(written).toEqual(nets.map(kronor));
    expect(total).toEqual(kronor(nets.reduce((sum, net) => sum + net, 0)));
    await expectEventPerVersion(tenantId, id);
  }, 60_000);
});

describe('which saves queue the job', () => {
  const PROBE = 'purchasingqueue.probe';
  /** How many jobs ran: of the recalculation, and of a job that takes every record event. */
  async function count() {
    const ran = await drain();
    expect(ran.filter((run) => run.outcome !== 'done')).toEqual([]);
    const of = (job: string) => ran.filter((run) => run.job === job).length;
    return { recalc: of(PURCHASING_RECALC_JOB), events: of(PROBE) };
  }
  beforeEach(async () => {
    onEvent(
      'record.*',
      defineJob({ name: PROBE, queue: 'automation', feature: 'core', handler: async () => {} }),
    );
    await drain();
  });
  const other = async (type: DocumentKind | 'supplier', values: Parameters<typeof valuesOf>[1]) =>
    (await w.admin.store.create(w.types[type].id, { values: valuesOf(w.types[type], values) })).id;

  it('with the feature: a record that is no order and no line has one job, which ends at once', async () => {
    await other('supplier', { name: 'Another supplier' });
    expect(await count()).toEqual({ recalc: 1, events: 1 });
  });

  it('without the feature: no job for any record, an order and its lines included', async () => {
    await overrideFeatures(tenantId, { 'purchasing.orders': false });
    let id = '';
    try {
      ({ id } = await to.order({}, [{}, {}]));
      await other('supplier', { name: 'Another supplier' });
      expect(await count()).toEqual({ recalc: 0, events: 4 });
    } finally {
      await overrideFeatures(tenantId, { 'purchasing.orders': true });
    }
    // What was saved without the feature is not computed by switching it on; the next save is.
    expect(await count()).toEqual({ recalc: 0, events: 0 });
    expect((await figures(id)).total).toBeNull();
    await to.change('order', id, { note: 'x' });
    expect((await count()).recalc).toBeGreaterThan(0);
    expect((await figures(id)).total).toEqual(kronor(120_000));
  });

  it('many lines at once, as an import saves them: a job for each event, and the right total', async () => {
    const { id } = await to.order({}, []);
    await count();
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        to.make('orderLine', { order: id, position: i + 1, ...EXTRA, quantity: 1 }),
      ),
    );
    const got = await count();
    expect(got.recalc).toBeGreaterThanOrEqual(12);
    expect(got.recalc).toBe(got.events);
    expect((await figures(id)).total).toEqual(kronor(12 * 700));
    // An event that names no type is the job's to judge.
    await commitChange(w.ws.db, {
      actor: { userId: null, staffId: null, requestId: 'purchasing-queue' },
      action: 'purchasingqueue.send',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({}),
      events: () => [
        { topic: 'record.updated', payload: {} },
        jobEvent(PURCHASING_RECALC_JOB, { typeId: w.types.order.id, id }),
      ],
    });
    expect((await count()).recalc).toBe(2);
  }, 30_000);
});
