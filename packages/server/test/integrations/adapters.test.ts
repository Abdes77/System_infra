// The vendor adapters through the real gate and the fake vendors (KPI KINT2; docs/design/part-37.md
// M2). Every case of a vendor is titled `<Vendor>: …` (the plan counts them); TINTS06 and TINTS07
// add GoHighLevel and Housecall Pro below. The adapters are reached through `adapters/index.ts`
// only. Each push case checks the requests the fake received (method, path, body and the bearer
// header the gate filled in) and that the token appears in no result and no `connector_calls` row.
//
// The HubSpot cases port the HubSpot cases of the owner's
// `packages/integrations/src/connectors/connectors.test.ts` (https://github.com/Abdes77/customer-
// support branch claude/autobuild, owner's own code, see THIRD_PARTY.md), without OAuth and notes;
// the deal cases are new.

import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import type { RecordRow, RecordTypeDef } from '@erp/records';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  getConnector,
  HUBSPOT_HOST,
  hubspot,
  policyFor,
  settingIssues,
} from '../../src/connectors/index.ts';
import {
  adapterConnection,
  type IntegrationAdapter,
  IntegrationError,
  type PushPayload,
} from '../../src/integrations/adapter.ts';
import { adapterForConnector, getAdapter } from '../../src/integrations/adapters/index.ts';
import { applyMapping, type MappingEntry, mappingIssues } from '../../src/integrations/mapping.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';
import {
  addConnection,
  type Body,
  bodyOf,
  type FakeVendors,
  HUBSPOT_FAKE_HOST,
  HUBSPOT_FAKE_PORTAL,
  startFakeVendors,
} from './fake-vendors.ts';

const tag = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);

let fake: FakeVendors;
let tenant: SeededTenant;
let db: TenantDb;
let actor: Actor;

beforeAll(async () => {
  fake = await startFakeVendors();
  const owner = `owner${tag()}@example.test`;
  tenant = await seedTenant({ subdomain: `adp${tag()}`, plan: `plan${tag()}`, users: [owner] });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
}, 60_000);

afterAll(async () => {
  await fake.close();
});

beforeEach(() => {
  fake.reset();
});

/** Every `connector_calls` row of a connection, as JSON text. */
async function callRowsText(connectionId: string): Promise<string> {
  const rows = await db.read((tx) =>
    tx.query('select * from tenant.connector_calls where connection_id = $1::uuid', [connectionId]),
  );
  return JSON.stringify(rows);
}

// ---------- HubSpot ----------

