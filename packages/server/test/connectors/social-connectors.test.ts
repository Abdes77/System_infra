// The three connectors of posting (design part 58, 3.1 and 7.3, step TPO1S05): what each is, its
// requests byte for byte (`social-golden.json`), and its sign-in, renewal, refusal and revoke through
// both hops against a fake vendor behind the real gate. Then what is kept of an answer: the end of
// the refresh token (`refresh_ends_at`) and only the scopes asked for. The table below is written
// from the design and docs/research/posts-sign-in.md, not from the code under test. Binding, one
// use and the attacks on the callback are in `oauth-dialects.test.ts`.
//
// `social-golden.json` was written by this test: `WRITE_GOLDEN=1 pnpm test <this file>`, only while
// there is no such file. Without the switch the test only compares.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FEATURE_KEYS } from '@erp/config';
import type { Actor } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { Egress, EgressResponse } from '@erp/egress';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  authorizeUrl,
  type ConnectorDef,
  challengeOf,
  createConnection,
  OAUTH_FINISH_PATH,
  oauthClient,
  oauthRedirectUri,
  readOAuthStatus,
  readTokenAnswer,
  refreshConnection,
  revokeRequest,
  revokeTokens,
  type TokenGrant,
  tokenRequest,
} from '../../src/connectors/index.ts';
import { oauthDialect } from '../../src/connectors/oauth/dialects.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  type AdsKey,
  adsConnector,
  adsFeatures,
  SOCIAL_KEYS,
  type SocialKey,
  startAdsVendor,
} from './ads-fake.ts';
import { captureOutput, tenantRows } from './leak-support.ts';
import { formsOf, foundIn, type Needle } from './needles.ts';
import type { FakeVendor } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const CONFIG_ENV = 'POSTS_META_CONFIG_ID';
const CONFIG_ID = '1234567890';
const DAY = 86_400;

const LINKEDIN_SCOPES = [
  'w_organization_social',
  'r_organization_social',
  'rw_organization_admin',
  'w_organization_social_feed',
  'r_organization_social_feed',
];
const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/business.manage';

interface Expected {
  name: string;
  /** The API host first; the order is part of the owner of the secret box. */
  hosts: string[];
  oauth: Record<string, unknown>;
  /** The variables without which nobody signs in. */
  env: string[];
}

const EXPECTED: Readonly<Record<SocialKey, Expected>> = {
  meta_social: {
    name: 'Facebook and Instagram',
    hosts: ['graph.facebook.com', 'www.facebook.com'],
    oauth: {
      flow: 'code',
      authorizeUrl: 'https://www.facebook.com/v27.0/dialog/oauth',
      tokenUrl: 'https://graph.facebook.com/v27.0/oauth/access_token',
      scopes: [],
      extraParams: { override_default_response_type: 'true' },
      clientIdEnv: 'OAUTH_META_ADS_ID',
      clientSecretEnv: 'OAUTH_META_ADS_SECRET',
      clientAuth: 'body',
    },
    env: ['OAUTH_META_ADS_ID', 'OAUTH_META_ADS_SECRET', CONFIG_ENV],
  },
  linkedin_social: {
    name: 'LinkedIn',
    hosts: ['api.linkedin.com', 'www.linkedin.com'],
    oauth: {
      flow: 'code',
      authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
      tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
      scopes: LINKEDIN_SCOPES,
      clientIdEnv: 'OAUTH_LINKEDIN_SOCIAL_ID',
      clientSecretEnv: 'OAUTH_LINKEDIN_SOCIAL_SECRET',
      clientAuth: 'body',
    },
    env: ['OAUTH_LINKEDIN_SOCIAL_ID', 'OAUTH_LINKEDIN_SOCIAL_SECRET'],
  },
  google_social: {
    name: 'Google Business Profile',
    hosts: [
      'mybusiness.googleapis.com',
      'mybusinessaccountmanagement.googleapis.com',
      'mybusinessbusinessinformation.googleapis.com',
      'oauth2.googleapis.com',
      'accounts.google.com',
    ],
    oauth: {
      flow: 'code',
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      revokeUrl: 'https://oauth2.googleapis.com/revoke',
      scopes: [GOOGLE_SCOPE],
      extraParams: { access_type: 'offline', prompt: 'consent' },
      clientIdEnv: 'OAUTH_GOOGLE_BUSINESS_ID',
      clientSecretEnv: 'OAUTH_GOOGLE_BUSINESS_SECRET',
      clientAuth: 'body',
    },
    env: ['OAUTH_GOOGLE_BUSINESS_ID', 'OAUTH_GOOGLE_BUSINESS_SECRET'],
  },
};

/** The connectors of posting, and `google_ads`, which has no dialect. */
type Key = SocialKey | Extract<AdsKey, 'google_ads' | 'linkedin_ads'>;
const KEYS: readonly Key[] = [...SOCIAL_KEYS, 'google_ads', 'linkedin_ads'];
const DEFS = Object.fromEntries(KEYS.map((key) => [key, adsConnector(key)])) as Record<
  Key,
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

