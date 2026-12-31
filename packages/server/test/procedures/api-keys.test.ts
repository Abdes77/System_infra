// `apiKeys.*` (docs/design/part-09.md 2.10, 4.2; step T09AS09): who may make, rename, revoke and
// read keys, each refusal with its path and code, what the audit and the events hold, and that a
// key is never stronger than who made it: the rights are the ones held at the moment of the write,
// in the configuration published at that moment. Keys are used at `/api/v1` as a program does.
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished, loadConfigInput } from '@erp/config/server';
import { AUDIT_TABLES, OUTBOX_TABLES, platformApi, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { saveOrgUnit, setMembership, setUserRoles } from '@erp/permissions/server';
import { call } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_KEY_PREFIX, parseApiKey } from '../../src/api-keys/format.ts';
import { createSupportSession } from '../../src/auth/index.ts';
import { PREVIEW_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import { sha256Hex } from '../../src/hash.ts';
import type { RequestContext } from '../../src/middleware/context.ts';
import { procedures } from '../../src/procedures/index.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { keyFor, tenantSql, v1 } from '../api-keys/support.ts';
import { redeemedSupportHandoff } from '../notifications/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  type Answer,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  NAME,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/**
 * Run after each load of the configuration, with its number since `count` was set to 0. In a call of
 * `apiKeys.create` the first load is the request path's; the next are those of `createApiKey`,
 * each before its transaction.
 */
type AfterLoad = (load: number) => Promise<void>;
const loaded = vi.hoisted((): { after: AfterLoad | null; count: number } => ({
  after: null,
  count: 0,
}));
vi.mock('@erp/config/server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/config/server')>();
  return {
    ...real,
    loadConfigInput: async (...args: Parameters<typeof real.loadConfigInput>) => {
      const found = await real.loadConfigInput(...args);
      loaded.count += 1;
      await loaded.after?.(loaded.count);
      return found;
    },
  };
});

const CASE_MS = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const seedActor = { userId: null, staffId: null, requestId: 'api-keys-test' };

/** Fields of the tenant: a computed one over the probability, and the unit of a deal. */
const DOUBLE = newId();
const BRANCH = newId();
const ROLE = {
  /** Manages members; reads and writes deals, but never sees their amount or probability. */
  manager: newId(),
  /** Manages members; reads the deals of their own primary unit. */
  branchManager: newId(),
  /** Reads every deal and hides nothing. */
  reader: newId(),
  /** Writes deals, every field. */
  writer: newId(),
  /** What the manager reads: amount and probability hidden. */
  covered: newId(),
  /** As `covered`, but only the deals whose hidden probability is high. */
  onHidden: newId(),
  /** The same through the computed field, which only reads the hidden one. */
  onComputed: newId(),
  /** Holds a grant the manager lacks. */
  customizer: newId(),
  /** The condition of the branch manager, word for word: it means another unit for each holder. */
  ownBranch: newId(),
  /** Published by the cases. */
  moving: newId(),
};
const when = (op: string, field: string, right: Record<string, unknown>) => ({
  v: 1,
  root: { op, left: { field }, right },
});
const allow = (condition?: unknown) => ({
  allow: true,
  ...(condition === undefined ? {} : { when: condition }),
});
const role = (id: string, name: string, deal: Record<string, unknown>, grants = {}) =>
  ({
    id,
    kind: 'role',
    key: `x_${name}`,
    rev: 1,
    body: { name: { en: name }, grants, rules: { [DEAL]: deal } },
  }) as unknown as ConfigObject;
const field = (id: string, key: string, body: Record<string, unknown>) =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, name: { en: key }, order: 900, ...body },
  }) as unknown as ConfigObject;

const manage = { manageMembers: true };
const hidden = { [AMOUNT]: 'hidden', [PROBABILITY]: 'hidden' };
const ofOwnUnit = when('eq', BRANCH, { var: 'user.primaryOrgUnit' });
const extra: ConfigObject[] = [
  field(DOUBLE, 'x_double', { type: 'number', computed: { formula: 'probability * 2' } }),
  field(BRANCH, 'x_branch', { type: 'orgUnit' }),
  role(
    ROLE.manager,
    'manager',
    { read: allow(), create: allow(), update: allow(), fields: hidden },
    manage,
  ),
  role(ROLE.branchManager, 'branch_manager', { read: allow(ofOwnUnit) }, manage),
  role(ROLE.reader, 'reader', { read: allow() }),
  role(ROLE.writer, 'writer', { read: allow(), create: allow(), update: allow() }),
  role(ROLE.covered, 'covered', { read: allow(), fields: hidden }),
  role(ROLE.onHidden, 'on_hidden', {
    read: allow(when('gt', PROBABILITY, { value: 50 })),
    fields: hidden,
  }),
  role(ROLE.onComputed, 'on_computed', {
    read: allow(when('gt', DOUBLE, { value: 50 })),
    fields: hidden,
  }),
  role(ROLE.customizer, 'customizer', { read: allow(), fields: hidden }, { customize: true }),
  role(ROLE.ownBranch, 'own_branch', { read: allow(ofOwnUnit) }),
];

