// TS9BS08: `totals.check` compares the stored totals of a tenant with its records once a day, over as
// many runs as that takes, replaces a rollup that is wrong, and deletes everything a tenant holds
// whose key was taken away. Runs as in totals-sync.test.ts.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { storedRollups } from '../../../records/src/store/rollup/index.ts';
import {
  announce,
  buildAll,
  definition,
  expectedRows,
  idOf,
  inChange,
  putRecords,
  record,
  rollupOf,
  rowsOf,
  startRollup,
  type TestRecord,
  trace,
} from '../../../records/test/rollup/support.ts';
import { TOTALS_CHECK_JOB } from '../../src/jobs/totals-check.ts';
import { TOTALS_SYNC_JOB } from '../../src/jobs/totals-sync.ts';
import {
  auditOf,
  loopQueue,
  runByEvent,
  seams,
  setKey,
  spoil,
  TYPE,
  tenantWith,
  totalsJobs,
} from './totals-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const HOUR_MS = 3_600_000;
const f = (key: string) => idOf(TYPE, key);
/** A row per number: a comparison takes 500 of them at a time. */
const byNumber = definition(TYPE, { dims: [f('number')], measures: [f('money')] });
const byText = definition(TYPE, { dims: [f('text')], measures: [f('number')] });

const many = (count: number): TestRecord[] =>
  Array.from({ length: count }, (_, i) =>
    record({ number: i, text: `secret ${i % 4}`, money: { amount: i, currency: 'EUR' } }),
  );

async function live(db: TenantDb, def: typeof byText, records?: TestRecord[]): Promise<string> {
  if (records) await putRecords(db, TYPE, records);
  const id = await startRollup(db, def);
  await buildAll(db, id, TYPE);
  return id;
}

/** How many members and rows the tenant holds, of all its rollups. */
const held = async (db: TenantDb) => {
  const [row] = await db.read((tx) =>
    tx.query<{ members: number; rows: number }>(
      `select (select count(*)::int from tenant.totals_rollup_members where tenant_id = $1::uuid) as members,
              (select count(*)::int from tenant.totals_rollup_rows where tenant_id = $1::uuid) as rows`,
      [tx.tenantId],
    ),
  );
  return row;
};

/** Moves the clock of the 20 hours. */
const later = (hours: number) => {
  const at = Date.now() + hours * HOUR_MS;
  seams.now = () => new Date(at);
};

totalsJobs();
const daily = loopQueue(TOTALS_CHECK_JOB);
const upkeep = loopQueue(TOTALS_SYNC_JOB);
afterEach(() => {
  delete seams.sliceMs;
  delete seams.now;
  delete seams.goOnMs;
  vi.restoreAllMocks();
});

