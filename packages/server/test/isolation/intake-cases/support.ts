// What the attack cases of the import (`../intake.test.ts`) share. Nothing of
// `packages/server/src/intake/` is imported here or in a file of cases: the cases were written
// before that code (TIMPS1S03) and see it only from outside, by procedures, events and rows.
//
// The people of tenant A: `owner` owns the workspace and its intake project; `admin` is another
// member with the workspace's admin role, `plain` one whose role grants nothing. Tenant B is the
// world's, C a third workspace with an intake project of its own.
import { commitChange, getTenantDb, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type RanJob, runJobsUntilIdle } from '@erp/jobs/testing';
import { expect } from 'vitest';
import { objectStore } from '../../../src/adapters/object-store.ts';
import type { TestApp, TestSession } from '../../../src/testing.ts';
import type { TenantIds } from '../../isolation-inputs/types.ts';
import { type Answer, callAs } from '../api.ts';
import {
  asTableOwner,
  type Fingerprint,
  fingerprint,
  type IntakeHome,
  type IntakeIds,
  partOf,
  seedIntake,
  type Tenant,
  type World,
} from '../world.ts';

export interface IntakeWorld {
  app: TestApp;
  w: World;
  owner: TestSession;
  admin: TestSession;
  plain: TestSession;
  /** The ids of A's intake project as the world was built (a `prepare` may change `w.a.ids`). */
  seeded: IntakeIds;
  /** The third workspace; its rows are there, nobody signs in on it. */
  c: IntakeHome & IntakeIds;
  /** Every file asked of the object store (`<tenant>/<file>`), by the product and by a test. */
  storeAsked: string[];
}
/** The world, read inside a test: it is built in the suite's `beforeAll`. */
export type At = () => IntakeWorld;
/** What a file of cases exports as `cases`: it declares its tests. */
export type Cases = (at: At) => void;

/** Rows are written and read by several calls, and a test on a cold server waits for the first. */
export const TEST_MS = 60_000;

/** A call of a procedure by its path as `who`, on A's host. */
export const call = (
  s: IntakeWorld,
  who: TestSession,
  path: string,
  input?: unknown,
  headers?: Record<string, string>,
): Promise<Answer> =>
  callAs(s.app, { host: s.w.a.ids.host, cookie: who.cookie, headers }, path, input);

/** The answer must be 200; its data. */
export function okOf<T = Record<string, unknown>>(answer: Answer, what: string): T {
  expect(answer.status, `${what}: ${JSON.stringify(answer.data)}`).toBe(200);
  return answer.data as T;
}

export const sqlOf = (tenantId: string, text: string, params: unknown[] = []) =>
  asTableOwner(tenantId, text, params);

const INTAKE_TABLES = [
  'intake_projects',
  'intake_runs',
  'intake_objects',
  'intake_source_info',
  'intake_document_parts',
  'intake_documents',
  'intake_rows',
  'intake_keys',
  'intake_links',
  'intake_writes',
  'intake_sources',
];

/** Tenant A's imports as the world was built: the one project, whatever the test before left. */
export async function resetIntake(s: IntakeWorld): Promise<void> {
  const { ids } = s.w.a;
  const mine = 'where tenant_id = $1::uuid';
  await sqlOf(ids.tenantId, `delete from tenant.file_objects ${mine} and kind = 'intake_source'`, [
    ids.tenantId,
  ]);
  for (const table of INTAKE_TABLES) {
    await sqlOf(ids.tenantId, `delete from tenant.${table} ${mine}`, [ids.tenantId]);
  }
  Object.assign(ids, s.seeded);
  await seedIntake(ids, s.seeded);
}

export interface Project {
  projectId: string;
  runId: string;
  sourceId: string;
  fileId: string;
}

