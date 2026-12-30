// KC1: what an API key cannot do (docs/design/part-09.md section 5, the T09A cases 1 to 8 and 10;
// tenancy.md §6.8). Written from the design, over HTTP, on CRM workspaces with keys made through
// `apiKeys.create`. Case 9, the planted key, is in its own file. The driver is the real one,
// watched: every statement the API's role sends is seen with the tenant of its transaction.
import { contract, publicPaths } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { platformApi, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { implement } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { storeFile } from '../../src/adapters/files.ts';
import { memoryRateStore } from '../../src/limits/rate.ts';
import type { RequestContext } from '../../src/middleware/context.ts';
import { procedures } from '../../src/procedures/index.ts';
import { seedTenant, type TestApp, testApp } from '../../src/testing.ts';
import { SIGNATURE_HEADER, signWebhookBody } from '../../src/workflows/hook-signature.ts';
import { createHook } from '../../src/workflows/hooks.ts';
import { procedures as apiKeyInputs } from '../isolation-inputs/api-keys.ts';
import { jobs as apiKeyJobs } from '../isolation-jobs/api-keys.ts';
import { randomNetwork, setNetworkPolicy } from '../network/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import {
  APP_HOST,
  allProcedures,
  closeTenant,
  lockTenant,
  unique,
} from '../request-path/support.ts';
import { tenantSql, v1Request } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// ---------- what is watched ----------

/** One statement of the role `client`; `tenant` is null outside a tenant's transaction. */
interface Statement {
  tenant: string | null;
  text: string;
}
const wire = vi.hoisted(() => ({
  on: false,
  log: [] as { tenant: string | null; text: string }[],
  /** The constant-time compares made. */
  compares: 0,
}));
vi.mock('postgres', async (importOriginal) => {
  const real = (await importOriginal<{ default: (...args: unknown[]) => object }>()).default;
  type Unsafe = (text: string, params?: unknown[], options?: unknown) => unknown;
  /** The connection or transaction `sql` with its statements written down. */
  const watched = (sql: object, inTransaction: boolean): object => {
    let tenant: string | null = null;
    return new Proxy(sql, {
      get(target, name) {
        const value = Reflect.get(target, name, target);
        if (name === 'unsafe') {
          return (...args: Parameters<Unsafe>) => {
            const [text, params = []] = args;
            const at = /set_config\('app\.tenant_id', \$(\d+)/.exec(text)?.[1];
            if (inTransaction && at !== undefined) tenant = String(params[Number(at) - 1]);
            if (wire.on) wire.log.push({ tenant, text });
            return (value as Unsafe).apply(target, args);
          };
        }
        if (name === 'begin') {
          return (...args: unknown[]) => {
            const run = args.pop() as (tx: object) => unknown;
            return Reflect.apply(value, target, [...args, (tx: object) => run(watched(tx, true))]);
          };
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
      // A statement written as a tagged template; any other call of `sql` sends nothing.
      apply(target, self, args: unknown[]) {
        const [parts] = args;
        if (wire.on && Array.isArray(parts) && 'raw' in parts) {
          wire.log.push({ tenant, text: parts.join('?') });
        }
        return Reflect.apply(target as (...args: unknown[]) => unknown, self, args);
      },
    });
  };
  const connect = (...args: unknown[]) => {
    const sql = real(...args);
    return String(args[0]).includes('//erp_client:') ? watched(sql, false) : sql;
  };
  return { default: Object.assign(connect, real) };
});
vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return {
    ...real,
    timingSafeEqual: (...args: Parameters<typeof real.timingSafeEqual>) => {
      wire.compares += 1;
      return real.timingSafeEqual(...args);
    },
  };
});

/** What `run` sends to the databases, and how many secrets it compares. */
async function watch(run: () => Promise<unknown>): Promise<{
  sent: Statement[];
  /** The tenants whose data was asked for. */
  tenants: string[];
  /** The tenants whose key table was read. */
  keyReads: (string | null)[];
  /** The reads of a tenant's state (each asks for its billing) in the platform database. */
  stateReads: number;
  compares: number;
}> {
  wire.log.length = 0;
  wire.compares = 0;
  wire.on = true;
  try {
    await run();
  } finally {
    wire.on = false;
  }
  const sent = [...wire.log];
  return {
    sent,
    tenants: [...new Set(sent.flatMap((s) => (s.tenant === null ? [] : [s.tenant])))],
    keyReads: sent.filter((s) => s.text.includes('tenant.api_keys')).map((s) => s.tenant),
    stateReads: sent.filter((s) => s.text.includes('billing_state')).length,
    compares: wire.compares,
  };
}

// ---------- the workspaces ----------

const CASE_MS = 30_000;
const actor = { userId: null, staffId: null, requestId: 'api-keys-attacks-test' };
const field = (key: string, typeId = DEAL) => objectOf('field', key, typeId).id;
const DESCRIPTION = field('description');
const CLOSE = field('expected_close');
const COMPANY_NAME = field('name', COMPANY);
/** Fields of the tenant on a deal, all hidden from the program. */
const SECRET = newId();
const TIER = newId();
const DOUBLE = newId();
const ROLE = { program: newId(), moving: newId() };
const WORKFLOW = newId();

/** The fields of a deal the program must never see; the last is computed from another of them. */
const HIDDEN = [SECRET, TIER, AMOUNT, PROBABILITY, CLOSE, DOUBLE];
const PLANTED = {
  secret: 'zanzibarword',
  amount: 48_151_623_420,
  probability: 4_827_159_263,
  double: 9_654_318_526,
  close: '2061-07-19',
  open: 'planted_open',
  inner: 'planted_inner',
  company: 'Quetzalcorp',
  outside: 'Outsideword',
};

const object = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key: `x_${key}`, rev: 1, body }) as unknown as ConfigObject;
const allow = { allow: true };
const dealField = (id: string, key: string, body: Record<string, unknown>) =>
  object(id, 'field', key, {
    typeId: DEAL,
    name: { en: `Planted label ${key}` },
    order: 900,
    ...body,
  });
/** The role of the program: some fields hidden, one read-only, and no deal of the inner tier. */
const programRole = object(ROLE.program, 'role', 'program', {
  name: { en: 'Program' },
  grants: {},
  rules: {
    [DEAL]: {
      read: {
        allow: true,
        when: {
          v: 1,
          root: {
            op: 'or',
            args: [
              { op: 'empty', arg: { field: TIER } },
              { op: 'ne', left: { field: TIER }, right: { value: PLANTED.inner } },
            ],
          },
        },
      },
      create: allow,
      update: allow,
      fields: {
        ...Object.fromEntries(
          HIDDEN.filter((id) => id !== DOUBLE).map((id) => [id, 'hidden' as const]),
        ),
        [DESCRIPTION]: 'readonly',
      },
    },
    [COMPANY]: { read: allow, create: allow, fields: { [COMPANY_NAME]: 'hidden' } },
  },
});
const incomingStep = newId();
const extra: ConfigObject[] = [
  dealField(SECRET, 'secret', { type: 'text' }),
  dealField(TIER, 'tier', {
    type: 'choice',
    options: [PLANTED.open, PLANTED.inner].map((id) => ({ id, label: { en: `Label of ${id}` } })),
  }),
  dealField(DOUBLE, 'double', { type: 'number', computed: { formula: 'probability * 2' } }),
  programRole,
  object(WORKFLOW, 'workflow', 'incoming', {
    name: { en: 'Incoming' },
    enabled: true,
    start: incomingStep,
    trigger: { kind: 'webhook', inputs: [] },
    runAs: { kind: 'role', roleId: ROLE_IDS.sales },
    steps: [{ id: incomingStep, type: 'condition', when: { formula: '1 = 1' } }],
  }),
];