describe('totals.check', () => {
  it('a sound rollup is checked once and left alone for 20 hours; its position among the records is kept', async () => {
    const db = await tenantWith('on');
    const id = await live(db, byText, many(2_100));
    expect((await runByEvent(db, TOTALS_CHECK_JOB)).outcomes).toEqual(['done']);
    const first = await rollupOf(db, id);
    expect(first).toMatchObject({ state: 'live', checkRow: null });
    expect(first.checkedAt).toBeInstanceOf(Date);
    // 2,000 records a day: the next day goes on after them.
    expect(first.checkAfter).not.toBeNull();
    expect(await auditOf(db, TOTALS_CHECK_JOB)).toEqual([{ checked: 1, rebuilt: 0, failed: 0 }]);

    const before = await trace(db, id);
    later(19);
    await runByEvent(db, TOTALS_CHECK_JOB);
    expect(await trace(db, id)).toEqual(before);
    later(21);
    await runByEvent(db, TOTALS_CHECK_JOB);
    const second = await rollupOf(db, id);
    expect(second.checkAfter).toBeNull();
    expect(second.checkedAt?.getTime()).toBeGreaterThan(first.checkedAt?.getTime() as number);
  }, 60_000);

  it('check-resumes: a comparison that needs several runs is finished, and a stop between two runs goes on where it was', async () => {
    const db = await tenantWith('on');
    const id = await live(db, byNumber, many(1_700));
    // One slice of 500 rows per run: every call is longer than the time of a run.
    seams.sliceMs = 0;
    await daily.start(db);
    expect(await daily.next(db)).toMatchObject({ outcome: 'again' });
    const [waiting] = await daily.waiting(db);
    expect(waiting).toMatchObject({ n: 1, delay: 0 });
    const one = await rollupOf(db, id);
    expect(one.checkRow).not.toBeNull();
    expect(one.checkedAt).toBeNull();

    // The loop stops here (its continuation is lost); the next day's start goes on from there.
    await daily.scratch.queue.complete('bulk', (await daily.take(db, 1)).id);
    expect(await daily.waiting(db)).toEqual([]);
    later(24);
    await daily.start(db);
    await daily.next(db);
    const two = await rollupOf(db, id);
    expect(two.checkRow).not.toBeNull();
    expect(two.checkRow?.kh.localeCompare(one.checkRow?.kh as string)).toBe(1);

    // Started by an event it does its slice and ends.
    expect((await runByEvent(db, TOTALS_CHECK_JOB)).outcomes).toEqual(['done']);
    const three = await rollupOf(db, id);
    expect(three.checkRow?.kh.localeCompare(two.checkRow?.kh as string)).toBe(1);
    expect(three.checkedAt).toBeNull();

    // The fourth slice is the last: 1,700 rows, and the members with it.
    expect(await daily.next(db)).toMatchObject({ outcome: 'done' });
    expect(await rollupOf(db, id)).toMatchObject({ state: 'live', checkRow: null });
    expect((await rollupOf(db, id)).checkedAt).toBeInstanceOf(Date);
    expect(await daily.waiting(db)).toEqual([]);
    expect(await auditOf(db, TOTALS_CHECK_JOB)).toHaveLength(4);
  }, 60_000);

  it('check-rebuild: check-log: a corrupted stored row and a corrupted member are found and rebuilt, and the lines hold ids and the kind only', async () => {
    const logged: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args.join(' ')));
    const db = await tenantWith('on');
    const records = many(60);
    const row = await live(db, byText, records);
    const member = await live(db, byNumber);
    await spoil(
      db,
      row,
      `update tenant.totals_rollup_rows set v = jsonb_set(v, '{${f('number')},"",0}', '987654')
        where tenant_id = $1::uuid and rollup_id = $2::uuid and k1 = '"secret 1"'`,
    );
    // The member and its stored row agree with each other, but not with the record.
    for (const table of ['totals_rollup_members', 'totals_rollup_rows']) {
      await spoil(
        db,
        member,
        `update tenant.${table} set v = jsonb_set(v, '{${f('money')},EUR,0}', '987654')
          where tenant_id = $1::uuid and rollup_id = $2::uuid and k1 = '7'`,
      );
    }
    expect((await runByEvent(db, TOTALS_CHECK_JOB)).outcomes).toEqual(['done']);
    for (const id of [row, member]) {
      expect(await rollupOf(db, id)).toMatchObject({ state: 'disabled', reason: 'mismatch' });
    }
    expect(await auditOf(db, TOTALS_CHECK_JOB)).toEqual([{ checked: 0, rebuilt: 2, failed: 0 }]);
    const line = (rollupId: string, kind: string) =>
      `totals.mismatch ${JSON.stringify({ tenantId: db.tenantId, rollupId, kind })}`;
    expect(logged.filter((l) => l.startsWith('totals.')).sort()).toEqual(
      [line(row, 'rows'), line(member, 'members')].sort(),
    );
    expect(logged.join('\n')).not.toMatch(/987654|secret/);

    // The next upkeep builds both anew and deletes the wrong ones.
    await upkeep.start(db);
    await upkeep.next(db);
    const now = await db.read((tx) => storedRollups(tx, { states: ['live'] }));
    expect(now.map((r) => r.defHash).sort()).toEqual([byText.defHash, byNumber.defHash].sort());
    for (const def of [byText, byNumber]) {
      const id = now.find((r) => r.defHash === def.defHash)?.id as string;
      expect(await rowsOf(db, id)).toEqual(expectedRows(TYPE, def, records));
    }
    for (const id of [row, member]) expect(await rowsOf(db, id)).toEqual([]);
  }, 60_000);

  it('a change upkeep has not applied yet is no difference, and a rollup upkeep is about to replace is not compared', async () => {
    const db = await tenantWith('on');
    const records = many(30);
    const id = await live(db, byText, records);
    const replaced = await live(db, byNumber);
    const one = records[2] as TestRecord;
    await putRecords(db, TYPE, [{ ...one, version: 2, values: { ...one.values, number: 77 } }]);
    await announce(db, TYPE, [one.id]);
    await inChange(db, (tx) =>
      tx.query(
        `update tenant.totals_rollups set def_hash = 'old' where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, replaced],
      ),
    );
    await runByEvent(db, TOTALS_CHECK_JOB);
    expect(await rollupOf(db, id)).toMatchObject({ state: 'live' });
    expect((await rollupOf(db, id)).checkedAt).toBeInstanceOf(Date);
    expect(await rollupOf(db, replaced)).toMatchObject({ state: 'live', checkedAt: null });
  }, 60_000);

  it('a comparison that fails keeps no other rollup from being compared, and the run fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = await tenantWith('on');
    const first = await live(db, byNumber, many(600));
    const second = await live(db, byText);
    // A currency that is no pair of numbers: the statement ends with an error of its own.
    await spoil(
      db,
      first,
      `update tenant.totals_rollup_rows set v = jsonb_set(v, '{${f('money')},EUR,0}', '"${newId()}"')
        where tenant_id = $1::uuid and rollup_id = $2::uuid and k1 = '3'`,
    );
    seams.sliceMs = 0;
    await daily.start(db);
    expect(await daily.next(db)).toMatchObject({ outcome: 'failed' });
    expect((await rollupOf(db, first)).checkedAt).toBeNull();
    expect((await rollupOf(db, second)).checkedAt).toBeInstanceOf(Date);
  }, 60_000);

  it('a comparison that fails slowly ends the run, which stores what it found; the retry begins with the next rollup', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = await tenantWith('on');
    const slow = await live(db, byNumber, many(60));
    const slower = await live(db, definition(TYPE, { dims: [f('number')], measures: [] }));
    const sound = await live(db, byText);
    for (const id of [slow, slower]) {
      await spoil(
        db,
        id,
        `update tenant.totals_rollup_rows set v = '{"${f('money')}": {"EUR": ["x", 1]}}'
          where tenant_id = $1::uuid and rollup_id = $2::uuid and k1 = '3'`,
      );
    }
    const checked = async () =>
      Promise.all(
        [slow, slower, sound].map(async (id) => (await rollupOf(db, id)).checkedAt !== null),
      );
    // Every failure counts as a slow one.
    seams.goOnMs = 0;
    await daily.start(db);
    const fetched = await daily.take(db, 0);
    const attempt = (n: number) => daily.run({ ...fetched, attempt: n });
    expect(await attempt(1)).toBe('failed');
    expect(await checked()).toEqual([false, false, false]);
    expect(await attempt(2)).toBe('failed');
    expect(await checked()).toEqual([false, false, false]);
    // The sound one first, then a failure: what was found is stored all the same.
    expect(await attempt(3)).toBe('failed');
    expect(await checked()).toEqual([false, false, true]);
    expect(await auditOf(db, TOTALS_CHECK_JOB)).toEqual([{ checked: 1, rebuilt: 0, failed: 0 }]);
  }, 60_000);

  it("key-off-purge: the key is taken away: after the next daily run no member or row is left in the tenant, and another tenant's stay", async () => {
    const db = await tenantWith('on');
    const other = await tenantWith('on');
    const records = many(1_200);
    const id = await live(db, byText, records);
    await startRollup(db, byNumber);
    const theirs = await live(other, byText, records);
    const before = await trace(other, theirs);
    await setKey(db, 'off');
    seams.sliceMs = 0;
    await daily.start(db);
    for (;;) {
      const ran = await daily.next(db);
      if (ran?.outcome !== 'again') {
        expect(ran?.outcome).toBe('done');
        break;
      }
      expect(ran.delay).toBe(0);
    }
    expect(await held(db)).toEqual({ members: 0, rows: 0 });
    const rollups = await db.read((tx) => storedRollups(tx));
    expect(rollups.map((r) => [r.state, r.reason])).toEqual([
      ['disabled', 'feature_off'],
      ['disabled', 'feature_off'],
    ]);
    expect(rollups[0]?.id).toBe(id);
    expect(await trace(other, theirs)).toEqual(before);
    expect(await held(other)).toEqual({ members: 1_200, rows: 4 });

    // Nothing left, and a tenant that never had the key: no change.
    const written = (await auditOf(db, TOTALS_CHECK_JOB)).length;
    expect((await runByEvent(db, TOTALS_CHECK_JOB)).outcomes).toEqual(['done']);
    expect(await auditOf(db, TOTALS_CHECK_JOB)).toHaveLength(written);
    const never = await tenantWith('off');
    expect((await runByEvent(never, TOTALS_CHECK_JOB)).outcomes).toEqual(['done']);
    expect(await auditOf(never, TOTALS_CHECK_JOB)).toEqual([]);
  }, 60_000);
});
