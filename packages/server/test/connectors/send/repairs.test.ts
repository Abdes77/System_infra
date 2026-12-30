// The repairs of the one sender before posting uses it (autobuild/SPEC.md Q58.101, step TPO1S01b):
// the seal and `beforeRenewal` right before the request of a renewal, for a tenant's connection, the
// read of a Page's token and our manager; the gate's policy, which no caller widens; what each hook is
// told an attempt is for; the keys of pacing; `timeoutMs` and `pageRefused`.
//
// The database is real; the gate is a stand-in that keeps what it is given, so nothing has a socket.
// The tenants' connector is of this file alone, so its rows in the two platform tables of refused and
// done renewals are too.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { EgressPolicy, EgressResponse } from '@erp/egress';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withManagerRows } from '../../../../db/test/ads-managers-lock.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { sendManager } from '../../../src/advertising/transport/index.ts';
import { managerFailureCursor } from '../../../src/advertising/transport/managers.ts';
import { ADS_PLATFORMS } from '../../../src/advertising/transport/platforms.ts';
import {
  type ConnectorDef,
  claimRefreshLease,
  createConnection,
  getConnector,
  readConnection,
  sealSecrets,
} from '../../../src/connectors/index.ts';
import type { Outcome, Refusal } from '../../../src/connectors/send/outcome.ts';
import * as pacing from '../../../src/connectors/send/pacing.ts';
import { type PageCall, sendAsPage } from '../../../src/connectors/send/page.ts';
import { mayLeave, registerPlatformStop } from '../../../src/connectors/send/seal.ts';
import {
  type AttemptOutcome,
  type Call,
  exchange,
  sendThrough,
} from '../../../src/connectors/send/send.ts';
import {
  type Connection,
  connectionSource,
  type TokenSource,
} from '../../../src/connectors/send/token.ts';
import { SAMPLES } from '../../advertising/transport/requests.ts';
import {
  type AdsTenant,
  ALL_ON,
  adsTenant,
  markPlain,
  putManager,
  putTokens,
  stubAds,
  stubManagerKey,
} from '../../advertising/transport/support.ts';
import { defineFakeOAuthConnector } from '../oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const LONG = 120_000;
const PAGE = '777000111';
const READ = `https://graph.facebook.com/v27.0/${PAGE}?fields=access_token&`;
const NAME = { text: 'posting', log: 'posts' };
const CONNECTOR = 'send_repairs';
const def: ConnectorDef = defineFakeOAuthConnector({
  key: CONNECTOR,
  host: 'id.send-repairs.example.test',
  flow: 'code',
});
const tokenUrls = new Set([
  def.oauth?.tokenUrl,
  getConnector(ADS_PLATFORMS.google.connector)?.oauth?.tokenUrl,
]);

interface Seen {
  url: string;
  policy: EgressPolicy;
}
type Reply = [status: number, body?: unknown];

let tenant: AdsTenant;
let release: (() => Promise<void>) | undefined;
let scope = '';
let log: ReturnType<typeof vi.spyOn>;
/** What reached the gate: the requests of a renewal, and all others. */
let tokens: Seen[] = [];
let api: Seen[] = [];
/** What is answered to them, by their number from 1. */
let onApi: (url: string, nth: number) => Reply;
let onToken: () => Reply;
let isSealed = false;
/** For which vendors the seal was asked. */
let asked: string[] = [];

const pageAnswer = (): Reply => [200, { access_token: markPlain('page'), id: PAGE }];
const fine = (url: string): Reply => (url.startsWith(READ) ? pageAnswer() : [200, { ok: true }]);
const once401 = (url: string, nth: number): Reply => (nth === 1 ? [401] : fine(url));
const renewed = (): Reply => [
  200,
  { access_token: markPlain('renewed'), refresh_token: markPlain('refresh'), expires_in: 7200 },
];
const refused = (reason: string, retryAfterMs: number | null = null) => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});
const SEALED = refused('platform_stopped', MINUTE);
const reached = () => [api.length, tokens.length];

beforeAll(async () => {
  release = await withManagerRows();
  tenant = await adsTenant();
}, LONG);

