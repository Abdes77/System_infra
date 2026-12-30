// Pacing and stops of the advertising transport (autobuild/SPEC.md Q41.422, step TADHS13). Every
// case but the last block runs on a database in memory that answers as the functions of migration
// 4100 do (packages/db/test/ads-pace.test.ts proves those), with a clock that moves only when the
// code sleeps or the case says so: nothing here waits. The last block runs on the real functions,
// under a scope of this file.
import { setTimeout as delay } from 'node:timers/promises';
import type { AdsPaceTake } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADS_APP_RATE,
  type AnswerInput,
  changedObject,
  noteAnswer,
  noteRate,
  type PaceDatabase,
  type PaceOptions,
  paceKeyOf,
  type Slot,
  type SlotInput,
  setPaceScopeForTests,
  takeSlot,
} from '../../../src/advertising/transport/pacing.ts';
import type { BuiltAdsPlatform } from '../../../src/advertising/transport/platforms.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const PLATFORMS = Object.keys(ADS_APP_RATE) as BuiltAdsPlatform[];
/** What all normal calls together get in a second: the rate less a fifth, written out. */
const NORMAL = { tiktok: 7, google: 7, microsoft: 4, linkedin: 4, meta: 16 };
const START = Date.parse('2026-12-22T12:00:00.000Z');
const DAY = 24 * 60 * 60_000;

/** The four functions of migration 4100 in memory, on the case's clock. */
function world() {
  let time = START;
  const used = new Map<string, number>();
  const holds = new Map<string, { until: number; safetyUntil: number; streak: number }>();
  const takes: AdsPaceTake[] = [];
  const writes: string[] = [];
  const sleeps: number[] = [];
  const database: PaceDatabase = {
    async ads_pace_take(take) {
      takes.push(take);
      const length = take.windowSeconds * 1000;
      const start = Math.floor(time / length) * length;
      const bucket = `${take.platform}|${take.bucket}|${start}`;
      const tenant = take.tenant ? `${take.platform}|${take.tenant.id}|${start}` : null;
      const inBucket = used.get(bucket) ?? 0;
      const ofTenant = tenant ? (used.get(tenant) ?? 0) : 0;
      const free =
        inBucket <= take.max - take.cost &&
        (!take.tenant || ofTenant === 0 || ofTenant <= take.tenant.max - take.cost);
      if (!free) return Math.max(1, start + length - time);
      used.set(bucket, inBucket + take.cost);
      if (tenant) used.set(tenant, ofTenant + take.cost);
      return 0;
    },
    async ads_hold_get(platform, account, platformAccount = '*') {
      const own = holds.get(`${platform}|${account}`);
      const all = holds.get(`${platform}|${platformAccount}`);
      return {
        normalMs: Math.max(0, (own?.until ?? 0) - time, (all?.until ?? 0) - time),
        safetyMs: Math.max(0, (own?.safetyUntil ?? 0) - time, (all?.safetyUntil ?? 0) - time),
        streak: own?.streak ?? 0,
        platformStreak: all?.streak ?? 0,
      };
    },
    async ads_hold_put(platform, account, retryAfterMs) {
      writes.push(`put ${platform} ${account} ${retryAfterMs}`);
      const row = holds.get(`${platform}|${account}`) ?? { until: 0, safetyUntil: 0, streak: 0 };
      if (row.until <= time) row.streak = Math.min(row.streak + 1, 100);
      const named = retryAfterMs !== null && retryAfterMs >= 1;
      const ms = named
        ? Math.min(retryAfterMs, DAY)
        : Math.min(60_000 * 2 ** (Math.max(row.streak, 1) - 1), 1_800_000);
      row.until = Math.max(row.until, time + ms);
      row.safetyUntil = Math.max(row.safetyUntil, time + (named ? ms : Math.min(ms, 60_000)));
      holds.set(`${platform}|${account}`, row);
    },
    async ads_hold_clear(platform, account) {
      writes.push(`clear ${platform} ${account}`);
      const row = holds.get(`${platform}|${account}`);
      if (row) row.streak = 0;
    },
  };
  const options: PaceOptions = {
    now: () => new Date(time),
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
    },
    database,
  };
  return {
    options,
    database,
    takes,
    writes,
    sleeps,
    pass: (ms: number) => {
      time += ms;
    },
    slot: (over: Partial<SlotInput> = {}) =>
      takeSlot({ platform: 'google', accountId: '111', tenantId: 'tenant-a', ...over }, options),
    /** An answer of a call whose slot `before` was. */
    answer: (status: number, over: Partial<AnswerInput> = {}, before?: Slot) =>
      noteAnswer(
        {
          platform: 'google',
          accountId: '111',
          status,
          headers: {},
          streak: before?.ok ? before.streak : 0,
          platformStreak: before?.ok ? before.platformStreak : 0,
          ...over,
        },
        options,
      ),
    /** What a normal caller of the account still waits, in milliseconds. */
    held: async (account = '111', platform: BuiltAdsPlatform = 'google') =>
      (await database.ads_hold_get(platform, account)).normalMs,
  };
}

