// KC2 (docs/design/part-09.md section 5, T09A case 9): the text of an API key is in the one answer
// of `apiKeys.create` and nowhere else. Keys are made through `create`; then the public API is
// driven through good calls, every refusal of its stage and handlers that throw (one with the
// request in its error), the keys are renamed, revoked, listed and counted, the job
// `api_keys.audit` runs and the staff export the workspace. Every sink is then searched for the
// whole key and for its secret, in every form of `../connectors/needles.ts`, and for the hash,
// which only `tenant.api_keys` may hold: the export leaves it out (`export-columns.ts`). Each sink is shown to be live by a value
// that must be in it.
import { format, inspect } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { contract } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { AUDIT_TABLES, commitChange, OUTBOX_TABLES, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { implement } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { opsStore } from '../../../server-admin/src/lifecycle/ops-store.ts';
import { runOperationInline } from '../../../server-admin/src/lifecycle/tick.ts';
import { ADMIN_TEST_HOST, signInStaff, staffApp } from '../../../server-admin/src/testing.ts';
import { exportedFile } from '../../../server-admin/test/lifecycle/export-support.ts';
import { useOwnDatabase } from '../../../server-admin/test/staff-tasks/beside.ts';
import { scrubError } from '../../src/adapters/scrub.ts';
import { createApiKey, readApiKey } from '../../src/api-keys/store.ts';
import { PREVIEW_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import { sha256Hex } from '../../src/hash.ts';
import { API_KEYS_AUDIT_JOB, registerApiKeysAuditJob } from '../../src/jobs/api-keys-audit.ts';
import type { FrontDoor } from '../../src/limits/front-door.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { memoryRateStore } from '../../src/limits/rate.ts';
import type { RequestContext } from '../../src/middleware/context.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { procedures } from '../../src/procedures/index.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import {
  captureOutput,
  otherSchemas,
  type Sink,
  type TableSink,
  tenantRows,
} from '../connectors/leak-support.ts';
import { formsOf, foundIn, type Needle, rootsOf } from '../connectors/needles.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { APP_HOST, closeTenant } from '../request-path/support.ts';
import { workspaceHostname } from '../workspace/support.ts';
import { tenantSql, v1Request } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
useOwnDatabase();
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// The real one; a case makes one read of it fail.
vi.mock('../../src/api-keys/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/api-keys/store.ts')>();
  return { ...real, readApiKey: vi.fn(real.readApiKey) };
});

const CASE_MS = 60_000;
const FAKE_DSN = 'https://kc2public@sentry.example.test/4242';
/** Written to each log at the end: found there, the capture is live. */
const CANARY = `kc2-canary-${newId()}`;
const ADDRESS = '203.0.113.42';
const MOVING_ROLE = newId();
const LIST = { typeId: DEAL };
const actor = { userId: null, staffId: null, requestId: 'api-keys-leak-test' };
const impl = implement(contract).$context<RequestContext>();
const deal = (name: string) => ({ [NAME]: name, [STAGE]: 'lead' });
const hex = (id: string) => id.replaceAll('-', '');

// ---------- what is searched for ----------

interface Key {
  id: string;
  key: string;
}
/** Every key `apiKeys.create` answered in this file. */
const planted: Key[] = [];
const secretOf = (key: string) => key.slice(-43);
/** The start of a secret: a copy that was cut still shows it, and every form of the key holds it. */
const startOf = (key: string) => secretOf(key).slice(0, 16);

const keyNeedles = (): Needle[] =>
  planted.flatMap(({ key }, i) => [
    ...formsOf(`key ${i}`, key),
    ...formsOf(`secret ${i}`, secretOf(key)),
    { label: `secret ${i} (start)`, value: startOf(key) },
  ]);
const hashNeedles = (): Needle[] =>
  planted.flatMap(({ key }, i) => formsOf(`hash ${i}`, sha256Hex(secretOf(key))));

const leaksIn = (list: readonly Sink[], needles: readonly Needle[]) =>
  list.flatMap((s) => foundIn(s.text, needles).map((label) => `${s.where}: ${label}`));

// ---------- the sinks ----------

const answers: Record<'create' | 'v1' | 'rpc' | 'export', Sink[]> = {
  /** The answers of `apiKeys.create`, with the one key in each cut out. */
  create: [],
  v1: [],
  rpc: [],
  /** The headers and bodies of the export's answer and of its download link; the file is `archive`. */
  export: [],
};
/** The request context as each handler got it, its headers written out. */
const contexts: Sink[] = [];
/** What the error reporter would send for each error the app handed it. */
const reports: Sink[] = [];
const consoleLines: string[] = [];
const streamWrites: string[] = [];
/** The rows of A before the job, which takes the outbox. */
const beforeJob: TableSink[] = [];
let archive = '';
let exportId = '';

