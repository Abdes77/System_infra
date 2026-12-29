// The sign-in dialects of the connectors of advertising (autobuild/SPEC.md Q41.402, Q41.403, step
// TADHS03) and of posting (design part 58, 7.3, step TPO1S05): the constant, the authorize URL and the token request of each connector, the variables
// a dialect needs, and the attacks on the callback's `auth_code`, through the whole client API
// (`testApp()`) with a fake vendor behind the real gate. That nothing changed for a connector
// without a dialect is held byte for byte by `oauth-golden.test.ts`; here `google_ads` and
// `oauth_probe_plain` play that connector.
//
// TikTok's tests here end before any token request: its exchange is in `oauth-tiktok.test.ts`. What
// the posting connectors keep of an answer is in `social-connectors.test.ts`.
import { format } from 'node:util';
import { type Actor, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  authorizeUrl,
  type ConnectorDef,
  challengeOf,
  createConnection,
  newState,
  newVerifier,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthClient,
  oauthRedirectUri,
  stateHash,
  tokenRequest,
} from '../../src/connectors/index.ts';
import { readOAuthQuery } from '../../src/connectors/oauth/callback.ts';
import { OAUTH_DIALECTS, oauthDialect } from '../../src/connectors/oauth/dialects.ts';
import { platformAppHost } from '../../src/domain.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  ADS_KEYS,
  type AdsKey,
  adsConnector,
  adsFeatures,
  SOCIAL_KEYS,
  type SocialKey,
  startAdsVendor,
} from './ads-fake.ts';
import { formsOf, foundIn, type Needle } from './needles.ts';
import { defineFakeOAuthConnector, type FakeVendor, startFakeVendor } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const CONFIG_ENV = 'ADS_META_CONFIG_ID';
const POSTS_CONFIG_ENV = 'POSTS_META_CONFIG_ID';
/** Characters that would end the query member or the query if they were not encoded. */
const CONFIG_ID = 'config&state=x#y z';
const POSTS_CONFIG_ID = 'posts&config_id=x#y z';
const REDIRECT_URI = 'https://app.example.com/api/connections/oauth/callback';

/** The advertising connectors and those of posting. */
type VendorKey = AdsKey | SocialKey;
const VENDOR_KEYS: readonly VendorKey[] = [...ADS_KEYS, ...SOCIAL_KEYS];
const ADS = Object.fromEntries(VENDOR_KEYS.map((key) => [key, adsConnector(key)])) as Record<
  VendorKey,
  ConnectorDef
>;
/** A connector without a dialect that is of neither. */
const PLAIN_KEY = 'oauth_probe_plain';
const PLAIN = defineFakeOAuthConnector({
  key: PLAIN_KEY,
  host: 'id.tadhs03.example.test',
  flow: 'code',
  clientAuth: 'body',
});
type Key = VendorKey | typeof PLAIN_KEY;
const defOf = (key: Key): ConnectorDef => (key === PLAIN_KEY ? PLAIN : ADS[key]);
const KEYS: Key[] = [...VENDOR_KEYS, PLAIN_KEY];