describe.each(SOCIAL_KEYS)('%s: the connector', (key) => {
  it('is the row of the design, with the hosts in its order', () => {
    const { name, hosts, oauth } = EXPECTED[key];
    expect(DEFS[key]).toStrictEqual({
      key,
      feature: 'posts.core',
      nameKey: `connectors:${key}.name`,
      hosts: { fixed: hosts },
      settings: [],
      secrets: [],
      operations: [],
      oauth,
    });
    expect(FEATURE_KEYS).toContain('posts.core');
    expect(catalogText(`connectors:${key}.name`)).toBe(name);
  });
});

// ---------- the golden file ----------

const FILE = fileURLToPath(new URL('./social-golden.json', import.meta.url));
const WRITE = process.env.WRITE_GOLDEN === '1';
const VERIFIER = 'golden-verifier.of_TPO1S05~0123456789-abcdefghij';
const CLIENT = { id: 'golden client:1', secret: 'golden+secret/of=this%file&é' };

const outcomeOf = <T>(run: () => T): T | { throws: string } => {
  try {
    return run();
  } catch (error) {
    return { throws: (error as Error).name };
  }
};

/** Every request of a sign-in of the connector, whole. */
function requestsOf(def: ConnectorDef): unknown {
  const token = (grant: TokenGrant) => outcomeOf(() => tokenRequest(def, CLIENT, grant));
  const redirectUri = 'https://app.example.com/api/connections/oauth/callback';
  return {
    authorizeUrl: authorizeUrl(def, {
      clientId: CLIENT.id,
      redirectUri,
      state: 'golden-state-of-TPO1S05-0123456789-abcdefgh',
      challenge: challengeOf(VERIFIER),
    }),
    authorizationCode: token({
      type: 'authorization_code',
      code: 'golden/code+with=odd&chars?é #1',
      verifier: VERIFIER,
      redirectUri,
    }),
    refreshToken: token({ type: 'refresh_token', refreshToken: 'golden/refresh+1=é' }),
    clientCredentials: token({ type: 'client_credentials' }),
    revoke: outcomeOf(() => revokeRequest(def, CLIENT, 'golden/refresh+1=é', 'refresh_token')),
  };
}

it('social-golden.json holds the requests of the three connectors, and is not written over', () => {
  vi.stubEnv(CONFIG_ENV, 'golden&config=1');
  const now = Object.fromEntries(SOCIAL_KEYS.map((key) => [key, requestsOf(DEFS[key])]));
  vi.unstubAllEnvs();
  if (WRITE) {
    expect(existsSync(FILE), 'the golden values never change: the file exists').toBe(false);
    writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
  }
  expect(JSON.parse(JSON.stringify(now))).toStrictEqual(JSON.parse(readFileSync(FILE, 'utf8')));
});

// ---------- what is read of an answer ----------