const paced = (retryAfterMs: number) => ({ ok: false, retryAfterMs });
const free = { ok: true, streak: 0, platformStreak: 0 };

/** Meta's usage header with one entry of one business. */
const usage = (entry: Record<string, unknown>) => ({
  'x-business-use-case-usage': JSON.stringify({
    '900': [{ type: 'ads_management', call_count: 1, total_cputime: 1, total_time: 1, ...entry }],
  }),
});

afterEach(() => vi.restoreAllMocks());

describe('the table of rates', () => {
  it('has the requests a second of our app and a fifth of them for one tenant', async () => {
    expect(ADS_APP_RATE).toEqual({ tiktok: 8, google: 8, microsoft: 5, linkedin: 5, meta: 20 });
    const shares = { tiktok: 1, google: 1, microsoft: 1, linkedin: 1, meta: 4 };
    for (const platform of PLATFORMS) {
      const w = world();
      expect(await w.slot({ platform })).toEqual(free);
      expect(w.takes).toEqual([
        {
          platform,
          bucket: 'app',
          windowSeconds: 1,
          max: NORMAL[platform],
          tenant: { id: 'tenant-a', max: shares[platform] },
          cost: 1,
        },
      ]);
    }
  });

  it('stops one tenant at its share and everybody at the rate less the reserve, for the second', async () => {
    for (const platform of PLATFORMS) {
      const w = world();
      const share = Math.max(1, Math.floor(ADS_APP_RATE[platform] / 5));
      for (let i = 0; i < share; i++) expect(await w.slot({ platform })).toEqual(free);
      expect(w.sleeps).toEqual([]);
      // The next one of the same tenant goes in the next second.
      expect(await w.slot({ platform })).toEqual(free);
      expect(w.sleeps).toEqual([1000]);

      w.pass(1000);
      w.sleeps.length = 0;
      for (let i = 0; i < NORMAL[platform]; i++) {
        await w.slot({ platform, tenantId: `t${i}`, accountId: `${i}` });
      }
      expect(w.sleeps).toEqual([]);
      await w.slot({ platform, tenantId: 'late' });
      expect(w.sleeps).toEqual([1000]);
    }
  });

  it('lets a tenant with nothing used take a cost above its share, so TikTok makes three ads a second', async () => {
    const w = world();
    const create = (tenantId: string) => w.slot({ platform: 'tiktok', tenantId, cost: 2 });
    for (const tenant of ['a', 'b', 'c']) expect(await create(tenant)).toEqual(free);
    expect(w.sleeps).toEqual([]);
    expect(await create('e')).toEqual(free);
    expect(w.sleeps).toEqual([1000]);
    // The second of the same tenant waits for its next second.
    w.sleeps.length = 0;
    expect(await create('e')).toEqual(free);
    expect(w.sleeps).toEqual([1000]);
    // With one used, a cost of 2 is above what is left of the share.
    w.pass(1000);
    w.sleeps.length = 0;
    await w.slot({ platform: 'tiktok', tenantId: 'f' });
    await create('f');
    expect(w.sleeps).toEqual([1000]);
  });

  it('skips the tenant’s share for safety, never the rate of the app', async () => {
    const w = world();
    await w.slot();
    expect(await w.slot({ priority: 'safety' })).toEqual(free);
    expect(w.sleeps).toEqual([]);
    expect(w.takes[1]?.tenant).toBeNull();
    for (let i = 2; i < 8; i++) await w.slot({ priority: 'safety' });
    expect(w.sleeps).toEqual([]);
    await w.slot({ priority: 'safety' });
    expect(w.sleeps).toEqual([1000]);
  });

  it('takes nobody’s share without a tenant, and keeps the reserve like every normal call', async () => {
    const w = world();
    for (let i = 0; i < NORMAL.google; i++) await w.slot({ tenantId: null });
    expect(w.sleeps).toEqual([]);
    expect(w.takes.map(({ tenant, max }) => [tenant, max])).toEqual(
      Array(NORMAL.google).fill([null, NORMAL.google]),
    );
    // The reserve is for pauses still, and the next look waits for the next second.
    await w.slot({ tenantId: null, priority: 'safety' });
    expect(w.sleeps).toEqual([]);
    await w.slot({ tenantId: null });
    expect(w.sleeps).toEqual([1000]);
  });

  it('refuses a cost that is no whole number from 1 to the rate, before any database call', async () => {
    const w = world();
    for (const platform of PLATFORMS) {
      for (const cost of [0, -1, 1.5, Number.NaN, ADS_APP_RATE[platform] + 1]) {
        await expect(w.slot({ platform, cost }), `${platform} ${cost}`).rejects.toThrow(TypeError);
      }
    }
    await expect(w.slot({ platform: 'amazon' })).rejects.toThrow(TypeError);
    expect(w.takes).toEqual([]);
    for (const platform of PLATFORMS) {
      expect(await w.slot({ platform, cost: NORMAL[platform] })).toEqual(free);
    }
  });
});

