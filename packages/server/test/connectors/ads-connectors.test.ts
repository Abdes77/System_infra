// The five advertising connectors (autobuild/SPEC.md Q41.405, Q41.406, step TADHS05): what each
// is, a sign-in through both hops against a fake vendor behind the real gate, what a missing
// variable or feature does, and that no operation can be called. The table below is written from
// the spec (and "Differs from the spec" of docs/research/advertising-sign-in.md), not from the
// code under test.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FEATURE_KEYS } from '@erp/config';
import { type Actor, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { STANDARD_PLAN } from '../../../../tools/seed/platform.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
  platformAvailable,
} from '../../src/advertising/transport/platforms.ts';
import {
  type ConnectorDef,
  callConnector,
  createConnection,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthRedirectUri,
  revokeTokens,
  stateHash,
} from '../../src/connectors/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { ADS_KEYS, type AdsKey, adsConnector, adsFeatures, startAdsVendor } from './ads-fake.ts';
import type { FakeVendor } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const FEATURES_OF_PART_41 = [
  // Prepaid advertising money (track TADY).
  'advertising.funds',
  'advertising.core',
  'advertising.google',
  'advertising.meta',
  'advertising.microsoft',
  'advertising.tiktok',
  'advertising.linkedin',
  'advertising.managed',
  'advertising.text',
];
const CONFIG_ID = '1234567890';

interface Expected {
  platform: BuiltAdsPlatform;
  name: string;
  /** The API host first; the order is part of the owner of the secret box. */
  hosts: string[];
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl?: string;
  scopes: string[];
  extraParams?: Record<string, string>;
  pkce: boolean;
  /** The query of the authorize URL besides `redirect_uri`, `state` and the PKCE members. */
  query: (clientId: string) => [string, string][];
}

const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/adwords',
  'https://www.googleapis.com/auth/datamanager',
];
const MICROSOFT_SCOPES = ['https://ads.microsoft.com/msads.manage', 'offline_access'];
const LINKEDIN_SCOPES = [
  'rw_ads',
  'r_ads',
  'r_ads_reporting',
  'rw_conversions',
  'r_marketing_leadgen_automation',
  'rw_organization_admin',
  'w_organization_social',
];

const code = (clientId: string, member = 'client_id'): [string, string][] => [
  ['response_type', 'code'],
  [member, clientId],
];

const EXPECTED: Readonly<Record<AdsKey, Expected>> = {
  google_ads: {
    platform: 'google',
    name: 'Google Ads',
    hosts: [
      'googleads.googleapis.com',
      'datamanager.googleapis.com',
      'oauth2.googleapis.com',
      'accounts.google.com',
    ],
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    scopes: GOOGLE_SCOPES,
    extraParams: { access_type: 'offline', prompt: 'consent' },
    pkce: true,
    query: (id) => [
      ...code(id),
      ['scope', GOOGLE_SCOPES.join(' ')],
      ['access_type', 'offline'],
      ['prompt', 'consent'],
    ],
  },
  meta_ads: {
    platform: 'meta',
    name: 'Meta Ads',
    hosts: ['graph.facebook.com', 'www.facebook.com'],
    authorizeUrl: 'https://www.facebook.com/v27.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v27.0/oauth/access_token',
    scopes: [],
    extraParams: { override_default_response_type: 'true' },
    pkce: false,
    query: (id) => [
      ...code(id),
      ['override_default_response_type', 'true'],
      ['config_id', CONFIG_ID],
    ],
  },
  microsoft_ads: {
    platform: 'microsoft',
    name: 'Microsoft Advertising',
    hosts: [
      'campaign.api.bingads.microsoft.com',
      'reporting.api.bingads.microsoft.com',
      'clientcenter.api.bingads.microsoft.com',
      'login.microsoftonline.com',
    ],
    authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scopes: MICROSOFT_SCOPES,
    pkce: true,
    query: (id) => [...code(id), ['scope', MICROSOFT_SCOPES.join(' ')]],
  },
  tiktok_ads: {
    platform: 'tiktok',
    name: 'TikTok Ads',
    hosts: ['business-api.tiktok.com'],
    authorizeUrl: 'https://business-api.tiktok.com/portal/auth',
    tokenUrl: 'https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/',
    scopes: [],
    pkce: false,
    query: (id) => code(id, 'app_id'),
  },
  linkedin_ads: {
    platform: 'linkedin',
    name: 'LinkedIn Ads',
    hosts: ['api.linkedin.com', 'www.linkedin.com'],
    authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    scopes: LINKEDIN_SCOPES,
    pkce: false,
    query: (id) => [...code(id), ['scope', LINKEDIN_SCOPES.join(' ')]],
  },
};

