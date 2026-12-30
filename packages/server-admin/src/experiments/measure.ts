// The results of the units of the platform's tests (design part 43, 7.4; rules of the figures F3 to F8). A
// slice reads due units, asks their kind, and only then adds the values to the totals in one short
// transaction. Nobody waits for a kind: `experiment_unit_note` locks a visitor's row at a signup, and while
// the kind is asked no row is locked and no connection is held.
import { type AuthDb, authDb, type PlatformApi, platformApi, type SqlRunner } from '@erp/db';
import {
  addsOfSlice,
  askKind,
  goalOrder,
  isOpen,
  measuredKinds,
  measuringKind,
  OWN_SOURCE,
  type SettledUnit,
  SLICE,
  SLICE_UNIT_COLUMNS,
  type SliceUnit,
  settleUnits,
  sliceUnitOf,
  type TestRow,
} from '@erp/server/experiments';
import { readPlatformTest, tickTransaction } from './store.ts';

const SCOPE = 'platform';

/** The oldest due units, all with the same next goal: that of the one that waits longest (F4). */
async function dueUnits(
  db: SqlRunner,
  testId: string,
  now: Date,
  size: number,
): Promise<SliceUnit[]> {
  const rows = await db.query(
    `select ${SLICE_UNIT_COLUMNS} from platform.experiment_units
      where test_id = $1::uuid and counted and due_at <= $2::timestamptz
        and goals_done = (
          select u.goals_done from platform.experiment_units u
           where u.test_id = $1::uuid and u.counted and u.due_at <= $2::timestamptz
           order by u.due_at limit 1)
      order by due_at limit $3::int`,
    [testId, now.toISOString(), size],
  );
  return rows.map(sliceUnitOf);
}

/**
 * The write of a slice, in the caller's transaction: what these units add, and where they stand now. The
 * test's row is held against its end only: an ended test's figures stand still. Slices share that lock, and
 * a signup does not ask for it.
 */
async function write(
  tx: SqlRunner,
  test: TestRow,
  read: readonly SliceUnit[],
  values: ReadonlyMap<string, number | null>,
  now: Date,
): Promise<SettledUnit[]> {
  const [held] = await tx.query<{ state: TestRow['state'] }>(
    'select state from platform.experiments where id = $1::uuid for share',
    [test.id],
  );
  if (!held || !isOpen(held.state)) return [];
  // Only by the primary key: what may have changed since the read is compared in `settleUnits`.
  const locked = await tx.query(
    `select ${SLICE_UNIT_COLUMNS} from platform.experiment_units
      where test_id = $1::uuid and unit = any($2::text[])
        for update skip locked`,
    [test.id, read.map(({ unit }) => unit)],
  );
  const units = settleUnits(test.goals, read, locked.map(sliceUnitOf), values, now);
  const adds = addsOfSlice(units);
  if (adds.length > 0) {
    await tx.query(
      `insert into platform.experiment_totals as t
         (test_id, goal, stage, version, source, n, sum, squares, hits)
       select $1::uuid, r.goal, r.stage, r.version, $2, r.n, r.sum, r.squares, r.hits
         from rows from (jsonb_to_recordset($3::text::jsonb) as (
           goal text, stage int, version text, n bigint, sum numeric, squares numeric, hits bigint
         )) with ordinality as r(goal, stage, version, n, sum, squares, hits, place)
        order by r.place
       on conflict (test_id, goal, stage, version, source) do update
         set n = t.n + excluded.n, sum = t.sum + excluded.sum,
             squares = t.squares + excluded.squares, hits = t.hits + excluded.hits,
             updated_at = now()`,
      [test.id, OWN_SOURCE, JSON.stringify(adds)],
    );
  }
  if (units.length > 0) {
    await tx.query(
      `update platform.experiment_units u set goals_done = r.goals_done, due_at = r.due_at
         from unnest($2::text[], $3::int[], $4::timestamptz[]) as r(unit, goals_done, due_at)
        where u.test_id = $1::uuid and u.unit = r.unit`,
      [
        test.id,
        units.map(({ unit }) => unit),
        units.map(({ goalsDone }) => goalsDone),
        units.map(({ dueAt }) => dueAt),
      ],
    );
  }
  return units;
}

/**
 * Measures one slice of due units of a test: at most `size` (500), all for one goal. `settled`: the units that
 * moved on to their next goal, with a value or as missing; `postponed`: those that are asked again later;
 * `asked` counts also those another slice was faster with; `more`: the slice was full. A test that is not open
 * or whose results are handed in has none. A kind that throws or takes longer than `limitMs` is the error of
 * `askKind`, and then nothing was written.
 */
export async function measurePlatformSlice(
  testId: string,
  now: Date,
  deps: { db?: AuthDb; platform?: PlatformApi; limitMs?: number; size?: number } = {},
): Promise<{ settled: number; postponed: number; asked: number; more: boolean }> {
  const { db = authDb('admin'), platform = platformApi('admin'), limitMs } = deps;
  const size = Math.min(deps.size ?? SLICE, SLICE);
  const none = { settled: 0, postponed: 0, asked: 0, more: false };
  const test = await readPlatformTest(db, testId);
  const kind = measuringKind(test, SCOPE);
  if (!test || !kind) return none;
  const read = await dueUnits(db, test.id, now, size);
  const goal = read[0] && goalOrder(test.goals)[read[0].goalsDone];
  if (!goal) return none;

  const { values } = await askKind(kind, { scope: SCOPE, platform }, goal, read, limitMs);
  const units = await tickTransaction((tx) => write(tx, test, read, values, now), db);
  const settled = units.filter(({ adds }) => adds.length > 0).length;
  return {
    settled,
    postponed: units.length - settled,
    asked: read.length,
    more: read.length === size,
  };
}

/**
 * The open tests with a unit that is due now, the one that waits longest first; without `except`. Only tests
 * whose kind has `measure`: every unit has a `due_at`, also where the results are handed in, and those would
 * stand at the head of the list for ever.
 */
export async function dueTests(
  now: Date,
  limit: number,
  opts: { except?: readonly string[]; db?: AuthDb } = {},
): Promise<string[]> {
  const { except = [], db = authDb('admin') } = opts;
  const rows = await db.query<{ id: string }>(
    `select e.id::text as id from platform.experiments e
      cross join lateral (
        select u.due_at from platform.experiment_units u
         where u.test_id = e.id and u.counted and u.due_at <= $1::timestamptz
         order by u.due_at limit 1) oldest
      where e.state in ('running', 'waits', 'watching') and e.kind = any($2::text[])
        and e.id <> all($3::uuid[])
      order by oldest.due_at, e.id limit $4::int`,
    [now.toISOString(), measuredKinds(SCOPE), [...except], limit],
  );
  return rows.map(({ id }) => id);
}