describe('the reserve for pauses', () => {
  it('lets a safety call go in the second that normal calls of many tenants have filled', async () => {
    for (const platform of PLATFORMS) {
      const w = world();
      const normal = (i: number) =>
        w.slot({ platform, tenantId: `t${i}`, accountId: `${i}`, priority: 'normal' });
      for (let i = 0; i < NORMAL[platform]; i++) expect(await normal(i)).toEqual(free);
      const reserve = ADS_APP_RATE[platform] - NORMAL[platform];
      expect(reserve).toBeGreaterThanOrEqual(1);
      for (let i = 0; i < reserve; i++)
        expect(await w.slot({ platform, accountId: `s${i}`, priority: 'safety' })).toEqual(free);
      expect(w.sleeps, platform).toEqual([]);
      // Now the second is full for pauses too.
      await w.slot({ platform, accountId: 'late', priority: 'safety' });
      expect(w.sleeps, platform).toEqual([1000]);
    }
  });

  it('gives normal calls together never more than the rate less the reserve, whatever they cost', async () => {
    for (const platform of PLATFORMS)
      for (const cost of [1, 2, 3]) {
        const w = world();
        let taken = 0;
        for (let i = 0; i < 30; i++) {
          await w.slot({ platform, tenantId: `t${i}`, accountId: `${i}`, cost });
          if (w.sleeps.length > 0) break;
          taken += cost;
        }
        expect(w.sleeps).toEqual([1000]);
        expect(taken, `${platform} ${cost}`).toBeLessThanOrEqual(NORMAL[platform]);
        expect(taken + cost, `${platform} ${cost}`).toBeGreaterThan(NORMAL[platform]);
      }
  });

  it('gives a normal call nothing of what pauses have used', async () => {
    for (const platform of PLATFORMS) {
      const w = world();
      for (let i = 0; i < NORMAL[platform]; i++) await w.slot({ platform, priority: 'safety' });
      expect(w.sleeps).toEqual([]);
      await w.slot({ platform });
      expect(w.sleeps, platform).toEqual([1000]);
    }
  });

  it('gives safety calls alone the full rate, and never more', async () => {
    for (const platform of PLATFORMS) {
      const w = world();
      const pause = (cost = 1) => w.slot({ platform, priority: 'safety', cost });
      for (let i = 0; i < ADS_APP_RATE[platform]; i++) await pause();
      expect(w.sleeps, platform).toEqual([]);
      await pause();
      expect(w.sleeps, platform).toEqual([1000]);
      w.pass(1000);
      expect(await pause(ADS_APP_RATE[platform])).toEqual(free);
      expect(w.sleeps, platform).toEqual([1000]);
    }
  });

  it('refuses a cost that such a call can never get, instead of paced for ever', async () => {
    const w = world();
    for (const platform of PLATFORMS) {
      const above = NORMAL[platform] + 1;
      await expect(w.slot({ platform, cost: above }), platform).rejects.toThrow(TypeError);
      const safety = { platform, priority: 'safety' } as const;
      await expect(
        w.slot({ ...safety, cost: ADS_APP_RATE[platform] + 1 }),
        platform,
      ).rejects.toThrow(TypeError);
      expect(w.takes).toEqual([]);
      expect(await w.slot({ ...safety, cost: above })).toEqual(free);
      w.takes.length = 0;
    }
  });
});

