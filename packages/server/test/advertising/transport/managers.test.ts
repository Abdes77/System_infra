// Our manager credentials on the client side (autobuild/SPEC.md Q41.411, step TADHS09): a credential
// staff handed over is opened, sealed, turned into an access token, kept fresh, checked and
// renewed, by `managerAccess` and by the cron entry `ads-managers`. The rows are the real ones of
// `platform.ads_managers`, under the lock its test files share; the vendors are the fakes of
// `ads-fake.ts`, with the real gate. Each "process" has a memory, a clock, log lines and database
// connections of its own.
//
// After every case the log lines, the console, the errors, the answers (without the access token
// they are for), the rows and the cursors are searched for every secret the case used, in every
// form of `needles.ts`.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { format } from 'node:util';
import { type AdsManager, type PlatformApi, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type Egress, EgressError, type EgressErrorCode, type EgressResponse } from '@erp/egress';
import { CompactEncrypt, importJWK } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withManagerRows } from '../../../../db/test/ads-managers-lock.ts';
import {
  type ManagerAccess,
  type ManagerMemory,
  type ManagerOptions,
  managerAccess,
  managerFailureCursor,
  managerMemory,
  managerOf,
  noteManagerVerified,
} from '../../../src/advertising/transport/managers.ts';
import {
  ADS_MANAGERS_JOB,
  adsManagersJob,
} from '../../../src/advertising/transport/managers-job.ts';
import type { AdsPlatform } from '../../../src/advertising/transport/wire-types.ts';
import { openSecrets, type SecretBox } from '../../../src/connectors/index.ts';
import { type Budget, jobs } from '../../../src/cron.ts';
import { adsConnector, startAdsVendor } from '../../connectors/ads-fake.ts';
import { formsOf, foundIn, type Needle } from '../../connectors/needles.ts';
import type { FakeVendor } from '../../connectors/oauth-fake.ts';

type Platform = Exclude<AdsPlatform, 'amazon'>;
type Refreshable = 'google' | 'microsoft' | 'linkedin';
const REFRESHABLE: Refreshable[] = ['google', 'microsoft', 'linkedin'];
const ENDLESS = ['meta', 'tiktok'] as const;
const PLATFORMS: Platform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const TENANT = '0a1b2c3d-0000-4000-8000-00000000abcd';
const EXTERNAL = 'manager-100';
const KEY_ALG = 'ECDH-ES+A256KW';
const MASTER_1 = `t1:${Buffer.alloc(32, 1).toString('base64')}`;
const MASTER_2 = `t2:${Buffer.alloc(32, 2).toString('base64')}`;

const encoded = (jwk: object) => Buffer.from(JSON.stringify(jwk)).toString('base64url');
function newPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    publicJwk: publicKey.export({ format: 'jwk' }),
    privateJwk: privateKey.export({ format: 'jwk' }),
  };
}
const PAIR = newPair();

const sql = (text: string, params: unknown[] = [], role: 'migrator' | 'admin' = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));

// ---- what must never show ----

let planted: Needle[] = [];
let seen: string[] = [];
const plant = (name: string, value: string): string => {
  planted.push(...formsOf(name, value));
  return value;
};
const newSecret = (name: string) =>
  plant(name, `marked-${name}-${randomBytes(18).toString('hex')}`);

// ---- the vendors ----

const vendors = {} as Record<Refreshable, FakeVendor>;
const connector = (platform: Refreshable) => adsConnector(`${platform}_ads`);
/** The token requests a vendor received. */
const asked = (platform: Refreshable) => vendors[platform].requests.length;
/** A refresh token the vendor knows. */
function vendorCredential(platform: Refreshable): string {
  const credential = newSecret(`refresh-${platform}`);
  (vendors[platform].live.refresh as Set<string>).add(credential);
  return credential;
}
const credentialFor = (platform: Platform): string =>
  platform === 'meta' || platform === 'tiktok'
    ? newSecret(`endless-${platform}`)
    : vendorCredential(platform);

/** The gate to the three vendors; each request goes to the vendor of its host. */
const realGate: Egress = {
  check: () => {
    throw new Error('not used');
  },
  request(req, policy) {
    const host = new URL(req.url).hostname;
    const vendor = REFRESHABLE.find((p) => {
      const { hosts } = connector(p);
      return 'fixed' in hosts && hosts.fixed.includes(host);
    });
    if (vendor === undefined) throw new Error(`no vendor at ${host}`);
    return vendors[vendor].gate.request(req, policy);
  },
};
/** The same gate with something done before the request leaves or after its answer came. */
const gateWith = (steps: {
  before?: () => Promise<void>;
  after?: (res: EgressResponse) => Promise<EgressResponse | undefined>;
}): Egress => ({
  ...realGate,
  async request(req, policy) {
    await steps.before?.();
    const res = await realGate.request(req, policy);
    return (await steps.after?.(res)) ?? res;
  },
});
/** A gate that counts its requests and fails each one. */
function brokenGate(fail: () => unknown) {
  let count = 0;
  const gate: Egress = {
    ...realGate,
    async request() {
      count += 1;
      throw fail();
    },
  };
  return { gate, count: () => count };
}

// ---- the rows ----

interface InboxOptions {
  platform?: string;
  externalId?: string;
  jwk?: object;
}
/** What `advertisingManagers.setCredential` writes: the credential for this side's public key. */
async function inboxFor(platform: string, credential: string, over: InboxOptions = {}) {
  return new CompactEncrypt(new TextEncoder().encode(credential))
    .setProtectedHeader({
      alg: KEY_ALG,
      enc: 'A256GCM',
      platform: over.platform ?? platform,
      externalId: over.externalId ?? EXTERNAL,
    })
    .encrypt(await importJWK(over.jwk ?? PAIR.publicJwk, KEY_ALG));
}

