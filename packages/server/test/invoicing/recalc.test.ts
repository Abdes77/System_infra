// The job `invoicing.recalc` (step T15IS08, Q15.64; design part 15, D15): a draft's line amounts, tax
// rows and totals follow its lines. Run through the real queue on records of a CRM workspace with
// the shipped Swedish pack. Its adapter for VIES counts its calls and must never get one. A posted
// invoice is planted with SQL, as the tests of the document guards do.
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { type JobContext, jobByName, registeredJobs, subscribersOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { ConflictError, type SchemaView } from '@erp/records';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { documentWrite, must, OK, postOutcome } from '../../../db/test/documents/support.ts';
import { registerServerJobs } from '../../src/index.ts';
import { calculateInvoice } from '../../src/invoicing/calculate.ts';
import type { InvoicingContext } from '../../src/invoicing/context.ts';
import { creditInvoice } from '../../src/invoicing/credit.ts';
import { INVOICING_RECALC_JOB, registerInvoicingJobs } from '../../src/invoicing/jobs.ts';
import { recordPayment, voidPayment } from '../../src/invoicing/payments.ts';
import { recalcInvoices } from '../../src/invoicing/recalc.ts';
import {
  packEngine,
  type TaxEngine,
  useTaxEnginesForTests,
} from '../../src/invoicing/tax-engine.ts';
import { applyPack, usePackRegistryForTests } from '../../src/packs/index.ts';
import { useXa } from '../packs/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { objectOf } from '../procedures/support.ts';
import {
  adminWithout,
  checked,
  type DocumentMaker,
  documentMaker,
  expectEventPerVersion,
  fieldId,
  type InvoicingWorkspace,
  ISSUED,
  invoicingWorkspace,
  memberOf,
  pastMidnight,
  post as postDocument,
  SEK,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  type TypeName,
  templateRole,
  untilWaiting,
  valuesOf,
  vies,
  whileHeld,
} from './support.ts';

let w: InvoicingWorkspace;
let admin: InvoicingContext;
let to: DocumentMaker;
let seller = '';
let tenantId = '';
const adapter = vies();

beforeAll(async () => {
  w = await invoicingWorkspace();
  tenantId = w.ws.tenantId;
  admin = await memberOf(w, templateRole('admin'));
  to = documentMaker(w, admin);
  seller = await to.sweden();
}, 120_000);
beforeEach(() => {
  resetJobs();
  registerInvoicingJobs({ adapter });
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
});

let draining: Promise<unknown> = Promise.resolve();
/**
 * Runs the jobs until nothing is left. One drain at a time: a second one beside it finds the queue
 * empty while the first still runs a job, and would answer before the figures are written.
 */
function drain() {
  const mine = draining.catch(() => {}).then(() => runJobsUntilIdle({ tenantIds: [tenantId] }));
  draining = mine;
  return mine;
}
/** `drain`, in which every run ended well and VIES was never asked. */
async function settle(): Promise<void> {
  const ran = await drain();
  expect(ran.filter((run) => run.outcome !== 'done')).toEqual([]);
  expect(adapter.calls).toEqual([]);
}
const draft = (header = {}, lines?: Parameters<DocumentMaker['draft']>[1]) =>
  to.draft({ legal_entity: seller, ...header }, lines);
const invoice = (id: string) => storedInvoice(tenantId, id);
const lines = (id: string) => storedRows(tenantId, 'rt_invoice_line', id);
const taxes = (id: string) => storedRows(tenantId, 'rt_invoice_tax', id);
/** Net, tax and total of the header, then `<category> <rate> <taxable> <tax>` of each tax row. */
const figures = async (id: string) => {
  const header = await invoice(id);
  const rows = (await taxes(id)).map((t) => `${t.category} ${t.rate} ${t.taxable} ${t.tax}`);
  return [header.net_total, header.tax_total, header.total, ...rows];
};
const NONE = [null, null, null];
const versions = async (id: string) => [
  (await invoice(id)).version,
  ...(await lines(id)).map((l) => l.version),
];
/** Runs statements as the system in the transaction of one change on the invoice. */
const asSystem = (id: string, run: (c: Parameters<typeof must>[0]) => Promise<void>) =>
  inTenant(
    'admin',
    'tenant',
    tenantId,
    async (c) => {
      await documentWrite(c, true);
      await must(c, 'update tenant.rt_invoice set version = version where id = $1::uuid', [id]);
      await run(c);
    },
    true,
  );
const post = (id: string) =>
  asSystem(id, async (c) => {
    expect(await postOutcome(c, id)).toBe(OK);
  });
/** `count` lines of 1.00 SEK, planted: the store takes one at a time. */
const plant = (id: string, count: number) =>
  sql(
    tenantId,
    `insert into tenant.rt_invoice_line
       (tenant_id, id, type_id, invoice_id, position, description, quantity, unit_price,
        unit_price_currency)
     select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, n, 'Line', 1, 100, 'SEK'
       from generate_series(100, 99 + $4::int) n`,
    [tenantId, TYPES.line, id, count],
    true,
  );

/** Our engine, but the line that costs `price` minor units gets a rate no table holds. */
const tooHighAt = (price: number): TaxEngine => {
  return {
    name: 'pack',
    compute: async (context, doc, options) => {
      const answer = await packEngine.compute(context, doc, options);
      if (!answer.ok) return answer;
      const at = new Set(doc.lines.filter((l) => l.unitPrice === price).map((l) => l.lineId));
      const lines = answer.lines.map((l) => (at.has(l.lineId) ? { ...l, rate: '1000' } : l));
      return { ...answer, lines };
    },
  };
};

/** The database of the workspace; `after` runs once the read with that number has ended. */
function watched(after: Record<number, () => Promise<unknown>> = {}) {
  let reads = 0;
  const db: TenantDb = {
    tenantId,
    read: async (fn) => {
      const answer = await w.ws.db.read(fn);
      reads += 1;
      await after[reads]?.();
      return answer;
    },
  };
  return { db, reads: () => reads };
}
/** What the runner gives the handler for a delivery of `topic`. */
function delivery(topic: string, payload: JsonObject, db: TenantDb = w.ws.db): JobContext {
  const event = { id: newId(), topic, payload, createdAt: new Date() };
  return {
    job: INVOICING_RECALC_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    event,
    idempotencyKey: `${INVOICING_RECALC_JOB}:${event.id}`,
    commit: (change) => commitChange(w.ws.db, change),
  };
}
const updated = async (id: string, db?: TenantDb) => {
  const { version } = await invoice(id);
  return delivery('record.updated', { typeId: TYPES.invoice, id, version }, db);
};
/** One run by hand without the events of its lines: the queue would start a run for each of 1,000. */
async function quietly(id: string): Promise<void> {
  const ctx = delivery(`job.${INVOICING_RECALC_JOB}`, { typeId: TYPES.invoice, id });
  const quiet: JobContext = {
    ...ctx,
    commit: (change) =>
      ctx.commit({
        ...change,
        events: (result) =>
          change
            .events(result)
            .filter(({ payload }) => (payload as JsonObject).typeId !== TYPES.line),
      }),
  };
  await recalcInvoices(quiet, { adapter });
}
const auditOf = (ctx: JobContext) =>
  sql<{ action: string; object_id: string; detail: JsonObject; actor: string | null }>(
    tenantId,
    `select action, object_id, detail, actor_user_id::text as actor
       from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
      where request_id = $1`,
    [ctx.idempotencyKey],
  );

describe('the job invoicing.recalc', () => {
  it('is registered once, on record events and its own continuation', () => {
    resetJobs();
    registerServerJobs();
    registerInvoicingJobs();
    const job = jobByName(INVOICING_RECALC_JOB);
    // It keeps derived amounts true, so it goes on for an account that does not pay.
    const named = { queue: 'automation', feature: 'invoicing.core', account: 'records' };
    expect(job).toMatchObject(named);
    expect(registeredJobs().filter((j) => j === job)).toHaveLength(1);
    for (const topic of ['record.created', 'record.updated', 'record.deleted']) {
      expect(subscribersOf(topic), topic).toContain(job);
    }
    expect(subscribersOf(`job.${INVOICING_RECALC_JOB}`)).toEqual([job]);
    expect(subscribersOf('config.published')).not.toContain(job);
  });
});

describe('the figures of a draft', () => {
  it('follow a line that is added, changed and removed, with one write for each', async () => {
    const { id, lines: made } = await draft({}, [{ quantity: 2 }]);
    const [first] = made as [string];
    await settle();
    expect(await figures(id)).toEqual([20_000, 5_000, 25_000, 'S 25 20000 5000']);
    expect((await lines(id))[0]).toMatchObject({
      net_amount: 20_000,
      net_amount_currency: 'SEK',
      tax_category: 'S',
      tax_rate: 25,
      tax_code: null,
      posted_tax_code: null,
      net_base: null,
    });
    expect(await versions(id)).toEqual([2, 2]);

    const second = await to.line(id, { position: 2, tax_code: 'E' });
    await settle();
    expect(await figures(id)).toEqual([30_000, 5_000, 35_000, 'E 0 10000 0', 'S 25 20000 5000']);
    expect((await taxes(id))[0]?.exemption_text).toMatch(/^Undantagen från skatteplikt/);
    expect(await versions(id)).toEqual([3, 2, 2]);

    await to.change('line', first, { quantity: 1 });
    await settle();
    expect(await figures(id)).toEqual([20_000, 2_500, 22_500, 'E 0 10000 0', 'S 25 10000 2500']);
    // The unchanged line and its row stay as they are; the changed line has the person's version too.
    expect(await versions(id)).toEqual([4, 4, 2]);
    expect((await taxes(id)).map((row) => row.version)).toEqual([1, 2]);

    // A change that says nothing about an amount writes nothing.
    await to.change('line', first, { description: 'Other words' });
    await settle();
    expect(await versions(id)).toEqual([4, 5, 2]);

    await to.remove('line', first);
    await settle();
    expect(await figures(id)).toEqual([10_000, 0, 10_000, 'E 0 10000 0']);
    await to.remove('line', second);
    await settle();
    expect(await figures(id)).toEqual(NONE);
    await expectEventPerVersion(tenantId, id);
  }, 30_000);

  it('follow a line to another draft, in both', async () => {
    const [from, into] = [await draft({}, [{}, { quantity: 3 }]), await draft({}, [{}])];
    await settle();
    await to.change('line', from.lines[1] as string, { invoice: into.id });
    await settle();
    expect(await figures(from.id)).toEqual([10_000, 2_500, 12_500, 'S 25 10000 2500']);
    expect(await figures(into.id)).toEqual([40_000, 10_000, 50_000, 'S 25 40000 10000']);
    // One removed later belongs to the draft it was moved to.
    await to.remove('line', from.lines[1] as string);
    await settle();
    expect(await figures(from.id)).toEqual([10_000, 2_500, 12_500, 'S 25 10000 2500']);
    expect(await figures(into.id)).toEqual([10_000, 2_500, 12_500, 'S 25 10000 2500']);
    await expectEventPerVersion(tenantId, from.id);
    await expectEventPerVersion(tenantId, into.id);
  });

  it('follow the header: another buyer, another currency', async () => {
    await checked(w, seller, 'DE111111118');
    const { id } = await draft();
    await settle();
    await to.change('invoice', id, { buyer_country: 'DE', buyer_vat_number: 'DE111111118' });
    await settle();
    expect(await figures(id)).toEqual([10_000, 0, 10_000, 'AE 0 10000 0']);
    expect((await taxes(id))[0]?.exemption_text).toBe('Reverse charge');
    await to.change('invoice', id, { currency: 'EUR' });
    await settle();
    // The line is in SEK: an issue, so nothing is said of the document.
    expect(await figures(id)).toEqual(NONE);
    expect((await lines(id))[0]).toMatchObject({
      net_amount: null,
      net_amount_currency: null,
      tax_category: null,
      tax_rate: null,
    });
  });

  it('are empty while the number of a buyer abroad is unchecked, and VIES is not asked', async () => {
    const { id } = await draft({ buyer_country: 'DE', buyer_vat_number: 'DE222222228' }, [
      {},
      { tax_code: 'S99' },
    ]);
    await settle();
    expect(await figures(id)).toEqual(NONE);
    await checked(w, seller, 'DE222222228');
    await to.change('line', (await lines(id))[1]?.id as string, { tax_code: null });
    await settle();
    expect(await figures(id)).toEqual([20_000, 0, 20_000, 'AE 0 20000 0']);
  });

  it('are the figures of `calculate`, a product`s code and a missing one included', async () => {
    const twelve = await to.product({ tax_code: 'S12', kind: 'goods' });
    const plain = await to.product({ kind: 'service' });
    const { id } = await draft({ customer: await to.company({ country: 'SE' }) }, [
      { product: twelve, supply: 'goods', quantity: 3, unit_price: SEK(333) },
      { product: plain, discount_percent: 12.5 },
      { product: twelve, supply: 'goods', tax_code: 'S6' },
    ]);
    await settle();
    const same = async () => {
      const said = await calculateInvoice(admin, id, { adapter });
      const header = await invoice(id);
      expect([header.net_total, header.tax_total, header.total]).toEqual([
        said.netTotal,
        said.taxTotal,
        said.total,
      ]);
      expect(
        (await lines(id)).map((l) => [l.id, l.net_amount, l.tax_category, l.tax_rate]),
      ).toEqual(
        said.lines.map((l) => [l.id, l.net, l.category, l.rate === null ? null : Number(l.rate)]),
      );
      expect(
        (await taxes(id)).map((t) => [t.category, String(t.rate), t.taxable, t.tax, t.tax_code]),
      ).toEqual(
        said.breakdown
          .map((t) => [t.category, t.rate, t.taxable, t.tax, t.taxCode])
          .sort((a, b) => Number(a[1]) - Number(b[1])),
      );
      return said;
    };
    expect((await same()).breakdown).toHaveLength(3);
    // A product of another kind than the line says: an issue in both.
    await to.change('line', (await lines(id))[1]?.id as string, { supply: 'goods' });
    await settle();
    expect((await same()).issues).toEqual([expect.objectContaining({ code: 'supply_mismatch' })]);
  });

  it('take an empty supply from the product`s kind, which the job always sees', async () => {
    const lineOf = async (kind: string | null) => ({
      product: await to.product(kind === null ? {} : { kind }),
    });
    const { id } = await draft({ buyer_country: 'NO' }, [
      await lineOf('goods'),
      await lineOf('service'),
      await lineOf(null),
    ]);
    // The field starts as `services`, so it is emptied by hand.
    for (const line of await lines(id)) await to.change('line', String(line.id), { supply: null });
    await settle();
    const wrote = (await lines(id)).map((line) => [line.supply, line.tax_category]);
    // Goods are an export; a service, and what nobody said, is taxed at home.
    expect(wrote).toEqual([
      [null, 'G'],
      [null, 'S'],
      [null, 'S'],
    ]);
  });

  it('are made with one reading of the clock, also when the run starts again', async () => {
    const abroad = await to.company({ country: 'NO' });
    const { id } = await draft();
    const { db } = watched({ 2: () => to.change('invoice', id, { customer: abroad }) });
    let read = 0;
    const now = () => {
      read += 1;
      return new Date('2026-06-15T10:00:00Z');
    };
    await recalcInvoices(await updated(id, db), { adapter, now });
    expect(read).toBe(1);
    expect((await figures(id))[0]).toBe(10_000);
    await settle();
  });

  it('are those of one day when midnight falls between two readings of the clock', async () => {
    const { id } = await draft();
    await settle();
    await to.change('invoice', id, { issue_date: null });
    await to.change('line', String((await lines(id))[0]?.id), { quantity: 3 });
    const now = pastMidnight();
    await recalcInvoices(delivery(`job.${INVOICING_RECALC_JOB}`, { typeId: TYPES.invoice, id }), {
      adapter,
      now,
    });
    expect(await figures(id)).toEqual([30_000, 7_500, 37_500, 'S 25 30000 7500']);
    expect(now().toISOString()).toBe('2026-06-15T22:00:01.000Z');
    await settle();
  });

  it('are empty without a pack or an engine, after one run, and come with the next save', async () => {
    const { id: bare } = await w.addEntity();
    const { id } = await draft({ legal_entity: bare });
    await settle();
    expect(await figures(id)).toEqual(NONE);
    expect(await versions(id)).toEqual([1, 1]);
    await applyPack(w.ctx, { legalEntityId: bare });
    await to.change('invoice', id, { note: 'x' });
    await settle();
    expect(await figures(id)).toEqual([10_000, 2_500, 12_500, 'S 25 10000 2500']);
    const nowhere = await draft({ legal_entity: (await w.addEntity({ country: null })).id });
    await settle();
    expect(await figures(nowhere.id)).toEqual(NONE);
    try {
      useXa(() => {});
      const provider = (await w.addEntity({ country: 'XU' })).id;
      await applyPack(w.ctx, { legalEntityId: provider });
      const american = await draft({ legal_entity: provider });
      await settle();
      expect(await figures(american.id)).toEqual(NONE);
    } finally {
      usePackRegistryForTests(null);
    }
  });

  it('are taken back when the engine waits', async () => {
    const { id } = await draft();
    await settle();
    let asked = 0;
    const waits: TaxEngine = {
      name: 'pack',
      compute: async () => {
        asked += 1;
        return { ok: false, waiting: true, detail: 'no answer yet' };
      },
    };
    const back = useTaxEnginesForTests([waits]);
    try {
      await to.change('invoice', id, { note: 'x' });
      await settle();
    } finally {
      back();
    }
    expect(asked).toBeGreaterThan(0);
    expect(await figures(id)).toEqual(NONE);
    expect((await lines(id))[0]).toMatchObject({ net_amount: 10_000, tax_category: null });
  });

  it('are left out for the one line of 1,000 whose rate no table holds, and the job is done', async () => {
    const { id } = await draft({}, [{ unit_price: { amount: 4_321, currency: 'SEK' } }]);
    await settle();
    await plant(id, 999);
    const run = () => quietly(id);
    const back = useTaxEnginesForTests([tooHighAt(4_321)]);
    try {
      await run();
    } finally {
      back();
    }
    expect(await figures(id)).toEqual(NONE);
    const stored = await lines(id);
    const none = stored.filter((line) => line.tax_rate === null);
    expect(none).toMatchObject([{ unit_price: 4_321, net_amount: null, tax_category: null }]);
    expect(stored.filter((line) => Number(line.tax_rate) === 25)).toHaveLength(999);
    // With a sound rate the same draft gets all its figures.
    await run();
    expect(await figures(id)).toEqual([104_221, 26_055, 130_276, 'S 25 104221 26055']);
  }, 30_000);

  it('are empty when the amounts together are too large to store, and the job is done', async () => {
    const most = SEK(Number.MAX_SAFE_INTEGER);
    const { id, lines: made } = await draft({}, [{ unit_price: most }, { unit_price: most }]);
    await settle();
    expect(await figures(id)).toEqual(NONE);
    for (const line of made) await to.change('line', line, { unit_price: SEK(100) });
    await settle();
    expect(await figures(id)).toEqual([200, 50, 250, 'S 25 200 50']);
  });

  /** The figures of each line: net, base net, category and rate. */
  const ofLines = async (id: string) =>
    (await lines(id)).map((l) => [l.net_amount, l.net_base, l.tax_category, l.tax_rate]);
  /** Everything a draft says of its amounts; only a posting gives it base amounts. */
  const said = async (id: string) => {
    const header = await invoice(id);
    const bases = [header.net_total_base, header.tax_total_base, header.total_base];
    for (const row of await taxes(id)) bases.push(row.taxable_base, row.tax_base);
    expect(bases.filter((base) => base !== null)).toEqual([]);
    return { lines: await ofLines(id), document: await figures(id) };
  };
  const EMPTY = [null, null, null, null];
  const S25 = (net: number) => [net, null, 'S', 25];
  const MOST = Number.MAX_SAFE_INTEGER;

  it('are empty above 1,000 lines, on every line too, and come back below', async () => {
    const { id, lines: made } = await draft({}, [{ quantity: 10, unit_price: SEK(6_000) }]);
    const line = made[0] as string;
    await settle();
    const good = { lines: [S25(60_000)], document: [60_000, 15_000, 75_000, 'S 25 60000 15000'] };
    expect(await said(id)).toEqual(good);
    await plant(id, 1000);
    await to.change('line', line, { unit_price: SEK(100) });
    await settle();
    // The net of the old price must not stand beside the new one.
    expect(await said(id)).toEqual({ lines: Array(1001).fill(EMPTY), document: NONE });
    // Nothing is left to write, whatever is saved now.
    const before = await versions(id);
    await to.change('invoice', id, { note: 'long' });
    await settle();
    expect(await versions(id)).toEqual([Number(before[0]) + 1, ...before.slice(1)]);
    await expectEventPerVersion(tenantId, id);
    // Below the limit again, by one line and then by nearly all of them.
    const planted = (await lines(id)).filter((row) => row.id !== line).map((row) => row.id);
    const drop = (ids: string[]) =>
      sql(
        tenantId,
        `update tenant.rt_invoice_line set deleted_at = now(), version = version + 1
          where id = any($1::uuid[])`,
        [ids],
        true,
      );
    await drop(planted.slice(0, 1));
    await quietly(id);
    const [first, ...others] = (await said(id)).lines;
    expect([first, others]).toEqual([S25(1_000), Array(999).fill(S25(100))]);
    expect(await figures(id)).toEqual([100_900, 25_225, 126_125, 'S 25 100900 25225']);
    await drop(planted.slice(1));
    await quietly(id);
    expect(await said(id)).toEqual({
      lines: [S25(1_000)],
      document: [1_000, 250, 1_250, 'S 25 1000 250'],
    });
  }, 60_000);

  it('are taken from every line of a draft that is too long, also when more than 1,000 hold one', async () => {
    const { id } = await draft({}, []);
    await plant(id, 1_203);
    await asSystem(id, async (c) => {
      await must(
        c,
        `update tenant.rt_invoice_line
            set net_amount = 100, net_amount_currency = 'SEK', tax_category = 'S', tax_rate = 25
          where invoice_id = $1::uuid`,
        [id],
      );
      await must(
        c,
        `update tenant.rt_invoice set net_total = 120300, net_total_currency = 'SEK'
          where id = $1::uuid`,
        [id],
      );
    });
    expect((await said(id)).lines).toEqual(Array(1_203).fill(S25(100)));
    await quietly(id);
    expect(await said(id)).toEqual({ lines: Array(1_203).fill(EMPTY), document: NONE });
    const settled = await versions(id);
    await quietly(id);
    expect(await versions(id)).toEqual(settled);
  }, 60_000);

  it('do not outlive what they were made of: beyond a limit and back, each figure is of now', async () => {
    const { id, lines: made } = await draft({}, [{}, { quantity: 10, unit_price: SEK(6_000) }]);
    const line = made[1] as string;
    const is = async (price: number, quantity = 10) => {
      await to.change('line', line, { unit_price: SEK(price), quantity });
      await settle();
      return said(id);
    };
    const small = {
      lines: [S25(10_000), S25(1_000)],
      document: [11_000, 2_750, 13_750, 'S 25 11000 2750'],
    };
    await settle();
    expect(await said(id)).toEqual({
      lines: [S25(10_000), S25(60_000)],
      document: [70_000, 17_500, 87_500, 'S 25 70000 17500'],
    });
    // The line itself beyond what an amount can be, from a good figure and back to another.
    expect(await is(MOST)).toEqual({ lines: [S25(10_000), EMPTY], document: NONE });
    expect(await is(100)).toEqual(small);
    expect(await is(MOST)).toEqual({ lines: [S25(10_000), EMPTY], document: NONE });
    // Only the document beyond it: the line has the net of now, the document nothing.
    const { lines: each, document } = await is(MOST, 1);
    expect([each.map(([net]) => net), document]).toEqual([[10_000, MOST], NONE]);
    expect(await is(100)).toEqual(small);
    expect((await is(MOST, 1)).document).toEqual(NONE);
    expect(await is(100)).toEqual(small);
  }, 30_000);

  it('do not outlive a tax that is withdrawn, and are those of now when it comes back', async () => {
    const { id, lines: made } = await draft({}, [{}, { quantity: 10, unit_price: SEK(6_000) }]);
    const line = made[1] as string;
    const waits: TaxEngine = {
      name: 'pack',
      compute: async () => ({ ok: false, waiting: true, detail: 'no answer yet' }),
    };
    const under = async (engine: TaxEngine, price: number) => {
      const back = useTaxEnginesForTests([engine]);
      try {
        await to.change('line', line, { unit_price: SEK(price) });
        await settle();
      } finally {
        back();
      }
      return said(id);
    };
    const now = async (price: number) => {
      await to.change('line', line, { unit_price: SEK(price) });
      await settle();
      const net = 10_000 + 10 * price;
      const tax = net / 4;
      expect(await said(id)).toEqual({
        lines: [S25(10_000), S25(10 * price)],
        document: [net, tax, net + tax, `S 25 ${net} ${tax}`],
      });
    };
    await now(6_000);
    // The net needs no tax, so it is the one of the new price.
    const untaxed = (net: number) => [net, null, null, null];
    expect(await under(waits, 100)).toEqual({
      lines: [untaxed(10_000), untaxed(1_000)],
      document: NONE,
    });
    await now(200);
    // A rate no column holds takes the whole line.
    expect(await under(tooHighAt(300), 300)).toEqual({
      lines: [S25(10_000), EMPTY],
      document: NONE,
    });
    await now(400);
    // So does a code nobody knows.
    await to.change('line', line, { tax_code: 'S99' });
    await settle();
    expect(await said(id)).toEqual({ lines: [S25(10_000), EMPTY], document: NONE });
    await to.change('line', line, { tax_code: null });
    await now(100);
  }, 30_000);
});

describe('what the job leaves alone', () => {
  it('a posted invoice', async () => {
    const { id } = await draft();
    await post(id);
    const before = [await invoice(id), await lines(id)];
    await settle();
    await recalcInvoices(await updated(id), { adapter });
    expect([await invoice(id), await lines(id)]).toEqual(before);
    expect(await taxes(id)).toEqual([]);
  });

  it('a record of another type, with no read at all, and one nobody knows', async () => {
    const { db, reads } = watched();
    const { schema } = admin;
    const options = { adapter, schemaOf: async () => schema };
    const id = await to.company();
    const payloads: JsonObject[] = [
      { typeId: TYPES.company, id, version: 1 },
      // The job's own rows start nothing.
      { typeId: TYPES.tax, id: newId(), version: 1 },
      { typeId: newId(), id, version: 1 },
      { typeId: TYPES.invoice, id: 'no id', version: 1 },
      {},
    ];
    for (const payload of payloads) {
      await recalcInvoices(delivery('record.updated', payload, db), options);
    }
    expect(reads()).toBe(0);
    for (const typeId of [TYPES.invoice, TYPES.line]) {
      const unknown = delivery('record.updated', { typeId, id: newId(), version: 1 }, db);
      await recalcInvoices(unknown, options);
      expect(await auditOf(unknown)).toEqual([]);
    }
    // A schema without the invoice types: nothing to look for.
    const seen = reads();
    const none = { types: schema.types.filter((type) => type.id !== TYPES.tax) };
    const known = await updated((await draft()).id, db);
    await recalcInvoices(known, { adapter, schemaOf: async () => none });
    expect(reads()).toBe(seen);
  });

  it('a draft that was removed', async () => {
    const { id } = await draft();
    await to.remove('invoice', id);
    await settle();
    expect(await figures(id)).toEqual(NONE);
  });

  it('everything while the feature is off', async () => {
    await overrideFeatures(tenantId, { 'invoicing.core': false });
    let id = '';
    try {
      ({ id } = await draft());
      const ran = await drain();
      expect(ran.some((run) => run.outcome === 'failed')).toBe(false);
      expect(await versions(id)).toEqual([1, 1]);
    } finally {
      await overrideFeatures(tenantId, { 'invoicing.core': true });
    }
    await to.change('invoice', id, { note: 'x' });
    await settle();
    expect(await figures(id)).toEqual([10_000, 2_500, 12_500, 'S 25 10000 2500']);
  });
});

describe('one run', () => {
  it('writes one audit row of the system, in the form of a record write', async () => {
    const { id, lines: made } = await draft();
    const ctx = await updated(id);
    await recalcInvoices(ctx, { adapter });
    expect(await auditOf(ctx)).toEqual([
      {
        action: 'invoicing.recalc',
        object_id: id,
        actor: null,
        detail: {
          typeId: TYPES.invoice,
          version: 2,
          changes: {
            [fieldId('invoice', 'net_total')]: [null, SEK(10_000)],
            [fieldId('invoice', 'tax_total')]: [null, SEK(2_500)],
            [fieldId('invoice', 'total')]: [null, SEK(12_500)],
          },
        },
      },
    ]);
    // The same delivery again, and another one of the same version: nothing.
    await recalcInvoices(ctx, { adapter });
    const other = await updated(id);
    await recalcInvoices(other, { adapter });
    expect(await auditOf(ctx)).toHaveLength(1);
    expect(await auditOf(other)).toEqual([]);
    expect(await versions(id)).toEqual([2, 2]);
    expect(made).toHaveLength(1);
    await settle();
    await expectEventPerVersion(tenantId, id);
  });

  it('starts again when the buyer changed after it was read', async () => {
    const abroad = await to.company({ country: 'NO', vat_number: 'NO123456785MVA' });
    const { id } = await draft();
    // The first read is the history, the second the document.
    const { db } = watched({ 2: () => to.change('invoice', id, { customer: abroad }) });
    await recalcInvoices(await updated(id, db), { adapter });
    expect(await figures(id)).toEqual([10_000, 0, 10_000, 'O 0 10000 0']);
  });

  it('takes a line changed after it was read, and a new product with its code', async () => {
    const twelve = await to.product({ tax_code: 'S12' });
    const { id, lines: made } = await draft({}, [{}, {}]);
    const [a, b] = made as [string, string];
    const changed = async () => {
      await to.change('line', a, { quantity: 5 });
      await to.change('line', b, { product: twelve });
    };
    const { db } = watched({ 2: changed });
    await recalcInvoices(await updated(id, db), { adapter });
    expect(await figures(id)).toEqual([
      60_000,
      13_700,
      73_700,
      'S 12 10000 1200',
      'S 25 50000 12500',
    ]);
  });

  it('writes nothing on an invoice posted after it was read', async () => {
    const { id } = await draft();
    const { db } = watched({ 2: () => post(id) });
    const ctx = await updated(id, db);
    await recalcInvoices(ctx, { adapter });
    expect(await figures(id)).toEqual(NONE);
    expect(await auditOf(ctx)).toEqual([]);
  });

  it('reads no line of an invoice that is posted: a long one can leave a run for each', async () => {
    const { id } = await draft({}, [{}, {}]);
    const asked: string[] = [];
    const listening: TenantDb = {
      ...w.ws.db,
      tenantId,
      read: (fn) =>
        w.ws.db.read((tx) =>
          fn({
            ...tx,
            tenantId: tx.tenantId,
            query: (text, params) => {
              asked.push(text);
              return tx.query(text, params);
            },
          } as typeof tx),
        ),
    };
    const linesAsked = async () => {
      asked.length = 0;
      const job = { typeId: TYPES.invoice, id };
      await recalcInvoices(delivery(`job.${INVOICING_RECALC_JOB}`, job, listening), { adapter });
      return asked.filter((text) => text.includes('rt_invoice_line')).length;
    };
    // The control: of a draft they are read.
    expect(await linesAsked()).toBeGreaterThan(0);
    await post(id);
    expect(await linesAsked()).toBe(0);
    expect(asked.length).toBeGreaterThan(0);
  });

  it('reads the configuration again when it is not the published one, and gives up for the queue', async () => {
    const old: SchemaView = structuredClone(admin.schema);
    for (const type of old.types) if (type.id === TYPES.line) type.key = 'x_old';
    const { id } = await draft();
    let asked = 0;
    const first = async () => {
      asked += 1;
      return asked < 3 ? old : admin.schema;
    };
    await recalcInvoices(await updated(id), { adapter, schemaOf: first });
    expect(await figures(id)).toEqual([10_000, 2_500, 12_500, 'S 25 10000 2500']);
    await to.change('invoice', id, { note: 'x' });
    await expect(
      recalcInvoices(await updated(id), { adapter, schemaOf: async () => old }),
    ).rejects.toThrow('kept changing');
  });
});

describe('writes at the same time', () => {
  it('ten lines at once end in the right totals', async () => {
    const { id } = await draft({}, []);
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => to.line(id, { position: i, quantity: i + 1 })),
    );
    await settle();
    expect(await figures(id)).toEqual([550_000, 137_500, 687_500, 'S 25 550000 137500']);
    await expectEventPerVersion(tenantId, id);
  }, 30_000);

  it('a line saved while the job holds the draft: the save waits, and its own event brings the figures', async () => {
    const { id, lines: made } = await draft({}, [{}, {}]);
    await settle();
    const [first, second] = made as [string, string];
    await to.change('line', second, { quantity: 2 });
    const ctx = delivery(`job.${INVOICING_RECALC_JOB}`, { typeId: TYPES.invoice, id });
    let save: Promise<unknown> | null = null;
    const held: JobContext = {
      ...ctx,
      commit: (change) =>
        ctx.commit({
          ...change,
          // Everything is computed and written, nothing is committed: the save starts now.
          apply: async (tx) => {
            const result = await change.apply(tx);
            const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
            save = to.change('line', first, { quantity: 5 });
            await untilWaiting(Number(own?.pid));
            return result;
          },
        }),
    };
    await recalcInvoices(held, { adapter });
    expect(save).not.toBeNull();
    await save;
    // The job wrote the figures of the lines it held, and nothing of the person's was lost.
    expect(await figures(id)).toEqual([30_000, 7_500, 37_500, 'S 25 30000 7500']);
    expect((await lines(id)).map((line) => line.quantity)).toEqual([5, 2]);
    await settle();
    expect(await figures(id)).toEqual([70_000, 17_500, 87_500, 'S 25 70000 17500']);
    await expectEventPerVersion(tenantId, id);
  }, 30_000);

  it('a line whose save is under way when the job comes: the job waits, and reads what was saved', async () => {
    const { id, lines: made } = await draft({}, [{}, {}]);
    await settle();
    const job = delivery(`job.${INVOICING_RECALC_JOB}`, { typeId: TYPES.invoice, id });
    const { run } = await whileHeld(
      tenantId,
      'update tenant.rt_invoice_line set quantity = 5 where id = $1::uuid returning id',
      [made[0]],
      async ({ waiter }) => {
        // It has read the old quantity by now, and waits for its lock.
        const run = recalcInvoices(job, { adapter });
        await waiter();
        return { run };
      },
      true,
    );
    await run;
    expect(await figures(id)).toEqual([60_000, 15_000, 75_000, 'S 25 60000 15000']);
  }, 30_000);

  it('two runs of one draft at once: the second waits, and the figures are written once', async () => {
    const { id } = await draft({}, [{}, { quantity: 4 }]);
    const event = { typeId: TYPES.invoice, id };
    const runs = [1, 2].map(() => delivery(`job.${INVOICING_RECALC_JOB}`, event));
    await Promise.all(runs.map((run) => recalcInvoices(run, { adapter })));
    expect(await figures(id)).toEqual([50_000, 12_500, 62_500, 'S 25 50000 12500']);
    expect(await versions(id)).toEqual([2, 2, 2]);
    expect((await Promise.all(runs.map(auditOf))).flat()).toHaveLength(1);
    await settle();
    await expectEventPerVersion(tenantId, id);
  });

  it('a run that dies before its commit leaves nothing, and one that dies after it is not needed again', async () => {
    const { id, lines: made } = await draft({}, [{}, {}]);
    await settle();
    await to.change('line', made[0] as string, { quantity: 6 });
    const before = [await invoice(id), await lines(id), await taxes(id)];
    const ctx = delivery(`job.${INVOICING_RECALC_JOB}`, { typeId: TYPES.invoice, id });
    const dies = (at: 'before' | 'after'): JobContext => ({
      ...ctx,
      commit: async (change) => {
        await ctx.commit({
          ...change,
          apply: async (tx) => {
            const result = await change.apply(tx);
            if (at === 'before') throw new Error('killed');
            return result;
          },
        });
        throw new Error('killed');
      },
    });
    await expect(recalcInvoices(dies('before'), { adapter })).rejects.toThrow('killed');
    expect([await invoice(id), await lines(id), await taxes(id)]).toEqual(before);
    await expect(recalcInvoices(dies('after'), { adapter })).rejects.toThrow('killed');
    const written = await versions(id);
    await recalcInvoices(ctx, { adapter });
    expect(await versions(id)).toEqual(written);
    expect(await figures(id)).toEqual([70_000, 17_500, 87_500, 'S 25 70000 17500']);
    await settle();
    await expectEventPerVersion(tenantId, id);
  });

  it('a line that comes back from the deleted ones counts again', async () => {
    const { id, lines: made } = await draft({}, [{ quantity: 3 }]);
    const line = made[0] as string;
    await settle();
    await to.remove('line', line);
    await settle();
    expect(await figures(id)).toEqual(NONE);
    // The store has no undelete yet; what one leaves is a live row and a version without values.
    const [back] = await sql<{ version: number }>(
      tenantId,
      `update tenant.rt_invoice_line set deleted_at = null, version = version + 1
        where id = $1::uuid returning version`,
      [line],
      true,
    );
    const version = Number(back?.version);
    await sql(
      tenantId,
      `insert into tenant.record_versions (tenant_id, type_id, record_id, version, action, changes)
       values ($1::uuid, $2::uuid, $3::uuid, $4::int, 'update', '{}')`,
      [tenantId, TYPES.line, line, version],
      true,
    );
    const event = { typeId: TYPES.line, id: line, version };
    await recalcInvoices(delivery('record.updated', event), { adapter });
    expect(await figures(id)).toEqual([30_000, 7_500, 37_500, 'S 25 30000 7500']);
    await settle();
  });

  it('a person saving a line beside the job: no deadlock, nobody`s work is lost', async () => {
    const { id, lines: made } = await draft({}, [{}, {}, {}]);
    const save = async (line: string, quantity: number) => {
      // The job's write in between raises the version; the store merges or says so.
      for (;;) {
        try {
          return await to.change('line', line, { quantity });
        } catch (error) {
          if (!(error instanceof ConflictError)) throw error;
        }
      }
    };
    for (let round = 2; round <= 16; round += 1) {
      await Promise.all([
        recalcInvoices(await updated(id), { adapter }),
        ...made.map((line) => save(line, round)),
        to.change('invoice', id, { note: `round ${round}` }).catch((error: unknown) => {
          if (!(error instanceof ConflictError)) throw error;
        }),
      ]);
    }
    await settle();
    expect((await lines(id)).map((line) => line.quantity)).toEqual([16, 16, 16]);
    expect(await figures(id)).toEqual([480_000, 120_000, 600_000, 'S 25 480000 120000']);
    await expectEventPerVersion(tenantId, id);
  }, 60_000);
});