describe('the key of Google’s results', () => {
  const RESULTS = 'https://datamanager.googleapis.com/v1/events:ingest';
  const ADS = 'https://googleads.googleapis.com/v26/customers/111/googleAds:mutate';

  it('is one key, however the host is written, and the account for every other host', () => {
    for (const url of [
      RESULTS,
      'https://DataManager.GoogleAPIs.com/v1/events:ingest',
      'https://datamanager.googleapis.com./v1/events:ingest',
      'https://DATAMANAGER.googleapis.com.',
      'https://datamanager.googleapis.com:443/v1',
    ])
      expect(paceKeyOf('google', '111', url), url).toBe('111@datamanager');
    for (const url of [
      ADS,
      'https://xdatamanager.googleapis.com/v1',
      'https://datamanager.googleapis.com.example.test/v1',
      'https://googleads.googleapis.com/datamanager.googleapis.com',
      'https://',
      'datamanager.googleapis.com',
      '',
    ])
      expect(paceKeyOf('google', '111', url), url).toBe('111');
    for (const platform of PLATFORMS.filter((p) => p !== 'google'))
      expect(paceKeyOf(platform, '111', RESULTS)).toBe('111');
  });

  it('noteRate with the host stops the results alone, without it or with another the account alone', async () => {
    const stop = { platform: 'google', accountId: '111', retryAfterMs: 5000 } as const;
    for (const host of [
      'datamanager.googleapis.com',
      'DataManager.googleapis.com',
      'datamanager.googleapis.com.',
    ]) {
      const w = world();
      await noteRate({ ...stop, host }, w.options);
      expect(w.writes, host).toEqual(['put google 111@datamanager 5000']);
      expect(await w.slot({ priority: 'safety' })).toEqual(free);
      expect(await w.slot({ accountId: paceKeyOf('google', '111', RESULTS) })).toEqual(paced(5000));
    }
    for (const over of [{}, { host: 'googleads.googleapis.com' }, { host: '' }, { host: 'a b' }]) {
      const w = world();
      await noteRate({ ...stop, ...over }, w.options);
      expect(w.writes, JSON.stringify(over)).toEqual(['put google 111 5000']);
      expect(await w.slot({ accountId: paceKeyOf('google', '111', RESULTS) })).toEqual(free);
    }
  });

  it('a stop of the whole platform holds both, whatever host it came from', async () => {
    const w = world();
    const host = 'datamanager.googleapis.com';
    await noteRate({ platform: 'google', accountId: null, retryAfterMs: 5000, host }, w.options);
    expect(w.writes).toEqual(['put google * 5000']);
    for (const url of [ADS, RESULTS])
      expect(await w.slot({ accountId: paceKeyOf('google', '111', url) })).toEqual(paced(5000));
  });

  it('shares the window of our app, and the share of the tenant, with the other calls', async () => {
    const w = world();
    for (const accountId of ['111', paceKeyOf('google', '111', RESULTS)])
      await w.slot({ accountId });
    expect(new Set(w.takes.map((take) => take.bucket))).toEqual(new Set(['app']));
    expect(w.sleeps).toEqual([1000]);
  });
});