interface Key {
  id: string;
  key: string;
}
interface Reply {
  status: number;
  headers: Record<string, string>;
  text: string;
  body: unknown;
}
interface Row {
  id: string;
  version: number;
  ownerId: string | null;
  createdBy: string | null;
  values: Record<string, unknown>;
}
interface ErrorBody {
  code: string;
  data?: Record<string, unknown>;
}

let a: Workspace;
let b: Workspace;
/** Keys of A: one that may do everything, and the program's. */
let admin: Key;
let program: Key;
let ofB: Key;

/** An app with caches of its own; its usage is not written, so what is counted is the request. */
const newApp = (deps: Parameters<typeof testApp>[0] = {}): TestApp =>
  testApp({ usage: async (_: UsageItem[]) => {}, reportError: () => {}, ...deps });

/**
 * The same with a clock that stands still, so the hosts and states it has read stay known however
 * slow the run: a statement seen is one the request itself caused.
 */
const stillApp = (): TestApp => newApp({ now: () => 0 });

/** Calls a procedure as the administrator of a workspace, through `/api/rpc`. */
async function member<T = unknown>(ws: Workspace, name: string, input?: unknown, app = newApp()) {
  const res = await app.as(ws.members.admin.session, ws.host).call(name, input);
  return res as { status: number; data: T };
}
async function made<T = Row>(ws: Workspace, name: string, input: unknown): Promise<T> {
  const res = await member<T>(ws, name, input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}
const newKey = (ws: Workspace, roleId: string, id = newId()): Promise<Key> =>
  made<Key>(ws, 'apiKeys.create', { id, name: 'Attack', roleId });

async function replyOf(res: Response): Promise<Reply> {
  const text = await res.text();
  const headers = Object.fromEntries(res.headers);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: res.status, headers, text, body };
}

/** `POST /api/v1/<path>` with a key. Case 4: no answer of `/api/v1` ever sets a cookie. */
async function ask(
  app: TestApp,
  host: string,
  key: string | null,
  path: string,
  input?: unknown,
  headers?: Record<string, string>,
): Promise<Reply> {
  const res = await app.fetch(v1Request(host, key, path, input, headers));
  expect(res.headers.getSetCookie()).toEqual([]);
  return replyOf(res);
}
const codeOf = (reply: Reply) => ({
  status: reply.status,
  code: (reply.body as ErrorBody | undefined)?.code,
});
/** All an answer tells but the request id. */
const told = ({ status, headers, text }: Reply) => {
  const { 'x-request-id': requestId, ...rest } = headers;
  expect(requestId).toBeTruthy();
  return { status, headers: rest, text };
};
/** The same without the count of calls in `ratelimit-*`, which each accepted call moves. */
const toldByKey = (reply: Reply) => {
  const { headers, ...rest } = told(reply);
  const { 'ratelimit-remaining': _left, 'ratelimit-reset': _reset, ...same } = headers;
  return { ...rest, headers: same };
};

const LIST = { typeId: DEAL };
const refused = { status: 401, code: 'UNAUTHENTICATED' };
const gone = { status: 404, code: 'NOT_FOUND' };
const hex = (id: string) => id.replaceAll('-', '');
const secretOf = (key: string) => key.slice(-43);
const changedLast = (key: string) => `${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`;

const platformSql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const setLimits = (tenantId: string, limits: Record<string, number>) =>
  platformSql(
    `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set limits = $2::jsonb`,
    [tenantId, JSON.stringify(limits)],
  );

const deal = (name: string, more: Record<string, unknown> = {}) => ({
  [NAME]: name,
  [STAGE]: 'lead',
  ...more,
});
const planted = (tier: string) => ({
  [SECRET]: PLANTED.secret,
  [AMOUNT]: { amount: PLANTED.amount, currency: 'EUR' },
  [PROBABILITY]: PLANTED.probability,
  [CLOSE]: PLANTED.close,
  [TIER]: tier,
  [DESCRIPTION]: 'As the administrator wrote it',
});

beforeAll(async () => {
  [a, b] = [await crmWorkspace('standard', extra), await crmWorkspace()];
  const on = { 'api.keys': true, 'records.search': true };
  await overrideFeatures(a.tenantId, {
    ...on,
    'workflows.core': true,
    'workflows.incoming': true,
  });
  await overrideFeatures(b.tenantId, on);
  admin = await newKey(a, ROLE_IDS.admin);
  program = await newKey(a, ROLE.program);
  ofB = await newKey(b, ROLE_IDS.admin);
}, 120_000);

// ---------- the cases ----------

describe('T09A case 1: a key of A on another host', () => {
  it('on B’s host: 401, no statement for any tenant, B’s key table not read', async () => {
    const cold = stillApp();
    const first = await watch(async () => {
      expect(codeOf(await ask(cold, b.host, admin.key, 'records/list', LIST))).toEqual(refused);
    });
    expect(first.tenants).toEqual([]);
    expect(first.keyReads).toEqual([]);
    // The host is known now: nothing at all is asked of any database, whatever the path.
    const bOf = (key: string) => key.replace(hex(a.tenantId), hex(b.tenantId));
    const next = await watch(async () => {
      for (const path of ['records/list', 'records/create', 'publicApi/self', 'apiKeys/list']) {
        expect(codeOf(await ask(cold, b.host, admin.key, path, LIST)), path).toEqual(refused);
      }
    });
    expect(next.sent).toEqual([]);
    expect(next.compares).toBe(0);
    // The control: a key that names B is looked up, in B alone, and is no key of B's.
    const control = await watch(async () => {
      expect(codeOf(await ask(cold, b.host, bOf(admin.key), 'records/list', LIST))).toEqual(
        refused,
      );
    });
    expect(control.tenants).toEqual([b.tenantId]);
    expect(control.keyReads).toEqual([b.tenantId]);
  });

  it('on the host of a workspace without the public API: the same 401, so nothing of it is told', async () => {
    const bare = await seedTenant({
      subdomain: unique('bare'),
      plan: 'standard',
      users: [`${unique('owner')}@example.test`],
    });
    const app = newApp();
    const none = await ask(app, bare.host, null, 'records/list', LIST);
    expect(codeOf(none)).toEqual(refused);
    const foreign = await ask(app, bare.host, admin.key, 'records/list', LIST);
    expect(told(foreign)).toEqual(told(none));
  });

  it('on app.<domain>: 404, and no tenant is asked', async () => {
    const seen = await watch(async () => {
      expect(codeOf(await ask(newApp(), APP_HOST, admin.key, 'records/list', LIST))).toEqual(gone);
    });
    expect(seen.tenants).toEqual([]);
    expect(seen.keyReads).toEqual([]);
  });
});

describe('T09A case 2: a key with A’s tenant part and the id of a key of B', () => {
  it('is 401 on both hosts, and is looked up in A only', async () => {
    const forged = ofB.key.replace(hex(b.tenantId), hex(a.tenantId));
    expect(forged).not.toBe(ofB.key);
    const app = stillApp();
    const none = await ask(app, a.host, null, 'records/list', LIST);
    await ask(app, b.host, null, 'records/list', LIST);
    const onA = await watch(async () => {
      expect(told(await ask(app, a.host, forged, 'records/list', LIST))).toEqual(told(none));
    });
    expect(onA.tenants).toEqual([a.tenantId]);
    expect(onA.keyReads).toEqual([a.tenantId]);
    const onB = await watch(async () => {
      expect(told(await ask(app, b.host, forged, 'records/list', LIST))).toEqual(told(none));
    });
    expect(onB.sent).toEqual([]);
    // The control: B's key as it was made opens B.
    expect((await ask(app, b.host, ofB.key, 'records/list', LIST)).status).toBe(200);
  });
});

