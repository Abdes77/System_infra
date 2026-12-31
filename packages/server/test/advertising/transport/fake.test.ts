// `setFakeWire` (autobuild/SPEC.md Q41.424, step TADHS14b): a test stands in for the platforms
// behind all checks and in front of the credential, pacing and the gate. The local server is there
// to prove that nothing reaches it.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { fakeManager } from '../../../src/advertising/transport/fake.ts';
import {
  platformAvailable,
  registerPlatformStop,
  type SendAnswer,
  sendDiscovery,
  sendWire,
  sendWireAsPage,
  setFakeWire,
} from '../../../src/advertising/transport/index.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import { ADS_PLATFORMS } from '../../../src/advertising/transport/platforms.ts';
import type { AdsPlatform, WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { SAMPLES } from './requests.ts';
import {
  type AdsTenant,
  adsTenant,
  alarmsOf,
  discoveryFor,
  discoveryRequest,
  inputFor,
  PLATFORMS,
  type Platforms,
  READS,
  rowOf,
  signIn,
  startPlatforms,
  stubAds,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const answered: SendAnswer = {
  kind: 'answered',
  response: { status: 200, headers: { 'x-from': 'fake' }, body: new Uint8Array([1, 2, 3]) },
};
const refused = (reason: string, retryAfterMs: number | null = null) => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});

let world: Platforms;
let tenant: AdsTenant;
const fake = vi.fn(async (_platform: AdsPlatform, _request: WireRequest) => answered);

beforeAll(async () => {
  world = await startPlatforms();
  tenant = await adsTenant();
}, 60_000);

beforeEach(() => {
  world.reset();
  fake.mockReset();
  fake.mockImplementation(async () => answered);
  setEgressForTests(world.gate());
  setPaceScopeForTests(`${newId()}:`);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  registerPlatformStop(null);
  vi.unstubAllEnvs();
  setFakeWire(null);
  vi.restoreAllMocks();
});

afterAll(async () => {
  setEgressForTests(null);
  setPaceScopeForTests(null);
  await world?.close();
});

const nothingSent = () => expect([world.api.length, world.tokens.length]).toEqual([0, 0]);
/** Neither the platform's variables nor a connection exist: the fake needs none of them. */
const wire = (platform: (typeof PLATFORMS)[number], of = tenant) =>
  sendWire(inputFor(of, rowOf(platform, newId())));

describe('while it is set', () => {
  it.each(PLATFORMS)(
    '%s: it answers both doors with the request as it was built, without a credential',
    async (platform) => {
      setFakeWire(fake);
      expect(await wire(platform)).toEqual(answered);
      expect(await sendDiscovery(discoveryFor(tenant, platform, newId()))).toEqual(answered);
      expect(fake.mock.calls).toEqual([
        [platform, READS[platform].request],
        [platform, discoveryRequest(platform)],
      ]);
      nothingSent();
    },
  );

  it('answers a Page call once: the read of the Page’s token is not asked of it', async () => {
    setFakeWire(fake);
    const { externalId, request } = READS.meta;
    const objects = { ids: ['555000111'], owned: async () => true };
    const row = rowOf('meta', newId());
    const input = { ...inputFor(tenant, row, { objects }), pageId: '555000111' };
    expect(await sendWireAsPage(input)).toEqual(answered);
    expect(fake.mock.calls).toEqual([['meta', request]]);
    // Its checks come first, as at every door.
    expect(await sendWireAsPage({ ...input, pageId: externalId })).toEqual(
      refused('wrong_account'),
    );
    expect(fake).toHaveBeenCalledTimes(1);
    nothingSent();
  });

  it('nothing waits: more requests than a window of the platform holds', async () => {
    setFakeWire(fake);
    for (let i = 0; i < 50; i += 1) expect(await wire('tiktok')).toEqual(answered);
    expect(fake).toHaveBeenCalledTimes(50);
  });

  it('gives back every kind of answer as it is', async () => {
    const answers: SendAnswer[] = [
      { kind: 'lost', code: 'timeout' },
      { kind: 'not_sent', reason: 'paced', retryAfterMs: 5 },
      { kind: 'answered', response: { status: 401, headers: {}, body: new Uint8Array() } },
    ];
    for (const answer of answers) {
      setFakeWire(async () => answer);
      expect(await wire('meta')).toBe(answer);
    }
  });

  it('lost: it ran the request and then threw', async () => {
    const ran: string[] = [];
    const throwing: ((platform: AdsPlatform, request: WireRequest) => Promise<SendAnswer>)[] = [
      async (_, request) => {
        ran.push(request.url);
        throw new Error('the line is cut');
      },
      (_, request) => {
        ran.push(request.url);
        throw new Error('the line is cut');
      },
    ];
    for (const one of throwing) {
      setFakeWire(one);
      expect(await wire('meta')).toEqual({ kind: 'lost', code: 'fake' });
      expect(await sendDiscovery(discoveryFor(tenant, 'meta', newId()))).toEqual({
        kind: 'lost',
        code: 'fake',
      });
    }
    const pair = [READS.meta.request.url, discoveryRequest('meta').url];
    expect(ran).toEqual([...pair, ...pair]);
  });

  it('the five platforms are available without their variables, and no other', () => {
    for (const platform of PLATFORMS)
      expect(platformAvailable(platform)).toEqual({
        ok: false,
        reason: ADS_PLATFORMS[platform].env.join(', '),
      });
    setFakeWire(fake);
    for (const platform of PLATFORMS) expect(platformAvailable(platform)).toEqual({ ok: true });
    expect(platformAvailable('amazon')).toEqual({ ok: false, reason: 'not_built' });
    setFakeWire(null);
    expect(platformAvailable('meta').ok).toBe(false);
  });

  it('names a manager for each of the five platforms, and none without a fake', () => {
    expect(fakeManager('google')).toBeNull();
    setFakeWire(fake);
    for (const platform of PLATFORMS)
      expect(fakeManager(platform)).toEqual({
        externalId: `fake-manager-${platform}`,
        billingId: null,
      });
    expect(fakeManager('amazon')).toBeNull();
  });
});