interface Item {
  id: string;
  name: string;
  role: { id: string; name: Record<string, string> | null };
  last4: string;
  status: string;
  expiresAt: string | null;
  createdAt: string;
  createdBy: { id: string; name: string } | null;
  lastUsedAt: string | null;
  calls30d: number;
  version: number;
}
interface ErrorBody {
  code: string;
  data?: { reason?: string; issues?: { path: string; code: string; message?: string }[] };
}
type Made = { id: string; key: string };

let a: Workspace;
let b: Workspace;
let app: TestApp;
/** The cookie of a call and, when asked, a preview header. */
interface As {
  cookie?: string;
  preview?: string;
  on?: TestApp;
  ws?: Workspace;
}

/** Calls a procedure as A's administrator unless `as` says otherwise. */
async function rpc<T = unknown>(name: string, input?: unknown, as: As = {}): Promise<Answer<T>> {
  const ws = as.ws ?? a;
  const res = await (as.on ?? app).fetch(
    new Request(`https://${ws.host}/api/rpc/${name.replace('.', '/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: as.cookie ?? ws.members.admin.session.cookie,
        'content-type': 'application/json',
        ...(as.preview === undefined ? {} : { [PREVIEW_HEADER]: as.preview }),
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text).json : undefined) as T };
}

const inputOf = (roleId: string, more: Record<string, unknown> = {}) => ({
  id: newId(),
  name: 'Export',
  roleId,
  ...more,
});

async function make(roleId: string, more?: Record<string, unknown>, as?: As): Promise<Made> {
  const res = await rpc<Made>('apiKeys.create', inputOf(roleId, more), as);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

async function items(as?: As): Promise<Item[]> {
  const res = await rpc<{ items: Item[]; limit: number }>('apiKeys.list', undefined, as);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.items;
}
const itemOf = async (id: string, as?: As) => (await items(as)).find((k) => k.id === id);

/** Rows of the tenant's own tables, read as the table owner. */
const rowsOf = (tenantId: string, text: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      return await c.query(text, params);
    } finally {
      await c.query('commit');
    }
  });

/** Everything a refused call must leave as it was: the keys, their audit entries, their events. */
async function stored(ws: Workspace = a) {
  const keys = await rowsOf(ws.tenantId, 'select * from tenant.api_keys order by id');
  const audit = await rowsOf(
    ws.tenantId,
    AUDIT_TABLES.map(
      (t) => `select id, action, actor_user_id::text as actor_user_id,
                actor_staff_id::text as actor_staff_id, object_kind, object_id::text as object_id, detail
                from ${t} where action like 'api_key.%'`,
    ).join(' union all '),
  );
  const events = await rowsOf(
    ws.tenantId,
    OUTBOX_TABLES.map(
      (t) => `select id, topic, payload from ${t} where topic like 'api_key.%'`,
    ).join(' union all '),
  );
  return { keys, audit, events };
}
const countsOf = async (ws?: Workspace) => {
  const { keys, audit, events } = await stored(ws);
  return [JSON.stringify(keys), audit.length, events.length];
};

/** A refusal that wrote nothing; the answer's error. */
async function refused(run: () => Promise<Answer>, status: number): Promise<ErrorBody> {
  const before = await countsOf();
  const res = await run();
  expect(res.status, JSON.stringify(res.data)).toBe(status);
  expect(await countsOf(), 'nothing written').toEqual(before);
  expect(JSON.stringify(res.data)).not.toContain(API_KEY_PREFIX);
  return res.data as ErrorBody;
}
const refusedIssues = async (input: unknown, as?: As) =>
  (await refused(() => rpc('apiKeys.create', input, as), 422)).data?.issues;

/** Publishes the tenant's own objects as `edit` makes them, behind the API. */
async function publish(edit: (objects: ConfigObject[]) => ConfigObject[] = (o) => o) {
  const now = await getPublished(a.db);
  if (!now) throw new Error('no published version');
  const doc = now.doc as { schemaVersion: number; objects: ConfigObject[] };
  await commitVersion(a.db, seedActor, {
    source: 'upgrade',
    expectedVersion: now.version,
    pins: now.pins,
    doc: { ...doc, objects: edit(structuredClone(doc.objects)) } as never,
  });
}
const without = (id: string) => (objects: ConfigObject[]) => objects.filter((o) => o.id !== id);
const having = (object: ConfigObject) => (objects: ConfigObject[]) => [
  ...without(object.id)(objects),
  object,
];

const platformSql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Moves the sign-in of the session of a cookie `seconds` into the past. */
async function signedInAgo(cookie: string, seconds: number): Promise<void> {
  const part = cookie.split('; ').find((c) => c.includes('session_token=')) ?? '';
  const token = decodeURIComponent(part.slice(part.indexOf('=') + 1)).split('.')[0];
  const rows = await platformSql(
    `update auth.session set authenticated_at = now() - make_interval(secs => $2::int)
      where token = $1 returning 1`,
    [token, seconds],
  );
  expect(rows).toHaveLength(1);
}

async function overdueSince(days: number | null): Promise<void> {
  await platformSql(
    `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
     values ($1::uuid, now() - $2::int * interval '1 day', now())
     on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
    [a.tenantId, days],
  );
}

const deleteKeys = (ws: Workspace = a) =>
  tenantSql(ws.tenantId, 'delete from tenant.api_keys where tenant_id = $1::uuid', [ws.tenantId]);

const as = (ws: Workspace, who: 'viewer' | 'limited' | 'mover'): As => ({
  cookie: (who === 'mover' ? ws.mover : ws.members[who]).session.cookie,
});
/** Gives the `mover` the role, and answers a call of theirs in an app that has read it. */
async function moverWith(roleId: string): Promise<As> {
  await setUserRoles(a.db, seedActor, a.mover.userId, [roleId]);
  return { ...as(a, 'mover'), on: testApp({ roles: { get: rolesNow, clear() {} } }) };
}
const rolesNow = async (_db: unknown, userId: string): Promise<string[]> =>
  (
    await rowsOf(
      a.tenantId,
      'select role_id::text as id from tenant.user_roles where user_id = $1::uuid order by 1',
      [userId],
    )
  ).map((r) => String(r.id));

const LIST = { typeId: DEAL };

beforeAll(async () => {
  a = await crmWorkspace('standard', extra);
  b = await crmWorkspace();
  for (const ws of [a, b]) await overrideFeatures(ws.tenantId, { 'api.keys': true });
  app = testApp();
}, 120_000);
beforeEach(() => deleteKeys());
afterEach(() => {
  loaded.after = null;
});

describe('a key from its creation to its end', () => {
  it(
    'works on /api/v1 at once as its role, and stops with the next request after revoke',
    async () => {
      const made = await make(LIMITED_ROLE, { name: '  Nightly export ' });
      expect(Object.keys(made).sort()).toEqual(['id', 'key']);
      expect(parseApiKey(made.key)).toMatchObject({ tenantId: a.tenantId, keyId: made.id });
      const values = { [NAME]: 'By key', [STAGE]: 'lead' };
      const created = await v1(app, a.host, made.key, 'records/create', { ...LIST, values });
      expect(created.status, JSON.stringify(created.body)).toBe(200);
      const read = await v1(app, a.host, made.key, 'records/list', LIST);
      expect(read.status).toBe(200);

      const revoked = await rpc('apiKeys.revoke', { id: made.id });
      expect(revoked).toEqual({ status: 200, data: { ok: true } });
      expect((await v1(app, a.host, made.key, 'records/list', LIST)).status).toBe(401);

      // A second call answers the same and writes nothing.
      const before = await countsOf();
      expect(await rpc('apiKeys.revoke', { id: made.id })).toEqual(revoked);
      expect(await countsOf()).toEqual(before);
      expect(await itemOf(made.id)).toMatchObject({ name: 'Nightly export', status: 'revoked' });
    },
    CASE_MS,
  );

  it('list and usage show what a key is and what it did, never the key or its hash', async () => {
    const made = await make(ROLE.reader, { expiresInDays: 30 });
    const idle = await make(ROLE.covered);
    for (let n = 0; n < 2; n += 1) {
      expect((await v1(app, a.host, made.key, 'records/list', LIST)).status).toBe(200);
    }
    const hour = (back: number) => new Date((Math.floor(Date.now() / HOUR) - back) * HOUR);
    const add = (back: number, calls: number, errors: number) =>
      platformApi().api_key_usage_add(a.tenantId, made.id, hour(back), calls, errors, '192.0.2.7');
    await add(26, 5, 1);
    await add(24 * 29, 7, 0);
    // Outside the 30 days.
    await add(24 * 31, 100, 0);

    const list = await rpc<{ items: Item[]; limit: number }>('apiKeys.list');
    expect(list.data.limit).toBe(10);
    expect(list.data.items.map((k) => k.id)).toEqual([idle.id, made.id]);
    const [unused, used] = list.data.items as [Item, Item];
    const admin = a.members.admin;
    expect(used).toEqual({
      id: made.id,
      name: 'Export',
      role: { id: ROLE.reader, name: { en: 'reader' } },
      last4: made.key.slice(-4),
      status: 'active',
      expiresAt: expect.any(String),
      createdAt: expect.any(String),
      createdBy: { id: admin.userId, name: admin.email },
      lastUsedAt: expect.stringMatching(/:00:00\.000Z$/),
      calls30d: 14,
      version: 1,
    });
    expect(Date.now() - Date.parse(used.lastUsedAt as string)).toBeLessThan(2 * HOUR);
    const life = Date.parse(used.expiresAt as string) - Date.parse(used.createdAt);
    expect(life).toBe(30 * DAY);
    expect(unused).toMatchObject({ expiresAt: null, lastUsedAt: null, calls30d: 0 });

    interface Hours {
      hours: { hour: string; calls: number; errors: number; addresses: string[] }[];
    }
    const usage = (days: number, id = made.id) => rpc<Hours>('apiKeys.usage', { id, days });
    const month = (await usage(30)).data.hours;
    expect(month.map((h) => h.hour)).toEqual(
      month.map((h) => h.hour).sort((x, y) => (x < y ? 1 : -1)),
    );
    expect(month.reduce((sum, h) => sum + h.calls, 0)).toBe(14);
    expect(month.slice(-2)).toEqual([
      { hour: hour(26).toISOString(), calls: 5, errors: 1, addresses: ['192.0.2.7'] },
      { hour: hour(24 * 29).toISOString(), calls: 7, errors: 0, addresses: ['192.0.2.7'] },
    ]);
    expect((await usage(1)).data.hours.reduce((sum, h) => sum + h.calls, 0)).toBe(2);
    expect((await usage(30, idle.id)).data).toEqual({ hours: [] });
    expect((await usage(30, newId())).status).toBe(404);

    const { keys } = await stored();
    const shown = JSON.stringify([list.data, month]);
    for (const row of keys) expect(shown).not.toContain(row.secret_hash);
    expect(shown).not.toContain(parseApiKey(made.key)?.secret);
  }, 60_000);

  it('audits and announces each write once, without the key or its hash', async () => {
    const before = await stored();
    const made = await make(ROLE.reader, { expiresInDays: 2 });
    const renamed = await rpc('apiKeys.rename', {
      id: made.id,
      name: 'Second',
      expectedVersion: 1,
    });
    expect(renamed).toEqual({ status: 200, data: { version: 2 } });
    await rpc('apiKeys.revoke', { id: made.id });
    const after = await stored();
    const fresh = <T extends { id?: unknown }>(all: T[], old: T[]) =>
      all.filter((r) => !old.some((o) => o.id === r.id));
    const audit = fresh(after.audit, before.audit);
    const [row] = after.keys;
    if (!row) throw new Error('the key has no row');
    const detail = (name: string) => ({
      name,
      roleId: ROLE.reader,
      expiresAt: (row.expires_at as Date).toISOString(),
      last4: made.key.slice(-4),
    });
    const entry = (action: string, name: string) => ({
      id: expect.any(String),
      action,
      actor_user_id: a.members.admin.userId,
      actor_staff_id: null,
      object_kind: 'api_key',
      object_id: made.id,
      detail: detail(name),
    });
    expect(audit.sort((x, y) => (String(x.id) < String(y.id) ? -1 : 1))).toEqual([
      entry('api_key.create', 'Export'),
      entry('api_key.rename', 'Second'),
      entry('api_key.revoke', 'Second'),
    ]);
    const events = fresh(after.events, before.events);
    expect(events.map((e) => e.topic).sort()).toEqual([
      'api_key.create',
      'api_key.rename',
      'api_key.revoke',
    ]);
    for (const e of events) expect(e.payload).toEqual({ keyId: made.id });
    const secret = parseApiKey(made.key)?.secret as string;
    expect(row.secret_hash).toBe(sha256Hex(secret));
    for (const text of [secret, sha256Hex(secret)]) {
      expect(JSON.stringify([audit, events])).not.toContain(text);
    }
    expect(row).toMatchObject({
      created_by: a.members.admin.userId,
      revoked_by: a.members.admin.userId,
    });
  });

  it('lists the active keys first, then the newest, at most 200', async () => {
    await deleteKeys(b);
    const active = await keyFor(b, ROLE_IDS.viewer);
    await tenantSql(
      b.tenantId,
      `insert into tenant.api_keys
         (tenant_id, id, name, role_id, secret_hash, last4, status, created_at, created_by)
       select $1::uuid, gen_random_uuid(), 'Old ' || n, $2::uuid, repeat('0', 64), 'abcd', 'revoked',
              now() + n * interval '1 minute', $2::uuid from generate_series(1, 205) n`,
      [b.tenantId, newId()],
    );
    const list = await items({ ws: b });
    expect(list).toHaveLength(200);
    expect(list[0]?.id).toBe(active.id);
    expect(list.slice(1).map((k) => k.name)).toEqual(
      Array.from({ length: 199 }, (_, i) => `Old ${205 - i}`),
    );
    // A role and a creator that are gone.
    expect(list[1]).toMatchObject({ role: { name: null }, createdBy: null });
    await deleteKeys(b);
  });

  it('keys past their end never push a working key off the list', async () => {
    await deleteKeys(b);
    // Older than every other key, without an end, and still opening the workspace.
    const working = await keyFor(b, ROLE_IDS.viewer);
    await tenantSql(
      b.tenantId,
      `insert into tenant.api_keys
         (tenant_id, id, name, role_id, secret_hash, last4, status, expires_at, created_at, created_by)
       select $1::uuid, gen_random_uuid(), 'Ended ' || n, $2::uuid, repeat('0', 64), 'abcd',
              case when n = 205 then 'revoked' else 'active' end, now() - interval '1 second',
              now() + n * interval '1 minute', $2::uuid from generate_series(1, 205) n`,
      [b.tenantId, newId()],
    );
    const list = await items({ ws: b });
    expect(list).toHaveLength(200);
    expect(list[0]?.id).toBe(working.id);
    // Then the ended ones, newest first; the revoked one, though newest of all, ranks after them.
    expect(list.slice(1).map((k) => k.name)).toEqual(
      Array.from({ length: 199 }, (_, i) => `Ended ${204 - i}`),
    );
    await deleteKeys(b);
  });
});

describe('who may do it', () => {
  it('without manageMembers all five are FORBIDDEN', async () => {
    const { id } = await keyFor(a, ROLE.reader);
    const calls: [string, unknown][] = [
      ['list', undefined],
      ['create', inputOf(ROLE.covered)],
      ['rename', { id, name: 'Mine', expectedVersion: 1 }],
      ['revoke', { id }],
      ['usage', { id, days: 1 }],
    ];
    for (const [name, input] of calls) {
      const error = await refused(() => rpc(`apiKeys.${name}`, input, as(a, 'viewer')), 403);
      expect(error.code, name).toBe('FORBIDDEN');
    }
  });

  it('a sign-in older than 15 minutes gets SIGNIN_REQUIRED for create and rename only', async () => {
    const { id } = await keyFor(a, ROLE.reader);
    const { cookie } = a.members.admin.session;
    await signedInAgo(cookie, 16 * 60);
    try {
      for (const [name, input] of [
        ['create', inputOf(ROLE.reader)],
        ['rename', { id, name: 'Late', expectedVersion: 1 }],
      ] as const) {
        const error = await refused(() => rpc(`apiKeys.${name}`, input), 403);
        expect(error, name).toMatchObject({ code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } });
      }
      expect((await rpc('apiKeys.usage', { id, days: 1 })).status).toBe(200);
      expect((await rpc('apiKeys.revoke', { id })).status).toBe(200);
    } finally {
      await signedInAgo(cookie, 0);
    }
  });

  it('a session that does not say when it was signed in is not fresh', async () => {
    const context = {
      tenant: { id: a.tenantId },
      user: { id: a.members.admin.userId },
      actor: { userId: a.members.admin.userId, staffId: null, requestId: 'no-sign-in' },
      session: { supportStaffId: null },
      headers: new Headers(),
      limits: {},
      db: a.db,
      runtime: {},
      config: {},
      schema: {},
      policy: {},
      store: {},
    } as unknown as RequestContext;
    const before = await countsOf();
    for (const run of [
      () => call(procedures.apiKeys.create, inputOf(ROLE.reader), { context }),
      () =>
        call(
          procedures.apiKeys.rename,
          { id: newId(), name: 'Late', expectedVersion: 1 },
          { context },
        ),
    ]) {
      await expect(run()).rejects.toMatchObject({
        code: 'SIGNIN_REQUIRED',
        data: { reason: 'fresh' },
      });
    }
    expect(await countsOf()).toEqual(before);
  });

  it('a support session makes and renames no key, and may revoke one', async () => {
    const { id } = await keyFor(a, ROLE.reader);
    const { userId } = a.members.admin;
    const handoff = await redeemedSupportHandoff(userId, a.tenantId);
    const support = await createSupportSession(userId, a.tenantId, handoff.id, handoff.staffId);
    const session = { cookie: support.setCookie.split(';')[0] as string };
    for (const [name, input] of [
      ['create', inputOf(ROLE.reader)],
      ['rename', { id, name: 'By support', expectedVersion: 1 }],
    ] as const) {
      const error = await refused(() => rpc(`apiKeys.${name}`, input, session), 403);
      expect(error.code, name).toBe('FORBIDDEN');
    }
    expect((await items(session)).map((k) => k.id)).toEqual([id]);
    expect((await rpc('apiKeys.revoke', { id }, session)).status).toBe(200);
    const { audit } = await stored();
    expect(audit.filter((e) => e.object_id === id)).toEqual([
      expect.objectContaining({ action: 'api_key.revoke', actor_staff_id: handoff.staffId }),
    ]);
  });

  it('a preview makes and renames no key, also of a draft role', async () => {
    const { id } = await keyFor(a, ROLE.reader);
    for (const preview of Object.values(PREVIEW_VALUES)) {
      for (const [name, input] of [
        ['create', inputOf(ROLE.reader)],
        ['rename', { id, name: 'In a preview', expectedVersion: 1 }],
      ] as const) {
        const error = await refused(() => rpc(`apiKeys.${name}`, input, { preview }), 403);
        expect(error.code, `${name} ${preview}`).toBe('FORBIDDEN');
      }
    }
  });
});