describe('T09A case 3: every key that is not good', () => {
  it(
    'gets one identical 401, after one read of the key, one compare and no fresh state',
    async () => {
      const app = stillApp();
      const [revoked, expired] = [await newKey(a, ROLE_IDS.admin), await newKey(a, ROLE_IDS.admin)];
      for (const { key } of [admin, revoked, expired]) {
        expect((await ask(app, a.host, key, 'records/list', LIST)).status).toBe(200);
      }
      await made(a, 'apiKeys.revoke', { id: revoked.id });
      await tenantSql(
        a.tenantId,
        `update tenant.api_keys set expires_at = now() - interval '1 second'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [a.tenantId, expired.id],
      );
      const unknownId = admin.key.replace(hex(admin.id), hex(newId()));
      const lookedUp: Record<string, string> = {
        revoked: revoked.key,
        expired: expired.key,
        'a wrong secret': admin.key.replace(secretOf(admin.key), secretOf(ofB.key)),
        'a changed last character': changedLast(admin.key),
        'an unknown id': unknownId,
      };
      const notAKey: Record<string, string | null> = {
        'no header': null,
        'an empty bearer': '',
        malformed: 'erpk1_malformed',
        'cut off': admin.key.slice(0, -1),
        'one character more': `${admin.key}A`,
        'another prefix': admin.key.replace('erpk1_', 'erpk2_'),
        'of B': ofB.key,
      };
      const one = told(await ask(app, a.host, null, 'records/list', LIST));
      expect(one.status).toBe(401);
      expect(JSON.parse(one.text)).toEqual({
        defined: true,
        code: 'UNAUTHENTICATED',
        status: 401,
        message: expect.any(String),
      });
      for (const [name, key] of Object.entries({ ...notAKey, ...lookedUp })) {
        for (const path of ['records/list', 'publicApi/self', 'builder/publish']) {
          const seen = await watch(async () => {
            expect(told(await ask(app, a.host, key, path, LIST)), name).toEqual(one);
          });
          expect(seen.stateReads, name).toBe(0);
          if (name in lookedUp) {
            expect(seen.keyReads, name).toEqual([a.tenantId]);
            expect(seen.compares, name).toBe(1);
            // Nothing but the key's own read: no other tenant, and nothing of the platform but where
            // the database of A is, which the process asks once a minute.
            expect(seen.tenants, name).toEqual([a.tenantId]);
            const platform = seen.sent.filter((s) => s.tenant === null).map((s) => s.text);
            expect(
              platform.filter((text) => !text.includes('tenant_runtime')),
              name,
            ).toEqual([]);
          } else {
            expect(seen.sent, name).toEqual([]);
          }
        }
      }
      // The control: the same count sees the fresh state of a good key.
      const good = await watch(async () => {
        expect((await ask(app, a.host, admin.key, 'records/list', LIST)).status).toBe(200);
      });
      expect(good.compares).toBe(1);
      expect(good.stateReads).toBeGreaterThan(0);
    },
    CASE_MS,
  );
});

describe('T09A case 4: the cookie and the key each open their own surface only', () => {
  it('on /api/v1 the cookie of a member is never read', async () => {
    const app = stillApp();
    const { cookie } = a.members.admin.session;
    // The control: the cookie is a good one.
    expect((await member(a, 'me.get', undefined, app)).status).toBe(200);
    const none = told(await ask(app, a.host, null, 'records/list', LIST));
    for (const key of [null, changedLast(admin.key), ofB.key]) {
      const { keyReads, sent } = await watch(async () => {
        const reply = await ask(app, a.host, key, 'records/list', LIST, { cookie });
        expect(told(reply)).toEqual(none);
      });
      // Nor is it looked up for a request that is refused: only a key of A is.
      const statements = sent.filter((s) => !s.text.includes('tenant_runtime'));
      expect(keyReads).toEqual(key?.includes(hex(a.tenantId)) ? [a.tenantId] : []);
      expect(statements.filter((s) => s.tenant === null)).toEqual([]);
      if (keyReads.length === 0) expect(statements).toEqual([]);
    }
    // With a good key the answer, and every statement behind it, is the one without a cookie. Where
    // the database of A is, which the process asks once a minute, is left out of the comparison.
    const texts = async (headers?: Record<string, string>) => {
      let reply: Reply | undefined;
      const { sent } = await watch(async () => {
        reply = await ask(app, a.host, program.key, 'publicApi/self', undefined, headers);
      });
      return { body: reply?.body, sent: sent.filter((s) => !s.text.includes('tenant_runtime')) };
    };
    await texts();
    const plain = await texts();
    expect(plain.body).toMatchObject({ key: { id: program.id }, role: { id: ROLE.program } });
    expect(plain.sent.length).toBeGreaterThan(0);
    expect(await texts({ cookie })).toEqual(plain);
    const input = { typeId: DEAL, values: deal('With a cookie', { [SECRET]: 'By the cookie' }) };
    const reply = await ask(app, a.host, program.key, 'records/create', input, { cookie });
    expect(reply.status, reply.text).toBe(200);
    const row = reply.body as Row;
    expect(row).toMatchObject({ ownerId: null, createdBy: null });
    // The administrator's cookie could have written it; the program's role cannot.
    const stored = await made(a, 'records.get', { typeId: DEAL, id: row.id });
    expect(stored.values).toEqual(deal('With a cookie'));
  });

  it(
    'a key is no session on /api/rpc: every procedure of a tenant is 401',
    async () => {
      const app = newApp();
      const tenantOnes = allProcedures.filter((p) => p.meta.scope === 'tenant');
      expect(tenantOnes.length).toBeGreaterThan(100);
      for (const { name } of tenantOnes) {
        const res = await app.fetch(
          new Request(`https://${a.host}/api/rpc/${name.replaceAll('.', '/')}`, {
            method: 'POST',
            headers: {
              authorization: `Bearer ${admin.key}`,
              origin: `https://${a.host}`,
              'content-type': 'application/json',
            },
            body: JSON.stringify({ json: LIST }),
          }),
        );
        expect(res.status, name).toBe(401);
        expect(await res.json(), name).toMatchObject({ json: { code: 'UNAUTHENTICATED' } });
        expect(res.headers.getSetCookie(), name).toEqual([]);
      }
    },
    CASE_MS,
  );

  it('on /api/rpc a key changes no answer of a procedure that needs no workspace either', async () => {
    const app = newApp();
    const others = allProcedures.filter((p) => p.meta.scope !== 'tenant').map((p) => p.name);
    expect(others).toEqual(expect.arrayContaining(['tenants.mine', 'tenants.handoff']));
    for (const host of [a.host, APP_HOST]) {
      const send = async (name: string, headers: Record<string, string>) => {
        const res = await app.fetch(
          new Request(`https://${host}/api/rpc/${name.replaceAll('.', '/')}`, {
            method: 'POST',
            headers: { origin: `https://${host}`, 'content-type': 'application/json', ...headers },
            body: JSON.stringify({ json: { tenantId: a.tenantId } }),
          }),
        );
        return { ...toldByKey(await replyOf(res)), cookies: res.headers.getSetCookie() };
      };
      for (const name of others) {
        const anonymous = await send(name, {});
        const withKey = await send(name, { authorization: `Bearer ${admin.key}` });
        expect(withKey, `${name} on ${host}`).toEqual(anonymous);
        if (name.startsWith('tenants.')) expect(withKey.status, name).toBeGreaterThanOrEqual(400);
      }
    }
  });

  it('a key opens no sign-in route, file route, hook route or the cron route', async () => {
    const app = newApp();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    const file = await storeFile(a.db, actor, {
      kind: 'private',
      contentType: 'image/png',
      bytes: png,
    });
    const hook = await createHook(a.db, actor, { id: newId(), workflowId: WORKFLOW });
    const send = async (method: string, path: string, headers: Record<string, string>) => {
      const res = await app.fetch(
        new Request(`https://${a.host}${path}`, {
          method,
          headers: { origin: `https://${a.host}`, 'content-type': 'application/json', ...headers },
          body: method === 'GET' ? null : '{}',
        }),
      );
      return { ...told(await replyOf(res)), cookies: res.headers.getSetCookie() };
    };
    // The control: the hook is a live one.
    const signed = { [SIGNATURE_HEADER]: signWebhookBody(hook.secret, '{}', new Date()) };
    expect((await send('POST', `/api/hooks/${hook.id}`, signed)).status).toBe(202);
    const authorization = `Bearer ${admin.key}`;
    const statuses: Record<string, number> = {};
    for (const [method, path] of [
      ['GET', '/api/auth/get-session'],
      ['POST', '/api/auth/sign-out'],
      ['POST', '/api/auth/organization/accept-invitation'],
      ['GET', '/api/auth/organization/list'],
      ['POST', '/api/auth/api-key/create'],
      ['GET', `/api/files/${file}`],
      ['POST', `/api/hooks/${hook.id}`],
      ['GET', '/api/internal/cron'],
    ] as const) {
      const anonymous = await send(method, path, {});
      const withKey = await send(method, path, { authorization });
      // Sign-out clears the cookie for anyone; a key changes nothing in any answer.
      expect(withKey, path).toEqual(anonymous);
      statuses[path.replace(/[0-9a-f-]{36}$/, ':id')] = withKey.status;
      if (path === '/api/auth/get-session') expect(withKey.text).toBe('null');
    }
    expect(statuses).toMatchObject({ '/api/files/:id': 404, '/api/hooks/:id': 404 });
  });
});