describe('the checks before the credential still run', () => {
  beforeEach(() => setFakeWire(fake));
  const notAsked = () => {
    expect(fake).not.toHaveBeenCalled();
    nothingSent();
  };

  it('no_account: no row', async () => {
    const row = rowOf('meta', newId());
    const account = { id: row.id, load: async () => null };
    expect(await sendWire(inputFor(tenant, row, { account }))).toEqual(refused('no_account'));
    notAsked();
  });

  it.each(['advertising.core', 'advertising.meta', 'connectors.core', 'connectors.oauth'])(
    'feature_off: %s',
    async (key) => {
      const off = await adsTenant({ [key]: false });
      expect(await wire('meta', off)).toEqual(refused('feature_off'));
      expect(await sendDiscovery(discoveryFor(off, 'meta', newId()))).toEqual(
        refused('feature_off'),
      );
      notAsked();
    },
  );

  it('platform_stopped', async () => {
    registerPlatformStop(async () => true);
    expect(await wire('meta')).toEqual(refused('platform_stopped', 60_000));
    expect(await sendDiscovery(discoveryFor(tenant, 'meta', newId()))).toEqual(
      refused('platform_stopped', 60_000),
    );
    notAsked();
  });

  it('wrong_account, with its alarm: a swapped account at each platform', async () => {
    const t = await adsTenant();
    for (const platform of PLATFORMS) {
      const sample = SAMPLES[platform].find(
        (s) => s.kind === 'account' && s.swapped.some((swap) => swap.what.includes('plain')),
      );
      const swap = sample?.swapped.find(({ what }) => what.includes('plain'));
      if (sample === undefined || swap === undefined) throw new Error(`no sample at ${platform}`);
      const row = rowOf(platform, newId(), {
        externalId: sample.account,
        parentExternalId: sample.manager,
      });
      const objects = {
        ids: [...sample.objects, ...sample.identities],
        owned: async () => true,
      };
      const input = inputFor(t, row, { objects });
      expect(await sendWire({ ...input, request: swap.request }), swap.what).toEqual(
        refused('wrong_account'),
      );
      notAsked();
      expect(await sendWire({ ...input, request: sample.request })).toEqual(answered);
      fake.mockClear();
    }
    expect(await alarmsOf(t.tenantId)).toEqual(Object.fromEntries(PLATFORMS.map((p) => [p, 1])));
  });

  it('a TypeError: a request no wire builds, and a change in discovery', async () => {
    const row = rowOf('meta', newId());
    const hosts = ['evil.example.test'];
    await expect(sendWire(inputFor(tenant, row, { hosts }))).rejects.toThrow(TypeError);
    const request = { ...discoveryRequest('meta'), method: 'DELETE' as const };
    await expect(sendDiscovery(discoveryFor(tenant, 'meta', newId(), { request }))).rejects.toThrow(
      TypeError,
    );
    notAsked();
  });
});

describe('only in a test', () => {
  it.each(['production', 'development', 'testing', ''])('refused with APP_ENV=%j', (value) => {
    vi.stubEnv('APP_ENV', value);
    for (const given of [fake, null])
      expect(() => setFakeWire(given)).toThrow('setFakeWire: only with APP_ENV=test');
    vi.stubEnv('APP_ENV', undefined);
    expect(() => setFakeWire(fake)).toThrow('setFakeWire: only with APP_ENV=test');
  });

  it('one that was set counts no longer when APP_ENV is another', async () => {
    setFakeWire(fake);
    vi.stubEnv('APP_ENV', 'production');
    expect(platformAvailable('meta').ok).toBe(false);
    expect(fakeManager('meta')).toBeNull();
    stubAds();
    const { connectionId } = await signIn(tenant, 'meta');
    const answer = await sendWire(inputFor(tenant, rowOf('meta', connectionId)));
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 200 } });
    expect(fake).not.toHaveBeenCalled();
    expect(world.api).toHaveLength(1);
  });

  it('null removes it: the credential is asked for again', async () => {
    setFakeWire(fake);
    setFakeWire(null);
    stubAds();
    expect(await wire('meta')).toEqual(refused('sign_in_again'));
    expect(fake).not.toHaveBeenCalled();
  });
});

describe('two test files', () => {
  it('do not see each other’s fake: it is state of the module, not of the process', async () => {
    setFakeWire(fake);
    vi.resetModules();
    const other = await import('../../../src/advertising/transport/fake.ts');
    expect(other.fakeAnswer('meta', READS.meta.request)).toBeNull();
    other.setFakeWire(async () => ({ kind: 'lost', code: 'other' }));
    expect(await wire('meta')).toEqual(answered);
    other.setFakeWire(null);
    expect(await wire('meta')).toEqual(answered);
  });
});
