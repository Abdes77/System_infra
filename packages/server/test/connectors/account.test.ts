// Account hosts, the third form of `ConnectorDef.hosts` (docs/design/part-40-sources.md 6.1): the
// cases H01 to H21 of `account-cases.ts` but for H14 (`../isolation/account-hosts.test.ts`) and the
// staff half of H18 (`packages/server-admin/test/connector-types/account-hosts.test.ts`). Then the
// platform's values for the gate (6.3), V01 to V06, where V03, V04 and V05 mean what the brief of
// TIMPVHS04b says, and more of K13 (`account-oauth.test.ts` has the others); with the repairs of
// TIMPVHS04c, after which nothing a tenant types stands beside such a value in the gate's map.
//
// Two kinds of definitions. The registered ones have patterns `defineConnector` accepts, and are
// called through the real gate at a fake vendor. The `wide` ones are never registered: their pattern
// lets every name through, so what refuses a name there is the check of the finished host alone.
import type { JsonObject } from '@erp/config';
import type { EgressRequest } from '@erp/egress';
import { createTestEgress, type RecordedRequest, type TestReply } from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type AccountHosts,
  accountHosts,
  type ConnectionOAuth,
  type ConnectorDef,
  ConnectorInputError,
  type ConnectorOAuth,
  type ConnectorOperation,
  callConnector,
  connectorTypes,
  defineConnector,
  hostOf,
  type OAuthTokens,
  policyFor,
  readConnection,
  readTokenAnswer,
  refreshConnection,
  settingIssues,
  shownHosts,
} from '../../src/connectors/index.ts';
import { cleanTokenAnswer } from '../../src/connectors/oauth/flow.ts';
import { platformCleaner } from '../../src/connectors/registry.ts';
import {
  type AccountVendor,
  type AccountWorkspace,
  accountWorkspace,
  GOOD_NAMES,
  HOSTILE_NAMES,
  type HostileName,
  settingsFrom,
  staffConnectorTypes,
  startAccountVendor,
} from './account-support.ts';
import { captureOutput, tenantRows } from './leak-support.ts';
import { formsOf, foundIn } from './needles.ts';

const SITE = 'timpvhs02.example.test';
/** The pattern of a name as a connector would write it; it knows nothing of `xn--`. */
const NAME = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';

// ---------- the shapes of the three vendors, with made-up hosts ----------

/** Zoho's: a data centre per choice, several with one accounts host; one signs in where it calls. */
const REGIONS = {
  eu: { api: `api-eu.${SITE}`, oauth: `accounts-eu.${SITE}` },
  sa: { api: `api-sa.${SITE}`, oauth: `accounts-us.${SITE}` },
  us: { api: `api-us.${SITE}`, oauth: `accounts-us.${SITE}` },
  lab: { api: `lab.${SITE}` },
} as const;
/** ServiceTitan's: two environments, two hosts each. */
const ENVIRONMENTS = {
  production: { api: `api.${SITE}`, oauth: `auth.${SITE}` },
  integration: { api: `api-integration.${SITE}`, oauth: `auth-integration.${SITE}` },
} as const;
/** Salesforce's: one name, or a name and a listed second part, before the ending. */
const SUFFIX = `.my.${SITE}`;
const SECONDS = ['demo', 'develop', 'patch', 'sandbox', 'scratch', 'trailblaze'] as const;
/** Pipedrive's: one name before the ending, and one sign-in host for all. */
const COMPANY_SUFFIX = `.company.${SITE}`;
const COMPANY_OAUTH = `oauth.company.${SITE}`;

const regions: AccountHosts = { setting: 'region', choices: { ...REGIONS } };
const names: AccountHosts = {
  setting: 'account',
  label: { pattern: NAME, suffix: SUFFIX, seconds: SECONDS },
};
const companies: AccountHosts = {
  setting: 'account',
  label: { pattern: NAME, suffix: COMPANY_SUFFIX, oauth: COMPANY_OAUTH },
};

// ---------- definitions ----------

const TOKEN = 'planted-token-02-7a41c9';
const TOKEN_NEW = 'planted-token-02-new-55e0';
const labelKey = 'connectors:x.y';

const get = (key: string, url: (host: string, input: JsonObject) => string, more = {}) =>
  ({
    key,
    labelKey,
    input: [],
    output: [],
    build: (conn, input): EgressRequest => ({
      method: 'GET',
      url: url(conn.host, input),
      headers: { authorization: 'Bearer {{secret:token}}' },
      ...more,
    }),
    read: () => ({}),
  }) satisfies ConnectorOperation;

let made = 0;
/** A definition with account hosts; the setting fits the form unless `over` says otherwise. */
function accountDef(account: AccountHosts, over: Partial<ConnectorDef> = {}): ConnectorDef {
  made += 1;
  return {
    key: `timpvhs02_${made}`,
    feature: 'connectors.http',
    nameKey: labelKey,
    hosts: { account },
    settings: [
      account.choices === undefined
        ? { name: account.setting, type: 'text', labelKey, required: true, max: 200 }
        : {
            name: account.setting,
            type: 'choice',
            labelKey,
            required: true,
            options: Object.keys(account.choices),
          },
      { name: 'tenantId', type: 'text', labelKey, max: 40 },
    ],
    secrets: [{ name: 'token', labelKey }],
    operations: [
      get('items', (host) => `https://${host}/v1/items`),
      get('at', (_host, input) => `https://${String(input.host)}/v1/items`),
      get('hop', (host) => `https://${host}/hop`, { policy: { maxRedirects: 1 } }),
    ],
    ...over,
  };
}

const regionDef = defineConnector(accountDef(regions));
const nameDef = defineConnector(accountDef(names));
const companyDef = defineConnector(accountDef(companies));

/** Patterns that let every name through, the second one line breaks too; never registered. */
const WIDE = ['.*', '[^]*'].map((pattern) =>
  accountDef({ setting: 'account', label: { pattern, suffix: SUFFIX, seconds: SECONDS } }),
);

/** What a definition makes of an account: its hosts, or the path and code of the refusal. */
function hostsFor(def: ConnectorDef, settings: JsonObject) {
  try {
    return accountHosts(def, settings);
  } catch (error) {
    if (!(error instanceof ConnectorInputError)) throw error;
    return `${error.code} at ${error.path}`;
  }
}
const REFUSED = 'invalid_setting at settings.account';

/** Expects each name refused by the finished host alone, in every function that gives a host. */
function expectRefused(list: readonly string[]): void {
  expect(list.length).toBeGreaterThan(0);
  for (const def of [...WIDE, nameDef, companyDef]) {
    for (const name of list) {
      const at = `${def.key} ${JSON.stringify(name)}`;
      expect(hostsFor(def, { account: name }), at).toBe(REFUSED);
      expect(() => hostOf(def, { account: name }), at).toThrow(ConnectorInputError);
      expect(() => policyFor(def, { account: name }), at).toThrow(ConnectorInputError);
      expect(settingIssues(def, { account: name }), at).toEqual([
        { path: 'settings.account', code: 'invalid_setting' },
      ]);
    }
  }
}
/** A name that is good before an ending; a closed list alone refuses it. */
const forChoices = ({ only }: HostileName) => only !== undefined;
/** The names of a case, and more of the same kind. */
const hostile = (id: string, ...more: string[]) => [
  ...HOSTILE_NAMES.filter((h) => h.case === id && !forChoices(h)).map((h) => h.name),
  ...more,
];

// ---------- the vendor and the workspace ----------

let vendor: AccountVendor;
let ws: AccountWorkspace;
let hopTo = '';

const call = (id: string, operation = 'items', input: JsonObject = {}) =>
  callConnector(ws.db, ws.actor, {
    connectionId: id,
    operation,
    input,
    source: 'workflow',
    features: ws.features,
  });

interface Refusal {
  data?: { issues?: { path: string; code: string; message?: string }[] };
}
/** `connections.create` as the owner, whatever it answers. */
async function tryCreate(def: ConnectorDef, settings: JsonObject) {
  made += 1;
  const { status, data } = await ws.call<Refusal>('connections.create', {
    id: crypto.randomUUID(),
    key: `t_${made}`,
    name: 'Account',
    connector: def.key,
    settings,
    secrets: { token: TOKEN },
  });
  return { status, issues: data?.data?.issues ?? [] };
}
const make = (def: ConnectorDef, settings: JsonObject) =>
  ws.create({ connector: def.key, settings, secrets: { token: TOKEN } });
const callRows = (id: string) =>
  ws.asMigrator(
    `select host, status, error_code from tenant.connector_calls
      where connection_id = $1::uuid order by at`,
    [id],
  );

beforeAll(async () => {
  vendor = await startAccountVendor({
    api: [
      ...Object.values(REGIONS).map((r) => r.api),
      ...['acme', 'other', 'acme--box.sandbox'].map((name) => `${name}${SUFFIX}`),
      `acme${COMPANY_SUFFIX}`,
    ] as unknown as [string, ...string[]],
    oauth: [REGIONS.eu.oauth, REGIONS.us.oauth, COMPANY_OAUTH],
    other: (req): TestReply =>
      req.path === '/hop'
        ? { status: 307, headers: { location: hopTo }, body: '' }
        : { status: 200, headers: { 'content-type': 'application/json' }, body: '{}' },
  });
  setEgressForTests(vendor.gate);
  ws = await accountWorkspace();
}, 120_000);

beforeEach(() => {
  setEgressForTests(vendor.gate);
  vendor.reset();
  vendor.watch('token', TOKEN);
  vendor.watch('newToken', TOKEN_NEW);
});

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await vendor?.close();
});

describe('the hosts of an account', () => {
  it('H01: each choice gives its listed hosts, and the policy is the api host alone on port 443', () => {
    const environment = accountDef({ setting: 'environment', choices: { ...ENVIRONMENTS } });
    for (const [def, setting, choices] of [
      [regionDef, 'region', REGIONS],
      [environment, 'environment', ENVIRONMENTS],
    ] as const) {
      for (const [name, { api, ...rest }] of Object.entries(choices)) {
        const settings = { [setting]: name };
        const { oauth = api } = rest as { oauth?: string };
        expect(accountHosts(def, settings), name).toEqual({ api, oauth });
        expect(hostOf(def, settings), name).toBe(api);
        expect(policyFor(def, settings), name).toEqual({ hosts: [api], ports: [443] });
        expect(settingIssues(def, settings), name).toEqual([]);
      }
    }
  });

  it('H01: the finished hosts are proven for a constant too, in a form that is never registered', () => {
    const bad = [
      'evil.example/x',
      '*.vendor.example',
      'Api.vendor.example',
      'evil.example#',
      'evil',
    ];
    const good = `good.${SITE}`;
    for (const host of bad) {
      for (const hosts of [{ api: host }, { api: host, oauth: good }, { api: good, oauth: host }]) {
        const def = accountDef({ setting: 'region', choices: { eu: hosts, us: { api: good } } });
        const at = JSON.stringify(hosts);
        expect(hostsFor(def, { region: 'eu' }), at).toBe('invalid_setting at settings.region');
        expect(() => policyFor(def, { region: 'eu' }), at).toThrow(ConnectorInputError);
        expect(hostsFor(def, { region: 'us' })).toEqual({ api: good, oauth: good });
      }
      const label = { pattern: NAME, suffix: SUFFIX, oauth: host };
      const def = accountDef({ setting: 'account', label });
      expect(hostsFor(def, { account: 'acme' }), host).toBe(REFUSED);
      expect(() => policyFor(def, { account: 'acme' }), host).toThrow(ConnectorInputError);
    }
  });

  it('H01: a call reaches the host of its choice, with its secret, and no other', async () => {
    const id = await ws.create({
      connector: regionDef.key,
      settings: { region: 'sa' },
      secrets: { token: TOKEN },
    });
    expect((await readConnection(ws.db, id))?.host).toBe(REGIONS.sa.api);
    expect(await call(id)).toMatchObject({ ok: true, status: 200 });
    expect(vendor.seen).toMatchObject([
      { host: REGIONS.sa.api, path: '/v1/items', secrets: ['token'] },
    ]);
    expect(vendor.asked.map(({ hosts, ports }) => ({ hosts, ports }))).toEqual([
      { hosts: [REGIONS.sa.api], ports: [443] },
    ]);
  });

  it('H02: a good name gives the name and the ending; oauth is the fixed host, or the api host', () => {
    for (const name of GOOD_NAMES) {
      for (const def of [nameDef, ...WIDE]) {
        const host = `${name}${SUFFIX}`;
        expect(accountHosts(def, { account: name })).toEqual({ api: host, oauth: host });
        expect(policyFor(def, { account: name })).toEqual({ hosts: [host], ports: [443] });
        expect(settingIssues(def, { account: name })).toEqual([]);
      }
      const api = `${name}${COMPANY_SUFFIX}`;
      expect(accountHosts(companyDef, { account: name })).toEqual({ api, oauth: COMPANY_OAUTH });
      expect(policyFor(companyDef, { account: name }).hosts).toEqual([api]);
    }
  });

  it("H02: a name the connector's pattern does not match as a whole is refused", () => {
    // Each refused name makes a good host: here the pattern alone says no.
    const pattern = '[a-z]{4}|box--[0-9]{2}';
    const narrow = accountDef({
      setting: 'account',
      label: { pattern, suffix: SUFFIX, seconds: SECONDS },
    });
    for (const name of ['acme', 'box--07', 'acme.sandbox', 'box--07.sandbox']) {
      expect(hostOf(narrow, { account: name })).toBe(`${name}${SUFFIX}`);
    }
    for (const name of ['acm', 'acmes', 'acme1', '1acme', 'box--7', 'xbox--07', 'acmes.sandbox']) {
      expect(hostOf(nameDef, { account: name })).toBe(`${name}${SUFFIX}`);
      expect(hostsFor(narrow, { account: name }), name).toBe(REFUSED);
      expect(settingIssues(narrow, { account: name }), name).toEqual([
        { path: 'settings.account', code: 'invalid_setting' },
      ]);
    }
  });

  it('H02: a listed second part, and a box name with two hyphens, called through the gate', async () => {
    for (const second of SECONDS) {
      const host = `acme--box.${second}${SUFFIX}`;
      expect(hostOf(nameDef, { account: `acme--box.${second}` })).toBe(host);
    }
    const id = await ws.create({
      connector: nameDef.key,
      settings: { account: 'acme--box.sandbox' },
      secrets: { token: TOKEN },
    });
    expect(await call(id)).toMatchObject({ ok: true });
    expect(vendor.seen.map((r) => r.host)).toEqual([`acme--box.sandbox${SUFFIX}`]);
  });

  it('H03: a name with a dot', () => {
    // `sandbox` alone is a name like another; as a second part it is one only when listed.
    expectRefused(hostile('H03', '.', 'acme.', 'acme.live', 'acme.sandboxx', '.sandbox'));
    expectRefused(['acme.sandbox.sandbox', 'evil.acme.sandbox', '-.sandbox', 'acme.Sandbox']);
    expect(hostsFor(companyDef, { account: 'acme.sandbox' })).toBe(REFUSED);
    // The first part before a listed second is held to the same rule.
    expectRefused(hostile('H09').map((name) => `${name}.sandbox`));
  });

  it('H04: a name with a slash or a backslash', () => {
    expectRefused(hostile('H04', '/', '\\', 'evil.example\\', 'evil.example/x', '..\\..'));
  });

  it('H05: a name with @, # or ?', () => {
    expectRefused(hostile('H05', '@', '#', '?', 'x@evil.example/', 'x:@'));
  });

  it('H06: a name with a port or a trailing dot, and an address', () => {
    expectRefused(hostile('H06', ':443', 'acme:0', 'acme.sandbox.', '0x7f.1', '127.1'));
  });

  it('H07: a dot written another way, a percent sign and a letter no one sees', () => {
    expectRefused(
      hostile('H07', '%', 'acme%2esandbox', 'acme\u3002sandbox', 'ac\u2060me', '\u2024'),
    );
  });

  it('H08: punycode and letters outside ASCII', () => {
    expectRefused(hostile('H08', 'xn--', 'xn--a', 'xn--acme-', 'acme\u0301', '\u0131', '\u24b6'));
    expectRefused(['xn--80ak6aa92e.sandbox']);
    // Two hyphens at the same place, and `xn` without them, are names like others.
    expect(hostOf(nameDef, { account: 'ab--cd' })).toBe(`ab--cd${SUFFIX}`);
    expect(hostOf(nameDef, { account: 'xn-acme' })).toBe(`xn-acme${SUFFIX}`);
  });

  it('H09: capitals, white space, control characters, _, a placeholder, a hyphen first or last', () => {
    expectRefused(hostile('H09', 'acmE', '\nacme', '\u2028', '\ufeffacme', '\u0085', '--', 'a-'));
  });

  it('H10: an empty name, 64 characters, and a host of more than 253', () => {
    expectRefused(hostile('H10'));
    expect(hostOf(nameDef, { account: 'a'.repeat(63) })).toBe(`${'a'.repeat(63)}${SUFFIX}`);
    // An ending that leaves room for a name of 60 characters and not for one of 61.
    const suffix = `.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(59)}.test`;
    const long = accountDef({ setting: 'account', label: { pattern: '.*', suffix } });
    expect(hostOf(long, { account: 'a'.repeat(60) })).toHaveLength(253);
    expect(hostsFor(long, { account: 'a'.repeat(61) })).toBe(REFUSED);
  });

  it('H10: a value that is no text, or none at all', () => {
    for (const settings of [
      {},
      { account: null },
      { account: 7 },
      { account: true },
      { account: ['acme'] },
      { account: { toString: 'acme' } },
      { other: 'acme' },
    ] as JsonObject[]) {
      for (const def of WIDE) expect(hostsFor(def, settings)).toBe(REFUSED);
    }
    // A name the settings object only inherits is none of its own.
    expect(hostsFor(WIDE[0] as ConnectorDef, Object.create({ account: 'acme' }))).toBe(REFUSED);
  });

  it('H11: a choice outside the list, and the names every object has', () => {
    const inherited = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'];
    const list = [...HOSTILE_NAMES.map((h) => h.name), ...inherited, 'EU', 'eu ', 'asia'];
    for (const region of list) {
      expect(hostsFor(regionDef, { region }), JSON.stringify(region)).toBe(
        'invalid_setting at settings.region',
      );
      expect(settingIssues(regionDef, { region }), JSON.stringify(region)).toEqual([
        { path: 'settings.region', code: 'invalid_setting' },
      ]);
    }
    expect(hostsFor(regionDef, { region: ['eu'] })).toBe('invalid_setting at settings.region');
    // Only an own member of the list is a choice, also when an inherited one names a real host.
    const inheriting = Object.assign(Object.create({ ghost: REGIONS.us }), REGIONS);
    const ghost = accountDef({ setting: 'region', choices: inheriting });
    expect(hostsFor(ghost, { region: 'us' })).toEqual(REGIONS.us);
    expect(hostsFor(ghost, { region: 'ghost' })).toBe('invalid_setting at settings.region');
    expectRefused(hostile('H11'));
  });

  it('H11: create and update refuse every such value at its setting, and nothing is asked', async () => {
    const id = await ws.create({
      connector: nameDef.key,
      settings: { account: 'acme' },
      secrets: { token: TOKEN },
    });
    for (const { name, only } of HOSTILE_NAMES) {
      const at = JSON.stringify(name);
      const chosen = await tryCreate(regionDef, { region: name });
      expect(chosen.status, at).toBe(422);
      expect(chosen.issues, at).toEqual([{ path: 'settings.region', code: 'invalid_setting' }]);
      if (only !== undefined) continue;
      const typed = await tryCreate(nameDef, { account: name });
      expect(typed.status, at).toBe(422);
      expect(typed.issues, at).toEqual([{ path: 'settings.account', code: 'invalid_setting' }]);
      const updated = await ws.update(id, { settings: { account: name } });
      expect(updated.status, at).toBe(422);
      expect(updated.issues, at).toEqual([{ path: 'settings.account', code: 'invalid_setting' }]);
    }
    expect((await readConnection(ws.db, id))?.host).toBe(`acme${SUFFIX}`);
    expect(vendor.asked).toEqual([]);
  }, 60_000);

  it('H11: the name of the fixed sign-in host is no account', () => {
    // An API call, and the token with it, would go to the sign-in host.
    expect(hostsFor(companyDef, { account: 'oauth' })).toBe(REFUSED);
    expect(hostOf(nameDef, { account: 'oauth' })).toBe(`oauth${SUFFIX}`);
  });
});

