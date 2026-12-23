// How long origins, receipts, day counts and forms are kept (Q41.1606, Q41.1628, Q41.1642): both sides
// of each period, slices, and no write when nothing is due. The tenants have no advertising.
import { type TenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { eraseOrigins } from '../../src/origins/clean.ts';
import { ORIGINS_KEEP_JOB } from '../../src/origins/jobs.ts';
import { type KeepOptions, keepSlice } from '../../src/origins/keep.ts';
import { actor } from '../advertising/leads/support.ts';
import {
  arrival,
  asMigrator,
  countsOf,
  fieldsBox,
  inChange,
  insertRows,
  leftBox,
  personKeys,
  plainTenant,
  receipt,
  receiptOf,
  rowsOf,
  write,
  writesOf,
} from './support.ts';

const AT = '2026-03-10T09:00:00.000Z';
// 120 days, 60 days and 25 months after AT, and the last instant before each.
const [DAY_120, BEFORE_120] = ['2026-07-08T09:00:00.000Z', '2026-07-08T08:59:59.999Z'];
const [DAY_60, BEFORE_60] = ['2026-05-09T09:00:00.000Z', '2026-05-09T08:59:59.999Z'];
const [MONTH_25, BEFORE_25] = ['2028-04-10T09:00:00.000Z', '2028-04-10T08:59:59.999Z'];

let db: TenantDb;
beforeAll(() => {
  resetJobs();
  registerServerJobs();
});
beforeEach(async () => {
  db = await plainTenant();
}, 30_000);
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
}, 30_000);

const keep = (now: string, over: Partial<KeepOptions> = {}) =>
  keepSlice(db, now, { actor, ...over });

/** At `now` nothing is due, and nothing is written: no row, audit row or event. */
async function nothingAt(now: string) {
  const before = await writesOf(db);
  expect(await keep(now)).toEqual({ counts: {}, more: false });
  expect(await writesOf(db)).toBe(before);
}

async function put(over: Record<string, unknown>): Promise<string> {
  const row = receipt({ platform_at: AT, seen_at: AT, ...over });
  await insertRows(db, 'ads_lead_receipts', [row]);
  return row.id as string;
}

const count = async (table: string): Promise<number> => {
  const [row] = await asMigrator<{ n: number }>(
    db.tenantId,
    `select count(*)::int as n from tenant.${table} where tenant_id = $1::uuid`,
    [db.tenantId],
  );
  return row?.n ?? -1;
};

describe('origins', () => {
  it('empties click ids, landing and referrer 120 days after the arrival, once', async () => {
    const row = arrival({ at: AT });
    await write(db, row);
    const [before] = await rowsOf(db, row);
    await nothingAt(BEFORE_120);
    expect(await rowsOf(db, row)).toEqual([before]);
    expect(await keep(DAY_120)).toEqual({ counts: { originsEmptied: 1 }, more: false });
    expect(await rowsOf(db, row)).toEqual([
      { ...before, clickIds: {}, landing: null, referrerHost: null },
    ]);
    await nothingAt(DAY_120);
  });

  it.each([
    ['a click id', { landing: null, referrerHost: null }],
    ['a landing', { clickIds: {}, referrerHost: null }],
    ['a referrer', { clickIds: {}, landing: null }],
  ])('empties a row that holds only %s', async (_, over) => {
    await write(db, arrival({ at: AT, ...over }));
    expect(await keep(DAY_120)).toMatchObject({ counts: { originsEmptied: 1 } });
  });

  it('deletes the row after 25 months', async () => {
    const row = arrival({ at: AT, clickIds: {}, landing: null, referrerHost: null });
    await write(db, row);
    await nothingAt(BEFORE_25);
    expect(await keep(MONTH_25)).toEqual({ counts: { originsDeleted: 1 }, more: false });
    expect(await rowsOf(db, row)).toEqual([]);
  });
});

