// The results of the units of a tenant's own tests (design part 43, 7.4; rules of the figures F3 to F8). As
// on the platform a slice reads due units, asks their kind, and only then adds the values to the totals. The
// write is one short change of the tenant; its figures, units and names never leave the tenant's rows.
import type { Actor, commitChange, SqlRunner, TenantDb } from '@erp/db';
import type { Goal } from '@erp/experiments';
import {
  addsOfSlice,
  askKind,
  measuredKinds,
  measuringKind,
  type SettledUnit,
  type SliceUnit,
  settleUnits,
  sliceUnitOf,
  TENANT_SLICE_UNIT_COLUMNS,
} from './measure.ts';
import { goalOrder, missingKey, OWN_SOURCE, SLICE } from './reading.ts';
import { isOpen, type TestRow } from './row.ts';
import { mustBeAllowed, readTenantTest } from './tenant-store.ts';

const SCOPE = 'tenant';
const ACTION = 'experiments.figures';

/** The oldest due units, all with the same next goal: that of the one that waits longest (F4). */
async function dueUnits(
  tx: SqlRunner,
  tenantId: string,
  testId: string,
  now: Date,
  size: number,
): Promise<SliceUnit[]> {
  const rows = await tx.query(
    `select ${TENANT_SLICE_UNIT_COLUMNS} from tenant.experiment_units
      where tenant_id = $1::uuid and test_id = $2::uuid and counted and due_at <= $3::timestamptz
        and goals_done = (
          select u.goals_done from tenant.experiment_units u
           where u.tenant_id = $1::uuid and u.test_id = $2::uuid
             and u.counted and u.due_at <= $3::timestamptz
           order by u.due_at limit 1)
      order by due_at limit $4::int`,
    [tenantId, testId, now.toISOString(), size],
  );
  return rows.map(sliceUnitOf);
}

/**
 * The write of a slice, inside its change: what these units add, and where they stand now. The test's row is
 * held against its end only: an ended test's figures stand still.
 */
async function write(
  tx: SqlRunner,
  tenantId: string,
  test: TestRow,
  read: readonly SliceUnit[],
  values: ReadonlyMap<string, number | null>,
  now: Date,
): Promise<SettledUnit[]> {
  const [held] = await tx.query<{ state: TestRow['state'] }>(
    'select state from tenant.experiments where tenant_id = $1::uuid and id = $2::uuid for share',
    [tenantId, test.id],
  );
  if (!held || !isOpen(held.state)) return [];
  // Only by the primary key: what may have changed since the read is compared in `settleUnits`.
  const locked = await tx.query(
    `select ${TENANT_SLICE_UNIT_COLUMNS} from tenant.experiment_units
      where tenant_id = $1::uuid and test_id = $2::uuid and unit = any($3::text[])
        for update skip locked`,
    [tenantId, test.id, read.map(({ unit }) => unit)],
  );
  const units = settleUnits(test.goals, read, locked.map(sliceUnitOf), values, now);
  const adds = addsOfSlice(units);
  if (adds.length > 0) {
    await tx.query(
      `insert into tenant.experiment_totals as t
         (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
       select $1::uuid, $2::uuid, r.goal, r.stage, r.version, $3, r.n, r.sum, r.squares, r.hits
         from rows from (jsonb_to_recordset($4::text::jsonb) as (
           goal text, stage int, version text, n bigint, sum numeric, squares numeric, hits bigint
         )) with ordinality as r(goal, stage, version, n, sum, squares, hits, place)
        order by r.place
       on conflict (tenant_id, test_id, goal, stage, version, source) do update
         set n = t.n + excluded.n, sum = t.sum + excluded.sum,
             squares = t.squares + excluded.squares, hits = t.hits + excluded.hits,
             updated_at = now()`,
      [tenantId, test.id, OWN_SOURCE, JSON.stringify(adds)],
    );
  }
  if (units.length > 0) {
    await tx.query(
      `update tenant.experiment_units u set goals_done = r.goals_done, due_at = r.due_at
         from unnest($3::text[], $4::int[], $5::timestamptz[]) as r(unit, goals_done, due_at)
        where u.tenant_id = $1::uuid and u.test_id = $2::uuid and u.unit = r.unit`,
      [
        tenantId,
        test.id,
        units.map(({ unit }) => unit),
        units.map(({ goalsDone }) => goalsDone),
        units.map(({ dueAt }) => dueAt),
      ],
    );
  }
  return units;
}

/** Ends the change of a slice that has nothing to write: another slice was faster, or the test ended. */
class NothingToWrite extends Error {
  constructor() {
    super('the slice has nothing to write');
  }
}