describe('T09A case 5: what is not public is not there', () => {
  it(
    'every other procedure of the contract is the 404 of an unknown path, and none ran',
    async () => {
      const open = new Set(publicPaths(contract));
      const ran: string[] = [];
      /** The router with every handler that is not public replaced by one that says it ran. */
      const router = watchedRouter(open, ran);
      const app = newApp({ router: router as never });
      const closed = allProcedures.map((p) => p.name).filter((name) => !open.has(name));
      expect(closed).toEqual(
        expect.arrayContaining([
          'builder.publish',
          'members.list',
          'apiKeys.create',
          'connections.list',
        ]),
      );
      expect(closed.length).toBe(allProcedures.length - open.size);
      const unknown = toldByKey(await ask(app, a.host, admin.key, 'nothing/here', LIST));
      expect(unknown.status).toBe(404);
      for (const name of closed) {
        const reply = await ask(app, a.host, admin.key, name.replaceAll('.', '/'), LIST);
        expect(toldByKey(reply), name).toEqual(unknown);
      }
      for (const path of ['builder.publish', 'records/../builder/publish', 'records/exportCsv/']) {
        expect(toldByKey(await ask(app, a.host, admin.key, path, LIST)), path).toEqual(unknown);
      }
      expect(ran).toEqual([]);
      // The controls: the same app serves a public one, and its other handlers do run for a member.
      expect((await ask(app, a.host, admin.key, 'records/list', LIST)).status).toBe(200);
      await member(a, 'me.get', undefined, app);
      expect(ran).toEqual(['me.get']);
    },
    CASE_MS,
  );
});

/** `procedures` with each handler outside `open` replaced by one that adds its name to `ran`. */
function watchedRouter(open: ReadonlySet<string>, ran: string[]): Record<string, unknown> {
  type Implementer = { handler(fn: () => unknown): unknown } & Record<string, unknown>;
  const impl = implement(contract).$context<RequestContext>() as unknown as Implementer;
  const out: Record<string, unknown> = {};
  const at = (root: unknown, path: string[]) =>
    path.reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], root);
  for (const { name } of allProcedures) {
    const path = name.split('.');
    const parent = path.slice(0, -1).reduce<Record<string, unknown>>((node, key) => {
      node[key] ??= {};
      return node[key] as Record<string, unknown>;
    }, out);
    parent[path.at(-1) as string] = open.has(name)
      ? at(procedures, path)
      : (at(impl, path) as Implementer).handler(() => {
          ran.push(name);
        });
  }
  return out;
}