/** The statement of the staff procedure (TADHS08), as `erp_admin`. */
const setInbox = (platform: Platform, inbox: string) =>
  sql(
    `insert into platform.ads_managers
       (platform, external_id, billing_id, inbox, state, set_by, set_at)
     values ($1, $2, 'billing-1', $3, 'received', $4::uuid, now())
     on conflict (platform) do update
       set external_id = excluded.external_id, billing_id = excluded.billing_id,
           inbox = excluded.inbox, state = excluded.state, set_by = excluded.set_by,
           set_at = excluded.set_at, box = null, expires_at = null, lease_id = null,
           lease_until = null, last_error = null, verified_at = null, check_requested_at = null,
           updated_at = now()`,
    [platform, EXTERNAL, inbox, newId()],
    'admin',
  );
const setCredential = async (platform: Platform, credential = credentialFor(platform)) => {
  await setInbox(platform, await inboxFor(platform, credential));
  return credential;
};
const askCheck = (platform: Platform) =>
  sql('update platform.ads_managers set check_requested_at = now() where platform = $1', [
    platform,
  ]);

const rowOf = async (platform: Platform): Promise<AdsManager> => {
  const row = await platformApi('client').ads_manager_get(platform);
  if (row === null) throw new Error(`no row of ${platform}`);
  return row;
};
const boxOf = async (platform: Platform, as: Platform = platform) =>
  openSecrets('platform', `ads_manager:${as}`, (await rowOf(platform)).box as unknown as SecretBox);
const allRows = async () =>
  JSON.stringify([
    await sql('select * from platform.ads_managers order by platform'),
    await sql(`select * from platform.job_cursors where name like 'ads.managers.%' order by name`),
  ]);

// ---- a process ----

type Api = NonNullable<ManagerOptions['platform']>;
const budget = (ms = 50_000): Budget => ({ remainingMs: () => ms, expired: () => ms <= 0 });
const T0 = Date.now();
let processes = 0;
/** `platformApi` of three copies of `@erp/db`, each with a connection pool of its own. */
const databases: PlatformApi[] = [];

/** A process of its own: memory, clock, log lines and database connections. */
function newProcess(over: { gate?: Egress; api?: Partial<Api>; memory?: ManagerMemory } = {}) {
  processes += 1;
  const real = databases[processes % databases.length] as PlatformApi;
  const calls: [string, ...unknown[]][] = [];
  const api = new Proxy({} as Api, {
    get: (_target, name: keyof Api) => {
      const call = (over.api?.[name] ?? real[name]) as (...args: unknown[]) => Promise<unknown>;
      return (...args: unknown[]) => {
        calls.push([name, ...args]);
        return call(...args);
      };
    },
  });
  const lines: string[] = [];
  const clock = { ms: T0 };
  const options: ManagerOptions = {
    now: () => new Date(clock.ms),
    platform: api,
    gate: over.gate ?? realGate,
    memory: over.memory ?? managerMemory(),
    log: (line) => {
      lines.push(line);
      seen.push(line);
    },
  };
  const job = adsManagersJob(options);
  return {
    clock,
    lines,
    calls,
    options,
    /** The names of the calls that write. */
    writes: () => calls.map(([name]) => name).filter((n) => !/_get$/.test(n)),
    run: (left?: number) => job.run(TENANT, budget(left)),
    async access(platform: AdsPlatform, not?: string): Promise<ManagerAccess> {
      const answer = await managerAccess(platform, { ...options, ...(not ? { not } : {}) });
      seen.push(JSON.stringify({ ...answer, accessToken: undefined }));
      if (answer.ok) plant(`access-${platform}`, answer.accessToken);
      return answer;
    },
  };
}

/** The token of an answer that must be good. */
function tokenOf(answer: ManagerAccess): string {
  if (!answer.ok) throw new Error(`refused: ${answer.reason}`);
  return answer.accessToken;
}
const refused = (reason: string, retryAfterMs: unknown = null) => ({
  ok: false,
  reason,
  retryAfterMs,
});
const paced = refused('paced', expect.any(Number));

let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await withManagerRows();
  for (let i = 0; i < 3; i++) {
    vi.resetModules();
    const copy = await import('@erp/db');
    expect(copy.platformApi).not.toBe(platformApi);
    databases.push(copy.platformApi('client'));
  }
  for (const platform of REFRESHABLE) {
    vendors[platform] = await startAdsVendor(
      connector(platform),
      'https://app.example.com/api/connections/oauth/callback',
    );
  }
}, 120_000);
afterAll(async () => {
  try {
    for (const vendor of Object.values(vendors)) await vendor.close();
  } finally {
    await release?.();
  }
});

beforeEach(async () => {
  planted = [];
  seen = [];
  await sql('delete from platform.ads_managers');
  await sql(`delete from platform.job_cursors where name like 'ads.managers.%'`);
  vi.stubEnv('TENANT_SECRETS_KEYS', MASTER_1);
  vi.stubEnv('ADS_MANAGER_PRIVATE_KEY', encoded(PAIR.privateJwk));
  plant('private key', String(PAIR.privateJwk.d));
  plant('master key', MASTER_1.slice(3));
  for (const platform of REFRESHABLE) {
    vendors[platform].reset();
    vendors[platform].stubClientEnv(connector(platform));
    plant(`client secret ${platform}`, vendors[platform].clientSecret);
  }
  for (const method of ['error', 'warn', 'log', 'info', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      seen.push(format(...args));
    });
  }
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  // What the vendors gave out counts too, used or not.
  for (const platform of REFRESHABLE) {
    const { access, refresh } = vendors[platform].live;
    for (const value of [...access, ...refresh]) plant(`token of ${platform}`, value);
  }
  expect(foundIn([...seen, await allRows()].join('\n'), planted)).toEqual([]);
  await sql(`delete from platform.job_cursors where name like 'ads.managers.%'`);
});

