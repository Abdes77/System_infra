// What the tests of `webhooks.*` share: the workspace of ../webhooks/support.ts with four callers
// of different rights, a client that also sends headers, and what a call leaves behind.
import type { ConfigObject } from '@erp/config';
import type { Json, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { expect } from 'vitest';
import { type TestSession, testApp } from '../../src/testing.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import { HOOK_HOST } from '../webhooks/receiver.ts';
import { clearEndpoints, type DeliverBench, deliverBench } from '../webhooks/support.ts';
import { AMOUNT, DEAL, NAME, PROBABILITY, STAGE } from './support.ts';

const id = (n: number) => `0190f300-0000-7000-8000-0000009e40${String(n).padStart(2, '0')}`;
const HIDDEN = { [AMOUNT]: 'hidden', [PROBABILITY]: 'hidden' };
const read = { allow: true };
const when = (field: string, value: Json) => ({
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field }, right: { value } } },
});
const manages = { manageMembers: true };

/**
 * The roles of the callers. `clerk` reads every deal but not its amount and probability, and may
 * publish, so its previews show the draft; `blind` reads nothing; `leads` reads the deals in the
 * stage `lead`.
 */
const CALLERS = {
  clerk: {
    id: id(1),
    grants: { ...manages, 'config.publish': true },
    deal: { read, fields: HIDDEN },
  },
  blind: { id: id(2), grants: manages, deal: undefined },
  leads: { id: id(3), grants: manages, deal: { read: when(STAGE, 'lead') } },
} as const;
/** The roles of endpoints, by what they hold beyond the clerk. */
const ENDPOINT_ROLES = {
  none: { id: id(11), grants: {}, deal: { read, fields: HIDDEN } },
  field: { id: id(12), grants: {}, deal: { read, fields: { [AMOUNT]: 'hidden' } } },
  action: { id: id(13), grants: {}, deal: { read, delete: read, fields: HIDDEN } },
  grant: { id: id(14), grants: { 'config.edit.pages': true }, deal: { read, fields: HIDDEN } },
  condition: { id: id(15), grants: {}, deal: { read: when(PROBABILITY, 50), fields: HIDDEN } },
} as const;
export type Beyond = Exclude<keyof typeof ENDPOINT_ROLES, 'none'>;
export const BEYOND: readonly Beyond[] = ['field', 'action', 'grant', 'condition'];
/** The id of the endpoint role that holds this beyond the clerk. */
export const roleWith = (what: keyof typeof ENDPOINT_ROLES): string => ENDPOINT_ROLES[what].id;

export const CLERK_ROLE = CALLERS.clerk.id;
/** The clerk's role as a draft of the clerk might have it: with every right. */
export const WIDE_CLERK = {
  name: { en: 'clerk' },
  grants: { manageMembers: true, customize: true },
  rules: { [DEAL]: { read, create: read, update: read, delete: read } },
};

const roles = Object.entries({ ...CALLERS, ...ENDPOINT_ROLES }).map(
  ([key, { id, grants, deal }]) =>
    ({
      id,
      kind: 'role',
      key: `x_webhook_${key}`,
      rev: 1,
      body: { name: { en: key }, grants, rules: deal ? { [DEAL]: deal } : {} },
    }) as unknown as ConfigObject,
);

export type Caller = 'admin' | 'clerk' | 'blind' | 'leads' | 'viewer';
export interface Answered<T = Record<string, unknown>> {
  status: number;
  data: T;
}

export interface WebhookBench extends DeliverBench {
  sessions: Record<Caller, TestSession>;
  /** Calls `webhooks.<name>`, as the administrator unless told otherwise. */
  call<T = Record<string, unknown>>(
    name: string,
    input?: unknown,
    as?: Caller | { cookie: string },
    headers?: Record<string, string>,
  ): Promise<Answered<T>>;
  /** The answer of a call of the administrator that must succeed. */
  ok<T = Record<string, unknown>>(name: string, input?: unknown): Promise<T>;
  /** Creates an endpoint through the API. */
  create(over?: Record<string, unknown>): Promise<{ id: string; secret: string }>;
  /** A new deal in a stage, its event handled before any endpoint of a case wants it. */
  deal(stage: string): Promise<string>;
  /** Changes a deal, which is an event `record.updated`. */
  updateDeal(id: string): Promise<void>;
  /** After each case: forgets the calls, the endpoints and the deliveries. */
  clear(): Promise<void>;
}

