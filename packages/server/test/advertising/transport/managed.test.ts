// Accounts under our manager and `sendManager` (autobuild/SPEC.md Q41.420, step TADHS15). One
// credential reaches the account of every tenant, so the tests have two tenants under one manager on
// every platform: what one of them asks for the other's account must never leave. The database, the
// gate and the sockets are real; only the platform is ours, and it counts what reaches it.
import { createHmac, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { commitChange, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withManagerRows } from '../../../../db/test/ads-managers-lock.ts';
import { insertSql } from '../../../../db/test/contract/support.ts';
import { tenantRows } from '../../../../db/test/tenant-rows.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  type AccountRef,
  managerOf,
  noteRate,
  registerPlatformStop,
  type SendAnswer,
  type SendInput,
  sendDiscovery,
  sendManager,
  sendWire,
  setFakeWire,
} from '../../../src/advertising/transport/index.ts';
import type { ManagerInput } from '../../../src/advertising/transport/managed.ts';
import { managerFailureCursor } from '../../../src/advertising/transport/managers.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import { secretForms } from '../../../src/advertising/transport/secrets.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { attackCase } from '../attacks/cases.ts';
import { foreignId, RAISING, REDUCING, SAMPLES, type Sample } from './requests.ts';
import {
  type AdsTenant,
  adsTenant,
  alarmsOf,
  basicOf,
  discoveryFor,
  inputFor,
  MANAGERS,
  managedRow,
  mark,
  PLATFORMS,
  type Platforms,
  putManager,
  READS,
  REFRESHABLE,
  reply,
  rowOf,
  STAGE_NAMES,
  type StagedTenants,
  sampleInput,
  signIn,
  stagedTenants,
  startPlatforms,
  stubAds,
  stubManagerKey,
  WITHOUT_FEATURES,
} from './support.ts';

const MINUTE = 60_000;

let world: Platforms;
let a: AdsTenant;
let b: AdsTenant;
let app: ReturnType<typeof stubAds>;
let log: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  world = await startPlatforms();
  a = await adsTenant();
  b = await adsTenant();
}, 60_000);

/** Empties the table and forgets a failure that would hold the next case. */
const clearManagers = () =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.ads_managers');
    await c.query('delete from platform.job_cursors where name = any($1::text[])', [
      PLATFORMS.map(managerFailureCursor),
    ]);
  });

beforeEach(() => {
  world.reset();
  app = stubAds();
  stubManagerKey();
  setEgressForTests(world.gate());
  setPaceScopeForTests(`${newId()}:`);
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  registerPlatformStop(null);
  setFakeWire(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  setPaceScopeForTests(null);
  vi.unstubAllEnvs();
  await world?.close();
});

const refused = (reason: string, retryAfterMs: number | null = null) => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});
const nothingSent = () => expect([world.api.length, world.tokens.length]).toEqual([0, 0]);
const textOf = (answer: SendAnswer): string =>
  answer.kind === 'answered' ? Buffer.from(answer.response.body).toString('utf8') : answer.kind;
/** The token a request reached the platform with. */
const tokenAt = (i: number): string | undefined => {
  const headers = world.api[i]?.headers;
  return headers?.['access-token'] ?? headers?.authorization?.slice('Bearer '.length);
};
const alarmCount = async (tenant: AdsTenant, platform: BuiltAdsPlatform): Promise<number> =>
  (await alarmsOf(tenant.tenantId))[platform] ?? 0;
const verifiedAt = async (platform: BuiltAdsPlatform): Promise<unknown> => {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query('select verified_at from platform.ads_managers where platform = $1', [platform]),
  );
  return row?.verified_at ?? null;
};

// ---------------------------------------------------------------------------------------------
// The two reads that leave without the features (step TADSS07e)
// ---------------------------------------------------------------------------------------------

/** What the fixtures of each wire name, and their files: the campaign, and the figures of both levels. */
const WIRES: Readonly<
  Record<
    BuiltAdsPlatform,
    { account: string; objectId: string; readBack: string; figures: readonly [string, string] }
  >
> = {
  google: {
    account: '1234567890',
    objectId: '111~777~S',
    readBack: 'getObject/build',
    figures: ['readFigures/build', 'readFigures/build-campaign'],
  },
  meta: {
    account: '1001',
    objectId: '4001',
    readBack: 'getObject/build-campaign',
    figures: ['readFigures/build-account', 'readFigures/build-campaign'],
  },
  microsoft: {
    account: '9000000101',
    objectId: '9000000301',
    readBack: 'getObject/build-campaign',
    figures: ['submitReport/build-account', 'submitReport/build'],
  },
  tiktok: {
    account: '7000000000000000001',
    objectId: '7300000000000000001',
    readBack: 'getObject/build-campaign',
    figures: ['readFigures/build-account', 'readFigures/build-campaigns'],
  },
  linkedin: {
    account: '510000001',
    objectId: '610000001',
    readBack: 'getObject/build-campaign',
    figures: ['readFigures/build', 'readFigures/build-campaign'],
  },
};
const REPORT_ID = '30000000000000901';

