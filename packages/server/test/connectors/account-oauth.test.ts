// OAuth on account hosts (docs/design/part-40-sources.md 6.1): the cases O01 to O06 and O09 to O12
// of `account-cases.ts`; O07 and O08 are in `../isolation/account-hosts.test.ts`. Then a client per
// connection (6.2): K01 to K13 but for K12, which is there too; K07 and K13 mean what the brief of
// TIMPVHS04a says. O06 and O12 are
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
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { EgressError } from '@erp/egress';
import type { TestReply } from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type AccountHosts,
  authorizeUrl,
  type ConnectionOAuth,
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
  type OAuthTokens,
  oauthClient,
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
import { cleanTokenAnswer } from '../../src/connectors/oauth/flow.ts';
import { clientOf, openTokens } from '../../src/connectors/oauth/store.ts';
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
import { captureOutput, tenantRows } from './leak-support.ts';
import { formsOf, foundIn } from './needles.ts';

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
/** One account signs in at a host whose words for a dead token are known, the other at none such. */
const SAYING = {
  known: { api: `api-known.${SITE}`, oauth: 'login.microsoftonline.com' },
  other: { api: `api-other.${SITE}`, oauth: `accounts-other.${SITE}` },
} as const;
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
const sayingDef = defineConnector(
  definition(
    { account: { setting: 'region', choices: { ...SAYING } } },
    codeFlow('{oauth}', { tokenUrl: 'https://{oauth}/own/token' }),
  ),
);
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
/** What `/own/token` answers on any host; set by a test, gone after it. */
let ownAnswer: () => TestReply;

beforeAll(async () => {
  const goodHosts = GOOD_NAMES.map((name) => `${name}.my.${SITE}`);
  vendor = await startAccountVendor({
    api: [
      ...([REGIONS.eu.api, REGIONS.sa.api, REGIONS.us.api, LABS.one.api, LABS.two.api] as const),
      ...['acme', 'other'].map(companyHost),
      ...goodHosts,
      SAYING.known.api,
      SAYING.other.api,
    ],
    oauth: [
      REGIONS.eu.oauth,
      REGIONS.us.oauth,
      COMPANY_OAUTH,
      FIRST,
      SECOND,
      SAYING.known.oauth,
      SAYING.other.oauth,
    ],
    other: (req) => (req.path === '/own/token' ? ownAnswer() : { status: 404, body: '' }),
  });
  secondClient = vendor.addClient('second-client');
  setEgressForTests(vendor.gate);
  vendor.stubClient(ENV.clientIdEnv, ENV.clientSecretEnv);
  vendor.stubClient(SECOND_ENV.clientIdEnv, SECOND_ENV.clientSecretEnv, secondClient);
  ws = await accountWorkspace();
}, 120_000);

beforeEach(() => {
  vendor.reset();
  ownAnswer = () => ({ status: 500, body: '' });
});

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

/** Somebody to tell of a failed refresh: the workspace has no role that manages members. */
async function somebodyToTell(): Promise<void> {
  await grantTenantFeature(ws.tenantId, 'notifications.inbox');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, billing_user_id, updated_at)
       values ($1::uuid, $2::uuid, now())
       on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [ws.tenantId, ws.actor.userId],
    ),
  );
}
const noticesOf = (id: string) =>
  ws.asMigrator(
    `select subject from tenant.notifications
      where tenant_id = $1::uuid and subject->>'connectionId' = $2`,
    [ws.tenantId, id],
  );

