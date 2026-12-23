// A deleted record (Q41.1609): its origins go, its receipts forget the person and stay, and no repeat
// and no second read brings the person back. The jobs run through the real dispatcher and runner.
import { type TenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { cleanRecord, eraseOrigins } from '../../src/origins/clean.ts';
import { ORIGINS_CLEAN_JOB } from '../../src/origins/jobs.ts';
import { keepSlice } from '../../src/origins/keep.ts';
import { writeOrigin } from '../../src/origins/store.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { leadAttack } from '../advertising/leads/attacks/cases.ts';
import {
  ADMIN,
  actor,
  LEAD,
  LEAD_EMAIL,
  LEAD_NAME,
  type LeadTenant,
  leadTenant,
} from '../advertising/leads/support.ts';
import {
  arrival,
  asMigrator,
  countsOf,
  fieldsBox,
  inChange,
  insertRows,
  leftBox,
  PERSON,
  personKeys,
  plainTenant,
  receipt,
  receiptOf,
  rowsOf,
  tracesOf,
  write,
  writesOf,
} from './support.ts';

const NOW = '2026-03-12T10:00:00.000Z';
let t1: LeadTenant;
let db: TenantDb;
let store: RecordStore;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  t1 = await leadTenant('origclean');
  db = t1.db;
  const role = { kind: 'role', userId: null, roleId: ADMIN } as const;
  store = (await principalOf(db, role, 'origins-test')).store;
}, 120_000);
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
}, 30_000);

const attack = (given: ReturnType<typeof leadAttack>, run: () => Promise<void>) =>
  it(`${given.id}: ${given.title}`, run, 60_000);
const clean = (recordId: string, on = db, typeId = LEAD) =>
  cleanRecord(on, { typeId, recordId, now: NOW, actor });

/** Runs what waits for the tenant; answers the outcomes of `origins.clean`. */
const runJobs = async () =>
  (await runJobsUntilIdle({ tenantIds: [t1.tenantId] }))
    .filter((r) => r.job === ORIGINS_CLEAN_JOB)
    .map((r) => r.outcome);

/** Puts an event of the deletion into the tenant, as the record store writes it. */
const deletedEvent = (payload: { [key: string]: string }) =>
  inChange(db, async (tx) => {
    await writeEvent(tx, { topic: 'record.deleted', payload });
  });

/** A real lead record of the person, and what deletes it. */
async function lead() {
  const values = { [LEAD_NAME]: PERSON[0], [LEAD_EMAIL]: PERSON[1] };
  const { id } = await store.create(LEAD, { values });
  const row = await store.get(LEAD, id);
  if (!row) throw new Error('the lead cannot be read');
  return { id, remove: () => store.remove(LEAD, id, { expectedVersion: row.version }) };
}

async function put(over: Record<string, unknown>): Promise<string> {
  const row = receipt({ type_id: LEAD, ...over });
  expect(await insertRows(db, 'ads_lead_receipts', [row])).toBe(1);
  return row.id as string;
}

const forgotten = { record_id: null, left_box: null, fields_box: null, person_keys: null };
const open = {
  fields_box: fieldsBox,
  person_keys: personKeys,
  click_id: 'click-1',
  wait_reason: 'billing',
  error_code: 'shut',
};