let a: Workspace;
let b: Workspace;
/** The key of A that makes most calls, and one of B. */
let main: Key;
let ofB: Key;

// ---------- the calls ----------

type Deps = NonNullable<Parameters<typeof testApp>[0]>;
/** An app with caches and buckets of its own; its usage is written as in production. */
const newApp = (deps: Deps = {}): TestApp =>
  testApp({
    rateStore: memoryRateStore(),
    reportError: (error, { requestId }) => {
      reports.push({ where: 'error report', text: envelopeOf(error, requestId, FAKE_DSN) });
    },
    ...deps,
  });

interface Reply {
  status: number;
  code: string | undefined;
  body: unknown;
}
async function kept(where: string, list: Sink[], res: Response): Promise<Reply> {
  const text = await res.text();
  const headers = [...res.headers].map(([name, value]) => `${name}: ${value}`).join('\n');
  list.push({ where: `${where} (${res.status})`, text: `${headers}\n${text}` });
  const parsed = text === '' ? undefined : JSON.parse(text);
  const body = parsed?.json ?? parsed;
  return { status: res.status, code: body?.code, body };
}

/** `POST /api/v1/<path>` with a key (null: no `authorization` but one of `headers`). */
const ask = async (
  app: TestApp,
  host: string,
  key: string | null,
  path: string,
  input: unknown = LIST,
  headers: Record<string, string> = {},
): Promise<Reply> =>
  kept(
    `answer of /api/v1/${path}`,
    answers.v1,
    await app.fetch(v1Request(host, key, path, input, { 'x-forwarded-for': ADDRESS, ...headers })),
  );

const rpcRequest = (ws: Workspace, name: string, input: unknown, headers = {}) =>
  new Request(`https://${ws.host}/api/rpc/${name.replace('.', '/')}`, {
    method: 'POST',
    headers: {
      origin: `https://${ws.host}`,
      'content-type': 'application/json',
      cookie: ws.members.admin.session.cookie,
      ...headers,
    },
    body: JSON.stringify({ json: input }),
  });
/** Calls a procedure as the workspace's administrator. */
const rpc = async (ws: Workspace, name: string, input?: unknown, headers = {}): Promise<Reply> =>
  kept(
    `answer of ${name}`,
    answers.rpc,
    await newApp().fetch(rpcRequest(ws, name, input, headers)),
  );

/** Makes a key through `apiKeys.create`: its answer holds the key once, and the hash never. */
async function plant(ws: Workspace, roleId: string, more: object = {}): Promise<Key> {
  const id = newId();
  const input = { id, name: `Planted ${planted.length}`, roleId, ...more };
  const res = await newApp().fetch(rpcRequest(ws, 'apiKeys.create', input));
  const headers = [...res.headers].map(([name, value]) => `${name}: ${value}`).join('\n');
  const text = await res.text();
  expect(res.status, 'apiKeys.create').toBe(200);
  const { json } = JSON.parse(text) as { json: Key };
  expect(json).toEqual({ id, key: expect.stringMatching(/^erpk1_[\w-]+$/) });
  const parts = text.split(json.key);
  expect(parts, 'the answer holds the key once').toHaveLength(2);
  planted.push(json);
  answers.create.push({
    where: 'answer of apiKeys.create without its key',
    text: `${headers}\n${parts.join('')}`,
  });
  return json;
}

const platformSql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const setLimits = (tenantId: string, limits: Record<string, number>) =>
  platformSql(
    `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set limits = $2::jsonb`,
    [tenantId, JSON.stringify(limits)],
  );