/** How many units of a slice moved on to their next goal, with a value or as missing. */
const settledOf = (units: readonly SettledUnit[]): number =>
  units.filter(({ adds }) => adds.length > 0).length;

/** The write as one change of the tenant. With nothing to write the change is rolled back: no audit row. */
async function commitSlice(
  db: TenantDb,
  commit: typeof commitChange,
  actor: Actor,
  test: TestRow,
  goal: Goal,
  apply: (tx: SqlRunner) => Promise<SettledUnit[]>,
): Promise<SettledUnit[]> {
  const missing = missingKey(goal.key);
  try {
    return await commit(db, {
      actor,
      action: ACTION,
      object: { kind: 'experiment', id: test.id },
      authorize: async () => mustBeAllowed(actor),
      validate: async () => {},
      apply: async (tx) => {
        const units = await apply(tx);
        if (units.length === 0) throw new NothingToWrite();
        return units;
      },
      // Codes and counts only: no value, no unit and no name of the test.
      audit: (units) => ({
        goal: goal.key,
        settled: settledOf(units),
        missing: units.filter(({ adds }) => adds.some((add) => add.goal === missing)).length,
      }),
      events: (units) => [
        { topic: ACTION, payload: { testId: test.id, settled: settledOf(units) } },
      ],
    });
  } catch (error) {
    if (error instanceof NothingToWrite) return [];
    throw error;
  }
}

/**
 * Measures one slice of due units of a tenant's test, as `measurePlatformSlice` does on the platform: at most
 * `size` (500), all for one goal. `settled`: the units that moved on to their next goal, with a value or as
 * missing; `postponed`: those that are asked again later; `asked` counts also those another slice was faster
 * with; `more`: the slice was full. A test that is not of this tenant, not open, or whose results are handed
 * in has none. A kind that throws or takes longer than `limitMs` is the error of `askKind`, and then nothing
 * was written.
 *
 * `commit` is `commitChange`, or in a job `(_db, change) => ctx.commit(change)`. The kind is asked before the
 * change: a change is cut off after five seconds, and a kind that reads through `db` needs a connection of
 * its own.
 */
export async function measureTenantSlice(
  db: TenantDb,
  commit: typeof commitChange,
  actor: Actor,
  testId: string,
  now: Date,
  opts: { limitMs?: number; size?: number } = {},
): Promise<{ settled: number; postponed: number; asked: number; more: boolean }> {
  // Also before the reads and the question, which are outside the change.
  mustBeAllowed(actor);
  const { tenantId } = db;
  const size = Math.min(opts.size ?? SLICE, SLICE);
  const none = { settled: 0, postponed: 0, asked: 0, more: false };
  const test = await readTenantTest(db, testId);
  const kind = measuringKind(test, SCOPE);
  if (!test || !kind) return none;
  const read = await db.read((tx) => dueUnits(tx, tenantId, test.id, now, size));
  const goal = read[0] && goalOrder(test.goals)[read[0].goalsDone];
  if (!goal) return none;

  const { values } = await askKind(kind, { scope: SCOPE, tenantId, db }, goal, read, opts.limitMs);
  const units = await commitSlice(db, commit, actor, test, goal, (tx) =>
    write(tx, tenantId, test, read, values, now),
  );
  const settled = settledOf(units);
  return {
    settled,
    postponed: units.length - settled,
    asked: read.length,
    more: read.length === size,
  };
}

/**
 * The tenant's open tests with a unit that is due now, the one that waits longest first; without `except`.
 * Only tests whose kind has `measure`: every unit has a `due_at`, also where the results are handed in.
 */
export async function dueTenantTests(
  db: TenantDb,
  now: Date,
  limit: number,
  opts: { except?: readonly string[] } = {},
): Promise<string[]> {
  const rows = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select e.id::text as id from tenant.experiments e
        cross join lateral (
          select u.due_at from tenant.experiment_units u
           where u.tenant_id = $1::uuid and u.test_id = e.id
             and u.counted and u.due_at <= $2::timestamptz
           order by u.due_at limit 1) oldest
        where e.tenant_id = $1::uuid and e.state in ('running', 'waits', 'watching')
          and e.kind = any($3::text[]) and e.id <> all($4::uuid[])
        order by oldest.due_at, e.id limit $5::int`,
      [db.tenantId, now.toISOString(), measuredKinds(SCOPE), [...(opts.except ?? [])], limit],
    ),
  );
  return rows.map(({ id }) => id);
}