describe('eraseOrigins, by the state of a receipt', () => {
  it.each(['new', 'waiting', 'writing'])('%s, the record made for it: ends done', async (state) => {
    const recordId = newId();
    const command_id = newId();
    const id = await put({ ...open, state, matched: false, record_id: recordId, command_id });
    expect(await clean(recordId)).toEqual({ origins: 0, receipts: 1 });
    const row = await receiptOf(db, id);
    expect(row).toMatchObject({ ...forgotten, state: 'done', click_id: null, wait_reason: null });
    expect(row).toMatchObject({ done_at: new Date(NOW), matched: false, type_id: LEAD });
    // The code it waited with goes with the reason, and the time is the one that was given.
    expect(row).toMatchObject({ error_code: null, updated_at: new Date(NOW) });
  });

  it.each(['new', 'waiting', 'writing'])(
    '%s, an old record found: keeps its state and looks again',
    async (state) => {
      const recordId = newId();
      const id = await put({
        ...open,
        state,
        matched: true,
        record_id: recordId,
        command_id: newId(),
      });
      expect(await clean(recordId)).toEqual({ origins: 0, receipts: 1 });
      const row = await receiptOf(db, id);
      expect(row).toMatchObject({ state, record_id: null, matched: null, command_id: null });
      expect(row).toMatchObject({ fields_box: fieldsBox, click_id: 'click-1', done_at: null });
      expect(row).toMatchObject({ wait_reason: 'billing' });
      // The keys keep a second lead of this person waiting only while this one is being written.
      expect(row?.person_keys).toEqual(state === 'writing' ? personKeys : null);
      // Another receipt of the person waits by this time, so it is the one that was given.
      expect(row).toMatchObject({ error_code: 'shut', updated_at: new Date(NOW) });
    },
  );

  it.each([
    ['done', true],
    ['done', false],
    ['test', null],
    ['refused', null],
    ['expired', null],
  ])('%s (matched %s): stays as it is without the person', async (state, matched) => {
    const recordId = newId();
    const done_at = '2026-03-10T09:05:00.000Z';
    const over = { state, matched, done_at, record_id: recordId, left_box: leftBox };
    const id = await put({ ...over, person_keys: personKeys });
    await clean(recordId);
    const row = await receiptOf(db, id);
    expect(row).toMatchObject({ ...forgotten, state, matched, done_at: new Date(done_at) });
  });

  it('leaves the receipts and origins of other records and types, and the day count', async () => {
    const recordId = newId();
    const mine = arrival({ typeId: LEAD, recordId, platform: 'meta' });
    await write(db, mine);
    await write(db, { ...mine, sourceKey: 'second' });
    const other = arrival({ typeId: LEAD });
    const sameId = arrival({ recordId });
    await write(db, other);
    await write(db, sameId);
    const kept = await put({ state: 'done', record_id: other.recordId, left_box: leftBox });
    const counts = await countsOf(db);
    expect(counts.length).toBeGreaterThan(0);
    expect(await clean(recordId.toUpperCase())).toEqual({ origins: 2, receipts: 0 });
    expect(await rowsOf(db, mine)).toEqual([]);
    expect(await rowsOf(db, other)).toHaveLength(1);
    expect(await rowsOf(db, sameId)).toHaveLength(1);
    expect(await receiptOf(db, kept)).toMatchObject({ left_box: leftBox });
    expect(await countsOf(db)).toEqual(counts);
  });

  it('is undone with the transaction of its caller', async () => {
    const row = arrival({ typeId: LEAD });
    await write(db, row);
    const id = await put({ state: 'done', record_id: row.recordId, left_box: leftBox });
    await expect(
      inChange(db, async (tx) => {
        expect(await eraseOrigins(tx, LEAD, row.recordId, NOW)).toEqual({
          origins: 1,
          receipts: 1,
        });
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await rowsOf(db, row)).toHaveLength(1);
    expect(await receiptOf(db, id)).toMatchObject({ left_box: leftBox });
  });

  it('takes an origin along that was being written when the record was deleted', async () => {
    const row = arrival({ typeId: LEAD });
    let written = () => {};
    const wrote = new Promise<void>((resolve) => {
      written = resolve;
    });
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const writing = inChange(db, async (tx) => {
      await writeOrigin(tx, row);
      written();
      await held;
    });
    await wrote;
    const cleaning = clean(row.recordId);
    // Until the writer ends, the cleaning waits for the lock it holds on this record.
    await expect
      .poll(async () => {
        const [lock] = await asMigrator<{ n: number }>(
          db.tenantId,
          `select count(*)::int as n from pg_locks l
            where l.locktype = 'advisory' and not l.granted
              and (l.classid::bigint << 32 | l.objid::bigint) =
                  hashtextextended('tenant.record_origins:' || $1 || ':' || $2 || ':' || $3, 0)`,
          [db.tenantId, LEAD, row.recordId],
        );
        return lock?.n;
      })
      .toBe(1);
    release();
    await writing;
    expect(await cleaning).toEqual({ origins: 1, receipts: 0 });
    expect(await rowsOf(db, row)).toEqual([]);
  });

  it('takes the receipts of a record in the order of their ids, so two at once cannot block', async () => {
    const recordId = newId();
    const [low, high] = [newId(), newId()].sort() as [string, string];
    // Written the other way round, so that the order of the table is not that of the ids.
    await put({ id: high, state: 'done', record_id: recordId, left_box: leftBox });
    await put({ id: low, state: 'done', record_id: recordId, left_box: leftBox });
    let cleaning: ReturnType<typeof clean> | undefined;
    await inChange(db, async (tx) => {
      const lock = (id: string) =>
        tx.query(
          `select 1 from tenant.ads_lead_receipts
            where tenant_id = $1::uuid and id = $2::uuid for update`,
          [tx.tenantId, id],
        );
      await lock(low);
      const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid', []);
      cleaning = clean(recordId);
      await expect
        .poll(async () => {
          const [waits] = await asMigrator<{ n: number }>(
            db.tenantId,
            `select count(distinct pid)::int as n from pg_locks
              where not granted and $1::int = any(pg_blocking_pids(pid))`,
            [own?.pid],
          );
          return waits?.n;
        })
        .toBe(1);
      expect(await lock(high)).toHaveLength(1);
    });
    expect(await cleaning).toEqual({ origins: 0, receipts: 2 });
  });
});

describe('the job origins.clean', () => {
  it('writes nothing for a record without origin and receipt', async () => {
    const before = await writesOf(db);
    expect(await clean(newId())).toEqual({ origins: 0, receipts: 0 });
    expect(await writesOf(db)).toBe(before);
  });

  it('changes nothing for a payload that names no record', async () => {
    const recordId = newId();
    const row = arrival({ typeId: LEAD, recordId });
    await write(db, row);
    await deletedEvent({ typeId: LEAD });
    await deletedEvent({ typeId: 'x', id: recordId });
    await deletedEvent({ typeId: LEAD, id: "x' or 1=1" });
    expect(await runJobs()).toEqual(['done', 'done', 'done']);
    expect(await rowsOf(db, row)).toHaveLength(1);
  }, 60_000);

  attack(leadAttack('leaks-13'), async () => {
    const r = await lead();
    const row = arrival({ typeId: LEAD, recordId: r.id, clickIds: { gclid: 'Marker-Leak-41' } });
    await write(db, row);
    await write(db, { ...row, sourceKey: 'second' });
    const id = await put({ ...open, state: 'done', record_id: r.id, left_box: leftBox });
    for (const value of PERSON) expect(await tracesOf(db)).toContain(value);

    await r.remove();
    expect(await runJobs()).toEqual(['done']);
    const after = await receiptOf(db, id);
    expect(after).toMatchObject({ ...forgotten, state: 'done' });
    const writes = await writesOf(db);
    await deletedEvent({ typeId: LEAD, id: r.id });
    expect(await runJobs()).toEqual(['done']);
    // The event of the test itself is an audit row and two events; the job adds none.
    expect(await writesOf(db)).toBe(writes + 3);
    expect(await receiptOf(db, id)).toEqual(after);
    expect(await rowsOf(db, row)).toEqual([]);

    // Only what other cases left with open answers may still name the person.
    const others = await asMigrator<{ id: string }>(
      db.tenantId,
      `delete from tenant.ads_lead_receipts
        where tenant_id = $1::uuid and id <> $2::uuid returning id::text`,
      [db.tenantId, id],
    );
    expect(others.length).toBeGreaterThan(0);
    const traces = await tracesOf(db);
    expect(traces).toContain('origins.clean');
    expect(traces).toContain('origins.cleaned');
    for (const value of PERSON) expect(traces).not.toContain(value);
  });

  attack(leadAttack('foreign-ids-14'), async () => {
    const t2 = await plainTenant();
    const row = arrival({ typeId: LEAD });
    await write(t2, row);
    await write(t2, { ...row, sourceKey: 'second' });
    const sealed = receipt({ type_id: LEAD, record_id: row.recordId, state: 'done' });
    await insertRows(t2, 'ads_lead_receipts', [{ ...sealed, left_box: leftBox }]);
    const before = await tracesOf(t2);
    const own = await tracesOf(db);

    await deletedEvent({ typeId: LEAD, id: row.recordId });
    expect(await runJobs()).toEqual(['done']);
    const erased = await inChange(db, (tx) => eraseOrigins(tx, LEAD, row.recordId, NOW));
    expect(erased).toEqual({ origins: 0, receipts: 0 });
    expect(await tracesOf(t2)).toBe(before);
    expect(await tracesOf(db)).toBe(own);
  });

  attack(leadAttack('role-19'), async () => {
    const r = await lead();
    const at = '2026-03-10T09:00:00.000Z';
    const a1 = { type_id: LEAD, external_lead_id: 'a1', platform_at: at, seen_at: at };
    const over = { state: 'done', matched: false, record_id: r.id, left_box: leftBox };
    const id = await put({ ...a1, ...over });
    await r.remove();
    expect(await runJobs()).toEqual(['done']);
    expect(await receiptOf(db, id)).toMatchObject({ state: 'done', record_id: null });

    const again = receipt({ ...a1, fields_box: fieldsBox });
    expect(await insertRows(db, 'ads_lead_receipts', [again])).toBe(0);
    await keepSlice(db, '2028-03-10T09:00:00.000Z', { actor });
    expect(await receiptOf(db, id)).toMatchObject({ state: 'done', record_id: null });
    expect(await insertRows(db, 'ads_lead_receipts', [again])).toBe(0);
  });

  attack(leadAttack('role-20'), async () => {
    const [r1, r3] = [await lead(), await lead()];
    const made = { ...open, matched: false };
    // q1: the record was made, the job was killed, and the bill was not paid when it ran again.
    const parked = { state: 'waiting', wait_reason: 'role', command_id: newId() };
    const q1 = await put({ ...made, ...parked, record_id: r1.id });
    const billing = await put({ ...made, ...parked, wait_reason: 'billing', record_id: r1.id });
    const q2 = await put({ ...made, state: 'new', record_id: r3.id, command_id: newId() });
    await r1.remove();
    await r3.remove();
    expect(await runJobs()).toEqual(['done', 'done']);

    // The reason has ended: what waits goes on.
    await inChange(db, (tx) =>
      tx.query(
        `update tenant.ads_lead_receipts set state = 'new', updated_at = now()
          where tenant_id = $1::uuid and state = 'waiting' returning 1`,
        [tx.tenantId],
      ),
    );
    for (const id of [q1, billing, q2]) {
      expect(await receiptOf(db, id)).toMatchObject({ ...forgotten, state: 'done' });
    }
  });

  attack(leadAttack('role-21'), async () => {
    const r1 = await lead();
    const q1 = await put({
      ...open,
      state: 'waiting',
      matched: true,
      record_id: r1.id,
      command_id: newId(),
    });
    await r1.remove();
    expect(await runJobs()).toEqual(['done']);
    expect(await receiptOf(db, q1)).toMatchObject({
      state: 'waiting',
      record_id: null,
      matched: null,
      command_id: null,
      fields_box: fieldsBox,
    });
  });
});