describe('OAUTH_DIALECTS', () => {
  it('holds the entries of the spec and no other', () => {
    expect(OAUTH_DIALECTS).toStrictEqual({
      meta_ads: { pkce: false, paramsFromEnv: { config_id: CONFIG_ENV } },
      tiktok_ads: {
        clientIdParam: 'app_id',
        codeParam: 'auth_code',
        token: 'tiktok',
        pkce: false,
      },
      linkedin_ads: { pkce: false },
      meta_social: {
        pkce: false,
        paramsFromEnv: { config_id: POSTS_CONFIG_ENV },
        onlyAsked: true,
      },
      linkedin_social: { pkce: false, refreshEnd: true, onlyAsked: true },
      google_social: { refreshEnd: true, onlyAsked: true },
    });
    for (const key of Object.keys(OAUTH_DIALECTS)) expect(VENDOR_KEYS).toContain(key);
  });

  it('is frozen, with every entry and every list of variables', () => {
    expect(Object.isFrozen(OAUTH_DIALECTS)).toBe(true);
    for (const [key, dialect] of Object.entries(OAUTH_DIALECTS)) {
      expect(Object.isFrozen(dialect), key).toBe(true);
      if (dialect.paramsFromEnv !== undefined) {
        expect(Object.isFrozen(dialect.paramsFromEnv), key).toBe(true);
      }
    }
  });

  it('names no member the flow sets itself, and only variables of advertising and posting', () => {
    for (const [key, dialect] of Object.entries(OAUTH_DIALECTS)) {
      const own = [
        'response_type',
        'redirect_uri',
        'scope',
        'state',
        'code_challenge',
        'code_challenge_method',
      ];
      const reserved = [...own, 'client_id', dialect.clientIdParam ?? 'client_id'];
      expect(own, key).not.toContain(dialect.clientIdParam);
      for (const [name, variable] of Object.entries(dialect.paramsFromEnv ?? {})) {
        expect(reserved, key).not.toContain(name);
        expect(Object.keys(ADS[key as VendorKey].oauth?.extraParams ?? {}), key).not.toContain(
          name,
        );
        expect(variable, key).toMatch(/^(ADS|POSTS)_[A-Z0-9_]+$/);
      }
    }
  });

  it.each([
    'google_ads',
    'microsoft_ads',
    PLAIN_KEY,
    'nothing_like_it',
    '',
    '__proto__',
    'constructor',
    'toString',
    'hasOwnProperty',
  ])('has no dialect for %j', (key) => {
    expect(oauthDialect(key)).toBeUndefined();
  });
});