const ADS = Object.fromEntries(ADS_KEYS.map((key) => [key, adsConnector(key)])) as Record<
  AdsKey,
  ConnectorDef
>;

/** The text of a `connectors:` label key in the client catalog. */
function catalogText(key: string): unknown {
  const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as object;
  const [ns = '', path = ''] = key.split(':');
  return [ns, ...path.split('.')].reduce<unknown>(
    (node, part) => (node as Record<string, unknown> | undefined)?.[part],
    en,
  );
}

describe.each(ADS_KEYS)('%s: the connector', (key) => {
  const expected = EXPECTED[key];
  const def = ADS[key];

  it('is the row of the spec, with the hosts in its order', () => {
    const env = `OAUTH_${key.toUpperCase()}`;
    expect(def).toStrictEqual({
      key,
      feature: `advertising.${expected.platform}`,
      nameKey: `connectors:${key}.name`,
      hosts: { fixed: expected.hosts },
      settings: [],
      secrets: [],
      operations: [],
      oauth: {
        flow: 'code',
        authorizeUrl: expected.authorizeUrl,
        tokenUrl: expected.tokenUrl,
        ...(expected.revokeUrl === undefined ? {} : { revokeUrl: expected.revokeUrl }),
        scopes: expected.scopes,
        ...(expected.extraParams === undefined ? {} : { extraParams: expected.extraParams }),
        clientIdEnv: `${env}_ID`,
        clientSecretEnv: `${env}_SECRET`,
        clientAuth: 'body',
      },
    });
    expect(catalogText(def.nameKey)).toBe(expected.name);
  });
});

it("Microsoft's text says that Microsoft asks for a second sign-in factor", () => {
  expect(catalogText('connectors:microsoft_ads.secondFactor')).toMatch(
    /Microsoft asks .*second sign-in factor/,
  );
});

it('has the nine feature keys, and the standard plan holds none of them', () => {
  expect(FEATURE_KEYS.filter((key) => key.startsWith('advertising.'))).toEqual(FEATURES_OF_PART_41);
  for (const key of FEATURES_OF_PART_41) expect(STANDARD_PLAN.features).not.toContain(key);
});