describe('the refusals of create and rename', () => {
  it('role_not_found: an unknown role, a role of the draft only, a text that is no id', async () => {
    const drafted = await rpc<{ draft: { rev: number } }>('builder.draftGet');
    const applied = await rpc<{ rev: number }>('builder.draftApply', {
      expectedRev: drafted.data.draft.rev,
      ops: [
        {
          op: 'add',
          object: {
            id: ROLE.moving,
            kind: 'role',
            key: 'x_drafted',
            body: { name: { en: 'Drafted' }, grants: {}, rules: {} },
          },
        },
      ],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    try {
      for (const roleId of [newId(), ROLE.moving, 'admin', ROLE.reader.toUpperCase()]) {
        expect(await refusedIssues(inputOf(roleId)), roleId).toEqual([
          { path: 'roleId', code: 'role_not_found' },
        ]);
      }
    } finally {
      const { rev } = applied.data;
      expect((await rpc('builder.draftDiscard', { expectedRev: rev })).status).toBe(200);
    }
  });

  it('key_taken: the id of another key, revoked ones too', async () => {
    const made = await make(ROLE.reader);
    const again = inputOf(ROLE.reader, { id: made.id });
    expect(await refusedIssues(again)).toEqual([{ path: 'id', code: 'key_taken' }]);
    await rpc('apiKeys.revoke', { id: made.id });
    expect(await refusedIssues(again)).toEqual([{ path: 'id', code: 'key_taken' }]);
    // The id is free in every other workspace: it says nothing about this one.
    await make(ROLE_IDS.viewer, { id: made.id }, { ws: b });
    await deleteKeys(b);
  });

  it('the name: required, too_long, invalid; at most 100 characters', async () => {
    const { id } = await keyFor(a, ROLE.reader);
    for (const [name, code] of [
      ['  ', 'required'],
      ['x'.repeat(101), 'too_long'],
      ['a\u0000b', 'invalid'],
    ]) {
      const issues = [{ path: 'name', code }];
      expect(await refusedIssues(inputOf(ROLE.reader, { name }))).toEqual(issues);
      const rename = { id, name, expectedVersion: 1 };
      const error = await refused(() => rpc('apiKeys.rename', rename), 422);
      expect(error.data?.issues).toEqual(issues);
    }
    const longest = '\u{1f511}'.repeat(100);
    const made = await make(ROLE.reader, { name: longest });
    expect(await itemOf(made.id)).toMatchObject({ name: longest });
  });

  it('an expiry out of 1 to 730 days is refused; a key past its end is refused at /api/v1', async () => {
    for (const expiresInDays of [0, 731, 1.5]) {
      await refused(() => rpc('apiKeys.create', inputOf(ROLE.reader, { expiresInDays })), 400);
    }
    const made = await make(ROLE.reader, { expiresInDays: 1 });
    const status = async () => (await v1(app, a.host, made.key, 'records/list', LIST)).status;
    expect(await status()).toBe(200);
    await tenantSql(
      a.tenantId,
      `update tenant.api_keys set expires_at = now() - interval '1 second' where id = $1::uuid`,
      [made.id],
    );
    expect(await status()).toBe(401);
  });

  it('too_many_keys: 12 creates at the same moment leave 10; an ended key frees its place', async () => {
    const answers = await Promise.all(
      Array.from({ length: 12 }, () => rpc<ErrorBody>('apiKeys.create', inputOf(ROLE.reader))),
    );
    expect(answers.map((r) => r.status).sort()).toEqual([...Array(10).fill(200), 422, 422]);
    for (const r of answers.filter((x) => x.status === 422)) {
      expect(r.data.data?.issues).toEqual([{ path: '', code: 'too_many_keys' }]);
    }
    expect((await stored()).keys).toHaveLength(10);
    const [first, second] = answers.filter((r) => r.status === 200) as unknown as Answer<Made>[];
    await rpc('apiKeys.revoke', { id: first?.data.id });
    await make(ROLE.reader);
    expect(await refusedIssues(inputOf(ROLE.reader))).toHaveLength(1);
    await tenantSql(
      a.tenantId,
      `update tenant.api_keys set expires_at = now() - interval '1 second' where id = $1::uuid`,
      [second?.data.id],
    );
    await make(ROLE.reader);
  }, 60_000);

  it('rename: a stale version is a CONFLICT, an unknown or revoked key NOT_FOUND', async () => {
    const { id } = await keyFor(a, ROLE.reader);
    const rename = (more: Record<string, unknown>) => () =>
      rpc('apiKeys.rename', { id, name: 'New', expectedVersion: 1, ...more });
    expect((await rename({})()).data).toEqual({ version: 2 });
    expect(await refused(rename({}), 409)).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'version' },
    });
    await refused(rename({ id: newId() }), 404);
    await rpc('apiKeys.revoke', { id });
    await refused(rename({ expectedVersion: 3 }), 404);
    await refused(() => rpc('apiKeys.revoke', { id: newId() }), 404);
  });
});

