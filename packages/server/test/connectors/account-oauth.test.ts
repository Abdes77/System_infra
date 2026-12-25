// OAuth on account hosts (docs/design/part-40-sources.md 6.1): the cases O01 to O06 and O09 to O12
// of `account-cases.ts`; O07 and O08 are in `../isolation/account-hosts.test.ts`. O06 and O12 are
// read as the brief of TIMPVHS03 says: a refresh whose connection was moved by an update answers
// `oauth_refresh_busy`, and the swap of O12 is tried before and during the exchange.
//
// The vendor answers `/token` and `/revoke` on every one of its hosts, so nothing here trusts an
// outcome alone: `seen` says which host got a request and which secrets came with it, `asked` what
// the gate was asked for. Nothing sleeps: a token answer waits in `vendor.hold()`, a claim in
// `stopBeforeClaim`.
import type { JsonObject } from '@erp/config';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { EgressError } from '@erp/egress';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type AccountHosts,
  authorizeUrl,
  type ConnectorDef,
  ConnectorInputError,
  type ConnectorOAuth,
  callConnector,
  challengeOf,
  claimRefreshLease,
  defineConnector,
  getConnector,
  newState,
  newVerifier,
  OAuthHostChangedError,
  OAuthLeaseLostError,
  type OAuthRequest,
  oauthStateOwner,
  openSecrets,
  readConnection,
  refreshConnection,
  revokeRequest,
  revokeTokens,
  type SecretBox,
  SecretsUnavailableError,
  sealSecrets,
  stateHash,
  storeTokens,
  tokenRequest,
} from '../../src/connectors/index.ts';
import { openTokens } from '../../src/connectors/oauth/store.ts';
import { refreshOAuthConnections } from '../../src/jobs/connections-oauth-refresh.ts';
import {
  type AccountVendor,
  type AccountWorkspace,
  accountWorkspace,
  GOOD_NAMES,
  settingsFrom,
  startAccountVendor,
  stopBeforeClaim,
  type VendorClient,
} from './account-support.ts';

const SITE = 'timpvhs03.example.test';
const NAME = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';

/** Zoho's shape: a data centre per choice, and two of them with one accounts host. */
const REGIONS = {
  eu: { api: `api-eu.${SITE}`, oauth: `accounts-eu.${SITE}` },
  sa: { api: `api-sa.${SITE}`, oauth: `accounts-us.${SITE}` },
  us: { api: `api-us.${SITE}`, oauth: `accounts-us.${SITE}` },
} as const;
/** No sign-in host of its own: `{api}` and `{oauth}` are one. */
const LABS = { one: { api: `lab-one.${SITE}` }, two: { api: `lab-two.${SITE}` } } as const;
/** Pipedrive's shape: a name before the ending, and one sign-in host for all. */
const COMPANY_SUFFIX = `.company.${SITE}`;
const COMPANY_OAUTH = `oauth.${SITE}`;
const companyHost = (name: string) => `${name}${COMPANY_SUFFIX}`;
/** The vendors with fixed hosts of O12. */
const FIRST = `first.${SITE}`;
const SECOND = `second.${SITE}`;

const regions: AccountHosts = { setting: 'region', choices: { ...REGIONS } };
const labs: AccountHosts = { setting: 'region', choices: { ...LABS } };
const companies: AccountHosts = {
  setting: 'account',
  label: { pattern: NAME, suffix: COMPANY_SUFFIX, oauth: COMPANY_OAUTH },
};

// ---------- definitions ----------

const labelKey = 'connectors:x.y';
const ENV = {
  clientIdEnv: 'OAUTH_TIMPVHS03_CLIENT_ID',
  clientSecretEnv: 'OAUTH_TIMPVHS03_CLIENT_SECRET',
};
const SECOND_ENV = {
  clientIdEnv: 'OAUTH_TIMPVHS03_SECOND_CLIENT_ID',
  clientSecretEnv: 'OAUTH_TIMPVHS03_SECOND_CLIENT_SECRET',
};

const codeFlow = (host: string, over: Partial<ConnectorOAuth> = {}): ConnectorOAuth => ({
  flow: 'code',
  authorizeUrl: `https://${host}/authorize`,
  tokenUrl: `https://${host}/token`,
  revokeUrl: `https://${host}/revoke`,
  scopes: ['read'],
  ...ENV,
  ...over,
});

function settingsOf(hosts: ConnectorDef['hosts']): ConnectorDef['settings'] {
  if (!('account' in hosts)) return [];
  const { setting, choices } = hosts.account;
  return [
    choices === undefined
      ? { name: setting, type: 'text', labelKey, required: true, max: 300 }
      : { name: setting, type: 'choice', labelKey, required: true, options: Object.keys(choices) },
    { name: 'tenantId', type: 'text', labelKey },
  ];
}

let made = 0;
function definition(
  hosts: ConnectorDef['hosts'],
  oauth: ConnectorOAuth,
  over: Partial<ConnectorDef> = {},
): ConnectorDef {
  made += 1;
  return {
    key: `timpvhs03_${made}`,
    feature: 'connectors.http',
    nameKey: labelKey,
    hosts,
    settings: settingsOf(hosts),
    secrets: [],
    operations: [
      {
        key: 'me',
        labelKey,
        input: [],
        output: [],
        build: (conn) => ({
          method: 'GET',
          url: `https://${conn.host}/api/me`,
          headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
        }),
        read: () => ({}),
      },
    ],
    test: { operation: 'me', input: {} },
    oauth,
    ...over,
  };
}

const regionDef = defineConnector(definition({ account: regions }, codeFlow('{oauth}')));
const labDef = defineConnector(definition({ account: labs }, codeFlow('{api}')));
const companyDef = defineConnector(definition({ account: companies }, codeFlow('{oauth}')));
const firstDef = defineConnector(definition({ fixed: [FIRST] }, codeFlow(FIRST)));
const secondDef = defineConnector(
  definition({ fixed: [SECOND] }, codeFlow(SECOND, { ...SECOND_ENV })),
);
/** The second vendor's connector of the other flow. */
const secondCcDef = defineConnector(
  definition(
    { fixed: [SECOND] },
    codeFlow(SECOND, { ...SECOND_ENV, flow: 'client_credentials', authorizeUrl: undefined }),
  ),
);