describe('the definitions that are refused', () => {
  const text = { name: 'account', type: 'text', labelKey, required: true } as const;
  const label = { pattern: NAME, suffix: SUFFIX };
  const expectNo = (account: unknown, why: RegExp, over: Partial<ConnectorDef> = {}) =>
    expect(() => defineConnector(accountDef(account as AccountHosts, over))).toThrow(why);
  /** Choices whose first host is `host`. */
  const withHost = (host: unknown, member: 'api' | 'oauth' = 'api') => ({
    setting: 'region',
    choices: { eu: { api: `a.${SITE}`, [member]: host } },
  });

  it('H12: a wildcard, a bare domain, a missing setting, a setting that is not required', () => {
    const before = connectorTypes().length;
    for (const host of [`*.${SITE}`, '*', `api.*.${SITE}`]) {
      expectNo(withHost(host), /api host that is no full name/);
      expectNo(withHost(host, 'oauth'), /oauth host that is no full name/);
      expectNo({ setting: 'account', label: { ...label, oauth: host } }, /oauth host/);
      expectNo({ setting: 'account', label: { ...label, suffix: `.${host}` } }, /suffix/);
    }
    for (const suffix of ['.test', '.com', '.', '', SITE, `.${SITE}.`, `..${SITE}`, undefined]) {
      expectNo({ setting: 'account', label: { ...label, suffix } }, /suffix/);
    }
    const form = { setting: 'account', label };
    expectNo(form, /missing setting account/, { settings: [] });
    const optional = { ...text, required: undefined };
    expectNo(form, /setting account to be required/, { settings: [optional] });
    const sometimes = { ...optional, requiredWhen: { field: 'tenantId', equals: 'x' } };
    expectNo(form, /setting account to be required/, { settings: [sometimes] });
    expectNo(form, /declared twice/, { settings: [text, text] });
    expect(connectorTypes()).toHaveLength(before);
  });

  it('H13: both or neither of choices and label, and account hosts beside another form', () => {
    expectNo({ setting: 'account' }, /exactly one of choices and label/);
    expectNo({ setting: 'account', label, choices: REGIONS }, /exactly one of choices and label/);
    for (const second of [{ fixed: [`a.${SITE}`] }, { fromSetting: 'baseUrl' as const }]) {
      const hosts = { account: { setting: 'account', label }, ...second };
      const baseUrl = { name: 'baseUrl', type: 'url', labelKey } as const;
      expectNo(names, /two forms/, { hosts, settings: [text, baseUrl] });
    }
  });

  it('H13: hosts in no known form, which would else be read as a URL the tenant gives', () => {
    const before = connectorTypes().length;
    const baseUrl = { name: 'baseUrl', type: 'url', labelKey, required: true } as const;
    const account = { setting: 'account', label };
    for (const [hosts, why] of [
      [{}, /names no hosts/],
      [null, /names no hosts/],
      [undefined, /names no hosts/],
      [{ acount: account }, /no known form: acount/],
      [{ account: undefined }, /no known form: account/],
      [{ fixed: SITE }, /no known form: fixed/],
      [{ fromSetting: 'url' }, /no known form: fromSetting/],
      [{ account, fixed: undefined }, /two forms/],
      [{ fixed: [`a.${SITE}`], fromSetting: 'baseUrl' }, /two forms/],
    ] as const) {
      expectNo(names, why, { hosts: hosts as never, settings: [text, baseUrl] });
    }
    expect(connectorTypes()).toHaveLength(before);
    // Nor does a definition that was never registered become an open host.
    const typo = accountDef(names, { hosts: { acount: account } as never, settings: [baseUrl] });
    const settings = { baseUrl: 'https://evil.example/' };
    for (const use of [() => hostOf(typo, settings), () => policyFor(typo, settings)]) {
      expect(use).toThrow('names its hosts in no known form');
    }
  });

  it('H13: the sign-in host of one choice that is the api host of another', () => {
    const { eu, us } = REGIONS;
    const crossed = { setting: 'region', choices: { eu, us: { api: eu.oauth } } };
    expectNo(crossed, /choice eu has the api host of another choice as its sign-in host/);
    const other = { setting: 'region', choices: { eu: { api: us.oauth, oauth: eu.oauth }, us } };
    expectNo(other, /choice us has the api host of another choice as its sign-in host/);
    // One that signs in where it calls is no such choice, said or not.
    const own = { eu, us: { api: us.api, oauth: us.api }, lab: REGIONS.lab };
    expect(
      accountHosts(defineConnector(accountDef({ setting: 'region', choices: own })), {
        region: 'us',
      }),
    ).toEqual({ api: us.api, oauth: us.api });
  });

  it('H13: options that differ from the keys, and a setting of another type', () => {
    const region = { name: 'region', type: 'choice', labelKey, required: true } as const;
    const keys = Object.keys(REGIONS);
    for (const options of [undefined, [], keys.slice(1), [...keys, 'asia'], [...keys, 'eu']]) {
      expectNo(regions, /differ from the options/, { settings: [{ ...region, options }] });
    }
    const typed = { name: 'region', type: 'text', labelKey, required: true } as const;
    expectNo(regions, /type choice/, { settings: [typed] });
    const chosen = { ...region, name: 'account', options: ['acme'] };
    expectNo(names, /type text/, { settings: [chosen] });
    expectNo({ setting: 'region', choices: {} }, /lists no choice/);
  });

  it('H13: two choices with one api host, and hosts that are no full name', () => {
    const { eu, us } = REGIONS;
    expectNo({ setting: 'region', choices: { eu, us: { ...us, api: eu.api } } }, /two choices/);
    for (const host of [
      ...[undefined, '', 'localhost', `https://a.${SITE}`, `a.${SITE}/`, `a.${SITE}:443`],
      ...[`A.${SITE}`, `a.${SITE}.`, `-a.${SITE}`, `a_b.${SITE}`, `xn--80ak6aa92e.${SITE}`],
      ...['127.0.0.1', '0x7f.0.0.1', '[::1]', `{api}.${SITE}`, `u@a.${SITE}`, `a..${SITE}`],
      `${'a'.repeat(64)}.${SITE}`,
    ]) {
      expectNo(withHost(host), /api host that is no full name/);
      if (host === undefined) continue;
      expectNo(withHost(host, 'oauth'), /oauth host that is no full name/);
      expectNo({ setting: 'account', label: { ...label, oauth: host } }, /oauth host/);
    }
  });

  it('H13: a pattern that is too wide, or none, and seconds that are no parts', () => {
    const wide = [
      ...['.*', '[^]*', '.+', '[^.]+', '[^./]{1,63}', '\\S+', '[a-z0-9.-]+', '[a-z0-9-]{1,63}'],
      ...['[a-z0-9]+', '[a-z0-9]{0,63}', '\\w{1,63}', '[A-Za-z0-9]{1,63}', '[a-z0-9:]{1,63}'],
      ...['[a-z\\u0430]{1,63}', '(?:[a-z0-9]{1,63})?', 'acme|.*', '[a-z0-9]{1,63}\\s?'],
    ];
    for (const pattern of wide) {
      expectNo({ setting: 'account', label: { ...label, pattern } }, /too wide/);
    }
    for (const pattern of ['(', 'a)|(?:b', undefined]) {
      expectNo({ setting: 'account', label: { ...label, pattern } }, /pattern/);
    }
    for (const seconds of [[], ['.sandbox'], ['a.b'], ['*'], [''], ['Sandbox'], ['xn--a'], 'dev']) {
      expectNo({ setting: 'account', label: { ...label, seconds } }, /seconds/);
    }
  });
});