export async function webhookBench(): Promise<WebhookBench> {
  const b = await deliverBench(roles);
  const { ws, db } = b;
  await grantFeatures(ws.tenantId, ['builder', 'builder.role_preview']);
  const { admin, sales, viewer, limited } = ws.members;
  const actor = { userId: null, staffId: null, requestId: 'webhooks-procedures-test' };
  await setUserRoles(db, actor, sales.userId, [CALLERS.clerk.id]);
  await setUserRoles(db, actor, viewer.userId, [CALLERS.blind.id]);
  await setUserRoles(db, actor, limited.userId, [CALLERS.leads.id]);
  const sessions = {
    admin: admin.session,
    clerk: sales.session,
    blind: viewer.session,
    leads: limited.session,
    viewer: ws.mover.session,
  };
  const app = testApp();
  const call: WebhookBench['call'] = async (name, input, as = 'admin', headers = {}) => {
    const { cookie } = typeof as === 'string' ? sessions[as] : as;
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/rpc/webhooks/${name}`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          'content-type': 'application/json',
          cookie,
          ...headers,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    return { status: res.status, data: ((await res.json()) as { json: never }).json };
  };
  const ok: WebhookBench['ok'] = async <T>(name: string, input?: unknown) => {
    const res = await call<T>(name, input);
    expect(res.status, `${name} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data;
  };
  return {
    ...b,
    sessions,
    call,
    ok,
    create: (over) => ok('create', newEndpoint(over)),
    async deal(stage) {
      const values = { [NAME]: `Deal ${stage}`, [STAGE]: stage };
      const { id } = await b.deals.create(DEAL, { values });
      await b.run();
      return id;
    },
    async updateDeal(id) {
      const row = await b.deals.get(DEAL, id);
      await b.deals.update(DEAL, id, {
        expectedVersion: row?.version as number,
        values: { [NAME]: `Changed ${newId()}` },
      });
    },
    async clear() {
      b.receiver.reset();
      await clearEndpoints(db);
      await ownerRows(db, 'delete from tenant.webhook_deliveries where tenant_id = $1::uuid');
    },
  };
}

/** A valid input of `webhooks.create`; its address holds a token, as some receivers ask for. */
export const PATH_TOKEN = 'path-token-41c7';
export const newEndpoint = (over: Record<string, unknown> = {}) => ({
  id: newId(),
  name: 'Orders',
  url: `https://${HOOK_HOST}/in/${PATH_TOKEN}?key=${PATH_TOKEN}`,
  events: ['record.updated'],
  roleId: roleWith('none'),
  ...over,
});

/** The refusals of an answer as `path code`. */
export function refusals({ data }: Answered<unknown>): string[] {
  const { code, data: detail } = data as {
    code?: string;
    data?: { issues?: { path: string; code: string }[]; reason?: string };
  };
  if (detail?.issues) return detail.issues.map((i) => `${i.path} ${i.code}`);
  return [[code, detail?.reason].filter(Boolean).join(' ')];
}

/** Rows of a query in the tenant, as the table owner reads them; `$1` is the tenant's id. */
export function ownerRows(
  db: TenantDb,
  sql: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    const rows = await c.query(sql, [db.tenantId, ...params]);
    await c.query('commit');
    return rows;
  });
}

/** The audit entries `webhook.*` a person made, as `action` and `detail`, oldest first. */
export const auditOf = (db: TenantDb, endpointId?: string) =>
  ownerRows(
    db,
    `select action, detail from
       (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
      where tenant_id = $1::uuid and action like 'webhook.%' and actor_user_id is not null
        and ($2::text is null or detail->>'endpointId' = $2)
      order by at, id`,
    [endpointId ?? null],
  );

/** Makes the sign-in of a session `minutes` old. */
export const setSignInAge = (session: TestSession, minutes: number): Promise<unknown> => {
  const part = session.cookie.split('; ').find((c) => c.includes('session_token=')) ?? '';
  const token = decodeURIComponent(part.slice(part.indexOf('=') + 1)).split('.')[0];
  return withConn('migrator', 'platform', (c) =>
    c.query(
      `update auth.session set authenticated_at = now() - make_interval(mins => $2::int),
              created_at = now() - make_interval(mins => $2::int)
        where token = $1`,
      [token, minutes],
    ),
  );
};

export interface RowInput {
  status: string;
  attempts?: number;
  /** How old the event is, in hours. */
  hours?: number;
  topic?: string;
  recordId?: string;
  count?: number;
}
/** Writes `count` deliveries of an endpoint without a job, and answers their ids. */
export async function addRows(db: TenantDb, endpointId: string, row: RowInput): Promise<string[]> {
  const ids = Array.from({ length: row.count ?? 1 }, () => newId());
  await inChange(db, (tx) =>
    tx.query(
      `insert into tenant.webhook_deliveries (tenant_id, id, endpoint_id, event_id, topic, type_id,
         record_id, status, attempts, created_at)
       select $1::uuid, x, $3::uuid, x, $4, $5::uuid, $6::uuid, $7, $8,
              clock_timestamp() - make_interval(secs => $9::float8 * 3600)
         from unnest($2::uuid[]) as x`,
      [
        tx.tenantId,
        ids,
        endpointId,
        row.topic ?? 'record.updated',
        row.recordId ? DEAL : null,
        row.recordId ?? null,
        row.status,
        row.attempts ?? 0,
        row.hours ?? 0,
      ],
    ),
  );
  return ids;
}

/**
 * Runs `during` while another connection holds the endpoint's row `for share`, as a claim or the
 * fan-out does, once `started` waits for that lock; then lets go and answers what `started` did.
 */
export async function whileShared<T>(
  db: TenantDb,
  endpointId: string,
  started: () => Promise<T>,
  during: (
    query: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>,
  ) => Promise<void>,
): Promise<T> {
  let running: Promise<T> | undefined;
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    const [me] = await c.query<{ pid: number }>(
      `select pg_backend_pid() as pid from tenant.webhook_endpoints
        where tenant_id = $1::uuid and id = $2::uuid for share`,
      [db.tenantId, endpointId],
    );
    running = started();
    const deadline = Date.now() + 5_000;
    for (let waits = false; !waits; ) {
      if (Date.now() > deadline) throw new Error('nothing waited for the endpoint');
      const found = await c.query(
        'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
        [me?.pid],
      );
      waits = found.length > 0;
    }
    await during((sql, params) => c.query(sql, params));
    await c.query('commit');
  });
  return running as Promise<T>;
}