describe('receipts', () => {
  const full = { fields_box: fieldsBox, person_keys: personKeys, click_id: 'click-1' };

  it.each(['new', 'writing', 'waiting'])(
    '%s without a record expires 60 days after it was received',
    async (state) => {
      const id = await put({ ...full, state });
      const before = await receiptOf(db, id);
      await nothingAt(BEFORE_60);
      expect(await receiptOf(db, id)).toEqual(before);
      expect(await keep(DAY_60)).toEqual({ counts: { receiptsExpired: 1 }, more: false });
      const row = await receiptOf(db, id);
      const emptied = { fields_box: null, person_keys: null, click_id: null };
      expect(row).toMatchObject({ ...emptied, state: 'expired' });
      expect((row?.updated_at as Date) > (before?.updated_at as Date)).toBe(true);
      await nothingAt(DAY_60);
      // The row itself stays, so that the lead does not come in again, and goes with the others.
      await nothingAt(BEFORE_25);
      expect(await keep(MONTH_25)).toMatchObject({ counts: { receiptsDeleted: 1 } });
      expect(await receiptOf(db, id)).toBeUndefined();
    },
  );

  it.each(['new', 'writing', 'waiting'])('%s with a record never expires', async (state) => {
    const over = { ...full, state, type_id: newId(), record_id: newId(), matched: false };
    const id = await put(over);
    const before = await receiptOf(db, id);
    await nothingAt(DAY_60);
    await nothingAt('2036-03-10T09:00:00.000Z');
    expect(await receiptOf(db, id)).toEqual(before);
  });

  it.each(['done', 'test', 'refused', 'expired'])('%s goes after 25 months', async (state) => {
    const id = await put({ state });
    await nothingAt(BEFORE_25);
    expect(await keep(MONTH_25)).toEqual({ counts: { receiptsDeleted: 1 }, more: false });
    expect(await receiptOf(db, id)).toBeUndefined();
  });

  it('one with a left_box stays as long as its record', async () => {
    const [typeId, recordId] = [newId(), newId()];
    const over = { state: 'done', left_box: leftBox, type_id: typeId, record_id: recordId };
    const id = await put(over);
    await nothingAt('2036-03-10T09:00:00.000Z');
    expect(await receiptOf(db, id)).toMatchObject({ left_box: leftBox });
    await inChange(db, (tx) => eraseOrigins(tx, typeId, recordId, MONTH_25));
    expect(await keep(MONTH_25)).toMatchObject({ counts: { receiptsDeleted: 1 } });
  });
});

describe('day counts and forms', () => {
  it('a day count goes 25 months after its day', async () => {
    const keys = { account_key: '', campaign_key: '', ad_group_key: '', ad_key: '' };
    const day = { platform: 'meta', leads: 3, ...keys };
    await insertRows(db, 'ads_lead_days', [
      { ...day, day: '2026-03-10' },
      { ...day, day: '2026-03-11' },
    ]);
    await nothingAt('2028-04-09T23:59:59.999Z');
    expect(await keep('2028-04-10T00:00:00.000Z')).toEqual({
      counts: { dayCountsDeleted: 1 },
      more: false,
    });
    expect((await countsOf(db)).map((c) => c.day)).toEqual(['2026-03-11']);
  });

  it('a form goes when the platform has not listed it for 25 months', async () => {
    const form = (over: object) => ({
      id: newId(),
      platform: 'meta',
      scope_id: '510001',
      account_id: newId(),
      external_id: newId(),
      name: '',
      ours: false,
      active: true,
      reading: true,
      not_taken: 0,
      created_at: AT,
      updated_at: AT,
      ...over,
    });
    // Seen last at AT; seen a day later although older; never seen, written at AT.
    await insertRows(db, 'ads_lead_forms', [
      form({ created_at: '2025-01-01T00:00:00Z', seen_at: AT }),
      form({ seen_at: '2026-03-11T09:00:00.000Z' }),
      form({ seen_at: null }),
    ]);
    await nothingAt(BEFORE_25);
    expect(await keep(MONTH_25)).toEqual({ counts: { formsDeleted: 2 }, more: false });
    expect(await count('ads_lead_forms')).toBe(1);
  });
});

