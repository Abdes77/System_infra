// The secret of our OAuth client at a vendor (repairs 23 of chain F, A6): it belongs to the platform
// and not to the connection, so it is in no box. An answer that holds it, or what a token request
// makes of it, comes back cleaned like the refresh token does: from the output, the detail of an
// error and the data of `body.read`, also when it was written in JSON escapes. It is never handed
// to the gate with a call.
import type { Actor, TenantDb } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { Egress, EgressRequest, EgressResponse } from '@erp/egress';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type ConnectorDef,
  callConnector,
  createConnection,
  defineConnector,
  storeTokens,
} from '../../src/connectors/index.ts';
import { tokenRequest } from '../../src/connectors/oauth/flow.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';
import { defineFakeOAuthConnector } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const HOST = 'id.clientsecret.example.test';
const FEATURES = ['connectors.core', 'connectors.oauth'];
const tag = () => newId().replaceAll('-', '').slice(-10);

const parsed = (body: Uint8Array) => JSON.parse(Buffer.from(body).toString('utf8'));
const base = defineFakeOAuthConnector({ key: 'clientsecret_base', host: HOST, flow: 'code' });
const me = base.operations[0] as ConnectorDef['operations'][number];
const def = defineConnector({
  ...base,
  key: 'clientsecret',
  operations: [
    { ...me, read: (res) => ({ said: parsed(res.body) }), readError: (res) => parsed(res.body) },
  ],
});
const ID_ENV = def.oauth?.clientIdEnv ?? '';
const SECRET_ENV = def.oauth?.clientSecretEnv ?? '';
const CLIENT = { id: 'client:1', secret: "planted s+c/r&e~t(1)*'é" };

/** What stands for the client in a token request with a `basic` header. */
const basicOf = (): string =>
  tokenRequest(def, CLIENT, { type: 'refresh_token', refreshToken: 'r' }).secrets
    .oauthClientBasic as string;

let tenant: SeededTenant;
let db: TenantDb;
let actor: Actor;
let id: string;
let answer: { status: number; body: string };
let sent: EgressRequest[] = [];

const gate: Egress = {
  check: () => ({ ok: true }) as never,
  async request(req): Promise<EgressResponse> {
    sent.push(req);
    return {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
      body: new Uint8Array(Buffer.from(answer.body, 'utf8')),
      address: '192.0.2.1',
      ms: 1,
      call: { method: req.method, host: HOST, path: '/api/me' },
    };
  },
};

const call = (withData = false) =>
  callConnector(db, actor, {
    connectionId: id,
    operation: 'me',
    input: {},
    source: 'test',
    features: FEATURES,
    ...(withData ? { body: { maxBytes: 65_536, read: parsed } } : {}),
  });

beforeAll(async () => {
  setEgressForTests(gate);
  const owner = `owner${tag()}@example.test`;
  tenant = await seedTenant({ subdomain: `cs${tag()}`, plan: `plan${tag()}`, users: [owner] });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
  id = newId();
  const at = { id, key: `cs_${tag()}`, name: 'Vendor', connector: def.key, settings: {} };
  await createConnection(db, actor, at, { features: FEATURES });
  await storeTokens(db, actor, {
    connectionId: id,
    flow: 'code',
    tokens: { accessToken: `access-${tag()}`, expiresAt: null, scopes: ['me.read'] },
    kind: 'connect',
  });
}, 60_000);

afterEach(() => {
  vi.unstubAllEnvs();
  sent = [];
});
afterAll(() => setEgressForTests(null));

const escaped = (text: string): string =>
  `"${[...text].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')}"`;

describe('an answer that holds the secret of our OAuth client', () => {
  it.each([
    ['as it is', () => CLIENT.secret],
    ['as a form sends it', () => new URLSearchParams([['', CLIENT.secret]]).toString().slice(1)],
    ['percent-encoded', () => encodeURIComponent(CLIENT.secret)],
    ['as the header of a token request', basicOf],
  ])('%s: cleaned from the output, the data and the detail of an error', async (_name, form) => {
    vi.stubEnv(ID_ENV, CLIENT.id);
    vi.stubEnv(SECRET_ENV, CLIENT.secret);
    for (const write of [JSON.stringify, escaped]) {
      const body = `{"note":${write(`see ${form()}, ok`)}}`;
      const clean = { note: 'see [secret], ok' };
      answer = { status: 200, body };
      expect(await call()).toMatchObject({ ok: true, output: { said: clean } });
      expect(await call(true)).toMatchObject({ ok: true, data: clean });
      answer = { status: 400, body };
      expect(await call()).toMatchObject({ ok: false, code: 'http_400', detail: clean });
    }
    const handed = sent.map((req) => Object.keys(req.secrets ?? {}));
    expect(new Set(handed.flat())).toEqual(new Set(['oauthAccessToken']));
  });

  it('also when the client id is missing; a blank secret cleans nothing', async () => {
    vi.stubEnv(ID_ENV, '');
    vi.stubEnv(SECRET_ENV, CLIENT.secret);
    answer = { status: 200, body: JSON.stringify({ note: CLIENT.secret, plain: 'a b' }) };
    expect(await call()).toMatchObject({ output: { said: { note: '[secret]', plain: 'a b' } } });
    vi.stubEnv(SECRET_ENV, ' ');
    expect(await call()).toMatchObject({ output: { said: { plain: 'a b' } } });
  });
});