describe('readTokenAnswer', () => {
  const NOW = new Date('2026-12-25T10:00:00.000Z');
  const read = (
    key: Key | 'meta_ads',
    members: object,
    requested?: string[],
    asked?: string[],
    refresh = false,
  ) => {
    const res = {
      status: 200,
      headers: {},
      body: Buffer.from(JSON.stringify({ access_token: 'a', ...members })),
    } as unknown as EgressResponse;
    const own = adsConnector(key).oauth?.scopes ?? [];
    const result = readTokenAnswer(res, NOW, requested ?? own, oauthDialect(key), {
      asked: asked ?? own,
      refresh,
    });
    if (!result.ok) throw new Error(result.code);
    return result.tokens;
  };

  it.each<[unknown, Date | null | undefined]>([
    [259_200, new Date('2026-12-28T10:00:00.000Z')],
    ['259200', new Date('2026-12-28T10:00:00.000Z')],
    [1, new Date('2026-12-25T10:00:01.000Z')],
    [undefined, undefined],
    [null, undefined],
    ...[0, -1, 1.5, 'soon', '', '-1', true, [], {}, 2_147_483_648, 1e300].map(
      (value): [unknown, null] => [value, null],
    ),
  ])('refresh_token_expires_in %j', (value, expected) => {
    const members = { refresh_token: 'r', refresh_token_expires_in: value };
    for (const key of ['linkedin_social', 'google_social'] as const) {
      const tokens = read(key, members);
      expect(tokens.refreshEndsAt, key).toStrictEqual(expected);
      expect(tokens.refreshToken, key).toBe('r');
    }
    for (const key of ['google_ads', 'linkedin_ads', 'meta_ads', 'meta_social'] as const) {
      expect(read(key, members), key).not.toHaveProperty('refreshEndsAt');
    }
  });

  const [w, r, rw, wf, rf] = LINKEDIN_SCOPES;
  it.each<[string, string, string[]]>([
    ['all five between blanks', LINKEDIN_SCOPES.join(' '), LINKEDIN_SCOPES],
    ['all five between commas', LINKEDIN_SCOPES.join(','), LINKEDIN_SCOPES],
    ['commas and blanks', LINKEDIN_SCOPES.join(', '), LINKEDIN_SCOPES],
    ['another order, one twice', [rf, wf, rw, r, w, rf].join(' '), LINKEDIN_SCOPES],
    ['a word nobody asked for', `${w} email ${r}`, [w, r] as string[]],
    ['a word that is no scope', `${w},"em\\ail",${r}`, [w, r] as string[]],
    ['part of a name, other case', `w_organization ${r?.toUpperCase()} ${wf}s`, []],
    ['none', '', []],
  ])('linkedin_social, scope: %s', (_name, scope, expected) => {
    expect(read('linkedin_social', { scope }).scopes).toEqual(expected);
  });

  it('keeps to what the connector asks for, not to what the row holds', () => {
    const scope = LINKEDIN_SCOPES.join(' ');
    expect(read('linkedin_social', { scope }, [w as string]).scopes).toEqual(LINKEDIN_SCOPES);
    // No `scope`: what was granted stays.
    expect(read('linkedin_social', {}, [w as string]).scopes).toEqual([w]);
  });

  it('a renewal whose scope cannot be read keeps the scopes held, a sign-in is refused', () => {
    const held = [w as string];
    for (const scope of [5, ['a'], {}, true]) {
      const members = { scope, refresh_token: 'r', refresh_token_expires_in: 60 };
      const tokens = read('linkedin_social', members, held, LINKEDIN_SCOPES, true);
      expect(tokens).toMatchObject({ accessToken: 'a', refreshToken: 'r', scopes: held });
      expect(tokens.refreshEndsAt).toEqual(new Date(NOW.getTime() + 60_000));
      expect(() => read('linkedin_social', members)).toThrow('oauth_bad_answer');
    }
    // Longer than a sign-in may name: read all the same, and still only our own words.
    const long = `${'x'.repeat(5000)},${LINKEDIN_SCOPES.join(',')}`;
    expect(read('linkedin_social', { scope: long }, held, LINKEDIN_SCOPES, true).scopes).toEqual(
      LINKEDIN_SCOPES,
    );
    expect(() => read('linkedin_social', { scope: long })).toThrow('oauth_bad_answer');
  });

  it('a scope asked for that repeats what was sent is dropped, as for every other connector', () => {
    const def = adsConnector('linkedin_social');
    const body = { access_token: 'a', scope: LINKEDIN_SCOPES.join(',') };
    const res = {
      status: 200,
      headers: {},
      body: Buffer.from(JSON.stringify(body)),
    } as unknown as EgressResponse;
    const own = def.oauth?.scopes ?? [];
    const of = (sent: { sent?: string[]; platform?: string[] }) => {
      const result = readTokenAnswer(res, NOW, own, oauthDialect(def.key), { ...sent, asked: own });
      return result.ok ? result.tokens.scopes : result.code;
    };
    expect(of({})).toEqual(LINKEDIN_SCOPES);
    expect(of({ sent: ['rw_organization_admin'] })).toEqual([w, r, wf, rf]);
    expect(of({ platform: ['rw_organization_admin'] })).toEqual([w, r, wf, rf]);
  });

  it('Meta is asked for no scope, so none is kept; the other connectors keep every word', () => {
    expect(read('meta_social', { scope: 'pages_show_list,email openid' }).scopes).toEqual([]);
    expect(read('google_social', { scope: `openid ${GOOGLE_SCOPE}` }).scopes).toEqual([
      GOOGLE_SCOPE,
    ]);
    for (const key of ['meta_ads', 'google_ads', 'linkedin_ads'] as const) {
      expect(read(key, { scope: 'one,two three' }).scopes, key).toEqual(['one,two', 'three']);
    }
  });
});

// ---------- against the vendors ----------

