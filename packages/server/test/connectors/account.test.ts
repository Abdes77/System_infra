// Account hosts, the third form of `ConnectorDef.hosts` (docs/design/part-40-sources.md 6.1): the
// cases H01 to H21 of `account-cases.ts` but for H14 (`../isolation/account-hosts.test.ts`) and the
// staff half of H18 (`packages/server-admin/test/connector-types/account-hosts.test.ts`).
//
// Two kinds of definitions. The registered ones have patterns `defineConnector` accepts, and are
// called through the real gate at a fake vendor. The `wide` ones are never registered: their pattern
// lets every name through, so what refuses a name there is the check of the finished host alone.
import type { JsonObject } from '@erp/config';
import type { EgressRequest } from '@erp/egress';
import { createTestEgress, type TestReply } from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type AccountHosts,
  accountHosts,
  type ConnectorDef,
  ConnectorInputError,
  type ConnectorOperation,
  callConnector,
  connectorTypes,
  defineConnector,
  hostOf,
  policyFor,
  readConnection,
  settingIssues,
  shownHosts,
} from '../../src/connectors/index.ts';
import {
  type AccountVendor,
  type AccountWorkspace,
  accountWorkspace,
  GOOD_NAMES,
  HOSTILE_NAMES,
  type HostileName,
  settingsFrom,
  startAccountVendor,
} from './account-support.ts';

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
    const region = defineConnector(
      accountDef({
        setting: 'region',
        choices: { api: { api: own, oauth: good }, oauth: { api: good, oauth: own } },
      }),
    );
    const typed = defineConnector(
      accountDef({ setting: 'account', label: { pattern: NAME, suffix: own.slice(dot) } }),
    );
    const refused = (path: string) => ({
      status: 422,
      issues: [{ path, code: 'host', message: 'self_host' }],
    });
    expect(await tryCreate(region, { region: 'api' })).toEqual(refused('settings.region'));
    expect(await tryCreate(region, { region: 'oauth' })).toEqual(refused('settings.region'));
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