/** What staff would see of the connector: the alert's row, and the outcomes noted for it. */
const staffSees = async ({ key }: ConnectorDef) => {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select 'alert ' || code as seen from platform.oauth_client_refusals where connector = $1
       union all
       select outcome from platform.oauth_refresh_outcomes where connector = $1 order by 1`,
      [key],
    ),
  );
  return rows.map((row) => row.seen);
};
/** An earlier run of this file noted for the same keys. */
const staffForgets = ({ key }: ConnectorDef) =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.oauth_client_refusals where connector = $1', [key]);
    await c.query('delete from platform.oauth_refresh_outcomes where connector = $1', [key]);
  });

const PAUSED = { ok: false, code: 'oauth_refresh_paused', transient: true };
const FAILED = { ok: false, code: 'oauth_refresh_failed', transient: false };
/** No word of a refusal in the OAuth row. */
const UNTOUCHED = {
  refresh_failed_at: null,
  refresh_failed_code: null,
  refresh_retry_at: null,
  refresh_tries: 0,
  refresh_refused_since: null,
  refresh_refused_code: null,
};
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

  it('O02: the state names the connection, the connector and both hosts in a box of its own', async () => {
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
      const connectionId = await make(account);
      const { state } = await ws.startSignIn(connectionId);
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
        connectionId,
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

  it('O04: a state of before the second box is good for fixed hosts only; a box that does not open, or names no connection, is refused for all', async () => {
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
          'oauth_state_invalid',
        ],
      );
    }
    // Each names its connection, so that the member it lacks is the one reason to refuse it.
    const lacking =
      (target: Record<string, string>): Change =>
      async (s) => {
        const row = await platformApi().oauth_state_peek(stateHash(s));
        const connectionId = row?.connectionId as string;
        return setBox(s, replaced, [sealed(s, { connectionId, ...target })]);
      };
    const { api: apiHost, oauth: oauthHost } = REGIONS.eu;
    const connector = regionDef.key;
    for (const [what, account, target] of [
      ['no connector, fixed hosts', { def: firstDef, settings: {} }, {}],
      ['no connector', region('eu'), { apiHost, oauthHost }],
      ['no api host', region('eu'), { connector, oauthHost }],
      ['no sign-in host', region('eu'), { connector, apiHost }],
    ] as const) {
      cases.push([what, account, lacking(target), 'oauth_state_invalid']);
    }
    for (const [what, account, change, outcome] of cases) {
      const { url, state } = await ws.startSignIn(await make(account));
      const code = vendor.codeFor(url);
      expect(await change(state)).toBeDefined();
      vendor.asked.length = 0;
      expect(await ws.finishSignIn(state, code), `${account.def.key}: ${what}`).toBe(outcome);
      expect(vendor.asked, what).toHaveLength(outcome === 'ok' ? 1 : 0);
    }
  });

  const inPlatform = (sql: string, params: readonly unknown[]) =>
    withConn('migrator', 'platform', (c) => c.query(sql, [...params]));

  it('O04: a state led to another connection of the same account in the database: oauth_state_invalid, and no token call', async () => {
    for (const account of [region('eu'), { def: firstDef, settings: {} }]) {
      const [id, other] = [await make(account), await make(account)];
      const { url, state } = await ws.startSignIn(id);
      const code = vendor.codeFor(url);
      const led = `update platform.oauth_states set connection_id = $2::uuid where state_hash = $1
                   returning connection_id`;
      expect(await inPlatform(led, [stateHash(state), other])).toHaveLength(1);
      expect(await ws.finishSignIn(state, code), account.def.key).toBe('oauth_state_invalid');
      expect(asked()).toEqual([]);
      for (const one of [id, other]) expect(await stored(one)).toEqual(NOTHING);
    }
  });

  it('O04: a box that names no connection is refused, for fixed hosts too, and no token call is made', async () => {
    const { eu } = REGIONS;
    for (const [account, target] of [
      [{ def: firstDef, settings: {} }, {}],
      [region('eu'), { apiHost: eu.api, oauthHost: eu.oauth }],
    ] as const) {
      const id = await make(account);
      const { url, state } = await ws.startSignIn(id);
      const hash = stateHash(state);
      const box = sealSecrets(ws.tenantId, `${oauthStateOwner(hash)}:connection`, {
        connector: account.def.key,
        ...target,
      });
      await inPlatform(
        `update platform.oauth_states
            set code_verifier_box = jsonb_set(code_verifier_box, '{connection}', $2::text::jsonb)
          where state_hash = $1`,
        [hash, JSON.stringify(box)],
      );
      expect(await ws.finishSignIn(state, vendor.codeFor(url)), account.def.key).toBe(
        'oauth_state_invalid',
      );
      expect(asked()).toEqual([]);
      expect(await stored(id)).toEqual(NOTHING);
    }
  });

  it('O04: the second box is that of the state as it was taken, not as it was looked up before', async () => {
    const { url, state } = await ws.startSignIn(await make({ def: firstDef, settings: {} }));
    const code = vendor.codeFor(url);
    const hash = stateHash(state);
    const waiting = async () => {
      const [row] = await inPlatform(
        `select count(*)::int as n from pg_locks
          where not granted and $1 = any(pg_blocking_pids(pid)::text[])`,
        [blocker],
      );
      return Number(row?.n) > 0;
    };
    let blocker = '';
    const finish = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      const [own] = await c.query<{ pid: string }>('select pg_backend_pid()::text as pid');
      blocker = own?.pid ?? '';
      // Not yet seen by the look-up; the take waits for it.
      await c.query(
        `update platform.oauth_states
            set code_verifier_box = jsonb_set(code_verifier_box, '{connection}', '{}')
          where state_hash = $1`,
        [hash],
      );
      const finishing = ws.finishSignIn(state, code);
      try {
        await vi.waitFor(async () => expect(await waiting()).toBe(true), { timeout: 8_000 });
      } finally {
        await c.query('commit');
      }
      return finishing;
    });
    expect(finish).toBe('oauth_state_invalid');
    expect(asked()).toEqual([]);
  }, 20_000);

  it('O04: a connector that is gone answers oauth_off, also for a state of before the second box', async () => {
    for (const account of [region('eu'), { def: firstDef, settings: {} }]) {
      for (const without of [false, true]) {
        const id = await make(account);
        const { url, state } = await ws.startSignIn(id);
        if (without) {
          await inPlatform(
            `update platform.oauth_states set code_verifier_box = code_verifier_box - 'connection'
              where state_hash = $1`,
            [stateHash(state)],
          );
        }
        await ws.changeRow(id, { connector: 'timpvhs07_gone' });
        expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe('oauth_off');
        expect(asked()).toEqual([]);
      }
    }
  });

  it('O04: a start and a move at once: the sign-in is good for the account of its address, or for none', async () => {
    const [, before, after] = MOVES[0] as (typeof MOVES)[number];
    for (let turn = 0; turn < 6; turn += 1) {
      const id = await make(before);
      const both = [() => ws.startSignIn(id), () => moveByUpdate(id, after)] as const;
      const first = both[turn % 2]?.();
      const second = both[(turn + 1) % 2]?.();
      const [one, two] = await Promise.all([first, second]);
      const started = one ?? two;
      if (!started) throw new Error('no start');
      const at = new URL(started.url).host;
      expect([before.oauth, after.oauth]).toContain(at);
      forget();
      const outcome = await ws.finishSignIn(started.state, vendor.codeFor(started.url));
      // The row names the second account by now, whichever came first.
      if (at === after.oauth) {
        expect(outcome).toBe('ok');
        expect(asked()).toEqual([[after.oauth, after.oauth]]);
      } else {
        expect(outcome).toBe('oauth_state_invalid');
        expect(asked()).toEqual([]);
        expect(await stored(id)).toEqual(NOTHING);
      }
    }
  });

  it('O04: a connection disabled in between gets no token call, and the state is spent', async () => {
    const id = await make(region('eu'));
    const { url, state } = await ws.startSignIn(id);
    const code = vendor.codeFor(url);
    expect((await ws.update(id, { status: 'disabled' })).status).toBe(200);
    expect(await ws.finishSignIn(state, code)).toBe('connection_disabled');
    expect(asked()).toEqual([]);
    expect((await ws.update(id, { status: 'active' })).status).toBe(200);
    expect(await ws.finishSignIn(state, code)).toBe('http_400');
    expect(await stored(id)).toEqual(NOTHING);
  });

  it('O02: a redirect of the token address is not followed, and what is no token answer stores nothing', async () => {
    const own = defineConnector(
      definition(
        { account: regions },
        codeFlow('{oauth}', { tokenUrl: 'https://{oauth}/own/token' }),
      ),
    );
    const account = { def: own, settings: { region: 'eu' } };
    const tokens = JSON.stringify({ access_token: 'at-07', refresh_token: 'rt-07' });
    const json = { 'content-type': 'application/json' };
    const answers: [string, TestReply][] = [
      ...[301, 302, 307, 308].flatMap((status) =>
        [REGIONS.us.oauth, REGIONS.eu.api, REGIONS.eu.oauth, 'evil.example'].map(
          (host): [string, TestReply] => [
            `${status} to ${host}`,
            { status, headers: { ...json, location: `https://${host}/token` }, body: tokens },
          ],
        ),
      ),
      ['HTML', { status: 200, headers: { 'content-type': 'text/html' }, body: '<p>Sign in</p>' }],
      ['HTML named JSON', { status: 200, headers: json, body: '<p>Sign in</p>' }],
      ['a form', { status: 200, headers: json, body: 'access_token=at-07&token_type=bearer' }],
      ['nothing', { status: 200, headers: json, body: '' }],
    ];
    for (const [what, reply] of answers) {
      ownAnswer = () => reply;
      const id = await make(account);
      const { url, state } = await ws.startSignIn(id);
      forget();
      expect(await ws.finishSignIn(state, vendor.codeFor(url)), what).toBe('oauth_bad_answer');
      expect(got(), what).toEqual([[`${REGIONS.eu.oauth}/own/token`, 'clientSecret']]);
      expect(asked(), what).toEqual([[REGIONS.eu.oauth, REGIONS.eu.oauth]]);
      expect(await stored(id), what).toEqual(NOTHING);
    }
    // The type of the answer alone decides nothing: tokens under another name are tokens.
    ownAnswer = () => ({ status: 200, headers: { 'content-type': 'text/html' }, body: tokens });
    const id = await make(account);
    const { url, state } = await ws.startSignIn(id);
    expect(await ws.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
  }, 30_000);

  it('O02: the longest name there is signs in at its own account; a longer one is refused without being told', async () => {
    const suffix = `.my.${SITE}`;
    const label = { pattern: NAME, suffix, oauth: COMPANY_OAUTH };
    const def = defineConnector(
      definition({ account: { setting: 'account', label } }, codeFlow('{oauth}')),
    );
    const longest = 'a'.repeat(63);
    const id = await signedIn({ def, settings: { account: longest } });
    await expire(id);
    expect(await call(id)).toMatchObject({ ok: true });
    expect(got().map(([at]) => at)).toEqual([
      `${COMPANY_OAUTH}/token`,
      `${longest}${suffix}/api/me`,
    ]);
    for (const long of ['b'.repeat(64), 'b'.repeat(254), 'b'.repeat(300), 'b.'.repeat(4_000)]) {
      const answer = await ws.update(id, { settings: { account: long } });
      expect(answer.issues).toEqual([{ path: 'settings.account', code: 'invalid_setting' }]);
      expect(JSON.stringify(answer.data)).not.toContain('bbb');
    }
    expect(await rowOf(id)).toMatchObject({ host: `${longest}${suffix}` });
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

  it('O06: changed in the database only while the vendor refuses: nothing is marked, and nobody is told', async () => {
    await somebodyToTell();
    const refused = async (account: Pick<Account, 'def' | 'settings'>, change?: object) => {
      vendor.mode.error = null;
      const id = await signedIn(account);
      await expire(id);
      vendor.mode.error = { status: 400, error: 'invalid_grant' };
      const hold = vendor.hold();
      const refreshing = refresh(id);
      try {
        await hold.reached;
        if (change !== undefined) await ws.changeRow(id, change);
      } finally {
        hold.release();
      }
      return { id, result: await refreshing, row: await ws.oauthRow(id) };
    };
    const cases: [string, Pick<Account, 'def' | 'settings'>, object][] = [
      ...MOVES.flatMap(([what, before, after]) =>
        rowChanges(after).map(([how, change]): (typeof cases)[number] => [
          `${what}, ${how}`,
          before,
          change,
        ]),
      ),
      ['another vendor', { def: firstDef, settings: {} }, { connector: secondDef.key }],
      ['no vendor', { def: firstDef, settings: {} }, { connector: 'timpvhs07_gone' }],
    ];
    for (const [what, account, change] of cases) {
      const { id, result, row } = await refused(account, change);
      expect(result, what).toEqual(SECRETS_UNAVAILABLE);
      expect(row, what).toMatchObject({
        ...NO_LEASE,
        refresh_failed_at: null,
        refresh_failed_code: null,
      });
      expect(await noticesOf(id), what).toEqual([]);
    }
    // Positive control: the row as it was is marked, and the administrators are told.
    for (const account of [region('eu'), { def: firstDef, settings: {} }]) {
      const { id, result, row } = await refused(account);
      expect(result).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
      expect(row).toMatchObject({ ...NO_LEASE, refresh_failed_code: 'oauth_invalid_grant' });
      expect((await noticesOf(id)).length).toBeGreaterThan(0);
    }
  }, 60_000);

  it('O06: changed in the database only while the vendor is away: no wait is written for the row', async () => {
    const away = async (account: Pick<Account, 'def' | 'settings'>, change?: object) => {
      vendor.mode.error = null;
      const id = await signedIn(account);
      await expire(id);
      vendor.mode.error = { status: 503, error: 'temporarily_unavailable' };
      const hold = vendor.hold();
      const refreshing = refresh(id);
      try {
        await hold.reached;
        if (change !== undefined) await ws.changeRow(id, change);
      } finally {
        hold.release();
      }
      return { result: await refreshing, row: await ws.oauthRow(id) };
    };
    for (const [what, before, after] of MOVES) {
      for (const [how, change] of rowChanges(after)) {
        const { result, row } = await away(before, change);
        expect(result, `${what}, ${how}`).toEqual(SECRETS_UNAVAILABLE);
        expect(row, `${what}, ${how}`).toMatchObject({ ...NO_LEASE, ...UNTOUCHED });
      }
    }
    // Nor are staff told of such a row, be the vendor away for hours or refusing for a day.
    const spoken = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [error, long, seen] of [
        [
          { status: 503, error: 'temporarily_unavailable' },
          `refresh_away_since = now() - interval '7 hours', refresh_refused_code = 'http_503'`,
          'vendor_away',
        ],
        [
          { status: 400, error: 'weird_code' },
          `refresh_tries = 12, refresh_refused_since = now() - interval '30 hours',
           refresh_refused_code = 'oauth_weird_code'`,
          'marked_oauth_weird_code',
        ],
      ] as const) {
        for (const changed of [true, false]) {
          const account = region('eu');
          vendor.mode.error = null;
          const id = await signedIn(account);
          await expire(id);
          await staffForgets(account.def);
          await ws.asMigrator(
            `update tenant.integration_oauth set ${long}, updated_at = now()
              where tenant_id = $1::uuid and connection_id = $2::uuid`,
            [ws.tenantId, id],
          );
          vendor.mode.error = error;
          const hold = vendor.hold();
          const refreshing = refresh(id);
          try {
            await hold.reached;
            if (changed) await ws.changeRow(id, { host: 'evil.example' });
          } finally {
            hold.release();
          }
          const result = await refreshing;
          if (changed) expect(result, seen).toEqual(SECRETS_UNAVAILABLE);
          expect(await staffSees(account.def), seen).toEqual(changed ? [] : [seen]);
        }
      }
    } finally {
      spoken.mockRestore();
    }
    // Positive control: the row as it was counts the failure.
    const { result, row } = await away(region('eu'));
    expect(result).toEqual({ ok: false, code: 'http_503', transient: true });
    expect(row).toMatchObject({ ...NO_LEASE, refresh_refused_code: 'http_503' });
  }, 60_000);

  it('O06: changed in the database only while the vendor refuses our client: nothing is paused, and staff hear nothing', async () => {
    const refused = async (account: Pick<Account, 'def' | 'settings'>, change?: object) => {
      vendor.mode.error = null;
      const id = await signedIn(account);
      await expire(id);
      await staffForgets(account.def);
      vendor.mode.error = { status: 401, error: 'invalid_client' };
      const hold = vendor.hold();
      const refreshing = refresh(id);
      try {
        await hold.reached;
        if (change !== undefined) await ws.changeRow(id, change);
      } finally {
        hold.release();
      }
      const result = await refreshing;
      return { result, row: await ws.oauthRow(id), staff: await staffSees(account.def) };
    };
    const first = { def: firstDef, settings: {} };
    const cases: [string, Pick<Account, 'def' | 'settings'>, object][] = [
      ...MOVES.flatMap(([what, before, after]) =>
        rowChanges(after).map(([how, change]): (typeof cases)[number] => [
          `${what}, ${how}`,
          before,
          change,
        ]),
      ),
      ['another vendor', first, { connector: secondDef.key }],
      ['no vendor', first, { connector: 'timpvhs07_gone' }],
    ];
    const spoken = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [what, account, change] of cases) {
        const { result, row, staff } = await refused(account, change);
        expect(result, what).toEqual(SECRETS_UNAVAILABLE);
        expect(row, what).toMatchObject({ ...NO_LEASE, ...UNTOUCHED });
        expect(staff, what).toEqual([]);
      }
      expect(spoken).not.toHaveBeenCalled();
      // Positive control: the row as it was is paused, and staff hear of it.
      for (const account of [region('eu'), company('acme'), first]) {
        const { result, row, staff } = await refused(account);
        expect(result).toEqual(PAUSED);
        expect(row).toMatchObject({
          ...NO_LEASE,
          refresh_failed_at: null,
          refresh_tries: 1,
          refresh_refused_code: 'oauth_invalid_client',
        });
        expect(staff).toEqual(['alert oauth_invalid_client']);
      }
    } finally {
      spoken.mockRestore();
    }
  }, 60_000);

  it("O03: a vendor's own word for a dead token counts by the host that answered", async () => {
    const spoken = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [name, result, row] of [
        ['known', FAILED, { refresh_failed_code: 'oauth_invalid_grant' }],
        [
          'other',
          PAUSED,
          { refresh_failed_code: null, refresh_refused_code: 'oauth_consent_required' },
        ],
      ] as const) {
        const answers = (status: number, body: JsonObject) => () => ({
          status,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        ownAnswer = answers(200, { access_token: 'at-1', refresh_token: 'rt-1', expires_in: 30 });
        const id = await ws.create({ connector: sayingDef.key, settings: { region: name } });
        const { state } = await ws.startSignIn(id);
        expect(await ws.finishSignIn(state, 'a-code-03')).toBe('ok');
        ownAnswer = answers(400, { error: 'consent_required' });
        forget();
        expect(await refresh(id), name).toEqual(result);
        expect(asked(), name).toEqual([[SAYING[name].oauth, SAYING[name].oauth]]);
        expect(await ws.oauthRow(id), name).toMatchObject(row);
      }
    } finally {
      spoken.mockRestore();
    }
  });

  it('O06: broken, paused and ended rows beside due ones: the job asks the vendor for the due ones alone', async () => {
    const own = await accountWorkspace();
    const signIn = async (account: Account) => {
      const id = await own.create({ connector: account.def.key, settings: account.settings });
      const { url, state } = await own.startSignIn(id);
      expect(await own.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
      return id;
    };
    // The second was marked by an earlier version for a fault of ours: it is asked again.
    const due = [await signIn(region('eu')), await signIn(company('acme'))];
    const others: string[] = [];
    for (let i = 0; i < 27; i += 1) {
      const { def, settings } = region('us');
      others.push(await own.create({ connector: def.key, settings }));
    }
    const [broken, paused, ended] = [others.slice(0, 3), others.slice(3, 25), others.slice(25)];
    const change = (sql: string, ids: readonly string[]) =>
      own.asMigrator(`${sql} where tenant_id = $1::uuid and connection_id = any($2::uuid[])`, [
        own.tenantId,
        ids,
      ]);
    await own.asMigrator(
      `update tenant.integration_connections
          set host = case when id = any($3::uuid[]) then 'evil.example' else host end,
              secret_names = '{oauthAccessToken,oauthRefreshToken}'
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [own.tenantId, others, broken],
    );
    await own.asMigrator(
      `insert into tenant.integration_oauth (tenant_id, connection_id, flow, expires_at, connected_at)
       select $1::uuid, id, 'code', now() + interval '1 minute', now() - interval '10 minutes'
         from unnest($2::uuid[]) as id`,
      [own.tenantId, others],
    );
    await change(
      `update tenant.integration_oauth
          set refresh_retry_at = now() + interval '20 minutes', refresh_tries = 5`,
      paused,
    );
    await change(
      `update tenant.integration_oauth
          set refresh_failed_at = now() - interval '1 hour',
              refresh_failed_code = 'oauth_invalid_grant'`,
      ended,
    );
    await change(
      `update tenant.integration_oauth
          set expires_at = now() + interval '20 minutes', connected_at = now() - interval '10 minutes'`,
      due,
    );
    await change(
      `update tenant.integration_oauth
          set refresh_failed_at = now() - interval '1 hour',
              refresh_failed_code = 'oauth_invalid_client'`,
      due.slice(1),
    );
    forget();
    const ctx = {
      job: 'connections.oauth.refresh',
      tenantId: own.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: own.db,
      actor: { userId: null, staffId: null, requestId: 'timpvh-merge-job' },
      idempotencyKey: 'timpvh-merge',
    } as unknown as JobContext;
    await expect(refreshOAuthConnections(ctx)).resolves.toBeUndefined();
    expect(got()).toEqual([
      [`${REGIONS.eu.oauth}/token`, 'clientSecret refreshToken'],
      [`${COMPANY_OAUTH}/token`, 'clientSecret refreshToken'],
    ]);
    for (const id of due) {
      expect(await own.oauthRow(id)).toMatchObject({ ...NO_LEASE, ...UNTOUCHED });
      expect((await own.oauthRow(id))?.refreshed_at).not.toBeNull();
    }
    for (const id of others) expect((await own.oauthRow(id))?.refreshed_at).toBeNull();
  }, 60_000);

  it('O06: two updates at once while the vendor answers: one wins, and the tokens are those of its host', async () => {
    const [, before, after] = MOVES[0] as (typeof MOVES)[number];
    const moved = after.settings;
    const kept = { ...before.settings, tenantId: '42' };
    for (const order of [
      [moved, kept],
      [kept, moved],
      [moved, moved],
      [kept, kept],
    ]) {
      const id = await signedIn(before);
      await expire(id);
      const expectedVersion = (await rowOf(id)).version;
      const hold = vendor.hold();
      const refreshing = refresh(id);
      let statuses: number[] = [];
      try {
        await hold.reached;
        const answers = await Promise.all(
          order.map((settings) => ws.call('connections.update', { id, expectedVersion, settings })),
        );
        statuses = answers.map(({ status }) => status);
      } finally {
        hold.release();
      }
      expect([...statuses].sort()).toEqual([200, 409]);
      const row = await rowOf(id);
      const at = JSON.stringify([order, statuses]);
      expect(row.settings, at).toEqual(order[statuses.indexOf(200)]);
      expect(row.version, at).toBe(expectedVersion + 1);
      if (row.host === before.api) {
        expect(await refreshing, at).toEqual({ ok: true, refreshed: true });
        expect(await call(id), at).toMatchObject({ ok: true });
      } else {
        expect(row.host, at).toBe(after.api);
        expect(await refreshing, at).toEqual(BUSY);
        expect(await stored(id), at).toEqual(NOTHING);
      }
      expect(vendor.asked.filter((r) => r.path === '/token').map((r) => r.host)).toEqual([
        before.oauth,
      ]);
      vendor.reset();
    }
  });

  it('O06: disabled while the vendor answers: the call goes nowhere, and the new token is kept for later', async () => {
    const account = region('eu');
    const id = await signedIn(account);
    await expire(id);
    const hold = vendor.hold();
    const calling = call(id);
    try {
      await hold.reached;
      expect((await ws.update(id, { status: 'disabled' })).status).toBe(200);
    } finally {
      hold.release();
    }
    expect(await calling).toMatchObject({ ok: false, code: 'connection_disabled' });
    expect(got().map(([at]) => at)).toEqual([`${account.oauth}/token`]);
    // The vendor has ended the old refresh token: without the new one the connection were lost.
    expect((await ws.update(id, { status: 'active' })).status).toBe(200);
    expect(await call(id)).toMatchObject({ ok: true });
    expect(got().map(([at]) => at)).toEqual([`${account.oauth}/token`, `${account.api}/api/me`]);
  });

  it('O06: twenty broken rows, which stay due and come first, keep the job from no other connection', async () => {
    const own = await accountWorkspace();
    const signIn = async (account: Account) => {
      const id = await own.create({ connector: account.def.key, settings: account.settings });
      const { url, state } = await own.startSignIn(id);
      expect(await own.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
      return id;
    };
    const good = [await signIn(region('eu')), await signIn(company('acme'))];
    const broken: string[] = [];
    for (let i = 0; i < 23; i += 1) {
      const { def, settings } = region('us');
      broken.push(await own.create({ connector: def.key, settings }));
    }
    await own.asMigrator(
      `update tenant.integration_connections
          set host = 'evil.example', secret_names = '{oauthAccessToken,oauthRefreshToken}'
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [own.tenantId, broken],
    );
    await own.asMigrator(
      `insert into tenant.integration_oauth (tenant_id, connection_id, flow, expires_at, connected_at)
       select $1::uuid, id, 'code', now() + interval '1 minute', now() - interval '10 minutes'
         from unnest($2::uuid[]) as id`,
      [own.tenantId, broken],
    );
    await own.asMigrator(
      `update tenant.integration_oauth
          set expires_at = now() + interval '20 minutes', connected_at = now() - interval '10 minutes'
        where tenant_id = $1::uuid and connection_id = any($2::uuid[])`,
      [own.tenantId, good],
    );
    const auditOf = () =>
      own.asMigrator(
        `select object_id, action from tenant.audit_log
          where tenant_id = $1::uuid and object_id = any($2::text[]) and action like '%oauth%'`,
        [own.tenantId, broken],
      );
    forget();
    const ctx = {
      job: 'connections.oauth.refresh',
      tenantId: own.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: own.db,
      actor: { userId: null, staffId: null, requestId: 'timpvhs07-job' },
      idempotencyKey: 'timpvhs07',
    } as unknown as JobContext;
    // Every due connection was tried, so nothing is left for another run.
    await expect(refreshOAuthConnections(ctx)).resolves.toBeUndefined();
    // The connectors take turns, so the one without a broken row comes first.
    expect(got()).toEqual([
      [`${COMPANY_OAUTH}/token`, 'clientSecret refreshToken'],
      [`${REGIONS.eu.oauth}/token`, 'clientSecret refreshToken'],
    ]);
    for (const id of good) expect((await own.oauthRow(id))?.refreshed_at).not.toBeNull();
    for (const id of broken) {
      expect(await own.oauthRow(id)).toMatchObject({ ...NO_LEASE, refresh_failed_at: null });
    }
    // And a broken row leaves no trace, however often it is tried.
    expect(await auditOf()).toEqual([]);
  }, 60_000);

  it('O06: a box that does not open claims no lease, asks no vendor and writes nothing', async () => {
    const written = async (id: string) => {
      const [row] = await ws.asMigrator(
        `select (select count(*)::int from tenant.audit_log
                  where tenant_id = $1::uuid and object_id = $2) as audit,
                (select count(*)::int from tenant.outbox
                  where tenant_id = $1::uuid and payload->>'connectionId' = $2) as outbox`,
        [ws.tenantId, id],
      );
      return row;
    };
    const setBox = (id: string, box: unknown) =>
      ws.asMigrator(
        `update tenant.integration_connections set secret_box = $3::text::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [ws.tenantId, id, JSON.stringify(box)],
      );
    const cc = async () => {
      const id = await make({ def: secondCcDef, settings: {} });
      expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
      return id;
    };
    const other = (await rowOf(await signedIn(region('eu')))).secretBox;
    for (const [what, id] of [
      ['account hosts', await signedIn(region('eu'))],
      ['fixed hosts', await signedIn({ def: firstDef, settings: {} })],
      ['client credentials', await cc()],
    ] as const) {
      await expire(id);
      const { secretBox } = await rowOf(id);
      await setBox(id, other);
      const before = { rows: await written(id), oauth: await ws.oauthRow(id) };
      forget();
      // The job gives such a row no place of its 20, so each try has to cost nothing.
      expect(await refresh(id), what).toEqual(SECRETS_UNAVAILABLE);
      expect({ rows: await written(id), oauth: await ws.oauthRow(id) }, what).toEqual(before);
      expect(asked(), what).toEqual([]);
      await setBox(id, secretBox);
      expect(await refresh(id), what).toEqual({ ok: true, refreshed: true });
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

// ---------- a client of the connection ----------

describe('a client of the connection', () => {
  const OWN_SUFFIX = `.my.${SITE}`;
  const ownHost = (name: string) => `${name}${OWN_SUFFIX}`;
  /** Salesforce's shape: a name before the ending, and the sign-in at the customer's own host. */
  const orgs: AccountHosts = {
    setting: 'account',
    label: { pattern: NAME, suffix: OWN_SUFFIX },
  };
  const OWN_SECRETS = [
    { name: 'clientId', labelKey },
    { name: 'clientSecret', labelKey },
    { name: 'note', labelKey },
  ];
  const ownOAuth = (host: string, over: Partial<ConnectionOAuth> = {}): ConnectionOAuth => ({
    client: 'connection',
    flow: 'client_credentials',
    tokenUrl: `https://${host}/token`,
    revokeUrl: `https://${host}/revoke`,
    scopes: ['read'],
    ...over,
  });
  const ownDefinition = (
    hosts: ConnectorDef['hosts'],
    over: Partial<ConnectorDef> = {},
  ): ConnectorDef => ({
    ...definition(hosts, codeFlow('{oauth}')),
    secrets: OWN_SECRETS,
    oauth: ownOAuth('fixed' in hosts ? (hosts.fixed[0] ?? '') : '{oauth}'),
    ...over,
  });

  // What the connector's own code was given, as text.
  const saw: { by: string; text: string }[] = [];
  const note = (by: string, value: unknown) => saw.push({ by, text: JSON.stringify(value) });
  const textOf = (body: Uint8Array) => Buffer.from(body).toString('utf8');
  /** `me`, an operation that places the input's text, and one whose answer repeats values. */
  const withCode = (hosts: ConnectorDef['hosts'], over: Partial<ConnectorDef> = {}) => {
    const base = ownDefinition(hosts);
    const operation = (
      key: string,
      path: string,
      headers: (input: JsonObject) => Record<string, string>,
      raw?: true,
    ): ConnectorDef['operations'][number] => ({
      key,
      labelKey,
      input: [],
      output: [],
      build: (conn, input) => {
        note('build', [conn, input]);
        return {
          method: 'GET',
          url: `https://${conn.host}${path}${String(input.query ?? '')}`,
          headers: headers(input),
        };
      },
      read: (res) => {
        note('read', [res.headers, textOf(res.body)]);
        return { text: textOf(res.body) };
      },
      readError: (res) => {
        note('readError', [res.headers, textOf(res.body)]);
        return { text: textOf(res.body) };
      },
      ...(raw === undefined ? {} : { raw }),
    });
    const bearer = { authorization: 'Bearer {{secret:oauthAccessToken}}' };
    const echoed = operation('echo', '/echo', () => bearer);
    return defineConnector({
      ...base,
      operations: [
        operation('me', '/api/me', () => bearer),
        operation('place', '/echo', (input) => ({ ...bearer, 'x-place': String(input.text) })),
        echoed,
        {
          ...echoed,
          key: 'moved',
          build: (conn, input) => ({ ...echoed.build(conn, input), policy: { maxRedirects: 1 } }),
        },
        operation('bytes', '/echo', () => bearer, true),
      ],
      deriveSecrets: (values) => {
        note('deriveSecrets', values);
        return {};
      },
      cleanSecrets: (values) => {
        note('cleanSecrets', values);
        return [];
      },
      ...over,
    });
  };

  const orgDef = withCode({ account: orgs });
  /** ServiceTitan's shape: two environments, each with a sign-in host. */
  const envDef = withCode({ account: regions });
  const fixedDef = withCode({ fixed: [FIRST] });
  const org = (name: string): Account => ({
    def: orgDef,
    settings: { account: name },
    api: ownHost(name),
    oauth: ownHost(name),
  });
  const env = (name: keyof typeof REGIONS): Account => ({ ...region(name), def: envDef });
  const fixed: Account = { def: fixedDef, settings: {}, api: FIRST, oauth: FIRST };
  const SHAPES = [org('acme'), env('eu'), fixed];

  /** Answers `/echo` and `/own/token`; set by a test, gone after it. */
  type Echo = { status: number; headers?: Record<string, string>; body: string };
  let echo: () => Echo | Promise<Echo>;
  let tokenReply: (fields: URLSearchParams) => { status: number; body: JsonObject };
  let outer: AccountVendor;

  beforeAll(async () => {
    outer = vendor;
    vendor = await startAccountVendor({
      api: [ownHost('acme'), ownHost('acme-2'), REGIONS.eu.api, REGIONS.sa.api, REGIONS.us.api],
      oauth: [REGIONS.eu.oauth, REGIONS.us.oauth, FIRST],
      other: async (req) => {
        if (req.path === '/echo') {
          const { headers, ...reply } = await echo();
          return { ...reply, headers: { 'content-type': 'application/json', ...headers } };
        }
        if (req.path !== '/own/token') return { status: 404, body: '' };
        const { status, body } = tokenReply(new URLSearchParams(req.body));
        return {
          status,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        };
      },
    });
    setEgressForTests(vendor.gate);
    vendor.stubClient(ENV.clientIdEnv, ENV.clientSecretEnv);
  }, 60_000);
  beforeEach(() => {
    vendor.reset();
    saw.length = 0;
    echo = () => ({ status: 200, body: '{}' });
    tokenReply = () => ({ status: 500, body: {} });
  });
  afterAll(async () => {
    const own = vendor;
    vendor = outer;
    setEgressForTests(vendor.gate);
    vendor.stubClient(ENV.clientIdEnv, ENV.clientSecretEnv);
    await own.close();
  });

  let clients = 0;
  const newClient = (secret?: string) => vendor.addClient(`customer-client-${++clients}`, secret);
  const secretsOf = (client: VendorClient) => ({
    clientId: client.id,
    clientSecret: client.secret,
  });
  const makeOwn = (
    { def, settings }: Pick<Account, 'def' | 'settings'>,
    secrets: Record<string, string>,
  ) => ws.create({ connector: def.key, settings, secrets });
  const callOp = (id: string, operation: string, input: JsonObject = {}) =>
    callConnector(ws.db, ws.actor, {
      connectionId: id,
      operation,
      input,
      source: 'import',
      features: ws.features,
    });
  /** The client whose access token the connection holds; undefined without a token. */
  async function holder(id: string, def: ConnectorDef) {
    const { accessToken } = openTokens(await rowOf(id), def);
    return accessToken === undefined ? undefined : vendor.clientOf(accessToken);
  }
  async function give(id: string, secrets: Record<string, string | null>): Promise<void> {
    const { status, data } = await ws.update(id, { secrets });
    expect(status, JSON.stringify(data)).toBe(200);
  }
  /** The audit, outbox and call rows of the connection. */
  async function written(id: string) {
    const [row] = await ws.asMigrator(
      `select (select count(*)::int from tenant.audit_log
                where tenant_id = $1::uuid and object_id = $2) as audit,
              (select count(*)::int from tenant.outbox
                where tenant_id = $1::uuid and payload->>'connectionId' = $2) as outbox,
              (select count(*)::int from tenant.connector_calls
                where tenant_id = $1::uuid and connection_id = $2::uuid) as calls`,
      [ws.tenantId, id],
    );
    return row as { audit: number; outbox: number; calls: number };
  }
  async function lastUpdateAudit(id: string): Promise<JsonObject> {
    const rows = await ws.asMigrator(
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and object_id = $2 and action = 'connection.update'
        order by at desc, id desc limit 1`,
      [ws.tenantId, id],
    );
    return rows[0]?.detail as JsonObject;
  }

  const CANARY = 'timpvhs04a-canary';
  /** What the process wrote to the console and its streams while `run` ran. */
  async function outputOf(run: () => Promise<void>): Promise<string> {
    const consoleLines: string[] = [];
    const streamWrites: string[] = [];
    captureOutput({ canary: CANARY, consoleLines, streamWrites });
    try {
      await run();
      console.error(CANARY);
      process.stdout.write(CANARY);
    } finally {
      vi.restoreAllMocks();
    }
    expect(consoleLines.join('\n')).toContain(CANARY);
    expect(streamWrites.join('\n')).toContain(CANARY);
    return [...consoleLines, ...streamWrites].join('\n');
  }
  /** Where any form of the values stands: the texts given and every row but the sealed boxes. */
  async function leaksOf(values: Record<string, string>, texts: Record<string, unknown>) {
    const needles = Object.entries(values).flatMap(([name, value]) => formsOf(name, value));
    const rows = await tenantRows(ws.tenantId, { integration_connections: 'secret_box' });
    for (const table of ['audit_log', 'outbox', 'connector_calls', 'integration_oauth']) {
      expect(rows.find((sink) => sink.table === table)?.rows, table).toBeGreaterThan(0);
    }
    return [
      ...rows,
      ...Object.entries(texts).map(([where, value]) => ({
        where,
        // As text and as JSON: a quote in a value stands escaped in the second.
        text: typeof value === 'string' ? value : `${JSON.stringify(value)}`,
      })),
    ].flatMap(({ where, text }) => foundIn(text, needles).map((label) => `${where}: ${label}`));
  }

  // ---------- definitions ----------

  it('K01: a client of the connection is accepted with account hosts of every form, and with fixed ones', () => {
    for (const hosts of [
      { account: orgs },
      { account: regions },
      { account: companies },
      { fixed: [FIRST] },
    ] as const) {
      const def = ownDefinition(hosts as ConnectorDef['hosts']);
      expect(defineConnector(def)).toBe(def);
    }
    const platform = definition({ fixed: [FIRST] }, codeFlow(FIRST, { client: 'platform' }));
    expect(defineConnector(platform)).toBe(platform);
  });

  it('K01: a mix with the platform client, the code flow and missing secrets are refused', () => {
    const { clientIdEnv, clientSecretEnv } = ENV;
    const [id, secret] = OWN_SECRETS as [(typeof OWN_SECRETS)[0], (typeof OWN_SECRETS)[0]];
    const mix = "names a variable of the platform's client beside a client of the connection";
    const cases: [Partial<ConnectorDef>, string][] = [
      [{ oauth: { ...ownOAuth('{oauth}'), clientIdEnv } as never }, mix],
      [{ oauth: { ...ownOAuth('{oauth}'), clientSecretEnv } as never }, mix],
      [{ oauth: { ...ownOAuth('{oauth}'), ...ENV } as never }, mix],
      [{ oauth: { ...ownOAuth('{oauth}'), clientIdEnv: '' } as never }, mix],
      [
        { oauth: { ...codeFlow('{oauth}'), client: 'connection' } as never },
        'code flow has a client of the connection',
      ],
      [{ secrets: [] }, 'needs the secret clientId'],
      [{ secrets: [secret] }, 'needs the secret clientId'],
      [{ secrets: [id] }, 'needs the secret clientSecret'],
      ...['tenant', '', null, true].map((client): [Partial<ConnectorDef>, string] => [
        { oauth: { ...codeFlow('{oauth}'), client } as never },
        'has an unknown client',
      ]),
      [
        {
          oauth: {
            ...codeFlow('{oauth}'),
            client: 'platform',
            clientIdEnv: undefined,
          } as never,
        },
        'clientIdEnv is not OAUTH_*',
      ],
    ];
    for (const [over, why] of cases) {
      const def = ownDefinition({ account: regions }, over);
      const at = JSON.stringify(over);
      expect(() => defineConnector(def), at).toThrow(TypeError);
      expect(() => defineConnector(def), at).toThrow(why);
      expect(getConnector(def.key)).toBeUndefined();
    }
  });

  // ---------- whose client, and where it goes ----------

  it('K02: each connection signs in with its own client, and never with the platform one', async () => {
    for (const { def, settings, api, oauth } of SHAPES) {
      const [first, second] = [newClient(), newClient()];
      const ids = [
        await makeOwn({ def, settings }, secretsOf(first)),
        await makeOwn({ def, settings }, secretsOf(second)),
      ];
      forget();
      for (const id of ids) expect(await callOp(id, 'me')).toMatchObject({ ok: true, status: 200 });
      expect(vendor.seen.slice(from).map((r) => [r.host, r.path, r.client])).toEqual([
        [oauth, '/token', first.id],
        [api, '/api/me', first.id],
        [oauth, '/token', second.id],
        [api, '/api/me', second.id],
      ]);
      expect(await holder(ids[0] as string, def)).toBe(first.id);
      expect(await holder(ids[1] as string, def)).toBe(second.id);
      // The token held is used again, and one that runs out is asked for with the same client.
      forget();
      expect(await callOp(ids[0] as string, 'me')).toMatchObject({ ok: true });
      await expire(ids[0] as string);
      expect(await callOp(ids[0] as string, 'me')).toMatchObject({ ok: true });
      expect(vendor.seen.slice(from).map((r) => [r.path, r.client])).toEqual(
        ['/api/me', '/token', '/api/me'].map((path) => [path, first.id]),
      );
    }
  });

  it("K03: the client secret reaches the token and revoke address of the customer's host only", async () => {
    for (const account of [org('acme'), org('acme-2'), env('eu'), env('sa')]) {
      const { def, api, oauth } = account;
      const id = await makeOwn(account, secretsOf(newClient()));
      forget();
      expect(await callOp(id, 'me')).toMatchObject({ ok: true });
      expect((await ws.call('connections.remove', { id })).status).toBe(200);
      expect(got(), def.key).toEqual([
        [`${oauth}/token`, 'clientSecret'],
        [`${api}/api/me`, 'accessToken'],
        [`${oauth}/revoke`, 'accessToken clientSecret'],
      ]);
      expect(asked()).toEqual([
        [oauth, oauth],
        [api, api],
        [oauth, oauth],
      ]);
      expect(vendor.asked.map((r) => r.secretNames)).toEqual([
        ['oauthClientBasic'],
        ['oauthAccessToken'],
        ['oauthClientBasic'],
      ]);
      expect(vendor.live.access.size).toBe(0);
      vendor.reset();
    }
  });

  it('K04: a missing or blank client value: oauth_not_configured, no call, no lease, no audit or outbox row', async () => {
    const { id: clientId, secret: clientSecret } = newClient();
    const none = { ok: false, code: 'oauth_not_configured', transient: false };
    for (const secrets of [
      {},
      { note: 'a-note-04' },
      { clientId },
      { clientSecret },
      { clientId: '   ', clientSecret },
      { clientId, clientSecret: '\t ' },
    ] as Record<string, string>[]) {
      for (const shape of SHAPES) {
        const at = `${shape.def.key} ${Object.keys(secrets)}`;
        const id = await makeOwn(shape, secrets);
        const before = await written(id);
        expect(await callOp(id, 'me'), at).toMatchObject(none);
        expect(await refresh(id), at).toEqual(none);
        expect(await written(id), at).toEqual(before);
        expect(await ws.oauthRow(id), at).toBeNull();
        expect(clientOf(await rowOf(id), shape.def)).toBeNull();
      }
    }
    expect(vendor.asked).toEqual([]);
    expect(saw.filter(({ by }) => by === 'build')).toEqual([]);
  });

  // ---------- a changed client ----------

  it('K05: a client value given, the same one too, or cleared drops the token and the OAuth row', async () => {
    const client = newClient();
    const next = newClient();
    const changes: [string, Record<string, string | null>][] = [
      ['another secret', { clientSecret: next.secret }],
      ['another id', { clientId: next.id }],
      ['both', secretsOf(next)],
      ['the same secret', { clientSecret: client.secret }],
      ['the same id', { clientId: client.id }],
      ['the secret cleared', { clientSecret: null }],
      ['the id cleared', { clientId: null }],
    ];
    for (const [what, secrets] of changes) {
      const id = await makeOwn(org('acme'), secretsOf(client));
      expect(await refresh(id), what).toEqual({ ok: true, refreshed: true });
      expect((await rowOf(id)).secretNames).toContain('oauthAccessToken');
      await give(id, secrets);
      const { secretNames } = await rowOf(id);
      expect(secretNames, what).toEqual(
        ['clientId', 'clientSecret'].filter((name) => secrets[name] !== null),
      );
      expect(await ws.oauthRow(id), what).toBeNull();
      const detail = await lastUpdateAudit(id);
      expect(detail, what).toMatchObject({ oauthCleared: true });
      for (const { id: name, secret } of [client, next]) {
        expect(foundIn(JSON.stringify(detail), formsOf('id', name))).toEqual([]);
        expect(foundIn(JSON.stringify(detail), formsOf('secret', secret))).toEqual([]);
      }
    }
  });

  it('K05: any other update keeps the token, and nothing is said to be cleared where nothing was', async () => {
    const id = await makeOwn(org('acme'), secretsOf(newClient()));
    await refresh(id);
    const before = openTokens(await rowOf(id), orgDef);
    const row = await ws.oauthRow(id);
    for (const change of [
      { name: 'Renamed' },
      { settings: { account: 'acme', tenantId: '42' } },
      { secrets: { note: 'a-note-05' } },
      { secrets: { note: null } },
    ] as JsonObject[]) {
      expect((await ws.update(id, change)).status).toBe(200);
      expect(openTokens(await rowOf(id), orgDef)).toEqual(before);
      expect(await ws.oauthRow(id)).toEqual(row);
      expect(await lastUpdateAudit(id)).not.toHaveProperty('oauthCleared');
    }
    // No token was there yet.
    const fresh = await makeOwn(org('acme'), {});
    await give(fresh, secretsOf(newClient()));
    expect(await lastUpdateAudit(fresh)).not.toHaveProperty('oauthCleared');
  });

  it("K05: a connector with the platform's client and secrets of those names is untouched", async () => {
    const def = defineConnector(
      definition({ account: regions }, codeFlow('{oauth}'), { secrets: OWN_SECRETS }),
    );
    const id = await signedIn({ def, settings: { region: 'eu' } });
    const before = openTokens(await rowOf(id), def);
    const row = await ws.oauthRow(id);
    for (const clientSecret of ['a-secret-05', null]) {
      await give(id, { clientId: 'an-id-05', clientSecret });
      expect(openTokens(await rowOf(id), def)).toEqual(before);
      expect(await ws.oauthRow(id)).toEqual(row);
      expect(await lastUpdateAudit(id)).not.toHaveProperty('oauthCleared');
    }
    // And its client is still the platform's.
    expect(clientOf(await rowOf(id), def)).toEqual(vendor.platformClient);
  });

  it('K06: a wrong client secret corrected within 15 minutes of its refusal works at once', async () => {
    const failed = { ok: false, code: 'oauth_refresh_failed', transient: false };
    for (const shape of SHAPES) {
      const client = newClient();
      const id = await makeOwn(shape, { ...secretsOf(client), clientSecret: 'not-the-secret-06' });
      forget();
      expect(await callOp(id, 'me')).toMatchObject(failed);
      expect(await ws.oauthRow(id)).toMatchObject({ refresh_failed_code: 'oauth_invalid_client' });
      // The wait holds as long as the values stay.
      expect(await callOp(id, 'me')).toMatchObject(failed);
      expect(vendor.asked).toHaveLength(1);
      await give(id, { clientSecret: client.secret });
      expect(await callOp(id, 'me')).toMatchObject({ ok: true, status: 200 });
      expect(await ws.oauthRow(id)).toMatchObject({ refresh_failed_at: null });
      vendor.reset();
    }
  });

  it("K06: what the vendor says of the customer's own client is the customer's: marked, told and asked again after 15 minutes, with no word to staff", async () => {
    await somebodyToTell();
    const own = { def: repeatDef, settings: { account: 'acme' } };
    const good = { status: 200, body: { access_token: 'at-06-again', expires_in: 30 } };
    const cases: [Pick<Account, 'def' | 'settings'>, string, () => void, () => void][] = [
      ...SHAPES.map((shape): (typeof cases)[number] => [
        shape,
        'oauth_invalid_client',
        () => {
          vendor.mode.error = { status: 401, error: 'invalid_client' };
        },
        () => {
          vendor.mode.error = null;
        },
      ]),
      ...(
        [
          [401, { error: 'invalid_client' }, 'oauth_invalid_client'],
          [401, {}, 'http_401'],
          [400, { error: 'unauthorized_client' }, 'oauth_unauthorized_client'],
          [400, { error: 'admin_policy_enforced' }, 'oauth_admin_policy_enforced'],
          [403, {}, 'http_403'],
        ] as const
      ).map(([status, body, code]): (typeof cases)[number] => [
        own,
        code,
        () => {
          tokenReply = () => ({ status, body });
        },
        () => {
          tokenReply = () => good;
        },
      ]),
    ];
    const spoken = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [shape, code, refuse, heal] of cases) {
        await staffForgets(shape.def);
        const id = await makeOwn(shape, secretsOf(newClient()));
        refuse();
        forget();
        // More than the three in a row after which staff see a refusal nobody listed.
        for (let n = 1; n <= 4; n += 1) {
          expect(await refresh(id), code).toEqual(FAILED);
          expect(await refresh(id), code).toEqual(FAILED);
          expect(vendor.asked, code).toHaveLength(n);
          expect(await ws.oauthRow(id), code).toMatchObject({
            ...NO_LEASE,
            ...UNTOUCHED,
            refresh_failed_at: expect.any(Date),
            refresh_failed_code: code,
          });
          await ws.asMigrator(
            `update tenant.integration_oauth set refresh_failed_at = now() - interval '16 minutes'
              where tenant_id = $1::uuid and connection_id = $2::uuid`,
            [ws.tenantId, id],
          );
        }
        // Told once, of the first.
        expect(await noticesOf(id), code).toEqual([{ subject: { connectionId: id, code } }]);
        heal();
        expect(await refresh(id), code).toEqual({ ok: true, refreshed: true });
        expect(await ws.oauthRow(id), code).toMatchObject(UNTOUCHED);
        expect(await staffSees(shape.def), code).toEqual([]);
      }
      expect(spoken).not.toHaveBeenCalled();

      // What passes by itself marks nothing here either.
      const id = await makeOwn(own, secretsOf(newClient()));
      tokenReply = () => ({ status: 400, body: { error: 'temporarily_unavailable' } });
      expect(await refresh(id)).toMatchObject({ code: 'oauth_refresh_unavailable' });
      const passing = { ...NO_LEASE, refresh_failed_at: null, refresh_failed_code: null };
      expect(await ws.oauthRow(id)).toMatchObject({
        ...passing,
        refresh_retry_at: null,
        refresh_refused_code: 'oauth_temporarily_unavailable',
      });
      // Nor do staff hear of a vendor that has been away for long: its account is the customer's.
      await staffForgets(own.def);
      await ws.asMigrator(
        `update tenant.integration_oauth
            set refresh_away_since = now() - interval '7 hours',
                refresh_refused_since = now() - interval '7 hours'
          where tenant_id = $1::uuid and connection_id = $2::uuid`,
        [ws.tenantId, id],
      );
      expect(await refresh(id)).toMatchObject({ code: 'oauth_refresh_unavailable' });
      expect(await ws.oauthRow(id)).toMatchObject(passing);
      expect(await staffSees(own.def)).toEqual([]);
      expect(await noticesOf(id)).toEqual([]);
      expect(spoken).not.toHaveBeenCalled();

      // Positive control: the same answer to the platform's client, on account hosts too, is ours.
      vendor.stubClient(K13_ENV.clientIdEnv, K13_ENV.clientSecretEnv);
      await staffForgets(signInDef);
      tokenReply = () => ({ ...good, body: { ...good.body, refresh_token: 'rt-06' } });
      const ours = await ws.create({ connector: signInDef.key, settings: { region: 'eu' } });
      const { state } = await ws.startSignIn(ours);
      expect(await ws.finishSignIn(state, 'a-code-06')).toBe('ok');
      tokenReply = () => ({ status: 401, body: { error: 'invalid_client' } });
      expect(await refresh(ours)).toEqual(PAUSED);
      expect(await noticesOf(ours)).toEqual([]);
      expect(await staffSees(signInDef)).toEqual(['alert oauth_invalid_client']);
      await ws.asMigrator(
        `update tenant.integration_oauth set refresh_retry_at = now()
          where tenant_id = $1::uuid and connection_id = $2::uuid`,
        [ws.tenantId, ours],
      );
      tokenReply = () => good;
      expect(await refresh(ours)).toEqual({ ok: true, refreshed: true });
      expect(await staffSees(signInDef)).toContain('refreshed');
    } finally {
      spoken.mockRestore();
    }
  }, 60_000);

  // ---------- a client changed beside a refresh ----------

  /** The two clients of a K07 case and a connection with the first one, its token running out. */
  async function changing(shape: Account) {
    const [old, next] = [newClient(), newClient()];
    const id = await makeOwn(shape, secretsOf(old));
    expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
    await expire(id);
    forget();
    return { id, old, next };
  }
  /** The client the token requests since `forget` came with, in order. */
  const tokenClients = () =>
    vendor.seen
      .slice(from)
      .filter((r) => r.path === '/token')
      .map((r) => r.client);

  it('K07: changed while the vendor answers: oauth_refresh_busy, and nothing of the old client is kept', async () => {
    for (const shape of SHAPES) {
      for (const secretOnly of [false, true]) {
        const { id, old, next } = await changing(shape);
        const hold = vendor.hold();
        const refreshing = secretOnly ? callOp(id, 'me') : refresh(id);
        try {
          await hold.reached;
          // The same values again end the refresh too.
          await give(id, secretOnly ? { clientSecret: old.secret } : secretsOf(next));
        } finally {
          hold.release();
        }
        expect(await refreshing).toMatchObject(BUSY);
        expect(tokenClients()).toEqual([old.id]);
        expect(await ws.oauthRow(id)).toBeNull();
        expect(await holder(id, shape.def)).toBeUndefined();
        expect(await callOp(id, 'me')).toMatchObject({ ok: true });
        expect(await holder(id, shape.def)).toBe(secretOnly ? old.id : next.id);
      }
    }
  });

  it("K07: changed while the vendor refuses the old client: the new one's connection is not marked", async () => {
    const { id, next } = await changing(org('acme'));
    vendor.mode.error = { status: 401, error: 'invalid_client' };
    const hold = vendor.hold();
    const refreshing = refresh(id);
    try {
      await hold.reached;
      await give(id, secretsOf(next));
    } finally {
      hold.release();
    }
    expect(await refreshing).toEqual(BUSY);
    expect(await ws.oauthRow(id)).toBeNull();
    vendor.mode.error = null;
    expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
    expect(await holder(id, orgDef)).toBe(next.id);
  });

  it('K07: changed between the first read and the claim: the refresh goes on with the new client', async () => {
    for (const shape of SHAPES) {
      const { id, next } = await changing(shape);
      const stop = stopBeforeClaim(id);
      const refreshing = refresh(id);
      try {
        await stop.reached;
        await give(id, secretsOf(next));
      } finally {
        stop.release();
      }
      expect(await refreshing).toEqual({ ok: true, refreshed: true });
      expect(tokenClients()).toEqual([next.id]);
      expect(await holder(id, shape.def)).toBe(next.id);
      expect(await callOp(id, 'me')).toMatchObject({ ok: true });
    }
  });

  it('K07: cleared between the first read and the claim: oauth_not_configured, and the lease is given back', async () => {
    const { id } = await changing(org('acme'));
    const stop = stopBeforeClaim(id);
    const refreshing = refresh(id);
    try {
      await stop.reached;
      await give(id, { clientSecret: null });
    } finally {
      stop.release();
    }
    expect(await refreshing).toEqual({
      ok: false,
      code: 'oauth_not_configured',
      transient: false,
    });
    expect(vendor.asked).toEqual([]);
    expect(await ws.oauthRow(id)).toMatchObject({ ...NO_LEASE, refresh_failed_at: null });
  });

  /**
   * Runs `change` once, just before the first read of the database for which the OAuth row passes
   * `when`; what that read finds is already changed. Gives back the restore function.
   */
  function beforeRead(
    id: string,
    when: (row: Record<string, unknown>) => boolean,
    change: () => Promise<unknown>,
  ): { done: () => boolean; restore: () => void } {
    let done = false;
    const read = ws.db.read.bind(ws.db);
    const spy = vi.spyOn(ws.db, 'read').mockImplementation(async (fn) => {
      if (!done) {
        const row = await ws.oauthRow(id);
        if (!done && row !== null && when(row)) {
          done = true;
          await change();
        }
      }
      return read(fn);
    });
    return { done: () => done, restore: () => spy.mockRestore() };
  }

  it('K07: changed between the claim and the token request: no client is sent', async () => {
    for (const shape of SHAPES) {
      const { id, next } = await changing(shape);
      const race = beforeRead(
        id,
        (row) => row.refresh_lease_id !== null,
        () => give(id, secretsOf(next)),
      );
      try {
        expect(await refresh(id)).toEqual(BUSY);
      } finally {
        race.restore();
      }
      expect(race.done()).toBe(true);
      expect(vendor.asked).toEqual([]);
      expect(await ws.oauthRow(id)).toBeNull();
    }
  });

  it('K07: changed between the refresh and the second read: oauth_refresh_busy, no request to the API and no call record', async () => {
    for (const shape of SHAPES) {
      const { id, old, next } = await changing(shape);
      saw.length = 0;
      const { calls } = await written(id);
      const race = beforeRead(
        id,
        (row) => row.refreshed_at !== null,
        () => give(id, secretsOf(next)),
      );
      try {
        expect(await callOp(id, 'me')).toMatchObject(BUSY);
      } finally {
        race.restore();
      }
      expect(race.done()).toBe(true);
      expect(got().map(([at]) => at)).toEqual([`${shape.oauth}/token`]);
      expect(tokenClients()).toEqual([old.id]);
      expect((await written(id)).calls).toBe(calls);
      expect(saw.filter(({ by }) => by === 'build')).toEqual([]);
      expect(await callOp(id, 'me')).toMatchObject({ ok: true });
      expect(await holder(id, shape.def)).toBe(next.id);
    }
  });

  it("K07: a connection moved there answers the same; a connector with neither keeps today's answer", async () => {
    const authDef = defineConnector(
      definition({ fixed: [FIRST] }, codeFlow(FIRST), {
        settings: [{ name: 'auth', type: 'text', labelKey }],
      }),
    );
    const cases: [Pick<Account, 'def' | 'settings'>, JsonObject, object][] = [
      [region('eu'), region('us').settings, BUSY],
      [
        { def: authDef, settings: { auth: 'one' } },
        { auth: 'two' },
        { ok: false, code: 'secret_unknown', transient: false },
      ],
    ];
    for (const [account, settings, answer] of cases) {
      const id = await signedIn(account);
      await expire(id);
      const race = beforeRead(
        id,
        (row) => row.refreshed_at !== null,
        async () => expect((await ws.update(id, { settings })).status).toBe(200),
      );
      try {
        expect(await call(id)).toMatchObject(answer);
      } finally {
        race.restore();
      }
      expect(race.done()).toBe(true);
      expect(got()).toHaveLength(1);
    }
  });

  // ---------- who sees the values ----------

  it('K08: either client value echoed in an answer is cleaned, in every form it can come back in', async () => {
    const client = vendor.addClient('id/with+and"q-08', 'secret/with+and"q-08');
    const values = secretsOf(client);
    // As a form writes it, and as the Basic header does.
    const asForm = (value: string) => new URLSearchParams([['', value]]).toString().slice(1);
    const pair = `${asForm(client.id)}:${asForm(client.secret)}`;
    const basic = Buffer.from(pair).toString('base64');
    const forms = [client.id, client.secret].flatMap((value) => [
      value,
      encodeURI(value),
      encodeURIComponent(value),
    ]);
    forms.push(asForm(client.secret), basic);
    const answers: Record<string, unknown> = {};
    const id = await makeOwn(org('acme'), values);
    const output = await outputOf(async () => {
      for (const status of [200, 404]) {
        echo = () => ({
          status,
          headers: { 'x-echo': forms.join(' ') },
          body: JSON.stringify({ forms, [client.id]: client.secret }),
        });
        for (const operation of ['echo', 'bytes']) {
          const answer = await callOp(id, operation);
          expect(answer.ok).toBe(status === 200);
          const { body, ...rest } = answer as { body?: Uint8Array };
          answers[`${operation} ${status}`] = [rest, body === undefined ? '' : textOf(body)];
          expect(JSON.stringify(answers[`${operation} ${status}`])).toContain('[secret]');
        }
      }
      // The path of a call record is cleaned too.
      echo = () => ({ status: 200, body: '{}' });
      await callOp(id, 'echo', { query: `/${encodeURIComponent(client.secret)}` });
    });
    // `build` got the value from the caller's own input; the rest of the code saw none.
    const others = saw.filter(({ by }) => by !== 'build');
    expect(await leaksOf(values, { ...answers, output, others })).toEqual([]);
    expect(JSON.stringify(answers)).not.toContain(asForm(client.secret));
    expect(JSON.stringify(answers)).not.toContain(basic);
    // Positive control: the search finds a value in a text that holds it.
    expect(foundIn(forms.join(' '), formsOf('clientSecret', client.secret))).not.toEqual([]);
  });

  /** Another caller refreshes while the vendor has the request; the tokens before and after. */
  async function refreshedMeanwhile(id: string, def: ConnectorDef): Promise<[string, string]> {
    const old = openTokens(await rowOf(id), def).accessToken as string;
    await expire(id);
    expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
    return [old, openTokens(await rowOf(id), def).accessToken as string];
  }

  it('K08: a read answered 401 as another caller refreshed the token goes out once more to its own host, and shows no value of either try', async () => {
    const values: Record<string, string> = {};
    const answers: Record<string, unknown> = {};
    const output = await outputOf(async () => {
      for (const [n, shape] of SHAPES.entries()) {
        const client = vendor.addClient(`id/with+${n}"q-again`, `secret/with+${n}"q-again`);
        values[`id ${n}`] = client.id;
        values[`secret ${n}`] = client.secret;
        for (const [status, op] of [
          [200, 'echo'],
          [404, 'echo'],
          [401, 'echo'],
          [200, 'bytes'],
        ] as const) {
          const at = `${n} ${op} ${status}`;
          const id = await makeOwn(shape, secretsOf(client));
          expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
          forget();
          let tries = 0;
          echo = async () => {
            tries += 1;
            if (tries === 1) {
              const [old, next] = await refreshedMeanwhile(id, shape.def);
              expect(next).not.toBe(old);
              Object.assign(values, { [`old ${at}`]: old, [`new ${at}`]: next });
              return { status: 401, headers: { 'x-echo': old }, body: '{}' };
            }
            const all = [values[`old ${at}`], values[`new ${at}`], client.id, client.secret];
            const shown = all.flatMap((v) => [v, encodeURI(`${v}`), encodeURIComponent(`${v}`)]);
            return {
              status,
              headers: { 'x-echo': shown.join(' ') },
              body: JSON.stringify({ shown }),
            };
          };
          const answer = await callOp(id, op);
          expect(answer.ok, at).toBe(status === 200);
          expect(tries, at).toBe(2);
          expect(
            got().map(([url]) => url),
            at,
          ).toEqual([`${shape.api}/echo`, `${shape.oauth}/token`, `${shape.api}/echo`]);
          const { body, ...rest } = answer as { body?: Uint8Array };
          answers[at] = [rest, body === undefined ? '' : textOf(body)];
          expect(JSON.stringify(answers[at]), at).toContain('[secret]');
          const records = await ws.asMigrator(
            `select status, host, path from tenant.connector_calls
              where tenant_id = $1::uuid and connection_id = $2::uuid`,
            [ws.tenantId, id],
          );
          expect(records, at).toEqual([{ status, host: shape.api, path: '/echo' }]);
        }
      }
    });
    // `deriveSecrets` and `cleanSecrets` are given the access token; what reads an answer sees none.
    const readers = saw.filter(({ by }) => by.startsWith('read'));
    expect(readers.length).toBeGreaterThan(0);
    expect(await leaksOf(values, { ...answers, output, readers })).toEqual([]);
  }, 60_000);

  it('K08: a second try that the vendor redirects to an address with the first token in it: the record shows neither token', async () => {
    for (const [n, shape] of SHAPES.entries()) {
      for (const [host, answered] of [
        [shape.api, { code: 'http_404', status: 404 }],
        ['elsewhere.example.test', { code: 'host_not_allowed' }],
      ] as const) {
        const at = `${n} ${host}`;
        const id = await makeOwn(shape, secretsOf(newClient()));
        expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
        const values: Record<string, string> = {};
        let tries = 0;
        echo = async () => {
          tries += 1;
          if (tries === 1) {
            const [old, next] = await refreshedMeanwhile(id, shape.def);
            Object.assign(values, { old, next });
            return { status: 401, body: '{}' };
          }
          const location = `https://${host}/moved/${values.old}/${values.next}`;
          return { status: 302, headers: { location }, body: '' };
        };
        const answer = await callOp(id, 'moved');
        expect(answer, at).toMatchObject({ ok: false, ...answered });
        expect(tries, at).toBe(2);
        const records = await ws.asMigrator(
          `select host, path from tenant.connector_calls
            where tenant_id = $1::uuid and connection_id = $2::uuid`,
          [ws.tenantId, id],
        );
        // The gate puts the name for the token it filled in; the first one is ours to clean.
        const path = '/moved/[secret]/{{secret:oauthAccessToken}}';
        expect(records, at).toEqual([{ host, path }]);
        expect(await leaksOf(values, { answer }), at).toEqual([]);
      }
    }
  }, 60_000);

  it('O07: a read answered 401 goes out no second time when its row was changed meanwhile, in the database only or by an update', async () => {
    const otherFixed = withCode({ fixed: [FIRST] });
    const moves: [Account, Account][] = [
      [org('acme'), org('acme-2')],
      [env('eu'), env('us')],
      [env('us'), env('sa')],
    ];
    type Change = (id: string) => Promise<unknown>;
    const inRow =
      (change: Parameters<AccountWorkspace['changeRow']>[1]): Change =>
      (id) =>
        ws.changeRow(id, change);
    const cases: [string, Account, Change][] = [
      ...moves.flatMap(([before, after]) =>
        rowChanges(after).map(([how, change]): (typeof cases)[number] => [
          `${before.api} to ${after.api}, ${how}`,
          before,
          inRow(change),
        ]),
      ),
      [
        'a setting that moves no host',
        env('eu'),
        inRow({ settings: { region: 'eu', tenantId: 'x' } }),
      ],
      ['the host column of a fixed host', fixed, inRow({ host: SECOND })],
      ['another connector on the same host', fixed, inRow({ connector: otherFixed.key })],
      ['no connector', fixed, inRow({ connector: 'timpvhs07_gone' })],
      ['a new name, by an update', org('acme'), (id) => ws.update(id, { name: 'Renamed' })],
      ['disabled, by an update', org('acme'), (id) => ws.update(id, { status: 'disabled' })],
    ];
    const run = async (shape: Account, change?: Change) => {
      const id = await makeOwn(shape, secretsOf(newClient()));
      expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
      let tries = 0;
      echo = async () => {
        tries += 1;
        if (tries > 1) return { status: 200, body: '{}' };
        await refreshedMeanwhile(id, shape.def);
        await change?.(id);
        return { status: 401, body: '{}' };
      };
      return { result: await callOp(id, 'echo'), tries };
    };
    for (const [what, shape, change] of cases) {
      const { result, tries } = await run(shape, change);
      expect(result, what).toMatchObject({ ok: false, code: 'http_401', status: 401 });
      expect(tries, what).toBe(1);
    }
    // Positive control: nothing changed but the token.
    for (const shape of SHAPES) {
      expect(await run(shape)).toMatchObject({ result: { ok: true, status: 200 }, tries: 2 });
    }
  }, 60_000);

  it('K09: a request that names either client value is never filled, whoever names it', async () => {
    /** Its own code gives secrets under the kept names, which count for nothing. */
    const eagerDef = withCode(
      { account: orgs },
      {
        deriveSecrets: () => ({
          clientId: 'derived-id-09',
          clientSecret: 'derived-secret-09',
          oauthRefreshToken: 'derived-refresh-09',
        }),
      },
    );
    for (const shape of [...SHAPES, { ...org('acme'), def: eagerDef }]) {
      const id = await makeOwn(shape, secretsOf(newClient()));
      expect(await callOp(id, 'place', { text: 'x' })).toMatchObject({ ok: true });
      forget();
      for (const name of ['clientSecret', 'clientId', 'oauthRefreshToken', 'oauthClientBasic']) {
        for (const input of [
          { text: `{{secret:${name}}}` },
          { text: 'x', query: `?q={{secret:${name}}}` },
        ] as JsonObject[]) {
          expect(await callOp(id, 'place', input), name).toMatchObject({
            ok: false,
            code: 'secret_unknown',
          });
        }
      }
      expect(got()).toEqual([]);
    }
  });

  it("K09: with the platform's client, secrets of those names are the connector's own, as before", async () => {
    const def = withCode({ account: regions }, { oauth: codeFlow('{oauth}') });
    const id = await signedIn({ def, settings: { region: 'eu' } });
    const values = {
      clientId: 'typed-id-of-its-own-09',
      clientSecret: 'typed-secret-of-its-own-09',
    };
    saw.length = 0;
    await give(id, values);
    for (const [name, value] of Object.entries(values)) {
      expect(await callOp(id, 'place', { text: `{{secret:${name}}}` })).toMatchObject({ ok: true });
      expect(vendor.requests.at(-1)?.headers['x-place']).toBe(value);
    }
    for (const by of ['deriveSecrets', 'cleanSecrets']) {
      const given = saw.filter((s) => s.by === by).at(-1)?.text;
      expect(JSON.parse(given ?? '{}'), by).toMatchObject(values);
    }
  });

  it("K10: the connector's own code sees no client value, and still gets the access token", async () => {
    const client = newClient();
    const values = secretsOf(client);
    const plain = { note: 'a-note-of-10' };
    const answers: unknown[] = [];
    let id = '';
    const output = await outputOf(async () => {
      id = await makeOwn(env('eu'), { ...values, ...plain });
      expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
      answers.push(await callOp(id, 'me'));
      echo = () => ({ status: 400, body: JSON.stringify([client.id, client.secret]) });
      answers.push(await callOp(id, 'echo'));
      // Two updates that open the box and seal it again.
      expect((await ws.update(id, { settings: { region: 'eu', tenantId: '42' } })).status).toBe(
        200,
      );
      await give(id, { note: 'a-note-of-10-new' });
    });
    const { accessToken } = openTokens(await rowOf(id), envDef);
    const derived = saw.filter(({ by }) => by === 'deriveSecrets').map(({ text }) => text);
    const withToken = (note: string) => ({ note, oauthAccessToken: accessToken });
    expect(derived.map((text) => JSON.parse(text))).toEqual([
      plain,
      withToken(plain.note),
      withToken(plain.note),
      withToken(plain.note),
      withToken('a-note-of-10-new'),
    ]);
    const cleaned = saw.filter(({ by }) => by === 'cleanSecrets').map(({ text }) => text);
    expect(cleaned.length).toBeGreaterThan(0);
    for (const text of cleaned) expect(JSON.parse(text)).toEqual(withToken(plain.note));
    expect(new Set(saw.map(({ by }) => by))).toEqual(
      new Set(['deriveSecrets', 'cleanSecrets', 'build', 'read', 'readError']),
    );
    expect(await leaksOf(values, { saw: saw.slice(), answers, output })).toEqual([]);
    // What the settings page reads names the secrets and holds none.
    const { data } = await ws.call('connections.list');
    expect(await leaksOf(values, { data })).toEqual([]);
  });

  it('K10: the refresh token of a sign-in is not shown to the code either, at an update that seals again', async () => {
    const seen: string[] = [];
    const def = defineConnector(
      definition({ account: regions }, codeFlow('{oauth}'), {
        secrets: [{ name: 'note', labelKey }],
        deriveSecrets: (given) => {
          seen.push(Object.keys(given).sort().join(' '));
          return {};
        },
      }),
    );
    const id = await signedIn({ def, settings: { region: 'eu' } });
    await give(id, { note: 'a-note-10' });
    expect(await call(id)).toMatchObject({ ok: true });
    expect(openTokens(await rowOf(id), def).refreshToken).toBeDefined();
    expect(seen).toEqual(['', 'note oauthAccessToken', 'note oauthAccessToken']);
  });

  it('K11: the refresh job leaves such a connection out, with and without a token', async () => {
    const own = await accountWorkspace();
    const secrets = secretsOf(newClient());
    const ids = [];
    for (const { def, settings } of [...SHAPES, org('acme')]) {
      ids.push(await own.create({ connector: def.key, settings, secrets }));
    }
    // All but the last hold a token that runs out within the hour, stored ten minutes ago.
    for (const id of ids.slice(0, -1)) {
      const options = { within: 60, features: own.features };
      expect(await refreshConnection(own.db, own.actor, id, options)).toMatchObject({ ok: true });
    }
    const platformId = await own.create({ connector: regionDef.key, settings: { region: 'us' } });
    const { url, state } = await own.startSignIn(platformId);
    expect(await own.finishSignIn(state, vendor.codeFor(url))).toBe('ok');
    await own.asMigrator(
      `update tenant.integration_oauth
          set expires_at = now() + interval '20 minutes', connected_at = now() - interval '10 minutes'
        where tenant_id = $1::uuid`,
      [own.tenantId],
    );
    const before = await Promise.all(ids.map((id) => own.oauthRow(id)));
    forget();
    // What `process.env[undefined]` would read.
    vi.stubEnv('undefined', 'planted-of-no-one-11');
    for (const { def } of SHAPES) expect(oauthClient(def)).toBeNull();
    const ctx = {
      job: 'connections.oauth.refresh',
      tenantId: own.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: own.db,
      actor: { userId: null, staffId: null, requestId: 'timpvhs04a-job' },
      idempotencyKey: 'timpvhs04a',
    } as unknown as JobContext;
    await expect(refreshOAuthConnections(ctx)).resolves.toBeUndefined();
    // The platform's connection alone was due.
    expect(got()).toEqual([[`${REGIONS.us.oauth}/token`, 'clientSecret refreshToken']]);
    expect(await Promise.all(ids.map((id) => own.oauthRow(id)))).toEqual(before);
    expect(before.at(-1)).toBeNull();
  });

  // ---------- a token answer that repeats a secret ----------

  const percent = (value: string) => encodeURIComponent(value);
  const lowerHex = (value: string) =>
    percent(value).replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase());
  const form = (value: string) => new URLSearchParams({ v: value }).toString().slice(2);
  const basic = ({ id, secret }: VendorClient) =>
    Buffer.from(`${form(id)}:${form(secret)}`).toString('base64');

  it('K13: the cleaning of an answer: each value, in each form, in a scope and in all of them joined', () => {
    const client = { id: 'client-id-13', secret: 'client-secret-13' };
    const at = 'access/token+13==';
    const rt = 'refresh/token+13==';
    const sent = 'sent/refresh+13==';
    const clean = (
      scopes: string[],
      over: { client?: VendorClient; def?: ConnectorDef; tokens?: Partial<OAuthTokens> } = {},
    ) => {
      const tokens = { accessToken: at, refreshToken: rt, expiresAt: null, scopes, ...over.tokens };
      const answer = cleanTokenAnswer(
        over.def ?? orgDef,
        { ok: true, tokens },
        { client: over.client ?? client, refreshToken: sent },
      );
      // Nothing but the scopes ever changes.
      expect(answer).toEqual({ ok: true, tokens: { ...tokens, scopes: expect.any(Array) } });
      return answer.ok ? answer.tokens.scopes : [];
    };
    for (const value of [client.secret, basic(client), at, rt, sent]) {
      for (const text of [value, percent(value), lowerHex(value), form(value)]) {
        for (const scope of [text, `x-${text}`, `${text}/y`, `a%2f${text}`, `100%${text}`]) {
          expect(clean(['read', scope, 'write']), scope).toEqual(['read', 'write']);
        }
      }
    }
    // An echo of the header that leaves the padding out.
    expect(basic(client)).toMatch(/=$/);
    expect(clean([basic(client).replace(/=+$/, '')])).toEqual([]);
    // A client id stays: some vendors name scopes by it. So does a scope that holds no value.
    const good = [
      client.id,
      `api://${client.id}/.default`,
      'client-secret',
      'read%20all',
      '%',
      '+',
    ];
    expect(clean(good)).toEqual(good);

    // Under 8 characters only the whole scope counts, plain or encoded.
    const short = { id: 'client-id-13', secret: 'pw/1' };
    expect(clean(['pw/1', 'pw%2F1', 'pw%2f1', 'xpw/1', 'pw/12'], { client: short })).toEqual([
      'xpw/1',
      'pw/12',
    ]);
    expect(clean(['at', 'data'], { tokens: { accessToken: 'at' } })).toEqual(['data']);

    // A value with a space comes apart at the split: every scope goes.
    for (const secret of ['my secret1', 'my   secret1', ' my secret1 ', 'a b']) {
      const spaced = { id: 'client-id-13', secret };
      const parts = secret.split(' ').filter((part) => part !== '');
      expect(clean(['read', ...parts, 'write'], { client: spaced }), secret).toEqual([]);
      for (const text of [percent(secret), form(secret), lowerHex(secret)]) {
        expect(clean(['read', text], { client: spaced }), text).toEqual([]);
      }
      // Its parts, but not beside each other, are not the value.
      const apart = [parts[1] as string, 'read', parts[0] as string];
      expect(clean(apart, { client: spaced }), secret).toEqual(apart);
    }
    const mixed = { id: 'client-id-13', secret: 'my sec/ret1' };
    expect(clean(['my', 'sec%2Fret1'], { client: mixed })).toEqual([]);

    // An error: the same rule, and the client id itself.
    const errorOf = (code: string, own: VendorClient) =>
      cleanTokenAnswer(orgDef, { ok: false, code }, { client: own });
    const own = { id: 'the_client_id', secret: 'the_client_secret' };
    const hidden = { ok: false, code: 'oauth_vendor_error' };
    for (const error of [own.id, own.secret, `x_${own.secret}_y`]) {
      expect(errorOf(`oauth_${error}`, own), error).toEqual(hidden);
    }
    expect(errorOf('oauth_pw', { ...own, secret: 'pw' })).toEqual(hidden);
    for (const code of ['oauth_invalid_grant', 'oauth_the_client_id_x', 'oauth_bad_answer']) {
      expect(errorOf(code, { ...own, secret: 'grant' })).toEqual({ ok: false, code });
    }
  });

  it('K13: the longest tokens beside the most scopes one answer can hold are cleaned at once', () => {
    // Every character is one the encoded forms escape.
    const [accessToken, refreshToken, sent] = ['a', 'r', 's'].map(
      (end) => `${'/'.repeat(16_000)}${end}`,
    ) as [string, string, string];
    const client = { id: 'client-id-13', secret: 'client-secret-13' };
    const scopes = [...Array.from({ length: 2_000 }, () => 'r'), client.secret, accessToken];
    const started = performance.now();
    const answer = cleanTokenAnswer(
      orgDef,
      { ok: true, tokens: { accessToken, refreshToken, expiresAt: null, scopes } },
      { client, refreshToken: sent },
    );
    // About 10 ms; 12 s when each token is encoded again for every scope.
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(answer).toMatchObject({ ok: true, tokens: { scopes: scopes.slice(0, 2_000) } });
  });

  /** Connectors whose token address the test answers; the flow of S03 with the platform's client. */
  const K13_ENV = {
    clientIdEnv: 'OAUTH_TIMPVHS04A_CLIENT_ID',
    clientSecretEnv: 'OAUTH_TIMPVHS04A_CLIENT_SECRET',
  };
  const tokenUrl = 'https://{oauth}/own/token';
  const repeatDef = withCode({ account: orgs }, { oauth: ownOAuth('{oauth}', { tokenUrl }) });
  const signInDef = defineConnector(
    definition({ account: regions }, codeFlow('{oauth}', { tokenUrl, ...K13_ENV })),
  );
  const scopesOf = async (id: string) => (await ws.oauthRow(id))?.scopes;
  const statusOf = async (id: string) =>
    (await ws.call<JsonObject>('connections.oauth.status', { connectionId: id })).data;

  it('K13: the token of a client of the connection: a scope that repeats a secret is neither stored nor shown', async () => {
    const seenValues: Record<string, string> = {};
    const texts: Record<string, unknown> = {};
    const id = await makeOwn({ def: repeatDef, settings: { account: 'acme' } }, {});
    let n = 0;
    const output = await outputOf(async () => {
      for (const secret of ['plain-secret-13', 'my secret1', 'sl/ash+plus-13']) {
        const client = { id: 'repeat-client-13', secret };
        seenValues[`secret ${secret}`] = secret;
        for (const encode of [(v: string) => v, percent, lowerHex, form]) {
          for (const what of ['secret', 'basic', 'token'] as const) {
            n += 1;
            const accessToken = `at/repeat+${n}-13`;
            seenValues[`token ${n}`] = accessToken;
            const value = { secret, basic: basic(client), token: accessToken }[what];
            tokenReply = () => ({
              status: 200,
              body: { access_token: accessToken, scope: `read ${encode(value)} ${client.id}` },
            });
            await give(id, secretsOf(client));
            expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
            const at = `${what} ${encode(value)}`;
            const kept = await scopesOf(id);
            if (what === 'basic') {
              // The gate handed this one over, so it has cleaned it from the answer before.
              expect((kept as string[]).join(' '), at).not.toContain(basic(client).slice(0, 12));
            } else if (what === 'secret' && secret.includes(' ')) expect(kept, at).toEqual([]);
            else expect(kept, at).toEqual(['read', client.id]);
            texts[at] = await statusOf(id);
          }
        }
        seenValues[`basic ${secret}`] = basic(client);
      }
    });
    expect(await leaksOf(seenValues, { output, ...Object.values(texts) })).toEqual([]);
  });

  it('K13: the sign-in and its refresh, with the platform client: the same, for every token of the exchange', async () => {
    const client = { id: 'platform-client-13', secret: 'platform/secret+13' };
    vendor.stubClient(K13_ENV.clientIdEnv, K13_ENV.clientSecretEnv, client);
    const values: Record<string, string> = { clientSecret: client.secret };
    const answers: unknown[] = [];
    const output = await outputOf(async () => {
      for (const encode of [(v: string) => v, percent, lowerHex, form]) {
        const n = Object.keys(values).length;
        const [at1, rt1, at2, at3, rt3] = ['at/1+', 'rt/1+', 'at/2+', 'at/3+', 'rt/3+'].map(
          (start) => `${start}-repeat-${n}-13`,
        ) as [string, string, string, string, string];
        for (const value of [at1, rt1, at2, at3, rt3]) values[`${value}`] = value;
        const reply = (body: JsonObject, repeated: string[]) => {
          tokenReply = () => ({
            status: 200,
            body: { expires_in: 30, ...body, scope: ['read', ...repeated.map(encode)].join(' ') },
          });
        };
        const id = await ws.create({ connector: signInDef.key, settings: { region: 'eu' } });
        const { state } = await ws.startSignIn(id);
        reply({ access_token: at1, refresh_token: rt1 }, [client.secret, at1, rt1]);
        expect(await ws.finishSignIn(state, 'a-code-13')).toBe('ok');
        expect(await scopesOf(id)).toEqual(['read']);
        // No new refresh token in the answer, and the old one repeated.
        reply({ access_token: at2 }, [rt1]);
        expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
        expect(await scopesOf(id)).toEqual(['read']);
        expect(openTokens(await rowOf(id), signInDef)).toEqual({
          accessToken: at2,
          refreshToken: rt1,
        });
        // The refresh token that was sent beside a new one.
        reply({ access_token: at3, refresh_token: rt3 }, [client.secret, rt1, rt3, at3]);
        expect(await refresh(id)).toEqual({ ok: true, refreshed: true });
        expect(await scopesOf(id)).toEqual(['read']);
        answers.push(await statusOf(id));
      }
    });
    expect(await leaksOf(values, { answers, output })).toEqual([]);
  });

  it('K13: the code of a sign-in that comes back in a scope is neither stored nor shown', async () => {
    vendor.stubClient(K13_ENV.clientIdEnv, K13_ENV.clientSecretEnv);
    const code = 'a/code+that-comes-back-13';
    for (const encode of [(v: string) => v, percent, lowerHex, form]) {
      const id = await ws.create({ connector: signInDef.key, settings: { region: 'eu' } });
      const { state } = await ws.startSignIn(id);
      const scope = `read ${encode(code)} x-${encode(code)}`;
      tokenReply = () => ({
        status: 200,
        body: { access_token: 'at-13-code', expires_in: 30, scope },
      });
      expect(await ws.finishSignIn(state, code)).toBe('ok');
      expect(await scopesOf(id)).toEqual(['read']);
    }
  });

  it('K13: a client secret or a client id that comes back as error is hidden from the row, the audit, the notice and the answer', async () => {
    const client = { id: 'the_customer_client', secret: 'the_customer_secret' };
    const error = { of: '' };
    tokenReply = () => ({ status: 400, body: { error: error.of } });
    const answers: unknown[] = [];
    const output = await outputOf(async () => {
      const id = await makeOwn(
        { def: repeatDef, settings: { account: 'acme' } },
        secretsOf(client),
      );
      vendor.stubClient(K13_ENV.clientIdEnv, K13_ENV.clientSecretEnv, client);
      for (const [text, code] of [
        [client.secret, 'oauth_vendor_error'],
        [client.id, 'oauth_vendor_error'],
        ['invalid_scope', 'oauth_invalid_scope'],
      ] as const) {
        error.of = text;
        await give(id, secretsOf(client));
        const answer = await refresh(id);
        expect(answer).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
        expect(await ws.oauthRow(id)).toMatchObject({ refresh_failed_code: code });
        const status = await statusOf(id);
        expect(status).toMatchObject({ refreshFailedCode: code });
        const connection = await ws.create({
          connector: signInDef.key,
          settings: { region: 'eu' },
        });
        const { state } = await ws.startSignIn(connection);
        const finished = await ws.finishSignIn(state, 'a-code-13');
        expect(finished).toBe(code);
        answers.push(answer, status, finished);
      }
      const notices = await ws.asMigrator(
        `select subject from tenant.notifications
          where tenant_id = $1::uuid and kind = 'connections.oauth.failed'
            and subject->>'connectionId' = $2`,
        [ws.tenantId, id],
      );
      answers.push(notices);
    });
    expect(await leaksOf(secretsOf(client), { answers, output })).toEqual([]);
  });
});