describe('two at the same moment', () => {
  it('renames at one version: one is written, the others are a CONFLICT', async () => {
    const { id } = await make(ROLE.reader);
    const before = await stored();
    const names = ['One', 'Two', 'Three', 'Four'];
    const answers = await Promise.all(
      names.map((name) => rpc('apiKeys.rename', { id, name, expectedVersion: 1 })),
    );
    const won = answers.findIndex((res) => res.status === 200);
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409, 409, 409]);
    for (const [i, { data }] of answers.entries()) {
      expect(data).toMatchObject(
        i === won ? { version: 2 } : { code: 'CONFLICT', data: { reason: 'version' } },
      );
    }
    expect(await itemOf(id)).toMatchObject({ name: names[won], version: 2 });
    const after = await stored();
    expect(after.audit.length - before.audit.length).toBe(1);
    expect(after.events.length - before.events.length).toBe(1);
  });

  it('a rename and a revoke: the key ends revoked, and is not renamed after it', async () => {
    for (let i = 0; i < 5; i += 1) {
      const { id, key } = await make(ROLE.reader);
      const [renamed, revoked] = await Promise.all([
        rpc('apiKeys.rename', { id, name: 'Late', expectedVersion: 1 }),
        rpc('apiKeys.revoke', { id }),
      ]);
      expect(revoked.status).toBe(200);
      expect([200, 404]).toContain(renamed.status);
      const first = renamed.status === 200;
      expect(await itemOf(id)).toMatchObject({
        status: 'revoked',
        name: first ? 'Late' : 'Export',
        version: first ? 3 : 2,
      });
      expect((await v1(app, a.host, key, 'records/list', LIST)).status).toBe(401);
    }
  });
});

