// The owner's drop looks for the files of a month before it drops it (`finishArchiveRuns` with
// `look`; docs/DECISIONS.md, "Keeper, archive files"): without a look, with one that cannot tell and
// with one that finds a fault the part stays with every row, and the run is left so that a later
// run, or a retry, brings it to its end. The look itself is archive-keep-drop.test.ts of
// packages/server-admin. On one scratch database; each case has an old month of its own with rows.
import type postgres from 'postgres';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../../../../tools/db/parts.mjs';
import {
  type ArchivedMonth,
  finishArchiveRuns,
  type LookAtArchive,
  retryArchiveRun,
} from '../../src/archive-drop.ts';
import { maintainDatedPartsOn } from '../../src/dated-parts.ts';
import { newId } from '../../src/id.ts';
import { idAt } from '../dated/parts-support.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dbs = scratchDatabases('erp_keep_look_');
const CASE_MS = 30_000;
const TENANT = newId();

let db: ScratchDb;
let mig: postgres.Sql;
let k = -16;
let from: Date;
let to: Date;
let part = '';

/** Read once: a month that turns during the run changes no month of this file. */
const NOW = new Date();
const monthStart = (n: number): Date =>
  new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() + n, 1));
const partName = (at: Date) =>
  `tenant_time.audit_log_v2_y${at.toISOString().slice(0, 7).replace('-', 'm')}`;

beforeAll(async () => {
  db = await dbs.createMigrated();
  mig = db.connect('migrator');
  await maintainDatedPartsOn(mig, { from: monthStart(-26) });
}, SCRATCH_TIMEOUT_MS);

/** An old month with three rows of one tenant, copied by the first copy. */
beforeEach(async () => {
  from = monthStart(k--);
  to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  part = partName(from);
  db.psql(`delete from platform.archive_runs;
    insert into platform.archive_runs
      (database_id, part, period_from, period_to, state, copied_at, expected)
    values ('main', '${part}', '${from.toISOString()}', '${to.toISOString()}', 'copied', now(),
            '{"${TENANT}": 3}')`);
  await mig.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [TENANT]);
    await tx.unsafe(
      `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id, detail)
       select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.plant', 'test', g::text, '{}'
         from generate_series(1, 3) g`,
      [TENANT, new Date(from.getTime() + 86_400_000).toISOString()],
    );
  });
});

const run = () =>
  db.psql(
    `select state || ' ' || coalesce(error_code, '-') || ' ' || cursor::text
            || case when lease_until is null then '' else ' leased' end from platform.archive_runs`,
  );
/** The rows of the month in the database; null once its part is gone. */
const rowsLeft = (): number | null =>
  db.psql(`select to_regclass('${part}') is null`) === 't'
    ? null
    : Number(db.psql(`select count(*) from ${part}`));
const about = () => ({ databaseId: 'main', part });
const finish = (look?: LookAtArchive | null) => finishArchiveRuns({ env: db.env, look });
const setRun = (set: string) => db.psql(`update platform.archive_runs set ${set}`);

/** `pnpm db:parts` with this look; its lines. */
async function parts(argv: string[], look?: LookAtArchive | null) {
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l), look };
  return { code: await main(argv, io, db.env), out, err };
}

