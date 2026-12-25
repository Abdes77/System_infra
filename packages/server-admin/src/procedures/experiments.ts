// `experiments.*` of the staff API (design part 43): the tests with real visitors, companies or
// cases, those of the platform and those of one tenant, and the switch that turns testing off. Thin
// handlers over the two homes (`../experiments/store.ts`, `@erp/server/experiments`). Reading needs
// `experiments.read`, everything else `experiments.manage`.
//
// Every handler checks its ids and its cursor first (`VALIDATION`), before anything is looked up or
// written. Every tenant database is opened through `staffTenantDb`, which writes the tenant's log row
// of the request first (`staff_access.tests_read`, `staff_access.tests_write`): nothing of the
// tenant is read or written before it, the record of a look included. Staff see a tenant's own test
// only after `noteStaffRead` has then written the record of the look: when either throws, the answer
// is an error and nothing of the test. The list over all tenants is read from
// `platform.experiment_index`, which holds codes only, so it needs no record.
//
// A move of a platform test and its `platform.staff_audit` row are one transaction. A move of a
// tenant's test is one change in the tenant, whose audit row names the staff member; the staff audit
// row follows it. The content of a version is in neither, and the words of a test (name, subject, key)
// are not in the staff audit (`REDACTED_INPUT`).
import { type Actor, authDb, platformApi, type Row, type SqlRunner, type TenantDb } from '@erp/db';
import type { Goal, TestInput } from '@erp/experiments';
import {
  type By,
  createTenantTest,
  draftForecast,
  ExperimentError,
  readTenantTest,
  type StoredForecast,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
  type TestRow,
  tenantBaselineOf,
  tenantReportAndFigures,
  testKind,
} from '@erp/server/experiments';
import { storableText } from '../audit.ts';
import { baselineOf } from '../experiments/baseline.ts';
import { reportAndFigures } from '../experiments/report.ts';
import { noteStaffRead } from '../experiments/staff-read.ts';
import {
  createPlatformTest,
  readPlatformTest,
  setPlatformShares,
  startPlatformTest,
  stopPlatformTest,
} from '../experiments/store.ts';
import { type StaffTenantAccess, staffProcessRole, staffTenantDb } from '../tenant-access.ts';
import { type AdminContext, impl } from './base.ts';
import { idIssues } from './fleet.ts';
import { conflict, type Issue, refuse } from './plans.ts';
import { decodeCursor, encodeCursor, listCursor } from './rollouts.ts';

/** The page size when none is given; the contract allows no larger one. */
const DEFAULT_LIMIT = 50;
/** The feature a tenant needs for a test of its own. */
const FEATURE = 'experiments.core';
/** How a staff member ends a test; the reason stands in the staff audit, never in the event. */
const STOPPED = { outcome: 'stopped', code: 'by_staff' } as const;
const REASON_MIN = 3;
const REASON_MAX = 500;
const KIND = /^[a-z][a-z0-9_.:]{0,79}$/;
const TENANT_SCOPE = 'tenant:';

type Raise = Record<string, () => Error>;
interface Ref {
  testId: string;
  tenantId?: string | undefined;
}

export const notFound = (errors: unknown): Error => (errors as Raise).NOT_FOUND?.() as Error;

/** The ids as they are stored, or `VALIDATION`; `more` are the issues found in the other fields. */
function refOf(errors: unknown, { testId, tenantId }: Ref, more: Issue[] = []): Ref {
  refuse(errors, [...idIssues(testId, 'testId'), ...idIssues(tenantId, 'tenantId'), ...more]);
  return { testId: testId.toLowerCase(), tenantId: tenantId?.toLowerCase() };
}

/** Runs `work` and answers a refusal of the engine as the contract says it. */
export async function answered<T>(errors: unknown, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof ExperimentError)) throw error;
    switch (error.code) {
      case 'invalid':
        refuse(errors, [...(error.issues ?? [{ path: '', code: 'invalid' }])]);
        break;
      case 'unknown_kind':
      case 'wrong_home':
        refuse(errors, [{ path: 'kind', code: error.code }]);
        break;
      case 'not_found':
        throw notFound(errors);
    }
    return conflict(errors, error.code);
  }
}

/** The feature keys of the tenant; `NOT_FOUND` when there is no such tenant. */
export async function featuresOf(errors: unknown, tenantId: string): Promise<readonly string[]> {
  const runtime = await platformApi('admin').tenant_runtime(tenantId);
  if (!runtime) throw notFound(errors);
  return runtime.features;
}

