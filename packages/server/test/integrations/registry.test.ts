// The adapter registry and an adapter through the real gate (docs/design/part-37.md M2): the
// refusals of `defineAdapter`, the reading side through `adapters/index.ts`, and a connector and
// adapter of this test only pushed with `adapterConnection` against the fake vendors: create,
// reuse, every failure class from a real answer (429 with `retry-after` in seconds and as a date,
// 5xx, 401, 404, 422, offline), the requests the fake recorded and the call record's source.
import type { Json, JsonObject } from '@erp/config';
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ConnectorInputError, defineConnector } from '../../src/connectors/index.ts';
import {
  type AdapterObject,
  adapterConnection,
  type IntegrationAdapter,
  IntegrationError,
} from '../../src/integrations/adapter.ts';
import {
  adapterForConnector,
  adapters,
  getAdapter,
} from '../../src/integrations/adapters/index.ts';
import { type EmailOrPhoneOps, upsertByEmailOrPhone } from '../../src/integrations/common.ts';
import { defineAdapter } from '../../src/integrations/registry.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';
import {
  addConnection,
  type Body,
  bodyOf,
  type FakeVendors,
  json,
  startFakeVendors,
  type VendorRoute,
} from './fake-vendors.ts';

const HOST = 'api.fakevendor.example.com';
const TOKEN = 'tok-planted-91d3e0aa';
const VENDOR_TEXT = 'Email pat@example.com is not allowed here';
const FEATURES = ['connectors.http'];

const tag = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);

const parse = (body: Uint8Array): Record<string, unknown> =>
  JSON.parse(Buffer.from(body).toString('utf8') || '{}') as Record<string, unknown>;

const fieldsOf = (input: JsonObject): JsonObject =>
  input.fields !== null && typeof input.fields === 'object' && !Array.isArray(input.fields)
    ? input.fields
    : {};

const idOf = (input: JsonObject): string => {
  if (typeof input.id !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(input.id)) {
    throw new ConnectorInputError('invalid_id', 'id');
  }
  return input.id;
};

// A connector of this test only: a vendor with contacts, found loosely by email or phone.
defineConnector({
  key: 'regtest_vendor',
  feature: 'connectors.http',
  nameKey: 'connectors:regtest.name',
  hosts: { fixed: [HOST] },
  settings: [],
  secrets: [{ name: 'token', labelKey: 'connectors:regtest.token' }],
  operations: [
    {
      key: 'search',
      labelKey: 'connectors:regtest.search',
      input: [],
      output: [],
      build: (_conn, input) => ({
        method: 'POST',
        url: `https://${HOST}/v1/contacts/search`,
        headers: { authorization: 'Bearer {{secret:token}}', 'content-type': 'application/json' },
        body: JSON.stringify({ by: input.by, value: input.value }),
        policy: { timeoutMs: 3000 },
      }),
      read: (res) => {
        const hits = Array.isArray(parse(res.body).hits) ? (parse(res.body).hits as Body[]) : [];
        return {
          hits: hits.map((h) => ({
            id: String(h.id),
            emails: (h.emails ?? []) as Json,
            phones: (h.phones ?? []) as Json,
          })),
        };
      },
    },
    {
      key: 'create',
      labelKey: 'connectors:regtest.create',
      input: [],
      output: [],
      build: (_conn, input) => ({
        method: 'POST',
        url: `https://${HOST}/v1/contacts`,
        headers: { authorization: 'Bearer {{secret:token}}', 'content-type': 'application/json' },
        body: JSON.stringify(fieldsOf(input)),
        policy: { timeoutMs: 3000 },
      }),
      read: (res) => ({ id: String(parse(res.body).id ?? '') }),
    },
    {
      key: 'update',
      labelKey: 'connectors:regtest.update',
      input: [],
      output: [],
      build: (_conn, input) => ({
        method: 'PATCH',
        url: `https://${HOST}/v1/contacts/${encodeURIComponent(idOf(input))}`,
        headers: { authorization: 'Bearer {{secret:token}}', 'content-type': 'application/json' },
        body: JSON.stringify(fieldsOf(input)),
        policy: { timeoutMs: 3000 },
      }),
      read: (res) => ({ id: String(parse(res.body).id ?? '') }),
    },
  ],
});

// Connectors of this test only, for the registry's refusals.
for (const key of ['regtest_other', 'regtest_third']) {
  defineConnector({
    key,
    feature: 'connectors.http',
    nameKey: 'connectors:regtest.name',
    hosts: { fixed: ['api.other.example.com'] },
    settings: [],
    secrets: [],
    operations: [],
  });
}