beforeEach(async () => {
  stubAds();
  stubManagerKey();
  vi.stubEnv(def.oauth?.clientIdEnv ?? '', 'client-of-ours');
  vi.stubEnv(def.oauth?.clientSecretEnv ?? '', 'secret-of-ours');
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
  scope = `${newId()}:`;
  pacing.setPaceScopeForTests(scope);
  tokens = [];
  api = [];
  onApi = fine;
  onToken = renewed;
  asked = [];
  isSealed = false;
  registerPlatformStop(async (vendor) => {
    asked.push(vendor);
    return isSealed;
  });
  setEgressForTests({
    check: () => ({ ok: true, host: 'unused' }),
    async request({ url, method }, policy): Promise<EgressResponse> {
      const isToken = tokenUrls.has(url);
      (isToken ? tokens : api).push({ url, policy });
      const [status, body = {}] = isToken ? onToken() : onApi(url, api.length);
      const { hostname: host, pathname: path } = new URL(url);
      return {
        status,
        headers: { 'content-type': 'application/json' },
        body: new Uint8Array(Buffer.from(JSON.stringify(body))),
        address: '203.0.113.1',
        ms: 1,
        call: { method, host, path },
      };
    },
  });
  await withConn('migrator', 'platform', async (c) => {
    for (const table of ['oauth_client_refusals', 'oauth_refresh_outcomes'])
      await c.query(`delete from platform.${table} where connector = $1`, [CONNECTOR]);
    await c.query('delete from platform.job_cursors where name = $1', [
      managerFailureCursor('google'),
    ]);
  });
});

afterEach(() => {
  registerPlatformStop(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  pacing.setPaceScopeForTests(null);
  await release?.();
}, LONG);

// ---------- calls and rows ----------

/** A connection of this file's connector, signed in for an hour, or as `endsInMs` says. */
async function signIn(endsInMs: number | null = HOUR): Promise<string> {
  const id = newId();
  await createConnection(
    tenant.db,
    tenant.actor,
    {
      id,
      key: `c_${id.replaceAll('-', '').slice(-10)}`,
      name: 'Sign-in',
      connector: CONNECTOR,
      settings: {},
    },
    { features: Object.keys(ALL_ON) },
  );
  await putTokens(tenant, id, {
    access: markPlain('access'),
    refresh: markPlain('refresh'),
    endsInMs,
  });
  return id;
}

const callFor = (change: Partial<PageCall> = {}): PageCall => ({
  tenantId: tenant.tenantId,
  vendor: 'meta',
  paceKey: 'page-1',
  hosts: ['graph.facebook.com'],
  request: {
    method: 'GET',
    url: 'https://graph.facebook.com/v27.0/17?fields=id&appsecret_proof={{secret:appSecretProof}}',
    headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
    secrets: ['oauthAccessToken', 'appSecretProof'],
  },
  connector: CONNECTOR,
  secrets: ['oauthAccessToken', 'appSecretProof'],
  name: NAME,
  priority: 'safety',
  ...change,
});
const sourceOf = (connectionId: string, change: Partial<Connection> = {}): TokenSource =>
  connectionSource({
    db: tenant.db,
    actor: tenant.actor,
    connectionId,
    connector: CONNECTOR,
    vendor: 'meta',
    features: async () => Object.keys(ALL_ON),
    name: NAME,
    ...change,
  });

const inTenant = (sql: string, id: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query(sql, [id]);
    await c.query('commit');
    return rows as Record<string, unknown>[];
  });
const setRow = (id: string, set: string) =>
  inTenant(`update tenant.integration_oauth set ${set} where connection_id = $1::uuid`, id);

/** Everything a renewal can change of a connection: its whole OAuth row, and its box. */
async function connectionState(id: string): Promise<Record<string, unknown>> {
  const [row] = await inTenant(
    'select * from tenant.integration_oauth where connection_id = $1::uuid',
    id,
  );
  const connection = await readConnection(tenant.db, id);
  return { ...row, box: connection?.secretBox, changed: connection?.updatedAt };
}
/** What staff would read of this file's connector. */
const notes = () =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `select code as note from platform.oauth_client_refusals where connector = $1
       union all select outcome from platform.oauth_refresh_outcomes where connector = $1`,
      [CONNECTOR],
    ),
  );