describe('a credential staff handed over', () => {
  it.each(REFRESHABLE)('%s: the job opens it, gets a token and seals both', async (platform) => {
    const credential = await setCredential(platform);
    const p = newProcess();
    await p.run();
    expect(asked(platform)).toBe(1);
    const form = new URLSearchParams(vendors[platform].requests[0]?.body);
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('refresh_token') === credential).toBe(true);
    const row = await rowOf(platform);
    expect(row).toMatchObject({ state: 'ready', inbox: null, lastError: null, leaseUntil: null });
    expect(row.verifiedAt).toBeInstanceOf(Date);
    expect(row.expiresAt?.getTime()).toBe(T0 + 3600 * SECOND);
    // The vendor rotated the refresh token: the new one is stored in the same write.
    const { credential: stored, accessToken } = await boxOf(platform);
    expect(stored !== credential && vendors[platform].live.refresh.has(stored ?? '')).toBe(true);
    expect(await managerOf(platform, p.options)).toEqual({
      externalId: EXTERNAL,
      billingId: 'billing-1',
    });
    const answer = await p.access(platform);
    expect(answer).toMatchObject({ ok: true, externalId: EXTERNAL, expiresAt: row.expiresAt });
    expect(tokenOf(answer) === accessToken).toBe(true);
    expect(asked(platform)).toBe(1);
    expect(p.lines).toEqual([]);
  });

  it('managerAccess opens it too, without waiting for the job', async () => {
    await setCredential('google');
    const p = newProcess();
    expect(await managerOf('google', p.options)).toBeNull();
    const token = tokenOf(await p.access('google'));
    expect(vendors.google.live.access.has(token)).toBe(true);
    expect(await rowOf('google')).toMatchObject({ state: 'ready', inbox: null });
  });

  it.each(ENDLESS)('%s: sealed without a request; verified by the first one', async (platform) => {
    const credential = await setCredential(platform);
    const p = newProcess({ gate: brokenGate(() => new Error('no request expected')).gate });
    await p.run();
    expect(await rowOf(platform)).toMatchObject({
      state: 'ready',
      inbox: null,
      expiresAt: null,
      verifiedAt: null,
      leaseUntil: null,
    });
    const answer = await p.access(platform);
    expect(answer).toMatchObject({ ok: true, externalId: EXTERNAL, expiresAt: null });
    expect(tokenOf(answer) === credential).toBe(true);
    expect(await noteManagerVerified(platform, p.options)).toBe(true);
    expect((await rowOf(platform)).verifiedAt).toBeInstanceOf(Date);
    expect(await noteManagerVerified(platform, p.options)).toBe(false);
    // A 401 for a token without an end: nothing can be refreshed, and the row stays.
    const before = await allRows();
    expect(await p.access(platform, credential)).toEqual(refused('sign_in_again'));
    expect(await allRows()).toBe(before);
    expect(p.lines).toEqual([]);
  });

  it.each(ENDLESS)(
    '%s: only the credential that was used is noted as verified',
    async (platform) => {
      const old = await setCredential(platform);
      const p = newProcess();
      await p.access(platform);
      // Staff put in another one, which is opened too, before the old one's answer is noted.
      const current = await setCredential(platform);
      await p.access(platform);
      expect(await rowOf(platform)).toMatchObject({ state: 'ready', verifiedAt: null });
      const note = (used: string, options = p.options) =>
        noteManagerVerified(platform, { ...options, used });
      expect(await note(old)).toBe(false);
      // And while it is noted: the new one ends the lease of the write.
      let next = '';
      const late = newProcess({
        api: {
          ads_manager_store: async (input) => {
            if (next === '') next = await setCredential(platform);
            return platformApi('client').ads_manager_store(input);
          },
        },
      });
      expect(await note(current, late.options)).toBe(false);
      expect(next).not.toBe('');
      expect(await rowOf(platform)).toMatchObject({ state: 'received', verifiedAt: null });
      await p.access(platform);
      expect(await rowOf(platform)).toMatchObject({ state: 'ready', verifiedAt: null });
      expect(await note(next)).toBe(true);
      const row = await rowOf(platform);
      expect(row).toMatchObject({ state: 'ready', leaseUntil: null, expiresAt: null });
      expect(row.verifiedAt).toBeInstanceOf(Date);
      expect((await boxOf(platform)).credential === next).toBe(true);
      expect(await note(next)).toBe(false);
    },
  );

  it('an answer without a refresh token or a lifetime keeps the old one, for an hour', async () => {
    const credential = await setCredential('google');
    const accessToken = newSecret('given');
    const p = newProcess({
      gate: gateWith({
        after: async (res) => ({
          ...res,
          body: new TextEncoder().encode(JSON.stringify({ access_token: accessToken })),
        }),
      }),
    });
    expect(tokenOf(await p.access('google')) === accessToken).toBe(true);
    expect((await boxOf('google')).credential === credential).toBe(true);
    expect((await rowOf('google')).expiresAt?.getTime()).toBe(T0 + 60 * MINUTE);
  });
});

