// The calendly connector (TSCHS06) through the real gate: api.calendly.com on port 443 reaches the
// local test server through `connect`. One case per operation (method, path, headers with the
// placeholder, body, the answer read), a URI of another host refused, and `callConnector` with
// source `schedule` and a `clean` value planted in the answer, the read output and the record.
import { type Actor, commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestEgress } from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  CALENDLY_HOST,
  ConnectorInputError,
  calendly,
  callConnector,
  getConnector,
  hostOf,
  policyFor,
  sealSecrets,
} from '../../src/connectors/index.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';
import { type Harness, startHarness } from '../connectors/support.ts';

const API = 'https://api.calendly.com';
const TOKEN = 'cal-token-planted-8e41c7';
const SIGNING_KEY = 'signing-key-planted-0b93d2f1a7';
const USER = `${API}/users/AAAA-user_1`;
const ORG = `${API}/organizations/BBBB-org_2`;
const EVENT_TYPE = `${API}/event_types/CCCC-type_3`;
const HOOK_ID = 'DDDD-hook_4';
const HOOK = `${API}/webhook_subscriptions/${HOOK_ID}`;
const FEATURES = ['schedule.calendly'];
const tag = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);

let h: Harness;
/** What the server answers next (set per case). */
let answer: { status: number; body?: string; headers?: Record<string, string> };
let tenant: SeededTenant;
let db: TenantDb;
let actor: Actor;

beforeAll(async () => {
  h = await startHarness([CALENDLY_HOST], () => answer);
  setEgressForTests(
    createTestEgress({
      resolve: { [CALENDLY_HOST]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [CALENDLY_HOST]: { address: '127.0.0.1', port: h.server.port } },
    }),
  );
  const owner = `owner${tag()}@example.test`;
  tenant = await seedTenant({ subdomain: `cal${tag()}`, plan: `plan${tag()}`, users: [owner] });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
}, 60_000);
afterAll(async () => {
  setEgressForTests(null);
  await h.server.close();
});
beforeEach(() => {
  h.server.requests.length = 0;
  answer = { status: 200, body: '{}' };
});

const json = (value: unknown, status = 200) => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(value),
});
const secrets = { token: TOKEN };
const op = (key: string) => {
  const found = calendly.operations.find((o) => o.key === key);
  if (!found) throw new Error(`no operation ${key}`);
  return found;
};
const view = { host: CALENDLY_HOST, settings: {} };
const sent = () => {
  const got = h.server.requests[0];
  if (!got) throw new Error('nothing was sent');
  return got;
};

describe('calendly connector: registration', () => {
  it('is registered with its fixed host, feature key and token secret', () => {
    expect(getConnector('calendly')).toBe(calendly);
    expect(calendly.feature).toBe('schedule.calendly');
    expect(calendly.hosts).toEqual({ fixed: [CALENDLY_HOST] });
    expect(hostOf(calendly, {})).toBe(CALENDLY_HOST);
    expect(policyFor(calendly, {})).toEqual({ hosts: [CALENDLY_HOST], ports: [443] });
    expect(calendly.settings).toEqual([]);
    expect(calendly.secrets.map((s) => s.name)).toEqual(['token']);
    expect(calendly.operations.map((o) => o.key)).toEqual([
      'current_user',
      'event_types',
      'scheduling_link',
      'webhook_subscribe',
      'webhook_get',
      'webhook_delete',
    ]);
    expect(calendly.test?.operation).toBe('current_user');
  });
});

