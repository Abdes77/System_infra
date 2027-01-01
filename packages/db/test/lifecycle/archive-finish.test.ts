// The owner's end of an archive run (`finishArchiveRuns`, docs/design/part-11.md 2.16) when its
// lease of 15 minutes ran out while it waited for the part (finding C12): `dropped` is said only of
// a run that is `done`, and a run that gives up leaves the mark `dropping` of another one, so a
// month that is gone can always be noted without SQL typed by hand. On one scratch database, whose
// old months hold no row; the expected counts are empty.
import type postgres from 'postgres';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { finishArchiveRuns } from '../../src/archive-drop.ts';
import { maintainDatedPartsOn } from '../../src/dated-parts.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dbs = scratchDatabases('erp_f18_finish_');
const CASE_MS = 30_000;
const OTHER_LEASE = `now() + interval '10 minutes'`;

/** Read once: a month that turns during the run changes no month of this file. */
const NOW = new Date();
const monthStart = (k: number): Date =>
  new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() + k, 1));

let db: ScratchDb;
let mig: postgres.Sql;
let month = -17;
let part = '';

beforeAll(async () => {
  db = await dbs.createMigrated();
  mig = db.connect('migrator');
  await maintainDatedPartsOn(mig, { from: monthStart(-22) });
}, SCRATCH_TIMEOUT_MS);

/** Each case has an old month of its own, copied and with no row. */
beforeEach(() => {
  const from = monthStart(month--);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  part = `tenant_time.audit_log_v2_y${from.getUTCFullYear()}m${String(from.getUTCMonth() + 1).padStart(2, '0')}`;
  db.psql(`delete from platform.archive_runs;
    insert into platform.archive_runs (database_id, part, period_from, period_to, state, copied_at)
    values ('main', '${part}', '${from.toISOString()}', '${to.toISOString()}', 'copied', now())`);
});

const setRun = (set: string) => db.psql(`update platform.archive_runs set ${set}`);
const run = () =>
  db.psql(
    `select state || ' ' || cursor::text || case when lease_until is null then '' else ' leased' end
       from platform.archive_runs`,
  );
const isGone = () => db.psql(`select to_regclass('${part}') is null`) === 't';
const about = () => ({ databaseId: 'main', part });
const finish = () => finishArchiveRuns({ env: db.env, look: async () => null });

/**
 * Runs `during` while another session reads the part, which refuses the drop its lock; with
 * `whole`, while it holds that table alone, so whoever reads it waits.
 */
async function reading<T>(during: (release: () => void) => Promise<T>, whole?: string): Promise<T> {
  const other = db.connect('migrator');
  let locked = () => {};
  let release = () => {};
  const ready = new Promise<void>((r) => {
    locked = r;
  });
  const released = new Promise<void>((r) => {
    release = r;
  });
  const holder = other.begin(async (tx) => {
    await tx.unsafe(
      whole
        ? `lock table ${whole} in access exclusive mode`
        : `lock table ${part} in access share mode`,
    );
    locked();
    await released;
  });
  await ready;
  try {
    return await during(release);
  } finally {
    release();
    await holder;
  }
}

/** Resolves once the run is marked `dropping`: its drop has begun, and waits for the part. */
async function untilDropping(): Promise<void> {
  const end = performance.now() + 5_000;
  while (!run().includes('dropping')) {
    if (performance.now() > end) throw new Error('the drop never began');
    await new Promise((r) => setTimeout(r, 5));
  }
}

describe('finishArchiveRuns after its lease ran out', () => {
  it(
    'a run that gives up leaves the mark of another one, whose month is then noted as dropped',
    async () => {
      // Another run marked the month and its lease ran out while it counted.
      setRun(`cursor = '{"dropping": true}', lease_until = now() - interval '1 minute'`);
      const gaveUp = await reading(finish);
      expect(gaveUp).toEqual([{ ...about(), outcome: 'waits', for: 'lock' }]);
      expect(run()).toBe('copied {"dropping": true}');
      // The other run drops the month, and its note finds a lease that is not its own.
      db.psql(`drop table ${part}`);
      expect(await finish()).toEqual([{ ...about(), outcome: 'dropped', rows: 0 }]);
      expect(run()).toBe('done {}');
    },
    CASE_MS,
  );

  it(
    'a run that lost its lease to one still at work does not say `dropped`; the next one does',
    async () => {
      const lost = await reading(async (release) => {
        const answer = finish();
        await untilDropping();
        setRun(`lease_until = ${OTHER_LEASE}`);
        release();
        return answer;
      });
      expect(isGone()).toBe(true);
      expect(lost).toEqual([{ ...about(), outcome: 'waits', for: 'other_run' }]);
      expect(run()).toBe('copied {"dropping": true} leased');
      setRun('lease_until = null');
      expect(await finish()).toEqual([{ ...about(), outcome: 'dropped', rows: 0 }]);
      expect(run()).toBe('done {}');
    },
    CASE_MS,
  );

  it(
    'a run whose lease another one took and gave back notes its own drop',
    async () => {
      const answer = await reading(async (release) => {
        const finished = finish();
        await untilDropping();
        setRun('lease_until = null');
        release();
        return finished;
      });
      expect(isGone()).toBe(true);
      expect(answer).toEqual([{ ...about(), outcome: 'dropped', rows: 0 }]);
      expect(run()).toBe('done {}');
    },
    CASE_MS,
  );

  it(
    'a run whose drop another one noted says `dropped` too',
    async () => {
      const answer = await reading(async (release) => {
        const finished = finish();
        await untilDropping();
        setRun(`state = 'done', lease_until = null, cursor = '{}'`);
        release();
        return finished;
      });
      expect(isGone()).toBe(true);
      expect(answer).toEqual([{ ...about(), outcome: 'dropped', rows: 0 }]);
      expect(run()).toBe('done {}');
    },
    CASE_MS,
  );

  it(
    'a run that lost its lease before its mark drops nothing',
    async () => {
      // Its look at the deletions waits, after the claim and before the mark.
      const answer = await reading(async (release) => {
        const finished = finish();
        const end = performance.now() + 5_000;
        while (!run().includes('leased')) {
          if (performance.now() > end) throw new Error('the run was never claimed');
          await new Promise((r) => setTimeout(r, 5));
        }
        setRun(`lease_until = ${OTHER_LEASE}`);
        release();
        return finished;
      }, 'platform.tenant_operations');
      expect(answer).toEqual([{ ...about(), outcome: 'waits', for: 'other_run' }]);
      expect(run()).toBe('copied {} leased');
      expect(isGone()).toBe(false);
    },
    CASE_MS,
  );

  it(
    'a refusal of a run that lost its lease is not said of the run of another',
    async () => {
      setRun(`expected = '{"00000000-0000-7000-8000-000000000001": 4}'`);
      const answer = await reading(async (release) => {
        const finished = finish();
        await untilDropping();
        setRun(`lease_until = ${OTHER_LEASE}`);
        release();
        return finished;
      });
      expect(isGone()).toBe(false);
      expect(answer).toEqual([{ ...about(), outcome: 'waits', for: 'other_run' }]);
      expect(run()).toBe('copied {"dropping": true} leased');
    },
    CASE_MS,
  );
});