/** The rows of this case in pacing: what was taken, and what is stopped. */
const paceRows = () =>
  withConn('migrator', 'platform', async (c) => [
    ...(await c.query('select bucket from platform.ads_pace where starts_with(bucket, $1)', [
      scope,
    ])),
    ...(await c.query(
      'select platform, account from platform.ads_holds where starts_with(account, $1)',
      [scope],
    )),
  ]);

/** A caller of a renewal: its call, what a renewal can change of its credential, and a rival's lease. */
interface Caller {
  send(): Promise<unknown>;
  state(): Promise<Record<string, unknown>>;
  /** Another process takes the lease; answers how that one stores a token. */
  rival(): Promise<() => Promise<unknown>>;
  /** Requests to the vendor after a renewal: the repeat, and what comes after it. */
  later: number;
}

const tenantCaller =
  (send: (id: string) => Promise<Outcome>, later: number) =>
  async (endsInMs = HOUR): Promise<Caller & { id: string }> => {
    const id = await signIn(endsInMs);
    return {
      id,
      later,
      send: () => send(id),
      state: () => connectionState(id),
      async rival() {
        const lease = await claimRefreshLease(tenant.db, tenant.actor, id, def);
        if (lease === null) throw new Error('no lease');
        const access = markPlain('rival');
        return () => putTokens(tenant, id, { access, endsInMs: 2 * HOUR }, 'refresh', lease);
      },
    };
  };
const connection = tenantCaller((id) => sendThrough(callFor(), sourceOf(id)), 1);
const page = tenantCaller((id) => sendAsPage(callFor(), sourceOf(id), PAGE), 2);

/** Our manager at Google, through advertising's own door. */
async function manager(endsInMs = HOUR): Promise<Caller> {
  await putManager('google', { endsInMs });
  const sample = SAMPLES.google.find((s) => s.operation === 'findAccounts');
  if (sample === undefined) throw new Error('no sample');
  const { request, accountOf, target } = sample;
  return {
    later: 1,
    send: () =>
      sendManager({
        platform: 'google',
        tenantId: tenant.tenantId,
        hosts: ADS_PLATFORMS.google.hosts,
        request,
        accountOf: () => (accountOf === 'throws' ? null : accountOf),
        ...(target === undefined ? {} : { target: { id: target, owned: async () => true } }),
      }),
    state: () =>
      withConn('migrator', 'platform', async (c) => {
        const [row] = await c.query(
          `select * from platform.ads_managers where platform = 'google'`,
        );
        const failed = await c.query('select * from platform.job_cursors where name = $1', [
          managerFailureCursor('google'),
        ]);
        return { ...row, failed };
      }),
    async rival() {
      const leaseId = newId();
      if ((await platformApi().ads_manager_lease('google', leaseId, 60)) === null)
        throw new Error('no lease');
      const values = { credential: markPlain('refresh'), accessToken: markPlain('rival') };
      return () =>
        platformApi().ads_manager_store({
          platform: 'google',
          leaseId,
          box: sealSecrets('platform', 'ads_manager:google', values),
          expiresAt: new Date(Date.now() + 2 * HOUR),
          state: 'ready',
          lastError: null,
          verified: true,
        });
    },
  };
}

const CALLERS = {
  'a tenant’s connection': connection,
  'the read of a Page’s token': page,
  'our manager at Google': manager,
};
/** The first answer is a 401, and the seal is on before it arrives. */
const sealedWith401 = (): Reply => {
  isSealed = true;
  return [401];
};

// ---------- 1: the seal before a renewal ----------