describe('a connection of an account', () => {
  it('H15: another account asks for the secrets again', async () => {
    for (const [def, before, after, host] of [
      [nameDef, { account: 'acme' }, { account: 'other' }, `other${SUFFIX}`],
      [regionDef, { region: 'eu' }, { region: 'us' }, REGIONS.us.api],
    ] as const) {
      vendor.reset();
      vendor.watch('token', TOKEN);
      vendor.watch('newToken', TOKEN_NEW);
      const id = await make(def, before);
      const kept = await ws.update(id, { settings: after });
      expect(kept.status).toBe(422);
      expect(kept.issues).toEqual([{ path: 'secrets.token', code: 'secrets_required' }]);
      expect((await readConnection(ws.db, id))?.settings).toEqual(before);
      const given = await ws.update(id, { settings: after, secrets: { token: TOKEN_NEW } });
      expect(given.status).toBe(200);
      expect((await readConnection(ws.db, id))?.host).toBe(host);
      expect(await call(id)).toMatchObject({ ok: true });
      expect(vendor.seen).toMatchObject([{ host, secrets: ['newToken'] }]);
    }
  });

  it('H16: another tenantId moves no host and keeps the secrets', async () => {
    const id = await make(nameDef, { account: 'acme', tenantId: 'one' });
    const { status, issues } = await ws.update(id, {
      settings: { account: 'acme', tenantId: 'two' },
    });
    expect({ status, issues }).toEqual({ status: 200, issues: [] });
    expect(await call(id)).toMatchObject({ ok: true });
    expect(vendor.seen).toMatchObject([{ host: `acme${SUFFIX}`, secrets: ['token'] }]);
  });

  it("H17: a host of the platform itself is refused for api and for oauth, at the account's setting", async () => {
    const own = ws.host;
    const dot = own.indexOf('.');
    const good = `api-own.${SITE}`;
    // Two connectors: in one, a choice would sign in where the other one calls (H13).
    const atApi = defineConnector(
      accountDef({ setting: 'region', choices: { api: { api: own, oauth: good } } }),
    );
    const atOauth = defineConnector(
      accountDef({ setting: 'region', choices: { oauth: { api: good, oauth: own } } }),
    );
    const typed = defineConnector(
      accountDef({ setting: 'account', label: { pattern: NAME, suffix: own.slice(dot) } }),
    );
    const refused = (path: string) => ({
      status: 422,
      issues: [{ path, code: 'host', message: 'self_host' }],
    });
    expect(await tryCreate(atApi, { region: 'api' })).toEqual(refused('settings.region'));
    expect(await tryCreate(atOauth, { region: 'oauth' })).toEqual(refused('settings.region'));
    expect(await tryCreate(typed, { account: own.slice(0, dot) })).toEqual(
      refused('settings.account'),
    );
    // A name under the same ending that is no workspace is a host like another; then the update.
    const id = await make(typed, { account: 'nobody-02' });
    const moved = await ws.update(id, {
      settings: { account: own.slice(0, dot) },
      secrets: { token: TOKEN_NEW },
    });
    expect({ status: moved.status, issues: moved.issues }).toEqual(refused('settings.account'));
  });

  it('H18: connections.types shows the closed list, or the ending, then the sign-in hosts', async () => {
    const types = await ws.types();
    const shown = (def: ConnectorDef) => types.find((t) => t.key === def.key)?.hosts;
    const { eu, sa, us, lab } = REGIONS;
    expect(shown(regionDef)).toEqual({
      fixed: [eu.api, sa.api, us.api, lab.api, eu.oauth, us.oauth],
    });
    expect(shown(nameDef)).toEqual({ fixed: [`*${SUFFIX}`] });
    expect(shown(companyDef)).toEqual({ fixed: [`*${COMPANY_SUFFIX}`, COMPANY_OAUTH] });
    expect(shownHosts(nameDef)).toEqual(shown(nameDef));
    // The text is for a screen: no policy ever holds it.
    expect(policyFor(nameDef, { account: 'acme' }).hosts).toEqual([`acme${SUFFIX}`]);
  });

  it('H20: a blocked host is refused at create and at a move, the sign-in host too', async () => {
    const id = await make(regionDef, { region: 'lab' });
    for (const [blocked, region] of [
      [REGIONS.us.api, 'us'],
      [REGIONS.eu.oauth, 'eu'],
      [`*.${SITE}`, 'sa'],
    ] as const) {
      setEgressForTests(createTestEgress({ resolve: {}, blocked: [blocked] }));
      const issues = [{ path: 'settings.region', code: 'host', message: 'host_blocked' }];
      expect(await tryCreate(regionDef, { region }), blocked).toEqual({ status: 422, issues });
      const moved = await ws.update(id, { settings: { region }, secrets: { token: TOKEN_NEW } });
      expect({ status: moved.status, issues: moved.issues }, blocked).toEqual({
        status: 422,
        issues,
      });
    }
    setEgressForTests(createTestEgress({ resolve: {}, blocked: [`acme${SUFFIX}`] }));
    expect(await tryCreate(nameDef, { account: 'acme' })).toMatchObject({
      status: 422,
      issues: [{ path: 'settings.account', message: 'host_blocked' }],
    });
    expect((await readConnection(ws.db, id))?.host).toBe(REGIONS.lab.api);
  });

  it('H21: an API call to the sign-in host is not sent, nor to the host of another account', async () => {
    const id = await make(regionDef, { region: 'eu' });
    const others = [REGIONS.eu.oauth, REGIONS.us.api, REGIONS.us.oauth];
    for (const host of others) {
      expect(await call(id, 'at', { host }), host).toMatchObject({
        ok: false,
        code: 'host_not_allowed',
      });
    }
    expect(vendor.seen).toEqual([]);
    expect(await callRows(id)).toMatchObject(
      others.map((host) => ({ host, status: null, error_code: 'host_not_allowed' })),
    );
    // Positive control: the same operation on the connection's own host.
    expect(await call(id, 'at', { host: REGIONS.eu.api })).toMatchObject({ ok: true });
  });

  it('H21: a redirect to the sign-in host is not followed', async () => {
    const id = await make(regionDef, { region: 'eu' });
    for (const host of [REGIONS.eu.oauth, REGIONS.us.api]) {
      hopTo = `https://${host}/v1/items`;
      expect(await call(id, 'hop'), host).toMatchObject({ ok: false, code: 'host_not_allowed' });
    }
    expect(vendor.seen.map((r) => `${r.host}${r.path}`)).toEqual([
      `${REGIONS.eu.api}/hop`,
      `${REGIONS.eu.api}/hop`,
    ]);
    // Positive control: a redirect on the host itself is followed.
    hopTo = '/v1/items';
    expect(await call(id, 'hop')).toMatchObject({ ok: true });
  });
});

describe('generated settings', () => {
  const SEED = 4022;

  it('H19: 5,000 settings with the pattern .* reach no host outside the constants', async () => {
    const outside: string[] = [];
    const reached = new Set<string>();
    const [def] = WIDE as [ConnectorDef];
    const run = settingsFrom(SEED, 5_000);
    expect(run.all).toHaveLength(5_000);
    await run.each(({ kind, settings }) => {
      const hosts = hostsFor(def, settings);
      if (typeof hosts === 'string') {
        expect(hosts).toBe(REFUSED);
        expect(kind).not.toBe('good');
        expect(() => policyFor(def, settings)).toThrow(ConnectorInputError);
        return;
      }
      expect(kind).not.toBe('hostile');
      // Written apart from the code: exactly the typed text and the ending, one part or two.
      const parts = String(settings.account).split('.');
      const own =
        hosts.api === `${settings.account}${SUFFIX}` &&
        hosts.oauth === hosts.api &&
        new URL(`https://${hosts.api}`).hostname === hosts.api &&
        (parts.length === 1 || (parts.length === 2 && SECONDS.includes(parts[1] as 'demo')));
      if (!own) outside.push(hosts.api);
      expect(policyFor(def, settings)).toEqual({ hosts: [hosts.api], ports: [443] });
      reached.add(hosts.api);
    });
    expect(outside).toEqual([]);
    expect(reached.size).toBeGreaterThan(GOOD_NAMES.length);
  });

  it('H19: 5,000 settings of a closed list reach only the hosts of the list', async () => {
    const good = Object.keys(REGIONS);
    const listed: readonly string[] = Object.values(REGIONS).map((r) => r.api);
    const run = settingsFrom(SEED + 1, 5_000, { setting: 'region', good });
    await run.each(({ kind, settings }) => {
      const hosts = hostsFor(regionDef, settings);
      if (typeof hosts === 'string') return expect(kind).not.toBe('good');
      expect(kind).not.toBe('hostile');
      expect(good).toContain(settings.region);
      expect(listed).toContain(hosts.api);
      expect(policyFor(regionDef, settings).hosts).toEqual([hosts.api]);
    });
  });

  it('H19: a hostile setting written into the row reaches no host through callConnector', async () => {
    for (const [def, setting, good, suffix] of [
      [nameDef, 'account', 'acme', SUFFIX],
      [regionDef, 'region', 'eu', `.${SITE}`],
    ] as const) {
      const id = await make(def, { [setting]: good });
      const own = (await readConnection(ws.db, id))?.host as string;
      expect(await call(id)).toMatchObject({ ok: true });
      vendor.asked.length = 0;
      let tried = 0;
      const hostiles = [...HOSTILE_NAMES.filter((h) => !forChoices(h) || setting === 'region')].map(
        (h) => ({ [setting]: h.name }),
      );
      const generated = settingsFrom(SEED + 2, 120, { setting, good: [good] }).all;
      const sample = generated.filter((g) => typeof hostsFor(def, g.settings) === 'string');
      for (const settings of [...hostiles, ...sample.map((g) => g.settings)]) {
        // Text the database itself refuses, whoever writes it.
        const text = JSON.stringify(settings);
        if (text.includes('\\u0000') || text.includes('\\ud800')) continue;
        const typed = settings[setting];
        // The `host` column as a careless writer would have filled it, and as it was.
        const naive = `${typeof typed === 'string' ? typed : ''}${suffix}`;
        for (const host of naive.length > 253 ? [own] : [own, naive]) {
          await ws.changeRow(id, { settings, host });
          const at = `${JSON.stringify(settings)} ${JSON.stringify(host)}`;
          expect(await call(id), at).toMatchObject({ ok: false, code: 'secrets_unavailable' });
          tried += 1;
        }
      }
      expect(tried).toBeGreaterThan(100);
      expect(vendor.asked).toEqual([]);
    }
  }, 60_000);
});