/** The unpaid invoice is this old: read-only after 14 days, shut after 30; null: paid. */
const overdue = (tenantId: string, days: number | null) =>
  platformSql(
    `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
     values ($1::uuid, now() - make_interval(days => $2::int), now())
     on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
    [tenantId, days],
  );
const setUsage = (tenantId: string, metric: string, value: number) =>
  platformSql(
    `insert into platform.usage_daily (tenant_id, day, metric, value)
     values ($1::uuid, (now() at time zone 'UTC')::date, $2, $3)
     on conflict (tenant_id, day, metric) do update set value = excluded.value`,
    [tenantId, metric, value],
  );

/** The answer of a refusal: its status and code. */
const says = (reply: Reply) => `${reply.status} ${reply.code}`;

beforeAll(async () => {
  captureOutput({ canary: CANARY, consoleLines, streamWrites });
  resetJobs();
  // Two hours on, so the hour of this file's calls is finished.
  registerApiKeysAuditJob({ now: () => new Date(Date.now() + 2 * 3_600_000) });
  const moving = {
    id: MOVING_ROLE,
    kind: 'role',
    key: 'x_moving',
    rev: 1,
    body: { name: { en: 'Moving' }, grants: {}, rules: { [DEAL]: { read: { allow: true } } } },
  } as unknown as ConfigObject;
  [a, b] = [await crmWorkspace(), await crmWorkspace('standard', [moving])];
  const on = { 'api.keys': true, 'records.search': true };
  await overrideFeatures(a.tenantId, on);
  // B is also the workspace behind a staff address.
  await overrideFeatures(b.tenantId, { ...on, staff: true });
  main = await plant(a, ROLE_IDS.admin);
  ofB = await plant(b, ROLE_IDS.admin);
}, 120_000);

afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [[a.tenantId, b.tenantId]]),
  );
  resetJobs();
}, CASE_MS);

describe('T09A case 9: the planted key is in the answer of `create` and nowhere else', () => {
  it(
    'good calls of every public procedure, and what a handler is given',
    async () => {
      const seen: RequestContext[] = [];
      const router = {
        ...procedures,
        records: {
          ...procedures.records,
          labels: impl.records.labels.handler(async ({ context }) => {
            seen.push(context);
            return {};
          }),
        },
      };
      const app = newApp({ router: router as never });
      const good = async (path: string, input?: unknown, headers = {}) => {
        const reply = await ask(app, a.host, main.key, path, input, headers);
        expect(reply.status, `${path}: ${JSON.stringify(reply.body)}`).toBe(200);
        return reply.body as { id: string };
      };
      const { id } = await good('records/create', { typeId: DEAL, values: deal('Made by a key') });
      await good('records/get', { typeId: DEAL, id });
      await good('records/list');
      await good('records/totals', { ...LIST, measures: [{ fn: 'count' }] });
      await good('records/search', { query: 'Made by a key' });
      const change = { typeId: DEAL, id, expectedVersion: 1, values: deal('Changed by a key') };
      await good('records/update', change);
      await good('records/remove', { typeId: DEAL, id, expectedVersion: 2 });
      await good('publicApi/self', {});
      await good('publicApi/schema', {});
      // A program that also sends its key where it does not belong: in the address, as a cookie.
      await good(`records/list?key=${main.key}`, LIST, { cookie: `key=${main.key}` });
      await good('records/labels', { typeId: DEAL, ids: [] }, { 'x-other': 'kept' });

      expect(seen).toHaveLength(1);
      for (const context of seen) {
        const headers = Object.fromEntries(context.headers);
        expect(headers).toMatchObject({ host: a.host, 'x-other': 'kept' });
        contexts.push(
          { where: 'headers of a handler', text: JSON.stringify(headers) },
          { where: 'context of a handler', text: inspect(context, { depth: 8 }) },
        );
      }
    },
    CASE_MS,
  );

  it(
    'every refusal of the stage before a key is accepted',
    async () => {
      const app = newApp();
      const { key } = main;
      const refused = '401 UNAUTHENTICATED';
      expect(says(await ask(app, APP_HOST, key, 'records/list'))).toBe('404 NOT_FOUND');
      expect(says(await ask(app, 'nobody.example.org', key, 'records/list'))).toBe('404 NOT_FOUND');
      // The staff workspace's address of B, with a good key of B.
      const host = workspaceHostname();
      const alias = newApp({ workspace: { host, tenantHost: b.host } });
      expect(says(await ask(alias, host, ofB.key, 'records/list'))).toBe('404 NOT_FOUND');
      // A key of A on B's host.
      expect(says(await ask(app, b.host, key, 'records/list'))).toBe(refused);

      const gone = await plant(a, ROLE_IDS.admin);
      expect((await rpc(a, 'apiKeys.revoke', { id: gone.id })).status).toBe(200);
      const past = await plant(a, ROLE_IDS.admin, { expiresInDays: 1 });
      await tenantSql(
        a.tenantId,
        `update tenant.api_keys set expires_at = now() - interval '1 minute'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [a.tenantId, past.id],
      );
      const texts = {
        'no scheme': key,
        'another scheme': `Token ${key}`,
        'as a user name': `Basic ${Buffer.from(`${key}:`).toString('base64')}`,
        'a tab for the space': `Bearer\t${key}`,
        'two values': `Bearer ${key}, Bearer ${key}`,
        quoted: `Bearer "${key}"`,
        'cut off': `Bearer ${key.slice(0, -1)}`,
        'an unknown prefix': `Bearer ${key.replace('erpk1_', 'erpk2_')}`,
        'a changed last character': `Bearer ${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`,
        'the secret under an unknown id': `Bearer ${key.replace(hex(main.id), hex(newId()))}`,
        'of B, renamed to A': `Bearer ${ofB.key.replace(hex(b.tenantId), hex(a.tenantId))}`,
        revoked: `Bearer ${gone.key}`,
        expired: `Bearer ${past.key}`,
      };
      for (const [name, authorization] of Object.entries(texts)) {
        const reply = await ask(app, a.host, null, 'records/list', LIST, { authorization });
        expect(says(reply), name).toBe(refused);
      }
      const elsewhere = { 'x-api-key': key, cookie: `key=${key}` };
      expect(says(await ask(app, a.host, null, `records/list?key=${key}`, LIST, elsewhere))).toBe(
        refused,
      );
      const inApps = rpcRequest(a, 'records.list', LIST, {
        authorization: `Bearer ${key}`,
        cookie: '',
      });
      expect(says(await kept('answer of records.list', answers.rpc, await app.fetch(inApps)))).toBe(
        refused,
      );

      // The stages every request passes first.
      const large = { ...LIST, cursor: 'x'.repeat(2 * 1024 * 1024) };
      expect(says(await ask(app, a.host, key, 'records/list', large))).toBe(
        '413 PAYLOAD_TOO_LARGE',
      );
      const foreign = { origin: 'https://elsewhere.example' };
      expect(says(await ask(app, a.host, key, 'records/list', LIST, foreign))).toBe(
        '403 FORBIDDEN',
      );
      vi.stubEnv('MIN_CLIENT_BUILD', '20260101T000000Z-a');
      const old = { 'x-build-id': '20250101T000000Z-a' };
      const outdated = await ask(app, a.host, key, 'records/list', LIST, old);
      vi.unstubAllEnvs();
      expect(says(outdated)).toBe('409 REFRESH_REQUIRED');
      const narrow = newApp({
        openRouteLimits: [{ route: '/api/v1/*', windowSeconds: 3600, max: 1, keyByHost: true }],
      });
      expect((await ask(narrow, a.host, key, 'records/list')).status).toBe(200);
      expect(says(await ask(narrow, a.host, key, 'records/list'))).toBe('429 TOO_MANY_REQUESTS');
      const busyDoor: FrontDoor = {
        enter: async () => ({ ok: false, retryAfterSeconds: 3 }),
        inFlight: () => 0,
        waiting: () => 0,
      };
      const busy = newApp({ frontDoor: busyDoor });
      expect(says(await ask(busy, a.host, key, 'records/list'))).toBe('429 TENANT_BUSY');
      vi.mocked(readApiKey).mockRejectedValueOnce(new TenantBusyError());
      expect(says(await ask(app, a.host, key, 'records/list'))).toBe('429 TENANT_BUSY');
    },
    CASE_MS,
  );

  it(
    'every refusal of an accepted key, and the limits that only observe',
    async () => {
      const app = newApp();
      const { key } = main;
      const list = async (of = app) => says(await ask(of, a.host, key, 'records/list'));
      const create = { typeId: DEAL, values: deal('One too many') };
      try {
        await setLimits(a.tenantId, { 'rate.key': 1, 'limits.enforce': 1 });
        expect(await list()).toBe('200 undefined');
        expect(await list()).toBe('429 RATE_LIMITED');
        await setLimits(a.tenantId, { 'rate.tenant': 1, 'limits.enforce': 1 });
        expect(await list()).toBe('429 RATE_LIMITED');
        // Observed only: a call over a limit is answered and writes a `limit.over` line.
        await setLimits(a.tenantId, { 'rate.tenant': 1, 'rate.key': 1, 'limits.enforce': 0 });
        const door: FrontDoor = {
          enter: async () => ({ ok: true, place: { release() {} }, over: true }),
          inFlight: () => 0,
          waiting: () => 0,
        };
        const observed = newApp({ frontDoor: door });
        for (let i = 0; i < 3; i += 1) expect(await list(observed)).toBe('200 undefined');

        const usage = setQuotaUsage(quotaUsageCache());
        try {
          // Above 5,000, where the measured number counts.
          await setLimits(a.tenantId, { 'records.count': 6000, 'limits.enforce': 1 });
          await setUsage(a.tenantId, 'records', 6001);
          expect(says(await ask(newApp(), a.host, key, 'records/create', create))).toBe(
            '402 QUOTA_EXCEEDED',
          );
          await setLimits(a.tenantId, { 'api.calls_month': 1, 'limits.enforce': 1 });
          setQuotaUsage(quotaUsageCache());
          expect(await list(newApp())).toBe('402 QUOTA_EXCEEDED');
        } finally {
          setQuotaUsage(usage);
        }
      } finally {
        await setLimits(a.tenantId, {});
      }

      // The path, and what a handler refuses.
      const fresh = newApp();
      for (const path of ['nothing/here', 'apiKeys/list', `records/${key}`]) {
        expect(says(await ask(fresh, a.host, key, path)), path).toBe('404 NOT_FOUND');
      }
      const read = new Request(`https://${a.host}/api/v1/records/list`, {
        headers: { authorization: `Bearer ${key}` },
      });
      expect(says(await kept('answer of a GET', answers.v1, await fresh.fetch(read)))).toBe(
        '404 NOT_FOUND',
      );
      // The key as the id of a field: the issue names what was sent, so the caller gets its own key
      // back. This one answer is not among those searched; the tables, logs and reports are.
      const misuse = { typeId: DEAL, values: { [key]: 'x' } };
      const echo = await fresh.fetch(v1Request(a.host, key, 'records/create', misuse));
      expect(echo.status).toBe(422);
      expect(JSON.stringify([...echo.headers])).not.toContain(secretOf(key));
      expect(await echo.json()).toMatchObject({
        code: 'VALIDATION',
        data: { issues: expect.arrayContaining([{ path: key, code: 'unknown_field' }]) },
      });
      // The key in the place of another value.
      for (const [path, input, answer] of [
        ['records/list', { typeId: 7, cursor: { key } }, '400 BAD_REQUEST'],
        ['records/list', { typeId: key }, '404 NOT_FOUND'],
        ['records/list', { ...LIST, [key]: 1 }, '200 undefined'],
        ['records/list', { ...LIST, sort: [{ field: key, dir: 'asc' }] }, '422 VALIDATION'],
        ['records/get', { typeId: DEAL, id: key }, '200 undefined'],
        ['records/search', { query: key }, '200 undefined'],
        ['records/create', { typeId: DEAL, values: { [STAGE]: key } }, '422 VALIDATION'],
        ['records/create', { ...create, commandId: key }, '400 BAD_REQUEST'],
        ['records/update', { ...create, id: newId(), expectedVersion: 1 }, '404 NOT_FOUND'],
      ] as const) {
        expect(says(await ask(fresh, a.host, key, path, input)), path).toBe(answer);
      }
      const limited = await plant(a, LIMITED_ROLE);
      const row = await ask(fresh, a.host, key, 'records/create', create);
      const remove = { typeId: DEAL, id: (row.body as Key).id, expectedVersion: 1 };
      expect(says(await ask(fresh, a.host, limited.key, 'records/remove', remove))).toBe(
        '403 FORBIDDEN',
      );
    },
    CASE_MS,
  );

  it(
    'every refusal for the state of the workspace and the role',
    async () => {
      const moving = await plant(b, MOVING_ROLE);
      const app = newApp();
      const list = async (key: string) => says(await ask(app, b.host, key, 'records/list'));
      const create = async () =>
        says(
          await ask(app, b.host, ofB.key, 'records/create', { typeId: DEAL, values: deal('x') }),
        );
      expect(await list(ofB.key)).toBe('200 undefined');
      expect(await list(moving.key)).toBe('200 undefined');

      const published = await getPublished(b.db);
      if (!published) throw new Error('no published version');
      const doc = published.doc as { schemaVersion: number; objects: ConfigObject[] };
      await commitVersion(b.db, actor, {
        source: 'upgrade',
        expectedVersion: published.version,
        pins: published.pins,
        doc: { ...doc, objects: doc.objects.filter((o) => o.id !== MOVING_ROLE) },
      });
      expect(await list(moving.key)).toBe('403 FORBIDDEN');

      await overrideFeatures(b.tenantId, { 'records.search': false });
      const search = await ask(app, b.host, ofB.key, 'records/search', { query: 'x' });
      expect(says(search)).toBe('404 NOT_FOUND');
      await overdue(b.tenantId, 15);
      expect(await create()).toBe('402 TENANT_READ_ONLY');
      await overdue(b.tenantId, 31);
      expect(await list(ofB.key)).toBe('402 TENANT_LOCKED');
      await overdue(b.tenantId, null);
      // The first is refused after the key was read, from the fresh state; the second before.
      await overrideFeatures(b.tenantId, { 'api.keys': false });
      expect(await list(ofB.key)).toBe('404 NOT_FOUND');
      expect(await list(ofB.key)).toBe('404 NOT_FOUND');
      await overrideFeatures(b.tenantId, { 'api.keys': true });
      await closeTenant(b.tenantId);
      expect(await list(ofB.key)).toBe('404 NOT_FOUND');
    },
    CASE_MS,
  );

  it(
    'handlers that throw, also with the request in the error',
    async () => {
      const { key } = main;
      const url = `https://${a.host}/api/v1/records/list?key=${key}`;
      const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
      /** The request as a careless program would write it into an error. */
      const request = [
        `POST ${url}`,
        `Authorization: Bearer ${key}`,
        JSON.stringify({ url, headers }),
        inspect({ headers: new Headers(headers) }),
        format('%o', { url, headers }),
        `curl -u ${key}: -H 'authorization: Basic ${Buffer.from(`${key}:`).toString('base64')}'`,
        encodeURIComponent(`${url} Bearer ${key}`),
      ].join('\n');
      const thrown: Record<string, () => unknown> = {
        plain: () => new Error('kc2 broke: plain'),
        'the request in the message': () => new Error(`kc2 broke: request\n${request}`),
        'the request as fields and cause': () =>
          Object.assign(new Error('kc2 broke: fields', { cause: new Error(request) }), {
            request: new Request(url, { method: 'POST', headers }),
            headers,
          }),
        'a text, no error': () => `kc2 broke: text ${request}`,
      };
      let next: () => unknown = () => new Error('nothing was planned');
      const router = {
        ...procedures,
        records: {
          ...procedures.records,
          get: impl.records.get.handler(async ({ context }) => {
            const error = next();
            // What a handler has of the request goes into its own error as well.
            if (error instanceof Error) {
              error.message += `\n${JSON.stringify([...context.headers])}`;
            }
            throw error;
          }),
        },
      };
      const app = newApp({ router: router as never });
      const before = reports.length;
      const get = { typeId: DEAL, id: newId() };
      for (const [name, make] of Object.entries(thrown)) {
        next = make;
        const reply = await ask(app, a.host, key, 'records/get', get);
        expect(says(reply), name).toBe('500 INTERNAL_SERVER_ERROR');
        expect(JSON.stringify(reply.body), name).not.toContain('kc2 broke');
      }
      // Outside a handler: the read of the key itself fails, and the app's `onError` reports it.
      vi.mocked(readApiKey).mockRejectedValueOnce(new Error(`kc2 broke: read\n${request}`));
      expect(says(await ask(app, a.host, key, 'records/list'))).toBe('500 INTERNAL_SERVER_ERROR');

      const sent = reports.slice(before);
      expect(sent).toHaveLength(5);
      for (const [i, what] of ['plain', 'request', 'fields', 'text', 'read'].entries()) {
        expect(sent[i]?.text).toContain(`kc2 broke: ${what}`);
      }
      // The request was in the error: what stands around the key is in the report.
      expect(sent[1]?.text).toContain('Authorization: Bearer [secret]');

      // An insert the database refuses: its error carries the parameters, the hash among them. What
      // is made of an error for the console and for a report shows the message alone.
      const failed = await createApiKey(
        a.db,
        { ...actor, userId: a.members.admin.userId },
        { id: newId(), name: 'n'.repeat(101), roleId: ROLE_IDS.admin, limit: 1000 },
      ).then(
        () => null,
        (error: unknown) => error as Error & { parameters?: unknown[] },
      );
      const hash = failed?.parameters?.find((p) => /^[0-9a-f]{64}$/.test(String(p)));
      expect(hash, 'the hash is in the error').toBeDefined();
      const shown = `${envelopeOf(failed, 'kc2', FAKE_DSN)}\n${scrubError(failed)}`;
      expect(shown).toContain('api_keys_name_length');
      expect(shown).not.toContain(hash);
    },
    CASE_MS,
  );

  it(
    '`create` refused, `rename`, `revoke`, `list` and `usage`',
    async () => {
      const { id } = await plant(a, ROLE_IDS.admin);
      const refused = { id: newId(), name: 'Refused', roleId: ROLE_IDS.admin };
      const taken = await rpc(a, 'apiKeys.create', { ...refused, id });
      expect(taken.body).toMatchObject({ data: { issues: [{ path: 'id', code: 'key_taken' }] } });
      const noRole = await rpc(a, 'apiKeys.create', { ...refused, roleId: newId() });
      expect(says(noRole)).toBe('422 VALIDATION');
      const preview = { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly };
      expect(says(await rpc(a, 'apiKeys.create', refused, preview))).toBe('403 FORBIDDEN');

      const rename = { id, name: 'Another name', expectedVersion: 1 };
      expect((await rpc(a, 'apiKeys.rename', rename)).body).toEqual({ version: 2 });
      expect(says(await rpc(a, 'apiKeys.rename', rename))).toBe('409 CONFLICT');
      for (let i = 0; i < 2; i += 1) {
        expect((await rpc(a, 'apiKeys.revoke', { id })).body).toEqual({ ok: true });
      }
      const late = await rpc(a, 'apiKeys.rename', { ...rename, expectedVersion: 3 });
      expect(says(late)).toBe('404 NOT_FOUND');
      const list = await rpc(a, 'apiKeys.list');
      const { items } = list.body as { items: (Key & { last4: string; calls30d: number })[] };
      const ofA = await tenantRows(a.tenantId);
      expect(items).toHaveLength(ofA.find((t) => t.table === 'api_keys')?.rows ?? -1);
      const shown = items.find((k) => k.id === main.id);
      expect(shown?.last4).toBe(main.key.slice(-4));
      expect(shown?.calls30d).toBeGreaterThan(10);
      const usage = await rpc(a, 'apiKeys.usage', { id: main.id, days: 30 });
      expect(JSON.stringify(usage.body)).toContain(ADDRESS);
      expect(says(await rpc(a, 'apiKeys.usage', { id: newId(), days: 30 }))).toBe('404 NOT_FOUND');
    },
    CASE_MS,
  );

  it(
    'the job api_keys.audit',
    async () => {
      beforeJob.push(...(await tenantRows(a.tenantId)));
      await commitChange(a.db, {
        actor,
        action: 'test.start',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => {},
        audit: () => ({}),
        events: () => [{ topic: `job.${API_KEYS_AUDIT_JOB}`, payload: {} }],
      });
      const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
      expect(ran.filter((r) => r.job === API_KEYS_AUDIT_JOB).map((r) => r.outcome)).toEqual([
        'done',
      ]);
    },
    CASE_MS,
  );

  it(
    'the tenant export of the admin app',
    async () => {
      const owner = await signInStaff('owner');
      const app = staffApp({
        reportError: (error, { requestId }) => {
          reports.push({ where: 'staff report', text: envelopeOf(error, requestId, FAKE_DSN) });
        },
      });
      const call = async <T>(name: string, input: object): Promise<T> => {
        const res = await app.fetch(
          new Request(`https://${ADMIN_TEST_HOST}/api/rpc/${name.replace('.', '/')}`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin: `https://${ADMIN_TEST_HOST}`,
              cookie: owner.cookie,
            },
            body: JSON.stringify({ json: input }),
          }),
        );
        const text = await res.text();
        expect(res.status, `${name}: ${text}`).toBe(200);
        const headers = [...res.headers].map(([key, value]) => `${key}: ${value}`).join('\n');
        answers.export.push({ where: `answer of ${name}`, text: `${headers}\n\n${text}` });
        return (JSON.parse(text) as { json: T }).json;
      };
      const { operationId } = await call<{ operationId: string }>('tenants.export', {
        tenantId: a.tenantId,
      });
      exportId = operationId;
      // The request itself ends the export of a small workspace; on a slow machine the rest is run here.
      for (let run = 1; run <= 5; run += 1) {
        const now = new Date(Date.now() + run * 61_000);
        if ((await runOperationInline(operationId, 60_000, { now })) === 'done') break;
      }
      await call('lifecycle.exportLink', { operationId });
      const store = opsStore();
      if (!store) throw new Error('no ops store');
      archive = gunzipSync(await exportedFile(operationId, store)).toString('latin1');
    },
    CASE_MS,
  );

  it(
    '0 occurrences in every sink, in every form',
    async () => {
      const keys = keyNeedles();
      const hashes = hashNeedles();
      const both = [...keys, ...hashes];
      expect(planted).toHaveLength(7);
      console.error(CANARY);
      process.stdout.write(`${CANARY}\n`);
      process.stderr.write(`${CANARY}\n`);
      const [inA, inB] = [await tenantRows(a.tenantId), await tenantRows(b.tenantId)];
      const rows = [...beforeJob, ...inA, ...inB];
      const tables = (names: readonly string[]) =>
        rows.filter((t) => names.some((name) => name.split('.').at(-1) === t.table));
      const lines = (where: string, texts: string[]) => texts.map((text) => ({ where, text }));

      // Every other schema of the database, all rows: it looks for what every needle holds.
      const roots = [
        ...new Set(
          planted.flatMap(({ key }) => [
            ...rootsOf(startOf(key)),
            ...rootsOf(sha256Hex(secretOf(key)).slice(0, 16)),
          ]),
        ),
      ];
      const uncovered = both.filter((n) => !roots.some((r) => n.value.toLowerCase().includes(r)));
      expect(
        uncovered.map((n) => n.label),
        'needles that hold no root',
      ).toEqual([]);
      const elsewhere = await otherSchemas(roots, [a.tenantId]);
      const suspects = elsewhere.flatMap((t) => lines(t.table, t.suspects));
      expect(leaksIn(suspects, both), 'tables outside the tenant schema').toEqual([]);
      // It read the rows: the same search finds the tenant's id in each table written here.
      for (const name of ['tenants', 'api_key_hours', 'usage_daily', 'staff_audit']) {
        const read = elsewhere.filter(
          (t) => t.table.endsWith(` platform.${name}`) && t.control > 0,
        );
        expect(read, `platform.${name} is read`).toHaveLength(1);
      }

      /** The other sinks where neither may be, each with a text that shows it is live. */
      const sinks: Record<string, { list: Sink[]; live: string }> = {
        'answers of apiKeys.create': { list: answers.create, live: main.id },
        'answers of /api/v1': { list: answers.v1, live: 'Changed by a key' },
        'answers of /api/rpc': { list: answers.rpc, live: main.key.slice(-4) },
        'answers of the export': { list: answers.export, live: exportId },
        'what a handler is given': { list: contexts, live: main.id },
        'error reports': { list: reports, live: 'kc2 broke: request' },
        console: { list: lines('console', consoleLines), live: `error: ${CANARY}` },
        'limit.over lines': {
          list: lines(
            'limit.over',
            consoleLines.filter((line) => line.includes('"limit.over"')),
          ),
          live: `"tenantId":"${a.tenantId}","key":"rate.key"`,
        },
        'stdout and stderr': { list: lines('stdout or stderr', streamWrites), live: CANARY },
        'audit rows': { list: tables(AUDIT_TABLES), live: 'api_key.usage' },
        'outbox rows': { list: tables(OUTBOX_TABLES), live: 'api_key.create' },
        'tenant tables': { list: rows.filter((t) => t.table !== 'api_keys'), live: 'One too many' },
      };
      for (const [name, { list, live }] of Object.entries(sinks)) {
        expect(
          list.some((s) => s.text.includes(live)),
          `${name}: live`,
        ).toBe(true);
        expect(leaksIn(list, both), name).toEqual([]);
      }
      expect(streamWrites.filter((text) => text.includes(CANARY))).toHaveLength(2);

      // The hash is in the key's own row, once, and not in the export of that row; the key and
      // its secret are in neither.
      expect(leaksIn(tables(['api_keys']), keys), 'tenant.api_keys').toEqual([]);
      expect(leaksIn([{ where: 'export', text: archive }], keys), 'the archive').toEqual([]);
      const keyRows = (list: TableSink[]) => list.find((t) => t.table === 'api_keys')?.text ?? '';
      const count = (text: string, part: string) => text.split(part).length - 1;
      const [rowsOfA, rowsOfB] = [keyRows(inA), keyRows(inB)];
      for (const { id, key } of planted) {
        const hash = sha256Hex(secretOf(key));
        const isOfA = key.includes(hex(a.tenantId));
        expect([rowsOfA, rowsOfB, archive].map((text) => count(text, hash))).toEqual(
          isOfA ? [1, 0, 0] : [0, 1, 0],
        );
        expect(archive.includes(id), 'the row itself is in the export of A').toBe(isOfA);
        expect(isOfA ? rowsOfA : rowsOfB).toContain(id);
      }

      // The searches find what they look for.
      const finds = (text: string) => foundIn(text, both).join('\n');
      expect(finds(`x${main.key}x`)).toContain('key 0 (plain)');
      expect(finds(`${secretOf(main.key).slice(0, 20)}...`)).toBe('secret 0 (start)');
      expect(finds(Buffer.from(main.key).toString('hex').toUpperCase())).toContain('key 0 (hex)');
      expect(finds(sha256Hex(secretOf(main.key)))).toContain('hash 0 (plain)');
      for (const before of ['', 'a', 'ab', 'Bearer ']) {
        const text = Buffer.from(`${before}${main.key}:`).toString('base64');
        expect(finds(text), `base64 after ${before.length} bytes`).toContain('key 0 (inside');
      }
    },
    CASE_MS,
  );
});