describe('an inbox that is not for this row, or not for this side', () => {
  const failsWith = async (platform: Platform, error: string) => {
    const p = newProcess();
    await p.run();
    expect(await rowOf(platform)).toMatchObject({
      state: 'failed',
      lastError: error,
      inbox: null,
      box: null,
      leaseUntil: null,
    });
    expect(p.lines).toEqual([`ads.manager_failed ${platform}: ${error}`]);
    expect(await p.access(platform)).toEqual(refused('sign_in_again'));
    expect(await managerOf(platform, p.options)).toBeNull();
    // Nothing is left to try: an asked check is answered with the same error, once.
    await askCheck(platform);
    p.clock.ms += MINUTE;
    await p.run();
    expect(await rowOf(platform)).toMatchObject({ lastError: error, checkRequestedAt: null });
    expect(REFRESHABLE.map(asked)).toEqual([0, 0, 0]);
  };

  it('made for another platform', async () => {
    const inbox = await inboxFor('google', credentialFor('google'), { platform: 'linkedin' });
    await setInbox('google', inbox);
    await failsWith('google', 'inbox_mismatch');
  });

  it('made for another account', async () => {
    const inbox = await inboxFor('meta', credentialFor('meta'), { externalId: 'manager-1000' });
    await setInbox('meta', inbox);
    await failsWith('meta', 'inbox_mismatch');
  });

  it('moved from the row of another platform', async () => {
    await setCredential('microsoft');
    await setInbox('google', 'x');
    await sql(`update platform.ads_managers g set inbox = m.inbox
                 from platform.ads_managers m
                where g.platform = 'google' and m.platform = 'microsoft'`);
    await sql(`delete from platform.ads_managers where platform = 'microsoft'`);
    await failsWith('google', 'inbox_mismatch');
  });

  it('encrypted for another key', async () => {
    const inbox = await inboxFor('google', credentialFor('google'), { jwk: newPair().publicJwk });
    await setInbox('google', inbox);
    await failsWith('google', 'inbox_unreadable');
  });

  it('cut short', async () => {
    const inbox = await inboxFor('google', credentialFor('google'));
    await setInbox('google', inbox.slice(0, -8));
    await failsWith('google', 'inbox_unreadable');
  });

  it('with the algorithm `dir`', async () => {
    const inbox = await new CompactEncrypt(new TextEncoder().encode(credentialFor('google')))
      .setProtectedHeader({
        alg: 'dir',
        enc: 'A256GCM',
        platform: 'google',
        externalId: EXTERNAL,
      })
      .encrypt(randomBytes(32));
    await setInbox('google', inbox);
    await failsWith('google', 'inbox_unreadable');
  });

  it('with a token no header could carry', async () => {
    await setCredential('tiktok', `${newSecret('pasted')} and more`);
    await failsWith('tiktok', 'bad_shape');
  });
});

describe('the box', () => {
  it("does not open in another platform's row, and stays there unused", async () => {
    await setCredential('meta');
    await setCredential('tiktok');
    const p = newProcess();
    await p.run();
    await sql(`update platform.ads_managers t set box = m.box
                 from platform.ads_managers m
                where t.platform = 'tiktok' and m.platform = 'meta'`);
    const copied = (await rowOf('tiktok')).box;
    expect(await p.access('tiktok')).toEqual(refused('not_available'));
    expect(await rowOf('tiktok')).toMatchObject({
      state: 'failed',
      lastError: 'secrets_unavailable',
      box: copied,
    });
    expect(p.lines).toEqual(['ads.manager_failed tiktok: secrets_unavailable']);
    // Known now: neither another call nor the job writes again.
    const writes = p.writes().length;
    expect(await p.access('tiktok')).toEqual(refused('not_available'));
    p.clock.ms += MINUTE;
    await p.run();
    expect(p.writes()).toHaveLength(writes);
    expect(tokenOf(await p.access('meta'))).toBeTruthy();
  });

  it('is sealed again when its key is no longer the first, without asking the platform', async () => {
    await setCredential('google');
    await setCredential('meta');
    const p = newProcess();
    await p.run();
    const before = await rowOf('google');
    const values = await boxOf('google');
    vi.stubEnv('TENANT_SECRETS_KEYS', `${MASTER_2},${MASTER_1}`);
    p.clock.ms += MINUTE;
    await p.run();
    expect((await rowOf('meta')).box?.kid).toBe('t2');
    const after = await rowOf('google');
    expect(after).toMatchObject({
      state: 'ready',
      expiresAt: before.expiresAt,
      verifiedAt: before.verifiedAt,
    });
    expect(after.box?.kid).toBe('t2');
    expect(JSON.stringify(await boxOf('google')) === JSON.stringify(values)).toBe(true);
    expect(asked('google')).toBe(1);
    const writes = p.writes().length;
    p.clock.ms += MINUTE;
    await p.run();
    expect(p.writes()).toHaveLength(writes);
  });

  it('of a refused credential stays refused when it is sealed again', async () => {
    await setCredential('google', newSecret('dead'));
    const p = newProcess();
    await p.run();
    vi.stubEnv('TENANT_SECRETS_KEYS', `${MASTER_2},${MASTER_1}`);
    p.clock.ms += MINUTE;
    await p.run();
    const row = await rowOf('google');
    expect(row).toMatchObject({ state: 'failed', lastError: 'sign_in_again' });
    expect(row.box?.kid).toBe('t2');
    expect(asked('google')).toBe(1);
  });

  it('whose key is gone is kept, and used again when the key is back', async () => {
    await setCredential('google');
    await setCredential('meta');
    const p = newProcess();
    await p.run();
    vi.stubEnv('TENANT_SECRETS_KEYS', MASTER_2);
    p.clock.ms += MINUTE;
    await p.run();
    for (const platform of ['google', 'meta'] as const) {
      const row = await rowOf(platform);
      expect(row).toMatchObject({ state: 'failed', lastError: 'secrets_unavailable' });
      expect(row.box?.kid).toBe('t1');
      expect(await p.access(platform)).toEqual(refused('not_available'));
    }
    vi.stubEnv('TENANT_SECRETS_KEYS', `${MASTER_2},${MASTER_1}`);
    expect(tokenOf(await p.access('google'))).toBeTruthy();
    p.clock.ms += MINUTE;
    await p.run();
    expect(await rowOf('meta')).toMatchObject({ state: 'ready', lastError: null });
    expect(await rowOf('google')).toMatchObject({ state: 'ready', lastError: null });
  });
});