describe('calendly connector: the operations', () => {
  it('current_user reads the user, organization, scheduling page and time zone', async () => {
    answer = json({
      resource: {
        uri: USER,
        current_organization: ORG,
        scheduling_url: 'https://calendly.com/acme',
        timezone: 'Europe/Stockholm',
        name: 'ignored',
      },
    });
    expect(JSON.stringify(op('current_user').build(view, {}))).not.toContain(TOKEN);
    const res = await h.run(calendly, {}, 'current_user', {}, secrets);
    const got = sent();
    expect(got.method).toBe('GET');
    expect(got.path).toBe('/users/me');
    expect(got.headers.host).toBe(CALENDLY_HOST);
    expect(got.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(op('current_user').read(res)).toEqual({
      userUri: USER,
      organizationUri: ORG,
      schedulingUrl: 'https://calendly.com/acme',
      timezone: 'Europe/Stockholm',
    });
    expect(res.call).toEqual({ method: 'GET', host: CALENDLY_HOST, path: '/users/me' });
    expect(op('current_user').build(view, {}).headers).toEqual({
      authorization: 'Bearer {{secret:token}}',
    });
  });

  it('event_types lists the active and inactive types of a user, at most 100', async () => {
    answer = json({
      collection: [
        {
          uri: EVENT_TYPE,
          name: '30 minutes',
          duration: 30,
          scheduling_url: 'https://calendly.com/acme/30',
          active: true,
          kind: 'solo',
        },
        { uri: `${API}/event_types/EEEE`, name: 'Old', duration: 15, active: false },
        'junk',
      ],
      pagination: { count: 2 },
    });
    const res = await h.run(calendly, {}, 'event_types', { userUri: USER }, secrets);
    const got = sent();
    expect(got.method).toBe('GET');
    expect(got.path).toBe('/event_types');
    expect(got.query).toEqual({ user: USER, count: '100' });
    expect(got.url).toBe(`/event_types?user=${encodeURIComponent(USER)}&count=100`);
    expect(got.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(op('event_types').read(res)).toEqual({
      eventTypes: [
        {
          uri: EVENT_TYPE,
          name: '30 minutes',
          duration: 30,
          schedulingUrl: 'https://calendly.com/acme/30',
          active: true,
        },
        {
          uri: `${API}/event_types/EEEE`,
          name: 'Old',
          duration: 15,
          schedulingUrl: null,
          active: false,
        },
      ],
    });
    expect(res.call.path).toBe('/event_types');
  });

  it('scheduling_link posts a one-booking link for an event type and reads the booking URL', async () => {
    answer = json(
      { resource: { booking_url: 'https://calendly.com/d/abc-123/30', owner: 'x' } },
      201,
    );
    const res = await h.run(calendly, {}, 'scheduling_link', { eventTypeUri: EVENT_TYPE }, secrets);
    const got = sent();
    expect(got.method).toBe('POST');
    expect(got.path).toBe('/scheduling_links');
    expect(got.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(got.headers['content-type']).toBe('application/json');
    expect(JSON.parse(got.body)).toEqual({
      max_event_count: 1,
      owner: EVENT_TYPE,
      owner_type: 'EventType',
    });
    expect(op('scheduling_link').read(res)).toEqual({
      bookingUrl: 'https://calendly.com/d/abc-123/30',
    });
  });

  it('webhook_subscribe posts the callback, both events, user scope and the signing key', async () => {
    answer = json(
      { resource: { uri: HOOK, state: 'active', callback_url: 'https://x.example.com/h' } },
      201,
    );
    const input = {
      url: 'https://acme.example.com/api/schedule/hooks/calendly/key123',
      organizationUri: ORG,
      userUri: USER,
      signingKey: SIGNING_KEY,
    };
    const req = op('webhook_subscribe').build(view, input);
    expect(req.headers).toEqual({
      authorization: 'Bearer {{secret:token}}',
      'content-type': 'application/json',
    });
    const res = await h.run(calendly, {}, 'webhook_subscribe', input, secrets);
    const got = sent();
    expect(got.method).toBe('POST');
    expect(got.path).toBe('/webhook_subscriptions');
    expect(got.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(got.body)).toEqual({
      url: 'https://acme.example.com/api/schedule/hooks/calendly/key123',
      events: ['invitee.created', 'invitee.canceled'],
      organization: ORG,
      user: USER,
      scope: 'user',
      signing_key: SIGNING_KEY,
    });
    expect(op('webhook_subscribe').read(res)).toEqual({ uri: HOOK, state: 'active' });
  });

  it('webhook_get reads the subscription by the id of its URI', async () => {
    answer = json({
      resource: { uri: HOOK, state: 'disabled', callback_url: 'https://acme.example.com/h' },
    });
    const res = await h.run(calendly, {}, 'webhook_get', { uri: HOOK }, secrets);
    const got = sent();
    expect(got.method).toBe('GET');
    expect(got.path).toBe(`/webhook_subscriptions/${HOOK_ID}`);
    expect(got.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(op('webhook_get').read(res)).toEqual({
      uri: HOOK,
      state: 'disabled',
      callbackUrl: 'https://acme.example.com/h',
    });
  });

  it('webhook_delete deletes the subscription and reads nothing from the 204', async () => {
    answer = { status: 204 };
    const res = await h.run(calendly, {}, 'webhook_delete', { uri: HOOK }, secrets);
    const got = sent();
    expect(got.method).toBe('DELETE');
    expect(got.path).toBe(`/webhook_subscriptions/${HOOK_ID}`);
    expect(got.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(res.status).toBe(204);
    expect(op('webhook_delete').read(res)).toEqual({});
  });

  it('reads an answer that is not JSON as empty values, and the test accepts only 2xx', async () => {
    answer = { status: 200, body: 'not json' };
    const res = await h.run(calendly, {}, 'current_user', {}, secrets);
    expect(op('current_user').read(res)).toEqual({
      userUri: null,
      organizationUri: null,
      schedulingUrl: null,
      timezone: null,
    });
    expect(calendly.test?.ok?.(200)).toBe(true);
    expect(calendly.test?.ok?.(401)).toBe(false);
  });
});

describe('calendly connector: what an input cannot choose', () => {
  const full = {
    url: 'https://acme.example.com/h',
    organizationUri: ORG,
    userUri: USER,
    signingKey: SIGNING_KEY,
  };
  const cases: [string, Record<string, unknown>][] = [
    ['event_types', { userUri: USER }],
    ['scheduling_link', { eventTypeUri: EVENT_TYPE }],
    ['webhook_subscribe', full],
    ['webhook_get', { uri: HOOK }],
    ['webhook_delete', { uri: HOOK }],
  ];

  it('each case builds with a good input (control)', () => {
    for (const [key, input] of cases) {
      expect(() => op(key).build(view, input as never), key).not.toThrow();
    }
  });

  it('refuses a URI of another host, scheme, kind or shape in every URI input', () => {
    const bad = (value: string) => [
      `https://evil.example.com/users/AAAA`,
      `http://api.calendly.com/users/AAAA`,
      `https://api.calendly.com.evil.example.com/users/AAAA`,
      `https://api.calendly.com@evil.example.com/users/AAAA`,
      `https://api.calendly.com/`,
      `${value}/../x`,
      `${value}?x=1`,
      `${value}#f`,
      `${value}%2F..`,
      `${value}/`,
      `${value} `,
      `//api.calendly.com/users/AAAA`,
    ];
    const names: [string, string, Record<string, unknown>][] = [
      ['event_types', 'userUri', { userUri: USER }],
      ['scheduling_link', 'eventTypeUri', { eventTypeUri: EVENT_TYPE }],
      ['webhook_subscribe', 'organizationUri', full],
      ['webhook_subscribe', 'userUri', full],
      ['webhook_get', 'uri', { uri: HOOK }],
      ['webhook_delete', 'uri', { uri: HOOK }],
    ];
    for (const [key, name, good] of names) {
      const goodValue = String(good[name]);
      for (const value of [...bad(goodValue), '', 5, null, undefined]) {
        expect(
          () => op(key).build(view, { ...good, [name]: value } as never),
          `${key}.${name}`,
        ).toThrow(ConnectorInputError);
      }
    }
    // A URI of the right host but another kind of resource is refused too.
    expect(() => op('webhook_get').build(view, { uri: USER })).toThrow(ConnectorInputError);
    expect(() => op('event_types').build(view, { userUri: HOOK })).toThrow(ConnectorInputError);
  });

  it('a good URI is rebuilt from its id, so the request holds nothing else of the input', () => {
    const req = op('webhook_get').build(view, { uri: HOOK });
    expect(req.url).toBe(`${API}/webhook_subscriptions/${HOOK_ID}`);
    expect(req.method).toBe('GET');
    expect(req.policy).toBeUndefined();
  });

  it('webhook_subscribe refuses a callback that is not a plain https URL and a short key', () => {
    for (const url of [
      'http://acme.example.com/h',
      'ftp://acme.example.com/h',
      'https://u:p@acme.example.com/h',
      'https://acme.example.com/h#frag',
      'not a url',
      '',
      5,
      undefined,
    ]) {
      expect(() => op('webhook_subscribe').build(view, { ...full, url } as never)).toThrow(
        ConnectorInputError,
      );
    }
    for (const signingKey of ['', 'short', 5, undefined, 'x'.repeat(257)]) {
      expect(() => op('webhook_subscribe').build(view, { ...full, signingKey } as never)).toThrow(
        ConnectorInputError,
      );
    }
  });

  it('the input cannot set a header, a host or a method', () => {
    const req = op('current_user').build(view, {
      headers: { authorization: 'Bearer evil' },
      host: 'evil.example.com',
      method: 'DELETE',
      url: 'https://evil.example.com/',
    });
    expect(req).toEqual({
      method: 'GET',
      url: `${API}/users/me`,
      headers: { authorization: 'Bearer {{secret:token}}' },
    });
  });

  it('the gate refuses a redirect-free call to any other host: the policy names only the one', () => {
    expect(policyFor(calendly, {}).hosts).toEqual([CALENDLY_HOST]);
  });
});

interface CallRow {
  source: string;
  method: string;
  host: string;
  path: string;
  status: number | null;
  error_code: string | null;
}

async function addConnection(): Promise<string> {
  const id = newId();
  const owner = boxOwner({ id, connector: 'calendly', host: CALENDLY_HOST, settings: {} });
  const box = sealSecrets(tenant.tenantId, owner, secrets);
  await commitChange(db, {
    actor,
    action: 'connection.create',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.integration_connections
           (tenant_id, id, key, name, connector, host, settings, secret_box, secret_names, status)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::text[], $10)`,
        [
          tx.tenantId,
          id,
          `c_${tag()}`,
          'Calendly',
          'calendly',
          CALENDLY_HOST,
          '{}',
          JSON.stringify(box),
          ['token'],
          'active',
        ],
      );
    },
    audit: () => ({}),
    events: () => [{ topic: 'connection.create', payload: { connectionId: id } }],
  });
  return id;
}

const callRows = (connectionId: string): Promise<CallRow[]> =>
  db.read((tx) =>
    tx.query(
      `select source, method, host, path, status, error_code
       from tenant.connector_calls where connection_id = $1::uuid order by at`,
      [connectionId],
    ),
  );

describe('calendly connector: callConnector with source schedule', () => {
  it('records the call with source schedule, the placeholder-free path and no token', async () => {
    const id = await addConnection();
    answer = json({ resource: { uri: USER, current_organization: ORG } });
    const res = await callConnector(db, actor, {
      connectionId: id,
      operation: 'current_user',
      input: {},
      source: 'schedule',
      features: FEATURES,
    });
    expect(res).toMatchObject({ ok: true, status: 200, output: { userUri: USER } });
    expect(sent().headers.authorization).toBe(`Bearer ${TOKEN}`);
    const rows = await callRows(id);
    expect(rows).toEqual([
      {
        source: 'schedule',
        method: 'GET',
        host: CALENDLY_HOST,
        path: '/users/me',
        status: 200,
        error_code: null,
      },
    ]);
    expect(JSON.stringify([res, rows])).not.toContain(TOKEN);
  });

  it('is refused without the feature key schedule.calendly', async () => {
    const id = await addConnection();
    const res = await callConnector(db, actor, {
      connectionId: id,
      operation: 'current_user',
      input: {},
      source: 'schedule',
      features: [],
    });
    expect(res.ok).toBe(false);
    expect(h.server.requests).toHaveLength(0);
  });

  it('a clean value planted in the answer headers, body and read output is cleaned, and so is the record', async () => {
    const id = await addConnection();
    // The signing key comes back in a header, in the body as it is and as a JSON escape, and in
    // the fields the operation reads.
    answer = {
      status: 201,
      headers: { 'content-type': 'application/json', 'x-echo': `key=${SIGNING_KEY}` },
      body: JSON.stringify({
        resource: {
          uri: `${HOOK}-${SIGNING_KEY}`,
          state: `echo ${SIGNING_KEY}`,
          signing_key: SIGNING_KEY,
        },
      }),
    };
    const input = {
      url: 'https://acme.example.com/h',
      organizationUri: ORG,
      userUri: USER,
      signingKey: SIGNING_KEY,
    };
    const res = await callConnector(db, actor, {
      connectionId: id,
      operation: 'webhook_subscribe',
      input,
      source: 'schedule',
      features: FEATURES,
      clean: [SIGNING_KEY, ''],
    });
    // Positive control: the server really received the key.
    expect(sent().body).toContain(SIGNING_KEY);
    expect(res).toMatchObject({
      ok: true,
      output: { uri: `${HOOK}-[secret]`, state: 'echo [secret]' },
    });
    expect(JSON.stringify(res)).not.toContain(SIGNING_KEY);
    const rows = await callRows(id);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(SIGNING_KEY);

    // Without `clean` the same answer is read as it is: the value is the caller's to name.
    h.server.requests.length = 0;
    const plain = await callConnector(db, actor, {
      connectionId: id,
      operation: 'webhook_subscribe',
      input,
      source: 'schedule',
      features: FEATURES,
    });
    expect(plain).toMatchObject({ ok: true, output: { state: `echo ${SIGNING_KEY}` } });
  });

  it('a clean value in the path of the call is cleaned from the call record', async () => {
    const id = await addConnection();
    answer = json({ resource: { uri: HOOK } });
    const marker = 'hook-id-planted-77c1e9';
    const res = await callConnector(db, actor, {
      connectionId: id,
      operation: 'webhook_get',
      input: { uri: `${API}/webhook_subscriptions/${marker}` },
      source: 'schedule',
      features: FEATURES,
      clean: [marker],
    });
    expect(res.ok).toBe(true);
    expect(sent().path).toBe(`/webhook_subscriptions/${marker}`);
    const rows = await callRows(id);
    expect(rows[0]?.path).toBe('/webhook_subscriptions/[secret]');
    expect(JSON.stringify(rows)).not.toContain(marker);
  });

  it('a clean value is cleaned from the record of a failed answer too', async () => {
    const id = await addConnection();
    const marker = 'hook-id-failed-4a91d0';
    answer = json({ message: `no subscription ${marker}` }, 404);
    const res = await callConnector(db, actor, {
      connectionId: id,
      operation: 'webhook_get',
      input: { uri: `${API}/webhook_subscriptions/${marker}` },
      source: 'schedule',
      features: FEATURES,
      clean: [marker],
    });
    expect(res).toMatchObject({ ok: false, code: 'http_404', status: 404 });
    // Positive control: the path really held the value.
    expect(sent().path).toBe(`/webhook_subscriptions/${marker}`);
    const rows = await callRows(id);
    expect(rows).toEqual([
      {
        source: 'schedule',
        method: 'GET',
        host: CALENDLY_HOST,
        path: '/webhook_subscriptions/[secret]',
        status: 404,
        error_code: 'http_404',
      },
    ]);
    expect(JSON.stringify([res, rows])).not.toContain(marker);
  });

  it('a clean value is cleaned from the forms the server may give it back in', async () => {
    const id = await addConnection();
    const odd = 'k/e"y é+planted-5521';
    answer = json({ resource: { uri: HOOK, state: odd } });
    const res = await callConnector(db, actor, {
      connectionId: id,
      operation: 'webhook_get',
      input: { uri: HOOK },
      source: 'schedule',
      features: FEATURES,
      clean: [odd],
    });
    expect(res).toMatchObject({ ok: true, output: { state: '[secret]' } });
    expect(JSON.stringify(res)).not.toContain('planted-5521');
  });

  it('a build refusal is invalid_input and sends nothing', async () => {
    const id = await addConnection();
    const res = await callConnector(db, actor, {
      connectionId: id,
      operation: 'webhook_get',
      input: { uri: 'https://evil.example.com/webhook_subscriptions/x' },
      source: 'schedule',
      features: FEATURES,
    });
    expect(res).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(h.server.requests).toHaveLength(0);
  });
});