describe('T09A case 6: a change of the workspace, the key or the role acts on the next request', () => {
  let c: Workspace;
  let app: TestApp;
  const list = async (key: string) => codeOf(await ask(app, c.host, key, 'records/list', LIST));
  const open = publicPaths(contract).map((name) => name.replaceAll('.', '/'));
  const changes = allProcedures
    .filter((p) => p.meta.publicApi === true && p.meta.effect !== 'read')
    .map((p) => p.name.replaceAll('.', '/'));
  const ok = { status: 200, code: undefined };
  /** The unpaid invoice is this old (read-only after 14 days, shut after 30); null: paid. */
  const overdue = (days: number | null) =>
    platformSql(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, now() - make_interval(days => $2::int), now())
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [c.tenantId, days],
    );

  beforeAll(async () => {
    c = await crmWorkspace('standard', [
      object(ROLE.moving, 'role', 'moving', {
        name: { en: 'Moving' },
        grants: {},
        rules: { [DEAL]: { read: allow } },
      }),
    ]);
    await overrideFeatures(c.tenantId, { 'api.keys': true, 'records.search': true });
    // The one app of every case, with its caches as the case before left them.
    app = newApp();
  }, 60_000);

  it('the key revoked: 401', async () => {
    const [key, other] = [await newKey(c, ROLE_IDS.admin), await newKey(c, ROLE_IDS.admin)];
    expect(await list(key.key)).toEqual(ok);
    await made(c, 'apiKeys.revoke', { id: key.id });
    expect(await list(key.key)).toEqual(refused);
    expect(await list(other.key)).toEqual(ok);
  });

  it('`api.keys` off: 404 for every path, the key included', async () => {
    const { key } = await newKey(c, ROLE_IDS.admin);
    expect(await list(key)).toEqual(ok);
    await overrideFeatures(c.tenantId, { 'api.keys': false });
    try {
      for (const path of [...open, 'nothing/here']) {
        expect(codeOf(await ask(app, c.host, key, path, LIST)), path).toEqual(gone);
      }
    } finally {
      await overrideFeatures(c.tenantId, { 'api.keys': true });
    }
  });

  it('read-only: reads answer, writes are 402, and a key can still be listed and revoked', async () => {
    const [kept, leaked] = [await newKey(c, ROLE_IDS.admin), await newKey(c, ROLE_IDS.admin)];
    // Another app than the one that kept `api.keys` off a moment ago.
    app = newApp();
    const row = await made(c, 'records.create', { typeId: DEAL, values: deal('Before') });
    expect(await list(kept.key)).toEqual(ok);
    try {
      await overdue(15);
      expect(changes).toEqual(['records/create', 'records/remove', 'records/update']);
      for (const path of changes) {
        const reply = await ask(app, c.host, kept.key, path, {
          typeId: DEAL,
          id: row.id,
          expectedVersion: 1,
          values: deal('After'),
        });
        expect(codeOf(reply), path).toEqual({ status: 402, code: 'TENANT_READ_ONLY' });
      }
      expect(await list(kept.key)).toEqual(ok);
      const got = await ask(app, c.host, kept.key, 'records/get', { typeId: DEAL, id: row.id });
      expect(got.body).toMatchObject({ version: 1, values: { [NAME]: 'Before' } });
      const { items } = await made<{ items: Key[] }>(c, 'apiKeys.list', undefined);
      expect(items.map((k) => k.id)).toContain(leaked.id);
      await made(c, 'apiKeys.revoke', { id: leaked.id });
      expect(await list(leaked.key)).toEqual(refused);
    } finally {
      await overdue(null);
    }
  });

  it('shut: 402 TENANT_LOCKED for every path, and a key can still be revoked', async () => {
    const [kept, leaked] = [await newKey(c, ROLE_IDS.admin), await newKey(c, ROLE_IDS.admin)];
    app = newApp();
    expect(await list(kept.key)).toEqual(ok);
    try {
      await lockTenant(c.tenantId);
      for (const path of open) {
        const reply = await ask(app, c.host, kept.key, path, LIST);
        expect(codeOf(reply), path).toEqual({ status: 402, code: 'TENANT_LOCKED' });
      }
      // Who holds no key does not learn that the workspace does not pay.
      expect(await list(changedLast(kept.key))).toEqual(refused);
      await made(c, 'apiKeys.revoke', { id: leaked.id });
      expect(await list(leaked.key)).toEqual(refused);
    } finally {
      await overdue(null);
    }
    expect(await list(kept.key)).toEqual(ok);
  });

  it('the role removed: 403', async () => {
    const { key } = await newKey(c, ROLE.moving);
    expect(await list(key)).toEqual(ok);
    const published = await getPublished(c.db);
    if (!published) throw new Error('no published version');
    const doc = published.doc as { schemaVersion: number; objects: ConfigObject[] };
    await commitVersion(c.db, actor, {
      source: 'upgrade',
      expectedVersion: published.version,
      pins: published.pins,
      doc: { ...doc, objects: doc.objects.filter((o) => o.id !== ROLE.moving) },
    });
    for (const path of ['records/list', 'publicApi/self', 'publicApi/schema']) {
      const reply = await ask(app, c.host, key, path, LIST);
      expect(codeOf(reply), path).toEqual({ status: 403, code: 'FORBIDDEN' });
    }
  });

  it('the workspace closed: 404', async () => {
    const { key } = await newKey(c, ROLE_IDS.admin);
    expect(await list(key)).toEqual(ok);
    await closeTenant(c.tenantId);
    expect(await list(key)).toEqual(gone);
  });
});

