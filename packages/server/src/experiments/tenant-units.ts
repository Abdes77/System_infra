// Who got which version of a tenant's own test (design part 43, 7.3), noted inside the caller's own
// `commitChange`: the unit's row stands or falls with what the version did.
import type { Row, TenantWriteTx } from '@erp/db';
import type { Draw, OpenTest, VersionKey } from '@erp/experiments';
import { ExperimentError } from './errors.ts';
import { isOpen, isTestId, TEST_COLUMNS, type TestRow, testRowOf } from './row.ts';
import { checkUnit } from './unit-name.ts';

const MAX_ROWS = 500;
const HOUR = 3_600_000;
/** The last moment that is written as a time: PostgreSQL reads no ISO year above 9999. */
const LAST_TIME = Date.UTC(9999, 0);

interface UnitInput {
  unit: string;
  version: VersionKey;
  stage: number;
  /** When the unit met its version; ISO, UTC. */
  seenAt: string;
}
type StoredUnit = { unit: string } & Draw;
type Intake = Pick<OpenTest, 'state' | 'intakeUntil'>;

/** Before which time the test takes new units, as its state is now; ISO, UTC. Null: it takes none. */
export function takesUnitsUntil(test: Intake): string | null {
  if (test.state === 'watching') return new Date(LAST_TIME).toISOString();
  return test.state === 'running' ? test.intakeUntil : null;
}

/** Whether the test takes a new unit at `at`, in milliseconds. */
export function takesNewUnits(test: Intake, at: number): boolean {
  const until = takesUnitsUntil(test);
  return until !== null && at < Date.parse(until);
}

/** Whether the test took new units at `seen`. */
function tookUnits(test: TestRow, seen: number, now: number): boolean {
  const { state, startedAt, intakeUntil } = test;
  if (!isOpen(state) || startedAt === null || intakeUntil === null) return false;
  if (!(seen >= Date.parse(startedAt) && seen <= now)) return false;
  return takesNewUnits({ state, intakeUntil }, seen);
}

/** The rows to write: those that hold, the first of each unit, in the order of the units. */
function rowsToWrite(test: TestRow, rows: readonly UnitInput[], now: number) {
  const firstGoal = Math.min(...test.goals.map((goal) => goal.afterHours)) * HOUR;
  const found = new Map<string, object>();
  for (const { unit, version, stage, seenAt } of rows) {
    const seen = Date.parse(seenAt);
    const share = test.stages.find((s) => s.no === stage)?.shares[version] ?? 0;
    if (found.has(unit) || !(share > 0) || !tookUnits(test, seen, now)) continue;
    found.set(unit, {
      unit,
      version,
      stage,
      share,
      seen_at: new Date(seen).toISOString(),
      due_at: new Date(Math.min(seen + firstGoal, LAST_TIME)).toISOString(),
    });
  }
  // Always in one order, so that two changes with the same units do not wait for each other.
  return [...found].sort(([x], [y]) => (x < y ? -1 : 1)).map(([, row]) => row);
}

/**
 * Notes which version units of the tenant's test `testId` got: at most 500 rows (`too_many`), an
 * unknown test is `not_found`, a bad name of a unit a `TypeError`, each before anything is written.
 * Taken are the rows whose version has a share in their stage, seen while the test took new units
 * and not later than now; the others are left out. A unit that has a row keeps it.
 *
 * `stored` is what is stored now for every unit of the call that has a row. It may be another
 * version than the caller drew: the caller goes on with the stored one.
 */
export async function noteTenantUnits(
  tx: TenantWriteTx,
  testId: string,
  rows: readonly UnitInput[],
  opts: { now?: Date } = {},
): Promise<{ added: number; stored: readonly StoredUnit[] }> {
  if (rows.length > MAX_ROWS) throw new ExperimentError('too_many');
  for (const { unit } of rows) checkUnit(unit);

  const { now = new Date() } = opts;
  const [found] = isTestId(testId)
    ? await tx.query(
        `select ${TEST_COLUMNS} from tenant.experiments
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, testId],
      )
    : [];
  if (!found) throw new ExperimentError('not_found');

  const writing = rowsToWrite(testRowOf(found), rows, now.getTime());
  const added =
    writing.length === 0
      ? []
      : await tx.query<Row & StoredUnit>(
          `insert into tenant.experiment_units
             (tenant_id, test_id, unit, version, stage, share, seen_at, due_at)
           select $1::uuid, $2::uuid, r.unit, r.version, r.stage, r.share, r.seen_at, r.due_at
             from jsonb_to_recordset($3::text::jsonb) as r(
               unit text, version text, stage int, share int,
               seen_at timestamptz, due_at timestamptz)
           on conflict do nothing
           returning unit, version, stage, share`,
          [tx.tenantId, testId, JSON.stringify(writing)],
        );

  const stored = new Map<string, StoredUnit>(added.map((row) => [row.unit, row]));
  const units = [...new Set(rows.map((row) => row.unit))];
  const others = units.filter((unit) => !stored.has(unit));
  if (others.length > 0) {
    // A statement of its own: only so it sees the row of a change this insert had to wait for.
    const kept = await tx.query<Row & StoredUnit>(
      `select unit, version, stage, share from tenant.experiment_units
        where tenant_id = $1::uuid and test_id = $2::uuid and unit = any($3::text[])`,
      [tx.tenantId, testId, others],
    );
    for (const row of kept) stored.set(row.unit, row);
  }
  return { added: added.length, stored: units.flatMap((unit) => stored.get(unit) ?? []) };
}
