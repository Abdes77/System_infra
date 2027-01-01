// A stored test in code: the same shape for both homes (`platform.experiments` and
// `tenant.experiments`, migrations 4300 and 4301), read from a row and written back to its columns.
import type { Row } from '@erp/db';
import type {
  Goal,
  Json,
  OpenTest,
  Outcome,
  Scope,
  Stage,
  TestState,
  TestVersion,
  VersionKey,
} from '@erp/experiments';

/** A stored test. Times are ISO text in UTC. */
export interface TestRow {
  id: string;
  key: string | null;
  kind: string;
  subject: string;
  name: string;
  delivery: 'drawn' | 'outside';
  watchedBy: 'engine' | 'kind';
  state: TestState;
  /** In the order `a` to `d`. */
  versions: readonly TestVersion[];
  /** In the order of their numbers; a draft has stage 1 with the shares it will start with. */
  stages: readonly Stage[];
  goals: readonly Goal[];
  forecast: Json;
  minDays: number;
  maxDays: number;
  limitsRev: number | null;
  waived: readonly string[];
  waivedBy: string | null;
  waivedRev: number | null;
  winner: VersionKey | null;
  outcome: Outcome | null;
  outcomeCode: string | null;
  /** Who wrote it down first; `ai` as soon as the AI wrote it anew or started it. */
  origin: 'ai' | 'staff' | 'kind';
  staffId: string | null;
  startedAt: string | null;
  intakeUntil: string | null;
  watchFrom: string | null;
  watchedUntil: string | null;
  endedAt: string | null;
  /** 1 for a new test; every move adds 1. */
  rev: number;
  createdAt: string;
  updatedAt: string;
  /** The code of the limit for which the watched winner goes back; null: nothing asks for it. */
  returnWanted: string | null;
}

const COLUMNS: Readonly<
  Record<
    keyof TestRow,
    readonly [name: string, type: 'uuid' | 'text' | 'int' | 'jsonb' | 'timestamptz' | 'text[]']
  >
> = {
  id: ['id', 'uuid'],
  key: ['key', 'text'],
  kind: ['kind', 'text'],
  subject: ['subject', 'text'],
  name: ['name', 'text'],
  delivery: ['delivery', 'text'],
  watchedBy: ['watched_by', 'text'],
  state: ['state', 'text'],
  versions: ['versions', 'jsonb'],
  stages: ['stages', 'jsonb'],
  goals: ['goals', 'jsonb'],
  forecast: ['forecast', 'jsonb'],
  minDays: ['min_days', 'int'],
  maxDays: ['max_days', 'int'],
  limitsRev: ['limits_rev', 'int'],
  waived: ['waived', 'text[]'],
  waivedBy: ['waived_by', 'uuid'],
  waivedRev: ['waived_rev', 'int'],
  winner: ['winner', 'text'],
  outcome: ['outcome', 'text'],
  outcomeCode: ['outcome_code', 'text'],
  origin: ['origin', 'text'],
  staffId: ['staff_id', 'uuid'],
  startedAt: ['started_at', 'timestamptz'],
  intakeUntil: ['intake_until', 'timestamptz'],
  watchFrom: ['watch_from', 'timestamptz'],
  watchedUntil: ['watched_until', 'timestamptz'],
  endedAt: ['ended_at', 'timestamptz'],
  rev: ['rev', 'int'],
  createdAt: ['created_at', 'timestamptz'],
  updatedAt: ['updated_at', 'timestamptz'],
  returnWanted: ['return_wanted', 'text'],
};
const FIELDS = Object.keys(COLUMNS) as (keyof TestRow)[];

/** The columns `testRowOf` reads, for a `select`. */
export const TEST_COLUMNS: string = FIELDS.map((field) => COLUMNS[field][0]).join(', ');

/** A row selected with `TEST_COLUMNS`. */
export function testRowOf(row: Row): TestRow {
  const test: Partial<Record<keyof TestRow, unknown>> = {};
  for (const field of FIELDS) {
    const [name, type] = COLUMNS[field];
    const value = row[name] ?? null;
    test[field] =
      type === 'timestamptz' && value !== null
        ? new Date(value as Date | string).toISOString()
        : value;
  }
  return test as unknown as TestRow;
}

/**
 * The fields of `values` as SQL: `names[i]` gets `marks[i]` with `params[i]`. The marks count on
 * from `$<used + 1>`. A field that is not in `values` is not in the answer.
 */
export function columnsOf(
  values: Partial<TestRow>,
  used = 0,
): { names: string[]; marks: string[]; params: unknown[] } {
  const fields = FIELDS.filter((field) => values[field] !== undefined);
  return {
    names: fields.map((field) => COLUMNS[field][0]),
    marks: fields.map((field, i) => {
      const type = COLUMNS[field][1];
      // As text first; `$n::jsonb` stores the same on every connection (`JSON_TYPES` of packages/db).
      return `$${used + i + 1}::${type === 'jsonb' ? 'text::jsonb' : type}`;
    }),
    params: fields.map((field) => {
      const value = values[field];
      return COLUMNS[field][1] === 'jsonb' && value !== null ? JSON.stringify(value) : value;
    }),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `id` can be the id of a test. Asked before SQL: a cast that fails ends a transaction. */
export const isTestId = (id: unknown): id is string => typeof id === 'string' && UUID.test(id);

/** Whether a test in `state` is open. */
export const isOpen = (state: TestState): state is OpenTest['state'] =>
  state === 'running' || state === 'waits' || state === 'watching';

/** The versions that are out. */
export const droppedOf = (versions: readonly TestVersion[]): VersionKey[] =>
  versions.filter(({ droppedAt }) => droppedAt !== null).map(({ key }) => key);

/** What the draw and the guard read of an open test; null when the test is not open. */
export function openTestOf(row: TestRow, scope: Scope): OpenTest | null {
  if (!isOpen(row.state) || row.intakeUntil === null) return null;
  return {
    id: row.id,
    scope,
    kind: row.kind,
    subject: row.subject,
    state: row.state,
    delivery: row.delivery,
    watchedBy: row.watchedBy,
    versions: row.versions,
    stages: row.stages,
    winner: row.winner,
    intakeUntil: row.intakeUntil,
    watchedUntil: row.watchedUntil,
    limitsRev: row.limitsRev,
    returnWanted: row.returnWanted,
    rev: row.rev,
    waived: row.waived,
  };
}