describe('a key is never stronger than who makes it', () => {
  it('run_as_exceeds for what the caller lacks, without a type or field id in the answer', async () => {
    const manager = await moverWith(ROLE.manager);
    // What the caller holds all of passes.
    await make(ROLE.covered, {}, manager);
    const kinds: Record<string, unknown[]> = {
      // Shows the two fields hidden from the caller.
      reader: [{ kind: 'hidden' }],
      writer: [{ kind: 'hidden' }, { kind: 'readonly' }],
      // Hides them too, but which deals it shows depends on one of them.
      onHidden: [{ kind: 'hidden', action: 'read' }],
      onComputed: [{ kind: 'hidden', action: 'read' }],
      customizer: [{ kind: 'grant', grant: 'customize' }],
      ownBranch: [{ kind: 'hidden' }],
    };
    for (const [name, found] of Object.entries(kinds)) {
      const roleId = ROLE[name as keyof typeof ROLE];
      const issues = await refusedIssues(inputOf(roleId), manager);
      expect(issues, name).toEqual([
        { path: 'roleId', code: 'run_as_exceeds', message: expect.any(String) },
      ]);
      expect(JSON.parse(issues?.[0]?.message as string), name).toEqual(
        expect.arrayContaining(found),
      );
      for (const id of [DEAL, AMOUNT, PROBABILITY, DOUBLE, BRANCH, NAME]) {
        expect(JSON.stringify(issues), name).not.toContain(id);
      }
    }
    // The administrator's role is far more than theirs.
    const admin = await refusedIssues(inputOf(ROLE_IDS.admin), manager);
    expect(admin?.map((i) => i.code)).toEqual(['run_as_exceeds']);
  }, 60_000);

  it('an administrator makes a key for a writing role in a workspace with a computed field', async () => {
    for (const roleId of [ROLE.writer, ROLE_IDS.admin, ROLE_IDS.sales]) {
      const made = await make(roleId);
      const read = await v1(app, a.host, made.key, 'records/list', LIST);
      expect(read.status, roleId).toBe(200);
    }
  });

  it('a role variable: the caller’s unit counts as it is now, and only a wider rule covers one', async () => {
    const unit = async (name: string) =>
      (
        await saveOrgUnit(a.db, seedActor, {
          parentId: null,
          kind: 'department',
          name: { en: name },
        })
      ).id;
    const [unitA, unitB] = [await unit('A'), await unit('B')];
    const isPrimary = true;
    const { userId } = a.mover;
    await setMembership(a.db, seedActor, userId, [{ orgUnitId: unitA, isPrimary }]);
    await publish(
      having(role(ROLE.moving, 'moving', { read: allow(when('eq', BRANCH, { value: unitA })) })),
    );
    const branch = await moverWith(ROLE.branchManager);
    // Reads the deals of unit A, as the caller does; the read also fills the cache of attributes.
    await make(ROLE.moving, {}, branch);
    expect(await refusedIssues(inputOf(ROLE.ownBranch), branch)).toMatchObject([
      { path: 'roleId', code: 'run_as_exceeds' },
    ]);
    await setMembership(a.db, seedActor, userId, [{ orgUnitId: unitB, isPrimary }]);
    expect(await refusedIssues(inputOf(ROLE.moving), branch)).toMatchObject([
      { path: 'roleId', code: 'run_as_exceeds' },
    ]);
    await publish(without(ROLE.moving));
  }, 60_000);

  it('a caller whose role was taken away is refused while the role cache still has it', async () => {
    await setUserRoles(a.db, seedActor, a.mover.userId, [ROLE_IDS.admin]);
    const mover = { ...as(a, 'mover'), on: testApp({ roles: cached() }) };
    await make(ROLE.reader, {}, mover);
    await setUserRoles(a.db, seedActor, a.mover.userId, [ROLE_IDS.viewer]);
    // The cache is warm: the grant check of the request path still passes.
    expect((await rpc('apiKeys.list', undefined, mover)).status).toBe(200);
    const error = await refused(() => rpc('apiKeys.create', inputOf(ROLE.reader), mover), 403);
    expect(error.code).toBe('FORBIDDEN');
  });

  it('a publish after the configuration was read: judged again with the new one', async () => {
    const wide = role(ROLE.moving, 'moving', { read: allow() });
    const narrow = role(ROLE.moving, 'moving', { read: allow(), fields: hidden });
    const manager = await moverWith(ROLE.manager);
    /** Publishes once, right after `createApiKey` read the configuration the first time. */
    const once = (edit: Parameters<typeof publish>[0]) => {
      loaded.count = 0;
      loaded.after = async (load) => {
        if (load === 2) await publish(edit);
      };
    };
    await publish(having(narrow));
    // The role grew past the caller.
    once(having(wide));
    expect(await refusedIssues(inputOf(ROLE.moving), manager)).toMatchObject([
      { path: 'roleId', code: 'run_as_exceeds' },
    ]);
    expect(loaded.count).toBe(3);
    // A publish that changes nothing for the caller: one key.
    once(having(narrow));
    await make(ROLE.moving, {}, manager);
    expect(loaded.count).toBe(3);
    // The role went.
    once(without(ROLE.moving));
    expect(await refusedIssues(inputOf(ROLE.moving), manager)).toEqual([
      { path: 'roleId', code: 'role_not_found' },
    ]);
    // A publish each time: it starts again once only.
    loaded.count = 0;
    loaded.after = async (load) => {
      if (load > 1) await publish();
    };
    const error = await refused(() => rpc('apiKeys.create', inputOf(ROLE.reader), manager), 409);
    expect(error).toMatchObject({ code: 'CONFLICT', data: { reason: 'config' } });
    expect(loaded.count).toBe(3);
  }, 60_000);

  it('a publish between the checks and the insert waits for the key', async () => {
    const order: string[] = [];
    let publishing: Promise<unknown> | undefined;
    const { version } = await loadConfigInput(a.tenantId);
    // Runs in the create's transaction, after its rights were read and the version was locked.
    const stop = registerPreCommitCheck(async (change) => {
      if (change.action !== 'api_key.create' || publishing) return;
      publishing = publish().then(() => order.push('published'));
      await new Promise((resolve) => setTimeout(resolve, 300));
      order.push('checked');
      expect((await getPublished(a.db))?.version).toBe(version);
    });
    try {
      await make(ROLE.reader);
    } finally {
      stop();
    }
    await publishing;
    expect(order).toEqual(['checked', 'published']);
  });
});

