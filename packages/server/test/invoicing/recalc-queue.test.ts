// Which saves queue `invoicing.recalc` (T15US05a, repair of KINB9): those of a workspace with
// `invoicing.core`, whatever the record, and none of a workspace without it. Counted in the real queue, beside a job that takes every
// record event, so that "none" is never an event that was not delivered. That the figures follow
// each of these saves is `recalc.test.ts`.
import { commitChange, getTenantDb, type JsonObject, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { defineJob, jobEvent, onEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { InvoicingContext } from '../../src/invoicing/context.ts';
import { INVOICING_RECALC_JOB, registerInvoicingJobs } from '../../src/invoicing/jobs.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  type DocumentMaker,
  documentMaker,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  storedInvoice,
  TYPES,
  templateRole,
  vies,
} from './support.ts';

interface Own {
  w: InvoicingWorkspace;
  to: DocumentMaker;
  tenantId: string;
  seller: string;
}
async function owned(): Promise<Own> {
  const w = await invoicingWorkspace();
  const admin: InvoicingContext = await memberOf(w, templateRole('admin'));
  const to = documentMaker(w, admin);
  return { w, to, tenantId: w.ws.tenantId, seller: await to.sweden() };
}
let one: Own;

const PROBE = 'recalcqueue.probe';
const actor = { userId: null, staffId: null, requestId: 'recalc-queue' };

beforeAll(async () => {
  one = await owned();
}, 180_000);
beforeEach(async () => {
  resetJobs();
  registerInvoicingJobs({ adapter: vies() });
  const probe = defineJob({
    name: PROBE,
    queue: 'automation',
    feature: 'core',
    handler: async () => {},
  });
  onEvent('record.*', probe);
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
});

/** How many jobs ran for `tenantId`: of the recalc, and of the job that takes every record event. */
async function count(...tenantIds: string[]) {
  const ran = await runJobsUntilIdle({ tenantIds });
  expect(ran.filter((r) => r.outcome !== 'done')).toEqual([]);
  const of = (job: string, id: string) =>
    ran.filter((r) => r.job === job && r.tenantId === id).length;
  const counts = tenantIds.map((id) => ({
    recalc: of(INVOICING_RECALC_JOB, id),
    events: of(PROBE, id),
  }));
  for (const id of tenantIds) expect(await openEvents(id)).toBe(0);
  return counts;
}
const openEvents = async (tenantId: string): Promise<number> => {
  const rows = await getTenantDb(tenantId).read((tx) =>
    tx.query(
      `select 1 from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.processed_at is null and o.topic like 'record.%'`,
      [tx.tenantId],
    ),
  );
  return rows.length;
};
const send = (tenantId: string, topic: string, payload: JsonObject) =>
  commitChange(getTenantDb(tenantId), {
    actor,
    action: 'recalcqueue.send',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => [
      topic.startsWith('job.') ? jobEvent(topic.slice(4), payload) : { topic, payload },
    ],
  });
const netOf = async ({ tenantId }: Own, id: string) =>
  (await storedInvoice(tenantId, id)).net_total;

describe('a workspace', () => {
  it('with the feature: a record that is neither an invoice nor a line has one job, which ends at once', async () => {
    const { to, tenantId } = one;
    await count(tenantId);
    const company = await to.company();
    const product = await to.product();
    await to.change('company', company, { name: 'Another name' });
    await to.remove('product', product);
    await send(tenantId, 'record.updated', { typeId: TYPES.tax, id: newId(), version: 1 });
    await send(tenantId, 'record.updated', { typeId: newId(), id: newId(), version: 1 });
    expect(await count(tenantId)).toEqual([{ recalc: 6, events: 6 }]);
  });

  it('without the feature: no job for any record; switched on, the next save brings the figures', async () => {
    const { to, tenantId, seller } = one;
    await count(tenantId);
    let id = '';
    await overrideFeatures(tenantId, { 'invoicing.core': false });
    try {
      ({ id } = await to.draft({ legal_entity: seller }, [{}, {}]));
      await to.company();
      expect(await count(tenantId)).toEqual([{ recalc: 0, events: 4 }]);
    } finally {
      await overrideFeatures(tenantId, { 'invoicing.core': true });
    }
    // As before this repair: what was saved without the feature is not computed by switching it on.
    expect(await count(tenantId)).toEqual([{ recalc: 0, events: 0 }]);
    expect(await netOf(one, id)).toBeNull();
    await to.change('invoice', id, { note: 'x' });
    expect((await count(tenantId))[0]?.recalc).toBeGreaterThan(0);
    expect(await netOf(one, id)).toBe(20_000);
  });
});

describe('the figures follow', () => {
  it('each change of a line and of the header, the job`s own continuation, a line that comes back', async () => {
    const { to, tenantId, seller } = one;
    await count(tenantId);
    /** Runs the change and the jobs it leads to; a recalc for every event of the change. */
    const after = async (change: () => Promise<unknown>, saves: number) => {
      const answer = await change();
      const [got] = await count(tenantId);
      expect(got?.recalc).toBeGreaterThanOrEqual(saves);
      return answer;
    };
    const from = (await after(() => to.draft({ legal_entity: seller }), 2)) as {
      id: string;
      lines: string[];
    };
    const into = (await after(() => to.draft({ legal_entity: seller }), 2)) as { id: string };
    const line = (await after(() => to.line(from.id, { position: 2 }), 1)) as string;
    expect(await netOf(one, from.id)).toBe(20_000);
    await after(() => to.change('line', line, { quantity: 2 }), 1);
    expect(await netOf(one, from.id)).toBe(30_000);
    await after(() => to.change('line', line, { invoice: into.id }), 1);
    expect([await netOf(one, from.id), await netOf(one, into.id)]).toEqual([10_000, 30_000]);
    await after(() => to.remove('line', line), 1);
    expect(await netOf(one, into.id)).toBe(10_000);
    await after(() => to.change('invoice', from.id, { note: 'x' }), 1);
    // The continuation, and an event of a kind the store does not write yet.
    await after(
      () => send(tenantId, `job.${INVOICING_RECALC_JOB}`, { typeId: TYPES.invoice, id: from.id }),
      1,
    );
    await after(
      () => send(tenantId, 'record.restored', { typeId: TYPES.line, id: line, version: 9 }),
      1,
    );
    // A payload that names no type is the job's to judge.
    await after(() => send(tenantId, 'record.updated', {}), 1);
  }, 60_000);

  it('many lines at once, as an import saves them, between other records', async () => {
    const { to, tenantId, seller } = one;
    const { id } = await to.draft({ legal_entity: seller }, []);
    await count(tenantId);
    await Promise.all(Array.from({ length: 12 }, (_, i) => to.line(id, { position: i + 1 })));
    await Promise.all(Array.from({ length: 12 }, () => to.company()));
    const [got] = await count(tenantId);
    expect(got?.recalc).toBeGreaterThanOrEqual(12);
    expect(got?.recalc).toBe(got?.events);
    expect(await netOf(one, id)).toBe(120_000);
  }, 60_000);
});
