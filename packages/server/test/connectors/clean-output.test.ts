// What an operation read of an answer, cleaned (TIMPVJ-P15): the search for the secrets is built once
// for a call, not anew for every text of the answer, and what comes back is what the slow way made,
// text by text. Two things the slow way let through are gone too: the token of the call itself in JSON
// escapes, and a secret of digits that the operation turned into a number.
import type { Json, JsonObject } from '@erp/config';
import type { Actor, TenantDb } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { type Egress, type EgressResponse, redactSecrets } from '@erp/egress';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type ConnectorDef,
  callConnector,
  createConnection,
  defineConnector,
  storeTokens,
} from '../../src/connectors/index.ts';
import { seedTenant } from '../../src/testing.ts';
import { defineFakeOAuthConnector } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** How many searches were built. */
const built = vi.hoisted(() => ({ count: 0 }));
vi.mock('@erp/egress', async (original) => {
  const real = await original<typeof import('@erp/egress')>();
  return {
    ...real,
    secretRedactor: (values: Iterable<string>) => {
      built.count += 1;
      return real.secretRedactor(values);
    },
    redactSecrets: (text: string, secrets: Record<string, string>) => {
      built.count += 1;
      return real.redactSecrets(text, secrets);
    },
  };
});

const HOST = 'id.cleanoutput.example.test';
const FEATURES = ['connectors.core', 'connectors.oauth'];
const tag = () => newId().replaceAll('-', '').slice(-10);

const base = defineFakeOAuthConnector({ key: 'cleanoutput_base', host: HOST, flow: 'code' });
const parsed = (res: EgressResponse) => JSON.parse(Buffer.from(res.body).toString('utf8')) as Json;
let read: (res: EgressResponse) => Json = parsed;
const def = defineConnector({
  ...base,
  key: 'cleanoutput',
  operations: [
    {
      ...(base.operations[0] as ConnectorDef['operations'][number]),
      read: (res) => ({ said: read(res) }),
    },
  ],
});

const ACCESS = `acc/ess+${tag()}"é`;
const REFRESH = '907351846205';
const CALLER = `call er&${tag()}`;
const CLIENT_SECRET = `planted/${tag()}+x`;
const SECRETS = [ACCESS, REFRESH, CALLER, CLIENT_SECRET];

let db: TenantDb;
let actor: Actor;
let id: string;
let body = '{}';

const gate: Egress = {
  check: () => ({ ok: true }) as never,
  async request(req): Promise<EgressResponse> {
    return {
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: new Uint8Array(Buffer.from(body, 'utf8')),
      address: '192.0.2.1',
      ms: 1,
      call: { method: req.method, host: HOST, path: '/api/me' },
    };
  },
};

async function said(): Promise<Json> {
  const res = await callConnector(db, actor, {
    connectionId: id,
    operation: 'me',
    input: {},
    source: 'test',
    features: FEATURES,
    clean: [CALLER],
  });
  if (!res.ok) throw new Error(res.code);
  return res.output.said as Json;
}

beforeAll(async () => {
  vi.stubEnv(def.oauth?.clientIdEnv ?? '', 'client-id');
  vi.stubEnv(def.oauth?.clientSecretEnv ?? '', CLIENT_SECRET);
  setEgressForTests(gate);
  const owner = `owner${tag()}@example.test`;
  const tenant = await seedTenant({
    subdomain: `co${tag()}`,
    plan: `plan${tag()}`,
    users: [owner],
  });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
  id = newId();
  const at = { id, key: `co_${tag()}`, name: 'Vendor', connector: def.key, settings: {} };
  await createConnection(db, actor, at, { features: FEATURES });
  await storeTokens(db, actor, {
    connectionId: id,
    flow: 'code',
    tokens: { accessToken: ACCESS, refreshToken: REFRESH, expiresAt: null, scopes: ['me.read'] },
    kind: 'connect',
  });
}, 60_000);

afterEach(() => {
  read = parsed;
});
afterAll(() => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
});

/** The JSON of a value with every character of its texts as `\uXXXX`: only a parser shows them. */
const escaped = (value: Json): string => {
  const text = (s: string) =>
    `"${[...Array(s.length).keys()]
      .map((i) => `\\u${s.charCodeAt(i).toString(16).padStart(4, '0')}`)
      .join('')}"`;
  if (typeof value === 'string') return text(value);
  if (Array.isArray(value)) return `[${value.map(escaped).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .map(([k, v]) => `${text(k)}:${escaped(v as Json)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
};

const formsOf = (s: string) => [
  s,
  encodeURI(s),
  encodeURIComponent(s),
  JSON.stringify(s).slice(1, -1),
  JSON.stringify(s).slice(1, -1).replaceAll('/', '\\/'),
  Buffer.from(s, 'utf8').toString('latin1'),
];
const ALL = Object.fromEntries(SECRETS.flatMap(formsOf).map((form, i) => [`s${i}`, form]));

/** The slow way of before: every text by itself, with a search of its own. */
function textByText(value: Json): Json {
  if (typeof value === 'string') return redactSecrets(value, ALL);
  if (Array.isArray(value)) return value.map(textByText);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [redactSecrets(k, ALL), textByText(v as Json)]),
    );
  }
  return value;
}

describe('what an operation read', () => {
  it('is cleaned as the slow way cleaned it, for every form, place and neighbour', async () => {
    const texts = SECRETS.flatMap(formsOf);
    const planted: JsonObject = {
      // A secret cut in two by the border of two texts is none.
      halves: SECRETS.flatMap((s) => [s.slice(0, 5), s.slice(5)]),
      whole: texts,
      twice: texts.map((t) => `${t}${t}`),
      overlap: SECRETS.map((s) => `${s.slice(0, -1)}${s}`),
      near: texts.map((t) => `x${t.slice(1)}`),
      within: texts.map((t) => ({ deep: [[`pre ${t} post`, null, true, '', ' ']] })),
      private: ['\ue000\uf8ff', `\ue123${ACCESS}\uf000`],
      ...Object.fromEntries(texts.map((t, i) => [`${i} ${t}`, i])),
    };
    body = escaped(planted);
    const got = await said();
    expect(got).toEqual(textByText(planted));
    const text = JSON.stringify(got);
    for (const secret of SECRETS) {
      expect(text.includes(JSON.stringify(secret).slice(1, -1))).toBe(false);
    }
    expect((got as JsonObject).halves).toEqual(planted.halves);
  });

  it('holds no secret of digits as a number; other numbers stay', async () => {
    body = escaped([REFRESH, '12', '7.5']);
    read = (res) => (parsed(res) as Json[]).map(Number);
    expect(await said()).toEqual([null, 12, 7.5]);
  });

  it('keeps its shape: an empty answer, bare values, a member named __proto__', async () => {
    for (const text of ['[]', '{}', 'null', '0', 'false', '""', '{"__proto__":{"a":"b"},"c":[]}']) {
      body = text;
      expect(JSON.stringify(await said())).toBe(text);
    }
  });

  it('costs no search per text: as many are built for 25,000 as for one', async () => {
    const buildsFor = async (texts: number) => {
      body = JSON.stringify(Array.from({ length: texts }, (_, i) => `short ${i}`));
      built.count = 0;
      expect(await said()).toHaveLength(texts);
      return built.count;
    };
    const one = await buildsFor(1);
    expect(one).toBeLessThanOrEqual(2);
    expect(await buildsFor(25_000)).toBe(one);
  });
});