describe('waiting', () => {
  /** A database whose windows answer the given waits, one per take. */
  const answering = (...waits: number[]) => {
    const w = world();
    w.database.ads_pace_take = async () => waits.shift() ?? 0;
    return w;
  };

  it('waits up to 2 seconds in all, then answers paced with the wait', async () => {
    const w = answering(900, 900, 900);
    expect(await w.slot()).toEqual(paced(900));
    expect(w.sleeps).toEqual([900, 900]);
  });

  it('takes a wait of exactly 2 seconds and answers a longer one at once', async () => {
    const exact = answering(2000);
    expect(await exact.slot()).toEqual(free);
    expect(exact.sleeps).toEqual([2000]);
    const longer = answering(2001);
    expect(await longer.slot()).toEqual(paced(2001));
    expect(longer.sleeps).toEqual([]);
  });

  it('counts the time the database itself took', async () => {
    const w = world();
    w.database.ads_pace_take = async () => {
      w.pass(1500);
      return 600;
    };
    expect(await w.slot()).toEqual(paced(600));
    expect(w.sleeps).toEqual([]);
  });

  it('waits out a short stop and answers a long one at once, taking no slot', async () => {
    const w = world();
    await noteRate({ platform: 'google', accountId: '111', retryAfterMs: 1500 }, w.options);
    expect(await w.slot()).toEqual({ ok: true, streak: 1, platformStreak: 0 });
    expect(w.sleeps).toEqual([1500]);
    await noteRate({ platform: 'google', accountId: '111', retryAfterMs: 2500 }, w.options);
    w.takes.length = 0;
    expect(await w.slot()).toEqual(paced(2500));
    expect(w.takes).toEqual([]);
  });

  it('shares the 2 seconds between a stop and a window', async () => {
    const w = answering(600);
    await noteRate({ platform: 'google', accountId: '111', retryAfterMs: 1500 }, w.options);
    expect(await w.slot()).toEqual(paced(600));
    expect(w.sleeps).toEqual([1500]);
  });
});

describe('stops', () => {
  it('stops the account a 429 answered and no other one', async () => {
    const w = world();
    await w.answer(429);
    expect(await w.slot()).toEqual(paced(60_000));
    expect(await w.slot({ accountId: '222' })).toEqual(free);
    expect(await w.slot({ platform: 'meta' })).toEqual(free);
  });

  it('doubles each time to 30 minutes, and safety waits at most 60 seconds of it', async () => {
    const w = world();
    const seen: number[] = [];
    for (let i = 0; i < 8; i++) {
      await w.answer(429);
      const ms = await w.held();
      seen.push(ms / 1000);
      // After 60 seconds a safety call goes, while a normal one still waits out the rest.
      w.pass(60_000);
      expect((await w.slot({ priority: 'safety' })).ok).toBe(true);
      if (ms > 62_000) expect(await w.slot()).toEqual(paced(ms - 60_000));
      w.pass(ms - 60_000);
    }
    expect(seen).toEqual([60, 120, 240, 480, 960, 1800, 1800, 1800]);
  });

  it('keeps a wait the platform named, for safety too', async () => {
    const w = world();
    await w.answer(429, { headers: { 'retry-after': '600' } });
    expect(await w.slot({ priority: 'safety' })).toEqual(paced(600_000));
    w.pass(600_000);
    expect((await w.slot({ priority: 'safety' })).ok).toBe(true);
  });

  it('reads retry-after in seconds and as a date measured against the clock', async () => {
    const at = (ms: number) => new Date(START + ms).toUTCString();
    const cases: [value: string, ms: number][] = [
      ['1', 1000],
      [' 90 ', 90_000],
      [at(5 * 60_000), 5 * 60_000],
      ['Tuesday, 22-Dec-26 12:10:00 GMT', 10 * 60_000],
      ['86401', DAY],
      ['9'.repeat(400), DAY],
      [at(3 * DAY), DAY],
      // Past, negative, unreadable or nothing: our own 60 seconds.
      ['0', 60_000],
      ['-5', 60_000],
      ['1.5', 60_000],
      ['soon', 60_000],
      ['', 60_000],
      ['2026-12-22T13:00:00Z', 60_000],
      [at(-60_000), 60_000],
      ['Mon, 99 Foo 2026 00:00:00 GMT', 60_000],
    ];
    for (const [value, ms] of cases) {
      const w = world();
      await w.answer(429, { headers: { 'retry-after': value } });
      expect(await w.held(), JSON.stringify(value)).toBe(ms);
    }
  });

  it('starts at 60 seconds again after a stop has ended and an answer was accepted', async () => {
    const w = world();
    await w.answer(429);
    w.pass(60_000);
    const before = await w.slot();
    expect(before).toEqual({ ok: true, streak: 1, platformStreak: 0 });
    await w.answer(200, {}, before);
    expect(w.writes.at(-1)).toBe('clear google 111');
    w.pass(1000);
    await w.answer(429, {}, await w.slot());
    expect(await w.held()).toBe(60_000);
  });

  it('writes nothing for a normal call', async () => {
    const w = world();
    for (const status of [200, 201, 204, 400, 500]) await w.answer(status, {}, await w.slot());
    expect(w.writes).toEqual([]);
  });

  it('keeps the streak after an answer that is not accepted: its body may still say rate', async () => {
    const w = world();
    await w.answer(429);
    w.pass(60_000);
    for (const status of [400, 401, 500]) await w.answer(status, {}, await w.slot());
    w.pass(1000);
    const before = await w.slot();
    await w.answer(400, {}, before);
    await noteRate({ platform: 'google', accountId: '111', retryAfterMs: null }, w.options);
    expect(await w.held()).toBe(120_000);
  });

  it('noteRate stops the account, or with null the whole platform, and an accepted answer resets it', async () => {
    const w = world();
    await noteRate({ platform: 'tiktok', accountId: '111', retryAfterMs: 5000 }, w.options);
    expect(await w.held('111', 'tiktok')).toBe(5000);
    expect(await w.held('222', 'tiktok')).toBe(0);
    await noteRate({ platform: 'meta', accountId: null, retryAfterMs: null }, w.options);
    for (const accountId of ['111', '222']) {
      expect(await w.slot({ platform: 'meta', accountId })).toEqual(paced(60_000));
    }
    expect((await w.slot()).ok).toBe(true);
    w.pass(60_000);
    const before = await w.slot({ platform: 'meta', accountId: '222' });
    expect(before).toEqual({ ok: true, streak: 0, platformStreak: 1 });
    w.writes.length = 0;
    await w.answer(200, { platform: 'meta', accountId: '222' }, before);
    expect(w.writes).toEqual(['clear meta *']);
  });

  it('noteRate takes an unusable wait as none and at most a day', async () => {
    const cases: [given: number | null, taken: number | null][] = [
      [null, null],
      [0, null],
      [-1, null],
      [Number.NaN, null],
      [0.5, null],
      [1.2, 2],
      [Number.POSITIVE_INFINITY, DAY],
    ];
    for (const [given, taken] of cases) {
      const w = world();
      await noteRate({ platform: 'google', accountId: '111', retryAfterMs: given }, w.options);
      expect(w.writes, String(given)).toEqual([`put google 111 ${taken}`]);
    }
  });

  it('a failing database costs the note, not the answer', async () => {
    const w = world();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    w.database.ads_hold_put = async () => {
      throw new Error('connection lost with account 111');
    };
    await expect(w.answer(429)).resolves.toBeUndefined();
    await expect(
      noteRate({ platform: 'google', accountId: '111', retryAfterMs: null }, w.options),
    ).resolves.toBeUndefined();
    expect(log.mock.calls).toEqual([
      ['ads.pace_note_failed', { platform: 'google' }],
      ['ads.pace_note_failed', { platform: 'google' }],
    ]);
    // Before a call nothing has been sent: the failure is the caller's.
    w.database.ads_hold_get = async () => {
      throw new Error('down');
    };
    await expect(w.slot()).rejects.toThrow('down');
  });
});

