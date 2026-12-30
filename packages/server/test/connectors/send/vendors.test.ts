// The vendors of the one sender beside advertising's (autobuild/SPEC.md Q58.102, step TPO1S02): what
// `google_business` may take, that its stops and its seal are its own, that a key without a rate
// never reaches the database, which takes any well-formed one since migration 5801, and that
// posting on a shared app leaves advertising its reserve for pauses. The functions of the database
// are the real ones, under a scope of this file.
import { setTimeout as delay } from 'node:timers/promises';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { ADS_APP_RATE, takeSlot as adsSlot } from '../../../src/advertising/transport/pacing.ts';
import * as pacing from '../../../src/connectors/send/pacing.ts';
import * as seal from '../../../src/connectors/send/seal.ts';
import { type Call, sendThrough } from '../../../src/connectors/send/send.ts';
import type { Token, TokenSource } from '../../../src/connectors/send/token.ts';
import {
  type Platforms,
  READS,
  reply,
  startPlatforms,
  stubAds,
} from '../../advertising/transport/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const HOUR = 3_600_000;
const free = { ok: true, streak: 0, platformStreak: 0 };

let world: Platforms;
let scope: string;

beforeAll(async () => {
  world = await startPlatforms();
}, 60_000);

beforeEach(() => {
  world.reset();
  stubAds();
  setEgressForTests(world.gate());
  scope = `${newId()}:`;
  pacing.setPaceScopeForTests(scope);
});

afterEach(() => {
  seal.registerPlatformStop(null);
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  pacing.setPaceScopeForTests(null);
  await world?.close();
});

/**
 * The real functions with the app's window of one second drawn out to an hour, so that no border of
 * a second falls into a case, however slow the machine is: what does not fit waits too long and is
 * `paced` at once.
 */
const drawnOut = (): pacing.PaceOptions => {
  const real = platformApi();
  return {
    database: {
      ads_pace_take: (take) => real.ads_pace_take({ ...take, windowSeconds: 3600 }),
      ads_hold_get: real.ads_hold_get,
      ads_hold_put: real.ads_hold_put,
      ads_hold_clear: real.ads_hold_clear,
    },
  };
};
/** Not in the last seconds of an hour: the case would see two windows. */
const clearOfTheHour = async () => {
  const left = HOUR - (Date.now() % HOUR);
  if (left < 15_000) await delay(left + 500);
};
const slot = (over: Partial<pacing.SlotInput>, options?: pacing.PaceOptions) =>
  pacing.takeSlot({ vendor: 'google_business', key: '1', tenantId: newId(), ...over }, options);
/** What this case wrote, in the two tables that carry the scope. */
const written = () =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `select platform, used as n from platform.ads_pace where starts_with(bucket, $1)
        union all
       select platform, streak from platform.ads_holds where starts_with(account, $1)`,
      [scope],
    ),
  );