describe('the advertising connectors in a workspace', () => {
  const app = testApp();
  /** Connections and their sign-in on, as for any connector; every advertising key off. */
  let plain: Workspace;
  /** The keys of every advertising connector on. */
  let ws: Workspace;
  let actor: Actor;
  let features: string[];
  const vendors = {} as Record<AdsKey, FakeVendor>;
  const connections = {} as Record<AdsKey, string>;

  beforeAll(async () => {
    const redirectUri = oauthRedirectUri() as string;
    for (const key of ADS_KEYS) vendors[key] = await startAdsVendor(ADS[key], redirectUri);
    plain = await crmWorkspace();
    await overrideFeatures(plain.tenantId, {
      'connectors.core': true,
      'connectors.oauth': true,
    });
    ws = await crmWorkspace();
    const on = Object.assign({}, ...ADS_KEYS.map((key) => adsFeatures(ADS[key])));
    features = Object.keys(on);
    await overrideFeatures(ws.tenantId, on);
    actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'tadhs05' };
    for (const key of ADS_KEYS) {
      const id = newId();
      await createConnection(
        ws.db,
        actor,
        { id, key, name: 'Sign-in', connector: key, settings: {} },
        { features },
      );
      connections[key] = id;
    }
  }, 120_000);

  afterEach(async () => {
    vi.unstubAllEnvs();
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.oauth_states where tenant_id = $1::uuid', [ws.tenantId]),
    );
  });

  afterAll(async () => {
    setEgressForTests(null);
    vi.unstubAllEnvs();
    for (const vendor of Object.values(vendors)) await vendor.close();
  });

  /** The connector's vendor behind the gate, with every variable of its platform set. */
  function use(key: AdsKey): FakeVendor {
    const vendor = vendors[key];
    vendor.reset();
    setEgressForTests(vendor.gate);
    for (const name of ADS_PLATFORMS[EXPECTED[key].platform].env) vi.stubEnv(name, 'set');
    vendor.stubClientEnv(ADS[key]);
    if (key === 'meta_ads') {
      vi.stubEnv('ADS_META_CONFIG_ID', CONFIG_ID);
      vendor.mode.expiresIn = null;
    }
    if (key === 'linkedin_ads') vendor.mode.tokenType = null;
    return vendor;
  }

  const as = (workspace: Workspace) => app.as(workspace.members.admin.session, workspace.host);

  const startCall = (key: AdsKey) =>
    answer<{ url: string }>(
      as(ws).call('connections.oauth.start', { connectionId: connections[key] }),
    );

  const states = () =>
    withConn('migrator', 'platform', (c) =>
      c.query<{ state_hash: string; connection_id: string; box: string }>(
        `select state_hash, connection_id, code_verifier_box::text as box
           from platform.oauth_states where tenant_id = $1::uuid`,
        [ws.tenantId],
      ),
    );

  it('connections.types shows the five as off where no advertising key is on', async () => {
    const res = await answer<{
      types: { key: string; enabled: boolean; hosts: unknown; operations: unknown[] }[];
    }>(as(plain).call('connections.types'));
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const ads = res.data.types.filter((t) => t.key.endsWith('_ads'));
    expect(ads.map((t) => [t.key, t.enabled, t.hosts, t.operations])).toEqual(
      ADS_KEYS.map((key) => [key, false, { fixed: EXPECTED[key].hosts }, []]),
    );
  });

  it.each(ADS_KEYS)('%s cannot be added where its key is off', async (key) => {
    const res = await answer(
      as(plain).call('connections.create', {
        id: newId(),
        key,
        name: 'Sign-in',
        connector: key,
        settings: {},
      }),
    );
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.data)).toContain('connector_off');
  });

  it.each(ADS_KEYS)('%s signs in through both hops', async (key) => {
    const expected = EXPECTED[key];
    const vendor = use(key);
    const redirectUri = oauthRedirectUri() as string;

    const started = await startCall(key);
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    const url = new URL(started.data.url);
    expect(`${url.origin}${url.pathname}`).toBe(expected.authorizeUrl);
    const state = url.searchParams.get('state') ?? '';
    const challenge = url.searchParams.get('code_challenge') ?? '';
    const sorted = (entries: [string, string][]) =>
      [...entries].sort(([a], [b]) => a.localeCompare(b));
    expect(sorted([...url.searchParams])).toEqual(
      sorted([
        ...expected.query(vendor.clientId),
        ['redirect_uri', redirectUri],
        ['state', state],
        ...(expected.pkce
          ? ([
              ['code_challenge', challenge],
              ['code_challenge_method', 'S256'],
            ] as [string, string][])
          : []),
      ]),
    );

    // Stored: the hash of the state, never the state, and the verifier sealed.
    const stored = await states();
    expect(stored.map((r) => [r.state_hash, r.connection_id])).toEqual([
      [createHash('sha256').update(state).digest('hex'), connections[key]],
    ]);
    expect(stored[0]?.box).not.toContain(state);
    expect(await platformApi().oauth_state_peek(stateHash(state))).not.toBeNull();

    const authCode = vendor.issueCode(challenge);
    const tiktok = key === 'tiktok_ads';
    const back = new URLSearchParams(
      tiktok ? { state, code: 'another-value', auth_code: authCode } : { state, code: authCode },
    );
    const forward = await app.as(null, platformAppHost()).get(`${OAUTH_CALLBACK_PATH}?${back}`);
    expect(forward.status).toBe(302);
    const to = new URL(forward.headers.get('location') ?? '');
    expect(`${to.host}${to.pathname}`).toBe(`${ws.host}${OAUTH_FINISH_PATH}`);
    const done = await as(ws).get(`${OAUTH_FINISH_PATH}${to.search}`);
    expect(done.headers.get('location')).toBe('/settings/connections?oauth=ok');

    expect(vendor.requests).toHaveLength(1);
    const [request] = vendor.requests;
    expect(`${request?.method} https://${request?.headers.host}${request?.url}`).toBe(
      `POST ${expected.tokenUrl}`,
    );
    expect(request?.headers.authorization).toBeUndefined();
    if (tiktok) {
      expect(request?.headers['content-type']).toBe('application/json');
      expect(JSON.parse(request?.body ?? '')).toStrictEqual({
        app_id: vendor.clientId,
        secret: vendor.clientSecret,
        auth_code: authCode,
      });
    } else {
      expect(request?.headers['content-type']).toMatch(/^application\/x-www-form-urlencoded/);
      const form = new URLSearchParams(request?.body);
      const verifier = form.get('code_verifier');
      expect([...form]).toEqual([
        ['grant_type', 'authorization_code'],
        ['code', authCode],
        ['redirect_uri', redirectUri],
        ...(expected.pkce ? [['code_verifier', verifier]] : []),
        ['client_id', vendor.clientId],
        ['client_secret', vendor.clientSecret],
      ]);
      if (expected.pkce) {
        expect(stored[0]?.box).not.toContain(verifier);
        expect(createHash('sha256').update(String(verifier)).digest('base64url')).toBe(challenge);
      }
    }

    expect(await states()).toEqual([]);
    const status = await answer<{ connected: boolean }>(
      as(ws).call('connections.oauth.status', { connectionId: connections[key] }),
    );
    expect(status.data.connected).toBe(true);

    // The grant ends at the vendor's own address, where it has one.
    const { revokeUrl } = expected;
    expect(await revokeTokens(ws.db, connections[key])).toBe(revokeUrl ? 'ok' : 'none');
    expect(
      vendor.requests.slice(1).map((r) => `${r.method} https://${r.headers.host}${r.url}`),
    ).toEqual(revokeUrl ? [`POST ${revokeUrl}`] : []);
    if (revokeUrl) expect(vendor.live.refresh.size).toBe(0);
  });

  /** The variables without which no sign-in starts: all but Microsoft's developer token. */
  const SIGN_IN_VARIABLES = ADS_KEYS.flatMap((key) =>
    ADS_PLATFORMS[EXPECTED[key].platform].env
      .filter((name) => name !== 'ADS_MICROSOFT_DEVELOPER_TOKEN')
      .map((name) => [key, name] as const),
  );

  it.each(SIGN_IN_VARIABLES)('%s without %s: no sign-in starts', async (key, name) => {
    const vendor = use(key);
    vi.stubEnv(name, undefined);
    expect(platformAvailable(EXPECTED[key].platform)).toStrictEqual({ ok: false, reason: name });
    const res = await startCall(key);
    expect(res.status).toBe(422);
    const text = JSON.stringify(res.data);
    expect(text).toContain('oauth_not_configured');
    for (const word of ['https:', name, vendor.clientId, vendor.clientSecret]) {
      expect(text).not.toContain(word);
    }
    expect(await states()).toEqual([]);
    expect(vendor.requests).toEqual([]);
  });

  it('microsoft_ads signs in without the developer token, which only sending needs', async () => {
    use('microsoft_ads');
    vi.stubEnv('ADS_MICROSOFT_DEVELOPER_TOKEN', undefined);
    expect(platformAvailable('microsoft')).toStrictEqual({
      ok: false,
      reason: 'ADS_MICROSOFT_DEVELOPER_TOKEN',
    });
    expect((await startCall('microsoft_ads')).status).toBe(200);
  });

  it.each(ADS_KEYS)('%s: callConnector finds no operation and sends nothing', async (key) => {
    const vendor = use(key);
    for (const operation of ['request', 'me', '']) {
      const result = await callConnector(ws.db, actor, {
        connectionId: connections[key],
        operation,
        input: {},
        source: 'workflow',
        features,
      });
      expect(result).toMatchObject({ ok: false, code: 'invalid_input' });
    }
    const test = await answer<{ ok: boolean; code?: string }>(
      as(ws).call('connections.test', { id: connections[key] }),
    );
    expect(test.data).toMatchObject({ ok: false, code: 'no_test' });
    expect(vendor.requests).toEqual([]);
  });
});