/** A request as a wire records it (`packages/ads-wire-*`), for this account under our manager. */
function recorded(platform: BuiltAdsPlatform, file: string, account: string): WireRequest {
  const root = new URL('../../../../', import.meta.url);
  const whole = readFileSync(
    new URL(`ads-wire-${platform}/test/fixtures/${file}.json`, root),
    'utf8',
  )
    .replaceAll(WIRES[platform].account, account)
    // Google's `login-customer-id`; the store of files whose name the gate of the tests knows.
    .replaceAll('"9876543210"', JSON.stringify(MANAGERS[platform]))
    .replaceAll('example0001', 'store');
  const { json, body = json, query = {}, ...rest } = JSON.parse(whole).request;
  const text = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));
  const members = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(text(v))}`);
  const url = [rest.url, ...(members.length > 0 ? [members.join('&')] : [])].join('?');
  const places = JSON.stringify([url, rest.headers]);
  const secrets = new Set([...places.matchAll(/\{\{secret:(\w+)\}\}/g)].map(([, name]) => name));
  return { ...rest, url, secrets: [...secrets], ...(body ? { body: text(body) } : {}) };
}

/** An account id that no other test uses: the routes are of all workspaces. */
const newAccount = (): string => `2${String(randomInt(1e14)).padStart(14, '0')}`;

/** Asks for the read with every number in it vouched for. */
const askFor = (
  at: AdsTenant,
  row: AccountRef,
  request: WireRequest,
  change: Partial<SendInput>,
): Promise<SendAnswer> =>
  sendWire(
    inputFor(at, row, {
      request,
      accountOf: () => null,
      objects: {
        ids: `${decodeURIComponent(request.url)} ${request.body}`.match(/\d+/g) ?? [],
        owned: async () => true,
      },
      priority: 'safety',
      ...change,
    }),
  );

/** Writes a row past the code of the journal and of the figures; answers its id. */
async function putRow(
  at: AdsTenant,
  table: 'ads_changes' | 'ads_reads',
  over: Record<string, unknown>,
): Promise<string> {
  const { row } = tenantRows[table]?.(at.tenantId) ?? {};
  const full = { ...row, ...over };
  const { text, params } = insertSql(table, full);
  await commitChange(at.db, {
    actor: at.actor,
    action: 'advertising.test',
    object: { kind: 'advertising.test', id: at.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => tx.query(text, params),
    audit: () => ({}),
    events: () => [{ topic: 'advertising.test.changed', payload: {} }],
  });
  return String((full as { id?: string }).id);
}

/** Refused, nothing sent, one alarm for the tenant and one line with our ids only. */
async function wrongAccount(
  tenant: AdsTenant,
  platform: BuiltAdsPlatform,
  send: () => Promise<SendAnswer>,
  what: string,
  accountId?: string,
): Promise<void> {
  const before = await alarmCount(tenant, platform);
  log.mockClear();
  expect(await send(), what).toEqual(refused('wrong_account'));
  expect(await alarmCount(tenant, platform), what).toBe(before + 1);
  const { tenantId } = tenant;
  const ids = accountId === undefined ? { tenantId, platform } : { tenantId, accountId, platform };
  expect(log.mock.calls, what).toEqual([['ads.wrong_account', ids]]);
  nothingSent();
}

/** The read of `READS`. `safety`: a share of one request a second would hold up the cases. */
const send = (
  platform: BuiltAdsPlatform,
  change: Partial<AccountRef> = {},
  tenant = a,
): Promise<SendAnswer> =>
  sendWire(inputFor(tenant, managedRow(platform, change), { priority: 'safety' }));

// Refused before our manager's row is looked at, so it needs none, and no other file has to wait.
describe.each(PLATFORMS)('%s: the account check alone keeps two tenants apart', (platform) => {
  it('every swapped form of the samples sends nothing and raises one alarm for the tenant', async () => {
    const t = await adsTenant();
    const forms = SAMPLES[platform].flatMap((sample) =>
      sample.swapped.map((swap) => ({ sample, swap })),
    );
    expect(forms.length).toBeGreaterThan(700);
    const one = async ({ sample, swap }: (typeof forms)[number]) => {
      const row = managedRow(platform, {
        externalId: sample.account,
        parentExternalId: sample.manager,
      });
      const input = inputFor(t, row, {
        request: swap.request,
        accountOf: () => (sample.accountOf === 'throws' ? null : sample.accountOf),
        objects: { ids: [...sample.objects, ...sample.identities], owned: async () => true },
      });
      try {
        expect(await sendWire(input), swap.what).toEqual(refused('wrong_account'));
      } catch (error) {
        expect((error as Error).message, swap.what).toMatch(
          /^advertising request: (header repeated|method override)$/,
        );
        expect(swap.what).toMatch(/repeated|override/);
      }
    };
    const queue = forms.values();
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (const form of queue) await one(form);
      }),
    );
    nothingSent();
    expect(await alarmsOf(t.tenantId)).toEqual({ [platform]: forms.length });
  }, 120_000);
});

describe('with a row of our manager', () => {
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    release = await withManagerRows();
  }, 120_000);
  beforeEach(clearManagers);
  afterAll(async () => {
    try {
      if (release !== undefined) await clearManagers();
    } finally {
      await release?.();
    }
  });

  describe.each(PLATFORMS)('%s: two tenants under one manager', (platform) => {
    it('each reaches its own account with our credential, and not the other’s', async () => {
      const { access } = await putManager(platform);
      const { externalId, request } = READS[platform];
      const other = foreignId(externalId);
      const text = JSON.stringify(request).replaceAll(externalId, other);
      const ofB = JSON.parse(text) as WireRequest;
      const rowA = managedRow(platform);
      const rowB = managedRow(platform, { externalId: other });

      expect((await sendWire(inputFor(a, rowA))).kind).toBe('answered');
      expect((await sendWire(inputFor(b, rowB, { request: ofB }))).kind).toBe('answered');
      expect([tokenAt(0), tokenAt(1)]).toEqual([access, access]);
      if (platform === 'meta')
        expect(world.api[0]?.query.appsecret_proof).toBe(
          createHmac('sha256', app.appSecret).update(access).digest('hex'),
        );
      if (platform === 'microsoft')
        expect(world.api[0]?.headers.developertoken).toBe(app.developerToken);
      expect(world.tokens).toHaveLength(0);
      expect(log).not.toHaveBeenCalled();

      world.reset();
      const input = inputFor(a, rowA, { request: ofB });
      await wrongAccount(a, platform, () => sendWire(input), 'B’s request', rowA.id);
      expect(await alarmsOf(b.tenantId)).toEqual({});
    });

    it('takes of the samples what a connected account may send, and no more', async () => {
      await putManager(platform);
      setFakeWire(async () => ({ kind: 'lost', code: 'passed' }));
      let passed = 0;
      for (const s of SAMPLES[platform]) {
        const ids = { externalId: s.account, parentExternalId: s.manager };
        const answers = [];
        for (const row of [managedRow(platform, ids), rowOf(platform, newId(), ids)]) {
          const input = inputFor(a, row, {
            request: s.request,
            accountOf: () => (s.accountOf === 'throws' ? null : s.accountOf),
            objects: { ids: [...s.objects, ...s.identities], owned: async () => true },
          });
          answers.push(await sendWire(input).catch((e: Error) => e.message));
        }
        const [managed, connected] = answers;
        // Our manager itself, and Google's list of an account without a manager.
        const foreign = platform === 'google' && s.manager !== MANAGERS.google;
        // The TikTok accounts of our Business Center are those of every tenant.
        const center = s.request.url.includes('identity_authorized_bc_id=');
        if (s.request.url.includes(`identity_authorized_bc_id=${MANAGERS.tiktok}`))
          expect(connected, 'also with an own sign-in').toEqual(refused('wrong_account'));
        if (s.account === MANAGERS[platform] || foreign || center)
          expect(managed, s.operation).toEqual(refused('wrong_account'));
        else expect(managed, `${s.operation} ${s.request.url}`).toEqual(connected);
        if (typeof managed === 'object' && managed.kind === 'lost') passed += 1;
      }
      expect(passed).toBeGreaterThan(10);
    });
  });

  describe('a request that leads from the own account to others', () => {
    const { request: metaRead } = READS.meta;
    const own = 'https://graph.facebook.com/v27.0/act_2345678901';
    const proof = 'appsecret_proof={{secret:appSecretProof}}';
    const { request: google } = READS.google;
    const { request: microsoft } = READS.microsoft;
    const { request: tiktok } = READS.tiktok;
    const { request: linkedin } = READS.linkedin;
    const client = 'https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13';
    it.each<[string, BuiltAdsPlatform, WireRequest]>([
      [
        'Meta: our business and its accounts, through the fields of the account',
        'meta',
        {
          ...metaRead,
          url: `${own}?fields=${encodeURIComponent('business{owned_ad_accounts}')}&${proof}`,
        },
      ],
      [
        'Google: the customers below a manager',
        'google',
        { ...google, body: '{"query":"SELECT customer_client.id FROM customer_client"}' },
      ],
      [
        'Microsoft: the customers our user sees, with the own account in the header',
        'microsoft',
        { ...microsoft, url: `${client}/CustomersInfo/Query`, body: '{"TopN":100}' },
      ],
      [
        'TikTok: the report of our Business Center',
        'tiktok',
        {
          ...tiktok,
          url: `https://business-api.tiktok.com/open_api/v1.3/report/integrated/get/?advertiser_id=4567890123&bc_id=${MANAGERS.tiktok}&report_type=BC`,
        },
      ],
      [
        'LinkedIn: the accounts of our signed-in member',
        'linkedin',
        {
          ...linkedin,
          url: 'https://api.linkedin.com/rest/adAccountUsers?q=authenticatedUser&account=urn%3Ali%3AsponsoredAccount%3A567890123',
        },
      ],
    ])('%s', async (what, platform, request) => {
      await putManager(platform);
      const row = managedRow(platform);
      await wrongAccount(a, platform, () => sendWire(inputFor(a, row, { request })), what, row.id);
      // With the tenant's own sign-in the platform shows only what its owner may see.
      const { connectionId } = await signIn(a, platform);
      const connected = rowOf(platform, connectionId, { parentExternalId: MANAGERS[platform] });
      expect((await sendWire(inputFor(a, connected, { request }))).kind).toBe('answered');
    });
  });

  describe('the TikTok accounts of a Business Center, at the doors of a tenant', () => {
    const list = (center: string): WireRequest => ({
      ...READS.tiktok.request,
      url: `https://business-api.tiktok.com/open_api/v1.3/identity/get/?advertiser_id=${READS.tiktok.externalId}&identity_type=BC_AUTH_TT&identity_authorized_bc_id=${center}`,
    });
    const ours = MANAGERS.tiktok;
    const theirs = foreignId(ours);
    const discover = (connectionId: string, center: string) =>
      sendDiscovery(discoveryFor(a, 'tiktok', connectionId, { request: list(center) }));

    it.each(['ready', 'failed'] as const)(
      'ours is refused with an own sign-in too, also while our row is %s',
      async (state) => {
        await putManager('tiktok', { state });
        const { connectionId } = await signIn(a, 'tiktok');
        for (const parentExternalId of [ours, theirs, null]) {
          const row = rowOf('tiktok', connectionId, { parentExternalId });
          const input = inputFor(a, row, { request: list(ours) });
          await wrongAccount(a, 'tiktok', () => sendWire(input), 'connected', row.id);
        }
        await expect(discover(connectionId, ours)).rejects.toThrow(
          new TypeError('advertising request: not for discovery (manager_call)'),
        );
        nothingSent();
      },
    );

    it('a tenant lists its own center, with a row of our manager and without', async () => {
      const { connectionId } = await signIn(a, 'tiktok');
      const row = rowOf('tiktok', connectionId, { parentExternalId: theirs });
      const own = () => sendWire(inputFor(a, row, { request: list(theirs), priority: 'safety' }));
      // No row: there is no center of ours.
      expect((await own()).kind).toBe('answered');
      setPaceScopeForTests(`${newId()}:`);
      expect((await discover(connectionId, theirs)).kind).toBe('answered');
      await putManager('tiktok');
      setPaceScopeForTests(`${newId()}:`);
      expect((await own()).kind).toBe('answered');
      setPaceScopeForTests(`${newId()}:`);
      expect((await discover(connectionId, theirs)).kind).toBe('answered');
      expect(world.api).toHaveLength(4);
      expect(log).not.toHaveBeenCalled();
    });

    it('under a fake the made-up center is ours', async () => {
      setFakeWire(async () => ({ kind: 'lost', code: 'passed' }));
      const { connectionId } = await signIn(a, 'tiktok');
      expect(await discover(connectionId, theirs)).toEqual({ kind: 'lost', code: 'passed' });
      await expect(discover(connectionId, 'fake-manager-tiktok')).rejects.toThrow(TypeError);
    });
  });

  describe('whose credential', () => {
    it.each(PLATFORMS)(
      '%s: a managed row with a connection, and a connected one without, are wrong_account',
      async (platform) => {
        await putManager(platform);
        const { connectionId } = await signIn(a, platform);
        const rows = [
          managedRow(platform, { connectionId }),
          managedRow(platform, { origin: 'connected' }),
        ];
        for (const row of rows)
          await wrongAccount(a, platform, () => sendWire(inputFor(a, row)), row.origin, row.id);
        expect(await verifiedAt(platform)).toBeNull();
      },
    );

    it('the contradiction is seen without a manager row and without a key', async () => {
      vi.stubEnv('TENANT_SECRETS_KEYS', '');
      const row = managedRow('meta', { connectionId: newId() });
      await wrongAccount(a, 'meta', () => sendWire(inputFor(a, row)), 'no key', row.id);
    });

    it.each(['google', 'meta', 'tiktok'] as const)(
      '%s: the parent must be our manager, when it is set',
      async (platform) => {
        await putManager(platform);
        const row = managedRow(platform, { parentExternalId: foreignId(MANAGERS[platform]) });
        await wrongAccount(a, platform, () => sendWire(inputFor(a, row)), 'parent', row.id);
        expect((await send(platform, { parentExternalId: null })).kind).toBe('answered');
      },
    );

    it.each(PLATFORMS)(
      '%s: a row that is our manager itself is wrong_account',
      async (platform) => {
        const { externalId } = READS[platform];
        await putManager(platform, { externalId });
        const row = managedRow(platform, { parentExternalId: null });
        await wrongAccount(a, platform, () => sendWire(inputFor(a, row)), 'the manager', row.id);
      },
    );

    it('Microsoft: the customer is the account’s own, compared with the header only', async () => {
      await putManager('microsoft');
      const customer = '3999999999';
      expect(customer).not.toBe(MANAGERS.microsoft);
      const row = managedRow('microsoft', { parentExternalId: customer });
      const { request } = READS.microsoft;
      const withCustomer = (id: string) => ({
        request: { ...request, headers: { ...request.headers, customerid: id } },
      });
      expect((await sendWire(inputFor(a, row))).kind).toBe('answered');
      expect((await sendWire(inputFor(a, row, withCustomer(customer)))).kind).toBe('answered');
      world.reset();
      for (const id of ['3999999998', MANAGERS.microsoft])
        await wrongAccount(
          a,
          'microsoft',
          () => sendWire(inputFor(a, row, withCustomer(id))),
          id,
          row.id,
        );
    });

    it('LinkedIn: the parent is not compared', async () => {
      await putManager('linkedin');
      expect((await send('linkedin', { parentExternalId: 'any' })).kind).toBe('answered');
    });

    it('feature_off: advertising.managed off, for a request and for a manager call', async () => {
      await putManager('meta');
      const off = await adsTenant({ 'advertising.managed': false });
      expect(await send('meta', {}, off)).toEqual(refused('feature_off'));
      expect(await sendManager(callOf('meta', 'findAccounts', off))).toEqual(
        refused('feature_off'),
      );
      nothingSent();
    });

    it('needs none of the features of a connection', async () => {
      await putManager('meta');
      const only = await adsTenant({ 'connectors.core': false, 'connectors.oauth': false });
      expect((await send('meta', {}, only)).kind).toBe('answered');
      expect((await sendManager(callOf('meta', 'findAccounts', only))).kind).toBe('answered');
    });

    it('platform_stopped, and not_available without a variable of the platform', async () => {
      await putManager('meta');
      registerPlatformStop(async () => true);
      const stopped = refused('platform_stopped', MINUTE);
      expect(await send('meta')).toEqual(stopped);
      expect(await sendManager(callOf('meta', 'findAccounts'))).toEqual(stopped);
      registerPlatformStop(null);
      vi.stubEnv('ADS_META_CONFIG_ID', '');
      expect(await send('meta')).toEqual(refused('not_available'));
      expect(await sendManager(callOf('meta', 'findAccounts'))).toEqual(refused('not_available'));
      nothingSent();
    });

    it.each(PLATFORMS)('%s: no row, a failed one, and no key', async (platform) => {
      const both = async (expected: ReturnType<typeof refused>) => {
        expect(await send(platform)).toEqual(expected);
        expect(await sendManager(callOf(platform, 'findAccounts'))).toEqual(expected);
        nothingSent();
      };
      await both(refused('not_available'));
      await putManager(platform, { state: 'failed' });
      await both(refused('sign_in_again'));
      await putManager(platform);
      for (const name of ['TENANT_SECRETS_KEYS', 'ADS_MANAGER_PRIVATE_KEY']) {
        const before = process.env[name];
        vi.stubEnv(name, '');
        await both(refused('not_available'));
        vi.stubEnv(name, before);
      }
      expect((await send(platform)).kind).toBe('answered');
      expect(await alarmsOf(b.tenantId)).toEqual({});
    });
  });

  // ---------------------------------------------------------------------------------------------
  // sendManager
  // ---------------------------------------------------------------------------------------------

  const CALLS: readonly Sample[] = PLATFORMS.flatMap((p) => SAMPLES[p]).filter(
    (s) => s.kind === 'manager',
  );
  /** The id a call names beside our manager. */
  const targetOf = (s: Sample): string | undefined => s.target ?? s.identities[0];
  const labelOf = (s: Sample): string => `${s.platform} ${s.operation}`;

  /** A call of our manager as TADM makes it; `change` is what a case makes wrong. */
  function inputOf(s: Sample, change: Partial<ManagerInput> = {}, tenant = a): ManagerInput {
    const id = targetOf(s);
    return {
      platform: s.platform,
      tenantId: tenant.tenantId,
      hosts: ADS_PLATFORMS[s.platform].hosts,
      request: s.request,
      accountOf: () => (s.accountOf === 'throws' ? null : s.accountOf),
      ...(id === undefined ? {} : { target: { id, owned: async (asked) => asked === id } }),
      ...change,
    };
  }

  function callOf(platform: BuiltAdsPlatform, operation: string, tenant = a): ManagerInput {
    const s = CALLS.find((c) => c.platform === platform && c.operation === operation);
    if (s === undefined) throw new Error(`no manager sample ${platform} ${operation}`);
    return inputOf(s, {}, tenant);
  }
  const without = ({ target: _, ...input }: ManagerInput): ManagerInput => input;

  describe('a pause or a removal at every billing stage', () => {
    let staged: StagedTenants;
    beforeAll(async () => {
      staged = await stagedTenants();
    }, 60_000);
    afterAll(() => staged?.close());
    const rowFor = (sample: Sample): AccountRef =>
      managedRow(sample.platform, {
        externalId: sample.account,
        parentExternalId: sample.manager,
      });

    describe.each(STAGE_NAMES)('%s', (stage) => {
      it.each(PLATFORMS)('%s: leaves with our credential', async (platform) => {
        const { access } = await putManager(platform);
        const at = await staged.at(stage);
        for (const sample of REDUCING[platform]) {
          // Meta: one change of an object in 30 seconds.
          setPaceScopeForTests(`${newId()}:`);
          world.api.length = 0;
          const answer = await sendWire(sampleInput(at, rowFor(sample), sample));
          expect(answer, String(sample.request.body)).toMatchObject({ kind: 'answered' });
          expect(world.api.map(({ body }) => body)).toEqual([sample.request.body ?? '']);
          expect(tokenAt(0)).toBe(access);
        }
        expect(log).not.toHaveBeenCalled();
      });
    });

    it.each(PLATFORMS)(
      '%s: neither another tenant’s nor one nobody vouched for',
      async (platform) => {
        await putManager(platform);
        const off = await adsTenant({ 'advertising.core': false, 'advertising.managed': false });
        for (const sample of REDUCING[platform]) {
          const row = rowFor(sample);
          const cases: Parameters<typeof sampleInput>[3][] = [
            { objects: { ids: sample.objects, owned: async () => false } },
            { objects: { ids: sample.objects.map(foreignId), owned: async () => true } },
            { objects: undefined as never },
          ];
          for (const change of cases) {
            const input = sampleInput(off, row, sample, change);
            await wrongAccount(off, platform, () => sendWire(input), 'a pause', row.id);
          }
        }
      },
    );

    it.each(WITHOUT_FEATURES)(
      '%s: a start, and every call of our manager, stay in',
      async (stage) => {
        const at = await staged.at(stage);
        for (const platform of PLATFORMS) {
          await putManager(platform);
          for (const { what, sample } of RAISING[platform])
            expect(await sendWire(sampleInput(at, rowFor(sample), sample)), what).toEqual(
              refused('feature_off'),
            );
          for (const { request, account, accountOf } of [
            ...REDUCING[platform],
            ...SAMPLES[platform].filter((s) => s.kind === 'manager'),
          ])
            expect(
              await sendManager({
                platform,
                tenantId: at.tenantId,
                hosts: ADS_PLATFORMS[platform].hosts,
                request,
                accountOf: () => (accountOf === 'throws' ? null : accountOf),
                target: { id: account, owned: async () => true },
              }),
            ).toEqual(refused('feature_off'));
        }
        nothingSent();
      },
    );

    it.each(PLATFORMS)('%s: not while it is stopped', async (platform) => {
      await putManager(platform);
      const at = await staged.at('advertising not in the plan');
      registerPlatformStop(async () => true);
      for (const sample of REDUCING[platform])
        expect(await sendWire(sampleInput(at, rowFor(sample), sample))).toEqual(
          refused('platform_stopped', MINUTE),
        );
      nothingSent();
    });

    describe('the read-back of a pause, and the figures', () => {
      const SENT_AT = '2026-12-30T10:00:00.000Z';
      const putPause = (at: AdsTenant, row: AccountRef, over: Record<string, unknown> = {}) =>
        putRow(at, 'ads_changes', {
          account_id: row.id,
          action: {
            ...{ kind: 'set_status', planKey: null, status: 'paused' },
            objectId: WIRES[row.platform as BuiltAdsPlatform].objectId,
          },
          state: 'sending',
          ...{ attempt: 1, sent_at: SENT_AT, first_sent_at: SENT_AT },
          open_step: { key: 'status', at: SENT_AT },
          ...over,
        });
      const rowAt = (platform: BuiltAdsPlatform, externalId: string): AccountRef =>
        managedRow(platform, {
          ...{ id: newId(), externalId },
          // The account's own customer, as the fixtures name it.
          ...(platform === 'microsoft' ? { parentExternalId: '9000000201' } : {}),
        });
      /** An account of the workspace under our manager, held, with its claim. */
      async function holding(at: AdsTenant, platform: BuiltAdsPlatform) {
        const account = newAccount();
        const row = rowAt(platform, account);
        const claimId = newId();
        expect(await claimRoute(at, row, claimId)).toBe('new');
        const remove = (how: { keep?: boolean } = {}) =>
          platformApi().ads_route_remove(
            ...([platform, 'account', account, at.tenantId, claimId, null] as const),
            how,
          );
        return { row, account, remove };
      }
      const claimRoute = (at: AdsTenant, row: AccountRef, claimId = newId()) =>
        platformApi().ads_route_put(
          ...([row.platform, 'account', row.externalId ?? '', at.tenantId] as const),
          ...([row.id, claimId, null] as const),
        );
      const figuresOf = (platform: BuiltAdsPlatform, account: string): WireRequest[] =>
        WIRES[platform].figures.map((file) => recorded(platform, file, account));
      const afterSubmit = (account: string): WireRequest[] =>
        ['pollReport/build', 'downloadReport/build'].map((file) =>
          recorded('microsoft', file, account),
        );
      const FIGURES = { readsFigures: true } as const;

      afterAll(() =>
        withConn('migrator', 'platform', (c) =>
          c.query('delete from platform.ads_routes where tenant_id = any($1::uuid[])', [
            [b, ...Object.values(staged.tenants)].map(({ tenantId }) => tenantId),
          ]),
        ),
      );

      describe.each(WITHOUT_FEATURES)('%s', (stage) => {
        it.each(PLATFORMS)('%s: the read-back leaves with our credential', async (platform) => {
          const { access } = await putManager(platform);
          const at = await staged.at(stage);
          const row = rowAt(platform, WIRES[platform].account);
          const request = recorded(platform, WIRES[platform].readBack, WIRES[platform].account);
          const readBackOf = await putPause(at, row);
          expect(await askFor(at, row, request, { readBackOf })).toMatchObject({
            kind: 'answered',
          });
          expect(world.api.map(({ body }) => body)).toEqual([request.body ?? '']);
          expect(tokenAt(0)).toBe(access);
          // Another account's, another workspace's, a finished one, and none.
          const wrong = [
            await putPause(at, { ...row, id: newId() }),
            await putPause(b, row),
            await putPause(at, row, { state: 'applied', open_step: null }),
            newId(),
          ];
          for (const other of wrong)
            expect(await askFor(at, row, request, { readBackOf: other })).toEqual(
              refused('feature_off'),
            );
          expect(world.api).toHaveLength(1);
          expect(log).not.toHaveBeenCalled();
        });

        it.each(PLATFORMS)('%s: the figures leave, a closed account’s too', async (platform) => {
          const { access } = await putManager(platform);
          const at = await staged.at(stage);
          const { row, account, remove } = await holding(at, platform);
          const requests = figuresOf(platform, account);
          if (platform === 'microsoft') {
            await putRow(at, 'ads_reads', { account_id: row.id, report_id: REPORT_ID });
            requests.push(...afterSubmit(account));
          }
          for (const isClosed of [false, true]) {
            // The route of a closed account is kept: its last days are still to be read.
            if (isClosed) expect(await remove({ keep: true })).toBe(true);
            world.api.length = 0;
            for (const request of requests)
              expect(await askFor(at, row, request, FIGURES), request.url).toMatchObject({
                kind: 'answered',
              });
            expect(world.api.map(({ body }) => body)).toEqual(requests.map((r) => r.body ?? ''));
            expect([tokenAt(0), tokenAt(1)]).toEqual([access, access]);
          }
          expect(log).not.toHaveBeenCalled();
          for (const request of requests)
            expect(await askFor(at, row, request, {})).toEqual(refused('feature_off'));
        });

        it.each(PLATFORMS)('%s: a change shaped like a read stays in', async (platform) => {
          expect(attackCase('A4-23').title).toBe('A change shaped like a read of figures');
          await putManager(platform);
          const at = await staged.at(stage);
          const { row, account } = await holding(at, platform);
          for (const request of figuresOf(platform, account)) {
            const { method, url, headers, body } = request;
            const isGet = method === 'GET';
            const changes: Partial<WireRequest>[] = [
              { method: isGet ? 'POST' : 'PUT' },
              { method: 'DELETE' },
              { headers: { ...headers, 'X-HTTP-Method-Override': 'DELETE' } },
              isGet
                ? { url: `${url}&method=post` }
                : { body: String(body).replace(/\}$/, ',"method":"mutate"}') },
              ...(platform === 'google' ? [{ url: url.replace(':search', ':mutate') }] : []),
            ];
            for (const change of changes)
              expect(
                await askFor(at, row, { ...request, ...change }, FIGURES),
                JSON.stringify(change),
              ).toEqual(refused('feature_off'));
          }
          nothingSent();
          expect(await alarmCount(at, platform)).toBe(0);
        });

        it.each(PLATFORMS)('%s: not an account that is not held', async (platform) => {
          expect(attackCase('A4-25').title).toBe("The figures of another workspace's account");
          expect(attackCase('A4-26').title).toBe('The figures of an account that was given back');
          await putManager(platform);
          const at = await staged.at(stage);
          const theirs = await holding(b, platform);
          const { row, account, remove } = await holding(at, platform);
          for (const request of figuresOf(platform, theirs.account)) {
            const missing = { account: { id: theirs.row.id, load: async () => null } };
            expect(await askFor(at, row, request, { ...FIGURES, ...missing })).toEqual(
              refused('no_account'),
            );
            const ofTheirs = { ...row, externalId: theirs.account };
            expect(await askFor(at, ofTheirs, request, FIGURES)).toEqual(refused('feature_off'));
          }
          const allStayIn = async () => {
            for (const request of figuresOf(platform, account))
              expect(await askFor(at, row, request, FIGURES)).toEqual(refused('feature_off'));
          };
          expect(await remove()).toBe(true);
          await allStayIn();
          await withConn('migrator', 'platform', (c) =>
            c.query(
              `update platform.ads_routes
                  set claimed_at = claimed_at - interval '1 hour',
                      held_since = held_since - interval '1 hour',
                      released_at = released_at - interval '1 hour',
                      created_at = created_at - interval '1 hour'
                where platform = $1 and kind = 'account' and external_id = $2`,
              [platform, account],
            ),
          );
          expect(await claimRoute(b, { ...row, id: newId() })).toBe('new');
          await allStayIn();
          nothingSent();
          expect(await alarmCount(at, platform)).toBe(0);
        });
      });

      it.each(PLATFORMS)('%s: figures that name another account', async (platform) => {
        expect(attackCase('A4-24').title).toBe('Figures of one account that name another one');
        await putManager(platform);
        const at = await staged.at('advertising not in the plan');
        const { row, account } = await holding(at, platform);
        const foreign = newAccount();
        const second = (text: string): string =>
          platform === 'linkedin'
            ? text.replace(account, `${account},urn%3Ali%3AsponsoredAccount%3A${foreign}`)
            : text.replace(`"${account}"`, `"${account}","${foreign}"`);
        const [right] = figuresOf(platform, account) as [WireRequest];
        const forms: [WireRequest, Partial<SendInput>][] = [
          ...figuresOf(platform, foreign).map((one): [WireRequest, object] => [one, {}]),
          [right, { accountOf: () => foreign }],
          ...(platform === 'linkedin' ? [[{ ...right, url: second(right.url) }, {}] as never] : []),
          ...(platform === 'microsoft'
            ? [
                [{ ...right, body: second(String(right.body)) }, {}] as never,
                [
                  { ...right, headers: { ...right.headers, CustomerAccountId: foreign } },
                  {},
                ] as never,
              ]
            : []),
        ];
        for (const [request, change] of forms)
          await wrongAccount(
            ...([at, platform] as const),
            () => askFor(at, row, request, { ...FIGURES, ...change }),
            JSON.stringify(request),
            row.id,
          );
      });
    });
  });

  describe('sendManager', () => {
    beforeEach(async () => {
      for (const platform of PLATFORMS) await putManager(platform);
    });

    it('sends every manager sample with our credential, on the tenant’s share', async () => {
      expect(CALLS).toHaveLength(18);
      for (const [i, s] of CALLS.entries()) {
        setPaceScopeForTests(`${newId()}:`);
        world.reset();
        const { access } = await putManager(s.platform);
        // A tenant's share is one request a second at four of the platforms.
        const answer = await sendManager(inputOf(s, {}, i % 2 === 0 ? a : b));
        expect(answer, labelOf(s)).toMatchObject({ kind: 'answered' });
        expect(world.api, labelOf(s)).toHaveLength(1);
        expect(tokenAt(0)).toBe(access);
        expect(world.api[0]?.body).toBe(s.request.body ?? '');
      }
      expect(log).not.toHaveBeenCalled();
      const taken = await withConn('migrator', 'platform', (c) =>
        c.query(
          `select count(distinct tenant_id)::int as n from platform.ads_pace_tenants
            where tenant_id in ($1::uuid, $2::uuid)`,
          [a.tenantId, b.tenantId],
        ),
      );
      expect(Number(taken[0]?.n)).toBe(2);
    }, 60_000);

    it('refuses a target that is missing, another one, not owned or that throws', async () => {
      const named = CALLS.filter((s) => targetOf(s) !== undefined);
      expect(named.map(labelOf)).toEqual([
        'meta requestIdentity',
        'tiktok readBalance',
        'tiktok moveBalance',
        'linkedin createAccount',
        'linkedin requestIdentity',
        'linkedin closeAccount',
      ]);
      for (const s of named) {
        const id = String(targetOf(s));
        const wrong = (input: ManagerInput, what: string) =>
          wrongAccount(a, s.platform, () => sendManager(input), `${labelOf(s)}: ${what}`);
        await wrong(without(inputOf(s)), 'none');
        const owned = vi.fn(async () => true);
        await wrong(inputOf(s, { target: { id: foreignId(id), owned } }), 'another');
        await wrong(inputOf(s, { target: { id: s.account, owned } }), 'our manager');
        expect(owned).not.toHaveBeenCalled();
        await wrong(inputOf(s, { target: { id, owned: async () => false } }), 'not owned');
        const promised = (async () => 'yes') as unknown as () => Promise<boolean>;
        await wrong(inputOf(s, { target: { id, owned: promised } }), 'no true');
        const throws = async () => {
          throw new Error(`${id} is B’s`);
        };
        await wrong(inputOf(s, { target: { id, owned: throws } }), 'throws');
      }
    });

    it('refuses the request of another tenant’s target: B’s account in A’s call', async () => {
      for (const s of CALLS.filter((x) => targetOf(x) !== undefined)) {
        const id = String(targetOf(s));
        const other = foreignId(id);
        const request = JSON.parse(JSON.stringify(s.request).replaceAll(id, other)) as WireRequest;
        const accountOf = () => (s.accountOf === id ? other : (s.accountOf as string | null));
        const mine = async (asked: string) => asked === id;
        for (const named of [id, other])
          await wrongAccount(
            a,
            s.platform,
            () =>
              sendManager(inputOf(s, { request, accountOf, target: { id: named, owned: mine } })),
            `${labelOf(s)} as ${named}`,
          );
      }
      expect(await alarmsOf(b.tenantId)).toEqual({});
    });

    it('refuses a target the call does not name', async () => {
      for (const s of CALLS.filter((x) => targetOf(x) === undefined))
        await wrongAccount(
          a,
          s.platform,
          () =>
            sendManager(
              inputOf(s, { target: { id: '7111111111111111111', owned: async () => true } }),
            ),
          labelOf(s),
        );
    });

    it('refuses an accountOf that is not the table’s', async () => {
      for (const s of CALLS) {
        const said = new Set<string | null>([null, s.account, foreignId(s.account), '999']);
        said.add(targetOf(s) ?? null);
        said.delete(s.accountOf as string | null);
        // Microsoft's two calls may leave our manager open.
        if (s.platform === 'microsoft') for (const id of [null, s.account]) said.delete(id);
        for (const id of said)
          await wrongAccount(
            a,
            s.platform,
            () => sendManager(inputOf(s, { accountOf: () => id })),
            `${labelOf(s)}: ${id}`,
          );
        const broken = [
          () => {
            throw new Error('customer 999');
          },
          (() => undefined) as unknown as () => null,
        ];
        for (const accountOf of broken)
          await wrongAccount(a, s.platform, () => sendManager(inputOf(s, { accountOf })), 'broken');
      }
    }, 30_000);

    it('refuses every swapped form of a call', async () => {
      let refusals = 0;
      for (const s of CALLS)
        for (const swap of s.swapped) {
          const answer = await sendManager(inputOf(s, { request: swap.request })).catch(
            (e: Error) => e.message,
          );
          if (typeof answer === 'string') expect(answer).toMatch(/^advertising request: /);
          else expect(answer, `${labelOf(s)}: ${swap.what}`).toEqual(refused('wrong_account'));
          refusals += 1;
        }
      expect(refusals).toBeGreaterThan(200);
      nothingSent();
    }, 60_000);

    it('refuses every request of a tenant, and what stands beside the table', async () => {
      for (const s of PLATFORMS.flatMap((p) => SAMPLES[p])) {
        // Requests with the same address as a call of our manager are that call.
        if (s.kind === 'manager' || s.account === MANAGERS[s.platform]) continue;
        const input = inputOf(s, { target: { id: s.account, owned: async () => true } });
        const answer = await sendManager(input).catch((e: Error) => e.message);
        if (typeof answer !== 'string')
          expect(answer, labelOf(s)).toEqual(refused('wrong_account'));
      }
      const call = callOf('meta', 'findAccounts');
      const beside = [
        ['owned_ad_accounts', 'client_ad_accounts'],
        ['owned_ad_accounts', 'system_users'],
        ['v27.0', 'v26.0'],
        ['/owned_ad_accounts', '/owned_ad_accounts/'],
        [MANAGERS.meta, foreignId(MANAGERS.meta)],
      ];
      for (const [from = '', to = ''] of beside) {
        const request = { ...call.request, url: call.request.url.replace(from, to) };
        expect(request.url).not.toBe(call.request.url);
        await wrongAccount(a, 'meta', () => sendManager({ ...call, request }), to);
      }
      for (const method of ['POST', 'DELETE'] as const)
        await wrongAccount(
          a,
          'meta',
          () => sendManager({ ...call, request: { ...call.request, method } }),
          method,
        );
    }, 30_000);

    it('a call must name our manager itself where its platform has a place for it', async () => {
      const drop = (platform: BuiltAdsPlatform, operation: string, member: string) => {
        const call = callOf(platform, operation);
        const { [member]: _, ...rest } = JSON.parse(String(call.request.body));
        return { ...call, request: { ...call.request, body: JSON.stringify(rest) } };
      };
      const cases = [
        { ...drop('microsoft', 'createAccount', 'ParentCustomerId'), accountOf: () => null },
        drop('tiktok', 'createAccount', 'bc_id'),
        drop('tiktok', 'moveBalance', 'bc_id'),
      ];
      for (const input of cases)
        await wrongAccount(
          a,
          input.platform as BuiltAdsPlatform,
          () => sendManager(input),
          input.request.url,
        );
    });

    it('Microsoft: finds accounts by our customer too, and not by a user', async () => {
      const call = callOf('microsoft', 'findAccounts');
      const by = (Field: string, Value: string) => ({
        ...call,
        request: {
          ...call.request,
          body: JSON.stringify({ Predicates: [{ Field, Operator: 'Equals', Value }] }),
        },
      });
      expect((await sendManager(by('CustomerId', MANAGERS.microsoft))).kind).toBe('answered');
      world.reset();
      for (const [field, value] of [
        ['UserId', '3123123123'],
        ['CustomerId', '3999999999'],
      ] as const)
        await wrongAccount(a, 'microsoft', () => sendManager(by(field, value)), field);
    });

    it('LinkedIn: an account without a page needs no target', async () => {
      const call = without(callOf('linkedin', 'createAccount'));
      const { reference: _, ...rest } = JSON.parse(String(call.request.body));
      const request = { ...call.request, body: JSON.stringify(rest) };
      expect((await sendManager({ ...call, request })).kind).toBe('answered');
    });

    it('a request no wire builds is a TypeError with its alarm', async () => {
      const call = callOf('meta', 'findAccounts');
      const before = await alarmCount(a, 'meta');
      const bad: Partial<ManagerInput>[] = [
        { hosts: ['evil.example.test'] },
        { request: { ...call.request, secrets: ['oauthAccessToken'] } },
        {
          request: {
            ...call.request,
            headers: { ...call.request.headers, 'x-http-method': 'GET' },
          },
        },
      ];
      for (const change of bad)
        await expect(sendManager({ ...call, ...change })).rejects.toThrow(TypeError);
      expect(await alarmCount(a, 'meta')).toBe(before + bad.length);
      nothingSent();
    });

    const business = (fields: string): ManagerInput => {
      const call = callOf('meta', 'identityState');
      const url = `https://graph.facebook.com/v27.0/${MANAGERS.meta}?fields=${encodeURIComponent(fields)}&appsecret_proof={{secret:appSecretProof}}`;
      return { ...call, request: { ...call.request, url } };
    };
    it.each([
      'access_token',
      'client_pages',
      'client_pages{id,access_token}',
      'client_pages.limit(100){access_token}',
      'client_pages.limit(100)',
      'client_pages{id},owned_pages{id}',
      'client_pages{id},pending_client_pages{page{access_token}}',
      'pending_client_pages.fields(access_token)',
      'owned_ad_accounts{promote_pages}',
    ])('cannot ask for the token of a Page: %s', async (fields) => {
      await expect(sendManager(business(fields))).rejects.toThrow(
        new TypeError('advertising request: the token of a Page'),
      );
      nothingSent();
    });

    it('asks for the Pages of our business as the wire writes it', async () => {
      const fields = 'client_pages.limit(100){id},pending_client_pages.limit(100)';
      expect((await sendManager(business(fields))).kind).toBe('answered');
    });

    it('a stop of our manager holds its calls, and no account of a tenant', async () => {
      await noteRate({ platform: 'meta', accountId: MANAGERS.meta, retryAfterMs: 90_000 });
      expect(await sendManager(callOf('meta', 'findAccounts'))).toMatchObject({ reason: 'paced' });
      nothingSent();
      expect((await send('meta')).kind).toBe('answered');
    });
  });

  describe('a 401', () => {
    const refreshed = (access: string) => () =>
      reply(200, { access_token: access, expires_in: 7200, refresh_token: mark('refresh') });

    it.each(REFRESHABLE)('%s: a new token once, and the request once more', async (platform) => {
      const { access, refresh } = await putManager(platform);
      const fresh = mark('access');
      world.onToken = refreshed(fresh);
      world.onApi = (req) => reply(req.headers.authorization === `Bearer ${fresh}` ? 200 : 401);
      expect(await send(platform)).toMatchObject({ kind: 'answered', response: { status: 200 } });
      expect([tokenAt(0), tokenAt(1), world.api.length]).toEqual([access, fresh, 2]);
      expect(world.tokens).toHaveLength(1);
      expect(new URLSearchParams(world.tokens[0]?.body).get('refresh_token')).toBe(refresh);
      // The new token is stored for everybody.
      expect((await sendManager(callOf(platform, 'findAccounts'))).kind).toBe('answered');
      expect([tokenAt(2), world.tokens.length]).toEqual([fresh, 1]);
    });

    it('a second 401 is the answer, and so is one after the same token again', async () => {
      await putManager('google');
      world.onToken = refreshed(mark('access'));
      world.onApi = () => reply(401);
      expect(await send('google')).toMatchObject({ kind: 'answered', response: { status: 401 } });
      expect([world.api.length, world.tokens.length]).toEqual([2, 1]);
      world.reset();
      const { access } = await putManager('google');
      world.onToken = refreshed(access);
      world.onApi = () => reply(401);
      expect(await send('google')).toMatchObject({ kind: 'answered', response: { status: 401 } });
      expect([world.api.length, world.tokens.length]).toEqual([1, 1]);
    });

    it.each([
      ['sign_in_again', null, () => reply(400, { error: 'invalid_grant' })],
      ['paced', MINUTE, () => reply(503)],
    ] as const)('a refresh refused: %s', async (reason, wait, onToken) => {
      await putManager('google');
      world.onToken = onToken;
      world.onApi = () => reply(401);
      expect(await send('google')).toEqual(refused(reason, wait));
      expect([world.api.length, world.tokens.length]).toEqual([1, 1]);
    });

    it.each(['meta', 'tiktok'] as const)(
      '%s: for a token without an end the 401 is the answer',
      async (platform) => {
        await putManager(platform);
        world.onApi = () => reply(401);
        expect(await send(platform)).toMatchObject({ kind: 'answered', response: { status: 401 } });
        expect([world.api.length, world.tokens.length]).toEqual([1, 0]);
      },
    );

    it('the token staff put in meanwhile is used, but not that of another manager', async () => {
      for (const externalId of [MANAGERS.meta, foreignId(MANAGERS.meta)]) {
        world.reset();
        const { access } = await putManager('meta');
        let next = '';
        world.onApi = async (req) => {
          if (req.headers.authorization !== `Bearer ${access}`) return reply(200);
          next = (await putManager('meta', { externalId })).access;
          return reply(401);
        };
        const answer = await sendManager(callOf('meta', 'findAccounts'));
        if (externalId === MANAGERS.meta) {
          expect(answer).toMatchObject({ kind: 'answered', response: { status: 200 } });
          expect(tokenAt(1)).toBe(next);
        } else {
          expect(answer).toEqual(refused('paced', 1_000));
          expect(world.api).toHaveLength(1);
        }
      }
    });

    it('the repeat of a change of one Meta object is not held by the first try', async () => {
      const { access } = await putManager('meta');
      world.onApi = async (req) => {
        if (req.headers.authorization !== `Bearer ${access}`) return reply(200);
        await putManager('meta');
        return reply(401);
      };
      const { request } = READS.meta;
      const change: WireRequest = {
        ...request,
        method: 'POST',
        url: 'https://graph.facebook.com/v27.0/555000111?appsecret_proof={{secret:appSecretProof}}',
        headers: { ...request.headers, 'content-type': 'application/json' },
        body: '{"status":"PAUSED"}',
      };
      const objects = { ids: ['555000111'], owned: async () => true };
      const input = { request: change, accountOf: () => null, objects };
      const answer = await sendWire(inputFor(a, managedRow('meta'), input));
      expect(answer).toMatchObject({ kind: 'answered', response: { status: 200 } });
      expect(world.api).toHaveLength(2);
    });
  });

  describe('noteManagerVerified', () => {
    const dead = { error: { code: 190, type: 'OAuthException' } };
    it.each([
      ['meta', 200, {}, true],
      ['meta', 204, '', true],
      ['meta', 400, dead, false],
      ['meta', 401, dead, false],
      ['meta', 429, {}, false],
      ['meta', 500, {}, false],
      ['meta', 302, {}, false],
      ['tiktok', 200, { code: 0, message: 'OK' }, true],
      ['tiktok', 200, { code: 40105 }, false],
      ['tiktok', 200, { data: { code: 0 } }, false],
      ['tiktok', 200, { code: '0' }, false],
      ['tiktok', 200, 'code 0', false],
      ['tiktok', 200, 'null', false],
      ['tiktok', 429, { code: 0 }, false],
      ['tiktok', 500, { code: 0 }, false],
    ] as const)('%s %d %j: %s', async (platform, status, body, proven) => {
      await putManager(platform);
      world.onApi = () => reply(status, body);
      expect((await send(platform)).kind).toBe('answered');
      expect((await verifiedAt(platform)) !== null).toBe(proven);
    });

    it.each(['meta', 'tiktok'] as const)(
      '%s: an answer to a replaced credential proves nothing of the new one',
      async (platform) => {
        await putManager(platform);
        world.onApi = async () => {
          await putManager(platform);
          return reply(200, { code: 0 });
        };
        expect((await send(platform)).kind).toBe('answered');
        expect(await verifiedAt(platform)).toBeNull();
        world.onApi = () => reply(200, { code: 0 });
        expect((await send(platform)).kind).toBe('answered');
        expect(await verifiedAt(platform)).not.toBeNull();
      },
    );

    it('after a 401 it is the token of the repeat that is proven', async () => {
      const { access } = await putManager('meta');
      world.onApi = async (req) => {
        if (req.headers.authorization !== `Bearer ${access}`) return reply(200);
        await putManager('meta');
        return reply(401);
      };
      expect(await send('meta')).toMatchObject({ kind: 'answered', response: { status: 200 } });
      expect(await verifiedAt('meta')).not.toBeNull();
    });

    it('a manager call proves it too', async () => {
      await putManager('meta');
      expect((await sendManager(callOf('meta', 'findAccounts'))).kind).toBe('answered');
      expect(await verifiedAt('meta')).not.toBeNull();
    });
  });

  describe('nothing leaks', () => {
    /** The ways a platform can write a value back. */
    const written = (value: string): string[] => [
      value,
      encodeURIComponent(value),
      JSON.stringify(value),
      Buffer.from(value).toString('base64'),
      Buffer.from(value).toString('base64url'),
    ];
    it.each(PLATFORMS)('%s: no value of the call comes back in any form', async (platform) => {
      const { access, refresh } = await putManager(platform);
      const values = [access, refresh, app.appSecret, basicOf(app)];
      if (platform === 'meta')
        values.push(createHmac('sha256', app.appSecret).update(access).digest('hex'));
      if (platform === 'microsoft') values.push(app.developerToken);
      world.onApi = () =>
        reply(400, values.flatMap(written).join(' | '), {
          'x-echo': encodeURIComponent(access),
          'set-cookie': 'a=b',
        });
      for (const answer of [
        await send(platform),
        await sendManager(callOf(platform, 'findAccounts')),
      ]) {
        if (answer.kind !== 'answered') throw new Error(JSON.stringify(answer));
        const { headers } = answer.response;
        expect(headers).not.toHaveProperty('set-cookie');
        const text = `${JSON.stringify(headers)}\n${textOf(answer)}`;
        expect(text).toContain('[secret]');
        for (const value of values)
          for (const form of secretForms(value)) expect(text.includes(form), form).toBe(false);
      }
      expect(log).not.toHaveBeenCalled();
    });

    it.each(REFRESHABLE)(
      '%s: nor a refresh token, the old or the new one, when the token was just made',
      async (platform) => {
        const { access, refresh } = await putManager(platform, { endsInMs: MINUTE });
        const [fresh, second, next, last] = ['access', 'access', 'refresh', 'refresh'].map(mark);
        const values = [refresh, fresh, second, next, last] as string[];
        const made = [
          { access_token: fresh, expires_in: 7200, refresh_token: next },
          { access_token: second, expires_in: 7200, refresh_token: last },
        ];
        world.onToken = () => reply(200, made.shift());
        world.onApi = (req) =>
          reply(
            req.headers.authorization === `Bearer ${second}` ? 400 : 401,
            values.flatMap(written).join(' | '),
          );
        const answer = await send(platform);
        expect(answer).toMatchObject({ kind: 'answered', response: { status: 400 } });
        expect([tokenAt(0), tokenAt(1)]).toEqual([fresh, second]);
        for (const value of [access, ...values])
          for (const form of secretForms(value))
            expect(textOf(answer).includes(form), form).toBe(false);
      },
    );

    it('refuses a body that holds the credential', async () => {
      const { access } = await putManager('meta');
      const call = callOf('meta', 'createAccount');
      const body = JSON.stringify({ name: Buffer.from(access).toString('base64') });
      await expect(sendManager({ ...call, request: { ...call.request, body } })).rejects.toThrow(
        new TypeError('advertising request: a credential in the body'),
      );
      nothingSent();
    });
  });

  describe('under a fake', () => {
    const fake = vi.fn(async (): Promise<SendAnswer> => ({ kind: 'lost', code: 'faked' }));
    beforeEach(() => {
      fake.mockClear();
      vi.stubEnv('ADS_MANAGER_PRIVATE_KEY', '');
      setFakeWire(fake);
    });

    it('managerOf names the ready row, else a made-up manager; without a fake null', async () => {
      const made = { externalId: 'fake-manager-meta', billingId: null };
      expect(await managerOf('meta')).toEqual(made);
      await putManager('meta', { state: 'failed' });
      expect(await managerOf('meta')).toEqual(made);
      setFakeWire(null);
      expect(await managerOf('meta')).toBeNull();
      await putManager('meta');
      const ready = { externalId: MANAGERS.meta, billingId: 'billing-1' };
      expect(await managerOf('meta')).toEqual(ready);
      setFakeWire(fake);
      expect(await managerOf('meta')).toEqual(ready);
      expect(await managerOf('amazon')).toBeNull();
    });

    it.each(PLATFORMS)('%s: answers a managed row and a manager call', async (platform) => {
      const manager = `fake-manager-${platform}`;
      const parentExternalId = PLATFORMS.indexOf(platform) === 4 ? null : manager;
      expect(await send(platform, { parentExternalId })).toEqual({ kind: 'lost', code: 'faked' });
      const call = callOf(platform, 'findAccounts');
      const text = JSON.stringify(call.request).replaceAll(MANAGERS[platform], manager);
      const request = JSON.parse(text) as WireRequest;
      const said = call.accountOf(call.request);
      const accountOf = () => (said === null ? null : manager);
      expect(await sendManager({ ...call, request, accountOf })).toEqual({
        kind: 'lost',
        code: 'faked',
      });
      expect(fake.mock.calls).toEqual([
        [platform, READS[platform].request],
        [platform, request],
      ]);
      nothingSent();
    });

    it('the checks before it still run', async () => {
      const row = managedRow('meta', { parentExternalId: '99' });
      await wrongAccount(a, 'meta', () => sendWire(inputFor(a, row)), 'parent', row.id);
      await wrongAccount(a, 'meta', () => sendManager(callOf('meta', 'findAccounts')), 'manager');
      expect(fake).not.toHaveBeenCalled();
    });
  });
});