describe('Meta’s usage header', () => {
  const meta = { platform: 'meta' as const };

  it('above 80 percent holds the account for 60 seconds, whichever percentage it is', async () => {
    for (const member of ['call_count', 'total_cputime', 'total_time']) {
      const w = world();
      await w.answer(200, { ...meta, headers: usage({ [member]: 81 }) });
      expect(await w.held('111', 'meta'), member).toBe(60_000);
      expect(await w.held('222', 'meta'), member).toBe(0);
      expect(await w.slot({ ...meta, priority: 'safety' })).toEqual(paced(60_000));
    }
  });

  it('holds for the minutes the header names, the longest of all its entries', async () => {
    const w = world();
    const headers = {
      'x-business-use-case-usage': JSON.stringify({
        '900': [{ call_count: 10, estimated_time_to_regain_access: 2 }],
        '901': [
          { total_time: 100, estimated_time_to_regain_access: 7 },
          { call_count: 3, estimated_time_to_regain_access: 0 },
        ],
      }),
    };
    await w.answer(200, { ...meta, headers });
    expect(await w.held('111', 'meta')).toBe(7 * 60_000);
  });

  it('holds nothing at 80 percent, at another platform or when it cannot be read', async () => {
    const w = world();
    await w.answer(200, { ...meta, headers: usage({ call_count: 80 }) });
    await w.answer(200, { headers: usage({ call_count: 99 }) });
    for (const value of [
      'not json',
      '',
      'null',
      '7',
      '"90"',
      '[]',
      '{"900":null}',
      '{"900":[null,3,"x"]}',
      '{"900":[{"call_count":"99"}]}',
      '{"900":[{"call_count":1e999}]}',
    ]) {
      await w.answer(200, { ...meta, headers: { 'x-business-use-case-usage': value } });
    }
    expect(w.writes).toEqual([]);
  });

  it('on an accepted answer leaves no streak: the next 429 starts at 60 seconds', async () => {
    const w = world();
    await w.answer(200, { ...meta, headers: usage({ call_count: 90 }) });
    w.pass(60_000);
    const before = await w.slot(meta);
    expect(before).toEqual(free);
    await w.answer(429, meta, before);
    expect(await w.held('111', 'meta')).toBe(60_000);
  });

  it('beside a 429 counts only the time it names', async () => {
    const w = world();
    await w.answer(429, { ...meta, headers: usage({ call_count: 100 }) });
    w.pass(60_000);
    await w.answer(429, { ...meta, headers: usage({ call_count: 100 }) });
    expect(await w.held('111', 'meta')).toBe(120_000);
    w.pass(120_000);
    await w.answer(429, {
      ...meta,
      headers: {
        ...usage({ call_count: 100, estimated_time_to_regain_access: 10 }),
        'retry-after': '30',
      },
    });
    expect(await w.held('111', 'meta')).toBe(10 * 60_000);
  });
});