/** One more project of `ownerId` in the workspace `home`, as the world's, with its run as given. */
export async function addProject(
  home: IntakeHome,
  ownerId: string,
  as: { run?: string; project?: 'open' | 'closed' } = {},
): Promise<Project> {
  const ids = await seedIntake({
    tenantId: home.tenantId,
    subdomain: home.subdomain,
    ownerId,
    sharedTypeId: home.sharedTypeId,
    recordId: home.recordId,
  });
  await sqlOf(
    home.tenantId,
    `update tenant.intake_runs set state = $2,
        started_at = case when $2 = 'queued' then null else started_at end,
        finished_at = case when $2 in ('queued', 'running', 'paused') then null else now() end
      where id = $1::uuid`,
    [ids.intakeRunId, as.run ?? 'done'],
  );
  await sqlOf(home.tenantId, 'update tenant.intake_projects set state = $2 where id = $1::uuid', [
    ids.intakeProjectId,
    as.project ?? 'open',
  ]);
  return {
    projectId: ids.intakeProjectId,
    runId: ids.intakeRunId,
    sourceId: ids.intakeSourceId,
    fileId: ids.intakeFileId,
  };
}

export const projectRow = async (tenantId: string, id: string) =>
  (
    await sqlOf(
      tenantId,
      'select name, state, options from tenant.intake_projects where id = $1::uuid',
      [id],
    )
  )[0];
export const runRow = async (tenantId: string, id: string) =>
  (
    await sqlOf(
      tenantId,
      `select state, cancel_requested, started_at, finished_at, error_code
         from tenant.intake_runs where id = $1::uuid`,
      [id],
    )
  )[0];

/** `ids` with every id of the intake replaced by one that stands nowhere. */
export const unknownIntake = (ids: TenantIds): TenantIds => ({
  ...ids,
  intakeProjectId: newId(),
  intakeRunId: newId(),
  intakeSourceId: newId(),
  intakeFileId: newId(),
  intakeObjectKey: `unknown ${newId().slice(-8)}`,
});

/** Without the id of the request, the one part in which two equal refusals may differ. */
const comparable = (answer: Answer): Answer =>
  JSON.parse(
    JSON.stringify(answer, (key, value) => (key === 'requestId' ? undefined : value)),
  ) as Answer;

/**
 * `who` gets for the ids of `input` exactly the answer that ids which stand nowhere give them:
 * `NOT_FOUND`, the same status and the same body.
 */
export async function expectAsUnknown(
  s: IntakeWorld,
  who: TestSession,
  path: string,
  input: unknown,
  unknown: unknown,
  what: string = path,
): Promise<void> {
  expect(input, `${what}: the two inputs differ`).not.toEqual(unknown);
  const none = await call(s, who, path, unknown);
  expect(none, `${what}: ${JSON.stringify(none.data)}`).toMatchObject({
    status: 404,
    data: { code: 'NOT_FOUND' },
  });
  expect(comparable(await call(s, who, path, input)), what).toEqual(comparable(none));
}

/** The people of A who are not the owner of the world's project. */
export const colleagues = (s: IntakeWorld): [string, TestSession][] => [
  ['an administrator', s.admin],
  ['a member', s.plain],
];

/** Every row of a workspace, by table; `except` names tables that may move. */
export async function rowsOf(
  t: Tenant | IntakeHome,
  except: readonly string[] = [],
): Promise<Fingerprint> {
  const tenant = 'ids' in t ? t : ({ ids: t } as unknown as Tenant);
  const all = await fingerprint(tenant);
  return partOf(
    all,
    (table) => table.startsWith('tenant.') && !except.includes(table.slice('tenant.'.length)),
  );
}

// ---------- events and jobs ----------

/** Writes the event `topic` with `payload` into tenant `tenantId`, as the server does. */
export const sendEvent = (tenantId: string, topic: string, payload: { [key: string]: Json }) =>
  commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: `k1-intake:${newId()}` },
    action: 'k1intake.send',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [{ topic, payload }],
  });

/** Runs A's jobs until none is ready. */
export const runJobs = (s: IntakeWorld): Promise<RanJob[]> =>
  runJobsUntilIdle({ tenantIds: [s.w.a.ids.tenantId], maxPasses: 500 });

/** Drops the events A's other calls left, so that a test runs only its own jobs. */
export const forgetEvents = (s: IntakeWorld) =>
  withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [s.w.a.ids.tenantId]),
  );

// ---------- the object store ----------

export const storeOf = () => {
  const store = objectStore();
  if (!store) throw new Error('intake cases: no object store');
  return store;
};