describe('the access token', () => {
  it('is used until 5 minutes before its end, then replaced; the refresh token rotates', async () => {
    await setCredential('google');
    const p = newProcess();
    const first = tokenOf(await p.access('google'));
    const { credential } = await boxOf('google');
    p.clock.ms = T0 + 55 * MINUTE - 1;
    expect(tokenOf(await p.access('google')) === first).toBe(true);
    expect(asked('google')).toBe(1);
    p.clock.ms = T0 + 55 * MINUTE;
    const second = tokenOf(await p.access('google'));
    expect(second !== first).toBe(true);
    expect(asked('google')).toBe(2);
    const form = new URLSearchParams(vendors.google.requests[1]?.body);
    expect(form.get('refresh_token') === credential).toBe(true);
    const box = await boxOf('google');
    expect(vendors.google.live.refresh.has(box.credential ?? '')).toBe(true);
    expect(box.accessToken === second).toBe(true);
    // The token of before goes on standing behind the access token, for the cleaning of answers.
    expect(box.madeWith === credential).toBe(true);
  });

  it('names the refresh token its access token was made with, also much later', async () => {
    const first = await setCredential('google');
    const p = newProcess();
    const behind = async () => {
      const madeFrom = new Set<string>();
      tokenOf(await managerAccess('google', { ...p.options, madeFrom }));
      return madeFrom;
    };
    const made = await behind();
    const { credential: second = '' } = await boxOf('google');
    expect(second !== first && made.size === 2 && made.has(first) && made.has(second)).toBe(true);
    // Read from the box, by a process that did not make it.
    const later = await behind();
    expect(asked('google')).toBe(1);
    expect(later.size === 2 && later.has(first) && later.has(second)).toBe(true);
    // Only the last one: what stands two refreshes back made no token that is still in use.
    p.clock.ms = T0 + 55 * MINUTE;
    const third = await behind();
    expect(asked('google')).toBe(2);
    expect(third.has(first) || !third.has(second)).toBe(false);
    // A vendor that keeps the refresh token leaves nothing beside it.
    vendors.google.mode.rotate = false;
    p.clock.ms = T0 + 110 * MINUTE;
    expect((await behind()).size).toBe(1);
    expect((await boxOf('google')).madeWith).toBeUndefined();
  });

  it('after a 401: a newer stored one is used, else one refresh is forced', async () => {
    await setCredential('microsoft');
    const a = newProcess();
    const b = newProcess();
    const old = tokenOf(await a.access('microsoft'));
    const next = tokenOf(await a.access('microsoft', old));
    expect(next !== old).toBe(true);
    expect(asked('microsoft')).toBe(2);
    // The other process still sent the old one: it takes what is stored.
    expect(tokenOf(await b.access('microsoft', old)) === next).toBe(true);
    expect(asked('microsoft')).toBe(2);
  });

  it('two processes and the job at once: one token request, one token', async () => {
    await setCredential('google');
    const slow = gateWith({ before: () => new Promise((done) => setTimeout(done, 400)) });
    const [a, b, c] = [
      newProcess({ gate: slow }),
      newProcess({ gate: slow }),
      newProcess({ gate: slow }),
    ];
    const [one, two] = await Promise.all([a.access('google'), b.access('google'), c.run()]);
    expect(asked('google')).toBe(1);
    expect(tokenOf(one) === tokenOf(two)).toBe(true);
    // The same for a 401 that both see.
    const old = tokenOf(one);
    const [three, four] = await Promise.all([a.access('google', old), b.access('google', old)]);
    expect(asked('google')).toBe(2);
    expect(tokenOf(three) !== old && tokenOf(three) === tokenOf(four)).toBe(true);
  });

  it.each([
    ['stored a token', null],
    ['was refused', { status: 400, error: 'invalid_grant' }],
    ['met an outage', { status: 503, error: 'temporarily_unavailable' }],
  ])(
    'another process %s between the read and the lease: no second request',
    async (_how, error) => {
      for (const caller of ['access', 'job'] as const) {
        vendors.google.reset();
        vendors.google.mode.error = error;
        await sql(`delete from platform.job_cursors where name like 'ads.managers.%'`);
        await setCredential('google');
        const other = newProcess();
        let done: ManagerAccess | undefined;
        const p = newProcess({
          api: {
            ads_manager_lease: async (...args) => {
              done = await other.access('google');
              return platformApi('client').ads_manager_lease(...args);
            },
          },
        });
        const answer = caller === 'job' ? await p.run() : await p.access('google');
        expect(asked('google')).toBe(1);
        if (caller === 'access') {
          const same = JSON.stringify(answer) === JSON.stringify(done);
          expect(same).toBe(true);
        }
        expect((await rowOf('google')).leaseUntil).toBeNull();
        expect(p.lines).toEqual([]);
      }
    },
  );

  it('a second caller waits at most 5 seconds for the holder, then is paced', async () => {
    await setCredential('google');
    const leaseId = newId();
    expect(await platformApi('client').ads_manager_lease('google', leaseId, 60)).not.toBeNull();
    const p = newProcess();
    const start = performance.now();
    expect(await p.access('google')).toEqual(paced);
    const took = performance.now() - start;
    expect(took).toBeGreaterThan(4_000);
    expect(took).toBeLessThan(8_000);
    expect(asked('google')).toBe(0);
    // The holder's lease is still its own.
    expect(await platformApi('client').ads_manager_release('google', leaseId)).toBe(true);
  }, 20_000);

  it('a waiting caller hears of a refusal and of an outage as soon as the holder does', async () => {
    const slow = gateWith({ before: () => new Promise((done) => setTimeout(done, 400)) });
    vendors.google.mode.error = { status: 400, error: 'invalid_grant' };
    await setCredential('google');
    const both = () =>
      Promise.all([
        newProcess({ gate: slow }).access('google'),
        newProcess({ gate: slow }).access('google'),
      ]);
    expect(await both()).toEqual([refused('sign_in_again'), refused('sign_in_again')]);
    expect(asked('google')).toBe(1);
    vendors.google.mode.error = { status: 503, error: 'temporarily_unavailable' };
    await setCredential('google');
    expect(await both()).toEqual([paced, paced]);
    expect(asked('google')).toBe(2);
  });

  it('is not asked for when the lease would not outlive the call by 40 seconds', async () => {
    await setCredential('google');
    const p = newProcess({
      api: {
        // The lease takes 11 of its 60 seconds to come back.
        ads_manager_lease: async (...args) => {
          const until = await platformApi('client').ads_manager_lease(...args);
          p.clock.ms += 11 * SECOND;
          return until;
        },
      },
    });
    expect(await p.access('google')).toEqual(paced);
    expect(asked('google')).toBe(0);
    const row = await rowOf('google');
    expect(row).toMatchObject({ state: 'received', leaseUntil: null });
    expect(row.inbox).not.toBeNull();
  });

  it('of an old credential is dropped when a new one was set before it was stored', async () => {
    await setCredential('google');
    let next = '';
    const p = newProcess({
      gate: gateWith({
        after: async (res) => {
          if (next === '') next = await setCredential('google');
          return res;
        },
      }),
    });
    expect(await p.access('google')).toEqual(paced);
    const row = await rowOf('google');
    expect(row).toMatchObject({ state: 'received', box: null, verifiedAt: null });
    expect(row.inbox).not.toBeNull();
    expect(p.lines).toEqual([]);
    expect(tokenOf(await p.access('google'))).toBeTruthy();
    const form = new URLSearchParams(vendors.google.requests[1]?.body);
    expect(form.get('refresh_token') === next).toBe(true);
  });

  it('that the database refuses is not asked for again at once', async () => {
    await setCredential('google');
    const p = newProcess({
      api: {
        ads_manager_store: async () => {
          throw new Error('the database went away');
        },
      },
    });
    await expect(p.access('google')).rejects.toThrow('the database went away');
    expect((await rowOf('google')).leaseUntil).toBeNull();
    expect(await p.access('google')).toEqual(refused('paced', MINUTE));
    expect(asked('google')).toBe(1);
  });
});