/** A role cache that never forgets, as the shared one within its 30 seconds. */
function cached() {
  const kept = new Map<string, Promise<string[]>>();
  return {
    get(db: unknown, userId: string): Promise<string[]> {
      const found = kept.get(userId) ?? rolesNow(db, userId);
      kept.set(userId, found);
      return found;
    },
    clear: () => kept.clear(),
  };
}

describe('where the workspace is read-only, shut or without the feature', () => {
  /** The statuses of the five calls in an app that reads the state anew. */
  async function statuses(): Promise<Record<string, number>> {
    const on = testApp();
    const { id } = await keyFor(a, ROLE.reader);
    const out: Record<string, number> = {};
    for (const [name, input] of [
      ['create', inputOf(ROLE.reader)],
      ['rename', { id, name: 'Still', expectedVersion: 1 }],
      ['usage', { id, days: 1 }],
      ['list', undefined],
      ['revoke', { id }],
    ] as const) {
      out[name] = (await rpc(`apiKeys.${name}`, input, { on })).status;
    }
    const { keys } = await stored();
    expect(keys.find((k) => k.id === id)).toMatchObject({ status: 'revoked' });
    return out;
  }

  it('list and revoke answer in restricted, in shut and with api.keys off; create does not', async () => {
    try {
      await overdueSince(15);
      expect((await platformApi().billing_stage(a.tenantId)).stage).toBe('restricted');
      expect(await statuses()).toEqual({
        create: 402,
        rename: 402,
        usage: 200,
        list: 200,
        revoke: 200,
      });
      await overdueSince(31);
      expect((await platformApi().billing_stage(a.tenantId)).stage).toBe('shut');
      expect(await statuses()).toEqual({
        create: 402,
        rename: 402,
        usage: 402,
        list: 200,
        revoke: 200,
      });
    } finally {
      await overdueSince(null);
    }
    await overrideFeatures(a.tenantId, { 'api.keys': false });
    try {
      expect(await statuses()).toEqual({
        create: 404,
        rename: 404,
        usage: 404,
        list: 200,
        revoke: 200,
      });
    } finally {
      await overrideFeatures(a.tenantId, { 'api.keys': true });
    }
  }, 60_000);
});

