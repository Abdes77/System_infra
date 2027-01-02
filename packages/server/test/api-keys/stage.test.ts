// The request path of `/api/v1` (docs/design/part-09.md 2.3 to 2.9 and 4.2, tenancy.md §6.8; step
// T09AS06): who is refused, in which order and after which reads, and what the answers look like.
// `platformApi` and `readApiKey` are the real ones, counted. What a key's role may do is tested in
// access.test.ts. With the races of a key's end and of its role (T09AS14).
import { inspect } from 'node:util';
import { contract, publicPaths } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { getTenantDb, setTenantWorkLimit, tenantWorkInUse, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, setTenantWorkWaitMs, withConn } from '@erp/db/testing';
import { implement } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { defineApiCredentialKind } from '../../src/api-keys/credentials.ts';
import { mintApiKey } from '../../src/api-keys/format.ts';
import { readApiKey, revokeApiKey } from '../../src/api-keys/store.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import type { FrontDoor } from '../../src/limits/front-door.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { RequestContext } from '../../src/middleware/context.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { procedures } from '../../src/procedures/index.ts';
import { type SeededTenant, seedTenant, type TestApp, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { APP_HOST, closeTenant, unique } from '../request-path/support.ts';
import { workspaceHostname } from '../workspace/support.ts';
import { keyFor, tenantSql, v1, v1Request } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The name of each platform function called, in order. */
const platformCalls = vi.hoisted((): string[] => []);
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      new Proxy(real.platformApi(...args), {
        get(target, name, receiver) {
          const value = Reflect.get(target, name, receiver);
          if (typeof value !== 'function') return value;
          return (...given: unknown[]) => {
            platformCalls.push(String(name));
            return Reflect.apply(value, target, given);
          };
        },
      }),
  };
});
vi.mock('../../src/api-keys/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/api-keys/store.ts')>();
  return { ...real, readApiKey: vi.fn(real.readApiKey) };
});
const keyReads = vi.mocked(readApiKey);
/** The real read behind the counted one. */
const readKey = keyReads.getMockImplementation() as typeof readApiKey;

const MOVING_ROLE = '0190f300-0000-7000-8000-00000000c601';
const CASE_MS = 30_000;
const impl = implement(contract).$context<RequestContext>();
const deal = (name: string) => ({
  [NAME]: name,
  [STAGE]: 'lead',
  [AMOUNT]: { amount: 1234, currency: 'EUR' },
});
const LIST = { typeId: DEAL };

let a: Workspace;
let b: SeededTenant;
let admin: { id: string; key: string };
let limited: { id: string; key: string };

/** Everything written to the console or reported in this file, to look for a credential in. */
const written: string[] = [];
const reported: unknown[] = [];
const minted: string[] = [];

/** An app with its own caches; usage is kept in `usage` instead of the database. */
function newApp(deps: Parameters<typeof testApp>[0] = {}) {
  const usage: UsageItem[] = [];
  const app = testApp({
    usage: async (batch) => void usage.push(...batch),
    reportError: (error) => void reported.push(error),
    ...deps,
  });
  return { app, usage };
}

const mint = async (...args: Parameters<typeof keyFor>) => {
  const made = await keyFor(...args);
  minted.push(made.key);
  return made;
};

/** The platform reads and key reads `run` makes; a usage write is no read. */
async function readsOf(run: () => Promise<unknown>): Promise<{ platform: string[]; key: number }> {
  platformCalls.length = 0;
  keyReads.mockClear();
  await run();
  return {
    platform: platformCalls.filter((name) => name !== 'usage_add'),
    key: keyReads.mock.calls.length,
  };
}

const plainError = (code: string, status: number) => ({
  defined: true,
  code,
  status,
  message: expect.any(String),
});