describe('a refusal and a failure that will pass', () => {
  it.each([
    ['google', 'invalid_grant'],
    ['microsoft', 'invalid_grant'],
    ['microsoft', 'interaction_required'],
    ['microsoft', 'consent_required'],
    ['linkedin', 'invalid_grant'],
    ['linkedin', 'invalid_request'],
  ] as const)('%s, %s: the credential is dead', async (platform, error) => {
    vendors[platform].mode.error = { status: 400, error, description: newSecret('vendor text') };
    await setCredential(platform);
    const p = newProcess();
    expect(await p.access(platform)).toEqual(refused('sign_in_again'));
    expect(await rowOf(platform)).toMatchObject({
      state: 'failed',
      lastError: 'sign_in_again',
      inbox: null,
      expiresAt: null,
      verifiedAt: null,
      leaseUntil: null,
    });
    expect((await boxOf(platform)).accessToken).toBeUndefined();
    expect(p.lines).toEqual([`ads.manager_failed ${platform}: sign_in_again`]);
    expect(await managerOf(platform, p.options)).toBeNull();
  });

  it('60 runs of the job after invalid_grant make one request, until a check or a new one', async () => {
    vendors.google.mode.error = { status: 400, error: 'invalid_grant' };
    await setCredential('google');
    const p = newProcess();
    for (let i = 0; i < 60; i++) {
      p.clock.ms = T0 + i * MINUTE;
      await p.run();
      expect(await p.access('google')).toEqual(refused('sign_in_again'));
    }
    expect(asked('google')).toBe(1);
    await askCheck('google');
    p.clock.ms += MINUTE;
    await p.run();
    expect(asked('google')).toBe(2);
    expect(await rowOf('google')).toMatchObject({ state: 'failed', checkRequestedAt: null });
    vendors.google.mode.error = null;
    p.clock.ms += MINUTE;
    await p.run();
    expect(asked('google')).toBe(2);
    await setCredential('google');
    p.clock.ms += MINUTE;
    await p.run();
    expect(asked('google')).toBe(3);
    expect(await rowOf('google')).toMatchObject({ state: 'ready', lastError: null });
  });

  it.each([
    ['http_503', 503, 'invalid_grant'],
    ['http_429', 429, 'invalid_grant'],
    // Our own app's secret, or a request of ours the vendor finds wrong: no new sign-in helps.
    ['oauth_invalid_client', 401, 'invalid_client'],
    ['oauth_invalid_request', 400, 'invalid_request'],
    ['oauth_unauthorized_client', 400, 'unauthorized_client'],
    // Definite from Microsoft only.
    ['oauth_interaction_required', 400, 'interaction_required'],
  ])('%s keeps the inbox and the state, and gives the lease back', async (code, status, error) => {
    vendors.google.mode.error = { status, error };
    await setCredential('google');
    const { inbox } = await rowOf('google');
    const p = newProcess();
    expect(await p.access('google')).toEqual(refused('paced', MINUTE));
    expect(await rowOf('google')).toMatchObject({
      state: 'received',
      lastError: null,
      leaseUntil: null,
      inbox,
      box: null,
    });
    expect(p.lines).toEqual([`ads.manager_failed google: ${code}`]);
  });

  it('an error that repeats a credential or the app secret is logged as a code of ours', async () => {
    const credential = 'planted_credential_of_letters';
    const secret = 'planted_secret_of_small_letters';
    let error = credential;
    const gate = {
      check: () => ({ ok: true }),
      request: async () => ({
        status: 400,
        headers: {},
        body: Buffer.from(JSON.stringify({ error })),
      }),
    } as unknown as Egress;
    const p = newProcess({ gate });
    await setCredential('google', credential);
    const name = 'OAUTH_GOOGLE_ADS_SECRET';
    const before = process.env[name];
    vi.stubEnv(name, secret);
    try {
      for (const said of [credential, secret]) {
        error = said;
        p.clock.ms += 20 * MINUTE;
        expect(await p.access('google')).toEqual(refused('paced', MINUTE));
      }
    } finally {
      vi.stubEnv(name, before);
    }
    const line = 'ads.manager_failed google: oauth_vendor_error';
    expect(p.lines).toEqual([line, line]);
  });

  it.each(['timeout', 'connect_failed', 'dns_failed'] as EgressErrorCode[])(
    '%s of the gate keeps a ready credential ready',
    async (code) => {
      await setCredential('google');
      const p = newProcess();
      await p.run();
      const before = await rowOf('google');
      const broken = brokenGate(() => new EgressError(code));
      const q = newProcess({ gate: broken.gate });
      q.clock.ms = T0 + 56 * MINUTE;
      expect(await q.access('google')).toEqual(refused('paced', MINUTE));
      expect(await rowOf('google')).toEqual(before);
      expect(q.lines).toEqual([`ads.manager_failed google: ${code}`]);
    },
  );

  it('an error that quotes the request leaves no word of it', async () => {
    const credential = await setCredential('google');
    const broken = brokenGate(() => new Error(`could not send refresh_token=${credential}`));
    const p = newProcess({ gate: broken.gate });
    expect(await p.access('google')).toEqual(refused('paced', MINUTE));
    expect(p.lines).toEqual(['ads.manager_failed google: gate_error']);
  });

  it('during an outage every job asks once in 15 minutes, all processes together', async () => {
    const broken = brokenGate(() => new EgressError('connect_failed'));
    await setCredential('google');
    const [a, b] = [newProcess({ gate: broken.gate }), newProcess({ gate: broken.gate })];
    for (let i = 0; i < 60; i++) {
      for (const p of [a, b]) {
        p.clock.ms = T0 + i * MINUTE;
        await p.run();
      }
    }
    expect(broken.count()).toBe(4);
    // The platform is back: the next turn finishes the work.
    const c = newProcess();
    c.clock.ms = T0 + 60 * MINUTE;
    await c.run();
    expect(await rowOf('google')).toMatchObject({ state: 'ready', inbox: null });
  });

  it('during an outage managerAccess asks once a minute, all processes together', async () => {
    const broken = brokenGate(() => new EgressError('timeout'));
    await setCredential('google');
    const [a, b] = [newProcess({ gate: broken.gate }), newProcess({ gate: broken.gate })];
    await a.access('google');
    for (const seconds of [0, 20, 59]) {
      a.clock.ms = T0 + seconds * SECOND;
      b.clock.ms = T0 + seconds * SECOND;
      const wait = refused('paced', (60 - seconds) * SECOND);
      expect(await a.access('google')).toEqual(wait);
      expect(await b.access('google')).toEqual(wait);
    }
    expect(broken.count()).toBe(1);
    b.clock.ms = T0 + 60 * SECOND;
    await b.access('google');
    expect(broken.count()).toBe(2);
  });

  it('a noted time that is unreadable or far in the future holds nobody up', async () => {
    for (const noted of ['not a time', new Date(T0 + DAY).toISOString()]) {
      await platformApi('client').job_cursor_set(managerFailureCursor('google'), noted);
      await setCredential('google');
      expect(tokenOf(await newProcess().access('google'))).toBeTruthy();
    }
  });
});