/** A tenant without the feature gets no new test and starts none; its tests are read and stopped. */
async function mustHaveFeature(errors: unknown, tenantId: string): Promise<void> {
  if (!(await featuresOf(errors, tenantId)).includes(FEATURE)) conflict(errors, 'feature_off');
}

export const byStaff = ({ staff }: AdminContext): By => ({
  origin: 'staff',
  staffId: staff.staffId,
});
export const actorOf = ({ staff, requestId }: AdminContext): Actor => ({
  userId: null,
  staffId: staff.staffId,
  requestId,
});

/** The tenant's database on the process role, after the tenant's log row of this request. */
export const opened = (
  context: AdminContext,
  tenantId: string,
  access: Extract<StaffTenantAccess, 'tests_read' | 'tests_write'>,
): Promise<TenantDb> => staffTenantDb(context, tenantId, access, staffProcessRole());

/**
 * Opens a tenant's tests to staff: the tenant exists, the log row of the request is written, and
 * then the record of the look. The row comes first: `noteStaffRead` opens the tenant itself, reads
 * its configuration and roles for the notification, and writes nothing on a later look of the day.
 */
export async function lookInto(errors: unknown, context: AdminContext, tenantId: string) {
  await featuresOf(errors, tenantId);
  const db = await opened(context, tenantId, 'tests_read');
  const { staff, requestId } = context;
  await noteStaffRead(tenantId, { staffId: staff.staffId, requestId });
  return db;
}

/** One move of a platform test with its audit row, in one transaction. */
const movePlatform = <T extends { testId: string }>(
  context: AdminContext,
  move: (tx: SqlRunner) => Promise<T>,
  detail?: Record<string, unknown>,
): Promise<T> =>
  authDb('admin').transaction(async (tx) => {
    const moved = await move(tx);
    await context.audit.record(tx, {
      target: `experiment:${moved.testId}`,
      ...(detail ? { detail } : {}),
    });
    return moved;
  });

/** The staff audit row of a move that a tenant's test has made. */
export const recordTenantMove = (
  context: AdminContext,
  tenantId: string,
  testId: string,
  detail: Record<string, unknown> = {},
): Promise<void> =>
  context.audit.record(undefined, {
    target: `${TENANT_SCOPE}${tenantId}`,
    detail: { testId, ...detail },
  });

/** The stored test after a move of it. */
function existing(row: TestRow | null): TestRow {
  if (!row) throw new ExperimentError('not_found');
  return row;
}

// ---- pages ----

/** Which list a cursor belongs to: another list refuses it. */
type Shape = 'platform' | 'tenant' | 'index' | 'events';
type Cursor = { c: string; i: string };

const isOf = (shape: Shape, cursor: string): boolean => decodeCursor(cursor)?.s === shape;

/** The place a cursor names, null without one; a cursor of another list is an issue. */
function cursorOf(
  shape: Shape,
  cursor: string | undefined,
): { after: Cursor | null; issues: Issue[] } {
  if (cursor === undefined) return { after: null, issues: [] };
  const after = isOf(shape, cursor) ? listCursor(cursor) : null;
  return { after, issues: after ? [] : [{ path: 'cursor', code: 'invalid_cursor' }] };
}

/**
 * A page of `from`, the latest `time` first. `equal` names the columns that must have a value, with
 * their type; an undefined value asks nothing. Every name here is written in this file.
 */
async function pageOf<T>(
  conn: SqlRunner,
  q: {
    shape: Shape;
    columns: string;
    from: string;
    time: string;
    id: string;
    equal: Readonly<Record<string, readonly [value: string | undefined, type: 'uuid' | 'text']>>;
    after: Cursor | null;
    limit: number | undefined;
    row: (row: Row) => T;
  },
): Promise<{ rows: T[]; nextCursor: string | null }> {
  const limit = q.limit ?? DEFAULT_LIMIT;
  const params: unknown[] = [limit + 1];
  const where: string[] = [];
  for (const [column, [value, type]] of Object.entries(q.equal)) {
    if (value === undefined) continue;
    params.push(value);
    where.push(`${column} = $${params.length}::${type}`);
  }
  if (q.after) {
    params.push(q.after.c, q.after.i);
    where.push(
      `(${q.time}, ${q.id}) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`,
    );
  }
  const rows = await conn.query(
    `select ${q.columns}, ${q.id}::text as cursor_id,
            to_char(${q.time} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_time
       from ${q.from}
      ${where.length > 0 ? `where ${where.join(' and ')}` : ''}
      order by ${q.time} desc, ${q.id} desc
      limit $1::int`,
    params,
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    rows: page.map(q.row),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({ s: q.shape, c: last.cursor_time, i: last.cursor_id })
        : null,
  };
}