describe('a formula of the tenant on a value of the money', () => {
  const onTemplate = (key: string, type: TypeName, computed: JsonObject) => {
    const field = objectOf('field', key, TYPES[type]);
    const { defaultValue: _none, required: _any, ...body } = field.body as JsonObject;
    const base = { layer: w.ws.pin.templateId, rev: field.rev };
    return { ...field, base, body: { ...body, computed } } as unknown as ConfigObject;
  };
  const ofProduct = (key: string, body: JsonObject) =>
    ({
      id: newId(),
      kind: 'field',
      key,
      rev: 1,
      body: { typeId: TYPES.product, name: { en: key }, order: 900, ...body },
    }) as unknown as ConfigObject;
  const like = ofProduct('x_like', {
    type: 'reference',
    targetTypeId: TYPES.product,
    indexed: true,
  });
  const half = ofProduct('x_half', { type: 'number' });

  /** A workspace with these fields; `figuresNow` runs its jobs and reads the draft `id`. */
  async function owned(extra: ConfigObject[]) {
    const own = await invoicingWorkspace([like, half, ...extra]);
    const member = await memberOf(own, templateRole('admin'));
    const maker = documentMaker(own, member);
    const tenant = own.ws.tenantId;
    const run = () => runJobsUntilIdle({ tenantIds: [tenant], maxPasses: 60 });
    const figuresNow = async (id: string) => {
      expect((await run()).filter((r) => r.outcome !== 'done')).toEqual([]);
      const { net_total, tax_total, total } = await storedInvoice(tenant, id);
      const said = await calculateInvoice(member, id, { adapter });
      // The preview and the job never tell two stories.
      expect([net_total, tax_total, total]).toEqual([said.netTotal, said.taxTotal, said.total]);
      const [line] = await storedRows(tenant, 'rt_invoice_line', id);
      expect([line?.net_amount, line?.tax_category]).toEqual([
        said.lines[0]?.net,
        said.lines[0]?.category,
      ]);
      expect(await storedRows(tenant, 'rt_invoice_tax', id)).toHaveLength(said.breakdown.length);
      return { total, issues: said.issues };
    };
    const { db } = own.ws;
    return { w: own, member, maker, db, tenant, run, figuresNow, seller: await maker.sweden() };
  }

  it('that reads the figure it leads to: the job writes once and does not start itself again', async () => {
    const discount = { formula: 'IF(AMOUNT(net_amount) > 75, 50, 0)' };
    const own = await owned([onTemplate('discount_percent', 'line', discount)]);
    const { id } = await own.maker.draft({ legal_entity: own.seller });
    await own.run();
    const stood = async () => {
      const [line] = await storedRows(own.tenant, 'rt_invoice_line', id);
      const versions = [(await storedInvoice(own.tenant, id)).version, line?.version];
      return { versions: versions.map(Number), net: line?.net_amount };
    };
    // The formula follows the figure in the same write, so each save turns the figure over, once.
    for (const _save of [1, 2]) {
      const { versions, net } = await stood();
      const [header = 0, line = 0] = versions;
      await own.maker.change('invoice', id, { note: `save ${header}` });
      await own.run();
      const other = net === 10_000 ? 5_000 : 10_000;
      expect(await stood()).toEqual({ versions: [header + 2, line + 1], net: other });
    }
    await expectEventPerVersion(own.tenant, id);
    // A version of formulas alone is not one of the system, which always writes a figure too.
    const [line] = await storedRows(own.tenant, 'rt_invoice_line', id);
    const at = [own.tenant, line?.id, Number(line?.version) + 1];
    await sql(
      own.tenant,
      `update tenant.rt_invoice_line set quantity = 3, version = $3::int
        where tenant_id = $1::uuid and id = $2::uuid`,
      at,
      true,
    );
    await sql(
      own.tenant,
      `insert into tenant.record_versions (tenant_id, type_id, record_id, version, action, changes)
       values ($1::uuid, $4::uuid, $2::uuid, $3::int, 'update', jsonb_build_object($5::text, '[0, 50]'::jsonb))`,
      [...at, TYPES.line, fieldId('line', 'discount_percent')],
      true,
    );
    const event = { typeId: TYPES.line, id: String(line?.id), version: at[2] as number };
    const ctx = delivery('record.updated', event, own.db);
    const commit: JobContext['commit'] = (change) => commitChange(own.db, change);
    await recalcInvoices({ ...ctx, tenantId: own.tenant, commit }, { adapter });
    expect([30_000, 15_000]).toContain((await stood()).net);
    await own.run();
  }, 60_000);

  it('that reads such a figure: no write of a posting, a payment or a credit starts the job again', async () => {
    // Settles after the second save: the line is then computed with the discount it leads to.
    const discount = { formula: 'IF(AMOUNT(net_amount) > 5, 50, 0)' };
    const own = await owned([onTemplate('discount_percent', 'line', discount)]);
    const { id } = await own.maker.draft({ legal_entity: own.seller, buyer_name: 'Kim Berg' });
    await own.run();
    await own.maker.change('invoice', id, { note: 'settled' });
    await own.run();
    /** What stands now, and again after the jobs: they must have written nothing. */
    const rests = async (document: string) => {
      const all = async () => [
        await storedInvoice(own.tenant, document),
        await storedRows(own.tenant, 'rt_invoice_line', document),
        await storedRows(own.tenant, 'rt_invoice_tax', document),
      ];
      const before = await all();
      const ran = await own.run();
      expect(ran.filter((r) => r.outcome !== 'done')).toEqual([]);
      expect(await all()).toEqual(before);
    };
    expect((await postDocument(own.member, { id })).refused).toBeNull();
    expect(await storedInvoice(own.tenant, id)).toMatchObject({ status: 'posted', total: 6_250 });
    await rests(id);
    // A payment and its voiding write the same document.
    const amount = SEK(1_000);
    const { id: payment } = await recordPayment(own.member, {
      documentId: id,
      paidOn: ISSUED,
      amount,
      method: 'bank',
      commandId: newId(),
    });
    expect(await storedInvoice(own.tenant, id)).toMatchObject({ paid_amount: 1_000 });
    await rests(id);
    await voidPayment(own.member, { id: payment, reason: 'Mistake' });
    await rests(id);
    // The draft of a credit note ends its runs too, and so does its posting, also for the invoice.
    const { id: note } = await creditInvoice(own.member, { id, commandId: newId() });
    await own.run();
    await rests(note);
    const outcome = await postDocument(own.member, { id: note });
    expect(outcome.refused).toBeNull();
    expect(await storedInvoice(own.tenant, note)).toMatchObject({ total: 6_250 });
    expect(await storedInvoice(own.tenant, id)).toMatchObject({ status: 'reversed' });
    await rests(note);
    await rests(id);
  }, 60_000);

  it('on what a credit note copies: the copy works its own value out, and credits what was posted', async () => {
    const own = await owned([
      onTemplate('discount_percent', 'line', { formula: 'IF(quantity > 1, 50, 0)' }),
      onTemplate('tax_code', 'line', { formula: '"S12"' }),
      onTemplate('buyer_reference', 'invoice', { formula: '"ref " & buyer_name' }),
    ]);
    const { id } = await own.maker.draft({ legal_entity: own.seller, buyer_name: 'Kim Berg' }, [
      { quantity: 2 },
    ]);
    expect((await postDocument(own.member, { id })).refused).toBeNull();
    const { id: note } = await creditInvoice(own.member, { id, commandId: newId() });
    expect(await own.figuresNow(note)).toEqual({ total: 11_200, issues: [] });
    expect((await postDocument(own.member, { id: note })).refused).toBeNull();
    expect(await storedInvoice(own.tenant, id)).toMatchObject({
      status: 'reversed',
      open_amount: 0,
    });
  }, 60_000);

  it('worked out only when shown, or not stored yet: no figures, and the reason, never a wrong sum', async () => {
    const issue = (path: string, code: string) => ({ total: null, issues: [{ path, code }] });
    const discounted = await owned([
      onTemplate('discount_percent', 'line', { formula: 'product.x_half' }),
    ]);
    const product = await discounted.member.store.create(TYPES.product, {
      values: { ...valuesOf('product', { name: 'Thing' }), [half.id]: 50 },
    });
    const at = { legal_entity: discounted.seller, buyer_name: 'Kim Berg' };
    const { id } = await discounted.maker.draft(at, [{ product: product.id }]);
    expect(await discounted.figuresNow(id)).toEqual(issue('lines', 'value_not_stored'));

    for (const [computed, code] of [
      [{ formula: 'x_like.name' }, 'value_not_stored'],
      [{ formula: 'x_like.name', stored: true }, 'value_not_ready'],
    ] as const) {
      const own = await owned([onTemplate('tax_code', 'product', computed)]);
      const { store } = own.member;
      const named = valuesOf('product', { name: 'S12' });
      const other = await store.create(TYPES.product, { values: named });
      const values = { ...valuesOf('product', { name: 'Thing' }), [like.id]: other.id };
      const line = { product: (await store.create(TYPES.product, { values })).id };
      const at = { legal_entity: own.seller, buyer_name: 'Kim Berg' };
      const asks = await own.maker.draft(at, [line]);
      expect(await own.figuresNow(asks.id)).toEqual(issue(`lines.${asks.lines[0]}`, code));
      // A line that says its code does not ask the product.
      await own.maker.change('line', asks.lines[0] as string, { tax_code: 'S25' });
      expect(await own.figuresNow(asks.id)).toEqual({ total: 12_500, issues: [] });
      // One that does again loses its figures.
      await own.maker.change('line', asks.lines[0] as string, { tax_code: null });
      expect(await own.figuresNow(asks.id)).toEqual(issue(`lines.${asks.lines[0]}`, code));
    }

    // The customer's country, asked while the invoice names none; and the invoice's own.
    const shown = { formula: 'IF(YEAR(TODAY()) > 2000, "SE", "NO")' };
    const buyers = await owned([onTemplate('country', 'company', shown)]);
    const header = { legal_entity: buyers.seller, customer: await buyers.maker.company() };
    const bought = await buyers.maker.draft(header);
    const buyer = issue('buyer_country', 'value_not_stored');
    expect(await buyers.figuresNow(bought.id)).toEqual(buyer);
    await buyers.maker.change('invoice', bought.id, { buyer_country: 'SE' });
    expect(await buyers.figuresNow(bought.id)).toEqual({ total: 12_500, issues: [] });
    const own = await owned([onTemplate('buyer_country', 'invoice', shown)]);
    const sold = await own.maker.draft({ legal_entity: own.seller });
    // What a posting would refuse besides is said with it.
    expect(await own.figuresNow(sold.id)).toEqual({
      total: null,
      issues: [{ path: 'buyer_name', code: 'required' }, ...buyer.issues],
    });
  }, 120_000);

  it('on the name of the buyer: calculate and the posting say the same, and nothing to who may not see what it is made of', async () => {
    const own = await owned([
      onTemplate('buyer_name', 'invoice', { formula: 'IF(ISBLANK(note), note, "To " & note)' }),
    ]);
    const { id } = await own.maker.draft({ legal_entity: own.seller });
    const missing = [{ path: 'buyer_name', code: 'required' }];
    const blind = await memberOf(own.w, adminWithout({ invoice: ['note'] }));
    const said = async (by: InvoicingContext) =>
      (await calculateInvoice(by, id, { adapter })).issues;
    expect(await said(own.member)).toEqual(missing);
    expect(await said(blind)).toEqual([]);
    expect((await postDocument(own.member, { id })).refused).toEqual(missing);
    await own.maker.change('invoice', id, { note: 'Kim' });
    expect([await said(own.member), await said(blind)]).toEqual([[], []]);
    expect((await postDocument(own.member, { id })).refused).toBeNull();
    expect(await storedInvoice(own.tenant, id)).toMatchObject({ buyer_name: 'To Kim' });
  }, 60_000);
});