describe('without a key or an app', () => {
  it.each([
    ['ADS_MANAGER_PRIVATE_KEY', ''],
    ['ADS_MANAGER_PRIVATE_KEY', 'not-a-key'],
    ['ADS_MANAGER_PRIVATE_KEY', encoded(PAIR.publicJwk)],
    ['TENANT_SECRETS_KEYS', ''],
    ['TENANT_SECRETS_KEYS', 'k1:c2hvcnQ='],
  ])('%s = "%.12s": nothing is opened, one line an hour names it', async (name, value) => {
    await setCredential('google');
    await setCredential('meta');
    const before = await allRows();
    vi.stubEnv(name, value);
    const p = newProcess();
    for (const minutes of [0, 1, 30, 59]) {
      p.clock.ms = T0 + minutes * MINUTE;
      await p.run();
    }
    // Not even a read: other test files run the default cron list beside this one.
    expect(p.calls).toEqual([]);
    expect(await p.access('google')).toEqual(refused('not_available'));
    expect(await p.access('meta')).toEqual(refused('not_available'));
    expect(p.lines).toEqual([`ads.manager_unavailable: ${name} is not set or not usable`]);
    p.clock.ms = T0 + 61 * MINUTE;
    await p.run();
    expect(p.lines).toHaveLength(2);
    expect(await allRows()).toBe(before);
    expect(asked('google')).toBe(0);
  });

  it("without the platform's app the inbox waits, and the line names the variable", async () => {
    await setCredential('google');
    vi.stubEnv('OAUTH_GOOGLE_ADS_SECRET', ' ');
    const before = await allRows();
    const p = newProcess();
    expect(await p.access('google')).toEqual(refused('not_available'));
    await p.run();
    expect(p.lines).toEqual([
      'ads.manager_unavailable: OAUTH_GOOGLE_ADS_SECRET is not set or not usable',
    ]);
    expect(await allRows()).toBe(before);
    expect(p.writes()).toEqual([]);
  });

  it('Amazon is not built: no call at all', async () => {
    const p = newProcess();
    expect(await p.access('amazon')).toEqual(refused('not_available'));
    expect(await managerOf('amazon', p.options)).toBeNull();
    expect(await noteManagerVerified('amazon', p.options)).toBe(false);
    expect(p.calls).toEqual([]);
  });
});