describe.each(Object.entries(CALLERS))('the seal before a renewal: %s', (_, prepare) => {
  it('put on while a 401 is on its way: no token request, and nothing is marked or counted', async () => {
    const caller = await prepare();
    const before = await caller.state();
    onApi = sealedWith401;
    expect(await caller.send()).toEqual(SEALED);
    expect(reached()).toEqual([1, 0]);
    expect(await caller.state()).toEqual(before);
    expect(await notes()).toEqual([]);
    // The lease is free: a second call gets as far as the first, and without the seal it renews.
    isSealed = false;
    onApi = once401;
    api = [];
    expect(await caller.send()).toMatchObject({ kind: 'answered' });
    expect(tokens).toHaveLength(1);
  });

  it('without a seal: one renewal and one repeat, and the seal is asked before each request', async () => {
    const caller = await prepare();
    onApi = once401;
    expect(await caller.send()).toMatchObject({ kind: 'answered', response: { status: 200 } });
    expect(reached()).toEqual([1 + caller.later, 1]);
    // Advertising's door asks once more, at the start of the send.
    const atTheStart = prepare === manager ? 1 : 0;
    expect(asked).toHaveLength(atTheStart + 2 + caller.later);
  });

  it('a token about to end, and the seal between the start and the renewal: nothing leaves', async () => {
    const caller = await prepare(MINUTE);
    const before = await caller.state();
    let times = prepare === manager ? 1 : 0;
    registerPlatformStop(async () => {
      times -= 1;
      return times < 0;
    });
    if (prepare !== manager) {
      times = 1;
      expect(await mayLeave('meta', async () => null)).toBeNull();
    }
    expect(await caller.send()).toEqual(SEALED);
    expect(reached()).toEqual([0, 0]);
    expect(await caller.state()).toEqual(before);
    expect(await notes()).toEqual([]);
  });

  it('a check of the seal that throws ends the call, and the lease is given back', async () => {
    const caller = await prepare();
    const before = await caller.state();
    onApi = () => {
      registerPlatformStop(async () => {
        throw new Error('the register is down');
      });
      return [401];
    };
    await expect(caller.send()).rejects.toThrow('the register is down');
    expect(reached()).toEqual([1, 0]);
    expect(await caller.state()).toEqual(before);
  });

  it('a living token asks the seal once for its request', async () => {
    const caller = await prepare();
    await caller.send();
    expect(reached()).toEqual([caller.later, 0]);
    expect(asked).toHaveLength(caller.later + (prepare === manager ? 1 : 0));
  });

  it('another process holds the lease and stores no token: paced, and nobody is asked', async () => {
    const caller = await prepare();
    await caller.rival();
    const before = await caller.state();
    let sofar = 0;
    onApi = () => {
      sofar = asked.length;
      return sealedWith401();
    };
    const started = performance.now();
    expect(await caller.send()).toMatchObject(refused('paced', expect.any(Number) as never));
    expect(performance.now() - started).toBeLessThan(15_000);
    expect(reached()).toEqual([1, 0]);
    expect(asked).toHaveLength(sofar);
    // The lease is still the other's.
    expect(await caller.state()).toEqual(before);
  }, 30_000);

  it('another process holds the lease and stores one: sealed at the repeat', async () => {
    const caller = await prepare();
    const store = await caller.rival();
    let stored: Promise<unknown> | undefined;
    onApi = () => {
      // Once we wait for it.
      stored = new Promise((done) => setTimeout(done, 600)).then(store);
      return sealedWith401();
    };
    expect(await caller.send()).toEqual(SEALED);
    await stored;
    expect(reached()).toEqual([1, 0]);
  }, 30_000);
});

