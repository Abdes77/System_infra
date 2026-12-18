// The vendor adapters through the real gate and the fake vendors (KPI KINT2; docs/design/part-37.md
// M2). Every case of a vendor is titled `<Vendor>: …` (the plan counts them); TINTS06 and TINTS07
// add GoHighLevel and Housecall Pro below. The adapters are reached through `adapters/index.ts`
// only. Each push case checks the requests the fake received (method, path, body and the bearer
// header the gate filled in) and that the token appears in no result and no `connector_calls` row.
//
// The HubSpot cases port the HubSpot cases of the owner's
// `packages/integrations/src/connectors/connectors.test.ts` (https://github.com/Abdes77/customer-
// support branch claude/autobuild, owner's own code, see THIRD_PARTY.md), without OAuth and notes;
// the deal cases are new. The GoHighLevel cases port the GoHighLevel cases of the same file (lines
// 256 to 433) the same way, without OAuth, notes and `customFieldId`; the opportunity cases that
// the source has not (update, 404, the settings) are new. The Housecall Pro cases port the Housecall
// Pro cases of the same file (lines 595 to 720) the same way, without the report note and the
// `isKnownRecord` check; the cases for customers, maxCalls, timeouts, failures and refused inputs
// are new.

import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import type { RecordRow, RecordTypeDef } from '@erp/records';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  GOHIGHLEVEL_HOST,
  getConnector,
  gohighlevel,
  HOUSECALL_PRO_HOST,
  HUBSPOT_HOST,
  housecallPro,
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
  GOHIGHLEVEL_FAKE_HOST,
  GOHIGHLEVEL_FAKE_LOCATION,
  HOUSECALL_PRO_FAKE_HOST,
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

// ---------- GoHighLevel ----------