interface Account {
  def: ConnectorDef;
  settings: JsonObject;
  api: string;
  oauth: string;
}
const region = (name: keyof typeof REGIONS): Account => ({
  def: regionDef,
  settings: { region: name },
  ...REGIONS[name],
});
const lab = (name: keyof typeof LABS): Account => ({
  def: labDef,
  settings: { region: name },
  api: LABS[name].api,
  oauth: LABS[name].api,
});
const company = (name: string): Account => ({
  def: companyDef,
  settings: { account: name },
  api: companyHost(name),
  oauth: COMPANY_OAUTH,
});

/**
 * A connection moved from one account to another. In `us` to `sa` and between the companies the
 * sign-in host is the same, so only the `api` host tells the two accounts apart.
 */
const MOVES: readonly [string, Account, Account][] = [
  ['a choice with another accounts host', region('eu'), region('us')],
  ['a choice with the same accounts host', region('us'), region('sa')],
  ['a name, one sign-in host for all', company('acme'), company('other')],
];

/** Everything a writer of the table can do with the host: each is no longer the row signed in for. */
const rowChanges = (to: Account): [string, { host?: string; settings?: JsonObject }][] => [
  ['the settings alone', { settings: to.settings }],
  ['the host column alone', { host: to.api }],
  ['both', { host: to.api, settings: to.settings }],
  ['a name that is none', { settings: { account: 'x@evil', region: '__proto__' } }],
];

// ---------- the vendor and the workspace ----------

let vendor: AccountVendor;
let ws: AccountWorkspace;
let secondClient: VendorClient;

beforeAll(async () => {
  const goodHosts = GOOD_NAMES.map((name) => `${name}.my.${SITE}`);
  vendor = await startAccountVendor({
    api: [
      ...([REGIONS.eu.api, REGIONS.sa.api, REGIONS.us.api, LABS.one.api, LABS.two.api] as const),
      ...['acme', 'other'].map(companyHost),
      ...goodHosts,
    ],
    oauth: [REGIONS.eu.oauth, REGIONS.us.oauth, COMPANY_OAUTH, FIRST, SECOND],
  });
  secondClient = vendor.addClient('second-client');
  setEgressForTests(vendor.gate);
  vendor.stubClient(ENV.clientIdEnv, ENV.clientSecretEnv);
  vendor.stubClient(SECOND_ENV.clientIdEnv, SECOND_ENV.clientSecretEnv, secondClient);
  ws = await accountWorkspace();
}, 120_000);

beforeEach(() => vendor.reset());

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await vendor?.close();
});

const make = (account: Pick<Account, 'def' | 'settings'>, id?: string) =>
  ws.create({
    connector: account.def.key,
    settings: account.settings,
    ...(id === undefined ? {} : { id }),
  });

/** A connection of the account, signed in; the vendor's lists are emptied after. */
async function signedIn(account: Pick<Account, 'def' | 'settings'>): Promise<string> {
  const id = await make(account);
  const { url, state } = await ws.startSignIn(id);
  expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
  forget();
  return id;
}

/** What the vendor and the gate noted so far is out of the way of what comes. */
let from = 0;
function forget(): void {
  from = vendor.seen.length;
  vendor.asked.length = 0;
}
beforeEach(() => {
  from = 0;
});
/** Host, path and secrets of each request since `forget`. */
const got = () =>
  vendor.seen.slice(from).map((r) => [`${r.host}${r.path}`, r.secrets.join(' ')] as const);
/** The hosts the gate was asked for since `forget`, with the hosts of the policies. */
const asked = () => vendor.asked.map((r) => [r.host, ...r.hosts]);

const call = (id: string) =>
  callConnector(ws.db, ws.actor, {
    connectionId: id,
    operation: 'me',
    input: {},
    source: 'workflow',
    features: ws.features,
  });
const refresh = (id: string, within = 60) =>
  refreshConnection(ws.db, ws.actor, id, { within, features: ws.features });

/** The token runs out in 30 seconds and was stored ten minutes ago. */
const expire = (id: string) =>
  ws.asMigrator(
    `update tenant.integration_oauth
        set expires_at = now() + interval '30 seconds', connected_at = now() - interval '10 minutes',
            refreshed_at = null
      where tenant_id = $1::uuid and connection_id = $2::uuid`,
    [ws.tenantId, id],
  );

async function rowOf(id: string) {
  const row = await readConnection(ws.db, id);
  if (row === null) throw new Error('no such connection');
  return row;
}
/** The sealed box and the OAuth state as they are, to be compared later. */
async function stored(id: string) {
  const { secretBox, secretNames } = await rowOf(id);
  return { secretBox, secretNames, oauth: await ws.oauthRow(id) };
}
const NOTHING = { secretBox: null, secretNames: [], oauth: null };

async function moveByUpdate(id: string, to: Account): Promise<void> {
  const { status, data } = await ws.update(id, { settings: to.settings });
  expect(status, JSON.stringify(data)).toBe(200);
  expect((await rowOf(id)).host).toBe(to.api);
}

const SECRETS_UNAVAILABLE = { ok: false, code: 'secrets_unavailable', transient: false };
const BUSY = { ok: false, code: 'oauth_refresh_busy', transient: true };
const NO_LEASE = { refresh_lease_id: null, refresh_lease_until: null };

// ---------- definitions ----------