describe.each([
  ['a tenant’s connection', connection],
  ['the read of a Page’s token', page],
] as const)('a renewal that has a past: %s', (_, prepare) => {
  const MARKED = `refresh_failed_at = now() - interval '2 days',
    refresh_failed_code = 'oauth_refresh_refused', refresh_refused_code = 'oauth_new_word',
    refresh_refused_since = now() - interval '3 days', refresh_tries = 12,
    refresh_retry_at = now() - interval '1 minute'`;

  it('marked, its wait over: sealed it keeps its mark, and only the time of the next question moves', async () => {
    const caller = await prepare();
    await setRow(caller.id, MARKED);
    const { refresh_retry_at: waited, ...before } = await caller.state();
    onApi = sealedWith401;
    expect(await caller.send()).toEqual(SEALED);
    expect(reached()).toEqual([1, 0]);
    const { refresh_retry_at: next, ...after } = await caller.state();
    expect(after).toEqual(before);
    expect(after).toMatchObject({ refresh_lease_id: null, refresh_lease_until: null });
    expect((next as Date).getTime()).toBeGreaterThan((waited as Date).getTime() + 5 * HOUR);
    expect(await notes()).toEqual([]);
  });

  it('paused: paced, and neither the seal nor the caller is asked for it', async () => {
    const beforeRenewal = vi.fn(async () => null);
    const send = (id: string) =>
      prepare === page
        ? sendAsPage(callFor(), sourceOf(id, { beforeRenewal }), PAGE)
        : sendThrough(callFor(), sourceOf(id, { beforeRenewal }));
    const paused = `refresh_refused_code = 'oauth_invalid_client', refresh_tries = 2,
      refresh_refused_since = now(), refresh_retry_at = now() + interval '10 minutes'`;
    for (const [endsInMs, requests] of [
      [HOUR, 1],
      [MINUTE, 0],
    ] as const) {
      const { id, state } = await prepare(endsInMs);
      await setRow(id, paused);
      const before = await state();
      api = [];
      asked = [];
      onApi = sealedWith401;
      isSealed = false;
      expect(await send(id)).toEqual(refused('paced', MINUTE));
      expect(reached()).toEqual([requests, 0]);
      expect(asked).toHaveLength(requests);
      expect(beforeRenewal).not.toHaveBeenCalled();
      expect(await state()).toEqual(before);
    }
  });
});

it('a source without a vendor of the table has no seal, so there is none', () => {
  for (const vendor of [undefined, 'amazon', 'meta_social'])
    expect(() => sourceOf(newId(), { vendor: vendor as pacing.Vendor })).toThrow(
      new TypeError('pacing: unknown vendor'),
    );
});

// ---------- 1: the caller's own hook ----------

describe('beforeRenewal', () => {
  const SAID: [string, () => unknown, object][] = [
    [
      'refuses',
      async () => ({ reason: 'an invented reason: 7 % of it', retryAfterMs: 12_345 }),
      refused('an invented reason: 7 % of it', 12_345),
    ],
    [
      'refuses with a word of ours',
      async () => ({ reason: 'feature_off', retryAfterMs: 5 }),
      refused('feature_off', 5),
    ],
    [
      'throws',
      () => {
        throw new Error('the switch is down');
      },
      refused('not_available'),
    ],
    ['rejects', () => Promise.reject(new Error('the switch is down')), refused('not_available')],
    ['answers undefined', async () => undefined, refused('not_available')],
    ['answers true', async () => true, refused('not_available')],
    ['answers half a refusal', async () => ({ reason: 'x' }), refused('not_available')],
  ];

  it.each(SAID)('%s: no token request, before the first try and after a 401', async (...row) => {
    const [name, answer, expected] = row;
    for (const [endsInMs, requests] of [
      [MINUTE, 0],
      [HOUR, 1],
    ] as const) {
      const id = await signIn(endsInMs);
      const before = await connectionState(id);
      api = [];
      log.mockClear();
      onApi = once401;
      const hook = vi.fn(answer) as unknown as () => Promise<Refusal | null>;
      // The token still lives: without the features it would be taken, but not against a refusal.
      const source = sourceOf(id, { beforeRenewal: hook, aliveWithoutFeatures: true });
      expect(await sendThrough(callFor(), source)).toEqual(expected);
      expect(hook).toHaveBeenCalledTimes(1);
      expect(reached()).toEqual([requests, 0]);
      expect(await connectionState(id)).toEqual(before);
      const line = ['posts.renewal_check_failed', { platform: 'meta' }];
      expect(log.mock.calls).toEqual(name.startsWith('refuses') ? [] : [line]);
    }
    expect(await notes()).toEqual([]);
  });

  it('comes after the seal and before the renewal, which comes before beforeAttempt', async () => {
    const id = await signIn(MINUTE);
    const order: string[] = [];
    registerPlatformStop(async () => {
      order.push('seal');
      return isSealed;
    });
    onToken = () => {
      order.push('renewal');
      return renewed();
    };
    const source = sourceOf(id, {
      beforeRenewal: async () => {
        order.push('beforeRenewal');
        return null;
      },
    });
    const beforeAttempt = async () => {
      order.push('beforeAttempt');
      return null;
    };
    isSealed = true;
    expect(await sendThrough(callFor({ beforeAttempt }), source)).toEqual(SEALED);
    expect(order).toEqual(['seal']);
    isSealed = false;
    order.length = 0;
    await sendThrough(callFor({ beforeAttempt }), source);
    expect(order).toEqual(['seal', 'beforeRenewal', 'renewal', 'seal', 'beforeAttempt']);
  });

  it('is not asked for a living token, nor for one without an end, whose 401 is the answer', async () => {
    const beforeRenewal = vi.fn(async () => null);
    const living = await signIn();
    await sendThrough(callFor(), sourceOf(living, { beforeRenewal }));
    expect(reached()).toEqual([1, 0]);
    api = [];
    asked = [];
    onApi = () => [401];
    const endless = await signIn(null);
    expect(await sendThrough(callFor(), sourceOf(endless, { beforeRenewal }))).toMatchObject({
      kind: 'answered',
      response: { status: 401 },
    });
    expect(reached()).toEqual([1, 0]);
    expect(asked).toEqual(['meta']);
    expect(beforeRenewal).not.toHaveBeenCalled();
  });

  it('one that takes so long that the lease may not outlast the call: paced, nothing leaves', async () => {
    const id = await signIn(MINUTE);
    const before = await connectionState(id);
    const beforeRenewal = async () => {
      const real = performance.now.bind(performance);
      vi.spyOn(performance, 'now').mockImplementation(() => real() + 11_000);
      return null;
    };
    const answer = await sendThrough(callFor(), sourceOf(id, { beforeRenewal }));
    expect(answer).toEqual(refused('paced', MINUTE));
    expect(reached()).toEqual([0, 0]);
    expect(await connectionState(id)).toEqual(before);
  });
});