const iso = (value: unknown): string => new Date(value as Date | string).toISOString();
const isoOrNull = (value: unknown): string | null => (value === null ? null : iso(value));

type State = TestRow['state'];
type Outcome = TestRow['outcome'];

const fullRow = (scope: 'platform' | 'tenant') => (row: Row) => ({
  scope,
  id: row.id as string,
  kind: row.kind as string,
  subject: row.subject as string,
  name: row.name as string,
  state: row.state as State,
  outcome: row.outcome as Outcome,
  shares: row.shares as Record<string, number>,
  rev: row.rev as number,
  createdAt: iso(row.created_at),
  startedAt: isoOrNull(row.started_at),
  endedAt: isoOrNull(row.ended_at),
});
const FULL = {
  columns: `id::text as id, kind, subject, name, state, outcome, stages -> -1 -> 'shares' as shares,
            rev, created_at, started_at, ended_at`,
  time: 'created_at',
  id: 'id',
};

const indexRow = (row: Row) => ({
  scope: 'index' as const,
  tenantId: row.tenant_id as string,
  testId: row.test_id as string,
  kind: row.kind as string,
  state: row.state as State,
  outcome: row.outcome as Outcome,
  rev: row.rev as number,
  updatedAt: iso(row.updated_at),
});

const eventRow = (row: Row) => ({
  id: row.id as string,
  event: row.event as string,
  detail: row.detail as Record<string, unknown>,
  origin: row.origin as 'ai' | 'staff' | 'kind' | 'watch',
  staffId: row.staff_id as string | null,
  at: iso(row.at),
});
const EVENTS = {
  shape: 'events' as const,
  columns: 'id::text as id, event, detail, origin, staff_id::text as staff_id, at',
  time: 'at',
  id: 'id',
  row: eventRow,
};

// ---- reads ----

export const experimentsList = impl.experiments.list.handler(async ({ input, errors, context }) => {
  const { scope, kind, state, limit } = input;
  const tenantId = input.tenantId?.toLowerCase();
  const shape = tenantId !== undefined ? 'tenant' : scope === 'tenant' ? 'index' : 'platform';
  const { after, issues } = cursorOf(shape, input.cursor);
  refuse(errors, [
    ...idIssues(tenantId, 'tenantId'),
    ...(tenantId !== undefined && scope === 'platform'
      ? [{ path: 'scope', code: 'wrong_home' }]
      : []),
    ...(kind === undefined || KIND.test(kind) ? [] : [{ path: 'kind', code: 'format' }]),
    ...issues,
  ]);
  const equal = { kind: [kind, 'text'], state: [state, 'text'] } as const;
  if (tenantId !== undefined) {
    const db = await lookInto(errors, context, tenantId);
    return db.read((tx) =>
      pageOf(tx, {
        ...FULL,
        shape,
        from: 'tenant.experiments',
        equal: { tenant_id: [tenantId, 'uuid'], ...equal },
        after,
        limit,
        row: fullRow('tenant'),
      }),
    );
  }
  if (shape === 'index') {
    return pageOf(authDb('admin'), {
      shape,
      columns: `tenant_id::text as tenant_id, test_id::text as test_id, kind, state, outcome, rev,
                updated_at`,
      from: 'platform.experiment_index',
      time: 'updated_at',
      id: 'test_id',
      equal,
      after,
      limit,
      row: indexRow,
    });
  }
  return pageOf(authDb('admin'), {
    ...FULL,
    shape,
    from: 'platform.experiments',
    equal,
    after,
    limit,
    row: fullRow('platform'),
  });
});

export const experimentsGet = impl.experiments.get.handler(async ({ input, errors, context }) => {
  const { testId, tenantId } = refOf(errors, input);
  const row =
    tenantId === undefined
      ? await readPlatformTest(authDb('admin'), testId)
      : await readTenantTest(await lookInto(errors, context, tenantId), testId);
  if (!row) throw notFound(errors);
  const { versions, stages, goals, waived, ...rest } = row;
  return {
    ...rest,
    scope: tenantId === undefined ? ('platform' as const) : ('tenant' as const),
    versions: [...versions],
    stages: stages.map((stage) => ({ ...stage, shares: { ...stage.shares } })),
    goals: [...goals],
    waived: [...waived],
  };
});