describe('the OAuth URLs of a definition', () => {
  const FIELDS = ['authorizeUrl', 'tokenUrl', 'revokeUrl'] as const;
  const refused = (def: ConnectorDef, why: RegExp | string) => {
    const at = JSON.stringify(def.oauth);
    expect(() => defineConnector(def), at).toThrow(TypeError);
    expect(() => defineConnector(def), at).toThrow(why);
    expect(getConnector(def.key)).toBeUndefined();
  };

  it('O01: {oauth} is the whole host of every URL; a path and a query may follow', () => {
    for (const hosts of [regions, labs, companies]) {
      const def = definition(
        { account: hosts },
        codeFlow('{oauth}', { tokenUrl: 'https://{oauth}/oauth/v2/token?kind=x' }),
      );
      expect(defineConnector(def)).toBe(def);
    }
  });

  it('O01: {api} stands for the sign-in host only where the form names none', () => {
    expect(getConnector(labDef.key)).toBe(labDef);
    const mixed: AccountHosts = {
      setting: 'region',
      choices: { one: LABS.one, two: { ...LABS.two, oauth: COMPANY_OAUTH } },
    };
    for (const hosts of [regions, companies, mixed]) {
      for (const field of FIELDS) {
        const oauth = codeFlow('{oauth}', { [field]: 'https://{api}/x' });
        refused(definition({ account: hosts }, oauth), `${field} is on {api}`);
      }
    }
  });

  it('O01: any other host, a placeholder elsewhere, a port or user info is refused', () => {
    for (const [url, why] of [
      [`https://${COMPANY_OAUTH}/x`, 'is not on the host {oauth}'],
      [`https://${REGIONS.eu.oauth}/x`, 'is not on the host {oauth}'],
      ['https://{oauth}.evil.example/x', 'is not on the host {oauth}'],
      ['https://login.{oauth}/x', 'is not on the host {oauth}'],
      ['https://{oauth}{oauth}/x', 'is not on the host {oauth}'],
      ['https://{oauth}\\evil.example/x', 'is not on the host {oauth}'],
      ['https://{OAUTH}/x', 'is not on the host {oauth}'],
      ['https://{account}/x', 'is not on the host {oauth}'],
      ['https:///{oauth}/x', 'is not on the host {oauth}'],
      ['https://evil.example/{oauth}', 'is not on the host {oauth}'],
      ['https://{oauth}/{oauth}', 'holds a placeholder in its path'],
      ['https://{oauth}/x?next={api}', 'holds a placeholder in its path'],
      ['https://{oauth}/{{secret:oauthRefreshToken}}', 'holds a placeholder in its path'],
      ['https://{oauth}', 'has no path after its host'],
      ['https://{oauth}?x=1', 'has no path after its host'],
      ['HTTPS://{oauth}/x', 'has no path after its host'],
      ['https://{oauth}:443/x', 'names a port'],
      ['https://{oauth}:8443/x', 'names a port'],
      ['https://{oauth}@evil.example/x', 'holds user info'],
      ['https://user:pw@{oauth}/x', 'holds user info'],
      ['https://{oauth}/x#y', 'holds a fragment'],
      ['http://{oauth}/x', 'is not https'],
      [' https://{oauth}/x', 'is not https'],
      ['{oauth}/x', 'is not https'],
    ] as const) {
      for (const hosts of [regions, companies]) {
        for (const field of FIELDS) {
          refused(
            definition({ account: hosts }, codeFlow('{oauth}', { [field]: url })),
            `${field} ${why}`,
          );
        }
      }
    }
  });

  it('O01: a placeholder is refused with fixed hosts, and a host from a setting has no OAuth', () => {
    for (const field of FIELDS) {
      for (const url of ['https://{oauth}/x', 'https://{api}/x', `https://${FIRST}/{oauth}`]) {
        const oauth = codeFlow(FIRST, { [field]: url });
        refused(definition({ fixed: [FIRST, '{oauth}'] }, oauth), `${field} holds a placeholder`);
      }
    }
    refused(
      definition({ fromSetting: 'baseUrl' }, codeFlow('{oauth}'), {
        settings: [{ name: 'baseUrl', type: 'url', labelKey }],
      }),
      'needs fixed hosts',
    );
  });

  it("O11: the platform's client signs in at no host whose name the tenant typed", () => {
    const typed: AccountHosts = {
      setting: 'account',
      label: { pattern: NAME, suffix: COMPANY_SUFFIX },
    };
    for (const host of ['{oauth}', '{api}']) {
      refused(definition({ account: typed }, codeFlow(host)), 'label needs an oauth host');
    }
    // Positive control: the same form with a sign-in host of the constants.
    const fixed = { ...typed, label: { ...typed.label, oauth: COMPANY_OAUTH } } as AccountHosts;
    expect(defineConnector(definition({ account: fixed }, codeFlow('{oauth}')))).toBeDefined();
  });

  it("O11: client_credentials with the platform's client is refused on account hosts", () => {
    for (const hosts of [regions, labs, companies]) {
      const oauth = codeFlow('{oauth}', { flow: 'client_credentials', authorizeUrl: undefined });
      refused(definition({ account: hosts }, oauth), "uses the platform's client on account hosts");
    }
  });
});

// ---------- the request builders ----------