describe('the connectors in a workspace', () => {
  const app = testApp();
  const vendors = {} as Record<Key, FakeVendor>;
  let ws: Workspace;
  let actor: Actor;
  let features: string[];
  /** What the vendor's next token answers hold beside the fake's own members; undefined removes. */
  let extra: Record<string, unknown> = {};

  const run = newId().replaceAll('-', '').slice(-12);
  /** Vendor texts that may stand nowhere. */
  const SCOPE_WORD = `tpo1s05-scope-${run}`;
  const VENDOR_TEXT = `tpo1s05-text-${run}`;
  const CLIENT_SECRETS: string[] = [];
  /** Every token a vendor gave in this file. */
  const tokens = new Set<string>();
  const answers: string[] = [];
  const errors: string[] = [];
  const consoleLines: string[] = [];
  const streamWrites: string[] = [];
  const CANARY = `tpo1s05-canary-${run}`;

  /** The vendor's gate, with `extra` in each good token answer, slow enough for others to come. */
  const gateOf = (vendor: FakeVendor, slowMs = 0): Egress => ({
    check: (url, policy) => vendor.gate.check(url, policy),
    async request(req, policy) {
      const res = await vendor.gate.request(req, policy);
      if (slowMs > 0) await new Promise((resolve) => setTimeout(resolve, slowMs));
      if (res.status !== 200 || res.body.length === 0) return res;
      const body = { ...JSON.parse(Buffer.from(res.body).toString('utf8')), ...extra };
      for (const name of ['access_token', 'refresh_token']) {
        if (typeof body[name] === 'string') tokens.add(body[name]);
      }
      return { ...res, body: Buffer.from(JSON.stringify(body)) };
    },
  });

  beforeAll(async () => {
    captureOutput({ canary: CANARY, consoleLines, streamWrites });
    const redirectUri = oauthRedirectUri() as string;
    for (const key of KEYS) {
      vendors[key] = await startAdsVendor(DEFS[key], redirectUri);
      CLIENT_SECRETS.push(vendors[key].clientSecret);
    }
    ws = await crmWorkspace();
    const on = Object.assign({}, ...KEYS.map((key) => adsFeatures(DEFS[key])));
    features = Object.keys(on);
    await overrideFeatures(ws.tenantId, on);
    actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'tpo1s05' };
  }, 120_000);

  afterEach(() => {
    vi.unstubAllEnvs();
    extra = {};
  });

  afterAll(async () => {
    setEgressForTests(null);
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    for (const vendor of Object.values(vendors)) await vendor.close();
  });

  /** The connector's vendor behind the gate, and the variables of its sign-in. */
  function use(key: Key, slowMs = 0): FakeVendor {
    const vendor = vendors[key];
    vendor.reset();
    setEgressForTests(gateOf(vendor, slowMs));
    vendor.stubClientEnv(DEFS[key]);
    vi.stubEnv(CONFIG_ENV, CONFIG_ID);
    // What is known of the vendors' answers: LinkedIn has no `token_type`, Meta no lifetime.
    if (key.startsWith('linkedin')) vendor.mode.tokenType = null;
    if (key === 'meta_social') vendor.mode.expiresIn = null;
    return vendor;
  }

  async function connectionOf(key: Key): Promise<string> {
    const id = newId();
    const name = `s_${id.replaceAll('-', '').slice(-12)}`;
    await createConnection(
      ws.db,
      actor,
      { id, key: name, name: 'Sign-in', connector: key, settings: {} },
      { features },
    );
    return id;
  }

  const admin = () => app.as(ws.members.admin.session, ws.host);

  async function start(id: string) {
    const res = await answer<{ url: string }>(
      admin().call('connections.oauth.start', { connectionId: id }),
    );
    return { status: res.status, text: JSON.stringify(res.data), url: res.data.url };
  }

  /** A whole sign-in through the client API: where the browser ends. */
  async function signIn(key: Key, id: string): Promise<string | null> {
    const started = await start(id);
    expect(started.status, started.text).toBe(200);
    const params = new URL(started.url).searchParams;
    const code = vendors[key].issueCode(params.get('code_challenge') ?? '');
    const back = new URLSearchParams({ state: params.get('state') ?? '', code });
    const done = await admin().get(`${OAUTH_FINISH_PATH}?${back}`);
    const location = done.headers.get('location');
    answers.push(`${location}\n${await done.text()}`);
    return location;
  }
  const OK = '/settings/connections?oauth=ok';

  /** Renews the connection's token, whatever time it has left. */
  async function renew(id: string) {
    await age(id, 30);
    const result = await refreshConnection(ws.db, actor, id, { within: 60, features });
    answers.push(JSON.stringify(result));
    return result;
  }

  async function asMigrator(sql: string, params: unknown[]): Promise<Record<string, unknown>[]> {
    return withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query(sql, params);
      await c.query('commit');
      return rows as Record<string, unknown>[];
    });
  }

  /** The access token ends in `seconds` from now. */
  const age = (id: string, seconds: number) =>
    asMigrator(
      `update tenant.integration_oauth set expires_at = now() + make_interval(secs => $2::int)
        where connection_id = $1::uuid`,
      [id, seconds],
    );

  interface Row {
    refresh_ends_at: Date | null;
    refreshed_at: Date | null;
    expires_at: Date | null;
    refresh_failed_at: Date | null;
    refresh_failed_code: string | null;
    refresh_retry_at: Date | null;
    refresh_tries: number;
    refresh_refused_code: string | null;
    refresh_away_since: Date | null;
    scopes: string[];
  }
  async function rowOf(id: string): Promise<Row> {
    const [row] = await asMigrator(
      'select * from tenant.integration_oauth where connection_id = $1::uuid',
      [id],
    );
    return row as unknown as Row;
  }

  /** The seconds from now to a stored time. */
  const left = (at: Date | null) => (at === null ? null : (at.getTime() - Date.now()) / 1000);
  /** A stored time is `seconds` from now, up to a minute of the test's own running. */
  const expectLeft = (at: Date | null, seconds: number) => {
    expect(at).toBeInstanceOf(Date);
    expect(Math.abs((left(at) ?? 0) - seconds)).toBeLessThan(60);
  };

  const sent = (vendor: FakeVendor) =>
    vendor.requests.map((r) => `${r.method} https://${r.headers.host}${r.url}`);

  describe.each(SOCIAL_KEYS)('%s', (key) => {
    const def = DEFS[key];
    const pkce = key === 'google_social';

    it('signs in: the address, the exchange, and what is stored', async () => {
      const vendor = use(key);
      const id = await connectionOf(key);
      const { url } = await start(id);
      const params = new URL(url).searchParams;
      expect(params.has('code_challenge')).toBe(pkce);
      expect(params.get('code_challenge_method')).toBe(pkce ? 'S256' : null);
      expect(params.get('config_id')).toBe(key === 'meta_social' ? CONFIG_ID : null);
      expect(params.has('include_granted_scopes')).toBe(false);
      expect(await signIn(key, id)).toBe(OK);
      expect(sent(vendor)).toEqual([`POST ${EXPECTED[key].oauth.tokenUrl}`]);
      expect(new URLSearchParams(vendor.requests[0]?.body).has('code_verifier')).toBe(pkce);
      const status = await readOAuthStatus(ws.db, id);
      expect(status).toMatchObject({ connected: true, scopes: def.oauth?.scopes });
      expect((await rowOf(id)).refresh_ends_at).toBeNull();
      if (key === 'meta_social') expect(status?.expiresAt).toBeNull();
    });

    it('a renewal: one request with the refresh token; Meta gives none', async () => {
      const vendor = use(key);
      const id = await connectionOf(key);
      expect(await signIn(key, id)).toBe(OK);
      const [refreshToken] = vendor.live.refresh;
      vendor.requests.length = 0;
      if (key === 'meta_social') {
        // A token without an end is never renewed.
        expect(refreshToken).toBeUndefined();
        expect(await refreshConnection(ws.db, actor, id, { within: DAY, features })).toEqual({
          ok: true,
          refreshed: false,
        });
        expect(vendor.requests).toEqual([]);
        return;
      }
      expect(await renew(id)).toEqual({ ok: true, refreshed: true });
      expect(sent(vendor)).toEqual([`POST ${EXPECTED[key].oauth.tokenUrl}`]);
      expect([...new URLSearchParams(vendor.requests[0]?.body)]).toEqual([
        ['grant_type', 'refresh_token'],
        ['refresh_token', refreshToken],
        ['client_id', vendor.clientId],
        ['client_secret', vendor.clientSecret],
      ]);
      expectLeft((await rowOf(id)).expires_at, 3600);
    });

    it('a refusal, at the sign-in and at a renewal: a code, never the text of the vendor', async () => {
      const vendor = use(key);
      const id = await connectionOf(key);
      const error = { status: 400, error: 'invalid_request', description: VENDOR_TEXT };
      vendor.mode.error = error;
      expect(await signIn(key, id)).toBe(
        '/settings/connections?oauth=failed&code=oauth_invalid_request',
      );
      expect(await readOAuthStatus(ws.db, id)).toBeNull();
      if (key === 'meta_social') return;
      vendor.mode.error = null;
      extra = { refresh_token_expires_in: 3 * DAY };
      expect(await signIn(key, id)).toBe(OK);
      vendor.mode.error = error;
      extra = {};
      const { refresh_ends_at } = await rowOf(id);
      expectLeft(refresh_ends_at, 3 * DAY);
      // A fault of ours at Google; at LinkedIn it can be a dead token too. Both pause, nobody is told.
      expect(await renew(id)).toEqual({ ok: false, code: 'oauth_refresh_paused', transient: true });
      expect(await rowOf(id)).toMatchObject({
        refresh_failed_at: null,
        refresh_failed_code: null,
        refresh_refused_code: 'oauth_invalid_request',
        refresh_tries: 1,
        refresh_ends_at,
      });
      // When the pause is over: a dead token ends the sign-in, and only a new one heals it.
      await asMigrator(
        'update tenant.integration_oauth set refresh_retry_at = now() where connection_id = $1::uuid',
        [id],
      );
      vendor.mode.error = { ...error, error: 'invalid_grant' };
      const failed = { ok: false, code: 'oauth_refresh_failed', transient: false };
      expect(await renew(id)).toEqual(failed);
      expect(await rowOf(id)).toMatchObject({
        refresh_failed_code: 'oauth_invalid_grant',
        refresh_retry_at: null,
        refresh_ends_at,
      });
    });

    it.each(EXPECTED[key].env)('without %s: no client, no sign-in, no request', async (name) => {
      const vendor = use(key);
      const id = await connectionOf(key);
      expect(oauthClient(def)).toEqual({ id: vendor.clientId, secret: vendor.clientSecret });
      for (const value of [undefined, '', ' \t']) {
        vi.stubEnv(name, value);
        expect(oauthClient(def)).toBeNull();
        const { status, text } = await start(id);
        expect(status).toBe(422);
        expect(text).toContain('oauth_not_configured');
        for (const word of ['https:', name, vendor.clientSecret]) expect(text).not.toContain(word);
      }
      expect(vendor.requests).toEqual([]);
    });

    it('the revoke: at Google with the refresh token, at the others none', async () => {
      const vendor = use(key);
      const id = await connectionOf(key);
      expect(await signIn(key, id)).toBe(OK);
      const [refreshToken] = vendor.live.refresh;
      vendor.requests.length = 0;
      if (key !== 'google_social') {
        expect(def.oauth).not.toHaveProperty('revokeUrl');
        expect(await revokeTokens(ws.db, id)).toBe('none');
        expect(vendor.requests).toEqual([]);
        return;
      }
      expect(await revokeTokens(ws.db, id)).toBe('ok');
      expect(sent(vendor)).toEqual(['POST https://oauth2.googleapis.com/revoke']);
      expect(new URLSearchParams(vendor.requests[0]?.body).get('token')).toBe(refreshToken);
      expect(vendor.live.refresh.size).toBe(0);
    });
  });

  it('LinkedIn without a refresh token: stored until the access token ends, no end beside it', async () => {
    const vendor = use('linkedin_social');
    vendor.mode.expiresIn = 60 * DAY;
    const id = await connectionOf('linkedin_social');
    // An end without its token is the end of nothing.
    extra = { refresh_token: undefined, refresh_token_expires_in: 365 * DAY };
    expect(await signIn('linkedin_social', id)).toBe(OK);
    const row = await rowOf(id);
    expectLeft(row.expires_at, 60 * DAY);
    expect(row.refresh_ends_at).toBeNull();
    expect(row.refresh_failed_at).toBeNull();
    expect((await readOAuthStatus(ws.db, id))?.connected).toBe(true);
  });

  describe.each(['linkedin_social', 'google_social'] as const)('%s: refresh_ends_at', (key) => {
    it('follows the answers that name an end, and only a new sign-in takes it away', async () => {
      use(key);
      const id = await connectionOf(key);
      extra = { refresh_token_expires_in: 3 * DAY };
      expect(await signIn(key, id)).toBe(OK);
      const first = (await rowOf(id)).refresh_ends_at;
      expectLeft(first, 3 * DAY);

      extra = {};
      for (let i = 0; i < 2; i += 1) {
        expect(await renew(id)).toEqual({ ok: true, refreshed: true });
        expect((await rowOf(id)).refresh_ends_at).toEqual(first);
      }
      // Google's renewal gives no refresh token again: the old one and its end stay.
      extra = { refresh_token: undefined };
      expect(await renew(id)).toEqual({ ok: true, refreshed: true });
      expect((await rowOf(id)).refresh_ends_at).toEqual(first);
    });

    it('a renewal that names an end stores it; a second sign-in without one clears it', async () => {
      use(key);
      const id = await connectionOf(key);
      extra = { refresh_token_expires_in: 3 * DAY };
      expect(await signIn(key, id)).toBe(OK);
      extra = { refresh_token_expires_in: 2 * DAY };
      expect(await renew(id)).toEqual({ ok: true, refreshed: true });
      expectLeft((await rowOf(id)).refresh_ends_at, 2 * DAY);
      extra = {};
      expect(await signIn(key, id)).toBe(OK);
      expect((await rowOf(id)).refresh_ends_at).toBeNull();
      // A renewal may name the first one.
      extra = { refresh_token_expires_in: '86400' };
      expect(await renew(id)).toEqual({ ok: true, refreshed: true });
      expectLeft((await rowOf(id)).refresh_ends_at, DAY);
    });

    it.each([0, -1, 1.5, 'soon'])('%j counts as not named, and refuses nothing', async (value) => {
      use(key);
      const id = await connectionOf(key);
      const lines = () =>
        consoleLines.filter((line) => line.includes('connections.oauth.refresh_end_unreadable'));
      const before = lines().length;

      // At a first sign-in.
      extra = { refresh_token_expires_in: value };
      expect(await signIn(key, id)).toBe(OK);
      expect(await rowOf(id)).toMatchObject({ refresh_ends_at: null, refresh_failed_at: null });

      // At a renewal, over a stored end.
      extra = { refresh_token_expires_in: 3 * DAY };
      expect(await renew(id)).toEqual({ ok: true, refreshed: true });
      const stored = (await rowOf(id)).refresh_ends_at;
      expectLeft(stored, 3 * DAY);
      extra = { refresh_token_expires_in: value };
      expect(await renew(id)).toEqual({ ok: true, refreshed: true });
      expect(await rowOf(id)).toMatchObject({ refresh_ends_at: stored, refresh_failed_at: null });

      // At a second sign-in, over the same end, which belongs to the old grant.
      expect(await signIn(key, id)).toBe(OK);
      expect(await rowOf(id)).toMatchObject({ refresh_ends_at: null, refresh_failed_at: null });

      const line = `error: connections.oauth.refresh_end_unreadable { connector: '${key}' }`;
      expect(lines().slice(before)).toEqual([line, line, line]);
    });
  });

  describe.each(['linkedin_social', 'google_social'] as const)(
    '%s: a renewal in bad hours',
    (key) => {
      it('a vendor that is away: no mark, a wait from the third on, the end and the scopes stay', async () => {
        const vendor = use(key);
        const id = await connectionOf(key);
        extra = { refresh_token_expires_in: 3 * DAY };
        expect(await signIn(key, id)).toBe(OK);
        const { refresh_ends_at, scopes } = await rowOf(id);
        extra = {};
        vendor.mode.error = { status: 503, error: 'server_error' };
        for (let i = 0; i < 3; i += 1) {
          expect(await renew(id)).toEqual({ ok: false, code: 'http_503', transient: true });
        }
        const away = await rowOf(id);
        expect(away).toMatchObject({ refresh_failed_at: null, refresh_ends_at, scopes });
        expect(away.refresh_away_since).toBeInstanceOf(Date);
        vendor.requests.length = 0;
        expect(await renew(id)).toEqual({
          ok: false,
          code: 'oauth_refresh_unavailable',
          transient: true,
        });
        expect(vendor.requests).toEqual([]);

        vendor.mode.error = null;
        await asMigrator(
          'update tenant.integration_oauth set refresh_retry_at = now() where connection_id = $1::uuid',
          [id],
        );
        expect(await renew(id)).toEqual({ ok: true, refreshed: true });
        expect(await rowOf(id)).toMatchObject({
          refresh_away_since: null,
          refresh_tries: 0,
          refresh_ends_at,
          scopes,
        });
      });

      it('an answer with nothing but a good access token: stored, the refresh token held stays', async () => {
        const vendor = use(key);
        vendor.mode.rotate = false;
        const id = await connectionOf(key);
        extra = { refresh_token_expires_in: 3 * DAY };
        expect(await signIn(key, id)).toBe(OK);
        const { refresh_ends_at, scopes } = await rowOf(id);
        // A refresh token with a control character is none (and, not being empty, it is looked for below).
        const bad = `unusable\u0007${run}`;
        extra = { token_type: 'mac', expires_in: 'soon', refresh_token: bad, scope: 5 };
        expect(await renew(id)).toEqual({ ok: true, refreshed: true });
        const row = await rowOf(id);
        expect(row).toMatchObject({ refresh_ends_at, scopes, refresh_failed_at: null });
        expectLeft(row.expires_at, 3600);
        extra = {};
        vendor.requests.length = 0;
        expect(await renew(id)).toEqual({ ok: true, refreshed: true });
        const [refreshToken] = vendor.live.refresh;
        expect(refreshToken).toBeDefined();
        expect(new URLSearchParams(vendor.requests[0]?.body).get('refresh_token')).toBe(
          refreshToken,
        );
      });
    },
  );

  it('LinkedIn says in its words that the refresh token is dead: marked at once, no pause', async () => {
    const vendor = use('linkedin_social');
    const id = await connectionOf('linkedin_social');
    expect(await signIn('linkedin_social', id)).toBe(OK);
    vendor.mode.error = {
      status: 400,
      error: 'invalid_request',
      description:
        'The provided authorization grant or refresh token is invalid, expired or revoked.',
    };
    const failed = { ok: false, code: 'oauth_refresh_failed', transient: false };
    expect(await renew(id)).toEqual(failed);
    expect(await rowOf(id)).toMatchObject({
      refresh_failed_code: 'oauth_invalid_grant',
      refresh_retry_at: null,
    });
  });

  /** Lets the renewal of `id` reach the vendor, does `meanwhile`, and hands it the answer only then. */
  async function renewWhile(key: Key, id: string, meanwhile: () => Promise<void>) {
    const gate = gateOf(vendors[key]);
    let went = () => {};
    const isOut = new Promise<void>((resolve) => {
      went = resolve;
    });
    let go = () => {};
    const isDone = new Promise<void>((resolve) => {
      go = resolve;
    });
    setEgressForTests({
      check: gate.check,
      async request(req, policy) {
        const res = await gate.request(req, policy);
        if (!String(req.body).includes('grant_type=refresh_token')) return res;
        went();
        await isDone;
        return res;
      },
    });
    const renewal = renew(id);
    await isOut;
    try {
      await meanwhile();
    } finally {
      go();
    }
    return renewal;
  }

  describe.each(['linkedin_social', 'google_social'] as const)(
    '%s: while a renewal is at the vendor',
    (key) => {
      it('a new sign-in wins: its end and its token stay, the late answer is dropped', async () => {
        const vendor = use(key);
        const id = await connectionOf(key);
        extra = { refresh_token_expires_in: 3 * DAY };
        expect(await signIn(key, id)).toBe(OK);
        extra = { refresh_token_expires_in: 9 * DAY };
        const result = await renewWhile(key, id, async () => {
          extra = { refresh_token_expires_in: 5 * DAY };
          expect(await signIn(key, id)).toBe(OK);
        });
        expect(result).toEqual({ ok: false, code: 'oauth_refresh_busy', transient: true });
        const row = await rowOf(id);
        expectLeft(row.refresh_ends_at, 5 * DAY);
        expect(row).toMatchObject({ refreshed_at: null, refresh_failed_at: null });
        // The token of the sign-in, the last one given, is the one renewed next.
        const last = [...vendor.live.refresh].at(-1);
        vendor.requests.length = 0;
        expect(await renew(id)).toEqual({ ok: true, refreshed: true });
        expect(new URLSearchParams(vendor.requests[0]?.body).get('refresh_token')).toBe(last);
      });

      it.each([
        ['new tokens', null],
        ['a dead token', { status: 400, error: 'invalid_grant' }],
        ['a fault of ours', { status: 401, error: 'invalid_client' }],
        ['a vendor that is away', { status: 503, error: 'server_error' }],
      ])('a row that got another connector takes nothing of %s', async (_name, error) => {
        const vendor = use(key);
        const id = await connectionOf(key);
        extra = { refresh_token_expires_in: 3 * DAY };
        expect(await signIn(key, id)).toBe(OK);
        const stable = async () => {
          const { expires_at: _, ...row } = await rowOf(id);
          return row;
        };
        const before = await stable();
        extra = { refresh_token_expires_in: 9 * DAY, scope: '' };
        vendor.mode.error = error;
        const result = await renewWhile(key, id, async () => {
          await asMigrator(
            'update tenant.integration_connections set connector = $2 where id = $1::uuid',
            [id, 'google_calendar'],
          );
        });
        expect(result).toEqual({ ok: false, code: 'secrets_unavailable', transient: false });
        expect(await stable()).toEqual(before);
      });
    },
  );

  it.each(['google_ads', 'linkedin_ads'] as const)(
    '%s, whose dialect does not read it: no end is ever stored, and its scopes stay as they came',
    async (key) => {
      const vendor = use(key);
      vendor.mode.scope = 'one two,three';
      const id = await connectionOf(key);
      extra = { refresh_token_expires_in: 3 * DAY };
      expect(await signIn(key, id)).toBe(OK);
      expect(await rowOf(id)).toMatchObject({
        refresh_ends_at: null,
        scopes: ['one', 'two,three'],
      });
      expect(await renew(id)).toEqual({ ok: true, refreshed: true });
      expect(await rowOf(id)).toMatchObject({
        refresh_ends_at: null,
        scopes: ['one', 'two,three'],
      });
      extra = { refresh_token_expires_in: 'soon' };
      const lines = consoleLines.length;
      expect(await renew(id)).toEqual({ ok: true, refreshed: true });
      expect(consoleLines).toHaveLength(lines);
    },
  );

  it.each(['linkedin_social', 'google_social'] as const)(
    '%s: 20 calls at once on a token that ends in two minutes make one request',
    async (key) => {
      const vendor = use(key, 300);
      const id = await connectionOf(key);
      expect(await signIn(key, id)).toBe(OK);
      await age(id, 120);
      vendor.requests.length = 0;
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          refreshConnection(ws.db, actor, id, { within: 300, features }),
        ),
      );
      expect(results).toEqual(Array.from({ length: 20 }, () => ({ ok: true, refreshed: true })));
      expect(sent(vendor)).toEqual([`POST ${EXPECTED[key].oauth.tokenUrl}`]);
      expect(await rowOf(id)).toMatchObject({ refresh_failed_at: null, refresh_lease_id: null });
    },
  );

  it.each([
    ['blanks', ' '],
    ['commas', ','],
  ])('a word nobody asked for, between %s, is not kept', async (_name, by) => {
    for (const key of SOCIAL_KEYS) {
      const vendor = use(key);
      const asked = DEFS[key].oauth?.scopes ?? [];
      const [head = 'pages_show_list', ...rest] = asked;
      vendor.mode.scope = [head, SCOPE_WORD, ...rest].join(by);
      extra = { error_description: VENDOR_TEXT, note: VENDOR_TEXT };
      const id = await connectionOf(key);
      expect(await signIn(key, id)).toBe(OK);
      expect((await rowOf(id)).scopes, key).toEqual(asked);
      if (key === 'meta_social') continue;
      expect(await renew(id)).toEqual({ ok: true, refreshed: true });
      expect((await rowOf(id)).scopes, key).toEqual(asked);
    }
  });

  it('a renewal that names more of the scopes asked for than the row holds stores them', async () => {
    const vendor = use('linkedin_social');
    const id = await connectionOf('linkedin_social');
    vendor.mode.scope = 'r_organization_social';
    expect(await signIn('linkedin_social', id)).toBe(OK);
    expect((await rowOf(id)).scopes).toEqual(['r_organization_social']);
    vendor.mode.scope = LINKEDIN_SCOPES.join(',');
    expect(await renew(id)).toEqual({ ok: true, refreshed: true });
    expect((await rowOf(id)).scopes).toEqual(LINKEDIN_SCOPES);
  });

  it('an answer that cannot be read is a code, thrown nowhere', async () => {
    for (const key of SOCIAL_KEYS) {
      use(key);
      const id = await connectionOf(key);
      extra = { token_type: VENDOR_TEXT };
      const location = await signIn(key, id).catch((error: unknown) => {
        errors.push(String((error as Error).stack));
        return 'thrown';
      });
      expect(location, key).toBe('/settings/connections?oauth=failed&code=oauth_bad_answer');
    }
    expect(errors).toEqual([]);
  });

  it('no token, secret or text of a vendor in an answer, a log line or a row of the workspace', async () => {
    const needles: Needle[] = [
      ...formsOf('scope word', SCOPE_WORD),
      ...formsOf('vendor text', VENDOR_TEXT),
      ...CLIENT_SECRETS.flatMap((s) => formsOf('client secret', s)),
      ...[...tokens].flatMap((t) => formsOf('token', t)),
    ];
    expect(tokens.size).toBeGreaterThan(40);
    expect(answers.length).toBeGreaterThan(40);
    expect(foundIn(answers.join('\n'), needles)).toEqual([]);

    // The boxes hold the tokens, sealed: no form of them shows there either.
    const rows = await tenantRows(ws.tenantId);
    for (const { where, text } of rows) expect(foundIn(text, needles), where).toEqual([]);
    const all = rows.map((r) => r.text).join('\n');
    // Live: the sinks hold what they should.
    for (const word of [
      'connection.oauth.connect',
      'connection.oauth.refreshed',
      'oauth_invalid_request',
      'rw_organization_admin',
    ]) {
      expect(all).toContain(word);
    }

    console.error(CANARY);
    process.stdout.write(`${CANARY}\n`);
    expect(consoleLines.join('\n')).toContain(CANARY);
    expect(streamWrites.join('\n')).toContain(CANARY);
    expect(foundIn([...consoleLines, ...streamWrites].join('\n'), needles)).toEqual([]);
  });
});