export const experimentsEvents = impl.experiments.events.handler(
  async ({ input, errors, context }) => {
    const { after, issues } = cursorOf('events', input.cursor);
    const { testId, tenantId } = refOf(errors, input, issues);
    const { limit } = input;
    if (tenantId === undefined) {
      const db = authDb('admin');
      if (!(await readPlatformTest(db, testId))) throw notFound(errors);
      return pageOf(db, {
        ...EVENTS,
        from: 'platform.experiment_events',
        equal: { test_id: [testId, 'uuid'] },
        after,
        limit,
      });
    }
    const db = await lookInto(errors, context, tenantId);
    if (!(await readTenantTest(db, testId))) throw notFound(errors);
    return db.read((tx) =>
      pageOf(tx, {
        ...EVENTS,
        from: 'tenant.experiment_events',
        equal: { tenant_id: [tenantId, 'uuid'], test_id: [testId, 'uuid'] },
        after,
        limit,
      }),
    );
  },
);

export const experimentsReport = impl.experiments.report.handler(
  async ({ input, errors, context }) => {
    const { testId, tenantId } = refOf(errors, input);
    const db = tenantId === undefined ? null : await lookInto(errors, context, tenantId);
    return answered(errors, async () => {
      const now = new Date();
      const { report, figures, ...rest } = db
        ? await tenantReportAndFigures(db, testId, now)
        : await reportAndFigures(testId, { now });
      return { report: { ...report, drop: [...report.drop] }, figures: [...figures], ...rest };
    });
  },
);

const forecastRow = (forecast: StoredForecast) => ({ ...forecast, codes: [...forecast.codes] });

export const experimentsForecast = impl.experiments.forecast.handler(
  async ({ input, errors, context }) => {
    const { testId, tenantId } = refOf(errors, input);
    const db = tenantId === undefined ? null : await lookInto(errors, context, tenantId);
    return answered(errors, async () => {
      const test = existing(
        await (db ? readTenantTest(db, testId) : readPlatformTest(authDb('admin'), testId)),
      );
      if (test.state !== 'draft') {
        // Written by the start (`startForecast`).
        const stored = test.forecast as StoredForecast | null;
        return { stored: stored && forecastRow(stored), now: null };
      }
      const { kind, subject } = test;
      const now = new Date();
      const forecast = await draftForecast(test, now, (goal) =>
        db
          ? tenantBaselineOf(db, kind, subject, { now, goal })
          : baselineOf(kind, subject, { now, goal }),
      );
      return { stored: null, now: forecastRow(forecast) };
    });
  },
);

// ---- moves ----

/** The goals its kind sets for a subject. */
function goalsOf(key: string, subject: string): readonly Goal[] {
  const kind = testKind(key);
  if (!kind) throw new ExperimentError('unknown_kind');
  return kind.goals(subject);
}

export const experimentsCreate = impl.experiments.create.handler(
  async ({ input, errors, context }) => {
    const { tenantId: givenTenant, goals, ...rest } = input;
    refuse(errors, idIssues(givenTenant, 'tenantId'));
    const tenantId = givenTenant?.toLowerCase();
    return answered(errors, async () => {
      if (tenantId !== undefined) await mustHaveFeature(errors, tenantId);
      // What the contract leaves open, `checkTest` of the engine asks: it reads any input.
      const test = { ...rest, goals: goals ?? goalsOf(rest.kind, rest.subject) } as TestInput;
      if (tenantId === undefined) {
        return movePlatform(context, async (tx) => {
          const { testId } = await createPlatformTest(tx, test, byStaff(context));
          return { testId, rev: existing(await readPlatformTest(tx, testId)).rev };
        });
      }
      const db = await opened(context, tenantId, 'tests_write');
      const { testId } = await createTenantTest(db, actorOf(context), test);
      await recordTenantMove(context, tenantId, testId);
      // A `key` that existed answers a test that may have moved since.
      return { testId, rev: existing(await readTenantTest(db, testId)).rev };
    });
  },
);

export const experimentsStart = impl.experiments.start.handler(
  async ({ input, errors, context }) => {
    const { testId, tenantId } = refOf(errors, input);
    const { rev } = input;
    return answered(errors, async () => {
      if (tenantId === undefined) {
        await movePlatform(context, async (tx) => {
          await startPlatformTest(tx, testId, byStaff(context), { codes: [], rev });
          return { testId };
        });
      } else {
        await mustHaveFeature(errors, tenantId);
        const db = await opened(context, tenantId, 'tests_write');
        await startTenantTest(db, actorOf(context), testId, { rev });
        await recordTenantMove(context, tenantId, testId);
      }
      // A start is made on the `rev` the caller saw, and a move adds one.
      return { rev: rev + 1 };
    });
  },
);