describe("the platform's values for the gate", () => {
  const VALUES_SITE = 'timpvhs04b.example.test';
  /** ServiceTitan's shape: two environments, one app key, a client per customer. */
  const TITAN = {
    production: { api: `api.${VALUES_SITE}`, oauth: `auth.${VALUES_SITE}` },
    integration: { api: `api-int.${VALUES_SITE}`, oauth: `auth-int.${VALUES_SITE}` },
  } as const;
  const FIXED = `fixed.${VALUES_SITE}`;
  const APP_ENV = 'OAUTH_TIMPVHS04B_APP_KEY';
  /** Capitals, and characters that JSON, a URL and a form each write in their own way. */
  const APP_KEY = 'Planted/App+Key-04b.Zz9';
  const OWN_TOKEN = 'planted-own-token-04b';
  const PLACEHOLDER = '{{secret:appKey}}';
  const CANARY = 'timpvhs04b-canary';

  /** What the connectors' own code was given, as JSON. */
  const saw: string[] = [];
  const note = (what: string, value: unknown) => saw.push(`${what} ${JSON.stringify(value)}`);

  const readBody = (body: Uint8Array): JsonObject => JSON.parse(Buffer.from(body).toString('utf8'));
  const text = (value: unknown) => (value === undefined ? '' : String(value));

  /** An operation whose request is made of the input; the bearer is a secret of the gate, or none. */
  const operation = (
    key: string,
    bearer: string | null,
    build: (at: string, input: JsonObject) => Partial<EgressRequest> & { url: string },
    more: Partial<ConnectorOperation> & { policy?: { maxRedirects: number } } = {},
  ): ConnectorOperation => {
    const { policy, ...rest } = more;
    return {
      key,
      labelKey,
      input: [],
      output: [],
      build: (conn, input) => {
        note('build', [conn, input]);
        const { headers, ...made } = build(`https://${conn.host}`, input);
        return {
          method: 'GET',
          headers: {
            ...(bearer === null ? {} : { authorization: `Bearer {{secret:${bearer}}}` }),
            ...headers,
          },
          ...made,
          ...(policy === undefined ? {} : { policy }),
        };
      },
      read: (res) => {
        note('read', [res.headers, Buffer.from(res.body).toString('latin1')]);
        return { answer: readBody(res.body), header: res.headers['x-echo'] ?? '' };
      },
      readError: (res) => readBody(res.body),
      ...rest,
    };
  };
  const appKey = { 'st-app-key': PLACEHOLDER };
  const operationsOf = (bearer: string | null): ConnectorOperation[] => [
    operation('items', bearer, (at) => ({ url: `${at}/items`, headers: appKey })),
    operation('in_path', bearer, (at) => ({ url: `${at}/of/${PLACEHOLDER}/items` })),
    // Not one of the platform's values in the request.
    operation('without', bearer, (at) => ({ url: `${at}/items` })),
    operation('hop', bearer, (at) => ({ url: `${at}/hop`, headers: appKey }), {
      policy: { maxRedirects: 1 },
    }),
    operation('hop_without', bearer, (at) => ({ url: `${at}/hop` }), {
      policy: { maxRedirects: 1 },
    }),
    operation('file', bearer, (at) => ({ url: `${at}/items` }), { raw: true, read: () => ({}) }),
    // The careless ones: an input as it came in a header and in the path; two joined; a parsed URL.
    operation('copy', bearer, (at, { text: t }) => ({
      url: `${at}/copy/${text(t)}`,
      headers: { 'x-note': text(t) },
    })),
    operation('joined', bearer, (at, { a, b }) => ({
      url: `${at}/copy/${text(a)}${text(b)}`,
      headers: { 'x-note': `${text(a)}${text(b)}` },
    })),
    operation('parsed', bearer, (at, { text: t }) => ({
      url: new URL(`${at}/copy?q=${text(t)}`).href,
    })),
    operation('page', bearer, (at, { cursor }) => ({
      url: `${at}/page?${new URLSearchParams({ cursor: text(cursor) })}`,
      headers: { 'x-cursor': text(cursor) },
    })),
  ];

  const titanOAuth: ConnectionOAuth = {
    flow: 'client_credentials',
    client: 'connection',
    tokenUrl: 'https://{oauth}/token',
    scopes: ['read'],
  };
  const environment = {
    name: 'environment',
    type: 'choice',
    labelKey,
    required: true,
    options: Object.keys(TITAN),
  } as const;
  const free = [
    { name: 'tenantId', type: 'text', labelKey, max: 200 },
    { name: 'extra', type: 'json', labelKey },
  ] as const;
  const seeing = {
    deriveSecrets: (values: Readonly<Record<string, string>>) => {
      note('derive', values);
      return {};
    },
    cleanSecrets: (values: Readonly<Record<string, string>>) => {
      note('clean', values);
      return [];
    },
  };
  const titan = (over: Partial<ConnectorDef> = {}): ConnectorDef => {
    made += 1;
    return {
      key: `timpvhs04b_${made}`,
      feature: 'connectors.http',
      nameKey: labelKey,
      hosts: { account: { setting: 'environment', choices: { ...TITAN } } },
      settings: [environment, ...free],
      secrets: [
        { name: 'clientId', labelKey },
        { name: 'clientSecret', labelKey },
      ],
      operations: operationsOf('oauthAccessToken'),
      oauth: titanOAuth,
      platformSecrets: { appKey: APP_ENV },
      ...seeing,
      ...over,
    };
  };
  /** A vendor with one fixed host that asks for nothing but the platform's value. */
  const fixed = (over: Partial<ConnectorDef> = {}): ConnectorDef =>
    titan({
      hosts: { fixed: [FIXED] },
      settings: [...free],
      secrets: [],
      operations: operationsOf(null),
      oauth: undefined,
      ...over,
    });
  /** The same with a token the person gives, and so without a value of the platform. */
  const typed = (over: Partial<ConnectorDef> = {}): ConnectorDef =>
    fixed({
      secrets: [{ name: 'token', labelKey }],
      operations: operationsOf('token'),
      platformSecrets: undefined,
      ...over,
    });
  const titanDef = defineConnector(titan());
  const fixedDef = defineConnector(fixed());
  /** Its token address is the test's own (`reply`), so its client may be any two texts. */
  const OWN_TOKEN_PATH = '/own/token';
  const ownTokenDef = defineConnector(
    titan({
      oauth: { ...titanOAuth, tokenUrl: `https://{oauth}${OWN_TOKEN_PATH}` },
      operations: [
        ...operationsOf('oauthAccessToken'),
        ...(['of_key', 'of_none'] as const).flatMap((key) =>
          [false, true].map((raw) =>
            operation(
              raw ? `${key}_raw` : key,
              'oauthAccessToken',
              (at) => ({ url: `${at}/of/${key === 'of_key' ? PLACEHOLDER : 'none'}/items` }),
              { policy: { maxRedirects: 1 }, ...(raw ? { raw: true, read: () => ({}) } : {}) },
            ),
          ),
        ),
      ],
    }),
  );

  let titans: AccountVendor;
  let reply: (req: RecordedRequest) => TestReply | Promise<TestReply>;
  const json = (body: unknown, headers: Record<string, string> = {}, status = 200): TestReply => ({
    status,
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const reversed = (t: string) => [...t].reverse().join('');

  beforeAll(async () => {
    titans = await startAccountVendor({
      api: [TITAN.production.api, TITAN.integration.api, FIXED],
      oauth: [TITAN.production.oauth, TITAN.integration.oauth],
      other: (req) => reply(req),
    });
  });
  beforeEach(() => {
    setEgressForTests(titans.gate);
    titans.reset();
    titans.watch('appKey', APP_KEY);
    vi.stubEnv(APP_ENV, APP_KEY);
    reply = () => json({ ok: true });
    saw.length = 0;
  });
  afterAll(() => titans?.close());

  /** A customer of the vendor, and its connection; the first call gets the token. */
  const makeTitan = async (settings: JsonObject = {}, def = titanDef) => {
    made += 1;
    const client = titans.addClient(`customer-${made}`);
    const id = await ws.create({
      connector: def.key,
      settings: { environment: 'production', ...settings },
      secrets: { clientId: client.id, clientSecret: client.secret },
    });
    return { id, client };
  };
  const makeFixed = (def = fixedDef, secrets: Record<string, string> = {}) =>
    ws.create({ connector: def.key, secrets });
  const makeOwnToken = (clientId: string, clientSecret: string) =>
    ws.create({
      connector: ownTokenDef.key,
      settings: { environment: 'production' },
      secrets: { clientId, clientSecret },
    });
  const callWith = (id: string, op: string, more: Partial<Parameters<typeof callConnector>[2]>) =>
    callConnector(ws.db, ws.actor, {
      connectionId: id,
      operation: op,
      input: {},
      source: 'workflow',
      features: ws.features,
      ...more,
    });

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
  /** Where any form of the value stands: every row but the sealed boxes, and the texts given. */
  async function leaksOf(texts: Record<string, unknown>, value = APP_KEY): Promise<string[]> {
    const rows = await tenantRows(ws.tenantId, { integration_connections: 'secret_box' });
    for (const table of ['audit_log', 'outbox', 'connector_calls', 'integration_oauth']) {
      expect(rows.find((sink) => sink.table === table)?.rows, table).toBeGreaterThan(0);
    }
    const needles = formsOf('appKey', value);
    const given = Object.entries(texts).map(([where, t]) => ({
      where,
      text: typeof t === 'string' ? t : `${JSON.stringify(t)}`,
    }));
    return [...rows, ...given].flatMap(({ where, text: t }) =>
      foundIn(t, needles).map((label) => `${where}: ${label}`),
    );
  }
  /** Rows the workspace has now in the tables a call writes to. */
  const written = async () => {
    const [row] = await ws.asMigrator(
      `select (select count(*)::int from tenant.connector_calls where tenant_id = $1::uuid) as calls,
              (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audits,
              (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as events,
              (select count(*)::int from tenant.integration_oauth where tenant_id = $1::uuid) as oauth`,
      [ws.tenantId],
    );
    return row;
  };

  // ---------- V01: where the value goes ----------

  it('V01: two environments with one app key: it goes to the API host alone, beside the token of the customer', async () => {
    for (const [name, { api, oauth }] of Object.entries(TITAN)) {
      const from = titans.seen.length;
      const askedFrom = titans.asked.length;
      const { id, client } = await makeTitan({ environment: name });
      expect(await call(id)).toMatchObject({ ok: true, status: 200 });
      expect(titans.seen.slice(from)).toEqual([
        {
          host: oauth,
          method: 'POST',
          path: '/token',
          secrets: ['clientSecret'],
          client: client.id,
        },
        {
          host: api,
          method: 'GET',
          path: '/items',
          secrets: ['accessToken', 'appKey'],
          client: client.id,
        },
      ]);
      expect(titans.requests.at(-1)?.headers['st-app-key']).toBe(APP_KEY);
      expect(titans.asked.slice(askedFrom)).toMatchObject([
        { hosts: [oauth], secretNames: ['oauthClientBasic'] },
        { hosts: [api], secretNames: ['appKey', 'oauthAccessToken'] },
      ]);
    }
  });

  it('V01: an echo in any form is in no answer, call record, audit row, outbox row or output, used by the request or not', async () => {
    const escaped = [...APP_KEY]
      .map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
      .join('');
    const percent = encodeURIComponent(APP_KEY);
    const body = `{"plain":"a ${APP_KEY} b","escaped":"${escaped}","slash":"${APP_KEY.replaceAll('/', '\\/')}","percent":"${percent}","${APP_KEY}":[{"deep":"${APP_KEY}"}]}`;
    const results: unknown[] = [];
    const bytes: string[] = [];
    const { id } = await makeTitan();
    const plainId = await makeFixed();
    const output = await outputOf(async () => {
      for (const connection of [id, plainId]) {
        for (const op of ['items', 'without', 'in_path']) {
          for (const status of [200, 400]) {
            reply = () => json(body, { 'x-echo': `${APP_KEY} ${percent}` }, status);
            const result = await call(connection, op);
            expect(result, op).toMatchObject({ ok: status === 200 });
            if (status === 400) expect(result, op).toHaveProperty('detail');
            results.push(result);
            const read = await callWith(connection, op, {
              body: { maxBytes: 10_000, read: (b) => readBody(b) },
            });
            results.push(read);
          }
        }
        reply = () => ({ status: 200, headers: { 'content-type': APP_KEY }, body: APP_KEY });
        const file = await call(connection, 'file');
        if (!file.ok) throw new Error(file.code);
        bytes.push(Buffer.from(file.body as Uint8Array).toString('latin1'), `${file.contentType}`);
        // An answer that is no JSON, whose own text a parser may quote.
        await expect(call(connection, 'items')).rejects.toThrow(SyntaxError);
      }
    });
    expect(results).toHaveLength(24);
    expect(bytes).toEqual(['[secret]', '[secret]', '[secret]', '[secret]']);
    expect(JSON.stringify(results)).toContain('[secret]');
    expect(await leaksOf({ results, bytes, output, saw: saw.slice() })).toEqual([]);
    // Positive controls: the vendor had it, in the header and in the path.
    expect(titans.seen.filter((r) => r.secrets.includes('appKey')).length).toBeGreaterThan(10);
    expect(titans.requests.map((r) => r.path)).toContain(`/of/${APP_KEY}/items`);
  });

  it('V01: a redirect that names it, in the path, the query or the host, is recorded without it', async () => {
    const hostKey = 'PlantedAppKey04bHost';
    vi.stubEnv(APP_ENV, hostKey);
    titans.watch('hostKey', hostKey);
    const { id } = await makeTitan();
    const other = `https://${hostKey}.evil.example/${hostKey}?q=${hostKey}`;
    const results: unknown[] = [];
    const output = await outputOf(async () => {
      for (const op of ['hop', 'hop_without']) {
        for (const location of [`/next/${hostKey}?q=${hostKey}`, other]) {
          reply = (req) =>
            req.path === '/hop'
              ? { status: 307, headers: { location }, body: '' }
              : json({ at: req.url });
          results.push(await call(id, op));
        }
        // A location can ask the gate for nothing.
        const asking = `/next?q=${PLACEHOLDER}&r={{secret:oauthAccessToken}}`;
        reply = (req) =>
          req.path === '/hop' ? { status: 307, headers: { location: asking }, body: '' } : json({});
        results.push(await call(id, op));
        expect(titans.requests.at(-1)?.url).toBe(
          asking.replaceAll('{', '%7B').replaceAll('}', '%7D'),
        );
      }
    });
    expect(results).toMatchObject([
      { ok: true },
      { ok: false, code: 'host_not_allowed' },
      { ok: true },
      { ok: true },
      { ok: false, code: 'host_not_allowed' },
      { ok: true },
    ]);
    const rows = await callRows(id);
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r.host)).toContain('[secret].evil.example');
    expect(await leaksOf({ results, output, saw: saw.slice() }, hostKey)).toEqual([]);
  });

  it('V01: a token answer that names it in scope: no OAuth row, audit row or status has it', async () => {
    const texts: unknown[] = [];
    const form = new URLSearchParams({ v: APP_KEY }).toString().slice(2);
    const output = await outputOf(async () => {
      for (const shown of [APP_KEY, `x-${APP_KEY}/y`, encodeURIComponent(APP_KEY), `100%${form}`]) {
        titans.mode.scope = `read ${shown} write`;
        const { id } = await makeTitan();
        const result = await call(id);
        expect(result, shown).toMatchObject({ ok: true });
        expect((await ws.oauthRow(id))?.scopes, shown).toEqual(['read', 'write']);
        const status = await ws.call('connections.oauth.status', { connectionId: id });
        expect(status, shown).toMatchObject({ status: 200, data: { scopes: ['read', 'write'] } });
        texts.push(result, status);
      }
    });
    expect(await leaksOf({ texts, output })).toEqual([]);
  });

  it('V01: a token answer that names it as error; a value that is missing or blank is not looked for', async () => {
    const value = 'planted_app_key';
    vi.stubEnv(APP_ENV, value);
    const { id } = await makeTitan();
    titans.mode.error = { status: 400, error: `x_${value}` };
    expect(await call(id)).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
    expect(await ws.oauthRow(id)).toMatchObject({ refresh_failed_code: 'oauth_vendor_error' });
    expect(await leaksOf({}, value)).toEqual([]);

    const client = { id: 'client-04b', secret: 'client-secret-04b' };
    const tokens: OAuthTokens = {
      accessToken: 'access-token-04b',
      expiresAt: null,
      scopes: ['read', value, 'write'],
    };
    const scopesNow = () => {
      const answer = cleanTokenAnswer(titanDef, { ok: true, tokens }, { client });
      return answer.ok ? answer.tokens.scopes : [];
    };
    expect(scopesNow()).toEqual(['read', 'write']);
    for (const none of ['', ' ', undefined]) {
      vi.stubEnv(APP_ENV, none);
      expect(scopesNow()).toEqual(tokens.scopes);
      expect(
        cleanTokenAnswer(titanDef, { ok: false, code: 'oauth_invalid_grant' }, { client }),
      ).toEqual({ ok: false, code: 'oauth_invalid_grant' });
    }
  });

  it('V01: no list names the value, its name or its variable', async () => {
    const { id } = await makeTitan();
    const types = await ws.types();
    const staff = await staffConnectorTypes();
    const connections = await ws.call('connections.list', {});
    expect(connections.status).toBe(200);
    expect(JSON.stringify(connections)).toContain(id);
    for (const def of [titanDef, fixedDef]) {
      expect(types.map((t) => t.key)).toContain(def.key);
      expect(staff.map((t) => t.key)).toContain(def.key);
    }
    const lists = JSON.stringify([types, staff, connections]);
    for (const hidden of ['platformSecrets', 'appKey', APP_ENV]) {
      expect(lists, hidden).not.toContain(hidden);
    }
    expect(foundIn(lists, formsOf('appKey', APP_KEY))).toEqual([]);
  });

  it('V01: a derived value of the same name loses, and white space around the value is no part of it', async () => {
    const def = defineConnector(
      titan({ deriveSecrets: () => ({ appKey: 'derived-04b', more: 'derived-more-04b' }) }),
    );
    const { id } = await makeTitan({}, def);
    vi.stubEnv(APP_ENV, `  ${APP_KEY}\n`);
    reply = (req) => json({ echo: req.headers['st-app-key'] });
    expect(await call(id)).toMatchObject({ ok: true, output: { answer: { echo: '[secret]' } } });
    expect(titans.requests.at(-1)?.headers['st-app-key']).toBe(APP_KEY);
    expect(titans.asked.at(-1)?.secretNames).toEqual(['appKey', 'more', 'oauthAccessToken']);
  });

  // ---------- V01: nothing a tenant types changes how the value is cleaned ----------

  /** The 6-character pieces of the value that stand in a text, as it is or with its escapes read. */
  const piecesIn = (t: string): string[] => {
    const char = (_all: string, hex: string) => String.fromCharCode(Number.parseInt(hex, 16));
    const unescaped = t.replace(/\\+u00([0-9a-f]{2})/gi, char);
    const read = [t, unescaped, unescaped.replace(/%([0-9a-f]{2})/gi, char)]
      .join('\n')
      .toLowerCase();
    return Array.from({ length: APP_KEY.length - 5 }, (_, i) => APP_KEY.slice(i, i + 6)).filter(
      (piece) => read.includes(piece.toLowerCase()),
    );
  };
  const escapeAll = (t: string) =>
    [...t].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join('');
  const smallHex = (t: string) => t.replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase());

  it('V01: a client id or secret that overlaps the value changes no answer and no record', async () => {
    const at = (t: string) => `no route /of/${t}/items`;
    const echo = `{"plain":"${at(APP_KEY)}","plus":"${at(APP_KEY.replaceAll('+', '\\u002B'))}","all":"${at(escapeAll(APP_KEY))}","percent":"${at(smallHex(encodeURIComponent(APP_KEY)))}"}`;
    const right = [
      ...['/P', 'P', '/Planted/A', 'Planted/A', '.Zz9', '.Zz9/', '+', 'p+K'],
      `/${APP_KEY}`,
    ];
    const wrong = ['/Q', 'Q', '/Planted/B', 'Planted/B', '.Zz8', '.Zz8/', '*', 'p*K', '/Planted*'];
    let redirects = false;
    let status = 200;
    reply = (req) => {
      if (req.path === OWN_TOKEN_PATH) {
        return json({ access_token: 'at-of-the-vendor-04c', expires_in: 3600 });
      }
      if (redirects && !req.path.endsWith('/')) {
        return { status: 307, headers: { location: `/of/${APP_KEY}/items/` }, body: '' };
      }
      return json(echo, { 'x-echo': at(APP_KEY) }, status);
    };
    const without = <T extends { ms: number }>({ ms: _ms, ...rest }: T) => rest;
    /** Everything a tenant with this client can see of the calls. */
    const seenWith = async (clientId: string, clientSecret: string) => {
      const id = await makeOwnToken(clientId, clientSecret);
      const results: unknown[] = [];
      for (const op of ['of_key', 'of_none']) {
        for (redirects of [false, true]) {
          status = 404;
          results.push(without(await call(id, op)));
          status = 200;
          const body = { maxBytes: 10_000, read: (b: Uint8Array) => readBody(b) };
          results.push(without(await callWith(id, op, { body })));
          const raw = await call(id, `${op}_raw`);
          if (!raw.ok) throw new Error(raw.code);
          const bytes = Buffer.from(raw.body as Uint8Array).toString('latin1');
          results.push({ ...without(raw), body: bytes });
        }
      }
      const rows = await ws.asMigrator(
        `select to_jsonb(c) - 'id' - 'connection_id' - 'at' - 'duration_ms' as row
           from tenant.connector_calls c where connection_id = $1::uuid order by at, id`,
        [id],
      );
      return { results, rows };
    };
    const cleaned = 'no route /of/[secret]/items';
    const all = { plain: cleaned, plus: cleaned, all: cleaned, percent: cleaned };
    const expected = await seenWith('client-of-its-own', 'client-secret-of-its-own');
    expect(expected.results).toHaveLength(12);
    expect(expected.results[0]).toMatchObject({ ok: false, code: 'http_404', detail: all });
    expect(expected.results[1]).toMatchObject({
      output: { answer: all, header: cleaned },
      data: all,
    });
    expect(expected.results[2]).toMatchObject({ ok: true, body: JSON.stringify(all) });
    expect(expected.rows).toHaveLength(12);
    expect(expected.rows.map((r) => (r.row as JsonObject).path)).toEqual(
      ['{{secret:appKey}}', 'none'].flatMap((used) => [
        ...Array(3).fill(`/of/${used}/items`),
        // The gate names a value it sent; one it did not send is cleaned here.
        ...Array(3).fill(`/of/${used === 'none' ? '[secret]' : used}/items/`),
      ]),
    );
    expect(piecesIn(JSON.stringify(expected))).toEqual([]);
    for (const guess of [...right, ...wrong]) {
      expect(await seenWith(guess, 'client-secret-of-its-own'), `id ${guess}`).toEqual(expected);
      expect(await seenWith('client-of-its-own', guess), `secret ${guess}`).toEqual(expected);
    }
    // Positive controls: the vendor had the value, and the search finds a piece of it.
    expect(titans.requests.map((r) => r.path)).toContain(`/of/${APP_KEY}/items`);
    expect(piecesIn('x lanted%2fa y')).toEqual(['lanted', 'anted/', 'nted/A']);
    expect(piecesIn(escapeAll('Planted'))).not.toEqual([]);
  }, 120_000);

  it('V01: what a caller asks to have cleaned does not cut the value either, nor a form that JSON hides', async () => {
    // The digits of a percent form as JSON escapes: only what was read of the answer shows the form.
    const hidden = `Planted${escapeAll('%2F')}App${escapeAll('%2B')}Key-04b.Zz9`;
    const punctuation = `Planted/App\\u0026\\u0023x2B\\u003bKey-04b.Zz9`;
    const { id } = await makeTitan();
    const calls = async (body: string, clean: string[]) => {
      reply = () => json(`{"a":"key ${body}"}`);
      const read = { maxBytes: 10_000, read: (b: Uint8Array) => readBody(b) };
      return callWith(id, 'without', { clean, body: read });
    };
    expect(await calls(hidden, [])).toMatchObject({
      output: { answer: { a: 'key [secret]' } },
      data: { a: 'key [secret]' },
    });
    // The same in the detail of a refusal, which is read from the answer too.
    for (const body of [hidden, APP_KEY, punctuation]) {
      reply = () => json(`{"a":"key ${body}"}`, {}, 404);
      expect(await callWith(id, 'without', {}), body).toMatchObject({
        ok: false,
        code: 'http_404',
        detail: { a: 'key [secret]' },
      });
    }
    for (const clean of [['P'], ['+'], ['Q'], ['Key'], ['y P']]) {
      for (const body of [APP_KEY, APP_KEY.replaceAll('+', '\\u002B'), punctuation]) {
        expect(await calls(body, clean), `${clean} ${body}`).toMatchObject({
          output: { answer: { a: 'key [secret]' } },
          data: { a: 'key [secret]' },
        });
      }
    }
  });

  // The second pass knows the placeholder and leaves it whole (TIMPVGS10c); the first does not, for a
  // value of ours must win over it as over every text somebody typed.
  it('V01: a typed value of letters of the placeholder, or one reaching over its edge, leaves the value cleaned and tells nothing', async () => {
    const { id } = await makeTitan();
    const said = async (clean: string[]) => {
      const text = `a ${APP_KEY} b [secret] c`;
      const hidden = text.replace(APP_KEY, escapeAll(APP_KEY));
      const seen: unknown[] = [];
      for (const body of [text, hidden]) {
        const read = { maxBytes: 10_000, read: (b: Uint8Array) => readBody(b) };
        reply = () => json(`{"n":"${body}"}`);
        const done = await callWith(id, 'without', { clean, body: read });
        if (!done.ok) throw new Error(done.code);
        // The names are the vendor's words here, so a typed letter can change them.
        const [answer] = Object.values(done.output) as JsonObject[];
        seen.push(...Object.values(answer ?? {}), ...Object.values(done.data as JsonObject));
        reply = () => json(`{"n":"${body}"}`, {}, 404);
        const failed = await callWith(id, 'without', { clean });
        seen.push(...Object.values((failed.ok ? null : failed.detail) ?? {}));
      }
      expect([seen.length, new Set(seen).size], `${clean}`).toEqual([6, 1]);
      return seen[0];
    };
    // Letters of the placeholder, by themselves.
    for (const typed of ['e', 'secret', 't', '[', ']', '[secret]', 'cre', 't]']) {
      expect(await said([typed]), typed).toBe('a [secret] b [secret] c');
    }
    // Over its edge: the typed text goes with the placeholder, and none is taken apart.
    expect(await said(['a ['])).toBe('[secret] b [secret] c');
    expect(await said(['] b', ' c'])).toBe('a [secret] [secret][secret]');
    // Texts that overlap the value itself, right and wrong ones, with letters of the placeholder too.
    for (const guess of ['a P', 'a Q', 'P', 'Q', '9 b', '8 b', APP_KEY.slice(3), 'Planted/B']) {
      for (const clean of [[guess], [guess, 'e', ']']]) {
        expect(await said(clean), `${clean}`).toBe('a [secret] b [secret] c');
      }
    }
  });

  // A call that ends in the gate has a record and no answer: there the two passes are one after the
  // other in `clean` alone.
  it('V01: a typed value that overlaps ours does not cut it in the record of a call that failed on its way', async () => {
    const pathWith = async (clientSecret: string) => {
      const id = await makeOwnToken('client-of-its-own', clientSecret);
      let hops = 0;
      reply = (req) => {
        if (req.path === OWN_TOKEN_PATH) {
          return json({ access_token: 'at-of-the-vendor-j2', expires_in: 3600 });
        }
        hops += 1;
        return { status: 307, headers: { location: `/of/${APP_KEY}/items/${hops}` }, body: '' };
      };
      expect(await call(id, 'of_none')).toMatchObject({ ok: false, code: 'too_many_redirects' });
      expect(hops).toBeGreaterThan(1);
      const rows = await ws.asMigrator(
        'select path from tenant.connector_calls where connection_id = $1::uuid',
        [id],
      );
      return rows.map((row) => row.path);
    };
    for (const typed of ['client-secret-of-its-own', '/P', 'P', '/Q', '.Zz9/', '[', 'e']) {
      const [path] = await pathWith(typed);
      expect(path, typed).toMatch(/\[secret\]/);
      expect(piecesIn(String(path)), typed).toEqual([]);
      if (typed !== 'e') expect(path, typed).toMatch(/^\/of\/\[secret\]\/items\/\d$/);
    }
    // A right guess changes the path as a wrong one does: not at all.
    expect(await pathWith('/P')).toEqual(await pathWith('/Q'));
  });

  it('V01: the size in the record is that of the answer without the value; without values it is as received', async () => {
    const escaped = escapeAll(APP_KEY);
    const said = (t: string) => `{"error":"unknown key ${t}"}`;
    const sizeOf = async (id: string) => {
      const rows = await ws.asMigrator(
        `select response_bytes from tenant.connector_calls
          where connection_id = $1::uuid order by at desc, id desc limit 1`,
        [id],
      );
      return rows[0]?.response_bytes;
    };
    const titanId = await makeTitan({}).then((made) => made.id);
    for (const status of [200, 404]) {
      for (const echo of [APP_KEY, escaped, APP_KEY.replaceAll('+', '\\u002B')]) {
        reply = () => json(said(echo), {}, status);
        for (const id of [titanId, await makeFixed()]) {
          expect(await call(id, 'without'), echo).toMatchObject({ ok: status === 200 });
          expect(await sizeOf(id), echo).toBe(said('[secret]').length);
        }
      }
    }
    // The second pass, of what is the tenant's own, changes no size; nor does any for a connector
    // without values of the platform: the gate's answer counts.
    const { id, client } = await makeTitan();
    reply = () => json(said(client.secret));
    expect(await call(id)).toMatchObject({
      output: { answer: { error: 'unknown key [secret]' } },
    });
    expect(await sizeOf(id)).toBe(said(client.secret).length);
    const plain = defineConnector(typed({ cleanSecrets: () => [APP_KEY] }));
    const plainId = await makeFixed(plain, { token: OWN_TOKEN });
    reply = () => json(said(APP_KEY));
    expect(await call(plainId)).toMatchObject({ ok: false, code: 'secret_unknown' });
    expect(await call(plainId, 'without')).toMatchObject({
      output: { answer: { error: 'unknown key [secret]' } },
    });
    expect(await sizeOf(plainId)).toBe(said(APP_KEY).length);
  });

  it('V01: a read sent once more after a 401: no value of either try shows, the size is without ours, and a client secret that overlaps ours tells nothing', async () => {
    const shown = (...tokens: string[]) => {
      const all = [APP_KEY, escapeAll(APP_KEY), encodeURIComponent(APP_KEY), ...tokens];
      return `{"all":"${[...all, ...tokens.map(escapeAll)].join(' ')}"}`;
    };
    const tokens: string[] = [];
    /** What a tenant with this client can see of the call, sent twice. */
    const seenWith = async (clientSecret: string, status: number) => {
      const id = await makeOwnToken('client-of-its-own', clientSecret);
      let [given, tries] = [0, 0];
      const mine = () => tokens.slice(-given);
      reply = async (req) => {
        if (req.path === OWN_TOKEN_PATH) {
          given += 1;
          // Of one length, whatever the run.
          tokens.push(`at-of-the-vendor-${String(tokens.length).padStart(4, '0')}`);
          return json({ access_token: tokens.at(-1), expires_in: 3600 });
        }
        tries += 1;
        if (tries === 2) return json(shown(...mine()), { 'x-echo': mine().join(' ') }, status);
        await ws.asMigrator(
          `update tenant.integration_oauth set expires_at = now()
            where tenant_id = $1::uuid and connection_id = $2::uuid`,
          [ws.tenantId, id],
        );
        const options = { within: 60, features: ws.features };
        expect(await refreshConnection(ws.db, ws.actor, id, options)).toMatchObject({ ok: true });
        return json(shown(...mine()), {}, 401);
      };
      const { ms: _ms, ...result } = await call(id, 'of_key');
      expect([given, tries]).toEqual([2, 2]);
      const rows = await ws.asMigrator(
        `select to_jsonb(c) - 'id' - 'connection_id' - 'at' - 'duration_ms' as row
           from tenant.connector_calls c where connection_id = $1::uuid`,
        [id],
      );
      return { result, rows };
    };
    const all = Array(7).fill('[secret]').join(' ');
    for (const status of [200, 404]) {
      const expected = await seenWith('client-secret-of-its-own', status);
      expect(expected.result).toMatchObject(
        status === 200 ? { output: { answer: { all } } } : { code: 'http_404', detail: { all } },
      );
      expect(expected.rows).toMatchObject([
        { row: { status, path: '/of/{{secret:appKey}}/items' } },
      ]);
      // The size after the gate, which took out the token of this try, and after the pass for ours.
      const [token = ''] = tokens;
      const escaped = escapeAll(token);
      const counted = `{"all":"${all.slice(0, 3 * 9)}${token} [secret] ${escaped} ${escaped}"}`;
      expect(expected.rows).toMatchObject([{ row: { response_bytes: counted.length } }]);
      expect(piecesIn(JSON.stringify(expected))).toEqual([]);
      for (const guess of ['/P', 'P', 'Planted/A', '.Zz9', `/${APP_KEY}`, '/Q', 'Planted/B']) {
        expect(await seenWith(guess, status), guess).toEqual(expected);
      }
    }
    const texts = JSON.stringify(
      await ws.asMigrator('select * from tenant.connector_calls where tenant_id = $1::uuid', [
        ws.tenantId,
      ]),
    );
    for (const token of tokens) expect(texts).not.toContain(token);
  }, 60_000);

  it('V02: a value that is missing by the time a read was answered 401: it goes out no second time', async () => {
    const id = await makeOwnToken('client-of-its-own', 'client-secret-of-its-own');
    let [given, tries] = [0, 0];
    reply = async (req) => {
      if (req.path === OWN_TOKEN_PATH) {
        given += 1;
        return json({ access_token: `at-of-the-vendor-${given}`, expires_in: 3600 });
      }
      tries += 1;
      await ws.asMigrator(
        `update tenant.integration_oauth set expires_at = now()
          where tenant_id = $1::uuid and connection_id = $2::uuid`,
        [ws.tenantId, id],
      );
      const options = { within: 60, features: ws.features };
      expect(await refreshConnection(ws.db, ws.actor, id, options)).toMatchObject({ ok: true });
      vi.stubEnv(APP_ENV, undefined);
      return json({}, {}, 401);
    };
    expect(await call(id, 'of_key')).toMatchObject({ ok: false, code: 'http_401' });
    expect([given, tries]).toEqual([2, 1]);
  });

  // ---------- V01: the forms of the value ----------

  /** An echo of the value in each form an outside system may write it. */
  const ECHOES: Record<string, (t: string) => string> = {
    plain: (t) => t,
    capitals: (t) => t.toUpperCase(),
    small: (t) => t.toLowerCase(),
    percent: encodeURIComponent,
    'percent, small hex': (t) => smallHex(encodeURIComponent(t)),
    'percent twice': (t) => encodeURIComponent(encodeURIComponent(t)),
    'percent four times': (t) =>
      encodeURIComponent(encodeURIComponent(encodeURIComponent(encodeURIComponent(t)))),
    form: (t) => new URLSearchParams({ v: t }).toString().slice(2),
    'read as a form': (t) => t.replaceAll('+', ' '),
    'read as a form, encoded': (t) => encodeURIComponent(t.replaceAll('+', ' ')),
    'read as a form, encoded twice': (t) =>
      encodeURIComponent(encodeURIComponent(t.replaceAll('+', ' '))),
    'JSON with \\/': (t) => t.replaceAll('/', '\\/'),
    'JSON in JSON': (t) => t.replaceAll('/', '\\\\\\/').replaceAll('+', '\\\\u002B'),
    'JSON, all escaped': escapeAll,
    'JSON, capital hex': (t) => escapeAll(t).replace(/[0-9a-f]{4}/g, (hex) => hex.toUpperCase()),
    'entities, decimal': (t) => t.replace(/[^\w.-]/g, (c) => `&#${c.charCodeAt(0)};`),
    'entities, hex': (t) => t.replace(/[^\w.-]/g, (c) => `&#x${c.charCodeAt(0).toString(16)};`),
    'entities, zeros': (t) => [...t].map((c) => `&#000${c.charCodeAt(0)};`).join(''),
    'entities in JSON': (t) =>
      t.replace(/[^\w.-]/g, (c) => `\\u0026#x${c.charCodeAt(0).toString(16)};`),
    'percent in JSON': (t) => encodeURIComponent(t).replaceAll('%', '\\u0025'),
    mixed: (t) => t.replace('P', '\\u0050').replace('/', '%252f').replaceAll('+', '&#x2B;'),
  };

  it('V01: every form of the value is found, character by character', () => {
    const clean = platformCleaner([APP_KEY]);
    for (const [form, echo] of Object.entries(ECHOES)) {
      expect(clean(`a ${echo(APP_KEY)} b ${echo(APP_KEY)}`), form).toBe('a [secret] b [secret]');
    }
    // The five characters XML names, and those an expression gives a meaning.
    const named = `a&b<c>d"e'f`;
    const xml = named
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&apos;');
    expect(platformCleaner([named])(`${named} ${xml} ${xml.replaceAll('&', '\\u0026')}`)).toBe(
      '[secret] [secret] [secret]',
    );
    const signs = '^$.*+?()[]{}|/-#,:;=@!~%`_';
    for (const echo of [ECHOES.plain, ECHOES.percent, ECHOES['JSON, all escaped']]) {
      expect(platformCleaner([signs])(`a${echo?.(signs)}b`)).toBe('a[secret]b');
    }
    // One character less, or another one, is not the value.
    for (const near of [
      APP_KEY.slice(0, -1),
      APP_KEY.slice(1),
      APP_KEY.replace('/', '_'),
      APP_KEY.replace('.', 'x'),
      APP_KEY.replace('+', '%2C'),
      APP_KEY.replace('4', '5'),
      signs,
    ]) {
      expect(clean(`a ${near} b`), near).toBe(`a ${near} b`);
    }
    expect(platformCleaner([])(APP_KEY)).toBe(APP_KEY);
  });

  it('V01: a value that begins or holds another is found whole', () => {
    const plus = ECHOES['JSON in JSON'] as (t: string) => string;
    for (const other of [APP_KEY.slice(0, 8), APP_KEY.slice(5, 14)]) {
      for (const values of [
        [other, APP_KEY],
        [APP_KEY, other],
      ]) {
        const clean = platformCleaner(values);
        for (const echo of [APP_KEY, APP_KEY.replaceAll('+', '\\u002B'), plus(APP_KEY)]) {
          expect(clean(`key ${echo} id ${other}`), echo).toBe('key [secret] id [secret]');
        }
      }
    }
  });

  it('V01: a value is found behind any number of backslashes, and only the four nearest go with it', () => {
    const value = 'uuB7-Wk3';
    const clean = platformCleaner([value]);
    const entity = '&#x75;uB7-Wk3';
    for (let n = 0; n <= 10; n += 1) {
      const run = '\\'.repeat(n);
      const left = '\\'.repeat(Math.max(0, n - 4));
      expect(clean(`a${run}${value}b`), `${n}`).toBe(`a${left}[secret]b`);
      expect(clean(`a${run}u0075${value.slice(1)}b`), `${n} escaped`).toBe(
        n === 0 ? `au0075${value.slice(1)}b` : `a${left}[secret]b`,
      );
      // An entity and a percent form begin by themselves: the backslashes before one stay.
      expect(clean(`a${run}${entity}b`), `${n} entity`).toBe(`a${run}[secret]b`);
      expect(clean(`a${run}%75${value.slice(1)}b`), `${n} percent`).toBe(`a${run}[secret]b`);
    }
    // One value right behind another.
    expect(clean(`${value}\\${value}${value}`)).toBe('[secret][secret][secret]');
  });

  it('V01: 5 MB made to keep the search busy are cleaned in under a second', () => {
    const repeating = Array.from({ length: 13 }, (_, i) => `uu${'BCDEFGHIJKLMN'[i]}`).join('');
    for (const [value, piece] of [
      [APP_KEY, 'Planted/App+Key-04b.Zz'],
      [APP_KEY, 'Plan'],
      [`u${repeating}`, '\\\\u'],
      [`u${repeating}`, '\\\\\\\\u'],
      [`u${repeating}`, '%75'],
      [`u${repeating}`, '\\u0026'],
      // Forms of the first character of a value that holds what they are made of.
      [`+u20${repeating}`, '%20'],
      [`+u20${repeating}`, ' '],
      [`(28)${repeating}`, '%28'],
    ] as const) {
      const body = piece.repeat(Math.ceil(5_242_880 / piece.length));
      const clean = platformCleaner([value]);
      const started = performance.now();
      const cleaned = clean(body);
      expect(performance.now() - started, piece).toBeLessThan(1_000);
      expect(cleaned === body, piece).toBe(true);
    }
  });

  // After the test of the time: the engine makes slower searches once it has made many.
  it('V01: a form that begins with its own character is found whole at the end of a value too', () => {
    const every = (write: (code: number) => string) => (t: string) =>
      [...t].map((c) => write(c.charCodeAt(0))).join('');
    const lasts: ((t: string) => string)[] = [
      every((code) => `%${code.toString(16)}`),
      every((code) => `%25${code.toString(16)}`),
      every((code) => `&#${code};`),
      every((code) => `\\u0025${code.toString(16)}`),
      every((code) => `\\u0026#x${code.toString(16)};`),
      (t) => t.replaceAll('&', '&amp;'),
      escapeAll,
    ];
    for (const last of '%&uU+;"<0z') {
      const cleanLast = platformCleaner([`Zq7-Wk3${last}`]);
      for (const echo of lasts) {
        const echoed = echo(`Zq7-Wk3${last}`);
        expect(cleanLast(`<${echoed}>`), echoed).toBe('<[secret]>');
      }
    }
  });

  it('V01: no sign a value may have lets a URL change it beyond finding', async () => {
    const id = await makeFixed();
    const signs = Array.from({ length: 0x7e - 0x20 }, (_, i) => String.fromCharCode(0x21 + i));
    const taken: string[] = [];
    for (const sign of signs) {
      const value = `Wxyz${sign}Klmn0pq`;
      vi.stubEnv(APP_ENV, value);
      if (!(await call(id)).ok) continue;
      taken.push(sign);
      const clean = platformCleaner([value]);
      for (const text of [`/of/${value}/items`, `/of/${value}`, `/of?q=${value}&r=1`]) {
        const { pathname, search } = new URL(`https://${FIXED}${text}`);
        // Of a request the record keeps the path alone.
        const cleaned = text.includes('?q=') ? clean(search) : clean(pathname);
        expect(cleaned, text).toContain('[secret]');
        expect(cleaned, text).not.toMatch(/Wxyz|Klmn/);
      }
    }
    expect(signs.filter((sign) => !taken.includes(sign))).toEqual(['#', '%', '&', '?', '\\']);
  });

  // ---------- V02: a missing value, and the connector's own code ----------

  it('V02: a missing or blank value answers oauth_not_configured before the refresh, and nothing is written or sent', async () => {
    const { id } = await makeTitan();
    const plainId = await makeFixed();
    const before = await written();
    for (const none of [undefined, '', '  ', '\n']) {
      vi.stubEnv(APP_ENV, none);
      saw.length = 0;
      for (const connection of [id, plainId]) {
        for (const op of ['items', 'without']) {
          expect(await call(connection, op)).toEqual({
            ok: false,
            code: 'oauth_not_configured',
            ms: expect.any(Number),
            transient: false,
          });
        }
      }
      expect(saw).toEqual([]);
    }
    expect(titans.asked).toEqual([]);
    expect(await written()).toEqual(before);
    expect(await ws.oauthRow(id)).toBeNull();
    // One of two is enough.
    const two = defineConnector(
      fixed({ platformSecrets: { appKey: APP_ENV, second: 'OAUTH_TIMPVHS04B_SECOND' } }),
    );
    const twoId = await makeFixed(two);
    vi.stubEnv(APP_ENV, APP_KEY);
    expect(await call(twoId)).toMatchObject({ ok: false, code: 'oauth_not_configured' });
    expect(titans.asked).toEqual([]);
    vi.stubEnv('OAUTH_TIMPVHS04B_SECOND', 'planted-second-04b');
    expect(await call(twoId)).toMatchObject({ ok: true });
    expect(await call(id)).toMatchObject({ ok: true });
  });

  it('V02: a value in a form that cannot be cleaned is no value, but a token answer is cleaned of it', async () => {
    const { id } = await makeTitan();
    const plainId = await makeFixed();
    const before = await written();
    const refused = [
      ...['abc', 'abcdefg', `abcd${'e'.repeat(197)}`, 'abcd efgh', 'abcd\tefgh', 'abcdéfgh'],
      // Its last character would be cleaned together with a text behind it (`25`, `amp;`).
      ...['abcdefgh%', 'abcdefgh&'],
      ...['abcd\\efgh', `${'0'.repeat(31)}a`, 'abcdefabcd', 'abcdefABCD', 'aaaaabcdef'],
      // The gate would take `abcd` out of an echo by itself.
      'abcd#efgh',
      // Its own first character once more, encoded: a body of `%41` kept the search busy for 19 s.
      ...[`A${'%41'.repeat(65)}Z!Z!`, 'abcd%efgh', 'abcd&efgh', `&${'&amp;'.repeat(39)}Z!Z`],
      // The same as a JSON escape whose backslash is in the answer alone: `\u0041` for 17 s and more.
      ...[`A${'u0041'.repeat(39)}Z!Z!`, `abcd${'abcu0064'.repeat(24)}Z!Z!`, 'abcdU006Defgh'],
      // A URL ends its path at the `?`, and takes a dot segment out with what stands before it.
      ...['abcd?efgh', 'abcdefgh?', 'abcd/../efgh', 'abcd/./efgh', '../abcdefgh', './abcdefgh'],
      ...['abcdefgh/..', 'abcdefgh/.'],
    ];
    expect(refused.map((value) => value.length).slice(0, 3)).toEqual([3, 7, 201]);
    for (const value of refused) {
      vi.stubEnv(APP_ENV, value);
      for (const connection of [id, plainId]) {
        expect(await call(connection), value).toMatchObject({
          ok: false,
          code: 'oauth_not_configured',
          transient: false,
        });
      }
    }
    expect(saw.filter((line) => line.startsWith('build'))).toEqual([]);
    expect(titans.asked).toEqual([]);
    expect(await written()).toEqual(before);
    for (const value of ['abc', 'abcdefg', 'abcdefabcd', 'abcd%efgh', 'abcd/../efgh']) {
      vi.stubEnv(APP_ENV, value);
      expect(cleanScopes(['read', value]), value).toEqual(['read']);
    }
    for (const value of [
      ...['abcdefgh', `abcd${'e'.repeat(196)}`, 'abcxabcyabcz', '~!{}|[]^', 'abcd/..efgh'],
      ...['abcd//efgh', 'abcd../efgh.', '..abcdefgh', '.a/b.c/.de'],
      // No escape of a sign a value may have.
      ...['abcdu00zz', 'abcdu0014', 'abcdu004'],
    ]) {
      vi.stubEnv(APP_ENV, value);
      expect(await call(plainId), value).toMatchObject({ ok: true });
      expect(titans.requests.at(-1)?.headers['st-app-key']).toBe(value);
    }
  });

  it('V02: two values of which one holds the other make no call, for the gate would cut the longer', async () => {
    const second = 'OAUTH_TIMPVHS04B_SECOND';
    const def = defineConnector(fixed({ platformSecrets: { appKey: APP_ENV, second } }));
    const id = await makeFixed(def);
    for (const held of [
      APP_KEY.slice(0, 8),
      APP_KEY.slice(5, 14),
      APP_KEY.slice(-9).toUpperCase(),
    ]) {
      for (const [one, other] of [
        [APP_KEY, held],
        [held, APP_KEY],
      ]) {
        vi.stubEnv(APP_ENV, one);
        vi.stubEnv(second, other);
        expect(await call(id), held).toMatchObject({ ok: false, code: 'oauth_not_configured' });
      }
    }
    expect(titans.asked).toEqual([]);
    vi.stubEnv(APP_ENV, APP_KEY);
    vi.stubEnv(second, `${APP_KEY.slice(0, 8)}-other`);
    reply = () => json(`{"a":"key ${APP_KEY.replaceAll('+', '\\u002B')}"}`);
    expect(await call(id)).toMatchObject({ ok: true, output: { answer: { a: 'key [secret]' } } });
  });

  it('V01: a typed secret a box still holds from before the connector had platform values stays here', async () => {
    const def = defineConnector(typed());
    const right = await makeFixed(def, { token: '/P' });
    const wrong = await makeFixed(def, { token: '/Q' });
    // The next release of the connector asks for no token and has a value of the platform.
    const { secrets, operations, platformSecrets } = fixed();
    const seen: string[][] = [];
    Object.assign(def, {
      secrets,
      operations,
      platformSecrets,
      deriveSecrets: (own: Record<string, string>) => {
        seen.push(Object.keys(own));
        return {};
      },
    });
    reply = () => json({ error: `no route /of/${APP_KEY}/items` });
    const answers = [];
    for (const id of [right, wrong]) answers.push(await call(id, 'in_path'));
    for (const answer of answers) {
      expect(answer).toMatchObject({
        ok: true,
        output: { answer: { error: 'no route /of/[secret]/items' } },
      });
    }
    expect(titans.asked.map((asked) => asked.secretNames)).toEqual([['appKey'], ['appKey']]);
    expect(seen).toEqual([[], []]);
  });

  it("V02: the connector's own code gets neither the value nor its name, at create, at update and at a call", async () => {
    const { id } = await makeTitan({ tenantId: 'one' });
    reply = (req) => json({ echo: req.headers['st-app-key'] });
    expect(await call(id)).toMatchObject({ ok: true });
    // A setting that keeps the secrets, then a secret given again.
    expect((await ws.update(id, { settings: { environment: 'production' } })).status).toBe(200);
    expect((await ws.update(id, { secrets: { clientSecret: 'given-again-04b' } })).status).toBe(
      200,
    );
    for (const what of ['build', 'derive', 'clean', 'read']) {
      expect(
        saw.some((line) => line.startsWith(what)),
        what,
      ).toBe(true);
    }
    expect(saw.join('\n')).not.toContain('appKey');
    expect(foundIn(saw.join('\n'), formsOf('appKey', APP_KEY))).toEqual([]);
  });

  // ---------- V03: definitions ----------

  it('V03: refused definitions', () => {
    const before = connectorTypes().length;
    const no = (platformSecrets: unknown, why: RegExp, over: Partial<ConnectorDef> = {}) =>
      expect(() =>
        defineConnector(
          titan({ platformSecrets: platformSecrets as Record<string, string>, ...over }),
        ),
      ).toThrow(why);
    const one = { appKey: APP_ENV };
    // The tenant types the host, or a part of it.
    const account = { name: 'account', type: 'text', labelKey, required: true } as const;
    for (const oauth of [undefined, `oauth.${VALUES_SITE}`]) {
      const label = { pattern: NAME, suffix: `.my.${VALUES_SITE}`, ...(oauth ? { oauth } : {}) };
      no(one, /platformSecrets goes to a host the tenant names: label/, {
        hosts: { account: { setting: 'account', label } },
        settings: [account],
      });
    }
    no(one, /platformSecrets goes to a host the tenant gives: baseUrl/, {
      hosts: { fromSetting: 'baseUrl' },
      settings: [{ name: 'baseUrl', type: 'url', labelKey, required: true }],
      oauth: undefined,
    });
    // A fixed host that is not written whole: the tenant's data could choose the rest of it.
    for (const host of [`*.cdn.${VALUES_SITE}`, '*', 'example', `API.${VALUES_SITE}`]) {
      for (const list of [[host], [FIXED, host], [host, FIXED]]) {
        no(one, /platformSecrets goes to a fixed host that is no full name: /, {
          hosts: { fixed: list },
          settings: [],
          secrets: [],
          oauth: undefined,
        });
      }
    }
    // Names.
    no({ clientSecret: APP_ENV }, /takes the declared secret clientSecret/);
    for (const name of ['oauthAccessToken', 'oauthRefreshToken', 'oauthClientBasic']) {
      no({ [name]: APP_ENV }, /takes the platform secret oauth/);
    }
    no({ ...one, oauthClientSecret: APP_ENV }, /takes the platform secret oauthClientSecret/);
    for (const name of ['', 'app key', 'app}key', '{appKey', '1key', 'a'.repeat(41)]) {
      no({ [name]: APP_ENV }, /has the invalid name/);
    }
    no(Object.fromEntries([['__proto__', APP_ENV]]), /has the invalid name/);
    // Variables.
    for (const variable of [
      ...['', 'APP_KEY', 'OAUTH_', 'OAUTH_app', 'oauth_APP', ' OAUTH_APP', 'OAUTH_APP\n'],
      ...[`OAUTH_${'A'.repeat(61)}`, 'DATABASE_URL', 7, null, undefined],
    ]) {
      no({ appKey: variable }, /appKey is not OAUTH_\*/);
    }
    // The map itself.
    no({}, /names no value/);
    for (const map of [null, [], [APP_ENV], 'OAUTH_X', 7]) no(map, /is not a map/);
    // The variables of the platform's own client.
    for (const variable of ['OAUTH_TIMPVHS04B_ID', 'OAUTH_TIMPVHS04B_SECRET']) {
      no({ appKey: variable }, /is a variable of the platform's client/, {
        oauth: {
          flow: 'code',
          authorizeUrl: 'https://{oauth}/authorize',
          tokenUrl: 'https://{oauth}/token',
          scopes: [],
          clientIdEnv: 'OAUTH_TIMPVHS04B_ID',
          clientSecretEnv: 'OAUTH_TIMPVHS04B_SECRET',
        },
      });
    }
    // A secret a person types, whatever its name: the gate would look for both in one pass.
    const token = { name: 'token', labelKey };
    const client = ['clientId', 'clientSecret'].map((name) => ({ name, labelKey }));
    const beside = (name: string) =>
      new RegExp(`platformSecrets stands beside the secret ${name}, which a person types$`);
    no(one, beside('token'), {
      hosts: { fixed: [FIXED] },
      settings: [],
      secrets: [token],
      operations: operationsOf('token'),
      oauth: undefined,
    });
    no(one, beside('token'), { secrets: [...client, token] });
    for (const name of ['apiKey', 'password', 'clientid', 'client_secret', 'x']) {
      no(one, beside(name), { secrets: [{ name, labelKey }, ...client] });
    }
    // The names of a client count only for a client of the connection.
    no(one, beside('clientId'), { oauth: undefined });
    no(one, beside('clientSecret'), {
      secrets: client.slice(1),
      oauth: {
        flow: 'code',
        authorizeUrl: 'https://{oauth}/authorize',
        tokenUrl: 'https://{oauth}/token',
        scopes: [],
        clientIdEnv: 'OAUTH_TIMPVHS04B_ID',
        clientSecretEnv: 'OAUTH_TIMPVHS04B_SECRET',
      },
    });
    // The last check: what was refused before is refused with its own words.
    no({}, /names no value/, { secrets: [...client, token] });
    expect(connectorTypes()).toHaveLength(before);
  });

  it('V03: accepted with fixed hosts and with choices, beside either client or none', () => {
    const platform: ConnectorOAuth = {
      flow: 'code',
      authorizeUrl: 'https://{oauth}/authorize',
      tokenUrl: 'https://{oauth}/token',
      scopes: [],
      clientIdEnv: 'OAUTH_TIMPVHS04B_ID',
      clientSecretEnv: 'OAUTH_TIMPVHS04B_SECRET',
    };
    for (const def of [
      titan(),
      titan({ oauth: platform, secrets: [] }),
      titan({ oauth: undefined, secrets: [] }),
      fixed({ platformSecrets: { appKey: `OAUTH_${'A'.repeat(60)}`, app_id2: APP_ENV } }),
      fixed({ hosts: { fixed: [FIXED, `files.${VALUES_SITE}`] } }),
      // Without a value of the platform a connector keeps its wildcard.
      fixed({ hosts: { fixed: [FIXED, `*.cdn.${VALUES_SITE}`] }, platformSecrets: undefined }),
    ]) {
      expect(defineConnector(def)).toBe(def);
    }
  });

  // ---------- V04 and V05: a tenant names none ----------

  /** Texts that hold a placeholder, or a part of one that another text could make whole. */
  const NAMING = [
    PLACEHOLDER,
    `x ${PLACEHOLDER} y`,
    '{{',
    'a{{b',
    '{secret:',
    '{secret:appKey}}',
    '{{secret:oauthAccessToken}}',
    '{{secret:other}}',
    '{{{secret:appKey}}}',
    // The URL parser drops tabs and line ends.
    '{\t{sec\nret:appKey}}',
    '{sec\r\nret:appKey}}',
    '{\t{sec\tret:appKey}}',
  ];
  /** The same in a member's name and deep inside. */
  const nested = (t: string): JsonObject[] => [
    { deep: [{ er: ['ok', { x: t }] }] },
    { [t]: 'ok' },
    { list: [[{ [`a${t}`]: null }]] },
  ];
  /** Texts that name nothing. */
  const HARMLESS = [
    '}}',
    '{"a":{"b":1}}',
    '{',
    '}',
    '{ {',
    'secret:appKey',
    '[{"a":[{}]}]',
    '%7B%7B',
  ];

  it('V04: a setting that could name one is refused at create and at update, at its own path', async () => {
    const { id } = await makeTitan({ tenantId: 'one' });
    const before = await readConnection(ws.db, id);
    const refusal = (path: string) => ({
      status: 422,
      issues: [{ path, code: 'invalid_setting' }],
    });
    const settingsOf = (more: JsonObject) => ({ environment: 'production', ...more });
    const secrets = { clientId: 'client-04b', clientSecret: 'client-secret-04b' };
    const create = async (settings: JsonObject) => {
      made += 1;
      const input = { id: crypto.randomUUID(), key: `t_${made}`, name: 'Account', secrets };
      const { status, data } = await ws.call<Refusal>('connections.create', {
        ...input,
        connector: titanDef.key,
        settings,
      });
      return { status, issues: data?.data?.issues ?? [] };
    };
    const update = async (settings: JsonObject) => {
      const { status, issues } = await ws.update(id, { settings });
      return { status, issues };
    };
    for (const t of NAMING) {
      const typed = settingsOf({ tenantId: t });
      expect(await create(typed), t).toEqual(refusal('settings.tenantId'));
      expect(await update(typed), t).toEqual(refusal('settings.tenantId'));
      for (const extra of nested(t)) {
        const at = JSON.stringify(extra);
        expect(await create(settingsOf({ extra })), at).toEqual(refusal('settings.extra'));
        expect(await update(settingsOf({ extra })), at).toEqual(refusal('settings.extra'));
      }
      // The choice, and a name that is no setting: one issue each, as before.
      expect(await create({ environment: t }), t).toEqual(refusal('settings.environment'));
      expect(await create(settingsOf({ [t]: 'x' })), t).toEqual(refusal(`settings.${t}`));
    }
    // Two settings, each with a half.
    expect(await create(settingsOf({ tenantId: '{{sec', extra: 'ret:appKey}}' }))).toEqual(
      refusal('settings.tenantId'),
    );
    expect(await readConnection(ws.db, id)).toEqual(before);
    for (const t of HARMLESS) {
      expect(await update(settingsOf({ tenantId: t, extra: { [t]: [t] } })), t).toEqual({
        status: 200,
        issues: [],
      });
    }
    expect(titans.asked).toEqual([]);
  }, 60_000);

  it('V04: a setting changed only in the database is refused at the call, before the refresh and before build', async () => {
    const { id } = await makeTitan();
    saw.length = 0;
    const before = await written();
    for (const t of NAMING) {
      for (const settings of [
        { tenantId: t },
        ...nested(t).map((extra) => ({ extra })),
        { [t]: 1 },
      ] as JsonObject[]) {
        await ws.changeRow(id, { settings: { environment: 'production', ...settings } });
        expect(await call(id), JSON.stringify(settings)).toMatchObject({
          ok: false,
          code: 'invalid_input',
          transient: false,
        });
      }
      // The setting that names the account: the check of the host answers first.
      await ws.changeRow(id, { settings: { environment: t } });
      expect(await call(id), t).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    }
    expect(saw).toEqual([]);
    expect(titans.asked).toEqual([]);
    expect(await written()).toEqual(before);
    // Another change of the row alone is not this rule's: the box does not open for it.
    await ws.changeRow(id, { settings: { environment: 'production', tenantId: '}}' } });
    expect(await call(id)).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    await ws.changeRow(id, { settings: { environment: 'production' } });
    expect(await call(id)).toMatchObject({ ok: true });
  }, 60_000);

  it('V04: a setting changed in the database while the token is fetched: no token is stored and nothing goes to the API', async () => {
    const { id } = await makeTitan();
    saw.length = 0;
    const held = titans.hold();
    const running = call(id);
    await held.reached;
    await ws.changeRow(id, { settings: { environment: 'production', tenantId: PLACEHOLDER } });
    held.release();
    // The box is sealed for the settings too, so the store of the token refuses first.
    expect(await running).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    expect(saw).toEqual([]);
    expect(titans.seen.map((r) => r.path)).toEqual(['/token']);
  });

  it('V05: an input that could name one is refused before the refresh and before build', async () => {
    reply = (req) =>
      json({ note: reversed(req.headers['x-note'] ?? ''), path: reversed(req.path) });
    const { id } = await makeTitan();
    saw.length = 0;
    const before = await written();
    for (const t of NAMING) {
      const inputs: JsonObject[] = [{ text: t }, { [t]: 'x' }, { text: ['a', t] }, ...nested(t)];
      for (const input of inputs) {
        for (const op of ['copy', 'parsed', 'items']) {
          expect(await call(id, op, input), `${op} ${JSON.stringify(input)}`).toMatchObject({
            ok: false,
            code: 'invalid_input',
            transient: false,
          });
        }
      }
    }
    expect(saw).toEqual([]);
    expect(titans.asked).toEqual([]);
    expect(await written()).toEqual(before);
  });

  it('V05: cut in two at any place, and joined by the operation with nothing between', async () => {
    const { id } = await makeTitan();
    for (const whole of [PLACEHOLDER, `/${PLACEHOLDER}/`, '{{secret:oauthAccessToken}}']) {
      const start = whole.indexOf('{{');
      const end = whole.indexOf('}}') + 2;
      for (let at = start + 1; at < end; at += 1) {
        const input = { a: whole.slice(0, at), b: whole.slice(at) };
        expect(await call(id, 'joined', input), JSON.stringify(input)).toMatchObject({
          ok: false,
          code: 'invalid_input',
        });
      }
    }
    expect(titans.asked).toEqual([]);
    // The two halves are looked at apart: `{` at the end of one and `{` at the start of the next.
    expect(await call(id, 'copy', { text: 'ok', list: ['{', '{'] })).toMatchObject({ ok: true });
  });

  it('V05: a % and at most one hex digit straight before a placeholder is refused, for the vendor would read into the value', async () => {
    const before = (at: string, t: unknown) => ({ url: `${at}/copy/${text(t)}${PLACEHOLDER}` });
    const beside = (at: string, t: unknown) => ({ url: `${at}/copy?q=${text(t)}${PLACEHOLDER}` });
    const operations = [
      operation('path', null, (at, { text: t }) => before(at, t)),
      operation('query', null, (at, { text: t }) => beside(at, t)),
    ];
    const id = await makeFixed(defineConnector(fixed({ operations })));
    const refused = { ok: false, code: 'invalid_input', transient: false };
    vi.stubEnv(APP_ENV, '50f3a9c1d2e4b6a7988f');
    const rows = await written();
    for (const op of ['path', 'query']) {
      for (const typedText of ['%', '%5', '%f', '%F', 'a%', '%25%4', '%\t', '%\n5', '5%\r\n']) {
        expect(await call(id, op, { text: typedText }), `${op} ${typedText}`).toMatchObject(
          refused,
        );
      }
    }
    expect(titans.asked).toEqual([]);
    expect(await written()).toEqual(rows);
    // Positive controls: two digits are a character of their own, and other texts are none.
    for (const typedText of ['', '5', '%25', '%2f', '%g', 'a-']) {
      expect(await call(id, 'path', { text: typedText }), typedText).toMatchObject({ ok: true });
    }
    // A connector without values of the platform is asked nothing.
    const own = defineConnector(
      typed({
        operations: [
          operation('path', null, (at, { text: t }) => ({
            url: `${at}/copy/${text(t)}{{secret:token}}`,
          })),
        ],
      }),
    );
    const ownId = await makeFixed(own, { token: OWN_TOKEN });
    expect(await call(ownId, 'path', { text: '%5' })).toMatchObject({ ok: true });
  });

  it('V05: a .. in a path that holds a placeholder is refused, for it takes a part of a value with a slash', async () => {
    const operations = [
      operation('after', null, (at, { text: t }) => ({
        url: `${at}/of/${PLACEHOLDER}/${text(t)}`,
      })),
      operation('straight', null, (at, { text: t }) => ({
        url: `${at}/of/${PLACEHOLDER}${text(t)}`,
      })),
      operation('query', null, (at, { text: t }) => ({
        url: `${at}/of/${PLACEHOLDER}?q=/${text(t)}/`,
      })),
      operation('none', null, (at, { text: t }) => ({
        url: `${at}/of/${text(t)}`,
        headers: appKey,
      })),
    ];
    const id = await makeFixed(defineConnector(fixed({ operations })));
    reply = (req) => json({ error: `no route ${req.path}` }, {}, 404);
    const dots = [
      '..',
      '.',
      '../x',
      './x',
      'x/../../y',
      '%2e%2E',
      '.%2e/',
      '..\\x',
      '.\t.',
      // The URL parser drops spaces and control characters at the end of a URL.
      '.. ',
      '.\u0001',
      'x/%2e%2e \u0000\u001f ',
      '..\t ',
      '..?q=1',
      '..#x',
    ];
    for (const typedText of dots) {
      // An encoder leaves the dots as they are.
      expect(await call(id, 'after', { text: typedText }), typedText).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    // Straight after the placeholder: a value may end with a slash.
    vi.stubEnv(APP_ENV, 'abcdefg/hijk/');
    for (const typedText of ['..', '.', '../x', '%2e. ']) {
      expect(await call(id, 'straight', { text: typedText }), typedText).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    vi.stubEnv(APP_ENV, APP_KEY);
    expect(titans.asked).toEqual([]);
    // Positive controls: dots that are no such part, or not in the path of a placeholder.
    for (const [op, typedText] of [
      ...['...', 'a..b', '..a', '.a', 'a.', '%2e%2e%2e', 'a. ', ' '].map(
        (t) => ['after', t] as const,
      ),
      ...['..a', '-..', ''].map((t) => ['straight', t] as const),
      ...['..', '.'].map((t) => ['query', t] as const),
      ...['..', 'x/../y'].map((t) => ['none', t] as const),
    ]) {
      const result = await call(id, op, { text: typedText });
      expect(result, `${op} ${typedText}`).toMatchObject({ code: 'http_404' });
      expect(piecesIn(JSON.stringify(result))).toEqual([]);
    }
  });

  it("V05: a vendor's cursor that is JSON text ending in }} arrives unchanged", async () => {
    const { id } = await makeTitan();
    const plainId = await makeFixed();
    for (const cursor of ['{"a":{"b":1}}', '{"after":{"id":{"n":[1,{"x":2}]}}}', '}}', 'plain==']) {
      for (const connection of [id, plainId]) {
        expect(await call(connection, 'page', { cursor }), cursor).toMatchObject({ ok: true });
        const last = titans.requests.at(-1);
        expect(last?.headers['x-cursor']).toBe(cursor);
        expect(last?.query).toEqual({ cursor });
      }
    }
    expect(await call(id, 'page', { cursor: '{"a":"{{x"}' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
  });

  it('V05: an input as deep as JSON gets, and one with members that are undefined, are looked at whole', async () => {
    const id = await makeFixed();
    let deep: JsonObject = { x: PLACEHOLDER };
    for (let n = 0; n < 50_000; n += 1) deep = { d: deep };
    expect(await call(id, 'items', { deep })).toMatchObject({ ok: false, code: 'invalid_input' });
    const gap = { text: PLACEHOLDER, list: [undefined], last: undefined } as unknown as JsonObject;
    expect(await call(id, 'copy', gap)).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(titans.asked).toEqual([]);
  });

  it("V05: a tenant's own secret with a placeholder in it goes out as that text", async () => {
    const hopping = (rest: (req: RecordedRequest) => TestReply) => (req: RecordedRequest) =>
      req.path === '/hop'
        ? { status: 307, headers: { location: `/next?q=${PLACEHOLDER}` }, body: '' }
        : rest(req);
    // An access token the vendor gives.
    reply = hopping((req) =>
      req.path === OWN_TOKEN_PATH
        ? json({ access_token: PLACEHOLDER, expires_in: 3600 })
        : json({ auth: reversed(req.headers.authorization ?? '') }),
    );
    const givenId = await makeOwnToken('client-04c', 'client-secret-04c');
    expect(await call(givenId, 'without')).toMatchObject({ ok: true });
    expect(await call(givenId, 'hop_without')).toMatchObject({ ok: true });
    expect(titans.requests.slice(1).map((r) => r.headers.authorization)).toEqual(
      Array(3).fill(`Bearer ${PLACEHOLDER}`),
    );
    expect(titans.seen.flatMap((r) => r.secrets)).toEqual([]);

    // A token the person types, where no value of the platform is.
    titans.reset();
    titans.watch('appKey', APP_KEY);
    const typedDef = defineConnector(typed());
    const typedId = await makeFixed(typedDef, { token: PLACEHOLDER });
    expect(await call(typedId, 'without')).toMatchObject({ ok: true });
    expect(await call(typedId, 'hop_without')).toMatchObject({ ok: true });
    expect(titans.requests.map((r) => r.headers.authorization)).toEqual(
      Array(3).fill(`Bearer ${PLACEHOLDER}`),
    );
    expect(titans.seen.flatMap((r) => r.secrets)).toEqual([]);

    // The client secret: the vendor reads it out of the Basic header.
    // Last here, for the vendor finds this client's secret in what the others send.
    titans.reset();
    titans.watch('appKey', APP_KEY);
    const client = titans.addClient('customer-placeholder', PLACEHOLDER);
    const id = await ws.create({
      connector: titanDef.key,
      settings: { environment: 'production' },
      secrets: { clientId: client.id, clientSecret: client.secret },
    });
    expect(await call(id, 'without')).toMatchObject({ ok: true });
    const basic = titans.requests[0]?.headers.authorization?.replace('Basic ', '') ?? '';
    const pair = Buffer.from(basic, 'base64').toString('utf8');
    expect(new URLSearchParams(`v=${pair.split(':')[1]}`).get('v')).toBe(PLACEHOLDER);
    expect(titans.seen.map((r) => [r.path, r.secrets])).toEqual([
      ['/token', ['clientSecret']],
      ['/items', ['accessToken']],
    ]);
  });

  // ---------- V06: every other connector ----------

  it('V06: without platform values a placeholder in a setting or an input is what it was: the own secret', async () => {
    const plain = defineConnector(typed());
    vi.stubEnv(APP_ENV, undefined);
    titans.watch('own', OWN_TOKEN);
    reply = (req) => json({ note: reversed(req.headers['x-note'] ?? '') });
    const own = '{{secret:token}}';
    const settings = { tenantId: own, extra: { [own]: ['{{', '{secret:'] } };
    expect(settingIssues(plain, settings)).toEqual([]);
    const id = await ws.create({ connector: plain.key, settings, secrets: { token: OWN_TOKEN } });
    // The gate fills it, and the echo in reverse is not cleaned: the reason for V04 and V05.
    expect(await call(id, 'copy', { text: own })).toMatchObject({
      ok: true,
      output: { answer: { note: reversed(OWN_TOKEN) } },
    });
    expect(await call(id, 'joined', { a: '{{sec', b: 'ret:token}}' })).toMatchObject({ ok: true });
    expect(titans.requests.map((r) => r.headers['x-note'])).toEqual([OWN_TOKEN, OWN_TOKEN]);
    expect(titans.asked.map((r) => r.secretNames)).toEqual([['token'], ['token']]);
    // One nobody has is still the gate's to refuse, and recorded.
    expect(await call(id, 'copy', { text: PLACEHOLDER })).toMatchObject({
      ok: false,
      code: 'secret_unknown',
    });
    expect((await callRows(id)).map((r) => r.error_code)).toEqual([null, null, 'secret_unknown']);
  });

  // ---------- the scopes of a token answer ----------

  const cleanScopes = (
    scopes: string[],
    over: Partial<OAuthTokens> & { secret?: string; sent?: string } = {},
    def = titanDef,
  ) => {
    const { secret = 'client-secret-04b', sent, ...tokens } = over;
    const answer = cleanTokenAnswer(
      def,
      { ok: true, tokens: { accessToken: 'access-token-04b', expiresAt: null, scopes, ...tokens } },
      {
        client: { id: 'client-04b', secret },
        refreshToken: sent ?? 'sent-refresh-04b'.repeat(500),
      },
    );
    return answer.ok ? answer.tokens.scopes : [];
  };

  it('K13: a secret is found character by character, whatever stands before it', () => {
    const percent = encodeURIComponent;
    const small = (t: string) => t.replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase());
    const form = (t: string) => new URLSearchParams({ v: t }).toString().slice(2);
    const all = (t: string) =>
      [...Buffer.from(t)].map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
    // Each begins with two hex digits or holds what the encoders write differently.
    for (const secret of [
      'ab~cd/efgh',
      'c0!de/XY12',
      'ab/cd=efgh',
      "ab~c/d(1)'*",
      'ab%25cd%/x',
      'éa/ü~bcdef',
    ]) {
      const texts = [
        percent,
        form,
        all,
        (t: string) => small(percent(t)),
        (t: string) => percent(percent(t)),
      ];
      for (const encode of texts) {
        for (const before of ['', 'x', '100%', '%', '%2', '%25', 'a%2f']) {
          const scope = `${before}${encode(secret)}`;
          expect(cleanScopes(['read', scope, `${scope}/y`], { secret }), scope).toEqual(['read']);
        }
      }
    }
    expect(cleanScopes(['100%ab%2Fcd%3defgh'], { secret: 'ab/cd=efgh' })).toEqual([]);
    // One character less or another one is not the value.
    const near = ['100%ab~cd%2Fefg', 'ab~cd%2eefgh', 'ab~cd%2', 'b~cd/efgh', '%', '%2', '%zz'];
    expect(cleanScopes(near, { secret: 'ab~cd/efgh' })).toEqual(near);
    // A space, however it is written; a `+` of the value beside it.
    for (const scope of ['100%ab%20c1234', 'x+ab+c1234', 'ab+%20c1234', 'ab%2520c1234']) {
      expect(cleanScopes(['read', scope], { secret: 'ab c1234' }), scope).toEqual([]);
    }
    expect(cleanScopes(['read', 'a+b+c12345'], { secret: 'a+b c12345' })).toEqual([]);
    // The `+` that stands for the space may be encoded itself.
    for (const scope of ['ab%2Bc1234', 'ab%2bc1234', 'ab%252Bc1234', 'x%2B%2Bab%2B+c1234']) {
      expect(cleanScopes(['read', scope], { secret: 'ab c1234' }), scope).toEqual([]);
    }
    expect(cleanScopes(['read', 'ab%2Cc1234'], { secret: 'ab c1234' })).toHaveLength(2);
    // Encoded three times over, a letter too.
    expect(cleanScopes(['read', '%2525411b2c3d4'], { secret: 'A1b2c3d4' })).toEqual(['read']);
    // 7 characters count as a whole scope only, 8 also inside one.
    const secret = 'abc/ef7';
    const seven = [
      ...[secret, percent(secret), `+${secret}`, `${secret}+`, `${secret}%20`],
      ...[`x-${secret}`, `${secret}x`],
    ];
    expect(cleanScopes(seven, { secret })).toEqual([`x-${secret}`, `${secret}x`]);
    expect(cleanScopes([`x-${secret}8`, 'read'], { secret: `${secret}8` })).toEqual(['read']);
  });

  it('K13: the largest answer, 2,048 scopes beside long tokens outside ASCII, is cleaned in under 200 ms', () => {
    const long = '\u00e9'.repeat(8_000);
    const spaced = ` ${'y'.repeat(100)}`;
    const took = (run: () => void) => {
      const started = performance.now();
      run();
      return performance.now() - started;
    };
    for (const [scope, end] of [
      ['a', ''],
      ['a', spaced],
      ['%', ''],
    ] as const) {
      const scopes = Array.from({ length: 2_048 }, () => scope);
      const tokens = {
        accessToken: `${long}${end}`,
        refreshToken: `${long}1${end}`,
        secret: `${'\u00e9'.repeat(4_000)}${end}`,
      };
      let kept: string[] = [];
      expect(took(() => (kept = cleanScopes(scopes, tokens)))).toBeLessThan(200);
      expect(kept).toEqual(scopes);
    }
  });

  it("K13: a client secret joined to the platform's value tells nothing: that scope goes first", () => {
    const scopes = ['read', APP_KEY, 'write'];
    for (const secret of [
      'read P',
      'read Q',
      '9 write',
      '8 write',
      'd Planted/App',
      'd Planted/Bpp',
    ]) {
      expect(cleanScopes(scopes, { secret }), secret).toEqual(['read', 'write']);
    }
    // What is left is looked at joined anew.
    expect(cleanScopes(scopes, { secret: 'read write' })).toEqual([]);
  });

  it('K13: scopes and tokens made to keep the search busy end it in under 200 ms, without scopes', () => {
    const second = 'OAUTH_TIMPVHS04B_SECOND';
    const two = titan({ platformSecrets: { appKey: APP_ENV, second } });
    const ends = ['b', 'c', 'd', 'e', 'f', 'g'];
    const long = (text: string, times: number) => ends.map((end) => text.repeat(times) + end);
    for (const [scope, values] of [
      ['a'.repeat(4096), long('a', 2047).slice(0, 3)],
      ['a'.repeat(4096), long('a', 2047)],
      ['+a'.repeat(2048), long('a ', 1023)],
      ['%25'.repeat(1365), long('%', 682)],
    ] as const) {
      const [secret, accessToken, refreshToken, sent, ...ours] = values;
      vi.stubEnv(APP_ENV, ours[0] ?? APP_KEY);
      vi.stubEnv(second, ours[1] ?? 'planted-second-04b');
      const started = performance.now();
      const kept = cleanScopes(['read', scope], { secret, accessToken, refreshToken, sent }, two);
      expect(performance.now() - started).toBeLessThan(200);
      // `read` too, which was looked at before the steps were used up.
      expect(kept).toEqual([]);
    }
  });

  it("K13: the steps a client secret takes are not counted with those of the platform's value", () => {
    // A scope the customer named, with a guess of the value in it, and a secret it chose.
    const scopes = (guess: string, pad: number) => [
      'read',
      `${'~'.repeat(2600)}${'!'.repeat(pad)}${guess.repeat(700)}`,
    ];
    const kept = (guess: string, n: number, pad: number) =>
      cleanScopes(scopes(guess, pad), { secret: `${'~'.repeat(n)}x` });
    // The longest secret, then the longest pad, with which the other values stay under the line.
    const last = (from: number, to: number, fits: (at: number) => boolean) => {
      let [low, high] = [from, to];
      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (fits(middle)) low = middle;
        else high = middle;
      }
      expect([low > from, high < to]).toEqual([true, true]);
      return low;
    };
    const n = last(300, 600, (at) => kept('#', at, 0).length > 0);
    const pad = last(0, 700, (at) => kept('#', n, at).length > 0);
    for (const guess of ['P', '#', 'Q']) {
      expect(kept(guess, n, pad), guess).toEqual(scopes(guess, pad));
      expect(kept(guess, n, pad + 1), guess).toEqual([]);
    }
  });

  /** The answer to a refresh as both functions read it, the way the refresh calls them. */
  const readRefresh = (
    answer: JsonObject,
    { secret = 'client-secret-04b', sent = 'sent-refresh-04b' } = {},
    def = titanDef,
    defaultLifetimeSeconds?: number,
  ) => {
    const body = new Uint8Array(Buffer.from(JSON.stringify(answer)));
    const call = { method: 'POST', host: FIXED, path: '/token' } as const;
    const read = readTokenAnswer(
      { status: 200, headers: {}, body, ms: 1, call } as Parameters<typeof readTokenAnswer>[0],
      new Date(),
      ['held'],
      undefined,
      {
        sent: [secret, sent],
        platform: [process.env[APP_ENV] ?? ''],
        refresh: true,
        ...(defaultLifetimeSeconds === undefined ? {} : { defaultLifetimeSeconds }),
      },
    );
    const client = { id: 'client-04b', secret };
    return cleanTokenAnswer(def, read, { client, refreshToken: sent });
  };
  const scopesRead = (...given: Parameters<typeof readRefresh>) => {
    const answer = readRefresh(...given);
    return answer.ok ? answer.tokens.scopes : answer.code;
  };

  it('K13: the scopes of a refresh are cleaned before the list is cut, so no secret is cut in two there', () => {
    const access_token = 'access-token-04b';
    const many = (n: number) => Array.from({ length: n }, (_, i) => `scope.${i}`);
    // Its first part would be the hundredth scope, its second the one that is cut away.
    const scope = [...many(99), 'my', 'secret1', 'last'].join(' ');
    expect(scopesRead({ access_token, scope }, { secret: 'my secret1' })).toEqual([]);
    expect(scopesRead({ access_token, scope })).toEqual([...many(99), 'my']);
    // The same at the end of the 4,096 characters.
    const long = [`${'x'.repeat(4_090)}`, 'my', 'secret1'].join(' ');
    expect(scopesRead({ access_token, scope: long }, { secret: 'my secret1' })).toEqual([]);
    expect(scopesRead({ access_token, scope: long })).toHaveLength(2);
    // What repeats a secret takes no place of the hundred.
    const repeated = [access_token, `x-${access_token}`, ...many(120)].join(' ');
    expect(scopesRead({ access_token, scope: repeated })).toEqual(many(100));
  });

  it('K13: a refresh with the largest answer, made to keep the search busy, ends it in under 200 ms', () => {
    // Once the steps are used up no scope stays. A search that ends finds nothing, and a scope this
    // long is one nobody can read: those held stay.
    for (const [scope, token, expected] of [
      ['a'.repeat(45_000), `${'a'.repeat(9_000)}b`, []],
      [Array(400).fill('a'.repeat(100)).join(' '), `${'a'.repeat(90)}b`, []],
      ['a'.repeat(45_000), `b${'a'.repeat(9_000)}`, ['held']],
      ['%25'.repeat(15_000), `${'%'.repeat(9_000)}b`, []],
      ['+a'.repeat(22_000), `${'a '.repeat(4_500)}b`, []],
    ] as const) {
      const answer = { access_token: token, refresh_token: `${token}c`, scope };
      const started = performance.now();
      const scopes = scopesRead(answer, { secret: `${token}d`, sent: `${token}e` });
      expect(performance.now() - started).toBeLessThan(200);
      expect(scopes).toEqual(expected);
    }
  });

  it("K13: in the answer to a refresh too a client secret joined to the platform's value tells nothing", async () => {
    const scope = `read ${APP_KEY} write`;
    for (const secret of ['read P', 'read Q', 'read Planted/', 'read Planted?', '9 write']) {
      const answer = { access_token: 'access-token-04b', scope };
      expect(scopesRead(answer, { secret }), secret).toEqual(['read', 'write']);
      reply = () => json({ access_token: 'access-token-04b', expires_in: 3600, scope });
      const id = await makeOwnToken('client-of-its-own', secret);
      const options = { within: 60, features: ws.features };
      expect(await refreshConnection(ws.db, ws.actor, id, options)).toMatchObject({ ok: true });
      expect((await ws.oauthRow(id))?.scopes, secret).toEqual(['read', 'write']);
    }
  });

  it('K13: a scope and a lifetime nobody can read cost a refresh neither its tokens nor the scopes held', () => {
    for (const scope of [42, 'a"b', 'x'.repeat(5_000)]) {
      const answer = { access_token: 'at-04b-long', refresh_token: 'rt-04b-long', scope };
      expect(readRefresh({ ...answer, expires_in: 0 }, {}, titanDef, 900)).toMatchObject({
        ok: true,
        tokens: { accessToken: 'at-04b-long', refreshToken: 'rt-04b-long', scopes: ['held'] },
      });
    }
    // Without a default of the connector it is the platform's hour, never the loss of the token.
    expect(readRefresh({ access_token: 'at-04b-long', expires_in: 0 })).toMatchObject({
      ok: true,
      tokens: { accessToken: 'at-04b-long', scopes: ['held'] },
    });
    const read = readRefresh({ access_token: 'at-04b-long', expires_in: 0 });
    const ends = (read.ok && read.tokens.expiresAt?.getTime()) || 0;
    expect(Math.abs(ends - Date.now() - 3_600_000)).toBeLessThan(60_000);
  });
});