const setLimits = (tenantId: string, limits: Record<string, number>) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = $2::jsonb`,
      [tenantId, JSON.stringify(limits)],
    ),
  );

/** Publishes A's own objects as `edit` makes them, behind the API. */
async function publish(edit: (objects: ConfigObject[]) => ConfigObject[]): Promise<void> {
  const published = await getPublished(a.db);
  if (!published) throw new Error('no published version');
  const doc = published.doc as { schemaVersion: number; objects: ConfigObject[] };
  await commitVersion(
    a.db,
    { userId: null, staffId: null, requestId: 'api-keys-stage-test' },
    {
      source: 'upgrade',
      expectedVersion: published.version,
      pins: published.pins,
      doc: { ...doc, objects: edit(doc.objects) },
    },
  );
}
const without = (id: string) => (objects: ConfigObject[]) => objects.filter((o) => o.id !== id);
/** A role that reads deals, with these fields hidden. */
const reader = (id: string, key: string, hidden: string[] = []) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: {
      name: { en: 'Reader' },
      grants: {},
      rules: {
        [DEAL]: {
          read: { allow: true },
          fields: Object.fromEntries(hidden.map((field) => [field, 'hidden'])),
        },
      },
    },
  }) as unknown as ConfigObject;

/** Refuses every request, as after the whole wait. */
const busyDoor: FrontDoor = {
  enter: async () => ({ ok: false, retryAfterSeconds: 3 }),
  inFlight: () => 0,
  waiting: () => 0,
};

beforeAll(async () => {
  a = await crmWorkspace('standard', [
    {
      id: MOVING_ROLE,
      kind: 'role',
      key: 'x_moving',
      rev: 1,
      body: { name: { en: 'Moving' }, grants: {}, rules: { [DEAL]: { read: { allow: true } } } },
    } as unknown as ConfigObject,
  ]);
  b = await seedTenant({
    subdomain: unique('b'),
    plan: 'standard',
    users: [`${unique('owner')}@example.test`],
  });
  await overrideFeatures(a.tenantId, { 'api.keys': true, 'records.search': true });
  await overrideFeatures(b.tenantId, { 'api.keys': true });
  admin = await mint(a, ROLE_IDS.admin);
  limited = await mint(a, LIMITED_ROLE);
}, 120_000);

beforeEach(() => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      written.push(args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '));
    });
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  setTenantWorkWaitMs(null);
});

describe('the public procedures', () => {
  it(
    'each of them answers plain JSON its output schema accepts',
    async () => {
      const { app } = newApp();
      const answered = new Set<string>();
      const call = async <T>(name: keyof typeof contract.records, input: unknown): Promise<T> => {
        const res = await v1(app, a.host, admin.key, `records/${name}`, input);
        expect(res.status, `${name}: ${JSON.stringify(res.body)}`).toBe(200);
        expect(res.headers.get('content-type')).toMatch(/^application\/json/);
        expect(res.headers.get('cache-control')).toBe('private, no-store');
        expect(res.headers.get('x-request-id')).toBeTruthy();
        expect(res.headers.get('set-cookie')).toBeNull();
        const schema = contract.records[name]['~orpc'].outputSchema as z.ZodType;
        // The value as it is on the wire, neither wrapped nor changed by the schema.
        expect(schema.parse(res.body), name).toEqual(res.body);
        answered.add(`records.${name}`);
        return res.body as T;
      };
      const word = `Keyword${newId().slice(-8)}`;
      const made = await call<{ id: string; version: number }>('create', {
        typeId: DEAL,
        values: deal(word),
      });
      const at = { typeId: DEAL, id: made.id };
      expect(made).toMatchObject({ version: 1, ownerId: null, values: { [NAME]: word } });
      expect(await call('get', at)).toMatchObject({ id: made.id });
      expect(await call('list', LIST)).toMatchObject({ rows: [{ id: made.id }] });
      expect(await call('totals', { ...LIST, measures: [{ fn: 'count' }] })).toMatchObject({
        groups: [{ values: [1] }],
      });
      expect(await call('labels', { typeId: DEAL, ids: [made.id] })).toEqual({ [made.id]: word });
      expect(await call('search', { query: word })).toMatchObject({ rows: [{ id: made.id }] });
      const change = { ...at, expectedVersion: 1, values: { [NAME]: `${word} two` } };
      expect(await call('update', change)).toMatchObject({ version: 2 });
      expect(await call('remove', { ...at, expectedVersion: 2 })).toEqual({ id: made.id });
      expect(await call('get', at)).toBeNull();
      for (const name of ['self', 'schema'] as const) {
        const res = await v1(app, a.host, admin.key, `publicApi/${name}`);
        expect(res.status, `${name}: ${JSON.stringify(res.body)}`).toBe(200);
        expect(res.headers.get('content-type')).toMatch(/^application\/json/);
        expect(res.headers.get('cache-control')).toBe('private, no-store');
        const schema = contract.publicApi[name]['~orpc'].outputSchema as z.ZodType;
        expect(schema.parse(res.body), name).toEqual(res.body);
        answered.add(`publicApi.${name}`);
      }
      expect([...answered].sort()).toEqual(publicPaths(contract).sort());
    },
    CASE_MS,
  );

  it(
    '`convert` with a second currency uses the workspace’s manual rate; off, it is not available',
    async () => {
      const c = await crmWorkspace();
      await overrideFeatures(c.tenantId, { 'api.keys': true, 'money.currencies': true });
      const { key } = await mint(c, ROLE_IDS.admin);
      const hidden = await mint(c, LIMITED_ROLE);
      let { app } = newApp();
      const member = app.as(c.members.admin.session, c.host);
      const day = '2026-01-15';
      const rate = { rateType: 'spot', base: 'USD', quote: 'EUR', day, rate: '0.5' };
      const set = await member.call('money.rates.set', rate);
      expect(set.status, JSON.stringify(set.data)).toBe(200);
      for (const amount of [
        { amount: 1000, currency: 'EUR' },
        { amount: 500, currency: 'USD' },
      ]) {
        const values = { ...deal('Converted'), [AMOUNT]: amount };
        const made = await v1(app, c.host, key, 'records/create', { typeId: DEAL, values });
        expect(made.status, JSON.stringify(made.body)).toBe(200);
      }
      const query = { ...LIST, measures: [{ fn: 'sum', field: AMOUNT }] };
      const convert = { currency: 'EUR', day };
      const total = (text: string, input: unknown = { ...query, convert }) =>
        v1(app, c.host, text, 'records/totals', input);
      const converted = await total(key);
      expect(converted.status, JSON.stringify(converted.body)).toBe(200);
      expect(converted.body).toMatchObject({
        groups: [{ values: [[{ currency: 'EUR', amount: 1250 }]] }],
        conversion: {
          currency: 'EUR',
          day,
          rates: { USD: { day, source: 'manual' } },
          missing: [],
        },
      });
      // A key as its role: the hidden amount is refused, and nothing of a rate is told.
      const refused = await total(hidden.key);
      expect(refused.status).toBe(422);
      expect(refused.body).toEqual((await total(hidden.key, query)).body);
      expect(JSON.stringify(refused.body)).not.toMatch(/rate|EUR|USD/);

      await overrideFeatures(c.tenantId, { 'money.currencies': false });
      ({ app } = newApp());
      const off = await total(key);
      expect(off.status).toBe(422);
      expect(off.body).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'convert', code: 'not_available' }] },
      });
      expect((await total(key, query)).status).toBe(200);
    },
    CASE_MS * 2,
  );

  it('answers as the key’s role, whose hidden field is never there', async () => {
    const { app } = newApp();
    const made = await v1(app, a.host, limited.key, 'records/create', {
      typeId: DEAL,
      values: { [NAME]: 'By the limited key', [STAGE]: 'lead' },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    const list = await v1(app, a.host, limited.key, 'records/list', LIST);
    expect(list.status).toBe(200);
    expect(JSON.stringify([made.body, list.body])).not.toContain(AMOUNT);
    const { id } = made.body as { id: string };
    const removed = await v1(app, a.host, limited.key, 'records/remove', {
      typeId: DEAL,
      id,
      expectedVersion: 1,
    });
    expect(removed.status).toBe(403);
    expect(removed.body).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('a body that does not fit, or is not JSON, is a plain 400', async () => {
    const { app } = newApp();
    const unfit = await v1(app, a.host, admin.key, 'records/list', { typeId: 7 });
    expect(unfit.status).toBe(400);
    expect(unfit.body).toMatchObject({ code: 'BAD_REQUEST', status: 400 });
    const broken = await app.fetch(
      new Request(`https://${a.host}/api/v1/records/list`, {
        method: 'POST',
        headers: { authorization: `Bearer ${admin.key}`, 'content-type': 'application/json' },
        body: '{"typeId":',
      }),
    );
    expect(broken.status).toBe(400);
    expect(await broken.json()).toMatchObject({ code: 'BAD_REQUEST', status: 400 });
    expect(broken.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('the host', () => {
  it('app.<domain> is 404 with a key and without one, and no key is read', async () => {
    const { app } = newApp();
    const reads = await readsOf(async () => {
      for (const key of [admin.key, null]) {
        const res = await v1(app, APP_HOST, key, 'records/list', LIST);
        expect(res.status).toBe(404);
        expect(res.body).toEqual(plainError('NOT_FOUND', 404));
      }
    });
    expect(reads.key).toBe(0);
  });

  it('a key of A is 401 on B’s host, whatever tenant the request names, with no read at all', async () => {
    const { app } = newApp();
    await v1(app, b.host, null, 'records/list');
    const reads = await readsOf(async () => {
      const res = await v1(app, b.host, admin.key, 'records/list', LIST);
      expect(res.status).toBe(401);
    });
    expect(reads).toEqual({ platform: [], key: 0 });
    // Production takes no tenant from the request.
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('APP_DOMAIN', 'erp-app.example');
    vi.stubEnv('TENANT_DOMAIN', 'erp.test');
    const named = await app.fetch(
      v1Request(b.host, admin.key, `records/list?__tenant=${a.host.split('.')[0]}`, LIST, {
        'x-tenant': a.host.split('.')[0] as string,
      }),
    );
    expect(named.status).toBe(401);
  });

  it('the staff workspace’s address is 404 with a good key of its tenant', async () => {
    const staff = await seedTenant({
      subdomain: unique('ws'),
      plan: 'standard',
      users: [`${unique('owner')}@example.test`],
    });
    await overrideFeatures(staff.tenantId, { 'api.keys': true, staff: true });
    const { key } = await mint(staff, ROLE_IDS.admin);
    const host = workspaceHostname();
    const { app } = newApp({ workspace: { host, tenantHost: staff.host } });
    const reads = await readsOf(async () => {
      for (const given of [key, null]) {
        const res = await v1(app, host, given, 'records/list', LIST);
        expect(res.status).toBe(404);
        expect(res.body).toEqual(plainError('NOT_FOUND', 404));
      }
    });
    expect(reads.key).toBe(0);
    // The same key on the tenant's own host is a key (its tenant has no such role).
    expect((await v1(newApp().app, staff.host, key, 'records/list', LIST)).status).toBe(403);
  });
});

describe('the credential', () => {
  /** What an answer tells: everything but the request id. */
  const told = async (res: Response) => {
    const headers = Object.fromEntries(res.headers);
    expect(headers['x-request-id']).toBeTruthy();
    delete headers['x-request-id'];
    return { status: res.status, headers, body: await res.text() };
  };

  it(
    'every refused credential gets the same 401',
    async () => {
      const { app } = newApp();
      const revoked = await mint(a, ROLE_IDS.admin, { status: 'revoked' });
      const expired = await mint(a, ROLE_IDS.admin, { expiresAt: new Date(Date.now() - 1000) });
      const ofB = await mint(b, ROLE_IDS.admin);
      const unknown = mintApiKey(a.tenantId, newId()).key;
      const hex = (id: string) => id.replaceAll('-', '');
      const last = admin.key.slice(-1);
      const texts: Record<string, string | null> = {
        none: null,
        empty: '',
        'scheme alone': 'Bearer',
        'no scheme': admin.key,
        'another scheme': `Basic ${admin.key}`,
        'a longer scheme': `BearerX ${admin.key}`,
        'a tab for the space': `Bearer\t${admin.key}`,
        'a tab after the space': `Bearer \t${admin.key}`,
        'two values': `Bearer ${admin.key}, Bearer ${admin.key}`,
        'two values without a space': `Bearer ${admin.key},${admin.key}`,
        'a word after it': `Bearer ${admin.key} x`,
        quoted: `Bearer "${admin.key}"`,
        malformed: 'Bearer erpk1_nothing',
        'cut off': `Bearer ${admin.key.slice(0, -1)}`,
        'an unknown prefix': `Bearer ${admin.key.replace('erpk1_', 'erpk2_')}`,
        'an upper-case prefix': `Bearer ${admin.key.replace('erpk1_', 'ERPK1_')}`,
        'of B': `Bearer ${ofB.key}`,
        'of B, renamed to A': `Bearer ${ofB.key.replace(hex(b.tenantId), hex(a.tenantId))}`,
        'an unknown id': `Bearer ${unknown}`,
        'a wrong secret': `Bearer ${admin.key.slice(0, -43)}${unknown.slice(-43)}`,
        'a changed last character': `Bearer ${admin.key.slice(0, -1)}${last === 'A' ? 'B' : 'A'}`,
        revoked: `Bearer ${revoked.key}`,
        expired: `Bearer ${expired.key}`,
      };
      const answers = new Map<string, string>();
      for (const [name, authorization] of Object.entries(texts)) {
        for (const path of ['records/list', 'builder/publish']) {
          const headers: Record<string, string> = { 'content-type': 'application/json' };
          if (authorization !== null) headers.authorization = authorization;
          const res = await app.fetch(
            new Request(`https://${a.host}/api/v1/${path}`, {
              method: 'POST',
              headers,
              body: '{}',
            }),
          );
          answers.set(`${name}, ${path}`, JSON.stringify(await told(res)));
        }
      }
      const one = JSON.parse(answers.get('none, records/list') as string);
      expect(one.status).toBe(401);
      expect(JSON.parse(one.body)).toEqual(plainError('UNAUTHENTICATED', 401));
      expect(one.headers['www-authenticate']).toBe('Bearer');
      expect(one.headers['cache-control']).toBe('private, no-store');
      for (const [name, answer] of answers) expect(JSON.parse(answer), name).toEqual(one);
    },
    CASE_MS,
  );

  it('the scheme counts in any letter case', async () => {
    const { app } = newApp();
    for (const scheme of ['bearer', 'BEARER', 'bEaReR', 'Bearer ']) {
      const res = await app.fetch(
        v1Request(a.host, null, 'records/list', LIST, { authorization: `${scheme} ${admin.key}` }),
      );
      expect(res.status, scheme).toBe(200);
    }
  });

  it('a kind of credential never verifies a text that names another tenant', async () => {
    // A kind that would accept anything, so the stage's own check is what refuses.
    const verify = vi.fn(async () => ({
      kind: 'test',
      id: admin.id,
      name: 'Test',
      roleId: ROLE_IDS.admin,
      expiresAt: null,
      rate: { kind: 'key' as const, id: admin.id },
      meter: 'api_key_calls',
      requestIdPrefix: `test:${admin.id}`,
    }));
    const prefix = 'erpt9_';
    defineApiCredentialKind({ prefix, tenantOf: (text) => text.slice(prefix.length), verify });
    const { app } = newApp();
    const ask = async (text: string) => (await v1(app, a.host, text, 'records/list', LIST)).status;
    expect(await ask(`${prefix}${b.tenantId}`)).toBe(401);
    expect(await ask(prefix)).toBe(401);
    expect(verify).not.toHaveBeenCalled();
    expect(await ask(`${prefix}${a.tenantId}`)).toBe(200);
    expect(verify).toHaveBeenCalledExactlyOnceWith(`${prefix}${a.tenantId}`, a.tenantId);
  });

  it('a kind that throws is a 500, reported without the text it was given', async () => {
    // A prefix and a secret of shapes the log scrubber does not know.
    const prefix = 'odd_';
    const secret = 'plain-words-only-no-digit';
    defineApiCredentialKind({
      prefix,
      tenantOf(text) {
        if (text.endsWith('unreadable')) throw new Error(`cannot read ${text}`);
        return text.slice(prefix.length, prefix.length + 36);
      },
      async verify(text) {
        if (text.endsWith('lost')) throw new Error('connection lost');
        const part = text.slice(prefix.length + 37);
        const message = text.endsWith('part') ? `refused ${part}` : `refused ${text}`;
        throw Object.assign(new TypeError(message, { cause: new Error(part) }), { text });
      },
    });
    const report = vi.fn();
    const { app } = newApp({ reportError: report });
    const of = (tenantId: string, end = '') => `${prefix}${tenantId}_${secret}${end}`;
    for (const end of ['', '-unreadable', '-part']) {
      const res = await v1(app, a.host, of(a.tenantId, end), 'records/list', LIST);
      expect(res.status, end).toBe(500);
      expect(res.body).toMatchObject({ code: 'INTERNAL_SERVER_ERROR', message: 'Internal error' });
      expect(JSON.stringify(res.body)).not.toContain(secret);
    }
    expect((report.mock.calls as [Error][]).map(([error]) => error.message)).toEqual([
      'credential kind "odd_": refused [secret]',
      'credential kind "odd_": cannot read [secret]',
      'credential kind "odd_": its error held the credential',
    ]);
    for (const [error, { requestId }] of report.mock.calls as [Error, { requestId: string }][]) {
      const all = `${inspect(error, { depth: 9 })} ${envelopeOf(error, requestId, 'https://k@s/1')}`;
      expect(all).not.toContain(secret);
    }
    // An error without the text says what went wrong.
    expect((await v1(app, a.host, of(a.tenantId, '-lost'), 'records/list')).status).toBe(500);
    expect((report.mock.calls[3] as [Error])[0].message).toBe('connection lost');
    // The stage's own check stands before the kind's.
    expect((await v1(app, a.host, of(b.tenantId), 'records/list', LIST)).status).toBe(401);
    expect(report).toHaveBeenCalledTimes(4);
  });

  it('a member’s cookie opens nothing, and beside a key the answer is the key’s', async () => {
    const { app } = newApp();
    const { cookie } = a.members.admin.session;
    const alone = await app.fetch(v1Request(a.host, null, 'records/list', LIST, { cookie }));
    expect(alone.status).toBe(401);
    const values = { typeId: DEAL, values: deal('With an amount') };
    expect((await v1(app, a.host, admin.key, 'records/create', values)).status).toBe(200);
    // The admin's cookie would see the amount; the limited key's role does not.
    const beside = await app.fetch(
      v1Request(a.host, limited.key, 'records/list', LIST, { cookie }),
    );
    expect(beside.status).toBe(200);
    const text = await beside.text();
    expect(text).toContain('With an amount');
    expect(text).not.toContain(AMOUNT);
    expect(beside.headers.get('set-cookie')).toBeNull();
  });

  it('the headers of a preview change nothing, also with an administrator’s cookie', async () => {
    await overrideFeatures(a.tenantId, {
      'api.keys': true,
      'records.search': true,
      builder: true,
      'builder.role_preview': true,
    });
    const { app } = newApp();
    const values = { typeId: DEAL, values: deal('Not in a preview') };
    const preview = {
      [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly,
      [PREVIEW_ROLES_HEADER]: ROLE_IDS.admin,
      cookie: a.members.admin.session.cookie,
    };
    // A read-only preview refuses a write; for a key there is no preview.
    const made = await app.fetch(v1Request(a.host, admin.key, 'records/create', values, preview));
    expect(made.status).toBe(200);
    const plain = await v1(app, a.host, limited.key, 'records/list', LIST);
    const asked = await app.fetch(v1Request(a.host, limited.key, 'records/list', LIST, preview));
    expect(asked.status).toBe(200);
    const text = await asked.text();
    expect(text).toContain('Not in a preview');
    expect(text).not.toContain(AMOUNT);
    expect(JSON.parse(text)).toEqual(plain.body);
  });

  it('a key opens nothing under /api/rpc', async () => {
    const { app } = newApp();
    const res = await app.fetch(
      new Request(`https://${a.host}/api/rpc/records/list`, {
        method: 'POST',
        headers: { authorization: `Bearer ${admin.key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ json: LIST }),
      }),
    );
    expect(res.status).toBe(401);
    // The apps' own protocol keeps its envelope.
    expect(await res.json()).toMatchObject({ json: { code: 'UNAUTHENTICATED' } });
  });

  it('a handler gets the key’s principal, and neither the credential nor the cookie', async () => {
    let seen: RequestContext | undefined;
    const router = {
      ...procedures,
      records: {
        ...procedures.records,
        labels: impl.records.labels.handler(async ({ context }) => {
          seen = context;
          return {};
        }),
      },
    };
    const { app } = newApp({ router: router as never });
    const res = await app.fetch(
      v1Request(
        a.host,
        admin.key,
        'records/labels',
        { typeId: DEAL, ids: [] },
        {
          cookie: a.members.admin.session.cookie,
          'x-other': 'kept',
          'x-api-key': admin.key,
          'x-forwarded-authorization': `Bearer ${admin.key}`,
        },
      ),
    );
    expect(res.status).toBe(200);
    expect(seen).toMatchObject({ user: null, session: null, apiKey: { id: admin.id } });
    const headers = Object.fromEntries(seen?.headers ?? []);
    expect(headers).toMatchObject({ host: a.host, 'x-other': 'kept' });
    expect(Object.keys(headers)).not.toContain('authorization');
    expect(Object.keys(headers)).not.toContain('cookie');
    // Nor a header of another name that repeats the key.
    expect(JSON.stringify(headers)).not.toContain(admin.key);
    expect(seen?.actor.requestId).toMatch(new RegExp(`^apikey:${admin.id}:`));
  });
});

describe('what a refused request reads', () => {
  it('a bad key reads itself once and nothing of the platform; an accepted one reads the state', async () => {
    const { app } = newApp();
    await v1(app, a.host, admin.key, 'records/list', LIST);
    const bad = await readsOf(async () => {
      const { key } = mintApiKey(a.tenantId, newId());
      expect((await v1(app, a.host, key, 'records/list', LIST)).status).toBe(401);
    });
    expect(bad).toEqual({ platform: [], key: 1 });
    const none = await readsOf(async () => {
      expect((await v1(app, a.host, null, 'records/list', LIST)).status).toBe(401);
      expect((await v1(app, a.host, 'erpk1_x', 'records/list', LIST)).status).toBe(401);
    });
    expect(none).toEqual({ platform: [], key: 0 });
    // The control: the same count sees the fresh read of an accepted key.
    const good = await readsOf(async () => {
      expect((await v1(app, a.host, admin.key, 'records/list', LIST)).status).toBe(200);
    });
    expect(good.key).toBe(1);
    expect(good.platform).toEqual(expect.arrayContaining(['tenant_runtime', 'billing_state']));
  });

  it('a request the front door refused is 429 and reads no key; without a credential it is 401', async () => {
    const { app, usage } = newApp({ frontDoor: busyDoor });
    await v1(app, a.host, null, 'records/list');
    const reads = await readsOf(async () => {
      const res = await v1(app, a.host, admin.key, 'records/list', LIST);
      expect(res.status).toBe(429);
      expect(res.headers.get('retry-after')).toBe('3');
      expect(res.body).toEqual({
        ...plainError('TENANT_BUSY', 429),
        data: { retryAfterSeconds: 3 },
      });
      expect((await v1(app, a.host, null, 'records/list', LIST)).status).toBe(401);
    });
    expect(reads).toEqual({ platform: [], key: 0 });
    // Each is still counted as a call of the tenant.
    expect(usage.filter((item) => item.metric === 'api_calls')).toHaveLength(3);
  });

  it('what the front door only observed is counted for an accepted key alone', async () => {
    const door: FrontDoor = {
      ...busyDoor,
      enter: async () => ({ ok: true, place: { release() {} }, over: true }),
    };
    const { app, usage } = newApp({ frontDoor: door });
    const over = () => usage.filter((item) => item.metric === 'over.db.concurrent');
    expect((await v1(app, a.host, null, 'records/list', LIST)).status).toBe(401);
    expect(over()).toEqual([]);
    expect((await v1(app, a.host, admin.key, 'records/list', LIST)).status).toBe(200);
    expect(over()).toMatchObject([{ tenantId: a.tenantId, value: 1 }]);
  });

  it('a key read that fails is a 500, reported without the key; never a 401', async () => {
    const report = vi.fn();
    const { app } = newApp({ reportError: report });
    keyReads.mockRejectedValueOnce(new Error('connection lost'));
    const res = await v1(app, a.host, admin.key, 'records/list', LIST);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      defined: false,
      code: 'INTERNAL_SERVER_ERROR',
      status: 500,
      message: 'Internal error',
    });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(report).toHaveBeenCalledTimes(1);
    const [error, info] = report.mock.calls[0] as [Error, unknown];
    expect(error.message).toBe('connection lost');
    expect(info).toEqual({ requestId: res.headers.get('x-request-id') });
    expect(`${error.stack}${JSON.stringify(error)}`).not.toContain(admin.key.slice(-43));
  });

  it('a key read the database cap refuses is 429 TENANT_BUSY and is not reported', async () => {
    const report = vi.fn();
    const { app } = newApp({ reportError: report });
    const { key } = await mint(b, ROLE_IDS.admin);
    await setLimits(b.tenantId, { 'db.concurrent': 1, 'limits.enforce': 1 });
    setTenantWorkWaitMs(100);
    setTenantWorkLimit(b.tenantId, { max: 1, enforce: true });
    let release = () => {};
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held = getTenantDb(b.tenantId).read(() => until);
    try {
      await vi.waitFor(() => expect(tenantWorkInUse(b.tenantId)).toBe(1));
      const res = await v1(app, b.host, key, 'records/list', LIST);
      expect(res.status).toBe(429);
      expect(res.headers.get('retry-after')).toBe('1');
      expect(res.body).toMatchObject({ code: 'TENANT_BUSY', data: { retryAfterSeconds: 1 } });
    } finally {
      release();
      await held;
    }
    expect(report).not.toHaveBeenCalled();
  });
});

describe('the path', () => {
  it('only a public procedure by POST, written exactly, is there', async () => {
    const { app } = newApp();
    const base = `https://${a.host}/api/v1`;
    const ask = async (url: string, method = 'POST') => {
      const body = method === 'GET' || method === 'HEAD' ? null : JSON.stringify(LIST);
      const headers = {
        authorization: `Bearer ${admin.key}`,
        'content-type': 'application/json',
      };
      const res = await app.fetch(new Request(url, { method, headers, body }));
      const text = await res.text();
      return { status: res.status, body: text === '' ? null : JSON.parse(text) };
    };
    for (const path of [
      '',
      '/',
      '/records',
      '/records/nothing',
      '/records/importCsv',
      '/builder/publish',
      '/members/list',
      '/me/get',
      '/branding/get',
      '/tenants/list',
      '/openapi.json',
      '/records/list/',
      '//records/list',
      '/records//list',
      '/records%2Flist',
      '/records/%6Cist',
      '/records.list',
      '/Records/list',
      '/records/list/x',
      '/constructor',
      '/__proto__',
      '/api/rpc/records/list',
    ]) {
      const { status, body } = await ask(`${base}${path}`);
      expect(status, path).toBe(404);
      expect(body, path).toEqual(plainError('NOT_FOUND', 404));
    }
    for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      expect((await ask(`${base}/records/list`, method)).status, method).toBe(404);
    }
    // Dots are resolved by the URL itself, so this is the path it says.
    expect((await ask(`${base}/builder/../records/list`)).status).toBe(200);
    expect((await ask(`${base}/../rpc/records/list`)).status).toBe(401);
  });
});

describe('a change between two requests of one app refuses the very next one', () => {
  const listAs = async (app: TestApp, host: string, key: string) => {
    const { status, body } = await v1(app, host, key, 'records/list', LIST);
    return { status, code: (body as { code?: string }).code };
  };

  it('the key revoked: 401', async () => {
    const { app } = newApp();
    const { id, key } = await mint(a, ROLE_IDS.admin);
    expect((await listAs(app, a.host, key)).status).toBe(200);
    await tenantSql(
      a.tenantId,
      `update tenant.api_keys set status = 'revoked' where tenant_id = $1::uuid and id = $2::uuid`,
      [a.tenantId, id],
    );
    expect(await listAs(app, a.host, key)).toEqual({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('the role removed: 403', async () => {
    const { app } = newApp();
    const { key } = await mint(a, MOVING_ROLE);
    expect((await listAs(app, a.host, key)).status).toBe(200);
    await publish(without(MOVING_ROLE));
    expect(await listAs(app, a.host, key)).toEqual({ status: 403, code: 'FORBIDDEN' });
  });

  it('the key past its end: 401', async () => {
    const { app } = newApp();
    const { id, key } = await mint(a, ROLE_IDS.admin, { expiresAt: new Date(Date.now() + 60_000) });
    expect((await listAs(app, a.host, key)).status).toBe(200);
    await tenantSql(
      a.tenantId,
      `update tenant.api_keys set expires_at = now() where tenant_id = $1::uuid and id = $2::uuid`,
      [a.tenantId, id],
    );
    expect(await listAs(app, a.host, key)).toEqual({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('the role narrowed: the field is gone from the rows and refused as a filter', async () => {
    const { app } = newApp();
    const role = newId();
    await publish((objects) => [...objects, reader(role, 'x_narrowed')]);
    const { key } = await mint(a, role);
    const input = { typeId: DEAL, values: deal('Narrowed later') };
    expect((await v1(app, a.host, admin.key, 'records/create', input)).status).toBe(200);
    const sorted = { ...LIST, sort: [{ field: AMOUNT, dir: 'asc' }] };
    const before = await v1(app, a.host, key, 'records/list', sorted);
    expect(before.status).toBe(200);
    expect(JSON.stringify(before.body)).toContain(AMOUNT);
    await publish((objects) => [...without(role)(objects), reader(role, 'x_narrowed', [AMOUNT])]);
    const after = await v1(app, a.host, key, 'records/list', LIST);
    expect(after.status).toBe(200);
    expect(JSON.stringify(after.body)).toContain('Narrowed later');
    expect(JSON.stringify(after.body)).not.toContain(AMOUNT);
    expect((await v1(app, a.host, key, 'records/list', sorted)).status).toBe(422);
  });

  it('a feature off: `records.search` 404 for the search alone, `api.keys` 404 for every path', async () => {
    const { app } = newApp();
    const search = async () =>
      (await v1(app, a.host, admin.key, 'records/search', { query: 'Anything' })).status;
    try {
      expect(await search()).toBe(200);
      await overrideFeatures(a.tenantId, { 'records.search': false });
      expect(await search()).toBe(404);
      expect((await listAs(app, a.host, admin.key)).status).toBe(200);
      await overrideFeatures(a.tenantId, { 'api.keys': false });
      const gone = { status: 404, code: 'NOT_FOUND' };
      expect(await listAs(app, a.host, admin.key)).toEqual(gone);
      // Kept now: refused before the key is read.
      const reads = await readsOf(async () => {
        expect(await listAs(app, a.host, admin.key)).toEqual(gone);
      });
      expect(reads).toEqual({ platform: [], key: 0 });
    } finally {
      await overrideFeatures(a.tenantId, { 'api.keys': true, 'records.search': true });
    }
  });

  it(
    'the tenant read-only: 402 for a write; shut: 402; closed: 404',
    async () => {
      const { app } = newApp();
      const c = await crmWorkspace();
      await overrideFeatures(c.tenantId, { 'api.keys': true });
      const { key } = await mint(c, ROLE_IDS.admin);
      const create = async () => {
        const input = { typeId: DEAL, values: deal('Made') };
        const { status, body } = await v1(app, c.host, key, 'records/create', input);
        return { status, code: (body as { code?: string }).code };
      };
      /** The unpaid invoice is this old: read-only after 14 days, shut after 30. */
      const overdue = (days: number) =>
        withConn('migrator', 'platform', (conn) =>
          conn.query(
            `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
             values ($1::uuid, now() - make_interval(days => $2::int), now())
             on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
            [c.tenantId, days],
          ),
        );
      expect((await create()).status).toBe(200);
      await overdue(15);
      expect(await create()).toEqual({ status: 402, code: 'TENANT_READ_ONLY' });
      expect((await listAs(app, c.host, key)).status).toBe(200);
      await overdue(31);
      expect(await listAs(app, c.host, key)).toEqual({ status: 402, code: 'TENANT_LOCKED' });
      // Without a valid key nobody learns the payment state, and an unknown path stays unknown.
      expect((await v1(app, c.host, null, 'records/list', LIST)).status).toBe(401);
      expect((await v1(app, c.host, key, 'builder/publish')).status).toBe(404);
      // The host's tenant is kept a few seconds, so this 404 is the state's.
      await closeTenant(c.tenantId);
      expect(await listAs(app, c.host, key)).toEqual({ status: 404, code: 'NOT_FOUND' });
    },
    CASE_MS * 2,
  );
});

describe('a change while a request runs', () => {
  it('the key revoked: the running request ends, the next one is refused', async () => {
    let started = () => {};
    let finish = () => {};
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    const until = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const router = {
      ...procedures,
      records: {
        ...procedures.records,
        labels: impl.records.labels.handler(async () => {
          started();
          await until;
          return {};
        }),
      },
    };
    const { app } = newApp({ router: router as never });
    const { id, key } = await mint(a, ROLE_IDS.admin);
    const slow = v1(app, a.host, key, 'records/labels', { typeId: DEAL, ids: [] });
    try {
      await running;
      const actor = { userId: a.members.admin.userId, staffId: null, requestId: newId() };
      await revokeApiKey(a.db, actor, id);
      const next = await v1(app, a.host, key, 'records/list', LIST);
      expect(next.status).toBe(401);
    } finally {
      finish();
    }
    expect(await slow).toMatchObject({ status: 200, body: {} });
    expect((await v1(app, a.host, key, 'records/list', LIST)).status).toBe(401);
  });

  it('the role removed after the key was accepted: 403, and no handler runs', async () => {
    const list = vi.fn(async () => ({ rows: [], nextCursor: null }));
    const router = {
      ...procedures,
      records: { ...procedures.records, list: impl.records.list.handler(list) },
    };
    const { app } = newApp({ router: router as never });
    const role = newId();
    await publish((objects) => [...objects, reader(role, 'x_short')]);
    const { key } = await mint(a, role);
    expect((await v1(app, a.host, key, 'records/list', LIST)).status).toBe(200);
    expect(list).toHaveBeenCalledTimes(1);
    keyReads.mockImplementationOnce(async (...args) => {
      const row = await readKey(...args);
      await publish(without(role));
      return row;
    });
    const res = await v1(app, a.host, key, 'records/list', LIST);
    expect(res).toMatchObject({ status: 403, body: plainError('FORBIDDEN', 403) });
    expect(list).toHaveBeenCalledTimes(1);
  });
});

describe('limits and errors', () => {
  it('without LIMITS_ENFORCE a call over the rate is answered', async () => {
    vi.stubEnv('LIMITS_ENFORCE', '');
    await setLimits(a.tenantId, { 'rate.key': 1 });
    try {
      const { app } = newApp();
      const { key } = await mint(a, ROLE_IDS.admin);
      for (let i = 0; i < 3; i += 1) {
        expect((await v1(app, a.host, key, 'records/list', LIST)).status).toBe(200);
      }
    } finally {
      await setLimits(a.tenantId, {});
    }
  });

  it('a write that grows a used-up quota is 402 QUOTA_EXCEEDED, a read is not', async () => {
    const { app } = newApp();
    // Above 5,000, where the measured number counts.
    await setLimits(a.tenantId, { 'records.count': 6000, 'limits.enforce': 1 });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         values ($1::uuid, (now() at time zone 'UTC')::date, 'records', 6005)
         on conflict (tenant_id, day, metric) do update set value = 6005`,
        [a.tenantId],
      ),
    );
    // Every call with a key reads the usage for `api.calls_month`, and a process keeps it 60 s.
    const kept = setQuotaUsage(quotaUsageCache());
    try {
      const input = { typeId: DEAL, values: deal('One too many') };
      const res = await v1(app, a.host, admin.key, 'records/create', input);
      expect(res.status).toBe(402);
      expect(res.body).toEqual({
        ...plainError('QUOTA_EXCEEDED', 402),
        data: { key: 'records.count', used: 6005, limit: 6000 },
      });
      expect((await v1(app, a.host, admin.key, 'records/list', LIST)).status).toBe(200);
    } finally {
      setQuotaUsage(kept);
      await setLimits(a.tenantId, {});
    }
  });

  it('an error of a handler is a plain 500, reported once', async () => {
    const report = vi.fn();
    const router = {
      ...procedures,
      records: {
        ...procedures.records,
        get: impl.records.get.handler(async () => {
          throw new Error('broken on purpose');
        }),
      },
    };
    const { app, usage } = newApp({ router: router as never, reportError: report });
    const res = await v1(app, a.host, admin.key, 'records/get', { typeId: DEAL, id: newId() });
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ code: 'INTERNAL_SERVER_ERROR', status: 500 });
    expect(res.body).not.toHaveProperty('json');
    expect(JSON.stringify(res.body)).not.toContain('broken on purpose');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(report).toHaveBeenCalledTimes(1);
    expect(usage.map((item) => item.metric)).toContain('api_errors');
  });

  it('the refusals of the shared stages have no envelope: size, origin, old build, unknown host', async () => {
    const { app } = newApp();
    vi.stubEnv('MIN_CLIENT_BUILD', '20260101T000000Z-a');
    const ask = async (host: string, input: unknown, headers: Record<string, string> = {}) => {
      const res = await app.fetch(v1Request(host, admin.key, 'records/list', input, headers));
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      return { status: res.status, body: await res.json() };
    };
    const large = { ...LIST, cursor: 'x'.repeat(2 * 1024 * 1024) };
    expect(await ask(a.host, large)).toEqual({
      status: 413,
      body: {
        defined: false,
        code: 'PAYLOAD_TOO_LARGE',
        status: 413,
        message: 'Request too large',
      },
    });
    expect(await ask(a.host, LIST, { origin: 'https://elsewhere.example' })).toEqual({
      status: 403,
      body: plainError('FORBIDDEN', 403),
    });
    const old = await ask(a.host, LIST, { 'x-build-id': '20250101T000000Z-a' });
    expect(old.body).toMatchObject({ code: 'REFRESH_REQUIRED' });
    expect(await ask('nobody.example.org', LIST)).toEqual({
      status: 404,
      body: plainError('NOT_FOUND', 404),
    });
  });

  it('one address is refused above the open route’s limit, on that host alone', async () => {
    const { app } = newApp({
      openRouteLimits: [{ route: '/api/v1/*', windowSeconds: 3600, max: 2, keyByHost: true }],
    });
    const from = (host: string, key: string) =>
      app.fetch(v1Request(host, key, 'records/list', LIST, { 'x-forwarded-for': '203.0.113.90' }));
    expect((await from(a.host, 'guess')).status).toBe(401);
    expect((await from(a.host, 'another')).status).toBe(401);
    const third = await from(a.host, admin.key);
    expect(third.status).toBe(429);
    expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await third.json()).toMatchObject({ code: 'TOO_MANY_REQUESTS', status: 429 });
    expect((await from(b.host, 'guess')).status).toBe(401);
  });

  it('the open document stays open, cached and without a key', async () => {
    const { app } = newApp({ frontDoor: busyDoor });
    const res = await app.fetch(new Request(`https://${a.host}/api/v1/openapi.json`));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
  });
});

afterAll(() => {
  // No key of this file reached the console or an error report, neither whole nor its secret.
  const all = [
    ...written,
    ...reported.map((e) => (e instanceof Error ? `${e.stack} ${JSON.stringify(e)}` : String(e))),
  ].join('\n');
  expect(minted.length).toBeGreaterThan(5);
  for (const key of minted) expect(all.includes(key.slice(-43))).toBe(false);
});