export const experimentsSetShares = impl.experiments.setShares.handler(
  async ({ input, errors, context }) => {
    const { testId, tenantId } = refOf(errors, input);
    const { shares, rev } = input;
    return answered(errors, async () => {
      if (tenantId === undefined) {
        return movePlatform(context, async (tx) => {
          const { stage } = await setPlatformShares(
            tx,
            testId,
            shares,
            byStaff(context),
            new Date(),
            rev,
          );
          return { testId, stage, rev: existing(await readPlatformTest(tx, testId)).rev };
        });
      }
      await featuresOf(errors, tenantId);
      const moved = await setTenantShares(
        await opened(context, tenantId, 'tests_write'),
        actorOf(context),
        testId,
        shares,
        rev === undefined ? {} : { rev },
      );
      await recordTenantMove(context, tenantId, testId);
      return moved;
    });
  },
);

/** A reason as it is stored, with its issue when it has not 3 to 500 characters. */
function reasonOf(given: string): { reason: string; issues: Issue[] } {
  const reason = storableText(given.trim());
  // The characters the database counts: a surrogate pair is one.
  const length = [...reason].length;
  const issues = length < REASON_MIN || length > REASON_MAX;
  return { reason, issues: issues ? [{ path: 'reason', code: 'length' }] : [] };
}

export const experimentsStop = impl.experiments.stop.handler(async ({ input, errors, context }) => {
  const { reason, issues } = reasonOf(input.reason);
  const { testId, tenantId } = refOf(errors, input, issues);
  const { rev } = input;
  return answered(errors, async () => {
    if (tenantId === undefined) {
      return movePlatform(
        context,
        async (tx) => {
          await stopPlatformTest(tx, testId, STOPPED, byStaff(context), new Date(), rev);
          return { testId, rev: existing(await readPlatformTest(tx, testId)).rev };
        },
        // Whole: the summary of the input cuts a long text.
        { reason },
      );
    }
    await featuresOf(errors, tenantId);
    const db = await opened(context, tenantId, 'tests_write');
    await stopTenantTest(db, actorOf(context), testId, STOPPED, rev === undefined ? {} : { rev });
    await recordTenantMove(context, tenantId, testId, { reason });
    // Nothing moves a test that has ended.
    return { rev: existing(await readTenantTest(db, testId)).rev };
  });
});

// ---- the switch ----

/** The scope of a switch as it is stored, with the tenant it names; null when it is none. */
function switchScope(given: string): { scope: string; tenantId: string | null } | null {
  if (given === 'all') return { scope: given, tenantId: null };
  if (given.startsWith('kind:')) {
    return KIND.test(given.slice('kind:'.length)) ? { scope: given, tenantId: null } : null;
  }
  if (!given.startsWith(TENANT_SCOPE)) return null;
  const tenantId = given.slice(TENANT_SCOPE.length).toLowerCase();
  return idIssues(tenantId, 'scope').length > 0
    ? null
    : { scope: `${TENANT_SCOPE}${tenantId}`, tenantId };
}

export const experimentsSwitch = impl.experiments.switch.handler(
  async ({ input, errors, context }) => {
    const { reason, issues } = reasonOf(input.reason);
    const found = switchScope(input.scope);
    refuse(errors, [...(found ? [] : [{ path: 'scope', code: 'format' }]), ...issues]);
    const { scope, tenantId } = found as NonNullable<typeof found>;
    return authDb('admin').transaction(async (tx) => {
      if (tenantId !== null) {
        // Holds off the deletion of the tenant, which takes its switch away after its row.
        const [tenant] = await tx.query(
          'select 1 from platform.tenants where id = $1::uuid for key share',
          [tenantId],
        );
        if (!tenant) throw notFound(errors);
      }
      const [row] = await tx.query(
        `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
         values ($1, $2::uuid, $3, $4, $5::uuid)
         on conflict (scope) do update
            set off = excluded.off, reason = excluded.reason, set_by = excluded.set_by, at = now()
         returning set_by::text as set_by, at`,
        [scope, tenantId, input.off, reason, context.staff.staffId],
      );
      await context.audit.record(tx, {
        target: `experiment_switch:${scope}`,
        detail: { reason },
      });
      const { set_by, at } = row as Row;
      return { scope, tenantId, off: input.off, reason, setBy: set_by as string, at: iso(at) };
    });
  },
);