describe('GoHighLevel', () => {
  const TOKEN = 'pit-planted-4f8a2c7e-91d3-4b60';
  const VENDOR_TEXT = 'Contact pat.lee@example.com is not valid here';
  const FEATURES = ['integrations.gohighlevel'];
  const G = GOHIGHLEVEL_FAKE_HOST;
  const LOCATION = GOHIGHLEVEL_FAKE_LOCATION;
  const SETTINGS = { locationId: LOCATION, pipelineId: 'pipe_1', pipelineStageId: 'stage_1' };
  let connectionId: string;
  let bareConnectionId: string;
  let adapter: IntegrationAdapter;

  const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const F = {
    name: id(1),
    email: id(2),
    phone: id(3),
    street: id(4),
    amount: id(5),
    title: id(6),
    source: id(7),
    tags: id(8),
    timeline: id(9),
    score: id(10),
  };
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
      { id: F.title, key: 'title', type: 'text' },
      { id: F.source, key: 'source', type: 'text' },
      { id: F.tags, key: 'tags', type: 'text' },
      { id: F.timeline, key: 'timeline', type: 'text' },
      { id: F.score, key: 'score', type: 'number' },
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
  /** The source's default mapping, on this record type's fields; source and tags are mapped. */
  const CONTACT_MAPPING: MappingEntry[] = [
    { source: F.name, target: 'firstName', transform: 'first_name' },
    { source: F.name, target: 'lastName', transform: 'last_name' },
    { source: F.email, target: 'email', transform: 'email' },
    { source: F.phone, target: 'phone', transform: 'phone_e164', country: 'US' },
    { source: F.street, target: 'address1' },
    { source: F.source, target: 'source' },
    { source: F.tags, target: 'tags' },
  ];
  /** An opportunity with its contact's fields under `contact.`. */
  const OPPORTUNITY_MAPPING: MappingEntry[] = [
    { source: F.title, target: 'name' },
    { source: F.amount, target: 'monetaryValue' },
    { source: F.name, target: 'contact.firstName', transform: 'first_name' },
    { source: F.name, target: 'contact.lastName', transform: 'last_name' },
    { source: F.email, target: 'contact.email', transform: 'email' },
    { source: F.phone, target: 'contact.phone', transform: 'phone_e164', country: 'US' },
  ];
  const LEAD = {
    [F.name]: 'Pat Lee',
    [F.email]: 'Pat.Lee@Example.com',
    [F.phone]: '(512) 555-0199',
    [F.street]: '1200 Elm St, Austin, TX 78704',
    [F.amount]: { amount: 125050, currency: 'USD' },
    [F.title]: 'roof leak repair (Summit Roofing)',
    [F.source]: 'AI assistant',
    [F.tags]: 'ai-assistant',
  };
  const contactPayload = (): PushPayload => applyMapping(type, row(LEAD), CONTACT_MAPPING).fields;
  const opportunityPayload = (values: RecordRow['values'] = LEAD): PushPayload =>
    applyMapping(type, row(values), OPPORTUNITY_MAPPING).fields;

  beforeAll(async () => {
    const found = getAdapter('gohighlevel');
    if (found === undefined) throw new Error('gohighlevel adapter missing');
    adapter = found;
    connectionId = await addConnection(db, actor, {
      connector: 'gohighlevel',
      settings: SETTINGS,
      secrets: { token: TOKEN },
    });
    bareConnectionId = await addConnection(db, actor, {
      connector: 'gohighlevel',
      settings: { locationId: LOCATION },
      secrets: { token: TOKEN },
    });
  }, 60_000);

  const connect = (
    source: 'integrations' | 'test' = 'integrations',
    key = `k-${tag()}`,
    connection = connectionId,
  ) =>
    adapterConnection(db, actor, {
      connectionId: connection,
      features: FEATURES,
      source,
      idempotencyKey: key,
    });

  const push = async (
    object: string,
    payload: PushPayload,
    known?: { externalId: string },
    recovering = false,
    connection = connectionId,
  ) =>
    adapter.push(
      await connect('integrations', `k-${tag()}`, connection),
      object,
      payload,
      'key',
      known,
      {
        recovering,
      },
    );

  const pushError = async (
    object: string,
    payload: PushPayload,
    known?: { externalId: string },
    connection = connectionId,
  ): Promise<IntegrationError> => {
    try {
      await push(object, payload, known, false, connection);
    } catch (error) {
      if (error instanceof IntegrationError) return error;
      throw error;
    }
    throw new Error('the push did not fail');
  };

  /** The requests the fake received, each with the bearer and `version` the connector sets. */
  function sent(): [string, string][] {
    const requests = fake.requestsTo(G);
    for (const req of requests) {
      expect(req.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(req.headers.version).toBe('v3');
      expect(req.headers.host).toBe(GOHIGHLEVEL_HOST);
    }
    return requests.map((r) => [r.method, r.path]);
  }

  const bodies = (): (Body | null)[] => fake.requestsTo(G).map(bodyOf);

  const CONTACT_BODY = {
    firstName: 'Pat',
    lastName: 'Lee',
    email: 'pat.lee@example.com',
    phone: '+15125550199',
    address1: '1200 Elm St, Austin, TX 78704',
    source: 'AI assistant',
    tags: ['ai-assistant'],
  };

  async function expectNoToken(result: unknown, connection = connectionId): Promise<void> {
    expect(JSON.stringify(result ?? null)).not.toContain(TOKEN);
    const rows = await callRowsText(connection);
    expect(rows).not.toContain(TOKEN);
    expect(rows).not.toContain('pit-planted');
  }

  const seedContact = (body: Body) => fake.seedExisting(G, 'contacts', { ...body }, 'ghl_');
  const seedOpportunity = (contactId: string, over: Body = {}) =>
    fake.seedExisting(
      G,
      'opportunities',
      {
        locationId: LOCATION,
        pipelineId: 'pipe_1',
        pipelineStageId: 'stage_1',
        contactId,
        status: 'open',
        name: 'roof leak repair (Summit Roofing)',
        ...over,
      },
      'opp_',
    );

  it('GoHighLevel: the connector and the adapter are registered with their host, key, settings and objects', async () => {
    expect(getConnector('gohighlevel')).toBe(gohighlevel);
    expect(gohighlevel.feature).toBe('integrations.gohighlevel');
    expect(gohighlevel.hosts).toEqual({ fixed: ['services.leadconnectorhq.com'] });
    expect(policyFor(gohighlevel, {})).toEqual({
      hosts: ['services.leadconnectorhq.com'],
      ports: [443],
    });
    expect(gohighlevel.secrets.map((s) => s.name)).toEqual(['token']);
    expect(gohighlevel.settings.map((f) => [f.name, f.required === true])).toEqual([
      ['locationId', true],
      ['pipelineId', false],
      ['pipelineStageId', false],
    ]);
    expect(settingIssues(gohighlevel, {})).toEqual([
      { path: 'settings.locationId', code: 'invalid_setting' },
    ]);
    expect(settingIssues(gohighlevel, SETTINGS)).toEqual([]);
    expect(settingIssues(gohighlevel, { locationId: 'a/b' })).toEqual([
      { path: 'settings.locationId', code: 'invalid_setting' },
    ]);
    expect(gohighlevel.operations.map((o) => o.key)).toEqual([
      'upsert_contact',
      'create_contact',
      'update_contact',
      'create_opportunity',
      'update_opportunity',
      'search_opportunities',
      'location',
    ]);
    expect(gohighlevel.test?.operation).toBe('location');
    expect(adapter.connector).toBe('gohighlevel');
    expect(adapterForConnector('gohighlevel')).toBe(adapter);
    expect(adapter.objects.map((o) => [o.key, o.match, o.maxCalls])).toEqual([
      ['contacts', 'email_or_phone', 2],
      ['opportunities', 'external_id', 4],
    ]);
    expect(adapter.objects[1]?.parent).toEqual({ prefix: 'contact', object: 'contacts' });
    for (const object of adapter.objects) {
      expect(object.labelKey).toMatch(/^connectors:gohighlevel\.objects\./);
      for (const f of object.fields) {
        expect(f.labelKey).toMatch(/^connectors:gohighlevel\.objects\./);
      }
    }
    // A mapping is checked against the objects: a custom field is `customField.<key>`, the
    // opportunity's contact fields have the `contact.` prefix, the name is required.
    const hidden = () => false;
    expect(
      mappingIssues({ type, adapter, object: 'contacts', hidden, mapping: CONTACT_MAPPING }),
    ).toEqual([]);
    expect(
      mappingIssues({
        type,
        adapter,
        object: 'contacts',
        hidden,
        mapping: [
          { source: F.timeline, target: 'customField.timeline' },
          { source: F.score, target: 'customField.Bad-Key' },
          { source: F.street, target: 'notAField' },
        ],
      }),
    ).toEqual([
      { path: '1.target', code: 'unknown_target' },
      { path: '2.target', code: 'unknown_target' },
    ]);
    expect(
      mappingIssues({
        type,
        adapter,
        object: 'opportunities',
        hidden,
        mapping: OPPORTUNITY_MAPPING,
      }),
    ).toEqual([]);
    expect(
      mappingIssues({
        type,
        adapter,
        object: 'opportunities',
        hidden,
        mapping: [
          { source: F.amount, target: 'monetaryValue' },
          { source: F.timeline, target: 'contact.customField.timeline' },
          { source: F.street, target: 'contact.notAField' },
        ],
      }),
    ).toEqual([
      { path: '2.target', code: 'unknown_target' },
      { path: 'required.name', code: 'missing_required' },
    ]);
    expect(sent()).toEqual([]);
  });

  it('GoHighLevel: upserts the contact with the mapped fields, source and tags included', async () => {
    const key = `k-${tag()}`;
    const result = await adapter.push(
      await connect('integrations', key),
      'contacts',
      contactPayload(),
      key,
    );
    expect(result).toEqual({ externalId: expect.stringMatching(/^ghl_\d+$/), created: true });
    expect(sent()).toEqual([['POST', '/contacts/upsert']]);
    expect(bodies()).toEqual([
      { ...CONTACT_BODY, locationId: LOCATION, createNewIfDuplicateAllowed: false },
    ]);
    const request = fake.requestsTo(G)[0];
    expect(request?.headers['idempotency-key']).toBe(key);
    expect(request?.headers['content-type']).toBe('application/json');
    expect(fake.objects(G, 'contacts').size).toBe(1);

    // A contact the location already has (same email) is updated by the upsert, not duplicated.
    fake.server.requests.length = 0;
    const again = await push('contacts', { ...contactPayload(), lastName: 'Lee-Park' });
    expect(again).toEqual({ externalId: result.externalId, created: false });
    expect(sent()).toEqual([['POST', '/contacts/upsert']]);
    expect(fake.objects(G, 'contacts').size).toBe(1);
    expect(fake.objects(G, 'contacts').get(result.externalId)).toMatchObject({
      lastName: 'Lee-Park',
    });
    await expectNoToken([result, again]);
  });

  it('GoHighLevel: sends custom fields by key and leaves unknown targets out', async () => {
    const result = await push('contacts', {
      email: 'pat.lee@example.com',
      'customField.timeline': 'this_week',
      'customField.score': 82,
      'customField.urgent': true,
      notAField: 'x',
      'customFieldId.Xyz123': 'y',
    });
    expect(result.created).toBe(true);
    const body = bodies()[0];
    expect(body?.customFields).toEqual([
      { key: 'timeline', field_value: 'this_week' },
      { key: 'score', field_value: 82 },
      { key: 'urgent', field_value: true },
    ]);
    expect(body).toMatchObject({ email: 'pat.lee@example.com', locationId: LOCATION });
    expect(body).not.toHaveProperty('notAField');
    expect(JSON.stringify(body)).not.toContain('Xyz123');
    // A name that is no key of the customField pattern is refused, never sent.
    fake.server.requests.length = 0;
    expect(
      await pushError('contacts', { email: 'a@example.com', 'customField.Bad-Key': 'x' }),
    ).toMatchObject({
      code: 'invalid_input',
      lasting: true,
    });
    expect(sent()).toEqual([]);
    await expectNoToken(result);
  });

  it('GoHighLevel: creates (not upserts) a contact with neither email nor phone', async () => {
    const result = await push('contacts', {
      firstName: 'Pat',
      lastName: 'Lee',
      source: 'AI assistant',
    });
    expect(result).toEqual({ externalId: expect.stringMatching(/^ghl_\d+$/), created: true });
    expect(sent()).toEqual([['POST', '/contacts/']]);
    expect(bodies()).toEqual([
      { firstName: 'Pat', lastName: 'Lee', source: 'AI assistant', locationId: LOCATION },
    ]);
    // A blank email is none: still a create.
    fake.server.requests.length = 0;
    await push('contacts', { email: '  ', firstName: 'Kim' });
    expect(sent()).toEqual([['POST', '/contacts/']]);
    await expectNoToken(result);
  });

  it('GoHighLevel: a later push updates the same contact by its id, and a known id answered 404 falls back to the upsert', async () => {
    const first = await push('contacts', contactPayload());
    fake.server.requests.length = 0;
    const second = await push(
      'contacts',
      { ...contactPayload(), lastName: 'Lee-Park' },
      { externalId: first.externalId },
    );
    expect(second).toEqual({ externalId: first.externalId, created: false });
    expect(sent()).toEqual([['PUT', `/contacts/${first.externalId}`]]);
    // An update carries no `locationId` and no upsert flag.
    expect(bodies()).toEqual([{ ...CONTACT_BODY, lastName: 'Lee-Park' }]);
    expect(fake.objects(G, 'contacts').size).toBe(1);

    fake.reset();
    const lost = await push('contacts', contactPayload(), { externalId: 'ghl_gone' });
    expect(lost.created).toBe(true);
    expect(lost.externalId).not.toBe('ghl_gone');
    expect(sent()).toEqual([
      ['PUT', '/contacts/ghl_gone'],
      ['POST', '/contacts/upsert'],
    ]);
    // The longest contact push: the object's maxCalls.
    expect(sent()).toHaveLength(adapter.objects.find((o) => o.key === 'contacts')?.maxCalls ?? 0);
    await expectNoToken([second, lost]);
  });

  it("GoHighLevel: maps HighLevel's failures to lasting or passing codes, never its text", async () => {
    const payload = { email: 'pat.lee@example.com' };
    const upsert = /^\/contacts\/upsert$/;
    fake.failNext(G, upsert, {
      status: 429,
      body: { message: 'Too many requests' },
      retryAfter: 10,
    });
    expect(await pushError('contacts', payload)).toMatchObject({
      code: 'http_429',
      lasting: false,
      retryAfterSeconds: 10,
    });
    const lasting: [number, unknown][] = [
      [401, { statusCode: 401, message: VENDOR_TEXT }],
      [403, { statusCode: 403, message: VENDOR_TEXT }],
      [404, { statusCode: 404, message: VENDOR_TEXT }],
      [422, { statusCode: 422, message: ['phone must be a valid phone number', VENDOR_TEXT] }],
    ];
    for (const [status, body] of lasting) {
      fake.failNext(G, upsert, { status, body });
      const error = await pushError('contacts', payload);
      expect(error).toMatchObject({
        code: `http_${status}`,
        lasting: true,
        retryAfterSeconds: null,
      });
      expect(error.message).not.toContain(VENDOR_TEXT);
    }
    fake.failNext(G, upsert, { status: 503, body: null, retryAfter: 30 });
    expect(await pushError('contacts', payload)).toMatchObject({
      code: 'http_503',
      lasting: false,
      retryAfterSeconds: 30,
    });
    fake.failNext(G, upsert, { status: 500, body: { message: VENDOR_TEXT } });
    expect(await pushError('contacts', payload)).toMatchObject({
      code: 'http_500',
      lasting: false,
    });
    // A refusal of the opportunity create after the contact was made is the failure.
    fake.failNext(
      G,
      /^\/opportunities\/$/,
      { status: 422, body: { message: VENDOR_TEXT } },
      'POST',
    );
    const refused = await pushError('opportunities', opportunityPayload());
    expect(refused).toMatchObject({ code: 'http_422', lasting: true });
    expect(sent().slice(-2)).toEqual([
      ['POST', '/contacts/upsert'],
      ['POST', '/opportunities/'],
    ]);
    expect(fake.objects(G, 'opportunities').size).toBe(0);
    // An unreachable vendor is the passing `connect_failed`, for a push and for the test call.
    fake.setOffline(true);
    const before = fake.requestsTo(G).length;
    expect(await pushError('contacts', payload)).toMatchObject({
      code: 'connect_failed',
      lasting: false,
    });
    const conn = await connect('test');
    expect(await conn.call('location', {})).toMatchObject({ ok: false, code: 'connect_failed' });
    expect(fake.requestsTo(G)).toHaveLength(before);
    fake.setOffline(false);
    await expectNoToken(refused);
  });

  it('GoHighLevel: tests the connection with the location call', async () => {
    const test = gohighlevel.test;
    if (test === undefined) throw new Error('gohighlevel has no test');
    const conn = await connect('test');
    const result = await conn.call(test.operation, test.input);
    expect(result).toMatchObject({ ok: true, status: 200, output: { id: LOCATION } });
    expect(JSON.stringify(result)).not.toContain('Summit Roofing');
    expect(test.ok?.(200)).toBe(true);
    expect(test.ok?.(401)).toBe(false);
    expect(sent()).toEqual([['GET', `/locations/${LOCATION}`]]);
    expect(fake.requestsTo(G)[0]?.body).toBe('');
    const rows = await db.read((tx) =>
      tx.query<{ source: string; path: string; status: number }>(
        `select source, path, status from tenant.connector_calls
          where connection_id = $1::uuid and path = $2`,
        [connectionId, `/locations/${LOCATION}`],
      ),
    );
    expect(rows).toContainEqual({ source: 'test', path: `/locations/${LOCATION}`, status: 200 });
    // A token HighLevel refuses fails the test with the lasting 401.
    fake.failNext(G, /^\/locations\//, { status: 401, body: { message: VENDOR_TEXT } });
    expect(await conn.call('location', {})).toMatchObject({ ok: false, code: 'http_401' });
    await expectNoToken(result);
  });

  it('GoHighLevel: creates an opportunity for its contact, upserted first, and a later push updates it', async () => {
    const result = await push('opportunities', opportunityPayload());
    expect(result).toEqual({ externalId: expect.stringMatching(/^opp_\d+$/), created: true });
    const [contactId] = [...fake.objects(G, 'contacts').keys()];
    expect(contactId).toMatch(/^ghl_\d+$/);
    expect(sent()).toEqual([
      ['POST', '/contacts/upsert'],
      ['POST', '/opportunities/'],
    ]);
    expect(bodies()).toEqual([
      {
        firstName: 'Pat',
        lastName: 'Lee',
        email: 'pat.lee@example.com',
        phone: '+15125550199',
        locationId: LOCATION,
        createNewIfDuplicateAllowed: false,
      },
      {
        locationId: LOCATION,
        pipelineId: 'pipe_1',
        pipelineStageId: 'stage_1',
        contactId,
        status: 'open',
        name: 'roof leak repair (Summit Roofing)',
        monetaryValue: 1250.5,
      },
    ]);
    expect(fake.objects(G, 'opportunities').size).toBe(1);

    // A later push: the contact upserted again, the opportunity updated by its id, none created.
    fake.server.requests.length = 0;
    const later = await push(
      'opportunities',
      { ...opportunityPayload(), status: 'won', monetaryValue: 1400 },
      { externalId: result.externalId },
    );
    expect(later).toEqual({ externalId: result.externalId, created: false });
    expect(sent()).toEqual([
      ['POST', '/contacts/upsert'],
      ['PUT', `/opportunities/${result.externalId}`],
    ]);
    expect(bodies()[1]).toEqual({
      name: 'roof leak repair (Summit Roofing)',
      monetaryValue: 1400,
      status: 'won',
    });
    expect(fake.objects(G, 'opportunities').size).toBe(1);
    expect(fake.objects(G, 'contacts').size).toBe(1);
    expect(fake.objects(G, 'opportunities').get(result.externalId)).toMatchObject({
      status: 'won',
      pipelineId: 'pipe_1',
    });

    // Without email or phone a known opportunity is updated alone: its contact is not made again.
    fake.server.requests.length = 0;
    const alone = await push(
      'opportunities',
      { name: 'new name', 'contact.firstName': 'Pat' },
      { externalId: result.externalId },
    );
    expect(alone.created).toBe(false);
    expect(sent()).toEqual([['PUT', `/opportunities/${result.externalId}`]]);
    expect(fake.objects(G, 'contacts').size).toBe(1);

    // A known id HighLevel lost: a first push creates a new one and never searches.
    fake.server.requests.length = 0;
    const gone = await push('opportunities', opportunityPayload(), { externalId: 'opp_gone' });
    expect(gone.created).toBe(true);
    expect(sent()).toEqual([
      ['POST', '/contacts/upsert'],
      ['PUT', '/opportunities/opp_gone'],
      ['POST', '/opportunities/'],
    ]);
    await expectNoToken([result, later, alone, gone]);
  });

  it('GoHighLevel: an opportunity needs its pipeline and stage and a contact, and sends nothing without them', async () => {
    // Without `pipelineId` and `pipelineStageId` nothing is sent, not even the contact.
    expect(
      await pushError('opportunities', opportunityPayload(), undefined, bareConnectionId),
    ).toMatchObject({ code: 'settings_missing', lasting: true, retryAfterSeconds: null });
    expect(sent()).toEqual([]);
    // A contact is not a pipeline matter: it is pushed on the same connection.
    const contact = await push('contacts', contactPayload(), undefined, false, bareConnectionId);
    expect(contact.created).toBe(true);
    fake.server.requests.length = 0;
    // No contact field mapped: there is nobody to link the opportunity to.
    expect(await pushError('opportunities', { name: 'Roof repair' })).toMatchObject({
      code: 'contact_missing',
      lasting: true,
    });
    expect(await pushError('opportunities', { 'contact.email': 'a@example.com' })).toMatchObject({
      code: 'invalid_value',
      lasting: true,
    });
    expect(sent()).toEqual([]);
    // The connector refuses what the adapter cannot send: a status HighLevel has not got.
    expect(
      await pushError('opportunities', { ...opportunityPayload(), status: 'maybe' }),
    ).toMatchObject({ code: 'invalid_input', lasting: true });
    expect(
      await pushError('opportunities', { ...opportunityPayload(), monetaryValue: 'lots' }),
    ).toMatchObject({ code: 'invalid_value', lasting: true });
    await expectNoToken(contact, bareConnectionId);
  });

  it('GoHighLevel: recovering a lost opportunity push adopts the one made instead of creating another', async () => {
    // The first push went through at HighLevel, but its answer never reached us.
    const lost = await push('opportunities', opportunityPayload());
    expect(lost.created).toBe(true);
    const [contactId] = [...fake.objects(G, 'contacts').keys()];
    fake.server.requests.length = 0;

    const recovered = await push(
      'opportunities',
      { ...opportunityPayload(), monetaryValue: 1500 },
      undefined,
      true,
    );
    expect(recovered).toEqual({ externalId: lost.externalId, created: false });
    expect(sent()).toEqual([
      ['POST', '/contacts/upsert'],
      ['GET', '/opportunities/search'],
      ['PUT', `/opportunities/${lost.externalId}`],
    ]);
    expect(fake.requestsTo(G, /^\/opportunities\/search$/)[0]?.query).toEqual({
      location_id: LOCATION,
      contact_id: contactId,
      pipeline_id: 'pipe_1',
      status: 'open',
    });
    expect(fake.requestsTo(G, /^\/opportunities\/search$/)[0]?.body).toBe('');
    expect(fake.requestsTo(G, /^\/opportunities\/$/)).toHaveLength(0);
    expect(fake.objects(G, 'opportunities').size).toBe(1);
    expect(fake.objects(G, 'contacts').size).toBe(1);
    expect(fake.objects(G, 'opportunities').get(lost.externalId)).toMatchObject({
      monetaryValue: 1500,
    });

    // Two open opportunities of the contact: none is adopted, the push creates its own.
    fake.reset();
    const contact = seedContact({ email: 'pat.lee@example.com' });
    seedOpportunity(contact);
    seedOpportunity(contact);
    const ambiguous = await push('opportunities', opportunityPayload(), undefined, true);
    expect(ambiguous.created).toBe(true);
    expect(sent()).toEqual([
      ['POST', '/contacts/upsert'],
      ['GET', '/opportunities/search'],
      ['POST', '/opportunities/'],
    ]);
    expect(fake.objects(G, 'opportunities').size).toBe(3);

    // A won opportunity, or one of another pipeline, is not adopted.
    fake.reset();
    const other = seedContact({ email: 'pat.lee@example.com' });
    seedOpportunity(other, { status: 'won' });
    seedOpportunity(other, { pipelineId: 'pipe_2' });
    const none = await push('opportunities', opportunityPayload(), undefined, true);
    expect(none.created).toBe(true);
    expect(fake.objects(G, 'opportunities').size).toBe(3);
    await expectNoToken([lost, recovered, ambiguous, none]);
  });

  it('GoHighLevel: a first push for a contact with an open opportunity creates its own', async () => {
    const contact = seedContact({ email: 'pat.lee@example.com' });
    const other = seedOpportunity(contact);
    const result = await push('opportunities', opportunityPayload());
    expect(result.created).toBe(true);
    expect(result.externalId).not.toBe(other);
    // Never a search on a first push.
    expect(sent()).toEqual([
      ['POST', '/contacts/upsert'],
      ['POST', '/opportunities/'],
    ]);
    expect(fake.objects(G, 'opportunities').size).toBe(2);
    expect(fake.objects(G, 'contacts').size).toBe(1);
    expect(bodies()[1]).toMatchObject({ contactId: contact });
    await expectNoToken(result);
  });

  it('GoHighLevel: recovering never adopts a closed opportunity, even when HighLevel ignores the status filter', async () => {
    const contact = seedContact({ email: 'pat.lee@example.com' });
    const search = /^\/opportunities\/search$/;
    // HighLevel answers with a won opportunity despite `status=open`: it is not adopted.
    fake.failNext(G, search, {
      status: 200,
      body: { opportunities: [{ id: 'opp_won', status: 'won' }], meta: { total: 1 } },
    });
    const created = await push('opportunities', opportunityPayload(), undefined, true);
    expect(created.created).toBe(true);
    expect(created.externalId).not.toBe('opp_won');
    expect(sent()).toEqual([
      ['POST', '/contacts/upsert'],
      ['GET', '/opportunities/search'],
      ['POST', '/opportunities/'],
    ]);

    // One open and one lost: the open one is the only candidate and is adopted.
    fake.server.requests.length = 0;
    const open = seedOpportunity(contact);
    fake.failNext(G, search, {
      status: 200,
      body: {
        opportunities: [
          { id: 'opp_lost', status: 'lost' },
          { id: open, status: 'open' },
        ],
        meta: { total: 2 },
      },
    });
    const adopted = await push('opportunities', opportunityPayload(), undefined, true);
    expect(adopted).toEqual({ externalId: open, created: false });
    expect(sent()).toEqual([
      ['POST', '/contacts/upsert'],
      ['GET', '/opportunities/search'],
      ['PUT', `/opportunities/${open}`],
    ]);
    await expectNoToken([created, adopted]);
  });

  it("GoHighLevel: the longest opportunity push makes exactly the object's maxCalls calls", async () => {
    // The contact upsert, a known id HighLevel lost, the recovery search that finds nothing, the create.
    const result = await push(
      'opportunities',
      opportunityPayload(),
      { externalId: 'opp_gone' },
      true,
    );
    expect(result.created).toBe(true);
    const calls = sent();
    expect(calls).toEqual([
      ['POST', '/contacts/upsert'],
      ['PUT', '/opportunities/opp_gone'],
      ['GET', '/opportunities/search'],
      ['POST', '/opportunities/'],
    ]);
    expect(calls).toHaveLength(
      adapter.objects.find((o) => o.key === 'opportunities')?.maxCalls ?? 0,
    );
    await expectNoToken(result);
  });

  it('GoHighLevel: maxCalls × policy.timeoutMs ≤ 15000 for every operation of both objects', () => {
    const view = { host: GOHIGHLEVEL_HOST, settings: SETTINGS };
    const contactOps: Record<string, Body> = {
      upsert_contact: { fields: { email: 'pat@example.com' } },
      create_contact: { fields: { firstName: 'Pat' } },
      update_contact: { id: 'ghl_1', fields: { email: 'pat@example.com' } },
    };
    const inputs: Record<string, Record<string, Body>> = {
      contacts: contactOps,
      // An opportunity's push makes contact calls too: every operation counts for it.
      opportunities: {
        ...contactOps,
        create_opportunity: { contactId: 'ghl_1', name: 'Roof' },
        update_opportunity: { id: 'opp_1', name: 'Roof' },
        search_opportunities: { contactId: 'ghl_1' },
      },
    };
    for (const object of adapter.objects) {
      const ops = inputs[object.key];
      if (ops === undefined) throw new Error(`no operations listed for ${object.key}`);
      for (const [key, input] of Object.entries(ops)) {
        const op = gohighlevel.operations.find((o) => o.key === key);
        const timeoutMs = op?.build(view, input as never).policy?.timeoutMs;
        expect(timeoutMs, key).toBeGreaterThan(0);
        expect(object.maxCalls * (timeoutMs ?? Number.POSITIVE_INFINITY), key).toBeLessThanOrEqual(
          15_000,
        );
      }
    }
    // The location call is made alone.
    const location = gohighlevel.operations.find((o) => o.key === 'location');
    expect(location?.build(view, {}).policy?.timeoutMs).toBeLessThanOrEqual(15_000);
    expect(sent()).toEqual([]);
  });

  it('GoHighLevel: ids are encoded and checked, the token is only a placeholder, and a refused input sends nothing', async () => {
    const view = { host: GOHIGHLEVEL_HOST, settings: SETTINGS };
    const op = (key: string) => gohighlevel.operations.find((o) => o.key === key);
    const update = op('update_opportunity')?.build(view, { id: 'opp_123', name: 'Roof' });
    expect(update?.method).toBe('PUT');
    expect(update?.url).toBe('https://services.leadconnectorhq.com/opportunities/opp_123');
    expect(update?.headers?.authorization).toBe('Bearer {{secret:token}}');
    expect(update?.headers?.version).toBe('v3');
    expect(JSON.stringify(update)).not.toContain(TOKEN);
    const search = op('search_opportunities')?.build(view, { contactId: 'ghl_1' });
    expect(search?.url).toBe(
      'https://services.leadconnectorhq.com/opportunities/search?location_id=loc_123&contact_id=ghl_1&pipeline_id=pipe_1&status=open',
    );
    expect(op('location')?.build(view, {}).url).toBe(
      'https://services.leadconnectorhq.com/locations/loc_123',
    );
    const conn = await connect();
    const refused: [string, Body][] = [
      ['update_contact', { id: '../1', fields: {} }],
      ['update_contact', { id: '12/34', fields: {} }],
      ['update_opportunity', { id: '%2e%2e', name: 'x' }],
      ['update_opportunity', { id: 'opp_1', status: 'maybe' }],
      ['update_opportunity', { id: 'opp_1', monetaryValue: 'x' }],
      ['create_opportunity', { contactId: 'ghl_1' }],
      ['create_opportunity', { contactId: '../', name: 'x' }],
      ['search_opportunities', { contactId: 'a/b' }],
      ['upsert_contact', { fields: ['email'] }],
      ['upsert_contact', { fields: { email: { nested: true } } }],
      ['upsert_contact', { fields: { 'customField.Bad-Key': 'x' } }],
      ['create_contact', {}],
    ];
    for (const [operation, input] of refused) {
      expect(await conn.call(operation, input as never), operation).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    // A connection without pipeline settings cannot build an opportunity call.
    const bare = await connect('integrations', `k-${tag()}`, bareConnectionId);
    expect(await bare.call('create_opportunity', { contactId: 'ghl_1', name: 'x' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
    expect(
      await pushError('contacts', { email: 'pat@example.com' }, { externalId: 'x/../1' }),
    ).toMatchObject({ code: 'invalid_input', lasting: true });
    expect(await pushError('leads', { email: 'pat@example.com' })).toMatchObject({
      code: 'unknown_object',
      lasting: true,
    });
    expect(sent()).toEqual([]);
    await expectNoToken(update);
  });
});

// ---------- Housecall Pro ----------

describe('Housecall Pro', () => {
  const KEY = 'hcp-key-planted-0123456789';
  const VENDOR_TEXT = 'Customer pat.lee@example.com is not valid here';
  const FEATURES = ['integrations.housecall_pro'];
  const H = HOUSECALL_PRO_FAKE_HOST;
  let connectionId: string;
  let adapter: IntegrationAdapter;

  const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const F = {
    name: id(1),
    email: id(2),
    phone: id(3),
    street: id(4),
    zip: id(5),
    source: id(6),
    tags: id(7),
    note: id(8),
  };
  const type: RecordTypeDef = {
    id: id(100),
    key: 'lead',
    storage: 'json',
    fields: [
      { id: F.name, key: 'name', type: 'text' },
      { id: F.email, key: 'email', type: 'email' },
      { id: F.phone, key: 'phone', type: 'phone' },
      { id: F.street, key: 'street', type: 'text' },
      { id: F.zip, key: 'zip', type: 'text' },
      { id: F.source, key: 'source', type: 'text' },
      { id: F.tags, key: 'tags', type: 'text' },
      { id: F.note, key: 'note', type: 'text' },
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
  const CUSTOMER_MAPPING: MappingEntry[] = [
    { source: F.name, target: 'first_name', transform: 'first_name' },
    { source: F.name, target: 'last_name', transform: 'last_name' },
    { source: F.email, target: 'email', transform: 'email' },
    { source: F.phone, target: 'mobile_number', transform: 'phone_e164', country: 'US' },
    { source: F.street, target: 'street' },
    { source: F.zip, target: 'zip' },
  ];
  /** A lead with its customer's fields under `customer.`. */
  const LEAD_MAPPING: MappingEntry[] = [
    { source: F.source, target: 'lead_source' },
    { source: F.tags, target: 'tags' },
    { source: F.note, target: 'note' },
    { source: F.name, target: 'customer.first_name', transform: 'first_name' },
    { source: F.name, target: 'customer.last_name', transform: 'last_name' },
    { source: F.email, target: 'customer.email', transform: 'email' },
    { source: F.phone, target: 'customer.mobile_number', transform: 'phone_e164', country: 'US' },
    { source: F.street, target: 'customer.street' },
    { source: F.zip, target: 'customer.zip' },
  ];
  const VALUES = {
    [F.name]: 'Pat Lee',
    [F.email]: 'Pat.Lee@Example.com',
    [F.phone]: '(512) 555-0199',
    [F.street]: '1200 Elm St, Austin, TX 78704',
    [F.zip]: '78704',
    [F.source]: 'AI assistant',
    [F.tags]: 'ai-assistant, hot',
    [F.note]: 'Roof leak after the storm',
  };
  const customerPayload = (): PushPayload =>
    applyMapping(type, row(VALUES), CUSTOMER_MAPPING).fields;
  const leadPayload = (values: RecordRow['values'] = VALUES): PushPayload =>
    applyMapping(type, row(values), LEAD_MAPPING).fields;

  beforeAll(async () => {
    const found = getAdapter('housecall_pro');
    if (found === undefined) throw new Error('housecall_pro adapter missing');
    adapter = found;
    connectionId = await addConnection(db, actor, {
      connector: 'housecall_pro',
      secrets: { apiKey: KEY },
    });
  }, 60_000);

  const connect = (source: 'integrations' | 'test' = 'integrations', key = `k-${tag()}`) =>
    adapterConnection(db, actor, {
      connectionId,
      features: FEATURES,
      source,
      idempotencyKey: key,
    });

  const push = async (
    object: string,
    payload: PushPayload,
    known?: { externalId: string },
    recovering = false,
  ) =>
    adapter.push(await connect('integrations', `k-${tag()}`), object, payload, 'key', known, {
      recovering,
    });

  const pushError = async (
    object: string,
    payload: PushPayload,
    known?: { externalId: string },
    recovering = false,
  ): Promise<IntegrationError> => {
    try {
      await push(object, payload, known, recovering);
    } catch (error) {
      if (error instanceof IntegrationError) return error;
      throw error;
    }
    throw new Error('the push did not fail');
  };

  /** The requests the fake received, each with the `Token` header the gate filled in. */
  function sent(): [string, string][] {
    const requests = fake.requestsTo(H);
    for (const req of requests) {
      expect(req.headers.authorization).toBe(`Token ${KEY}`);
      expect(req.headers.host).toBe(HOUSECALL_PRO_HOST);
    }
    return requests.map((r) => [r.method, r.path]);
  }

  const bodies = (): (Body | null)[] => fake.requestsTo(H).map(bodyOf);

  async function expectNoKey(result: unknown): Promise<void> {
    expect(JSON.stringify(result ?? null)).not.toContain(KEY);
    const rows = await callRowsText(connectionId);
    expect(rows).not.toContain(KEY);
    expect(rows).not.toContain('hcp-key-planted');
  }

  const seedCustomer = (body: Body) => fake.seedExisting(H, 'customers', { ...body }, 'cus_');
  const seedLead = (customerId: string, over: Body = {}) =>
    fake.seedExisting(
      H,
      'leads',
      {
        customer_id: customerId,
        lead_source: 'AI assistant',
        status: 'open',
        created_at: new Date().toISOString(),
        ...over,
      },
      'lea_',
    );

  const CUSTOMER_BODY = {
    first_name: 'Pat',
    last_name: 'Lee',
    email: 'pat.lee@example.com',
    mobile_number: '+15125550199',
    addresses: [{ street: '1200 Elm St, Austin, TX 78704', zip: '78704' }],
    notifications_enabled: false,
  };

  it('Housecall Pro: the connector and the adapter are registered with their host, key, no settings and objects', () => {
    expect(getConnector('housecall_pro')).toBe(housecallPro);
    expect(housecallPro.feature).toBe('integrations.housecall_pro');
    expect(housecallPro.hosts).toEqual({ fixed: ['api.housecallpro.com'] });
    expect(policyFor(housecallPro, {})).toEqual({ hosts: ['api.housecallpro.com'], ports: [443] });
    expect(housecallPro.secrets.map((s) => s.name)).toEqual(['apiKey']);
    expect(housecallPro.settings).toEqual([]);
    expect(settingIssues(housecallPro, {})).toEqual([]);
    expect(housecallPro.operations.map((o) => o.key)).toEqual([
      'search_customers',
      'create_customer',
      'update_customer',
      'create_lead',
      'search_leads',
      'company',
    ]);
    expect(housecallPro.test?.operation).toBe('company');
    expect(adapter.connector).toBe('housecall_pro');
    expect(adapterForConnector('housecall_pro')).toBe(adapter);
    expect(adapter.objects.map((o) => [o.key, o.match, o.maxCalls])).toEqual([
      ['customers', 'email_or_phone', 4],
      ['leads', 'external_id', 5],
    ]);
    expect(adapter.objects[1]?.parent).toEqual({ prefix: 'customer', object: 'customers' });
    for (const object of adapter.objects) {
      expect(object.labelKey).toMatch(/^connectors:housecall_pro\.objects\./);
      for (const f of object.fields) {
        expect(f.labelKey).toMatch(/^connectors:housecall_pro\.objects\./);
      }
    }
    const hidden = () => false;
    expect(
      mappingIssues({ type, adapter, object: 'customers', hidden, mapping: CUSTOMER_MAPPING }),
    ).toEqual([]);
    expect(
      mappingIssues({ type, adapter, object: 'leads', hidden, mapping: LEAD_MAPPING }),
    ).toEqual([]);
    expect(
      mappingIssues({
        type,
        adapter,
        object: 'leads',
        hidden,
        mapping: [
          { source: F.street, target: 'customer.notAField' },
          { source: F.street, target: 'street' },
        ],
      }),
    ).toEqual([
      { path: '0.target', code: 'unknown_target' },
      { path: '1.target', code: 'unknown_target' },
    ]);
    expect(sent()).toEqual([]);
  });

  it('Housecall Pro: creates a customer (no notifications) and a lead, searched first by email then phone', async () => {
    const key = `k-${tag()}`;
    const result = await adapter.push(
      await connect('integrations', key),
      'leads',
      leadPayload(),
      key,
    );
    expect(result).toEqual({ externalId: expect.stringMatching(/^lea_\d+$/), created: true });
    expect(sent()).toEqual([
      ['GET', '/customers'],
      ['GET', '/customers'],
      ['POST', '/customers'],
      ['POST', '/leads'],
    ]);
    const requests = fake.requestsTo(H);
    // The query values are encoded and `q` carries the exact address.
    expect(requests[0]?.url).toBe('/customers?q=pat.lee%40example.com&page_size=10');
    expect(requests[0]?.query).toEqual({ q: 'pat.lee@example.com', page_size: '10' });
    expect(requests[1]?.url).toBe('/customers?q=%2B15125550199&page_size=10');
    expect(requests[1]?.query.q).toBe('+15125550199');
    expect(requests[2]?.headers['content-type']).toBe('application/json');
    expect(requests[2]?.headers['idempotency-key']).toBe(key);
    expect(bodies()[2]).toEqual(CUSTOMER_BODY);
    const [customerId, customer] = [...fake.objects(H, 'customers').entries()][0] ?? [];
    expect(customerId).toMatch(/^cus_\d+$/);
    const addressId = ((customer?.addresses ?? []) as { id: string }[])[0]?.id;
    expect(addressId).toMatch(/^adr_\d+$/);
    expect(bodies()[3]).toEqual({
      customer_id: customerId,
      address_id: addressId,
      lead_source: 'AI assistant',
      tags: ['ai-assistant', 'hot'],
      note: 'Roof leak after the storm',
    });
    expect(fake.objects(H, 'customers').size).toBe(1);
    expect(fake.objects(H, 'leads').size).toBe(1);
    await expectNoKey(result);
  });

  it('Housecall Pro: finds the customer by email, updates it later, and reports a refused key as lasting', async () => {
    const existing = seedCustomer({ email: 'pat.lee@example.com', first_name: 'Pat' });
    const first = await push('leads', leadPayload());
    expect(first.created).toBe(true);
    // The customer was found by the first search and updated, never created again.
    expect(sent()).toEqual([
      ['GET', '/customers'],
      ['PUT', `/customers/${existing}`],
      ['POST', '/leads'],
    ]);
    // An update takes no addresses and no notification flag, as the source.
    expect(bodies()[1]).toEqual({
      first_name: 'Pat',
      last_name: 'Lee',
      email: 'pat.lee@example.com',
      mobile_number: '+15125550199',
    });
    expect(bodies()[2]).toMatchObject({ customer_id: existing });
    expect(fake.objects(H, 'customers').size).toBe(1);

    // A later push of the lead updates the customer and leaves the lead as it is.
    fake.server.requests.length = 0;
    const later = await push('leads', leadPayload({ ...VALUES, [F.name]: 'Pat Lee-Park' }), {
      externalId: first.externalId,
    });
    expect(later).toEqual({ externalId: first.externalId, created: false });
    expect(sent()).toEqual([
      ['GET', '/customers'],
      ['PUT', `/customers/${existing}`],
    ]);
    expect(fake.objects(H, 'leads').size).toBe(1);
    expect(fake.objects(H, 'customers').get(existing)).toMatchObject({ last_name: 'Lee-Park' });

    // A key Housecall Pro refuses is the lasting 401, with no vendor text.
    fake.failNext(H, /^\/customers$/, { status: 401, body: { error: { message: VENDOR_TEXT } } });
    const refused = await pushError('leads', leadPayload());
    expect(refused).toMatchObject({ code: 'http_401', lasting: true, retryAfterSeconds: null });
    expect(refused.message).not.toContain(VENDOR_TEXT);
    await expectNoKey([first, later, refused.message]);
  });

  it('Housecall Pro: never reuses a customer the loose search found for another email or number', async () => {
    // `q` also matches names and addresses: a "Pat Lee" with other details is someone else.
    const other = seedCustomer({
      first_name: 'Pat',
      last_name: 'Lee',
      email: 'pat.lee@example.org',
      mobile_number: '5125550100',
    });
    const loose = { id: 'cus_other', email: 'pat.lee@example.org', mobile_number: '5125550100' };
    // The email search and the phone search both answer a customer of other details.
    fake.failNext(H, /^\/customers$/, { status: 200, body: { customers: [loose] } }, 'GET');
    fake.failNext(H, /^\/customers$/, { status: 200, body: { customers: [loose] } }, 'GET');
    const result = await push('customers', customerPayload());
    expect(result.created).toBe(true);
    expect(result.externalId).not.toBe('cus_other');
    expect(result.externalId).not.toBe(other);
    expect(sent()).toEqual([
      ['GET', '/customers'],
      ['GET', '/customers'],
      ['POST', '/customers'],
    ]);
    expect(fake.requestsTo(H, /^\/customers\/[^/]+$/)).toHaveLength(0);
    // A hit that names no email and no number is never reused either.
    fake.server.requests.length = 0;
    fake.failNext(H, /^\/customers$/, { status: 200, body: { customers: [{ id: 'cus_bare' }] } });
    fake.failNext(H, /^\/customers$/, { status: 200, body: { customers: [{ id: 'cus_bare' }] } });
    const bare = await push('customers', customerPayload());
    expect(bare.created).toBe(true);
    expect(fake.requestsTo(H, /^\/customers\/[^/]+$/)).toHaveLength(0);

    // The same customer found by another number: the exact number is reused.
    fake.reset();
    const same = seedCustomer({ email: 'someone@example.net', home_number: '+15125550199' });
    const found = await push('customers', customerPayload());
    expect(found).toEqual({ externalId: same, created: false });
    expect(sent()).toEqual([
      ['GET', '/customers'],
      ['GET', '/customers'],
      ['PUT', `/customers/${same}`],
    ]);
    await expectNoKey([result, bare, found]);
  });

  it('Housecall Pro: a customer is created, updated by its known id, and a known id answered 404 falls back to the search', async () => {
    const first = await push('customers', customerPayload());
    expect(first).toEqual({ externalId: expect.stringMatching(/^cus_\d+$/), created: true });
    expect(bodies()[2]).toEqual(CUSTOMER_BODY);
    fake.server.requests.length = 0;
    const second = await push(
      'customers',
      { ...customerPayload(), last_name: 'Lee-Park' },
      { externalId: first.externalId },
    );
    expect(second).toEqual({ externalId: first.externalId, created: false });
    expect(sent()).toEqual([['PUT', `/customers/${first.externalId}`]]);
    // The update leaves the addresses and the notification flag out.
    expect(bodies()).toEqual([
      {
        first_name: 'Pat',
        last_name: 'Lee-Park',
        email: 'pat.lee@example.com',
        mobile_number: '+15125550199',
      },
    ]);

    // Deleted in Housecall Pro: the search finds the exact customer of the same email and updates it.
    fake.reset();
    const gone = await push('customers', customerPayload(), { externalId: 'cus_gone' });
    expect(gone.created).toBe(true);
    expect(sent()).toEqual([
      ['PUT', '/customers/cus_gone'],
      ['GET', '/customers'],
      ['GET', '/customers'],
      ['POST', '/customers'],
    ]);
    // The longest customer push: the object's maxCalls.
    expect(sent()).toHaveLength(adapter.objects.find((o) => o.key === 'customers')?.maxCalls ?? 0);
    await expectNoKey([first, second, gone]);
  });

  it("Housecall Pro: maps Housecall Pro's failures to lasting or passing codes, never its text", async () => {
    const payload = { email: 'pat.lee@example.com' };
    const search = /^\/customers$/;
    fake.failNext(H, search, {
      status: 429,
      body: { error: { message: 'Too many requests' } },
      retryAfter: 10,
    });
    expect(await pushError('customers', payload)).toMatchObject({
      code: 'http_429',
      lasting: false,
      retryAfterSeconds: 10,
    });
    const lasting: [number, unknown][] = [
      [401, { error: { message: VENDOR_TEXT } }],
      [403, { error: { message: VENDOR_TEXT } }],
      [404, { error: { message: VENDOR_TEXT } }],
      [422, { error: { message: VENDOR_TEXT } }],
    ];
    for (const [status, body] of lasting) {
      fake.failNext(H, search, { status, body });
      const error = await pushError('customers', payload);
      expect(error).toMatchObject({
        code: `http_${status}`,
        lasting: true,
        retryAfterSeconds: null,
      });
      expect(error.message).not.toContain(VENDOR_TEXT);
    }
    fake.failNext(H, search, { status: 503, body: null, retryAfter: 30 });
    expect(await pushError('customers', payload)).toMatchObject({
      code: 'http_503',
      lasting: false,
      retryAfterSeconds: 30,
    });
    fake.failNext(H, search, { status: 500, body: { error: { message: VENDOR_TEXT } } });
    expect(await pushError('customers', payload)).toMatchObject({
      code: 'http_500',
      lasting: false,
    });
    // A refusal of the lead create after the customer was made is the failure; the customer stays.
    fake.failNext(
      H,
      /^\/leads$/,
      { status: 422, body: { error: { message: VENDOR_TEXT } } },
      'POST',
    );
    const refused = await pushError('leads', leadPayload());
    expect(refused).toMatchObject({ code: 'http_422', lasting: true });
    expect(sent().slice(-2)).toEqual([
      ['POST', '/customers'],
      ['POST', '/leads'],
    ]);
    expect(fake.objects(H, 'leads').size).toBe(0);
    // An unreachable vendor is the passing `connect_failed`, for a push and for the test call.
    fake.setOffline(true);
    const before = fake.requestsTo(H).length;
    expect(await pushError('customers', payload)).toMatchObject({
      code: 'connect_failed',
      lasting: false,
    });
    const conn = await connect('test');
    expect(await conn.call('company', {})).toMatchObject({ ok: false, code: 'connect_failed' });
    expect(fake.requestsTo(H)).toHaveLength(before);
    fake.setOffline(false);
    await expectNoKey(refused);
  });

  it('Housecall Pro: tests the connection with the company call', async () => {
    const test = housecallPro.test;
    if (test === undefined) throw new Error('housecall_pro has no test');
    const conn = await connect('test');
    const result = await conn.call(test.operation, test.input);
    expect(result).toMatchObject({ ok: true, status: 200, output: { id: 'cmp_1' } });
    expect(JSON.stringify(result)).not.toContain('Summit Roofing');
    expect(test.ok?.(200)).toBe(true);
    expect(test.ok?.(401)).toBe(false);
    expect(sent()).toEqual([['GET', '/company']]);
    expect(fake.requestsTo(H)[0]?.body).toBe('');
    const rows = await db.read((tx) =>
      tx.query<{ source: string; path: string; status: number }>(
        `select source, path, status from tenant.connector_calls
          where connection_id = $1::uuid and path = '/company'`,
        [connectionId],
      ),
    );
    expect(rows).toContainEqual({ source: 'test', path: '/company', status: 200 });
    // A key Housecall Pro refuses fails the test with the lasting 401.
    fake.failNext(H, /^\/company$/, { status: 401, body: { error: { message: VENDOR_TEXT } } });
    expect(await conn.call('company', {})).toMatchObject({ ok: false, code: 'http_401' });
    await expectNoKey(result);
  });

  it('Housecall Pro: recovering a lost push adopts the open lead made instead of creating another', async () => {
    // The first push went through at Housecall Pro, but its answer never reached us.
    const lost = await push('leads', leadPayload());
    expect(lost.created).toBe(true);
    const [customerId] = [...fake.objects(H, 'customers').keys()];
    fake.server.requests.length = 0;

    const recovered = await push('leads', leadPayload(), undefined, true);
    expect(recovered).toEqual({ externalId: lost.externalId, created: false });
    expect(sent()).toEqual([
      ['GET', '/customers'],
      ['PUT', `/customers/${customerId}`],
      ['GET', '/leads'],
    ]);
    expect(fake.requestsTo(H, /^\/leads$/)[0]?.query).toEqual({
      customer_id: customerId,
      sort_by: 'created_at',
      sort_direction: 'desc',
    });
    expect(fake.requestsTo(H, /^\/leads$/)[0]?.body).toBe('');
    expect(fake.objects(H, 'leads').size).toBe(1);
    expect(fake.objects(H, 'customers').size).toBe(1);

    // Several open leads: the newest is adopted.
    fake.reset();
    const customer = seedCustomer({ email: 'pat.lee@example.com' });
    seedLead(customer, { created_at: new Date(Date.now() - 3_600_000).toISOString() });
    const newest = seedLead(customer, { created_at: new Date(Date.now() - 60_000).toISOString() });
    seedLead(customer, { created_at: new Date(Date.now() - 7_200_000).toISOString() });
    const adopted = await push('leads', leadPayload(), undefined, true);
    expect(adopted).toEqual({ externalId: newest, created: false });
    expect(fake.objects(H, 'leads').size).toBe(3);

    // A closed lead, or one made before the window, is not adopted: a new one is created.
    fake.reset();
    const other = seedCustomer({ email: 'pat.lee@example.com' });
    seedLead(other, { status: 'won' });
    seedLead(other, { created_at: new Date(Date.now() - 25 * 3_600_000).toISOString() });
    const fresh = await push('leads', leadPayload(), undefined, true);
    expect(fresh.created).toBe(true);
    expect(fake.objects(H, 'leads').size).toBe(3);
    // A lead whose answer names no time cannot be placed in the window: not adopted.
    fake.reset();
    const undated = seedCustomer({ email: 'pat.lee@example.com' });
    const dateless = seedLead(undated, { created_at: undefined });
    const notAdopted = await push('leads', leadPayload(), undefined, true);
    expect(notAdopted.created).toBe(true);
    expect(notAdopted.externalId).not.toBe(dateless);
    expect(fake.requestsTo(H, /^\/leads$/).map((r) => r.method)).toEqual(['GET', 'POST']);
    expect(fake.objects(H, 'leads').size).toBe(2);
    // A lead of another customer is never adopted.
    fake.reset();
    seedLead('cus_someone_else');
    const alone = await push('leads', leadPayload(), undefined, true);
    expect(alone.created).toBe(true);
    // A customer this attempt just created had no lead before: no search.
    expect(fake.requestsTo(H, /^\/leads$/).map((r) => r.method)).toEqual(['POST']);
    await expectNoKey([lost, recovered, adopted, fresh, notAdopted, alone]);
  });

  it('Housecall Pro: a first push for a customer with an open lead creates its own', async () => {
    const customer = seedCustomer({ email: 'pat.lee@example.com' });
    const other = seedLead(customer);
    const result = await push('leads', leadPayload());
    expect(result.created).toBe(true);
    expect(result.externalId).not.toBe(other);
    // Never a search of the leads on a first push.
    expect(sent()).toEqual([
      ['GET', '/customers'],
      ['PUT', `/customers/${customer}`],
      ['POST', '/leads'],
    ]);
    expect(fake.objects(H, 'leads').size).toBe(2);
    expect(fake.objects(H, 'customers').size).toBe(1);
    expect(bodies()[2]).toMatchObject({ customer_id: customer });
    await expectNoKey(result);
  });

  it("Housecall Pro: the longest lead push makes exactly the object's maxCalls calls", async () => {
    // The email search misses, the phone search finds the customer, its update, the recovery
    // search that finds nothing and the create.
    const customer = seedCustomer({ email: 'old@example.net', mobile_number: '+15125550199' });
    const result = await push('leads', leadPayload(), undefined, true);
    expect(result.created).toBe(true);
    const calls = sent();
    expect(calls).toEqual([
      ['GET', '/customers'],
      ['GET', '/customers'],
      ['PUT', `/customers/${customer}`],
      ['GET', '/leads'],
      ['POST', '/leads'],
    ]);
    expect(calls).toHaveLength(adapter.objects.find((o) => o.key === 'leads')?.maxCalls ?? 0);
    await expectNoKey(result);
  });

  it('Housecall Pro: maxCalls × policy.timeoutMs ≤ 15000 for every operation of both objects', () => {
    const view = { host: HOUSECALL_PRO_HOST, settings: {} };
    const customerOps: Record<string, Body> = {
      search_customers: { value: 'pat@example.com' },
      create_customer: { fields: { email: 'pat@example.com' } },
      update_customer: { id: 'cus_1', fields: { email: 'pat@example.com' } },
    };
    const inputs: Record<string, Record<string, Body>> = {
      customers: customerOps,
      // A lead's push makes customer calls too: every operation counts for it.
      leads: {
        ...customerOps,
        create_lead: { customerId: 'cus_1' },
        search_leads: { customerId: 'cus_1' },
      },
    };
    for (const object of adapter.objects) {
      const ops = inputs[object.key];
      if (ops === undefined) throw new Error(`no operations listed for ${object.key}`);
      for (const [key, input] of Object.entries(ops)) {
        const op = housecallPro.operations.find((o) => o.key === key);
        const timeoutMs = op?.build(view, input as never).policy?.timeoutMs;
        expect(timeoutMs, key).toBeGreaterThan(0);
        expect(object.maxCalls * (timeoutMs ?? Number.POSITIVE_INFINITY), key).toBeLessThanOrEqual(
          15_000,
        );
      }
    }
    // The company call is made alone.
    const company = housecallPro.operations.find((o) => o.key === 'company');
    expect(company?.build(view, {}).policy?.timeoutMs).toBeLessThanOrEqual(15_000);
    expect(sent()).toEqual([]);
  });

  it('Housecall Pro: ids and query values are encoded, the key is only a placeholder, and a refused input sends nothing', async () => {
    const view = { host: HOUSECALL_PRO_HOST, settings: {} };
    const op = (key: string) => housecallPro.operations.find((o) => o.key === key);
    const update = op('update_customer')?.build(view, { id: 'cus_123', fields: { city: 'x' } });
    expect(update?.method).toBe('PUT');
    expect(update?.url).toBe('https://api.housecallpro.com/customers/cus_123');
    expect(update?.headers?.authorization).toBe('Token {{secret:apiKey}}');
    expect(JSON.stringify(update)).not.toContain(KEY);
    const search = op('search_customers')?.build(view, { value: 'a b&c=d@e.f' });
    expect(search?.url).toBe(
      'https://api.housecallpro.com/customers?q=a%20b%26c%3Dd%40e.f&page_size=10',
    );
    expect(op('search_leads')?.build(view, { customerId: 'cus_1' }).url).toBe(
      'https://api.housecallpro.com/leads?customer_id=cus_1&sort_by=created_at&sort_direction=desc',
    );
    expect(op('company')?.build(view, {}).url).toBe('https://api.housecallpro.com/company');
    const create = op('create_lead')?.build(view, {
      customerId: 'cus_1',
      tags: ' a , ,b',
      note: 'n',
    });
    expect(JSON.parse(String(create?.body))).toEqual({
      customer_id: 'cus_1',
      tags: ['a', 'b'],
      note: 'n',
    });
    const conn = await connect();
    const refused: [string, Body][] = [
      ['update_customer', { id: '../1', fields: {} }],
      ['update_customer', { id: '12/34', fields: {} }],
      ['update_customer', { id: '%2e%2e', fields: {} }],
      ['update_customer', { id: 'cus_1', fields: ['email'] }],
      ['create_customer', { fields: { email: { nested: true } } }],
      ['create_customer', {}],
      ['search_customers', { value: '  ' }],
      ['search_customers', {}],
      ['create_lead', {}],
      ['create_lead', { customerId: '../' }],
      ['create_lead', { customerId: 'cus_1', addressId: 'a/b' }],
      ['create_lead', { customerId: 'cus_1', tags: 5 }],
      ['search_leads', { customerId: 'a/b' }],
    ];
    for (const [operation, input] of refused) {
      expect(await conn.call(operation, input as never), operation).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    expect(
      await pushError('customers', { email: 'pat@example.com' }, { externalId: 'x/../1' }),
    ).toMatchObject({ code: 'invalid_input', lasting: true });
    // A lead with no mapped customer field has nobody to link; an unknown object is refused.
    expect(await pushError('leads', { lead_source: 'AI assistant' })).toMatchObject({
      code: 'customer_missing',
      lasting: true,
    });
    expect(await pushError('contacts', { email: 'pat@example.com' })).toMatchObject({
      code: 'unknown_object',
      lasting: true,
    });
    expect(sent()).toEqual([]);
    await expectNoKey(update);
  });

  it('Housecall Pro: a known lead without email or phone leaves its customer alone, and a customer without them is created', async () => {
    const created = await push('leads', {
      'customer.first_name': 'Pat',
      lead_source: 'AI assistant',
    });
    expect(created.created).toBe(true);
    expect(sent()).toEqual([
      ['POST', '/customers'],
      ['POST', '/leads'],
    ]);
    expect(bodies()[0]).toEqual({ first_name: 'Pat', notifications_enabled: false });
    expect(bodies()[1]).toMatchObject({ lead_source: 'AI assistant' });
    fake.server.requests.length = 0;
    const later = await push(
      'leads',
      { 'customer.first_name': 'Pat' },
      { externalId: created.externalId },
    );
    expect(later).toEqual({ externalId: created.externalId, created: false });
    expect(sent()).toEqual([]);
    expect(fake.objects(H, 'customers').size).toBe(1);
    await expectNoKey([created, later]);
  });
});