describe('a change of one object at Meta', () => {
  const graph = (path: string) => `https://graph.facebook.com${path}`;

  it('is a method other than GET on the object’s own path', () => {
    const of = (method: 'GET' | 'POST' | 'DELETE', path: string) =>
      changedObject('meta', { method, url: graph(path) });
    expect(of('POST', '/v27.0/123')).toBe('123');
    expect(of('DELETE', '/v27.0/123')).toBe('123');
    expect(of('POST', '/v27.0/123?fields=status')).toBe('123');
    expect(of('GET', '/v27.0/123')).toBeNull();
    for (const path of [
      '/v27.0/123/events',
      '/v27.0/123/leadgen_forms',
      '/v27.0/123/',
      '/v27.0/act_123',
      '/v27.0/me',
      '/v26.0/123',
      '/123',
    ]) {
      expect(of('POST', path), path).toBeNull();
    }
    for (const platform of PLATFORMS.filter((p) => p !== 'meta')) {
      expect(changedObject(platform, { method: 'POST', url: graph('/v27.0/123') })).toBeNull();
    }
  });

  it('goes once in 30 seconds, after the slot of the app; a results POST beside it goes', async () => {
    const w = world();
    const change = () => w.slot({ platform: 'meta', object: '123' });
    expect(await change()).toEqual(free);
    expect(w.takes).toHaveLength(2);
    expect(w.takes[1]).toEqual({
      platform: 'meta',
      bucket: 'object:123',
      windowSeconds: 30,
      max: 1,
      tenant: null,
      cost: 1,
    });
    expect(await change()).toEqual(paced(30_000));
    expect(await w.slot({ platform: 'meta', object: '123', priority: 'safety' })).toEqual(
      paced(30_000),
    );
    const events = changedObject('meta', { method: 'POST', url: graph('/v27.0/123/events') });
    expect(await w.slot({ platform: 'meta', object: events })).toEqual(free);
    expect(await w.slot({ platform: 'meta', object: '124' })).toEqual(free);
    // Shortly before the window ends it waits, and takes a slot of the app again.
    w.pass(29_000);
    w.takes.length = 0;
    w.sleeps.length = 0;
    expect(await change()).toEqual(free);
    expect(w.sleeps).toEqual([1000]);
    expect(w.takes.map((t) => t.bucket)).toEqual(['app', 'object:123', 'app', 'object:123']);
  });
});

describe('setPaceScopeForTests', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    setPaceScopeForTests(null);
  });

  it('puts the scope before buckets and accounts, the platform-wide one too', async () => {
    const w = world();
    setPaceScopeForTests('one:');
    await w.slot({ platform: 'meta', object: '123' });
    expect(w.takes.map((t) => t.bucket)).toEqual(['one:app', 'one:object:123']);
    await noteRate({ platform: 'meta', accountId: null, retryAfterMs: null }, w.options);
    await w.answer(429, { platform: 'meta' });
    expect(w.writes).toEqual(['put meta one:* null', 'put meta one:111 null']);
    expect((await w.slot({ platform: 'meta', accountId: '222' })).ok).toBe(false);
    setPaceScopeForTests('two:');
    expect((await w.slot({ platform: 'meta' })).ok).toBe(true);
    setPaceScopeForTests(null);
    expect((await w.slot({ platform: 'meta' })).ok).toBe(true);
  });

  it('is refused outside tests', () => {
    vi.stubEnv('APP_ENV', 'production');
    expect(() => setPaceScopeForTests('x:')).toThrow('APP_ENV=test');
    expect(() => setPaceScopeForTests(null)).toThrow('APP_ENV=test');
  });
});