describe('T09A case 7: a hidden field and a record outside the role', () => {
  const app = newApp();
  const HIDDEN_IDS = [...HIDDEN, COMPANY_NAME];
  let visible: Row;
  let outside: Row;
  let company: Row;
  /** Every value and name the program may not see, as an answer would write it. */
  let never: string[];

  beforeAll(async () => {
    const create = (typeId: string, values: unknown) =>
      made(a, 'records.create', { typeId, values });
    visible = await create(DEAL, deal('Visible deal', planted(PLANTED.open)));
    outside = await create(DEAL, {
      ...deal(`${PLANTED.outside} deal`, planted(PLANTED.inner)),
      [STAGE]: 'won',
    });
    company = await create(COMPANY, { [COMPANY_NAME]: PLANTED.company });
    never = [
      ...Object.values(PLANTED).map(String),
      outside.id,
      'Planted label',
      'x_secret',
      'x_tier',
      'x_double',
    ];
  }, 60_000);

  /**
   * A call of the program. Whatever it answers: no hidden value, no name of a hidden field and
   * nothing of the record outside its role is in the text, the headers or the cursor, and no id of
   * a hidden field or of that record that the call itself did not hold.
   */
  async function use(path: string, input?: unknown): Promise<Reply> {
    const reply = await ask(app, a.host, program.key, path, input);
    const cursor = (reply.body as { nextCursor?: string } | null)?.nextCursor;
    const all = [
      reply.text,
      JSON.stringify(reply.headers),
      cursor ? Buffer.from(cursor, 'base64url').toString() : '',
    ].join('\n');
    const given = JSON.stringify(input ?? null);
    const shown = [...never, ...HIDDEN_IDS].filter((secret) => all.includes(secret));
    const own = [...HIDDEN_IDS, outside.id].filter((id) => given.includes(id));
    expect(
      shown.filter((secret) => !own.includes(secret)),
      `${path} ${given}`,
    ).toEqual([]);
    return reply;
  }
  const rows = (reply: Reply): Row[] => {
    expect(reply.status, reply.text).toBe(200);
    return (reply.body as { rows: Row[] }).rows;
  };
  /** The same call with the administrator's key: what there was to find. */
  const control = (path: string, input: unknown) => ask(app, a.host, admin.key, path, input);
  const where = (root: unknown) => ({ v: 1, root });
  const eq = (id: string, value: unknown) => ({ op: 'eq', left: { field: id }, right: { value } });

  it('the planted values are there for a key that may see them', async () => {
    const reply = await control('records/get', { typeId: DEAL, id: outside.id });
    expect((reply.body as Row).values).toMatchObject({
      ...planted(PLANTED.inner),
      [DOUBLE]: PLANTED.double,
    });
  });

  it('the rows of list, get, search, create and update hold neither the field nor its value', async () => {
    const shown = [NAME, STAGE, DESCRIPTION].sort();
    const at = { typeId: DEAL, id: visible.id };
    const listed = rows(await use('records/list', LIST)).find((r) => r.id === visible.id);
    const got = (await use('records/get', at)).body as Row;
    const [found] = rows(await use('records/search', { query: 'Visible' }));
    for (const row of [listed, got, found]) {
      expect(row?.id).toBe(visible.id);
      expect(Object.keys(row?.values ?? {}).sort()).toEqual(shown);
    }
    const created = await use('records/create', { typeId: DEAL, values: deal('Made here') });
    expect((created.body as Row).values, created.text).toEqual(deal('Made here'));
    const updated = await use('records/update', {
      ...at,
      expectedVersion: visible.version,
      values: { [NAME]: 'Visible deal' },
    });
    expect(Object.keys((updated.body as Row).values).sort()).toEqual(shown);
    // The first page of a sorted list, whose cursor holds the values it was sorted by.
    const page = await use('records/list', {
      ...LIST,
      limit: 1,
      sort: [{ field: NAME, dir: 'asc' }],
    });
    expect((page.body as { nextCursor: string | null }).nextCursor).toBeTruthy();
  });

  it(
    'a filter, a sort, a grouping and a measure on it are refused as for a field that never was',
    async () => {
      const count = [{ fn: 'count' }];
      const asc = (id: string) => ({ field: id, dir: 'asc' });
      const filters: Record<string, (id: string) => unknown> = {
        eq: (id) => eq(id, 'x'),
        'a right side': (id) => ({ op: 'eq', left: { field: NAME }, right: { field: id } }),
        'a branch of or': (id) => ({ op: 'or', args: [eq(NAME, 'x'), eq(id, 1)] }),
        not: (id) => ({ op: 'not', arg: eq(id, 1) }),
        empty: (id) => ({ op: 'empty', arg: { field: id } }),
        in: (id) => ({ op: 'in', left: { field: id }, right: [{ value: 'x' }] }),
      };
      const places: Record<string, [path: string, input: (id: string) => unknown]> = {
        sort: ['records/list', (id) => ({ ...LIST, sort: [asc(id)] })],
        'second sort': ['records/list', (id) => ({ ...LIST, sort: [asc(NAME), asc(id)] })],
        grouping: [
          'records/totals',
          (id) => ({ ...LIST, groupBy: { field: id }, measures: count }),
        ],
        'grouping by month': [
          'records/totals',
          (id) => ({ ...LIST, groupBy: { field: id, period: 'month' }, measures: count }),
        ],
        'second grouping': [
          'records/totals',
          (id) => ({
            ...LIST,
            groupBy: { field: STAGE },
            thenBy: { field: id },
            measures: count,
          }),
        ],
        sum: ['records/totals', (id) => ({ ...LIST, measures: [{ fn: 'sum', field: id }] })],
        average: ['records/totals', (id) => ({ ...LIST, measures: [{ fn: 'avg', field: id }] })],
      };
      for (const [name, root] of Object.entries(filters)) {
        const filter = (id: string) => ({ ...LIST, filter: where(root(id)) });
        places[`filter ${name}, list`] = ['records/list', filter];
        places[`filter ${name}, totals`] = [
          'records/totals',
          (id) => ({ ...filter(id), measures: count }),
        ];
      }
      for (const [name, [path, input]] of Object.entries(places)) {
        const unknown = await use(path, input(newId()));
        expect(unknown.status, `${name}: ${unknown.text}`).toBe(422);
        expect(unknown.body, name).toMatchObject({
          code: 'VALIDATION',
          data: { issues: [{ code: 'unknown_field' }] },
        });
        for (const id of HIDDEN) {
          expect(toldByKey(await use(path, input(id))), `${name}, ${id}`).toEqual(
            toldByKey(unknown),
          );
        }
      }
    },
    CASE_MS,
  );

  it('no filter tells a hidden value by its count: a right and a wrong guess answer the same', async () => {
    const guesses: [id: string, right: unknown, wrong: unknown][] = [
      [SECRET, PLANTED.secret, 'another word'],
      [PROBABILITY, PLANTED.probability, 1],
      [DOUBLE, PLANTED.double, 1],
      [AMOUNT, { amount: PLANTED.amount, currency: 'EUR' }, { amount: 1, currency: 'EUR' }],
      [CLOSE, PLANTED.close, '2001-01-01'],
      [TIER, PLANTED.open, PLANTED.inner],
    ];
    for (const [id, right, wrong] of guesses) {
      const input = (value: unknown) => ({
        ...LIST,
        filter: where(eq(id, value)),
        measures: [{ fn: 'count' }],
      });
      expect(toldByKey(await use('records/totals', input(right)))).toEqual(
        toldByKey(await use('records/totals', input(wrong))),
      );
    }
    // The control: with a key that sees the field the count does tell.
    const total = async (value: string) =>
      (
        (
          await control('records/totals', {
            ...LIST,
            filter: where(eq(SECRET, value)),
            measures: [{ fn: 'count' }],
          })
        ).body as { groups: { values: number[] }[] }
      ).groups[0]?.values[0];
    expect([await total(PLANTED.secret), await total('another word')]).toEqual([2, 0]);
  });

  it('a label on a hidden field is empty, and a word of a hidden field finds nothing', async () => {
    const input = { typeId: COMPANY, ids: [company.id] };
    expect((await control('records/labels', input)).body).toEqual({
      [company.id]: PLANTED.company,
    });
    expect((await use('records/labels', input)).body).toEqual({ [company.id]: '' });
    for (const query of [PLANTED.secret, PLANTED.company]) {
      expect(rows(await control('records/search', { query })).length, query).toBeGreaterThan(0);
      expect(rows(await use('records/search', { query })), query).toEqual([]);
    }
  });

  it('a record outside the role is in no list, total, label or search, and get says null', async () => {
    const listed = rows(await use('records/list', { ...LIST, limit: 200 }));
    expect(listed.map((r) => r.id)).toContain(visible.id);
    expect(listed.map((r) => r.id)).not.toContain(outside.id);
    const all = rows(await control('records/list', { ...LIST, limit: 200 }));
    expect(all).toHaveLength(listed.length + 1);
    const totals = await use('records/totals', {
      ...LIST,
      groupBy: { field: STAGE },
      measures: [{ fn: 'count' }],
    });
    expect((totals.body as { groups: unknown[] }).groups).toEqual([
      { key: 'lead', values: [listed.length] },
    ]);
    const ids = [visible.id, outside.id];
    expect((await use('records/labels', { typeId: DEAL, ids })).body).toEqual({
      [visible.id]: 'Visible deal',
    });
    const word = { query: PLANTED.outside };
    expect(rows(await control('records/search', word)).map((r) => r.id)).toEqual([outside.id]);
    expect(rows(await use('records/search', word))).toEqual([]);
    expect(
      (await use('records/list', { ...LIST, filter: where(eq('id', outside.id)) })).body,
    ).toMatchObject({ rows: [] });
    // Read, written or removed, it is a record that never was.
    for (const [path, more] of [
      ['records/get', {}],
      ['records/update', { expectedVersion: 1, values: { [NAME]: 'Mine now' } }],
      ['records/remove', { expectedVersion: 1 }],
    ] as const) {
      const there = await use(path, { typeId: DEAL, id: outside.id, ...more });
      expect(toldByKey(there), path).toEqual(
        toldByKey(await use(path, { typeId: DEAL, id: newId(), ...more })),
      );
      expect(there.body, path).toEqual(
        path === 'records/get' ? null : expect.objectContaining({ code: 'NOT_FOUND' }),
      );
    }
  });

  it('a write to a hidden or a read-only field changes nothing and is not judged', async () => {
    const forbidden = {
      [SECRET]: 'Overwritten',
      [AMOUNT]: { amount: 1, currency: 'EUR' },
      [PROBABILITY]: 'not a number',
      [TIER]: 'no such option',
      [DOUBLE]: 5,
      [DESCRIPTION]: 'Overwritten',
    };
    const before = await made(a, 'records.get', { typeId: DEAL, id: visible.id });
    const updated = await use('records/update', {
      typeId: DEAL,
      id: visible.id,
      expectedVersion: before.version,
      values: { ...forbidden, [STAGE]: 'lead' },
    });
    expect(updated.status, updated.text).toBe(200);
    expect((updated.body as Row).values[DESCRIPTION]).toBe('As the administrator wrote it');
    const after = await made(a, 'records.get', { typeId: DEAL, id: visible.id });
    expect(after.values).toEqual(before.values);
    const created = await use('records/create', {
      typeId: DEAL,
      values: { ...deal('With hidden values'), ...forbidden },
    });
    expect(created.status, created.text).toBe(200);
    const stored = await made(a, 'records.get', {
      typeId: DEAL,
      id: (created.body as Row).id,
    });
    expect(stored.values).toEqual(deal('With hidden values'));
  });

  it('no error names it: VALIDATION, FORBIDDEN, CONFLICT and QUERY_LIMIT', async () => {
    const invalid = await use('records/create', {
      typeId: DEAL,
      values: { [STAGE]: 'no such stage' },
    });
    expect(codeOf(invalid)).toEqual({ status: 422, code: 'VALIDATION' });
    // The name of a company is required and hidden: the program can make none, and is not told why.
    const company = await use('records/create', { typeId: COMPANY, values: {} });
    expect(company.body).toEqual({
      defined: true,
      code: 'FORBIDDEN',
      status: 403,
      message: expect.any(String),
    });

    // The administrator changes a visible and a hidden field; the program sends both, too late.
    const row = await made(a, 'records.create', {
      typeId: DEAL,
      values: deal('Contested', planted(PLANTED.open)),
    });
    await made(a, 'records.update', {
      typeId: DEAL,
      id: row.id,
      expectedVersion: 1,
      values: { [NAME]: 'Contested by the administrator', [SECRET]: `${PLANTED.secret} two` },
    });
    const conflict = await use('records/update', {
      typeId: DEAL,
      id: row.id,
      expectedVersion: 1,
      values: { [NAME]: 'Contested by the program', [SECRET]: 'three', [DESCRIPTION]: 'three' },
    });
    expect(codeOf(conflict)).toEqual({ status: 409, code: 'CONFLICT' });
    const data = (conflict.body as ErrorBody).data as { current: Row; fields: string[] };
    expect(data.fields).toEqual([NAME]);
    expect(data.current).toMatchObject({ id: row.id, version: 2 });
    expect(Object.keys(data.current.values).sort()).toEqual([NAME, STAGE, DESCRIPTION].sort());

    // A large type: the refusal names the field that needs an index, never a hidden one, neither
    // one the program asks for nor the one its role's own condition reads.
    await tenantSql(
      a.tenantId,
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, 60000, now())
       on conflict (tenant_id, type_id) do update set live_count = 60000`,
      [a.tenantId, DEAL],
    );
    try {
      const limited = await use('records/list', { ...LIST, filter: where(eq(NAME, 'x')) });
      expect(limited.body).toMatchObject({
        code: 'QUERY_LIMIT',
        data: { code: 'FILTER_NOT_INDEXED', typeId: DEAL, field: NAME },
      });
      for (const id of HIDDEN) {
        for (const root of [eq(id, 'x'), { op: 'and', args: [eq(NAME, 'x'), eq(id, 'x')] }]) {
          const reply = await use('records/list', { ...LIST, filter: where(root) });
          expect(codeOf(reply), id).toEqual({ status: 422, code: 'VALIDATION' });
        }
        const sort = [{ field: id, dir: 'asc' }];
        expect(codeOf(await use('records/list', { ...LIST, sort })), id).toEqual({
          status: 422,
          code: 'VALIDATION',
        });
      }
      const plain = await use('records/list', LIST);
      expect(plain.status, plain.text).toBe(200);
    } finally {
      await tenantSql(
        a.tenantId,
        'delete from tenant.record_counts where tenant_id = $1::uuid and type_id = $2::uuid',
        [a.tenantId, DEAL],
      );
    }
  });

  it('publicApi.schema names no hidden field, nothing that reads one and no type it may not read', async () => {
    interface Type {
      id: string;
      labelFieldId?: string;
      fields: { id: string; readonly: boolean }[];
    }
    const typesOf = (reply: Reply) => {
      expect(reply.status, reply.text).toBe(200);
      const { recordTypes } = reply.body as { recordTypes: Type[] };
      return new Map(recordTypes.map((t) => [t.id, t]));
    };
    const all = typesOf(await control('publicApi/schema', undefined));
    const own = typesOf(await use('publicApi/schema'));
    const ids = (type?: Type) => type?.fields.map((f) => f.id) ?? [];
    expect(ids(all.get(DEAL))).toEqual(expect.arrayContaining(HIDDEN));
    expect([...own.keys()].sort()).toEqual([DEAL, COMPANY].sort());
    expect(ids(own.get(DEAL))).toEqual(ids(all.get(DEAL)).filter((id) => !HIDDEN.includes(id)));
    expect(own.get(DEAL)?.fields.find((f) => f.id === DESCRIPTION)?.readonly).toBe(true);
    expect(all.get(COMPANY)?.labelFieldId).toBe(COMPANY_NAME);
    expect(own.get(COMPANY)?.labelFieldId).toBeUndefined();
  });
});

describe('T09A case 8: the keys of A and their use, from B', () => {
  it('B’s session and B’s key get NOT_FOUND for A’s key ids, as for an id that never was', async () => {
    const app = newApp();
    const victim = await newKey(a, ROLE_IDS.admin);
    expect((await ask(app, a.host, victim.key, 'records/list', LIST)).status).toBe(200);
    const inputs: Record<string, (id: string) => unknown> = {
      'apiKeys.rename': (id) => ({ id, name: 'Taken over', expectedVersion: 1 }),
      'apiKeys.usage': (id) => ({ id, days: 30 }),
      'apiKeys.revoke': (id) => ({ id }),
    };
    for (const [name, input] of Object.entries(inputs)) {
      const there = await member<ErrorBody>(b, name, input(victim.id), app);
      expect({ status: there.status, code: there.data.code }, name).toEqual(gone);
      expect(await member(b, name, input(newId()), app), name).toEqual(there);
      const path = name.replace('.', '/');
      expect(codeOf(await ask(app, b.host, ofB.key, path, input(victim.id))), name).toEqual(gone);
    }
    const { items } = await made<{ items: Key[] }>(b, 'apiKeys.list', undefined);
    expect(items.map((k) => k.id)).toEqual([ofB.id]);
    // B may use the same id for a key of its own; A's key is another one and stays as it is.
    const twin = await newKey(b, ROLE_IDS.admin, victim.id);
    expect(codeOf(await ask(app, a.host, twin.key, 'records/list', LIST))).toEqual(refused);
    await made(b, 'apiKeys.revoke', { id: victim.id });
    expect((await ask(app, a.host, victim.key, 'records/list', LIST)).status).toBe(200);
    const own = await made<{ items: { id: string; name: string; status: string }[] }>(
      a,
      'apiKeys.list',
      undefined,
    );
    expect(own.items.find((k) => k.id === victim.id)).toMatchObject({
      name: 'Attack',
      status: 'active',
    });
  });

  it('api_key_usage_of(A) holds no row of B, not even one under the id of A’s key', async () => {
    const app = newApp();
    for (const [ws, { key }] of [
      [a, admin],
      [b, ofB],
    ] as const) {
      expect((await ask(app, ws.host, key, 'records/list', LIST)).status).toBe(200);
    }
    await platformApi().api_key_usage_add(
      b.tenantId,
      admin.id,
      new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000),
      777_777,
      0,
      '203.0.113.77',
    );
    const HOUR = 3_600_000;
    const of = (tenantId: string) =>
      platformApi().api_key_usage_of(
        tenantId,
        new Date(Date.now() - 24 * HOUR),
        new Date(Date.now() + HOUR),
      );
    const [ofA, ofBs] = [await of(a.tenantId), await of(b.tenantId)];
    expect(ofA.map((h) => h.keyId)).toContain(admin.id);
    expect(ofA.map((h) => h.keyId)).not.toContain(ofB.id);
    expect(JSON.stringify(ofA)).not.toMatch(/777777|203\.0\.113\.77/);
    // The control: B's rows are there, for B.
    expect(ofBs.map((h) => h.keyId)).toEqual(expect.arrayContaining([ofB.id, admin.id]));
    const usage = await member(a, 'apiKeys.usage', { id: admin.id, days: 30 }, app);
    expect(usage.status).toBe(200);
    expect(JSON.stringify(usage.data)).not.toMatch(/777777|203\.0\.113\.77/);
  });

  it('the isolation suite has its case of the job and of each procedure', () => {
    expect(Object.keys(apiKeyJobs)).toEqual(['api_keys.audit']);
    const ours = allProcedures.map((p) => p.name).filter((name) => name.startsWith('apiKeys.'));
    expect(Object.keys(apiKeyInputs).sort()).toEqual(ours.sort());
  });

  it('a `commandId` of one key is `key_reused` for another, which learns nothing', async () => {
    const app = newApp();
    const commandId = crypto.randomUUID();
    const send = (host: string, key: string, name: string) =>
      ask(app, host, key, 'records/create', { typeId: DEAL, values: deal(name), commandId });
    const first = await send(a.host, admin.key, 'By the first key');
    expect(first.status, first.text).toBe(200);
    const { id } = first.body as Row;
    const count = async () =>
      (
        (await ask(app, a.host, admin.key, 'records/list', { ...LIST, limit: 200 })).body as {
          rows: Row[];
        }
      ).rows.length;
    const before = await count();
    const second = await send(a.host, program.key, 'By the second key');
    expect(second.status).toBe(422);
    expect(second.body).toEqual({
      defined: true,
      code: 'VALIDATION',
      status: 422,
      message: expect.any(String),
      data: { issues: [{ path: 'commandId', code: 'key_reused' }] },
    });
    expect(await count()).toBe(before);
    // The controls: the first key's repeat is its own record again, and in B the id is new.
    expect((await send(a.host, admin.key, 'By the first key')).body).toMatchObject({ id });
    const inB = await send(b.host, ofB.key, 'In B');
    expect(inB.status, inB.text).toBe(200);
    expect((inB.body as Row).id).not.toBe(id);
  });
});

describe('T09A case 10: the rate', () => {
  it('over `rate.key`: 429 for that key alone, naming nothing of another tenant', async () => {
    const app = newApp({ rateStore: memoryRateStore() });
    const { key } = await newKey(a, ROLE_IDS.admin);
    await setLimits(a.tenantId, { 'rate.key': 2, 'limits.enforce': 1 });
    try {
      expect((await ask(app, b.host, ofB.key, 'records/list', LIST)).status).toBe(200);
      for (let i = 0; i < 2; i += 1) {
        expect((await ask(app, a.host, key, 'records/list', LIST)).status).toBe(200);
      }
      const over = await ask(app, a.host, key, 'records/list', LIST);
      const wait = Number(over.headers['retry-after']);
      expect(wait).toBeGreaterThan(0);
      expect(over.status).toBe(429);
      expect(over.body).toEqual({
        defined: true,
        code: 'RATE_LIMITED',
        status: 429,
        message: expect.any(String),
        data: { scope: 'key', retryAfterSeconds: wait },
      });
      const all = `${over.text}${JSON.stringify(over.headers)}`;
      for (const word of [b.tenantId, hex(b.tenantId), b.host, ofB.id, hex(ofB.id)]) {
        expect(all).not.toContain(word);
      }
      expect((await ask(app, a.host, admin.key, 'records/list', LIST)).status).toBe(200);
      expect((await ask(app, b.host, ofB.key, 'records/list', LIST)).status).toBe(200);
    } finally {
      await setLimits(a.tenantId, {});
    }
  });

  it('a flood of bad keys charges no bucket of the tenant', async () => {
    const rateStore = memoryRateStore();
    const app = newApp({ rateStore });
    await setLimits(a.tenantId, { 'rate.tenant': 1, 'rate.key': 1, 'limits.enforce': 1 });
    try {
      const bad = [changedLast(admin.key), admin.key.replace(hex(admin.id), hex(newId())), ofB.key];
      for (let i = 0; i < 30; i += 1) {
        const reply = await ask(app, a.host, bad[i % bad.length] as string, 'records/list', LIST);
        expect(codeOf(reply)).toEqual(refused);
      }
      expect(rateStore.size()).toBe(0);
      // The one call a minute the workspace has is still there for its good key.
      expect((await ask(app, a.host, admin.key, 'records/list', LIST)).status).toBe(200);
      expect((await ask(app, a.host, admin.key, 'records/list', LIST)).status).toBe(429);
    } finally {
      await setLimits(a.tenantId, {});
    }
  });

  it('past the limit of one address: 429 before any read, also with a good key', async () => {
    const app = newApp({
      openRouteLimits: [{ route: '/api/v1/*', windowSeconds: 3600, max: 2, keyByHost: true }],
    });
    const from = (host: string, key: string, address = '203.0.113.10') =>
      ask(app, host, key, 'records/list', LIST, { 'x-forwarded-for': address });
    const bad = changedLast(admin.key);
    for (let i = 0; i < 2; i += 1) expect((await from(a.host, bad)).status).toBe(401);
    const seen = await watch(async () => {
      for (const key of [bad, admin.key]) {
        const reply = await from(a.host, key);
        expect(codeOf(reply)).toEqual({ status: 429, code: 'TOO_MANY_REQUESTS' });
        expect(Number(reply.headers['retry-after'])).toBeGreaterThan(0);
      }
    });
    expect(seen.sent).toEqual([]);
    expect(seen.compares).toBe(0);
    // Another address and another workspace are not refused with it.
    expect((await from(a.host, admin.key, '203.0.113.11')).status).toBe(200);
    expect((await from(b.host, ofB.key)).status).toBe(200);
  });
});

// Beside the ten of the design: added when the allow-list of T12F came to hold for keys (the
// cases of its order, its cost and its failures are in network.test.ts).
describe('T09A case 11: a leaked key used from outside the network of the workspace', () => {
  it('is 403 before anything of the workspace is read; a wrong key learns of no list', async () => {
    const net = randomNetwork();
    const c = await crmWorkspace();
    await overrideFeatures(c.tenantId, { 'api.keys': true, 'signin.network': true });
    const { key } = await newKey(c, ROLE_IDS.admin);
    const ran: string[] = [];
    const list = implement(contract)
      .$context<RequestContext>()
      .records.list.handler(async () => {
        ran.push('records.list');
        return { rows: [], nextCursor: null };
      });
    const router = { ...procedures, records: { ...procedures.records, list } };
    const app = testApp({
      usage: async () => {},
      reportError: () => {},
      now: () => 0,
      router: router as never,
    });
    const from = (address: string, text = key) =>
      ask(app, c.host, text, 'records/list', LIST, { 'x-forwarded-for': address });
    expect((await from(net.outside)).status).toBe(200);
    const before = await from(net.outside, changedLast(key));
    await setNetworkPolicy(c.tenantId, [net.range]);
    ran.length = 0;

    const seen = await watch(async () => {
      expect(codeOf(await from(net.outside))).toEqual({ status: 403, code: 'NETWORK_NOT_ALLOWED' });
    });
    expect(ran).toEqual([]);
    expect(seen.tenants).toEqual([c.tenantId]);
    // Of the workspace only the key and the list were read (one statement on `storage_state` and
    // `record_type_placements` opens every transaction): no role, no configuration, no record.
    const opening = ['tenant.storage_state', 'tenant.record_type_placements'];
    const tables = new Set(
      seen.sent.flatMap((s) => {
        const named: string[] = s.text.match(/tenant\.[a-z_]+/g) ?? [];
        return named.includes('tenant.storage_state')
          ? named.filter((name) => !opening.includes(name))
          : named;
      }),
    );
    expect([...tables].sort()).toEqual(['tenant.api_keys', 'tenant.network_policy']);
    for (const address of [net.inside, net.outside]) {
      expect(told(await from(address, changedLast(key)))).toEqual(told(before));
    }
    expect((await from(net.inside)).status).toBe(200);
    expect(ran).toEqual(['records.list']);
  });
});