describe('slices', () => {
  const many = (n: number, over: object = {}) =>
    insertRows(
      db,
      'ads_lead_receipts',
      Array.from({ length: n }, () => receipt({ state: 'done', seen_at: '2020-01-01Z', ...over })),
    );

  it('takes 2,500 rows in slices of 1,000, and goes on after a stop between two', async () => {
    await many(2500);
    expect(await keep(MONTH_25)).toEqual({ counts: { receiptsDeleted: 1000 }, more: true });
    // The process stopped here. The job of the next day finds what is left.
    expect(await count('ads_lead_receipts')).toBe(1500);
    const before = await writesOf(db);
    await inChange(db, async (tx) => {
      await writeEvent(tx, { topic: `job.${ORIGINS_KEEP_JOB}`, payload: {} });
    });
    const ran = await runJobsUntilIdle({ tenantIds: [db.tenantId] });
    const outcomes = ran.filter((r) => r.job === ORIGINS_KEEP_JOB).map((r) => r.outcome);
    expect(outcomes).toEqual(['again', 'done']);
    expect(await count('ads_lead_receipts')).toBe(0);
    // Two slices of an audit row and an event each, beside the three rows of the test's own event.
    expect(await writesOf(db)).toBe(before + 3 + 4);
  }, 60_000);

  it('counts the rows of all rules together', async () => {
    await many(3);
    await write(db, arrival({ at: AT }));
    await write(db, arrival({ at: AT }));
    await write(db, arrival({ at: '2028-01-01T00:00:00.000Z' }));
    const at = { now: '2028-06-01T00:00:00.000Z', rows: 4 };
    expect(await keep(at.now, at)).toEqual({
      counts: { originsDeleted: 2, originsEmptied: 1, receiptsDeleted: 1 },
      more: true,
    });
    expect(await keep(at.now, at)).toEqual({ counts: { receiptsDeleted: 2 }, more: false });
  });

  it('ends between two rules when its time is up, after at least one', async () => {
    await many(1);
    await write(db, arrival({ at: AT }));
    const stop = () => true;
    expect(await keep(MONTH_25, { stop })).toEqual({ counts: { originsDeleted: 1 }, more: true });
    expect(await keep(MONTH_25, { stop })).toEqual({ counts: { receiptsDeleted: 1 }, more: false });
    await nothingAt(MONTH_25);
  });

  it('leaves a row that is being written now and takes it the next time', async () => {
    const id = await put({ state: 'waiting' });
    await put({ state: 'waiting' });
    await inChange(db, async (tx) => {
      await tx.query(
        `select 1 from tenant.ads_lead_receipts
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, id],
      );
      expect(await keep(DAY_60)).toMatchObject({ counts: { receiptsExpired: 1 } });
    });
    expect(await receiptOf(db, id)).toMatchObject({ state: 'waiting' });
    expect(await keep(DAY_60)).toMatchObject({ counts: { receiptsExpired: 1 } });
  });

  it('touches no other tenant', async () => {
    const other = await plainTenant();
    const row = arrival({ at: AT });
    await write(other, row);
    const before = await rowsOf(other, row);
    await write(db, row);
    expect(await keep(MONTH_25)).toMatchObject({ counts: { originsDeleted: 1 } });
    expect(await rowsOf(other, row)).toEqual(before);
  });
});

it('is scheduled once a day', () => {
  const schedule = registeredSchedules().find((s) => s.name === ORIGINS_KEEP_JOB);
  expect(schedule).toMatchObject({ everySeconds: 86_400 });
  expect(schedule?.job).toMatchObject({ queue: 'bulk', feature: 'core' });
});