describe('the drop of an archived month', () => {
  it(
    'does not happen when nobody looks for its files, and the run waits as it is',
    async () => {
      const unseen = [{ ...about(), outcome: 'unseen', why: 'no_store' }];
      expect(await finish()).toEqual(unseen);
      expect(await finish(null)).toEqual(unseen);
      expect(run()).toBe('copied - {}');
      expect(rowsLeft()).toBe(3);
      expect(await finish(async () => null)).toEqual([{ ...about(), outcome: 'dropped', rows: 3 }]);
      expect(rowsLeft()).toBeNull();
    },
    CASE_MS,
  );

  it(
    'happens once the look, given the month and its rows, finds nothing wrong',
    async () => {
      const asked: ArchivedMonth[] = [];
      const answer = await finish(async (month, query) => {
        asked.push(month);
        expect(rowsLeft()).toBe(3);
        expect(await query('select $1::text as said', ['yes'])).toEqual([{ said: 'yes' }]);
        return null;
      });
      expect(answer).toEqual([{ ...about(), outcome: 'dropped', rows: 3 }]);
      expect(asked).toEqual([
        { periodFrom: from.toISOString(), periodTo: to.toISOString(), expected: { [TENANT]: 3 } },
      ]);
      expect(run()).toBe('done - {}');
    },
    CASE_MS,
  );

  it.each(['archive_file_missing', 'archive_file_size'] as const)(
    'is refused for %s, and each retry gives the next copy a number of its own',
    async (code) => {
      const refused = await finish(async () => ({ code, detail: 'the file x' }));
      expect(refused).toEqual([{ ...about(), outcome: 'refused', code, detail: 'the file x' }]);
      expect(run()).toBe(`failed ${code} {}`);
      expect(rowsLeft()).toBe(3);

      const retry = () => retryArchiveRun({ env: db.env, databaseId: 'main', part });
      expect(await retry()).toBe(true);
      expect(run()).toBe('queued - {"attempt": 2}');
      expect(await retry()).toBe(false);
      // Refused once more: the number stays through the owner's run.
      setRun(`state = 'copied', expected = '{"${TENANT}": 3}'`);
      await finish(async () => ({ code, detail: 'the file y' }));
      expect(run()).toBe(`failed ${code} {"attempt": 2}`);
      expect(await retry()).toBe(true);
      expect(run()).toBe('queued - {"attempt": 3}');
      setRun(`state = 'copied', expected = '{"${TENANT}": 3}'`);
      expect(await finish(async () => null)).toEqual([{ ...about(), outcome: 'dropped', rows: 3 }]);
      expect(run()).toBe('done - {"attempt": 3}');
    },
    CASE_MS,
  );

  it(
    'that is refused after its number was lost gives the next copy one that no file had',
    async () => {
      db.psql(`insert into platform.retained_archives (id, tenant_id, kind, source, object_key,
          period_from, period_to, rows, bytes, sha256, expires_at, removed_at)
        select gen_random_uuid(), '${TENANT}', 'audit', 'archive',
               'retained/${TENANT}/audit/${from.toISOString().slice(0, 7)}-archive' || n || '.jsonl.gz',
               '${from.toISOString()}', '${to.toISOString()}', 3, 1, 'x', now(), now()
          from unnest(array['', '-2', '-10']) n`);
      setRun(`state = 'failed'`);
      expect(await retryArchiveRun({ env: db.env, databaseId: 'main', part })).toBe(true);
      expect(run()).toBe('queued - {"attempt": 11}');
    },
    CASE_MS,
  );

  it(
    'waits when the look cannot tell',
    async () => {
      const answer = await finish(async () => {
        throw new Error('the store is away');
      });
      expect(answer).toEqual([
        { ...about(), outcome: 'unseen', why: 'store_failed', message: 'the store is away' },
      ]);
      expect(run()).toBe('copied - {}');
      expect(rowsLeft()).toBe(3);
    },
    CASE_MS,
  );

  it(
    'that was done before its note was written is noted without a look',
    async () => {
      setRun(`cursor = '{"dropping": true}'`);
      db.psql(`drop table ${part}`);
      expect(await finish()).toEqual([{ ...about(), outcome: 'dropped', rows: 3 }]);
      expect(run()).toBe('done - {}');
    },
    CASE_MS,
  );
});

describe('pnpm db:parts', () => {
  it(
    'says that it has no ops store, drops nothing, makes the parts all the same and exits 1',
    async () => {
      const old = monthStart(-27);
      const made = await parts(['--from', old.toISOString().slice(0, 10)], undefined);
      expect(made.err).toEqual([
        `db:parts: database main: archive ${part}: not dropped: no ops store here to look for its files in (set OPS_S3_BUCKET)`,
      ]);
      expect(made.code).toBe(1);
      expect(made.out.join('\n')).toContain(`database main: created ${partName(old)}`);
      expect(db.psql(`select to_regclass('${partName(old)}') is not null`)).toBe('t');
      expect(run()).toBe('copied - {}');
      expect(rowsLeft()).toBe(3);
    },
    CASE_MS,
  );

  it(
    'names the file that is missing, or what kept it from looking',
    async () => {
      const line = `db:parts: database main: archive ${part}:`;
      const away = await parts([], async () => {
        throw new Error('away');
      });
      expect(away).toMatchObject({
        code: 1,
        err: [`${line} not dropped: its files could not be looked for (away)`],
      });
      const missing = await parts([], async () => ({
        code: 'archive_file_missing',
        detail: 'the file x is not in the ops store',
      }));
      expect(missing).toMatchObject({
        code: 1,
        err: [`${line} refused archive_file_missing (the file x is not in the ops store)`],
      });
      expect(rowsLeft()).toBe(3);
    },
    CASE_MS,
  );
});