describe('the requests of a dialect', () => {
  const state = newState();
  const verifier = newVerifier();
  const challenge = challengeOf(verifier);
  const client = { id: 'id of&the=client', secret: 'secret/of+the=client' };
  const url = (def: ConnectorDef) =>
    authorizeUrl(def, { clientId: client.id, redirectUri: REDIRECT_URI, state, challenge });
  const REDIRECT = 'https%3A%2F%2Fapp.example.com%2Fapi%2Fconnections%2Foauth%2Fcallback';
  const ID = 'id+of%26the%3Dclient';
  const PKCE = `&code_challenge=${challenge}&code_challenge_method=S256`;

  beforeEach(() => {
    vi.stubEnv(CONFIG_ENV, CONFIG_ID);
    vi.stubEnv(POSTS_CONFIG_ENV, POSTS_CONFIG_ID);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each<[VendorKey, string]>([
    [
      'google_ads',
      `https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=${ID}&redirect_uri=${REDIRECT}&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fadwords+https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fdatamanager&state=${state}${PKCE}&access_type=offline&prompt=consent`,
    ],
    [
      'meta_ads',
      `https://www.facebook.com/v27.0/dialog/oauth?response_type=code&client_id=${ID}&redirect_uri=${REDIRECT}&state=${state}&override_default_response_type=true&config_id=config%26state%3Dx%23y+z`,
    ],
    [
      'microsoft_ads',
      `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?response_type=code&client_id=${ID}&redirect_uri=${REDIRECT}&scope=https%3A%2F%2Fads.microsoft.com%2Fmsads.manage+offline_access&state=${state}${PKCE}`,
    ],
    [
      'tiktok_ads',
      `https://business-api.tiktok.com/portal/auth?response_type=code&app_id=${ID}&redirect_uri=${REDIRECT}&state=${state}`,
    ],
    [
      'linkedin_ads',
      `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${ID}&redirect_uri=${REDIRECT}&scope=rw_ads+r_ads+r_ads_reporting+rw_conversions+r_marketing_leadgen_automation+rw_organization_admin+w_organization_social&state=${state}`,
    ],
    [
      'meta_social',
      `https://www.facebook.com/v27.0/dialog/oauth?response_type=code&client_id=${ID}&redirect_uri=${REDIRECT}&state=${state}&override_default_response_type=true&config_id=posts%26config_id%3Dx%23y+z`,
    ],
    [
      'linkedin_social',
      `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${ID}&redirect_uri=${REDIRECT}&scope=w_organization_social+r_organization_social+rw_organization_admin+w_organization_social_feed+r_organization_social_feed&state=${state}`,
    ],
    [
      'google_social',
      `https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=${ID}&redirect_uri=${REDIRECT}&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fbusiness.manage&state=${state}${PKCE}&access_type=offline&prompt=consent`,
    ],
  ])('%s: the authorize URL', (key, expected) => {
    expect(url(ADS[key])).toBe(expected);
  });

  it('encodes a value from the environment: it adds no member and ends no query', () => {
    for (const [def, id] of [
      [ADS.meta_ads, CONFIG_ID],
      [ADS.meta_social, POSTS_CONFIG_ID],
    ] as const) {
      const parsed = new URL(url(def));
      expect(parsed.hash, def.key).toBe('');
      expect(parsed.searchParams.getAll('config_id'), def.key).toEqual([id]);
      expect(parsed.searchParams.getAll('state'), def.key).toEqual([state]);
    }
  });

  it.each(['__proto__', 'constructor', 'nothing_like_it'])(
    'a connector with the key %s is asked in the standard way',
    (key) => {
      const def: ConnectorDef = { ...ADS.google_ads, key };
      expect(url(def)).toBe(url(ADS.google_ads));
      const grant = {
        type: 'authorization_code',
        code: 'a code',
        verifier,
        redirectUri: REDIRECT_URI,
      } as const;
      expect(tokenRequest(def, client, grant)).toStrictEqual(
        tokenRequest(ADS.google_ads, client, grant),
      );
    },
  );

  it.each<[VendorKey, boolean]>([
    ['google_ads', true],
    ['microsoft_ads', true],
    ['meta_ads', false],
    ['linkedin_ads', false],
    ['meta_social', false],
    ['linkedin_social', false],
    ['google_social', true],
  ])('%s: the token request has a verifier: %s', (key, pkce) => {
    const { request, secrets } = tokenRequest(ADS[key], client, {
      type: 'authorization_code',
      code: 'a code',
      verifier,
      redirectUri: REDIRECT_URI,
    });
    expect(request.url).toBe(ADS[key].oauth?.tokenUrl);
    expect(secrets).toEqual({});
    expect([...new URLSearchParams(String(request.body))]).toEqual([
      ['grant_type', 'authorization_code'],
      ['code', 'a code'],
      ['redirect_uri', REDIRECT_URI],
      ...(pkce ? [['code_verifier', verifier]] : []),
      ['client_id', client.id],
      ['client_secret', client.secret],
    ]);
  });

  it('the client is null without the variable of the dialect, and only for that connector', () => {
    for (const def of Object.values(ADS)) {
      vi.stubEnv(def.oauth?.clientIdEnv ?? '', client.id);
      vi.stubEnv(def.oauth?.clientSecretEnv ?? '', client.secret);
    }
    for (const def of Object.values(ADS)) expect(oauthClient(def), def.key).toEqual(client);
    for (const [key, env, set] of [
      ['meta_ads', CONFIG_ENV, CONFIG_ID],
      ['meta_social', POSTS_CONFIG_ENV, POSTS_CONFIG_ID],
    ] as const) {
      for (const value of [undefined, '', ' \t\n']) {
        vi.stubEnv(env, value);
        for (const def of Object.values(ADS)) {
          expect(oauthClient(def), def.key).toEqual(def.key === key ? null : client);
        }
        expect(() => url(ADS[key])).toThrow(TypeError);
      }
      vi.stubEnv(env, set);
    }
  });
});

describe('readOAuthQuery', () => {
  const state = newState();
  const read = (query: string) =>
    readOAuthQuery(`https://app.example.com/callback?state=${state}${query}`);

  it('carries every auth_code, and has no such member without one', () => {
    expect(read('&code=a')).toStrictEqual({ state, code: 'a' });
    expect(read('&code=a&auth_code=b')).toStrictEqual({ state, code: 'a', authCodes: ['b'] });
    expect(read('&auth_code=b&auth_code=c')).toStrictEqual({ state, authCodes: ['b', 'c'] });
    expect(read('&auth_code=')).toStrictEqual({ state, authCodes: [''] });
  });

  it('answers more than one code as before, whatever stands beside', () => {
    expect(read('&code=a&code=b')).toBeNull();
    expect(read('&code=a&code=b&auth_code=c')).toBeNull();
  });
});

describe('the two hops', () => {
  const app = testApp();
  let appHost: string;
  let ws: Workspace;
  /** A second tenant with the same features: its host and its sessions finish nothing of `ws`. */
  let other: Workspace;
  let actor: Actor;
  const vendors = {} as Record<Key, FakeVendor>;
  const connections = {} as Record<Key, string>;
  /** Every state and code of a flow: in no answer (but the forward) and in no log line. */
  const needles: Needle[] = [];
  const lines: string[] = [];
  const answers: string[] = [];

  type Params = [name: string, value: string][];

  beforeAll(async () => {
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(format(...args));
      });
    }
    appHost = platformAppHost();
    const redirectUri = oauthRedirectUri() as string;
    for (const key of VENDOR_KEYS) vendors[key] = await startAdsVendor(ADS[key], redirectUri);
    vendors[PLAIN_KEY] = await startFakeVendor({
      host: 'id.tadhs03.example.test',
      clientAuth: 'body',
      redirectUri,
    });
    ws = await crmWorkspace();
    other = await crmWorkspace();
    const features = Object.assign({}, ...KEYS.map((key) => adsFeatures(defOf(key))));
    await overrideFeatures(ws.tenantId, features);
    await overrideFeatures(other.tenantId, features);
    actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'tadhs03' };
    for (const key of KEYS) {
      use(key);
      const id = newId();
      await createConnection(
        ws.db,
        actor,
        { id, key, name: 'Sign-in', connector: key, settings: {} },
        { features: Object.keys(features) },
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
    vi.restoreAllMocks();
    for (const vendor of Object.values(vendors)) await vendor.close();
  });

  /** The connector's vendor behind the gate, and its client in the environment. */
  function use(key: Key): FakeVendor {
    const vendor = vendors[key];
    vendor.reset();
    setEgressForTests(vendor.gate);
    vendor.stubClientEnv(defOf(key));
    vi.stubEnv(CONFIG_ENV, CONFIG_ID);
    vi.stubEnv(POSTS_CONFIG_ENV, POSTS_CONFIG_ID);
    // What is known of the vendors' answers: LinkedIn has no `token_type`, Meta no lifetime.
    if (key === 'linkedin_ads' || key === 'linkedin_social') vendor.mode.tokenType = null;
    if (key === 'meta_ads' || key === 'meta_social') vendor.mode.expiresIn = null;
    return vendor;
  }

  const startCall = (key: Key) =>
    answer<{ url: string }>(
      app.as(ws.members.admin.session, ws.host).call('connections.oauth.start', {
        connectionId: connections[key],
      }),
    );

  interface Started {
    vendor: FakeVendor;
    state: string;
    /** The code the vendor would exchange. */
    code: string;
  }

  /** A flow started by the admin of `ws`, and the code the vendor's page would send back. */
  async function start(key: Key): Promise<Started> {
    const vendor = use(key);
    const res = await startCall(key);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const params = new URL(res.data.url).searchParams;
    const state = params.get('state') ?? '';
    const code = vendor.issueCode(params.get('code_challenge') ?? '');
    needles.push(...formsOf('state', state), ...formsOf('code', code));
    return { vendor, state, code };
  }

  interface Hop {
    status: number;
    location: string | null;
    body: string;
  }

  async function hop(
    path: string,
    params: Params,
    host: string,
    session: { cookie: string } | null,
  ): Promise<Hop> {
    const res = await app.as(session, host).get(`${path}?${new URLSearchParams(params)}`);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    return {
      status: res.status,
      location: res.headers.get('location'),
      body: await res.text(),
    };
  }

  const callback = (params: Params, host = appHost) => hop(OAUTH_CALLBACK_PATH, params, host, null);

  async function finish(
    params: Params,
    session: { cookie: string } = ws.members.admin.session,
    host = ws.host,
  ): Promise<Hop> {
    const done = await hop(OAUTH_FINISH_PATH, params, host, session);
    answers.push(JSON.stringify(done));
    return done;
  }

  /** What the callback forwards to the finish of `ws`, as the members of its query. */
  async function forwarded(params: Params, host?: string): Promise<Params> {
    const res = await callback(params, host);
    expect(res.status, res.body).toBe(302);
    const to = new URL(res.location ?? '');
    expect(`${to.protocol}//${to.host}${to.pathname}`).toBe(
      `https://${ws.host}${OAUTH_FINISH_PATH}`,
    );
    return [...to.searchParams];
  }

  const stateLeft = async (state: string) =>
    (await platformApi().oauth_state_peek(stateHash(state))) !== null;
  const failedWith = (code: string) => `/settings/connections?oauth=failed&code=${code}`;
  const OK = '/settings/connections?oauth=ok';
  const INVALID = { status: 400, location: null, body: '{"code":"oauth_state_invalid"}' };

  async function connected(key: Key): Promise<boolean> {
    const res = await answer<{ connected: boolean }>(
      app
        .as(ws.members.admin.session, ws.host)
        .call('connections.oauth.status', { connectionId: connections[key] }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data.connected;
  }

  /** Where `auth_code` stands to `code`: the callbacks of the attacks. */
  const PLACES: [name: string, params: (code: string) => Params][] = [
    [
      'beside code',
      (code) => [
        ['code', code],
        ['auth_code', 'planted-auth-code'],
      ],
    ],
    [
      'before code',
      (code) => [
        ['auth_code', 'planted-auth-code'],
        ['code', code],
      ],
    ],
    ['instead of code', () => [['auth_code', 'planted-auth-code']]],
    [
      'twice beside code',
      (code) => [
        ['code', code],
        ['auth_code', 'planted-auth-code'],
        ['auth_code', 'planted-auth-code-2'],
      ],
    ],
  ];

  describe.each<Key>(['google_ads', 'meta_ads', ...SOCIAL_KEYS, PLAIN_KEY])(
    '%s, whose code is `code`',
    (key) => {
      it.each(PLACES)('auth_code %s is ignored by both hops', async (name, params) => {
        const { vendor, state, code } = await start(key);
        const sent: Params = [['state', state], ...params(code)];
        const withCode = name !== 'instead of code';
        expect(await forwarded(sent)).toEqual([
          ['state', state],
          ...(withCode ? [['code', code]] : []),
        ]);
        expect(await stateLeft(state)).toBe(true);

        // The finish is given all of it, as if the first hop had forwarded everything.
        const done = await finish(sent);
        expect(done.location).toBe(withCode ? OK : failedWith('oauth_bad_code'));
        expect(await stateLeft(state)).toBe(false);
        expect(vendor.requests.map((r) => new URLSearchParams(r.body).get('code'))).toEqual(
          withCode ? [code] : [],
        );
        expect(JSON.stringify(vendor.requests)).not.toContain('planted-auth-code');
      });
    },
  );

  describe('tiktok_ads, whose code is `auth_code`', () => {
    it.each(PLACES)('hop one, auth_code %s: never a code', async (name, params) => {
      const { state, code } = await start('tiktok_ads');
      expect(await forwarded([['state', state], ...params(code)])).toEqual([
        ['state', state],
        ...(name === 'twice beside code' ? [] : [['auth_code', 'planted-auth-code']]),
      ]);
      expect(await stateLeft(state)).toBe(true);
    });

    it.each<[string, Params]>([
      ['is empty', [['auth_code', '']]],
      ['is too long', [['auth_code', 'k'.repeat(2049)]]],
      ['has a control character', [['auth_code', 'planted\u0007code']]],
    ])('hop one forwards neither code when auth_code %s', async (_name, params) => {
      const { state, code } = await start('tiktok_ads');
      expect(await forwarded([['state', state], ['code', code], ...params])).toEqual([
        ['state', state],
      ]);
    });

    it("hop one forwards the vendor's error alone, and refuses two codes as for everyone", async () => {
      const { state, code } = await start('tiktok_ads');
      const auth: Params = [['auth_code', 'planted-auth-code']];
      expect(
        await forwarded([['state', state], ['code', code], ...auth, ['error', 'access_denied']]),
      ).toEqual([
        ['state', state],
        ['error', 'oauth_access_denied'],
      ]);
      expect(
        await callback([['state', state], ['code', code], ['code', 'planted-code'], ...auth]),
      ).toEqual(INVALID);
      expect(await stateLeft(state)).toBe(true);
    });

    it('without auth_code the callback goes on as before, and the finish refuses its code', async () => {
      const { vendor, state, code } = await start('tiktok_ads');
      const sent: Params = [
        ['state', state],
        ['code', code],
      ];
      expect(await forwarded(sent)).toEqual(sent);
      expect((await finish(sent)).location).toBe(failedWith('oauth_bad_code'));
      expect(await stateLeft(state)).toBe(false);
      expect(vendor.server.connections).toBe(0);
      expect(await finish(sent)).toEqual(INVALID);
    });

    it.each<[string, Params]>([
      ['no code at all', []],
      [
        'two auth_code',
        [
          ['auth_code', 'planted-auth-code'],
          ['auth_code', 'planted-auth-code-2'],
        ],
      ],
      [
        'the same auth_code twice beside a code',
        [
          ['code', 'planted-code'],
          ['auth_code', 'planted-auth-code'],
          ['auth_code', 'planted-auth-code'],
        ],
      ],
    ])('the finish with %s is oauth_bad_code and spends the state', async (_name, params) => {
      const { vendor, state } = await start('tiktok_ads');
      const done = await finish([['state', state], ...params]);
      expect(done.location).toBe(failedWith('oauth_bad_code'));
      expect(await stateLeft(state)).toBe(false);
      expect(vendor.server.connections).toBe(0);
      expect(await connected('tiktok_ads')).toBe(false);
    });
  });

  describe.each<Key>(['tiktok_ads', 'meta_ads', 'google_ads', ...SOCIAL_KEYS])(
    '%s: the binding',
    (key) => {
      const flow = async () => {
        const { vendor, state, code } = await start(key);
        const params: Params = [
          ['state', state],
          ['code', code],
          ['auth_code', 'planted-auth-code'],
        ];
        return { vendor, state, params };
      };

      it("a state of one tenant with auth_code on another tenant's host", async () => {
        const { vendor, state, params } = await flow();
        // The callback names the state's own tenant (checked in `forwarded`), wherever it came in.
        expect(await forwarded(params, other.host)).toEqual(await forwarded(params));
        // The finish on the other tenant's host: its own admin, and the starter.
        for (const session of [other.members.admin.session, ws.members.admin.session]) {
          expect(await finish(params, session, other.host)).toEqual(INVALID);
        }
        expect(await stateLeft(state)).toBe(true);
        expect(vendor.requests).toEqual([]);
      });

      it('a finish by another member, and by a session of another tenant', async () => {
        const { vendor, state, params } = await flow();
        const byMember = await finish(params, ws.members.sales.session);
        expect(byMember.location).toBe(failedWith('oauth_wrong_user'));
        const byStranger = await finish(params, other.members.admin.session);
        expect(byStranger.location).toBe(failedWith('oauth_not_signed_in'));
        expect(await stateLeft(state)).toBe(true);
        expect(vendor.requests).toEqual([]);
      });
    },
  );

  describe.each<[Key, boolean]>([
    ['meta_ads', false],
    ['linkedin_ads', false],
    ['meta_social', false],
    ['linkedin_social', false],
    ['google_social', true],
  ])('%s: one use', (key, pkce) => {
    it(`signs in ${pkce ? 'with' : 'without'} a verifier; the finish repeated exchanges nothing`, async () => {
      const { vendor, state, code } = await start(key);
      const params = await forwarded([
        ['state', state],
        ['code', code],
      ]);
      expect((await finish(params)).location).toBe(OK);
      expect(await connected(key)).toBe(true);
      expect(await finish(params)).toEqual(INVALID);
      expect(await callback(params)).toEqual(INVALID);
      expect(vendor.requests.map((r) => `${r.method} https://${r.headers.host}${r.url}`)).toEqual([
        `POST ${defOf(key).oauth?.tokenUrl}`,
      ]);
      expect(new URLSearchParams(vendor.requests[0]?.body).has('code_verifier')).toBe(pkce);
    });

    it('the finish twice at once: one signs in, one request reaches the vendor', async () => {
      const { vendor, state, code } = await start(key);
      const params: Params = [
        ['state', state],
        ['code', code],
      ];
      const both = await Promise.all([finish(params), finish(params)]);
      expect(both.filter((done) => done.location === OK)).toHaveLength(1);
      const lost = both.find((done) => done.location !== OK);
      // Refused at the look-up or at the take, by which of the two came first.
      expect([INVALID.body, failedWith('oauth_state_invalid')]).toContain(
        lost?.location ?? lost?.body,
      );
      expect(vendor.requests).toHaveLength(1);
      expect(await stateLeft(state)).toBe(false);
    });
  });

  it.each<Key>(['google_ads', 'microsoft_ads', 'google_social'])(
    '%s signs in with PKCE',
    async (key) => {
      const { vendor, state, code } = await start(key);
      const params = await forwarded([
        ['state', state],
        ['code', code],
      ]);
      expect((await finish(params)).location).toBe(OK);
      expect(vendor.requests).toHaveLength(1);
      expect(new URLSearchParams(vendor.requests[0]?.body).get('code_verifier')).not.toBeNull();
    },
  );

  describe.each<[VendorKey, string]>([
    ['meta_ads', CONFIG_ENV],
    ['meta_social', POSTS_CONFIG_ENV],
    ['linkedin_social', 'OAUTH_LINKEDIN_SOCIAL_ID'],
    ['google_social', 'OAUTH_GOOGLE_BUSINESS_SECRET'],
  ])('%s: a variable its sign-in needs, %s, is not set', (key, env) => {
    it.each<[string, string | undefined]>([
      ['missing', undefined],
      ['empty', ''],
      ['blank', ' \t '],
    ])('%s: the start answers oauth_not_configured, no address and no value', async (_n, value) => {
      const vendor = use(key);
      vi.stubEnv(env, value);
      const res = await startCall(key);
      expect(res.status).toBe(422);
      const text = JSON.stringify(res.data);
      expect(text).toContain('oauth_not_configured');
      const at = new URL(ADS[key].oauth?.authorizeUrl ?? '').hostname;
      for (const word of ['https:', 'facebook', at, vendor.clientId, vendor.clientSecret, env]) {
        expect(text).not.toContain(word);
      }
      const states = await withConn('migrator', 'platform', (c) =>
        c.query('select 1 from platform.oauth_states where tenant_id = $1::uuid', [ws.tenantId]),
      );
      expect(states).toEqual([]);
    });

    it('gone after the start: the finish exchanges nothing', async () => {
      const { vendor, state, code } = await start(key);
      vi.stubEnv(env, '');
      const done = await finish([
        ['state', state],
        ['code', code],
      ]);
      expect(done.location).toBe(failedWith('oauth_not_configured'));
      expect(vendor.requests).toEqual([]);
    });
  });

  it('no state and no code in an answer of the finish or in a log line', () => {
    const planted = formsOf('planted', 'planted-');
    expect(needles.length).toBeGreaterThan(0);
    expect(answers.length).toBeGreaterThan(0);
    expect(foundIn(answers.join('\n'), [...needles, ...planted])).toEqual([]);
    expect(foundIn(lines.join('\n'), [...needles, ...planted])).toEqual([]);
  });
});