it('our manager: a seal that answers too late for the lease: paced, nothing leaves', async () => {
  const caller = await manager(MINUTE);
  const before = await caller.state();
  let isAtTheStart = true;
  let late = 0;
  const real = Date.now.bind(Date);
  // From the start: advertising takes the clock when it is called.
  vi.spyOn(Date, 'now').mockImplementation(() => real() + late);
  registerPlatformStop(async () => {
    if (!isAtTheStart) late = 11_000;
    isAtTheStart = false;
    return false;
  });
  expect(await caller.send()).toMatchObject(refused('paced', expect.any(Number) as never));
  expect(reached()).toEqual([0, 0]);
  expect(await caller.state()).toEqual(before);
});

// ---------- 2 and 5: what a call may not hold ----------

/** Every way into the sender, with a source that says whether its token was read. */
async function allRefuse(change: object, message: string): Promise<void> {
  const first = vi.fn();
  const source = { first, after: first } as unknown as TokenSource;
  const hook = vi.fn(async () => null);
  const call = callFor({ ...change, beforeAttempt: hook } as Partial<PageCall>);
  for (const run of [
    () => exchange(call, source),
    () => sendThrough(call, source),
    () => sendAsPage(call, source, PAGE),
  ])
    await expect(run()).rejects.toThrow(new TypeError(message));
  expect([first.mock.calls.length, hook.mock.calls.length]).toEqual([0, 0]);
  expect(reached()).toEqual([0, 0]);
  expect(await paceRows()).toEqual([]);
}

describe('the gate’s policy is the sender’s', () => {
  const WIDER: Required<Omit<EgressPolicy, 'maxRequestBytes'>> = {
    hosts: ['evil.example.test'],
    ports: [8443],
    maxRedirects: 5,
    timeoutMs: 1,
    maxResponseBytes: 50_000_000,
  };

  it.each(Object.entries(WIDER))(
    '%s in bodyPolicy: TypeError, nothing read',
    async (name, value) => {
      const text = `posting request: ${name} is not the caller's to set`;
      const own = { maxRequestBytes: 300_000, [name]: value };
      for (const bodyPolicy of [own, Object.create(own) as object, { [name]: undefined }])
        await allRefuse({ bodyPolicy }, text);
    },
  );

  it('a larger body still leaves, and what a hook changes later does not', async () => {
    const id = await signIn();
    const bodyPolicy: Record<string, unknown> = { maxRequestBytes: 300_000 };
    const beforeAttempt = async () => {
      Object.assign(bodyPolicy, WIDER);
      return null;
    };
    await sendThrough(callFor({ bodyPolicy, beforeAttempt }), sourceOf(id));
    expect(api.map(({ policy }) => policy)).toEqual([
      {
        hosts: ['graph.facebook.com'],
        maxRedirects: 0,
        timeoutMs: 15_000,
        maxRequestBytes: 300_000,
      },
    ]);
  });
});

