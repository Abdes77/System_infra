// What the tests of the intake (track TIMPS1, docs/design/part-40-core.md) share: a workspace with
// the module, calls on it, and its rows as the database holds them. The shared test plan never
// holds `intake.core`, so a workspace of these tests gets the feature here.
import {
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  type JsonObject,
  OUTBOX_SOURCE,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature } from '@erp/db/testing';
import type { NewRun, RunState } from '../../src/intake/store.ts';
import { startIntakeRun } from '../../src/intake/store.ts';
import type { TestSession } from '../../src/testing.ts';
import { testApp } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { asMigrator } from '../settings-module/fixtures.ts';

const app = testApp();

/** A workspace on the CRM template with the module and `more` features; nobody has a project. */
export async function intakeWorkspace(more: readonly string[] = []): Promise<Workspace> {
  const ws = await crmWorkspace();
  for (const feature of ['intake.core', ...more]) await grantTenantFeature(ws.tenantId, feature);
  return ws;
}

export interface Reply {
  status: number;
  // biome-ignore lint/suspicious/noExplicitAny: a test asserts what it reads of an answer
  data: any;
}

/** Calls a procedure on the workspace as `who`. */
export const call = (
  ws: { host: string },
  who: TestSession,
  path: string,
  input: unknown = {},
  headers: Record<string, string> = {},
): Promise<Reply> =>
  callAs(app, { host: ws.host, cookie: who.cookie, headers }, path, input) as Promise<Reply>;

/** A refusal as one line: the code, then its reason or its issues as `path:code`. */
export function refusalOf({ status, data }: Reply): string {
  if (status === 200) return 'answered';
  const issues = (data.data?.issues ?? []) as { path: string; code: string }[];
  const why = data.data?.reason ?? issues.map((i) => `${i.path}:${i.code}`).join(' ');
  return why ? `${data.code} ${why}` : String(data.code);
}

/** One statement on the workspace's rows; `$1` is the tenant's id. */
export const sql = <T = Record<string, unknown>>(
  ws: { tenantId: string },
  text: string,
  params: unknown[] = [],
): Promise<T[]> => asMigrator<T>(ws.tenantId, text, [ws.tenantId, ...params]);

/** Runs `fn` in a write transaction of the workspace, as a job of the intake would. */
export const inChange = <T>(
  ws: { tenantId: string },
  fn: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> =>
  commitChange(getTenantDb(ws.tenantId), {
    actor: { userId: null, staffId: null, requestId: `intake-test:${newId()}` },
    action: 'intaketest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'intaketest.written', payload: {} }],
  });

/** A run made as the code makes one, then put into `state`. */
export async function addRun(
  ws: { tenantId: string },
  run: NewRun & { state?: RunState; counts?: JsonObject; cursor?: JsonObject },
): Promise<string> {
  const { state = 'queued', counts = {}, cursor = {}, ...given } = run;
  const id = await inChange(ws, (tx) => startIntakeRun(tx, given));
  const ended = state === 'done' || state === 'failed' || state === 'cancelled';
  await sql(
    ws,
    `update tenant.intake_runs
        set state = $3, counts = $4::jsonb, cursor = $5::jsonb,
            started_at = case when $3 = 'queued' then null else now() end,
            finished_at = case when $6 then now() end
      where tenant_id = $1::uuid and id = $2::uuid`,
    [id, state, JSON.stringify(counts), JSON.stringify(cursor), ended],
  );
  return id;
}

export interface LogRow {
  /** `audit` or `event`. */
  log: string;
  /** The action, or the topic. */
  name: string;
  /** The object's kind and id; null for an event. */
  object: string | null;
  detail: Record<string, unknown>;
}
/**
 * The audit entries and events of the intake in the workspace, oldest first: those `intake.*` and
 * the ones that queue a job of it. With `naming` only those that hold that id.
 */
export const logOf = (ws: { tenantId: string }, naming = ''): Promise<LogRow[]> =>
  sql<LogRow>(
    ws,
    `select log, name, object, detail from (
       select 'audit' as log, a.action as name, a.object_kind || ' ' || a.object_id as object,
              a.detail, a.at, a.id::text as id
         from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid and a.action like 'intake.%'
       union all
       select 'event', o.topic, null, o.payload, o.created_at, o.id::text
         from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and (o.topic like 'intake.%' or o.topic like 'job.intake.%')
     ) l
      where $2 = '' or coalesce(object, '') || detail::text like '%' || $2 || '%'
      order by at, log, id`,
    [naming],
  );