describe('adsManagersJob', () => {
  it('stands in the cron list just before the notices of moves and the rates fetch', () => {
    expect(jobs.slice(-3).map((j) => j.name)).toEqual([
      ADS_MANAGERS_JOB,
      'hosting-notice',
      'money-rates-fetch',
    ]);
    expect(ADS_MANAGERS_JOB).toBe('ads-managers');
  });

  it('without a row reads and does nothing else', async () => {
    const p = newProcess();
    for (let i = 0; i < 3; i++) {
      p.clock.ms = T0 + i * MINUTE;
      await p.run();
    }
    expect(p.calls).toEqual(
      [0, 1, 2].flatMap(() => PLATFORMS.map((name) => ['ads_manager_get', name])),
    );
    for (const platform of PLATFORMS) {
      expect(await p.access(platform)).toEqual(refused('no_manager'));
      expect(await managerOf(platform, p.options)).toBeNull();
      expect(await noteManagerVerified(platform, p.options)).toBe(false);
    }
    expect(await allRows()).toBe('[[],[]]');
    expect(p.lines).toEqual([]);
    expect(REFRESHABLE.map(asked)).toEqual([0, 0, 0]);
  });

  it('looks once a minute, and starts nothing with under 8 seconds of budget', async () => {
    const p = newProcess();
    await p.run(7_999);
    expect(p.calls).toEqual([]);
    await p.run(8_000);
    expect(p.calls).toHaveLength(5);
    await p.run();
    p.clock.ms = T0 + MINUTE - 1;
    await p.run();
    expect(p.calls).toHaveLength(5);
    p.clock.ms = T0 + MINUTE;
    // The budget ends after the first platform.
    let left = 10_000;
    await adsManagersJob(p.options).run(TENANT, {
      remainingMs: () => {
        left -= 1_000;
        return left;
      },
      expired: () => false,
    });
    expect(p.calls).toHaveLength(6);
  });

  it('returns at once while another run of its process is under way', async () => {
    let finish = () => {};
    const held = new Promise<void>((done) => {
      finish = done;
    });
    await setCredential('google');
    const p = newProcess({ gate: gateWith({ before: () => held }) });
    const first = p.run();
    await vi.waitFor(() => expect(p.writes()).toEqual(['ads_manager_lease']));
    const calls = p.calls.length;
    p.clock.ms += 2 * MINUTE;
    await p.run();
    expect(p.calls).toHaveLength(calls);
    p.clock.ms = T0;
    finish();
    await first;
    expect(await rowOf('google')).toMatchObject({ state: 'ready' });
  });

  it("goes on after one platform's failure, and logs no text of it", async () => {
    for (const platform of PLATFORMS) await setCredential(platform);
    const marked = newSecret('error text');
    const p = newProcess({
      api: {
        ads_manager_get: async (platform) => {
          if (platform === 'google') throw Object.assign(new Error(marked), { code: '57P01' });
          if (platform === 'meta') throw new TypeError(marked);
          return platformApi('client').ads_manager_get(platform);
        },
      },
    });
    await p.run();
    expect(p.lines).toEqual([
      'ads.manager_failed google: 57P01',
      'ads.manager_failed meta: TypeError',
    ]);
    const states = await Promise.all(PLATFORMS.map(async (name) => (await rowOf(name)).state));
    expect(states).toEqual(['received', 'received', 'ready', 'ready', 'ready']);
  });

  it('passes the tenant id to no query and no line', async () => {
    for (const platform of PLATFORMS) await setCredential(platform);
    vendors.google.mode.error = { status: 503, error: 'x' };
    const p = newProcess();
    await p.run();
    expect(p.lines).toHaveLength(1);
    expect(JSON.stringify([p.calls, p.lines]).includes(TENANT)).toBe(false);
  });

  it('runs an asked check: a token for the three, the shape for the others', async () => {
    for (const platform of PLATFORMS) await setCredential(platform);
    const p = newProcess();
    await p.run();
    for (const platform of PLATFORMS) await askCheck(platform);
    p.clock.ms += MINUTE;
    await p.run();
    expect(REFRESHABLE.map(asked)).toEqual([2, 2, 2]);
    for (const platform of PLATFORMS) {
      expect(await rowOf(platform)).toMatchObject({ state: 'ready', checkRequestedAt: null });
    }
    expect((await rowOf('meta')).verifiedAt).toBeNull();
    p.clock.ms += MINUTE;
    await p.run();
    expect(REFRESHABLE.map(asked)).toEqual([2, 2, 2]);
  });

  it('uses each refreshable credential a week after it was last verified', async () => {
    for (const platform of PLATFORMS) await setCredential(platform);
    const p = newProcess();
    await p.run();
    const age = (days: number) =>
      sql(`update platform.ads_managers set verified_at = $1::timestamptz`, [
        new Date(T0 - days * DAY).toISOString(),
      ]);
    await age(6.9);
    p.clock.ms += MINUTE;
    await p.run();
    expect(REFRESHABLE.map(asked)).toEqual([1, 1, 1]);
    await age(7);
    p.clock.ms += MINUTE;
    await p.run();
    expect(REFRESHABLE.map(asked)).toEqual([2, 2, 2]);
    p.clock.ms += MINUTE;
    await p.run();
    expect(REFRESHABLE.map(asked)).toEqual([2, 2, 2]);
    expect(await rowOf('google')).toMatchObject({ state: 'ready' });
  });
});
