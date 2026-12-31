// `experiments.*` of the staff API (design part 43): the tests with real visitors, companies or
// cases, those of the platform and those of one tenant, the modes and hard limits of their kinds, and
// the switch that turns testing off. Thin handlers over the two homes (`../experiments/store.ts` and
// `apply.ts`, `@erp/server/experiments`) and `../experiments/policy.ts`. Reading needs
// `experiments.read`, a save of limits `experiments.limits`, everything else `experiments.manage`.
//
// Every handler checks its ids and its cursor first (`VALIDATION`), before anything is looked up or
// written. Every tenant database is opened through `staffTenantDb`, which writes the tenant's log row
// of the request first (`staff_access.tests_read`, `staff_access.tests_write`): nothing of the
// tenant is read or written before it, the record of a look included. Staff see a tenant's own test
// only after `noteStaffRead` has then written the record of the look: when either throws, the answer
// is an error and nothing of the test. To decide a test and to undo an apply shows it too, so both
// write the record before they move anything. The list over all tenants is read from
// `platform.experiment_index`, which holds codes only, so it needs no record.
//
// A move of a platform test and its `platform.staff_audit` row are one transaction. A move of a
// tenant's test is one change in the tenant, whose audit row names the staff member; the staff audit
// row follows it. The content of a version is in neither, and the words of a test (name, subject, key)
// are not in the staff audit (`REDACTED_INPUT`).
import { type Actor, authDb, platformApi, type Row, type SqlRunner, type TenantDb } from '@erp/db';
import type { Goal, TestInput, VersionKey } from '@erp/experiments';
import {
  type ApplyInput,
  applyTenantVersion,
  type By,
  createTenantTest,
  declineTenantTest,
  draftForecast,
  ExperimentError,
  type Reader,
  readTenantTest,
  type StoredForecast,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
  type TestRow,
  tenantBaselineOf,
  tenantReportAndFigures,
  testKind,
  UNDO_BLOCKED,
  undoTenantApply,
} from '@erp/server/experiments';
import { storableText } from '../audit.ts';
import { applyVersion, declineWinner, undoApply } from '../experiments/apply.ts';
import { baselineOf } from '../experiments/baseline.ts';
import {
  brokenInUse,
  kindLimits,
  limitHistory,
  listFamilies,
  listKinds,
  readerOn,
  saveLimits,
  setMode,
} from '../experiments/policy.ts';
import { reasonOf } from '../experiments/reason.ts';
import { reportAndFigures } from '../experiments/report.ts';
import { noteStaffRead } from '../experiments/staff-read.ts';
import {
  createPlatformTest,
  forecastAhead,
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
/** The same for one whose new versions they do not want. */
const DECLINED = { outcome: 'declined', code: 'by_staff' } as const;
const KIND = /^[a-z][a-z0-9_.:]{0,79}$/;
const TENANT_SCOPE = 'tenant:';
const INT_MAX = 2_147_483_647;

type Raise = Record<string, (options?: { data: unknown }) => Error>;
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

const kindIssues = (kind: string | undefined): Issue[] =>
  kind === undefined || KIND.test(kind) ? [] : [{ path: 'kind', code: 'format' }];

/**
 * What a refusal says beside its code. The contract of a procedure names what of it goes out; for a
 * tenant's test that is the key of a version at most.
 */
function detailOf({ code, detail, issues }: ExperimentError): object {
  if (code === 'in_use_breaks') return { breaks: detail };
  if (issues) return { codes: issues.map(({ path }) => path) };
  return typeof detail === 'object' && detail !== null ? detail : {};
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
    const data = { ...detailOf(error), reason: error.code };
    throw (errors as Raise).CONFLICT?.({ data });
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
export async function lookInto(
  errors: unknown,
  context: AdminContext,
  tenantId: string,
  access: 'tests_read' | 'tests_write' = 'tests_read',
): Promise<TenantDb> {
  await featuresOf(errors, tenantId);
  const db = await opened(context, tenantId, access);
  const { staff, requestId } = context;
  await noteStaffRead(tenantId, { staffId: staff.staffId, requestId });
  return db;
}

type AuditRow = { target: string; detail?: Record<string, unknown> };

/** One change on the platform with its audit row, which `row` says, in one transaction. */
const changePlatform = <T>(
  context: AdminContext,
  change: (tx: SqlRunner) => Promise<T>,
  row: (changed: T) => AuditRow,
): Promise<T> =>
  authDb('admin').transaction(async (tx) => {
    const changed = await change(tx);
    await context.audit.record(tx, row(changed));
    return changed;
  });

/** One move of a platform test with its audit row, in one transaction. */
const movePlatform = <T extends { testId: string }>(
  context: AdminContext,
  move: (tx: SqlRunner) => Promise<T>,
  detail?: Record<string, unknown>,
): Promise<T> =>
  changePlatform(context, move, ({ testId }) => ({
    target: `experiment:${testId}`,
    ...(detail ? { detail } : {}),
  }));

/** The staff audit row of a move in a tenant. `detail`: ids and codes, and the words of staff alone. */
const recordInTenant = (
  context: AdminContext,
  tenantId: string,
  detail: Record<string, unknown>,
): Promise<void> =>
  context.audit.record(undefined, { target: `${TENANT_SCOPE}${tenantId}`, detail });

/** The staff audit row of a move that a tenant's test has made. */
export const recordTenantMove = (
  context: AdminContext,
  tenantId: string,
  testId: string,
  detail: Record<string, unknown> = {},
): Promise<void> => recordInTenant(context, tenantId, { testId, ...detail });

/** The stored test after a move of it. */
function existing(row: TestRow | null): TestRow {
  if (!row) throw new ExperimentError('not_found');
  return row;
}

// ---- pages ----

/** Which list a cursor belongs to: another list refuses it. */
type Shape = 'platform' | 'tenant' | 'index' | 'events' | 'applies';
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

/** The columns that must have a value, with their type. */
type Equal = Readonly<Record<string, readonly [value: string | undefined, type: 'uuid' | 'text']>>;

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
    equal: Equal;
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
type Origin = ReturnType<typeof eventRow>['origin'];

const EVENTS = {
  shape: 'events' as const,
  columns: 'id::text as id, event, detail, origin, staff_id::text as staff_id, at',
  time: 'at',
  id: 'id',
  row: eventRow,
};

const applyRow = (row: Row) => ({
  id: row.id as string,
  testId: row.test_id as string | null,
  kind: row.kind as string,
  subject: row.subject as string,
  version: row.version as string,
  before: row.before,
  after: row.after,
  by: row.by as Origin,
  staffId: row.staff_id as string | null,
  reason: row.reason as string,
  at: iso(row.at),
  undoneAt: isoOrNull(row.undone_at),
  undoneBy: row.undone_by as Origin | null,
  undoneStaffId: row.undone_staff_id as string | null,
  undoRefusedAt: isoOrNull(row.undo_refused_at),
  undoCode: row.undo_code as string | null,
  undoReason: row.undo_reason as string | null,
});
type AppliedRow = ReturnType<typeof applyRow>;
const APPLIES = {
  shape: 'applies' as const,
  columns: `id::text as id, test_id::text as test_id, kind, subject, version, before, after, by,
            staff_id::text as staff_id, reason, at, undone_at, undone_by,
            undone_staff_id::text as undone_staff_id, undo_refused_at, undo_code, undo_reason`,
  time: 'at',
  id: 'id',
  row: applyRow,
};
/** Where the applies of one home are. */
const appliesOf = (tenantId?: string): { from: string; equal: Equal } =>
  tenantId === undefined
    ? { from: 'platform.experiment_applies', equal: {} }
    : { from: 'tenant.experiment_applies', equal: { tenant_id: [tenantId, 'uuid'] } };

/** One apply of the home; `not_found` without it. */
async function applyIn(conn: SqlRunner, applyId: string, tenantId?: string): Promise<AppliedRow> {
  const { from, equal } = appliesOf(tenantId);
  const { rows } = await pageOf(conn, {
    ...APPLIES,
    from,
    equal: { ...equal, id: [applyId, 'uuid'] },
    after: null,
    limit: 1,
  });
  if (!rows[0]) throw new ExperimentError('not_found');
  return rows[0];
}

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
    ...kindIssues(kind),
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

export const experimentsAppliesList = impl.experiments.applies.list.handler(
  async ({ input, errors, context }) => {
    const { kind, subject } = input;
    const [testId, tenantId] = [input.testId?.toLowerCase(), input.tenantId?.toLowerCase()];
    const { after, issues } = cursorOf('applies', input.cursor);
    refuse(errors, [
      ...idIssues(testId, 'testId'),
      ...idIssues(tenantId, 'tenantId'),
      ...kindIssues(kind),
      // The database refuses such a text; no subject has one.
      ...(subject === undefined || storableText(subject) === subject
        ? []
        : [{ path: 'subject', code: 'characters' }]),
      ...issues,
    ]);
    const { from, equal } = appliesOf(tenantId);
    const page = (conn: SqlRunner) =>
      pageOf(conn, {
        ...APPLIES,
        from,
        equal: {
          ...equal,
          kind: [kind, 'text'],
          subject: [subject, 'text'],
          test_id: [testId, 'uuid'],
        },
        after,
        limit: undefined,
      });
    if (tenantId === undefined) return page(authDb('admin'));
    return (await lookInto(errors, context, tenantId)).read(page);
  },
);

// ---- modes and limits ----

export const experimentsKindsList = impl.experiments.kinds.list.handler(async () => {
  const db = authDb('admin');
  const [kinds, families] = await Promise.all([listKinds(db), listFamilies(db)]);
  return {
    // The values stand in `limits.get`.
    kinds: kinds.map(({ values: _, missing, suggested, ...kind }) => ({
      ...kind,
      missing: [...missing],
      suggested: valuesOf(suggested),
    })),
    families: [...families],
  };
});

type Values = Awaited<ReturnType<typeof limitHistory>>[number]['limits'];
type Fact = Values[string];
const factOf = (fact: Fact) => (typeof fact === 'object' ? [...fact] : fact);
const factOrNull = (fact: Fact | null) => (fact === null ? null : factOf(fact));
const valuesOf = (values: Values) =>
  Object.fromEntries(Object.entries(values).map(([code, fact]) => [code, factOf(fact)]));

export const experimentsKindsSetMode = impl.experiments.kinds.setMode.handler(
  ({ input, errors, context }) =>
    answered(errors, () =>
      changePlatform(
        context,
        (tx) => setMode(tx, input, byStaff(context)),
        () => ({ target: `experiment_kind:${input.target}` }),
      ),
    ),
);

export const experimentsLimitsGet = impl.experiments.limits.get.handler(({ input, errors }) =>
  answered(errors, async () => {
    const { limits, ...list } = await kindLimits(authDb('admin'), input.kind);
    return {
      ...list,
      limits: limits.map(({ fixed, value, suggested, ...limit }) => ({
        ...limit,
        fixed: factOrNull(fixed),
        value: factOrNull(value),
        suggested: factOrNull(suggested),
      })),
    };
  }),
);

export const experimentsLimitsSave = impl.experiments.limits.save.handler(
  async ({ input, errors, context }) => {
    const { reason, issues } = reasonOf(input.reason);
    refuse(errors, issues);
    const { kind, values } = input;
    return answered(errors, () =>
      changePlatform(
        context,
        (tx) => saveLimits(tx, input, byStaff(context)),
        // Whole: the summary of the input says of an object that there was one.
        () => ({ target: `experiment_limits:${kind}`, detail: { reason, values } }),
      ),
    );
  },
);

/** The revision before which a page of the history of `kind` begins; a cursor of another one is an issue. */
function historyCursor(
  kind: string,
  cursor: string | undefined,
): { before: number | undefined; issues: Issue[] } {
  if (cursor === undefined) return { before: undefined, issues: [] };
  const { s, k, r } = decodeCursor(cursor) ?? {};
  const isOwn = s === 'history' && k === kind && Number.isSafeInteger(r);
  const before =
    isOwn && (r as number) >= 1 && (r as number) <= INT_MAX ? (r as number) : undefined;
  return {
    before,
    issues: before === undefined ? [{ path: 'cursor', code: 'invalid_cursor' }] : [],
  };
}

export const experimentsLimitsHistory = impl.experiments.limits.history.handler(
  async ({ input, errors }) => {
    const { kind } = input;
    const { before, issues } = historyCursor(kind, input.cursor);
    refuse(errors, [...kindIssues(kind), ...issues]);
    const rows = await limitHistory(authDb('admin'), kind, {
      ...(before === undefined ? {} : { before }),
      limit: DEFAULT_LIMIT + 1,
    });
    const page = rows.slice(0, DEFAULT_LIMIT);
    const last = page.at(-1);
    return {
      rows: page.map((row) => ({ ...row, limits: valuesOf(row.limits) })),
      nextCursor:
        rows.length > DEFAULT_LIMIT && last
          ? encodeCursor({ s: 'history', k: kind, r: last.limitsRev })
          : null,
    };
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
    const { rev } = input;
    const sent = input.confirm;
    const { testId, tenantId } = refOf(errors, input, [
      ...(sent && sent.rev !== rev ? [{ path: 'confirm.rev', code: 'other_rev' }] : []),
      // No kind of a tenant confirms amounts.
      ...(sent && input.tenantId !== undefined ? [{ path: 'confirm', code: 'wrong_home' }] : []),
    ]);
    return answered(errors, async () => {
      if (tenantId === undefined) {
        const [now, confirm] = [new Date(), sent ?? { codes: [], rev }];
        const forecast = await forecastAhead(testId, confirm, now);
        await movePlatform(context, async (tx) => {
          await startPlatformTest(tx, testId, byStaff(context), confirm, now, forecast);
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

/** Whether the winner that a stop found in use was taken back; nothing when none was. */
const undoneBy = ({ watchFrom, outcomeCode }: TestRow): { undone?: boolean } =>
  watchFrom === null ? {} : { undone: outcomeCode !== UNDO_BLOCKED.code };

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
          const ended = existing(await readPlatformTest(tx, testId));
          return { testId, rev: ended.rev, ...undoneBy(ended) };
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
    const ended = existing(await readTenantTest(db, testId));
    return { rev: ended.rev, ...undoneBy(ended) };
  });
});

/** How one home does what staff decided; each of the three takes the locks and compares `rev`. */
interface DecideHome {
  read(): Promise<TestRow | null>;
  apply(input: ApplyInput): Promise<unknown>;
  stop(): Promise<void>;
  decline(): Promise<void>;
}

/** Puts version `use` into use, or ends the test with `a` in use. */
async function decideIn(
  home: DecideHome,
  { use, rev, reason }: { use: VersionKey | 'keep'; rev: number; reason: string },
): Promise<void> {
  const test = existing(await home.read());
  // Which way it ends hangs on the state, so that has to be the one staff decided on: a stop of a test
  // that is watched by now would take its winner back.
  if (test.rev !== rev) throw new ExperimentError('changed_since');
  const { id: testId, kind, subject } = test;
  if (use !== 'keep') await home.apply({ kind, subject, testId, version: use, reason, rev });
  else if (test.state === 'running') await home.stop();
  else await home.decline();
}

export const experimentsDecide = impl.experiments.decide.handler(
  async ({ input, errors, context }) => {
    const { reason, issues } = reasonOf(input.reason);
    const { rev, use } = input;
    const { testId, tenantId } = refOf(errors, input, [
      // `a` is in use already: that is `keep`.
      ...(use === 'a' ? [{ path: 'use', code: 'challenger' }] : []),
      ...issues,
    ]);
    const decision = { use, rev, reason };
    return answered(errors, async () => {
      if (tenantId === undefined) {
        const by = byStaff(context);
        return movePlatform(
          context,
          async (tx) => {
            const read = () => readPlatformTest(tx, testId);
            await decideIn(
              {
                read,
                apply: (asked) => applyVersion(tx, asked, by),
                stop: () => stopPlatformTest(tx, testId, DECLINED, by, new Date(), rev),
                decline: () => declineWinner(tx, testId, by, new Date(), rev),
              },
              decision,
            );
            const { state, rev: now } = existing(await read());
            return { testId, state, rev: now };
          },
          { reason },
        );
      }
      const db = await lookInto(errors, context, tenantId, 'tests_write');
      const actor = actorOf(context);
      const read = () => readTenantTest(db, testId);
      await decideIn(
        {
          read,
          apply: (asked) => applyTenantVersion(db, actor, asked),
          stop: () => stopTenantTest(db, actor, testId, DECLINED, { rev }),
          decline: () => declineTenantTest(db, actor, testId, { rev }),
        },
        decision,
      );
      // Before the answer is read: the decision stands by now, also when that read fails.
      await recordTenantMove(context, tenantId, testId, { reason });
      const { state, rev: now } = existing(await read());
      return { state, rev: now };
    });
  },
);

/** What an undo left: the limits that what is in use again breaks, unless an open test held it to them. */
async function afterUndo(
  read: Reader,
  { result, apply }: { result: 'done' | 'changed_since'; apply: AppliedRow },
  testOf: (testId: string) => Promise<TestRow | null>,
) {
  const test = apply.testId === null ? null : await testOf(apply.testId);
  // The undo of a winner that was watched ends its test as `returned`.
  const isUnchecked = result === 'done' && test?.outcome !== 'returned';
  return { result, breaks: isUnchecked ? await brokenInUse(authDb('admin'), read, apply) : [] };
}

export const experimentsUndo = impl.experiments.undo.handler(async ({ input, errors, context }) => {
  const { reason, issues } = reasonOf(input.reason);
  refuse(errors, [
    ...idIssues(input.applyId, 'applyId'),
    ...idIssues(input.tenantId, 'tenantId'),
    ...issues,
  ]);
  const [applyId, tenantId] = [input.applyId.toLowerCase(), input.tenantId?.toLowerCase()];
  return answered(errors, async () => {
    if (tenantId === undefined) {
      const db = authDb('admin');
      const undone = await changePlatform(
        context,
        async (tx) => {
          const apply = await applyIn(tx, applyId);
          return { apply, result: await undoApply(tx, applyId, reason, byStaff(context)) };
        },
        ({ apply: { testId }, result }) => ({
          target: testId === null ? `experiment_apply:${applyId}` : `experiment:${testId}`,
          detail: { applyId, result, reason },
        }),
      );
      return afterUndo(readerOn(db), undone, (testId) => readPlatformTest(db, testId));
    }
    const db = await lookInto(errors, context, tenantId, 'tests_write');
    const apply = await db.read((tx) => applyIn(tx, applyId, tenantId));
    const result = await undoTenantApply(db, actorOf(context), applyId, reason);
    const { testId } = apply;
    await recordInTenant(context, tenantId, {
      ...(testId === null ? {} : { testId }),
      ...{ applyId, result, reason },
    });
    return afterUndo({ scope: 'tenant', tenantId, db }, { apply, result }, (id) =>
      readTenantTest(db, id),
    );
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
