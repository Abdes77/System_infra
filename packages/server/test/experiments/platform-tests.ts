// Platform tests for the software tests of this package, which may not reach the store of the staff
// side: rows written straight to the table, as its owner.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { OpenTest } from '@erp/experiments';
import { columnsOf, openTestOf, type TestRow } from '@erp/server/experiments';
import { goal, version } from '../../../server-admin/test/experiments/stories/input.ts';

const HOUR = 3_600_000;
const at = (ms: number): string => new Date(Date.now() + ms).toISOString();
const asOwner = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** A test of two versions that has run for an hour. */
export function platformRow(over: Partial<TestRow> = {}): TestRow {
  const now = at(0);
  return {
    id: newId(),
    key: null,
    kind: 'standin.platform',
    subject: newId(),
    name: 'A test of the platform',
    delivery: 'drawn',
    watchedBy: 'engine',
    state: 'running',
    versions: ['first', 'second'].map((ref, i) => ({
      key: i === 0 ? 'a' : 'b',
      ...version(ref),
      droppedAt: null,
      dropCode: null,
    })),
    stages: [{ no: 1, from: at(-HOUR), shares: { a: 5000, b: 5000 } }],
    goals: [goal('booked_14d')],
    forecast: null,
    minDays: 14,
    maxDays: 60,
    limitsRev: null,
    waived: [],
    waivedBy: null,
    waivedRev: null,
    winner: null,
    outcome: null,
    outcomeCode: null,
    origin: 'kind',
    staffId: null,
    startedAt: at(-HOUR),
    intakeUntil: at(24 * HOUR),
    watchFrom: null,
    watchedUntil: null,
    endedAt: null,
    rev: 2,
    createdAt: now,
    updatedAt: now,
    returnWanted: null,
    ...over,
  };
}

const made: string[] = [];

/** Stores such a test and answers it as a process knows it that reads it now. */
export async function storedPlatformTest(over: Partial<TestRow> = {}): Promise<OpenTest> {
  const row = platformRow(over);
  const { names, marks, params } = columnsOf(row);
  await asOwner(
    `insert into platform.experiments (${names.join(', ')}) values (${marks.join(', ')})`,
    params,
  );
  made.push(row.id);
  return openTestOf(row, 'platform') as OpenTest;
}

export async function changePlatformTest(id: string, over: Partial<TestRow>): Promise<void> {
  const { names, marks, params } = columnsOf(over, 1);
  await asOwner(
    `update platform.experiments set ${names.map((name, i) => `${name} = ${marks[i]}`).join(', ')}
      where id = $1::uuid`,
    [id, ...params],
  );
}

export const platformUnits = (id: string) =>
  asOwner('select * from platform.experiment_units where test_id = $1::uuid order by unit', [id]);

/** Deletes the tests that were stored here, with their units. */
export async function deletePlatformTests(): Promise<void> {
  await asOwner('delete from platform.experiment_units where test_id = any($1::uuid[])', [made]);
  await asOwner('delete from platform.experiments where id = any($1::uuid[])', [made]);
}