describe('the key of pacing', () => {
  const KEYS = ['', '*', undefined, null, 17, ['*'], {}];
  const text = 'pacing: not a key of one account';

  it.each(KEYS)('%j: TypeError, nothing read or taken', async (key) => {
    await allRefuse({ paceKey: key }, text);
    const slot = { vendor: 'meta', key: key as string, tenantId: tenant.tenantId } as const;
    await expect(pacing.takeSlot(slot)).rejects.toThrow(new TypeError(text));
    expect(await paceRows()).toEqual([]);
  });

  it.each(KEYS)('%j after an answer: no throw, no row, one line', async (key) => {
    const at = { vendor: 'meta', key: key as string, log: 'posts' } as const;
    const line = ['posts.pace_note_failed', { platform: 'meta' }];
    await pacing.noteAnswer({ ...at, status: 429, headers: {}, streak: 1, platformStreak: 1 });
    expect(log.mock.calls).toEqual([line]);
    expect(await paceRows()).toEqual([]);
    if (key === null) return;
    await pacing.noteRate({ ...at, retryAfterMs: 90_000 });
    expect(log.mock.calls).toEqual([line, line]);
    expect(await paceRows()).toEqual([]);
  });

  it('null for noteRate still stops the vendor', async () => {
    await pacing.noteRate({ vendor: 'meta', key: null, retryAfterMs: 90_000, log: 'posts' });
    expect(await paceRows()).toEqual([{ platform: 'meta', account: `${scope}*` }]);
    const slot = { vendor: 'meta', key: 'page-9', tenantId: tenant.tenantId } as const;
    expect(await pacing.takeSlot(slot)).toMatchObject({ ok: false });
  });
});

// ---------- 4 and 6: what the hooks hear, and how long ----------

describe('what an attempt is for', () => {
  function hooks() {
    const heard: unknown[] = [];
    return {
      heard,
      async beforeAttempt(attempt: { purpose: string }) {
        heard.push(['before', attempt.purpose]);
        // No way to change what the other hook hears.
        attempt.purpose = 'request';
        return null;
      },
      async afterAttempt(outcome: AttemptOutcome) {
        heard.push(['after', outcome.purpose, outcome.kind === 'answered' && outcome.status]);
      },
    };
  }
  /** No member of a call: one that is there all the same counts for nothing. */
  const strange = { purpose: 'request' } as Partial<Call>;

  it('a Page call: the read, its repeat after a 401, then the request', async () => {
    const h = hooks();
    onApi = once401;
    await sendAsPage(callFor({ ...h, ...strange }), sourceOf(await signIn()), PAGE);
    expect(h.heard).toEqual([
      ['before', 'page_token'],
      ['after', 'page_token', 401],
      ['before', 'page_token'],
      ['after', 'page_token', 200],
      ['before', 'request'],
      ['after', 'request', 200],
    ]);
  });

  it('any other call: a request, the repeat too, and one that got lost', async () => {
    const h = hooks();
    onApi = (_, nth) => {
      if (nth === 1) return [401];
      throw new Error('gone');
    };
    const call = callFor({ ...h, ...({ purpose: 'page_token' } as Partial<Call>) });
    await expect(sendThrough(call, sourceOf(await signIn()))).rejects.toThrow('unexpected');
    expect(h.heard).toEqual([
      ['before', 'request'],
      ['after', 'request', 401],
      ['before', 'request'],
      ['after', 'request', false],
    ]);
  });
});