describe('on the real database', () => {
  const scope = `t13-${newId().slice(-12)}:`;
  const tenantId = newId();
  const otherTenant = newId();
  const call = (over: Partial<SlotInput> = {}) =>
    takeSlot({ platform: 'meta', accountId: '111', tenantId, ...over });
  const answered = (status: number, before: Slot, headers: Record<string, string> = {}) => {
    if (!before.ok) throw new Error('no slot');
    const { streak, platformStreak } = before;
    return noteAnswer({
      platform: 'meta',
      accountId: '111',
      status,
      headers,
      streak,
      platformStreak,
    });
  };
  const near = (slot: Slot, ms: number) => {
    expect(slot.ok).toBe(false);
    if (slot.ok) return;
    expect(slot.retryAfterMs).toBeGreaterThan(ms - 10_000);
    expect(slot.retryAfterMs).toBeLessThanOrEqual(ms);
  };

  beforeEach(() => setPaceScopeForTests(scope));
  afterAll(async () => {
    setPaceScopeForTests(null);
    await withConn('migrator', 'platform', async (c) => {
      await c.query(`delete from platform.ads_holds where starts_with(account, $1)`, [scope]);
      await c.query(`delete from platform.ads_pace where starts_with(bucket, $1)`, [scope]);
      for (const id of [tenantId, otherTenant])
        await c.query(`delete from platform.ads_pace_tenants where tenant_id = $1::uuid`, [id]);
    });
  });

  it('keeps the reserve in the window of 4100: a normal call and a pause ask it with two limits', async () => {
    // Waits are not waited out: a call that finds no room in this second answers paced.
    const take = async (priority: 'normal' | 'safety', cost: number, tenant = tenantId) => {
      const input = { platform: 'linkedin', accountId: '111', tenantId: tenant } as const;
      const slot = await takeSlot({ ...input, priority, cost }, { sleep: async () => {} });
      return slot.ok;
    };
    // All four in one second of the clock, or again in the next one.
    for (let tries = 0; ; tries++) {
      await delay(1000 - (Date.now() % 1000) + 5);
      setPaceScopeForTests(`${scope}${tries}:`);
      const second = Math.floor(Date.now() / 1000);
      const went = [
        await take('normal', 4),
        await take('normal', 1, otherTenant),
        await take('safety', 1),
        await take('safety', 1),
      ];
      if (Math.floor(Date.now() / 1000) !== second && tries < 10) continue;
      expect(went).toEqual([true, false, true, false]);
      return;
    }
  }, 30_000);

  it('takes slots, holds an object, stops and clears through the functions of 4100', async () => {
    // Not across a border of the object's window of 30 seconds.
    const left = 30_000 - (Date.now() % 30_000);
    if (left < 5_000) await delay(left + 100);
    expect(await call({ object: '555' })).toEqual(free);
    const again = await call({ object: '555' });
    expect(again.ok).toBe(false);

    // A stop of 1 ms ends at once and leaves its streak, which an accepted answer takes away.
    await noteRate({ platform: 'meta', accountId: '111', retryAfterMs: 1 });
    await delay(20);
    const before = await call();
    expect(before).toEqual({ ok: true, streak: 1, platformStreak: 0 });
    await answered(200, before);
    const clean = await call();
    expect(clean).toEqual(free);
    await answered(429, clean);
    near(await call(), 60_000);
    expect(await call({ accountId: '222' })).toEqual(free);

    // Null stops the platform of this scope, and of no other one.
    await noteRate({ platform: 'meta', accountId: null, retryAfterMs: 600_000 });
    near(await call({ accountId: '222' }), 600_000);
    near(await call({ accountId: '222', priority: 'safety' }), 600_000);
    setPaceScopeForTests(`${scope}other:`);
    expect(await call({ accountId: '222' })).toEqual(free);
  }, 30_000);
});