const OPS: EmailOrPhoneOps = {
  emailField: 'email',
  phoneFields: ['phone'],
  exactSearch: false,
  search: (by, value) => ({ operation: 'search', input: { by, value } }),
  hits: (output) =>
    (output.hits as unknown as { id: string; emails: string[]; phones: string[] }[]).map((h) => ({
      id: h.id,
      values: [...h.emails, ...h.phones],
    })),
  create: (payload) => ({ operation: 'create', input: { fields: { ...payload } } }),
  update: (id, payload) => ({ operation: 'update', input: { id, fields: { ...payload } } }),
  createdId: (output) => (typeof output.id === 'string' ? output.id : null),
};

const CONTACTS: AdapterObject = {
  key: 'contacts',
  labelKey: 'connectors:regtest.contacts',
  fields: [
    { key: 'email', labelKey: 'connectors:regtest.email', type: 'email' },
    { key: 'phone', labelKey: 'connectors:regtest.phone', type: 'phone' },
    { key: 'name', labelKey: 'connectors:regtest.name', type: 'text', required: true },
  ],
  match: 'email_or_phone',
  maxCalls: 4,
};

const vendorAdapter = defineAdapter({
  key: 'regtest_vendor',
  connector: 'regtest_vendor',
  objects: [CONTACTS],
  push: async (conn, object, payload, _key, known) => {
    if (object !== 'contacts') throw new IntegrationError('unknown_object', { lasting: true });
    return upsertByEmailOrPhone(conn, OPS, payload, known);
  },
});

/** The fake vendor: contacts kept by the fake, a loose search (same domain or last four digits). */
const route: VendorRoute = (req, vendor) => {
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, { message: 'no' });
  const contacts = vendor.objects('contacts');
  const body = bodyOf(req) ?? {};
  if (req.method === 'POST' && req.path === '/v1/contacts/search') {
    const value = String(body.value ?? '');
    const hits = [...contacts.entries()].filter(([, c]) =>
      body.by === 'email'
        ? String(c.email ?? '').split('@')[1] === value.split('@')[1]
        : String(c.phone ?? '').slice(-4) === value.slice(-4),
    );
    return json(200, {
      hits: hits.map(([id, c]) => ({
        id,
        emails: c.email === undefined ? [] : [c.email],
        phones: c.phone === undefined ? [] : [c.phone],
      })),
    });
  }
  if (req.method === 'POST' && req.path === '/v1/contacts') {
    const id = vendor.nextId('c');
    contacts.set(id, body);
    return json(201, { id });
  }
  const one = /^\/v1\/contacts\/([a-z0-9_-]+)$/.exec(req.path)?.[1];
  if (req.method === 'PATCH' && one !== undefined) {
    const existing = contacts.get(one);
    if (existing === undefined) return json(404, { message: 'Contact not found' });
    Object.assign(existing, body);
    return json(200, { id: one });
  }
  return json(404, { message: 'no route' });
};

describe('defineAdapter', () => {
  const adapter = (over: Partial<IntegrationAdapter>): IntegrationAdapter => ({
    key: `regtest_${tag()}`,
    connector: 'regtest_other',
    objects: [CONTACTS],
    push: async () => ({ externalId: 'x', created: true }),
    ...over,
  });

  it('registers an adapter, found by key, by connector and in the list (through adapters/index)', () => {
    expect(getAdapter('regtest_vendor')).toBe(vendorAdapter);
    expect(adapterForConnector('regtest_vendor')).toBe(vendorAdapter);
    expect(adapters()).toContain(vendorAdapter);
    expect(getAdapter('nope')).toBeUndefined();
    expect(adapterForConnector('http')).toBeUndefined();
  });

  it('refuses a duplicate key', () => {
    expect(() => defineAdapter(adapter({ key: 'regtest_vendor' }))).toThrow(/duplicate key/);
  });

  it('refuses a connector getConnector does not know, and one another adapter uses', () => {
    expect(() => defineAdapter(adapter({ connector: 'no_such_connector' }))).toThrow(
      /unknown connector/,
    );
    expect(() => defineAdapter(adapter({ connector: 'regtest_vendor' }))).toThrow(
      /another adapter/,
    );
  });

  it('refuses a repeated object key', () => {
    expect(() => defineAdapter(adapter({ objects: [CONTACTS, { ...CONTACTS }] }))).toThrow(
      /contacts is repeated/,
    );
  });

  it('refuses a parent that names no object of the adapter, and takes one that does', () => {
    const deals: AdapterObject = {
      key: 'deals',
      labelKey: 'connectors:regtest.deals',
      fields: [{ key: 'title', labelKey: 'connectors:regtest.title', type: 'text' }],
      match: 'external_id',
      parent: { prefix: 'contact', object: 'people' },
      maxCalls: 6,
    };
    expect(() => defineAdapter(adapter({ objects: [CONTACTS, deals] }))).toThrow(/missing parent/);
    const ok = defineAdapter(
      adapter({
        connector: 'regtest_third',
        objects: [CONTACTS, { ...deals, parent: { prefix: 'contact', object: 'contacts' } }],
      }),
    );
    expect(getAdapter(ok.key)).toBe(ok);
  });

  it('refuses an invalid key', () => {
    expect(() => defineAdapter(adapter({ key: 'Bad Key' }))).toThrow(/invalid key/);
  });
});