describe('what stays out of reach', () => {
  it('a key reaches no apiKeys procedure, at /api/v1 or at /api/rpc', async () => {
    const { id, key } = await make(ROLE_IDS.admin);
    const before = await countsOf();
    for (const [name, input] of [
      ['create', inputOf(ROLE.reader)],
      ['list', {}],
      ['rename', { id, name: 'Self', expectedVersion: 1 }],
      ['revoke', { id }],
      ['usage', { id, days: 1 }],
    ] as const) {
      expect((await v1(app, a.host, key, `apiKeys/${name}`, input)).status, name).toBe(404);
      const res = await app.fetch(
        new Request(`https://${a.host}/api/rpc/apiKeys/${name}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ json: input }),
        }),
      );
      expect(res.status, name).toBe(401);
    }
    expect(await countsOf()).toEqual(before);
  });

  it('another workspace’s key is in no list and no usage, and stays as it is', async () => {
    const made = await make(ROLE.reader);
    await v1(app, a.host, made.key, 'records/list', LIST);
    const other = await make(ROLE_IDS.viewer, {}, { ws: b });
    expect((await items({ ws: b })).map((k) => k.id)).toEqual([other.id]);
    expect((await items()).map((k) => k.id)).toEqual([made.id]);
    const before = await countsOf();
    for (const [name, input] of [
      ['usage', { id: made.id, days: 30 }],
      ['rename', { id: made.id, name: 'Theirs', expectedVersion: 1 }],
      ['revoke', { id: made.id }],
    ] as const) {
      expect((await rpc(`apiKeys.${name}`, input, { ws: b })).status, name).toBe(404);
    }
    expect(await countsOf()).toEqual(before);
    await deleteKeys(b);
  });
});