describe('the request builders', () => {
  const client = { id: 'client-id', secret: 'planted-client-secret-03' };
  const builders: [string, (def: ConnectorDef, settings?: JsonObject) => string | OAuthRequest][] =
    [
      [
        'authorizeUrl',
        (def, settings) =>
          authorizeUrl(
            def,
            {
              clientId: client.id,
              redirectUri: 'https://app.example.com/callback',
              state: newState(),
              challenge: challengeOf(newVerifier()),
            },
            settings,
          ),
      ],
      [
        'tokenRequest',
        (def, settings) => {
          const grant = {
            type: 'authorization_code',
            code: 'a-code',
            verifier: newVerifier(),
            redirectUri: 'https://app.example.com/callback',
          } as const;
          return tokenRequest(def, client, grant, settings);
        },
      ],
      [
        'tokenRequest',
        (def, settings) =>
          tokenRequest(def, client, { type: 'refresh_token', refreshToken: 'a-refresh' }, settings),
      ],
      [
        'revokeRequest',
        (def, settings) => revokeRequest(def, client, 'a-token', 'refresh_token', settings),
      ],
    ];
  const hostOfRequest = (made: string | OAuthRequest) =>
    new URL(typeof made === 'string' ? made : made.request.url).host;

  it('O01: fill the host from the settings, and name that host alone to the gate', () => {
    for (const { def, settings, oauth } of [
      region('eu'),
      region('sa'),
      lab('two'),
      company('acme'),
    ]) {
      for (const [name, build] of builders) {
        const request = build(def, settings);
        expect(hostOfRequest(request), name).toBe(oauth);
        if (typeof request === 'string') continue;
        expect(request.policy).toMatchObject({ hosts: [oauth], ports: [443], maxRedirects: 0 });
      }
    }
  });

  it('O01: without the settings an account connector makes no request; a fixed one needs none', () => {
    for (const [name, build] of builders) {
      for (const def of [regionDef, labDef, companyDef]) {
        expect(() => build(def), name).toThrow(TypeError);
        expect(() => build(def), name).toThrow(`${name}: ${def.key} needs the settings`);
      }
      expect(hostOfRequest(build(firstDef))).toBe(FIRST);
      expect(hostOfRequest(build(firstDef, { region: 'eu', account: 'acme' }))).toBe(FIRST);
    }
  });

  it('O01: settings that name no account are a ConnectorInputError', () => {
    for (const [name, build] of builders) {
      const none: JsonObject[] = [{}, { region: 'asia' }, { region: 'constructor' }, { region: 7 }];
      for (const settings of none) {
        expect(() => build(regionDef, settings), name).toThrow(ConnectorInputError);
      }
      expect(() => build(companyDef, { account: 'evil.example/' }), name).toThrow(
        ConnectorInputError,
      );
    }
  });

  it('O01: a filled URL on another host makes no request, whatever the definition says', () => {
    // Never registered: what refuses here is the check after the filling.
    for (const url of [
      'https://{oauth}.evil.example/x',
      'https://{oauth}@evil.example/x',
      'https://{oauth}:8443/x',
      'https://user:pw@{oauth}/x',
      'https://evil.example/{oauth}',
      'https://{api}/x',
      `https://${REGIONS.us.oauth}/x`,
      'http://{oauth}/x',
      '{oauth}',
    ]) {
      const oauth = codeFlow('{oauth}', { authorizeUrl: url, tokenUrl: url, revokeUrl: url });
      const def = definition({ account: regions }, oauth);
      for (const [name, build] of builders) {
        expect(() => build(def, { region: 'eu' }), `${name} ${url}`).toThrow(
          'is not on its sign-in host',
        );
        expect(() => build(def, { region: 'eu' }), `${name} ${url}`).toThrow(TypeError);
      }
    }
  });

  it('O10: 5,000 settings with the pattern .* over the four requests reach no host outside the constants', async () => {
    const suffix = `.my.${SITE}`;
    const account: AccountHosts = { setting: 'account', label: { pattern: '.*', suffix } };
    // Never registered: `defineConnector` refuses the pattern, and a typed sign-in host too.
    const defs = [
      definition({ account }, codeFlow('{oauth}')),
      definition({ account }, codeFlow('{api}')),
    ];
    const run = settingsFrom(4023, 5_000);
    expect(run.all).toHaveLength(5_000);
    // Written apart from the code: one part of a host name and the ending, no punycode.
    const own = (host: string) =>
      host.endsWith(suffix) &&
      /^(?!xn--)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(host.slice(0, -suffix.length));
    const outside: string[] = [];
    let requests = 0;
    await run.each(async ({ kind, settings }) => {
      for (const def of defs) {
        for (const [, build] of builders) {
          let request: string | OAuthRequest;
          try {
            request = build(def, settings);
          } catch (error) {
            if (!(error instanceof ConnectorInputError)) throw error;
            expect(kind).not.toBe('good');
            continue;
          }
          expect(kind).not.toBe('hostile');
          const host = hostOfRequest(request);
          if (!own(host) || host !== `${settings.account}${suffix}`) outside.push(host);
          if (typeof request === 'string') continue;
          expect(request.policy.hosts).toEqual([host]);
          requests += 1;
          try {
            await vendor.gate.request(
              { ...request.request, secrets: request.secrets },
              request.policy,
            );
          } catch (error) {
            // A good name by chance that is no host of the fake vendor.
            if (!(error instanceof EgressError)) throw error;
          }
        }
      }
    });
    expect(outside).toEqual([]);
    expect(requests).toBeGreaterThan(1_000);
    expect(vendor.asked).toHaveLength(requests);
    expect(vendor.asked.filter((r) => !own(r.host)).map((r) => r.host)).toEqual([]);
    expect(vendor.asked.filter((r) => r.outcome?.startsWith('http_')).length).toBeGreaterThan(
      1_000,
    );
  }, 120_000);
});

// ---------- start and finish ----------