describe('HubSpot', () => {
  const TOKEN = 'pat-na1-planted-6c1e9a4b-5d2f';
  const VENDOR_TEXT = 'Contact pat.lee@example.com is not valid here';
  const FEATURES = ['integrations.hubspot'];
  const H = HUBSPOT_FAKE_HOST;
  let connectionId: string;
  let adapter: IntegrationAdapter;

  const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const F = { name: id(1), email: id(2), phone: id(3), street: id(4), amount: id(5), due: id(6) };
  const type: RecordTypeDef = {
    id: id(100),
    key: 'lead',
    storage: 'json',
    fields: [
      { id: F.name, key: 'name', type: 'text' },
      { id: F.email, key: 'email', type: 'email' },
      { id: F.phone, key: 'phone', type: 'phone' },
      { id: F.street, key: 'street', type: 'text' },
      { id: F.amount, key: 'amount', type: 'money' },
      { id: F.due, key: 'due', type: 'date' },
    ],
  };
  const row = (values: RecordRow['values']): RecordRow => ({
    id: id(200),
    typeId: type.id,
    ownerId: id(300),
    createdAt: '2026-11-12T15:00:00.000Z',
    createdBy: id(301),
    updatedAt: '2026-11-12T15:00:00.000Z',
    updatedBy: id(302),
    version: 1,
    values,
  });
  /** The source's default mapping, on this record type's fields. */
  const CONTACT_MAPPING: MappingEntry[] = [
    { source: F.email, target: 'email', transform: 'email' },
    { source: F.name, target: 'firstname', transform: 'first_name' },
    { source: F.name, target: 'lastname', transform: 'last_name' },
    { source: F.phone, target: 'phone', transform: 'phone_e164', country: 'US' },
    { source: F.street, target: 'address' },
  ];
  const DEAL_MAPPING: MappingEntry[] = [
    { source: F.name, target: 'dealname' },
    { source: F.amount, target: 'amount' },
    { source: F.due, target: 'closedate', transform: 'date' },
  ];
  const LEAD = {
    [F.name]: 'Pat Lee',
    [F.email]: 'Pat.Lee@Example.com',
    [F.phone]: '(512) 555-0199',
    [F.street]: '1200 Elm St, Austin, TX 78704',
    [F.amount]: { amount: 125050, currency: 'USD' },
    [F.due]: '2026-12-01',
  };
  const contactPayload = (): PushPayload => applyMapping(type, row(LEAD), CONTACT_MAPPING).fields;
  const dealPayload = (): PushPayload => applyMapping(type, row(LEAD), DEAL_MAPPING).fields;

  beforeAll(async () => {
    const found = getAdapter('hubspot');
    if (found === undefined) throw new Error('hubspot adapter missing');
    adapter = found;
    connectionId = await addConnection(db, actor, {
      connector: 'hubspot',
      settings: { portalId: String(HUBSPOT_FAKE_PORTAL) },
      secrets: { token: TOKEN },
    });
  }, 60_000);

  const connect = (source: 'integrations' | 'test' = 'integrations', key = `k-${tag()}`) =>
    adapterConnection(db, actor, { connectionId, features: FEATURES, source, idempotencyKey: key });

  const push = async (
    object: string,
    payload: PushPayload,
    known?: { externalId: string },
    recovering = false,
  ) => adapter.push(await connect(), object, payload, 'key', known, { recovering });

  const pushError = async (
    object: string,
    payload: PushPayload,
    known?: { externalId: string },
  ): Promise<IntegrationError> => {
    try {
      await push(object, payload, known);
    } catch (error) {
      if (error instanceof IntegrationError) return error;
      throw error;
    }
    throw new Error('the push did not fail');
  };

  /** The requests the fake received: each with the bearer the gate filled in, as [method, path]. */
  function sent(): [string, string][] {
    const requests = fake.requestsTo(H);
    for (const req of requests) {
      expect(req.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(req.headers.host).toBe(HUBSPOT_HOST);
    }
    return requests.map((r) => [r.method, r.path]);
  }

  const bodies = (): (Body | null)[] => fake.requestsTo(H).map(bodyOf);

  const searchBody = (propertyName: string, value: string) => ({
    filterGroups: [{ filters: [{ propertyName, operator: 'EQ', value }] }],
    properties: [propertyName],
    limit: 1,
  });

  const CONTACT_PROPS = {
    email: 'pat.lee@example.com',
    firstname: 'Pat',
    lastname: 'Lee',
    phone: '+15125550199',
    address: '1200 Elm St, Austin, TX 78704',
  };

  async function expectNoToken(result: unknown): Promise<void> {
    expect(JSON.stringify(result ?? null)).not.toContain(TOKEN);
    const rows = await callRowsText(connectionId);
    expect(rows).not.toContain(TOKEN);
    expect(rows).not.toContain('pat-na1');
  }

  const seedContact = (properties: Body) =>
    fake.seedExisting(H, 'contacts', { properties: { ...properties } });
  const seedDeal = (properties: Body) =>
    fake.seedExisting(H, 'deals', { properties: { ...properties } });
  /** The next search of `kind` answers as if HubSpot had not indexed anything yet. */
  const missNextSearch = (kind: 'contacts' | 'deals') =>
    fake.failNext(H, new RegExp(`^/crm/v3/objects/${kind}/search$`), {
      status: 200,
      body: { total: 0, results: [] },
    });

  it('HubSpot: the connector and the adapter are registered with their host, key, settings and objects', async () => {
    expect(getConnector('hubspot')).toBe(hubspot);
    expect(hubspot.feature).toBe('integrations.hubspot');
    expect(hubspot.hosts).toEqual({ fixed: ['api.hubapi.com'] });
    expect(policyFor(hubspot, {})).toEqual({ hosts: ['api.hubapi.com'], ports: [443] });
    expect(hubspot.secrets.map((s) => s.name)).toEqual(['token']);
    expect(settingIssues(hubspot, {})).toEqual([]);
    expect(settingIssues(hubspot, { portalId: '4242' })).toEqual([]);
    expect(settingIssues(hubspot, { portalId: 'x1' })).toEqual([
      { path: 'settings.portalId', code: 'invalid_setting' },
    ]);
    expect(hubspot.operations.map((o) => o.key)).toEqual([
      'search_contacts',
      'create_contact',
      'update_contact',
      'search_deals',
      'create_deal',
      'update_deal',
      'account',
    ]);
    expect(hubspot.test?.operation).toBe('account');
    expect(adapter.connector).toBe('hubspot');
    expect(adapterForConnector('hubspot')).toBe(adapter);
    expect(adapter.objects.map((o) => [o.key, o.match, o.maxCalls])).toEqual([
      ['contacts', 'email_or_phone', 6],
      ['deals', 'external_id', 3],
    ]);
    // Every label is a catalog key of the connectors namespace.
    for (const object of adapter.objects) {
      expect(object.labelKey).toMatch(/^connectors:hubspot\.objects\./);
      for (const f of object.fields) expect(f.labelKey).toMatch(/^connectors:hubspot\.objects\./);
    }
    // A mapping is checked against the objects: the deal name is required, a HubSpot property
    // name is a custom target, anything else is unknown.
    const hidden = () => false;
    expect(
      mappingIssues({
        type,
        adapter,
        object: 'deals',
        hidden,
        mapping: [
          { source: F.amount, target: 'amount' },
          { source: F.name, target: 'hs_custom_note_1' },
          { source: F.street, target: 'Bad-Name' },
        ],
      }),
    ).toEqual([
      { path: '2.target', code: 'unknown_target' },
      { path: 'required.dealname', code: 'missing_required' },
    ]);
    expect(
      mappingIssues({ type, adapter, object: 'contacts', hidden, mapping: CONTACT_MAPPING }),
    ).toEqual([]);
    expect(sent()).toEqual([]);
  });

  it('HubSpot: creates a contact from the mapped fields', async () => {
    const key = `k-${tag()}`;
    const result = await adapter.push(
      await connect('integrations', key),
      'contacts',
      contactPayload(),
      key,
    );
    expect(result).toEqual({ externalId: expect.stringMatching(/^\d+$/), created: true });
    expect(sent()).toEqual([
      ['POST', '/crm/v3/objects/contacts/search'],
      ['POST', '/crm/v3/objects/contacts/search'],
      ['POST', '/crm/v3/objects/contacts'],
    ]);
    expect(bodies()).toEqual([
      searchBody('email', 'pat.lee@example.com'),
      searchBody('phone', '+15125550199'),
      { properties: CONTACT_PROPS },
    ]);
    for (const req of fake.requestsTo(H)) expect(req.headers['idempotency-key']).toBe(key);
    expect(fake.objects(H, 'contacts').get(result.externalId)).toEqual({
      properties: CONTACT_PROPS,
    });
    await expectNoToken(result);
  });

  it('HubSpot: finds an existing contact by email and updates it instead of creating one', async () => {
    const existing = seedContact({ email: 'pat.lee@example.com' });
    const result = await push('contacts', contactPayload());
    expect(result).toEqual({ externalId: existing, created: false });
    expect(sent()).toEqual([
      ['POST', '/crm/v3/objects/contacts/search'],
      ['PATCH', `/crm/v3/objects/contacts/${existing}`],
    ]);
    expect(bodies()).toEqual([
      searchBody('email', 'pat.lee@example.com'),
      { properties: CONTACT_PROPS },
    ]);
    expect(fake.requestsTo(H, /^\/crm\/v3\/objects\/contacts$/)).toHaveLength(0);
    expect(fake.objects(H, 'contacts').size).toBe(1);
    await expectNoToken(result);
  });

  it('HubSpot: a 409 on create still updates the existing contact, and never creates a second', async () => {
    // HubSpot's search had not indexed the contact yet: the create answers 409.
    const existing = seedContact({ email: 'pat.lee@example.com' });
    missNextSearch('contacts');
    const result = await push('contacts', { email: 'pat.lee@example.com', firstname: 'Pat' });
    expect(result).toEqual({ externalId: existing, created: false });
    expect(sent()).toEqual([
      ['POST', '/crm/v3/objects/contacts/search'],
      ['POST', '/crm/v3/objects/contacts'],
      ['POST', '/crm/v3/objects/contacts/search'],
      ['PATCH', `/crm/v3/objects/contacts/${existing}`],
    ]);
    expect(bodies()).toEqual([
      searchBody('email', 'pat.lee@example.com'),
      { properties: { email: 'pat.lee@example.com', firstname: 'Pat' } },
      searchBody('email', 'pat.lee@example.com'),
      { properties: { email: 'pat.lee@example.com', firstname: 'Pat' } },
    ]);
    expect(fake.objects(H, 'contacts').size).toBe(1);
    await expectNoToken(result);

    // When the search after the 409 still finds nothing (HubSpot's index still lags), the 409
    // stays the failure, passing: the next attempt finds the contact and updates it.
    fake.reset();
    const lagging = seedContact({ email: 'pat.lee@example.com' });
    missNextSearch('contacts');
    missNextSearch('contacts');
    const error = await pushError('contacts', { email: 'pat.lee@example.com' });
    expect(error).toMatchObject({ code: 'http_409', lasting: false, retryAfterSeconds: null });
    expect(sent()).toEqual([
      ['POST', '/crm/v3/objects/contacts/search'],
      ['POST', '/crm/v3/objects/contacts'],
      ['POST', '/crm/v3/objects/contacts/search'],
    ]);
    expect(fake.objects(H, 'contacts').size).toBe(1);
    fake.server.requests.length = 0;
    const retried = await push('contacts', { email: 'pat.lee@example.com' });
    expect(retried).toEqual({ externalId: lagging, created: false });
    expect(sent()).toEqual([
      ['POST', '/crm/v3/objects/contacts/search'],
      ['PATCH', `/crm/v3/objects/contacts/${lagging}`],
    ]);
    expect(fake.objects(H, 'contacts').size).toBe(1);
    // A 409 that answers an update is no "already exists": it is not searched for.
    fake.reset();
    const known = seedContact({ email: 'kim@example.com' });
    fake.failNext(H, /^\/crm\/v3\/objects\/contacts\/\d+$/, {
      status: 409,
      body: { message: VENDOR_TEXT },
    });
    const conflict = await pushError(
      'contacts',
      { email: 'pat.lee@example.com' },
      { externalId: known },
    );
    expect(conflict).toMatchObject({ code: 'http_409', lasting: true });
    expect(conflict.message).not.toContain('pat.lee');
    expect(sent()).toEqual([['PATCH', `/crm/v3/objects/contacts/${known}`]]);
    await expectNoToken(error);
  });

  it('HubSpot: a later push updates the same contact', async () => {
    const first = await push('contacts', contactPayload());
    expect(first.created).toBe(true);
    fake.server.requests.length = 0;
    const second = await push(
      'contacts',
      { ...contactPayload(), lastname: 'Lee-Park' },
      {
        externalId: first.externalId,
      },
    );
    expect(second).toEqual({ externalId: first.externalId, created: false });
    expect(sent()).toEqual([['PATCH', `/crm/v3/objects/contacts/${first.externalId}`]]);
    expect(bodies()).toEqual([{ properties: { ...CONTACT_PROPS, lastname: 'Lee-Park' } }]);
    expect(fake.objects(H, 'contacts').size).toBe(1);
    expect(fake.objects(H, 'contacts').get(first.externalId)).toMatchObject({
      properties: { lastname: 'Lee-Park' },
    });
    await expectNoToken(second);
  });

  it('HubSpot: a known id answered 404 falls back to search and create', async () => {
    const result = await push('contacts', contactPayload(), { externalId: '999999' });
    expect(result).toEqual({ externalId: expect.stringMatching(/^\d+$/), created: true });
    expect(result.externalId).not.toBe('999999');
    expect(sent()).toEqual([
      ['PATCH', '/crm/v3/objects/contacts/999999'],
      ['POST', '/crm/v3/objects/contacts/search'],
      ['POST', '/crm/v3/objects/contacts/search'],
      ['POST', '/crm/v3/objects/contacts'],
    ]);
    expect(bodies()[3]).toEqual({ properties: CONTACT_PROPS });
    await expectNoToken(result);
  });

  it("HubSpot: the longest contact push makes exactly the object's maxCalls calls", async () => {
    // A known id deleted in HubSpot, two searches that miss, a 409, its search and the update.
    const existing = seedContact({ email: 'pat.lee@example.com' });
    missNextSearch('contacts');
    const result = await push('contacts', contactPayload(), { externalId: '999998' });
    expect(result).toEqual({ externalId: existing, created: false });
    const calls = sent();
    expect(calls).toEqual([
      ['PATCH', '/crm/v3/objects/contacts/999998'],
      ['POST', '/crm/v3/objects/contacts/search'],
      ['POST', '/crm/v3/objects/contacts/search'],
      ['POST', '/crm/v3/objects/contacts'],
      ['POST', '/crm/v3/objects/contacts/search'],
      ['PATCH', `/crm/v3/objects/contacts/${existing}`],
    ]);
    expect(calls).toHaveLength(adapter.objects.find((o) => o.key === 'contacts')?.maxCalls ?? 0);
    await expectNoToken(result);
  });

  it("HubSpot: maps HubSpot's failures to lasting or passing codes, never its text", async () => {
    const payload = { email: 'pat.lee@example.com' };
    const search = /^\/crm\/v3\/objects\/contacts\/search$/;
    fake.failNext(H, search, {
      status: 429,
      body: {
        status: 'error',
        message: 'You have reached your secondly limit.',
        errorType: 'RATE_LIMIT',
        policyName: 'SECONDLY',
      },
      retryAfter: 2,
    });
    expect(await pushError('contacts', payload)).toMatchObject({
      code: 'http_429',
      lasting: false,
      retryAfterSeconds: 2,
    });
    const lasting: [number, string][] = [
      [401, 'INVALID_AUTHENTICATION'],
      [403, 'MISSING_SCOPES'],
      [404, 'OBJECT_NOT_FOUND'],
    ];
    for (const [status, category] of lasting) {
      fake.failNext(H, search, {
        status,
        body: { status: 'error', message: VENDOR_TEXT, category },
      });
      const error = await pushError('contacts', payload);
      expect(error).toMatchObject({
        code: `http_${status}`,
        lasting: true,
        retryAfterSeconds: null,
      });
      expect(error.message).not.toContain(VENDOR_TEXT);
    }
    // A create HubSpot refuses as invalid.
    fake.failNext(
      H,
      /^\/crm\/v3\/objects\/contacts$/,
      {
        status: 422,
        body: { status: 'error', message: VENDOR_TEXT, category: 'VALIDATION_ERROR' },
      },
      'POST',
    );
    expect(await pushError('contacts', payload)).toMatchObject({ code: 'http_422', lasting: true });
    fake.failNext(H, search, { status: 503, body: null, retryAfter: 30 });
    expect(await pushError('contacts', payload)).toMatchObject({
      code: 'http_503',
      lasting: false,
      retryAfterSeconds: 30,
    });
    // A 404 of a known deal goes on to the create; a refusal of the create is the failure.
    fake.failNext(
      H,
      /^\/crm\/v3\/objects\/deals$/,
      { status: 403, body: { status: 'error', message: VENDOR_TEXT, category: 'MISSING_SCOPES' } },
      'POST',
    );
    const deal = await pushError('deals', { dealname: 'x' }, { externalId: '1' });
    expect(deal).toMatchObject({ code: 'http_403', lasting: true });
    expect(sent().slice(-2)).toEqual([
      ['PATCH', '/crm/v3/objects/deals/1'],
      ['POST', '/crm/v3/objects/deals'],
    ]);
    expect(fake.objects(H, 'deals').size).toBe(0);
    fake.setOffline(true);
    const before = fake.requestsTo(H).length;
    expect(await pushError('contacts', payload)).toMatchObject({
      code: 'connect_failed',
      lasting: false,
    });
    const conn = await connect('test');
    expect(await conn.call('account', {})).toMatchObject({ ok: false, code: 'connect_failed' });
    expect(fake.requestsTo(H)).toHaveLength(before);
    fake.setOffline(false);
    await expectNoToken(deal);
  });

  it('HubSpot: tests the connection with the account call', async () => {
    const test = hubspot.test;
    if (test === undefined) throw new Error('hubspot has no test');
    const conn = await connect('test');
    const result = await conn.call(test.operation, test.input);
    expect(result).toMatchObject({ ok: true, status: 200, output: { id: '4242' } });
    expect(test.ok?.(200)).toBe(true);
    expect(test.ok?.(401)).toBe(false);
    expect(sent()).toEqual([['GET', '/account-info/v3/details']]);
    expect(fake.requestsTo(H)[0]?.body).toBe('');
    const rows = await db.read((tx) =>
      tx.query<{ source: string; path: string; status: number }>(
        `select source, path, status from tenant.connector_calls
          where connection_id = $1::uuid and path = '/account-info/v3/details'`,
        [connectionId],
      ),
    );
    expect(rows).toContainEqual({ source: 'test', path: '/account-info/v3/details', status: 200 });
    // A token HubSpot refuses fails the test with the lasting 401.
    fake.failNext(H, /^\/account-info\//, { status: 401, body: { message: VENDOR_TEXT } });
    expect(await conn.call('account', {})).toMatchObject({ ok: false, code: 'http_401' });
    await expectNoToken(result);
  });

  it('HubSpot: creates a deal from the mapped fields', async () => {
    const result = await push('deals', dealPayload());
    expect(result).toEqual({ externalId: expect.stringMatching(/^\d+$/), created: true });
    expect(sent()).toEqual([['POST', '/crm/v3/objects/deals']]);
    const properties = { dealname: 'Pat Lee', amount: '1250.5', closedate: '2026-12-01' };
    expect(bodies()).toEqual([{ properties }]);
    expect(fake.objects(H, 'deals').get(result.externalId)).toEqual({ properties });
    await expectNoToken(result);
  });

  it('HubSpot: updates a deal by its known id, and creates one when HubSpot lost it', async () => {
    const known = seedDeal({ dealname: 'Roof repair', amount: '900' });
    const result = await push(
      'deals',
      { dealname: 'Roof repair', amount: 1200 },
      { externalId: known },
    );
    expect(result).toEqual({ externalId: known, created: false });
    expect(sent()).toEqual([['PATCH', `/crm/v3/objects/deals/${known}`]]);
    expect(bodies()).toEqual([{ properties: { dealname: 'Roof repair', amount: '1200' } }]);
    expect(fake.objects(H, 'deals').get(known)).toEqual({
      properties: { dealname: 'Roof repair', amount: '1200' },
    });
    // Deleted in HubSpot: a first push creates a new one and never searches.
    fake.server.requests.length = 0;
    const again = await push('deals', { dealname: 'Roof repair' }, { externalId: '777777' });
    expect(again).toEqual({ externalId: expect.stringMatching(/^\d+$/), created: true });
    expect(sent()).toEqual([
      ['PATCH', '/crm/v3/objects/deals/777777'],
      ['POST', '/crm/v3/objects/deals'],
    ]);
    await expectNoToken(again);
  });

  it('HubSpot: adopts a deal found by name after a lost answer only when recovering', async () => {
    // An earlier attempt created the deal, but its answer was lost.
    const earlier = seedDeal({ dealname: 'Roof repair' });
    const recovered = await push(
      'deals',
      { dealname: 'Roof repair', amount: 1200 },
      undefined,
      true,
    );
    expect(recovered).toEqual({ externalId: earlier, created: false });
    expect(sent()).toEqual([
      ['POST', '/crm/v3/objects/deals/search'],
      ['PATCH', `/crm/v3/objects/deals/${earlier}`],
    ]);
    expect(bodies()).toEqual([
      searchBody('dealname', 'Roof repair'),
      { properties: { dealname: 'Roof repair', amount: '1200' } },
    ]);
    expect(fake.objects(H, 'deals').size).toBe(1);
    // Two deals of that name: none is adopted, the push creates its own.
    fake.reset();
    seedDeal({ dealname: 'Roof repair' });
    seedDeal({ dealname: 'Roof repair' });
    const ambiguous = await push('deals', { dealname: 'Roof repair' }, undefined, true);
    expect(ambiguous.created).toBe(true);
    expect(sent()).toEqual([
      ['POST', '/crm/v3/objects/deals/search'],
      ['POST', '/crm/v3/objects/deals'],
    ]);
    expect(fake.objects(H, 'deals').size).toBe(3);
    // A recovery whose search finds nothing creates the deal.
    fake.reset();
    const none = await push('deals', { dealname: 'Gutter cleaning' }, undefined, true);
    expect(none.created).toBe(true);
    expect(sent()).toEqual([
      ['POST', '/crm/v3/objects/deals/search'],
      ['POST', '/crm/v3/objects/deals'],
    ]);
    await expectNoToken([recovered, ambiguous, none]);
  });

  it('HubSpot: a first push with an existing deal of the same name creates its own', async () => {
    const other = seedDeal({ dealname: 'Roof repair' });
    const result = await push('deals', { dealname: 'Roof repair' });
    expect(result.created).toBe(true);
    expect(result.externalId).not.toBe(other);
    expect(sent()).toEqual([['POST', '/crm/v3/objects/deals']]);
    expect(bodies()).toEqual([{ properties: { dealname: 'Roof repair' } }]);
    expect(fake.objects(H, 'deals').size).toBe(2);
    expect(fake.objects(H, 'deals').get(other)).toEqual({
      properties: { dealname: 'Roof repair' },
    });
    await expectNoToken(result);
  });

  it('HubSpot: maxCalls × policy.timeoutMs ≤ 15000 for every operation of both objects', () => {
    const view = { host: HUBSPOT_HOST, settings: {} };
    const inputs: Record<string, Record<string, Body>> = {
      contacts: {
        search_contacts: { property: 'email', value: 'pat@example.com' },
        create_contact: { properties: { email: 'pat@example.com' } },
        update_contact: { id: '1', properties: { email: 'pat@example.com' } },
      },
      deals: {
        search_deals: { property: 'dealname', value: 'Roof' },
        create_deal: { properties: { dealname: 'Roof' } },
        update_deal: { id: '1', properties: { dealname: 'Roof' } },
      },
    };
    for (const object of adapter.objects) {
      const ops = inputs[object.key];
      if (ops === undefined) throw new Error(`no operations listed for ${object.key}`);
      for (const [key, input] of Object.entries(ops)) {
        const op = hubspot.operations.find((o) => o.key === key);
        const timeoutMs = op?.build(view, input as never).policy?.timeoutMs;
        expect(timeoutMs, key).toBeGreaterThan(0);
        expect(object.maxCalls * (timeoutMs ?? Number.POSITIVE_INFINITY), key).toBeLessThanOrEqual(
          15_000,
        );
      }
    }
    expect(sent()).toEqual([]);
  });

  it('HubSpot: ids are encoded and checked, and a refused input sends nothing', async () => {
    const view = { host: HUBSPOT_HOST, settings: {} };
    const update = hubspot.operations.find((o) => o.key === 'update_deal');
    const built = update?.build(view, { id: '123', properties: { dealname: 'Roof' } });
    expect(built?.url).toBe('https://api.hubapi.com/crm/v3/objects/deals/123');
    expect(built?.headers?.authorization).toBe('Bearer {{secret:token}}');
    expect(JSON.stringify(built)).not.toContain(TOKEN);
    const conn = await connect();
    const refused: [string, Body][] = [
      ['update_contact', { id: '../1', properties: {} }],
      ['update_contact', { id: '12/34', properties: {} }],
      ['update_deal', { id: '%2e%2e', properties: {} }],
      ['create_contact', { properties: { 'Bad-Name': 'x' } }],
      ['create_contact', { properties: { email: { nested: true } } }],
      ['create_contact', { properties: ['email'] }],
      ['search_contacts', { property: 'firstname', value: 'Pat' }],
      ['search_contacts', { property: 'email', value: ' ' }],
      ['search_deals', { property: 'Deal Name', value: 'x' }],
    ];
    for (const [operation, input] of refused) {
      expect(await conn.call(operation, input as never), operation).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    expect(
      await pushError('contacts', { email: 'pat@example.com' }, { externalId: 'x/../1' }),
    ).toMatchObject({ code: 'invalid_input', lasting: true });
    expect(await pushError('leads', { email: 'pat@example.com' })).toMatchObject({
      code: 'unknown_object',
      lasting: true,
    });
    expect(sent()).toEqual([]);
    await expectNoToken(built);
  });
});