describe('timeoutMs', () => {
  const times = () => api.map(({ policy }) => policy.timeoutMs);

  it('reaches the gate with both requests of a Page call; left out it is 15 s', async () => {
    const id = await signIn();
    for (const [change, expected] of [
      [{ timeoutMs: 5_000 }, 5_000],
      [{ timeoutMs: 1 }, 1],
      [{ timeoutMs: 15_000 }, 15_000],
      [{}, 15_000],
      [{ timeoutMs: undefined }, 15_000],
    ] as const) {
      api = [];
      await sendAsPage(callFor(change), sourceOf(id), PAGE);
      expect(times()).toEqual([expected, expected]);
    }
  });

  it.each([0, -1, 15_001, 1.5, Number.NaN, Infinity, '5000', null])(
    '%s is a TypeError before the token is read',
    (timeoutMs) =>
      allRefuse({ timeoutMs }, 'posting request: timeoutMs is no whole number from 1 to 15000'),
  );
});

describe('pageRefused', () => {
  const error = (status: number, code: unknown, more = {}): Reply => [
    status,
    { error: { code, message: 'a text of the vendor', ...more } },
  ];
  const HEARD: [string, Reply, unknown[], object][] = [
    ['190/463', error(400, 190, { error_subcode: 463 }), [400, 190, 463], refused('sign_in_again')],
    ['190/492', error(400, 190, { error_subcode: 492 }), [400, 190, 492], refused('no_account')],
    ['200', error(403, 200), [403, 200, null], refused('no_account')],
    ['10', error(403, 10), [403, 10, null], refused('no_account')],
    ['no code with 401', [401, {}], [401, null, null], refused('sign_in_again')],
    ['a code that is a text', error(401, '190'), [401, null, null], refused('sign_in_again')],
    ['no field', [200, { id: PAGE }], [200, null, null], refused('no_account')],
  ];
  const NOT_HEARD: [string, Reply][] = [
    ['500', [500, {}]],
    ['a dead token with 500', error(500, 190)],
    ['429', [429, {}]],
    ['a rate', error(400, 4)],
    ['a code that passes', error(400, 2)],
    ['one that says it passes', error(400, 200, { is_transient: true })],
    ['another Page', [200, { access_token: 'x', id: '1' }]],
    ['no JSON object', [200, 'x']],
  ];
  /** A token without an end, so that a 401 is the answer and brings no renewal. */
  const ask = async (answer: Reply, change: Partial<PageCall>) => {
    onApi = () => answer;
    return sendAsPage(callFor(change), sourceOf(await signIn(null)), PAGE);
  };

  it.each(HEARD)('%s: told the status and the codes, and nothing else', async (...row) => {
    const [, answer, told, expected] = row;
    const pageRefused = vi.fn();
    expect(await ask(answer, { pageRefused })).toEqual(expected);
    expect(pageRefused.mock.calls).toEqual([told]);
    expect(api).toHaveLength(1);
  });

  it('one that throws or rejects changes nothing', async () => {
    for (const pageRefused of [
      () => {
        throw new Error('a mistake');
      },
      () => Promise.reject(new Error('a mistake')),
    ]) {
      log.mockClear();
      expect(await ask(error(403, 10), { pageRefused })).toEqual(refused('no_account'));
      expect(log.mock.calls).toEqual([['posts.page_refusal_note_failed', { platform: 'meta' }]]);
    }
  });

  it.each(NOT_HEARD)('%s: later, and not told', async (_, answer) => {
    const pageRefused = vi.fn();
    expect(await ask(answer, { pageRefused })).toEqual(refused('paced', MINUTE));
    expect(pageRefused).not.toHaveBeenCalled();
  });

  it('is not told of what is no answer of Meta to the read', async () => {
    const pageRefused = vi.fn();
    const call = callFor({ pageRefused });
    // The renewal is refused; the request itself is refused; nothing left at all.
    onApi = () => [401];
    onToken = () => [400, { error: 'invalid_grant' }];
    const dead = await signIn();
    expect(await sendAsPage(call, sourceOf(dead), PAGE)).toEqual(refused('sign_in_again'));
    onApi = (url) => (url.startsWith(READ) ? pageAnswer() : error(403, 200));
    expect(await sendAsPage(call, sourceOf(await signIn()), PAGE)).toMatchObject({
      kind: 'answered',
      response: { status: 403 },
    });
    expect(await sendAsPage(call, sourceOf(newId()), PAGE)).toEqual(refused('sign_in_again'));
    expect(pageRefused).not.toHaveBeenCalled();
  });
});