describe('the start and the finish', () => {
  it("O02: go to the connection's own sign-in host, and the token to its API host", async () => {
    for (const account of [region('eu'), region('sa'), company('acme'), lab('one')]) {
      const { api, oauth } = account;
      const id = await make(account);
      forget();
      const { url, state } = await ws.startSignIn(id);
      expect(new URL(url).host).toBe(oauth);
      expect(new URL(url).pathname).toBe('/authorize');
      expect(asked()).toEqual([]);
      expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
      expect(got()).toEqual([[`${oauth}/token`, 'clientSecret']]);
      expect(await call(id)).toMatchObject({ ok: true, status: 200 });
      expect(got().slice(1)).toEqual([[`${api}/api/me`, 'accessToken']]);
      expect(asked()).toEqual([
        [oauth, oauth],
        [api, api],
      ]);
    }
  });

  it('O02: the state names the connector and both hosts in a box of its own', async () => {
    const boxOf = async (state: string) => {
      const row = await platformApi().oauth_state_peek(stateHash(state));
      if (row === null) throw new Error('no such state');
      const { connection, ...box } = row.codeVerifierBox as unknown as SecretBox & {
        connection: SecretBox;
      };
      return { box, connection };
    };
    for (const [account, hosts] of [
      [region('sa'), { apiHost: REGIONS.sa.api, oauthHost: REGIONS.sa.oauth }],
      [{ def: firstDef, settings: {} }, {}],
    ] as const) {
      const { state } = await ws.startSignIn(await make(account));
      const { box, connection } = await boxOf(state);
      const owner = oauthStateOwner(stateHash(state));
      // The workspace's own host stays what it is.
      expect(openSecrets(ws.tenantId, owner, box)).toMatchObject({ host: ws.host });
      expect(Object.keys(openSecrets(ws.tenantId, owner, box)).sort()).toEqual([
        'host',
        'userId',
        'verifier',
      ]);
      expect(openSecrets(ws.tenantId, `${owner}:connection`, connection)).toEqual({
        connector: account.def.key,
        ...hosts,
      });
      // Neither box opens as the other one.
      expect(() => openSecrets(ws.tenantId, owner, connection)).toThrow(SecretsUnavailableError);
    }
  });

  it('O02: the longest hosts there are fit in the state row', async () => {
    const long = (start: string) =>
      `${`${start}${'a'.repeat(60 - start.length)}.`.repeat(4).slice(0, 253 - SITE.length - 1)}.${SITE}`;
    const hosts = { api: long('api'), oauth: long('auth') };
    expect(hosts.api).toHaveLength(253);
    const def = defineConnector(
      definition({ account: { setting: 'region', choices: { one: hosts } } }, codeFlow('{oauth}'), {
        key: `timpvhs03_${'k'.repeat(30)}`,
      }),
    );
    const { state } = await ws.startSignIn(await make({ def, settings: { region: 'one' } }));
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query<{ bytes: number }>(
        `select octet_length(code_verifier_box::text)::int as bytes from platform.oauth_states
          where state_hash = $1`,
        [stateHash(state)],
      ),
    );
    // As long a host of the workspace and the longest key id (16) would add, in base64.
    const more = Math.ceil(((253 - ws.host.length) * 4) / 3) + 4 + 2 * 16;
    expect((row?.bytes ?? 0) + more).toBeLessThanOrEqual(2048);
  });

  it('O04: the host changed by an update in between: oauth_state_invalid, and no token call', async () => {
    for (const [what, before, after] of MOVES) {
      const id = await make(before);
      const { url, state } = await ws.startSignIn(id);
      const code = vendor.codeFor(url);
      await moveByUpdate(id, after);
      expect(await ws.finishSignIn(state, code), what).toBe('oauth_state_invalid');
      expect(asked(), what).toEqual([]);
      expect(await stored(id)).toEqual(NOTHING);
      // The state is spent: the connection moved back does not make it good again.
      await moveByUpdate(id, before);
      expect(await ws.finishSignIn(state, code), what).toBe('http_400');
      // The connection itself signs in anew, for the account it names now.
      const again = await ws.startSignIn(id);
      expect(await ws.finishSignIn(again.state, vendor.codeFor(again.url))).toBe('ok');
      vendor.reset();
    }
  });

  it('O04: the host changed in the database only: oauth_state_invalid, and no token call', async () => {
    for (const [what, before, after] of MOVES) {
      for (const [how, change] of rowChanges(after)) {
        const id = await make(before);
        const { url, state } = await ws.startSignIn(id);
        await ws.changeRow(id, change);
        const at = `${what}, ${how}`;
        expect(await ws.finishSignIn(state, vendor.codeFor(url)), at).toBe('oauth_state_invalid');
        expect(asked(), at).toEqual([]);
        expect(await stored(id), at).toEqual(NOTHING);
      }
    }
  });

  it('O04: a change that moves no host leaves the sign-in good', async () => {
    const id = await make(region('eu'));
    const { url, state } = await ws.startSignIn(id);
    const change = { name: 'Renamed', settings: { region: 'eu', tenantId: '42' } };
    expect((await ws.update(id, change)).status).toBe(200);
    expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
    expect(await call(id)).toMatchObject({ ok: true });
  });

  it('O04: a state of before the second box is good for fixed hosts only; a box that does not open is refused', async () => {
    const setBox = (state: string, sql: string, more: readonly unknown[] = []) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.oauth_states set code_verifier_box = ${sql} where state_hash = $1`,
          [stateHash(state), ...more],
        ),
      );
    const other = await ws.startSignIn(await make({ def: firstDef, settings: {} }));
    const foreign = (await platformApi().oauth_state_peek(stateHash(other.state)))
      ?.codeVerifierBox as unknown as { connection: SecretBox };
    const without = `code_verifier_box - 'connection'`;
    const replaced = `jsonb_set(code_verifier_box, '{connection}', $2::text::jsonb)`;
    const sealed = (state: string, values: Record<string, string>) =>
      JSON.stringify(
        sealSecrets(ws.tenantId, `${oauthStateOwner(stateHash(state))}:connection`, values),
      );
    type Change = (state: string) => Promise<unknown>;
    const cases: [string, Pick<Account, 'def' | 'settings'>, Change, string][] = [];
    for (const account of [{ def: firstDef, settings: {} }, region('eu')]) {
      const fixed = account.def === firstDef;
      const { key } = account.def;
      cases.push(
        ['none', account, (s) => setBox(s, without), fixed ? 'ok' : 'oauth_state_invalid'],
        ...['null', '{}', '"x"', JSON.stringify(foreign.connection)].map(
          (box): (typeof cases)[number] => [
            box.slice(0, 12),
            account,
            (s) => setBox(s, replaced, [box]),
            'oauth_state_invalid',
          ],
        ),
        ['no name', account, (s) => setBox(s, replaced, [sealed(s, {})]), 'oauth_state_invalid'],
        [
          'the connector alone',
          account,
          (s) => setBox(s, replaced, [sealed(s, { connector: key })]),
          fixed ? 'ok' : 'oauth_state_invalid',
        ],
      );
    }
    cases.push([
      'no sign-in host',
      region('eu'),
      (s) =>
        setBox(s, replaced, [sealed(s, { connector: regionDef.key, apiHost: REGIONS.eu.api })]),
      'oauth_state_invalid',
    ]);
    for (const [what, account, change, outcome] of cases) {
      const { url, state } = await ws.startSignIn(await make(account));
      const code = vendor.codeFor(url);
      expect(await change(state)).toBeDefined();
      vendor.asked.length = 0;
      expect(await ws.finishSignIn(state, code), `${account.def.key}: ${what}`).toBe(outcome);
      expect(vendor.asked, what).toHaveLength(outcome === 'ok' ? 1 : 0);
    }
  });

  it('O05: the host changed by an update while the vendor answers: oauth_state_invalid, nothing stored', async () => {
    for (const [what, before, after] of MOVES) {
      const id = await make(before);
      const { url, state } = await ws.startSignIn(id);
      const hold = vendor.hold();
      const finish = ws.finishSignIn(state, vendor.codeFor(url));
      try {
        await hold.reached;
        await moveByUpdate(id, after);
      } finally {
        hold.release();
      }
      expect(await finish, what).toBe('oauth_state_invalid');
      expect(got(), what).toEqual([[`${before.oauth}/token`, 'clientSecret']]);
      expect(await stored(id), what).toEqual(NOTHING);
      vendor.reset();
    }
  });

  it('O05: the host changed in the database only while the vendor answers: the same', async () => {
    for (const [what, before, after] of MOVES) {
      for (const [how, change] of rowChanges(after)) {
        const id = await make(before);
        const { url, state } = await ws.startSignIn(id);
        const hold = vendor.hold();
        const finish = ws.finishSignIn(state, vendor.codeFor(url));
        try {
          await hold.reached;
          await ws.changeRow(id, change);
        } finally {
          hold.release();
        }
        const at = `${what}, ${how}`;
        expect(await finish, at).toBe('oauth_state_invalid');
        expect(got(), at).toEqual([[`${before.oauth}/token`, 'clientSecret']]);
        expect(await stored(id), at).toEqual(NOTHING);
        vendor.reset();
      }
    }
  });

  it('O05: a tenantId changed while the vendor answers moves no host: the token is stored for the row as it is', async () => {
    const id = await make(region('eu'));
    const { url, state } = await ws.startSignIn(id);
    const hold = vendor.hold();
    const finish = ws.finishSignIn(state, vendor.codeFor(url));
    try {
      await hold.reached;
      const settings = { region: 'eu', tenantId: '42' };
      expect((await ws.update(id, { settings })).status).toBe(200);
    } finally {
      hold.release();
    }
    expect(await finish).toBe('ok');
    expect(await call(id)).toMatchObject({ ok: true });
  });

  it('O05: storeTokens looks at the connector, the lease and the host in that order, before the box', async () => {
    const tokens = { accessToken: 'at-new', refreshToken: 'rt-new', expiresAt: null, scopes: [] };
    const account = region('eu');
    const id = await signedIn(account);
    const leaseId = await claimRefreshLease(ws.db, ws.actor, id, regionDef);
    if (leaseId === null) throw new Error('no lease');
    const before = await stored(id);
    const store = (over: Partial<Parameters<typeof storeTokens>[2]> = {}) =>
      storeTokens(ws.db, ws.actor, {
        connectionId: id,
        flow: 'code',
        tokens,
        kind: 'refresh',
        leaseId,
        connector: regionDef.key,
        apiHost: account.api,
        ...over,
      });
    const lost = { leaseId: newId() };
    const wrongHost = { apiHost: REGIONS.us.api };
    await expect(store({ connector: companyDef.key, ...lost, ...wrongHost })).rejects.toThrow(
      OAuthHostChangedError,
    );
    // Before the flow, whose mismatch is an error of the caller.
    await expect(store({ connector: companyDef.key, flow: 'client_credentials' })).rejects.toThrow(
      OAuthHostChangedError,
    );
    await expect(store({ ...lost, ...wrongHost })).rejects.toThrow(OAuthLeaseLostError);
    for (const apiHost of [REGIONS.us.api, account.oauth, `${account.api}.`, '']) {
      await expect(store({ apiHost }), apiHost).rejects.toThrow(OAuthHostChangedError);
    }
    // The host is needed for account hosts.
    await expect(store({ apiHost: undefined })).rejects.toThrow(TypeError);
    await expect(store({ apiHost: undefined })).rejects.toThrow('needs the API host');
    // Either half of the row alone, also with the host the row shows, and settings that name none:
    // the box would not open either, and the host is what refuses.
    for (const [change, apiHost] of [
      [{ host: REGIONS.us.api }, account.api],
      [{ host: REGIONS.us.api }, REGIONS.us.api],
      [{ settings: { region: 'us' } }, account.api],
      [{ settings: { region: 'us' } }, REGIONS.us.api],
      [{ settings: {} }, account.api],
    ] as const) {
      await ws.changeRow(id, change);
      const at = JSON.stringify([change, apiHost]);
      await expect(store({ apiHost }), at).rejects.toThrow(OAuthHostChangedError);
      await ws.changeRow(id, { host: account.api, settings: account.settings });
    }
    expect(await stored(id)).toEqual(before);
    const text = String(await store(wrongHost).catch((error: unknown) => error));
    for (const value of ['at-new', 'rt-new', REGIONS.us.api, account.api]) {
      expect(text).not.toContain(value);
    }
    // Positive control: the row as it was takes the tokens.
    await store();
    expect(openTokens(await rowOf(id), regionDef)).toEqual({
      accessToken: 'at-new',
      refreshToken: 'rt-new',
    });
  });
});

// ---------- refresh and revoke ----------

describe('the refresh and the revoke', () => {
  it("O03: go to the connection's own sign-in host, for several choices with one accounts host too", async () => {
    for (const account of [region('eu'), region('sa'), region('us'), company('acme'), lab('two')]) {
      const { api, oauth } = account;
      const id = await signedIn(account);
      await expire(id);
      expect(await call(id)).toMatchObject({ ok: true, status: 200 });
      expect(got()).toEqual([
        [`${oauth}/token`, 'clientSecret refreshToken'],
        [`${api}/api/me`, 'accessToken'],
      ]);
      expect(await revokeTokens(ws.db, id)).toBe('ok');
      expect(got().slice(2)).toEqual([[`${oauth}/revoke`, 'clientSecret refreshToken']]);
      expect(asked()).toEqual([
        [oauth, oauth],
        [api, api],
        [oauth, oauth],
      ]);
      expect(vendor.live.refresh.size).toBe(0);
      vendor.reset();
    }
  });

  it('O03: the removal of a connection revokes at its own host', async () => {
    const id = await signedIn(company('acme'));
    expect((await ws.call('connections.remove', { id })).status).toBe(200);
    expect(got()).toEqual([[`${COMPANY_OAUTH}/revoke`, 'clientSecret refreshToken']]);
  });

  it('O06: the connection moved by an update while the vendor answers: busy, and nothing stored', async () => {
    for (const [what, before, after] of MOVES) {
      const id = await signedIn(before);
      await expire(id);
      const hold = vendor.hold();
      const refreshing = refresh(id);
      try {
        await hold.reached;
        await moveByUpdate(id, after);
      } finally {
        hold.release();
      }
      expect(await refreshing, what).toEqual(BUSY);
      expect(got(), what).toEqual([[`${before.oauth}/token`, 'clientSecret refreshToken']]);
      expect(await stored(id), what).toEqual(NOTHING);
      vendor.reset();
    }
  });

  it('O06: the host changed in the database only while the vendor answers: secrets_unavailable, the lease given back', async () => {
    for (const [what, before, after] of MOVES) {
      for (const [how, change] of rowChanges(after)) {
        const id = await signedIn(before);
        await expire(id);
        const { secretBox } = await rowOf(id);
        const hold = vendor.hold();
        const refreshing = refresh(id);
        try {
          await hold.reached;
          expect((await ws.oauthRow(id))?.refresh_lease_id).not.toBeNull();
          await ws.changeRow(id, change);
        } finally {
          hold.release();
        }
        const at = `${what}, ${how}`;
        expect(await refreshing, at).toEqual(SECRETS_UNAVAILABLE);
        expect(got(), at).toEqual([[`${before.oauth}/token`, 'clientSecret refreshToken']]);
        expect((await rowOf(id)).secretBox, at).toEqual(secretBox);
        expect(await ws.oauthRow(id), at).toMatchObject({
          ...NO_LEASE,
          refreshed_at: null,
          refresh_failed_at: null,
          refresh_failed_code: null,
        });
        vendor.reset();
      }
    }
  });

  it('O06: the host changed between the first read and the claim: no host is asked for a token', async () => {
    const [, before, after] = MOVES[0] as (typeof MOVES)[number];
    const changes: [string, (id: string) => Promise<void>, object][] = [
      ...rowChanges(after).map(([how, change]): (typeof changes)[number] => [
        how,
        (id) => ws.changeRow(id, change),
        SECRETS_UNAVAILABLE,
      ]),
      // The update dropped the tokens before the lease was there to lose.
      [
        'an update',
        (id) => moveByUpdate(id, after),
        { ok: false, code: 'oauth_not_connected', transient: false },
      ],
    ];
    for (const [how, change, answer] of changes) {
      const id = await signedIn(before);
      await expire(id);
      const stop = stopBeforeClaim(id);
      const refreshing = refresh(id);
      try {
        await stop.reached;
        await change(id);
      } finally {
        stop.release();
      }
      expect(await refreshing, how).toEqual(answer);
      expect(asked(), how).toEqual([]);
      expect(await ws.oauthRow(id), how).toMatchObject({ ...NO_LEASE, refresh_failed_at: null });
    }
  });

  it('O06: moved and signed in anew between the first read and the claim: the new host gets the new token', async () => {
    const [, before, after] = MOVES[0] as (typeof MOVES)[number];
    const id = await signedIn(before);
    await expire(id);
    const old = openTokens(await rowOf(id), regionDef).refreshToken ?? '';
    const stop = stopBeforeClaim(id);
    const refreshing = refresh(id);
    try {
      await stop.reached;
      await moveByUpdate(id, after);
      const { url, state } = await ws.startSignIn(id);
      expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
      await expire(id);
      forget();
    } finally {
      stop.release();
    }
    expect(await refreshing).toEqual({ ok: true, refreshed: true });
    expect(got()).toEqual([[`${after.oauth}/token`, 'clientSecret refreshToken']]);
    // The first account's token went nowhere: the vendor would have ended it.
    expect(vendor.live.refresh.has(old)).toBe(true);
    expect(await call(id)).toMatchObject({ ok: true });
  });

  it('O06: the job goes on with the other connections, and its run does not throw', async () => {
    const own = await accountWorkspace();
    const signIn = async (account: Account) => {
      const id = await own.create({ connector: account.def.key, settings: account.settings });
      const { url, state } = await own.startSignIn(id);
      expect(await own.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
      return id;
    };
    const ids = [];
    for (const account of [region('eu'), region('us'), company('acme'), region('sa')]) {
      ids.push(await signIn(account));
    }
    const [swapped, moved, broken, good] = ids as [string, string, string, string];
    // The oldest end first: the good connection comes last.
    for (const [index, id] of ids.entries()) {
      await own.asMigrator(
        `update tenant.integration_oauth
            set expires_at = now() + make_interval(mins => $3::int),
                connected_at = now() - interval '10 minutes'
          where tenant_id = $1::uuid and connection_id = $2::uuid`,
        [own.tenantId, id, 10 + index],
      );
    }
    await own.changeRow(broken, { settings: { account: 'x@evil' } });
    forget();
    const ctx = {
      job: 'connections.oauth.refresh',
      tenantId: own.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: own.db,
      actor: { userId: null, staffId: null, requestId: 'timpvhs03-job' },
      idempotencyKey: 'timpvhs03',
      commit: () => {
        throw new Error('not used');
      },
    } as unknown as JobContext;

    // The first two change while the vendor answers: in the database only, and by an update.
    const first = vendor.hold();
    const run = refreshOAuthConnections(ctx);
    let second = first;
    try {
      await first.reached;
      await own.changeRow(swapped, { host: REGIONS.us.api, settings: { region: 'us' } });
      second = vendor.hold();
      first.release();
      await second.reached;
      expect((await own.update(moved, { settings: { region: 'eu' } })).status).toBe(200);
    } finally {
      first.release();
      second.release();
    }
    await expect(run).resolves.toBeUndefined();
    expect(got()).toEqual(
      [REGIONS.eu, REGIONS.us, REGIONS.sa].map(({ oauth }) => [
        `${oauth}/token`,
        'clientSecret refreshToken',
      ]),
    );
    expect(await own.oauthRow(moved)).toBeNull();
    for (const id of [swapped, broken]) {
      expect(await own.oauthRow(id)).toMatchObject({
        ...NO_LEASE,
        refreshed_at: null,
        refresh_failed_at: null,
      });
    }
    const row = await own.oauthRow(good);
    expect(row).toMatchObject({ ...NO_LEASE, refresh_failed_at: null });
    expect(row?.refreshed_at).not.toBeNull();
  }, 60_000);

  it('O09: a moved connection loses its tokens and its OAuth row, and the vendor is not asked', async () => {
    for (const [what, before, after] of MOVES) {
      const id = await signedIn(before);
      await moveByUpdate(id, after);
      expect(asked(), what).toEqual([]);
      expect(await stored(id), what).toEqual(NOTHING);
      expect(await call(id), what).toMatchObject({ ok: false, code: 'oauth_not_connected' });
      // Moved back it stays signed out: no token of before comes back.
      await moveByUpdate(id, before);
      expect(await call(id), what).toMatchObject({ ok: false, code: 'oauth_not_connected' });
      expect(asked(), what).toEqual([]);
    }
  });

  it('O09: a changed tenantId moves no host and keeps the tokens', async () => {
    const account = region('sa');
    const id = await signedIn(account);
    const before = openTokens(await rowOf(id), regionDef);
    const row = await ws.oauthRow(id);
    const settings = { ...account.settings, tenantId: '42' };
    expect((await ws.update(id, { settings })).status).toBe(200);
    expect(openTokens(await rowOf(id), regionDef)).toEqual(before);
    expect(await ws.oauthRow(id)).toEqual(row);
    expect(await call(id)).toMatchObject({ ok: true });
    await expire(id);
    expect(await call(id)).toMatchObject({ ok: true });
    expect(got().map(([at]) => at)).toEqual([
      `${account.api}/api/me`,
      `${account.oauth}/token`,
      `${account.api}/api/me`,
    ]);
  });
});

// ---------- another connector under the same id ----------

describe('a connection removed and made again under its id', () => {
  const first = { def: firstDef, settings: {} };
  /** The connection is another vendor's now, under the same id. */
  async function swap(id: string, def: ConnectorDef): Promise<void> {
    expect((await ws.call('connections.remove', { id })).status).toBe(200);
    expect(await make({ def, settings: {} }, id)).toBe(id);
  }
  const notSecond = () => {
    expect(vendor.asked.filter((r) => r.host === SECOND)).toEqual([]);
    expect(vendor.seen.filter((r) => r.host === SECOND)).toEqual([]);
  };

  it('O12: between the start and the finish: oauth_state_invalid, and no token call', async () => {
    for (const def of [secondDef, secondCcDef]) {
      const id = await make(first);
      const { url, state } = await ws.startSignIn(id);
      await swap(id, def);
      expect(await ws.finishSignIn(state, vendor.codeFor(url)), def.key).toBe(
        'oauth_state_invalid',
      );
      expect(vendor.asked).toEqual([]);
      expect(await stored(id)).toEqual(NOTHING);
    }
  });

  it('O12: while the vendor answers: oauth_state_invalid, and nothing is stored', async () => {
    for (const def of [secondDef, secondCcDef]) {
      const id = await make(first);
      const { url, state } = await ws.startSignIn(id);
      const hold = vendor.hold();
      const finish = ws.finishSignIn(state, vendor.codeFor(url));
      try {
        await hold.reached;
        await swap(id, def);
      } finally {
        hold.release();
      }
      expect(await finish, def.key).toBe('oauth_state_invalid');
      expect(got()).toEqual([[`${FIRST}/token`, 'clientSecret']]);
      notSecond();
      expect(await stored(id)).toEqual(NOTHING);
      vendor.reset();
    }
  });

  it("O12: during a refresh: the new connection does not get the old vendor's token", async () => {
    for (const def of [secondDef, secondCcDef]) {
      const id = await signedIn(first);
      await expire(id);
      const hold = vendor.hold();
      const refreshing = refresh(id);
      try {
        await hold.reached;
        await swap(id, def);
      } finally {
        hold.release();
      }
      expect(await refreshing, def.key).toEqual(SECRETS_UNAVAILABLE);
      expect(got()[0]).toEqual([`${FIRST}/token`, 'clientSecret refreshToken']);
      notSecond();
      expect(await stored(id)).toEqual(NOTHING);
      vendor.reset();
    }
  });
});