describe('an adapter through the real gate and the fake vendors', () => {
  let fake: FakeVendors;
  let tenant: SeededTenant;
  let db: TenantDb;
  let actor: Actor;
  let connectionId: string;

  beforeAll(async () => {
    fake = await startFakeVendors({ [HOST]: route });
    const owner = `owner${tag()}@example.test`;
    tenant = await seedTenant({ subdomain: `int${tag()}`, plan: `plan${tag()}`, users: [owner] });
    db = getTenantDb(tenant.tenantId);
    actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
    connectionId = await addConnection(db, actor, {
      connector: 'regtest_vendor',
      secrets: { token: TOKEN },
    });
  }, 60_000);

  afterAll(async () => {
    await fake.close();
  });

  beforeEach(() => {
    fake.reset();
  });

  const connect = (source: 'integrations' | 'test' = 'integrations', key = `k-${tag()}`) =>
    adapterConnection(db, actor, { connectionId, features: FEATURES, source, idempotencyKey: key });

  const push = async (payload: Record<string, string>, known?: { externalId: string }) =>
    vendorAdapter.push(await connect(), 'contacts', payload, 'key', known);

  const pushError = async (payload: Record<string, string>): Promise<IntegrationError> => {
    try {
      await push(payload);
    } catch (error) {
      if (error instanceof IntegrationError) return error;
      throw error;
    }
    throw new Error('the push did not fail');
  };

  async function callSources(): Promise<string[]> {
    const rows = await db.read((tx) =>
      tx.query<{ source: string }>(
        'select source from tenant.connector_calls where connection_id = $1::uuid order by at',
        [connectionId],
      ),
    );
    return rows.map((r) => r.source);
  }

  it('creates, then reuses the exact hit; the fake records each request with the secret injected', async () => {
    const key = `k-${tag()}`;
    const conn = await connect('integrations', key);
    expect(conn.id).toBe(connectionId);
    expect(conn.settings).toEqual({});
    const first = await vendorAdapter.push(
      conn,
      'contacts',
      { email: 'pat@example.com', name: 'Pat' },
      key,
    );
    expect(first).toMatchObject({ created: true });
    expect([...fake.objects(HOST, 'contacts').values()]).toEqual([
      { email: 'pat@example.com', name: 'Pat' },
    ]);
    // A loose hit of another address is ignored; the exact one is reused.
    fake.seedExisting(HOST, 'contacts', { email: 'sam@example.com' }, 'c');
    const again = await push({ email: 'PAT@example.com', name: 'Pat B' });
    expect(again).toEqual({ externalId: first.externalId, created: false });
    expect(fake.objects(HOST, 'contacts').get(first.externalId)).toMatchObject({ name: 'Pat B' });

    const requests = fake.requestsTo(HOST);
    expect(requests.map((r) => [r.method, r.path])).toEqual([
      ['POST', '/v1/contacts/search'],
      ['POST', '/v1/contacts'],
      ['POST', '/v1/contacts/search'],
      ['PATCH', `/v1/contacts/${first.externalId}`],
    ]);
    expect(requests[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(requests[0]?.headers['idempotency-key']).toBe(key);
    expect(requests[1]?.headers['idempotency-key']).toBe(key);
    expect(fake.requestsTo(HOST, /^\/v1\/contacts$/)).toHaveLength(1);
    expect(fake.requestsTo('api.other.example.com')).toEqual([]);
  });

  it('updates a known id, and falls back to the search when it answers 404', async () => {
    const id = fake.seedExisting(HOST, 'contacts', { email: 'kim@example.com' }, 'c');
    expect(await push({ name: 'Kim' }, { externalId: id })).toEqual({
      externalId: id,
      created: false,
    });
    expect(await push({ email: 'kim@example.com' }, { externalId: 'gone1' })).toEqual({
      externalId: id,
      created: false,
    });
    expect(fake.requestsTo(HOST).map((r) => [r.method, r.path])).toEqual([
      ['PATCH', `/v1/contacts/${id}`],
      ['PATCH', '/v1/contacts/gone1'],
      ['POST', '/v1/contacts/search'],
      ['PATCH', `/v1/contacts/${id}`],
    ]);
  });

  it('maps a 429 with retry-after in seconds and as a date to a passing failure with the wait', async () => {
    fake.failNext(HOST, /search$/, {
      status: 429,
      retryAfter: 120,
      body: { message: VENDOR_TEXT },
    });
    expect(await pushError({ email: 'pat@example.com' })).toMatchObject({
      code: 'http_429',
      lasting: false,
      retryAfterSeconds: 120,
    });
    const date = new Date(Date.now() + 60_000).toUTCString();
    fake.failNext(HOST, /search$/, { status: 429, retryAfter: date }, 'POST');
    const error = await pushError({ email: 'pat@example.com' });
    expect(error).toMatchObject({ code: 'http_429', lasting: false });
    expect(error.retryAfterSeconds).toBeGreaterThanOrEqual(58);
    expect(error.retryAfterSeconds).toBeLessThanOrEqual(61);
  });

  it('maps 5xx to passing and 401, 404 and 422 to lasting, with codes free of vendor text', async () => {
    const cases: [number, boolean][] = [
      [503, false],
      [500, false],
      [401, true],
      [404, true],
      [422, true],
    ];
    for (const [status, lasting] of cases) {
      fake.failNext(HOST, /^\/v1\/contacts$/, { status, body: { message: VENDOR_TEXT } });
      const error = await pushError({ name: 'No address' });
      expect(error).toMatchObject({ code: `http_${status}`, lasting });
      expect(JSON.stringify({ ...error, message: error.message })).not.toContain('pat@example.com');
    }
    // A failure is used once: the next create succeeds.
    expect(await push({ name: 'No address' })).toMatchObject({ created: true });
  });

  it('a 408 is passing', async () => {
    fake.failNext(HOST, /^\/v1\/contacts$/, { status: 408 });
    expect(await pushError({ name: 'Slow' })).toMatchObject({ code: 'http_408', lasting: false });
  });

  it('an offline vendor is a passing connect failure and receives nothing', async () => {
    fake.setOffline(true);
    expect(await pushError({ name: 'Offline' })).toMatchObject({
      code: 'connect_failed',
      lasting: false,
    });
    expect(fake.requestsTo(HOST)).toEqual([]);
    fake.setOffline(false);
    expect(await push({ name: 'Online' })).toMatchObject({ created: true });
    expect(fake.requestsTo(HOST)).toHaveLength(1);
  });

  it('refusals are lasting: a feature off, and a missing connection', async () => {
    const off = await adapterConnection(db, actor, {
      connectionId,
      features: [],
      source: 'integrations',
      idempotencyKey: 'k',
    });
    await expect(vendorAdapter.push(off, 'contacts', { name: 'X' }, 'k')).rejects.toMatchObject({
      code: 'connector_off',
      lasting: true,
    });
    await expect(
      adapterConnection(db, actor, {
        connectionId: newId(),
        features: FEATURES,
        source: 'integrations',
        idempotencyKey: 'k',
      }),
    ).rejects.toMatchObject({ code: 'connection_missing', lasting: true });
    const disabledId = await addConnection(db, actor, {
      connector: 'regtest_vendor',
      secrets: { token: TOKEN },
      status: 'disabled',
    });
    const disabled = await adapterConnection(db, actor, {
      connectionId: disabledId,
      features: FEATURES,
      source: 'integrations',
      idempotencyKey: 'k',
    });
    await expect(
      vendorAdapter.push(disabled, 'contacts', { name: 'X' }, 'k'),
    ).rejects.toMatchObject({ code: 'connection_disabled', lasting: true });
    expect(fake.requestsTo(HOST)).toEqual([]);
  });

  it('records the source of each call: integrations for the job, test for a rule test', async () => {
    const before = (await callSources()).length;
    await push({ name: 'Job' });
    const test = await connect('test');
    await vendorAdapter.push(test, 'contacts', { name: 'Rule test' }, 'k');
    expect((await callSources()).slice(before)).toEqual(['integrations', 'test']);
  });
});