describe('google_business', () => {
  it('has the one new rate, and advertising keeps its five', () => {
    expect(pacing.VENDOR_RATE).toEqual({ ...ADS_APP_RATE, google_business: 4 });
    expect(Object.keys(ADS_APP_RATE)).not.toContain('google_business');
  });

  it('gets 4 a second: 3 for normal calls, 1 a tenant, the last for a safety call', async () => {
    await clearOfTheHour();
    const options = drawnOut();
    const tenantId = newId();
    expect(await slot({ tenantId }, options)).toEqual(free);
    expect(await slot({ tenantId }, options)).toMatchObject({ ok: false });
    for (const _ of [2, 3]) expect(await slot({}, options)).toEqual(free);
    expect(await slot({}, options)).toMatchObject({ ok: false });
    expect(await slot({ priority: 'safety' }, options)).toEqual(free);
    expect(await slot({ priority: 'safety' }, options)).toMatchObject({ ok: false });
    expect(await written()).toEqual([{ platform: 'google_business', n: 4 }]);
    await expect(slot({ cost: 4 }, options)).rejects.toThrow(TypeError);
  }, 30_000);

  it('a stop of the whole vendor holds no other, least of all google', async () => {
    const stop = { vendor: 'google_business', key: null, retryAfterMs: 90_000 } as const;
    await pacing.noteRate({ ...stop, log: 'posts' });
    expect(await slot({ priority: 'safety' })).toMatchObject({ ok: false });
    for (const platform of ['google', 'meta'] as const) {
      const call = { platform, accountId: '1', tenantId: newId(), priority: 'safety' } as const;
      expect(await adsSlot(call), platform).toEqual(free);
    }
  });

  it('a seal can hold it alone: nothing of it leaves, and meta goes on', async () => {
    seal.registerPlatformStop(async (vendor: pacing.Vendor) => vendor === 'google_business');
    const token: Token = { value: `t-${newId()}`, since: new Date(), madeFrom: [] };
    const source: TokenSource = { first: async () => token, after: async () => token };
    const callFor = (vendor: pacing.Vendor): Call => ({
      tenantId: newId(),
      vendor,
      paceKey: 'page-1',
      hosts: ['graph.facebook.com'],
      request: READS.meta.request,
      connector: 'meta_ads',
      secrets: ['oauthAccessToken', 'appSecretProof'],
      name: { text: 'posting', log: 'posts' },
      priority: 'safety',
    });
    world.onApi = () => reply(200);
    const stopped = { kind: 'not_sent', reason: 'platform_stopped' };
    expect(await seal.mayLeave('google_business', async () => null)).toMatchObject(stopped);
    expect(await sendThrough(callFor('google_business'), source)).toMatchObject(stopped);
    expect(world.api).toHaveLength(0);
    expect(await seal.mayLeave('meta', async () => null)).toBeNull();
    expect(await sendThrough(callFor('meta'), source)).toMatchObject({ kind: 'answered' });
    expect(world.api).toHaveLength(1);
  });
});

describe('a key without a rate', () => {
  // `stripe` names the alarms of prepaid advertising money (migration 4173), and nobody to send to.
  it.each([
    'pinterest',
    'amazon',
    'x',
    'youtube',
    'tiktok_social',
    'google_busines',
    'Meta',
    'stripe',
  ])('%s is a TypeError before the database is asked, and leaves no row', async (key) => {
    const asked = vi.fn(async () => 0);
    const database = {
      ads_pace_take: asked,
      ads_hold_get: asked,
      ads_hold_put: asked,
      ads_hold_clear: asked,
    } as unknown as pacing.PaceDatabase;
    const vendor = key as pacing.Vendor;
    for (const options of [undefined, { database }])
      for (const priority of ['normal', 'safety'] as const)
        await expect(slot({ vendor, priority }, options)).rejects.toThrow(
          new TypeError('pacing: unknown vendor'),
        );
    expect(asked).not.toHaveBeenCalled();
    expect(await written()).toEqual([]);
  });

  it('a misspelled one leaves no stop either: the note is lost with a log line, and nothing throws', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const vendor = 'google_busines' as pacing.Vendor;
      const answer = { vendor, key: '1', status: 429, headers: {}, streak: 0, platformStreak: 0 };
      await pacing.noteAnswer({ ...answer, log: 'posts' });
      await pacing.noteRate({ vendor, key: '1', retryAfterMs: 90_000, log: 'posts' });
      await pacing.noteRate({ vendor, key: null, retryAfterMs: null, log: 'posts' });
      const line = ['posts.pace_note_failed', { platform: vendor }];
      expect(log.mock.calls).toEqual([line, line, line]);
      expect(await written()).toEqual([]);
    } finally {
      log.mockRestore();
    }
  });
});

describe('an app that posting shares with advertising', () => {
  it('50 ordinary calls at once on meta fill the second, and a pause of advertising still leaves', async () => {
    await clearOfTheHour();
    const options = drawnOut();
    const post = () => slot({ vendor: 'meta', priority: 'normal' }, options);
    const answers = await Promise.all(Array.from({ length: 50 }, post));
    expect(answers.filter((a) => a.ok)).toHaveLength(16);
    expect(await post()).toMatchObject({ ok: false });
    const pause = { platform: 'meta', accountId: '9', tenantId: newId() } as const;
    expect(await adsSlot({ ...pause, priority: 'normal' }, options)).toMatchObject({ ok: false });
    for (let i = 0; i < 4; i++)
      expect(await adsSlot({ ...pause, priority: 'safety' }, options)).toEqual(free);
    expect(await adsSlot({ ...pause, priority: 'safety' }, options)).toMatchObject({ ok: false });
    expect(await written()).toEqual([{ platform: 'meta', n: 20 }]);
  }, 30_000);
});
