// @vitest-environment node
// Q41.1183 (step TADSS05d): an alarm is one line with ids, one count of the tenant and one call of the
// listener, and nothing that fails on the way reaches its caller.
import type * as dbModule from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AdsAlarm,
  adsAlarm,
  LISTENER_LIMIT_MS,
  setAdsAlarm,
} from '../../src/advertising/core/alarm.ts';
import { mistakeLine, noteMistake } from '../../src/advertising/core/mistake.ts';
import { fundsAlarm, setFundsAlarm } from '../../src/advertising/funds/alarm.ts';
import { attackCase } from './attacks/cases.ts';
import { purgeAll, tenant } from './limits/setup.ts';

/** Set: the count answers this instead of the database. */
const count = vi.hoisted(() => ({ fails: null as null | (() => Promise<void>) }));

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof dbModule>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return count.fails === null ? api : { ...api, ads_alarm_note: count.fails };
    },
  };
});
afterAll(async () => {
  await purgeAll();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const SECRET = 'The platform said: card 4111 of Anna was refused';
const lines = vi.fn();
let tenantId: string;
beforeAll(async () => {
  ({ tenantId } = await tenant());
});
beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(lines);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.ads_alarms where tenant_id = $1::uuid', [tenantId]),
  );
});
afterEach(() => {
  setAdsAlarm(null);
  setFundsAlarm(null);
  count.fails = null;
  vi.restoreAllMocks();
  lines.mockReset();
});

const counted = () =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `select platform, code, count from platform.ads_alarms where tenant_id = $1::uuid
        order by platform, code`,
      [tenantId],
    ),
  );
const row = (platform: string, code: string, n = 1) => ({ platform, code, count: n });
const listen = () => {
  const heard: AdsAlarm[] = [];
  setAdsAlarm((alarm) => {
    heard.push(alarm);
  });
  return heard;
};

describe('adsAlarm', () => {
  it('writes one line with ids and code, counts once and tells the listener', async () => {
    const heard = listen();
    const at = {
      tenantId,
      platform: 'meta',
      accountId: newId(),
      changeId: newId(),
      ref: { scope: newId(), form: '7300_00-A' },
    } as const;
    await adsAlarm('pause_failed', at);
    expect(lines.mock.calls).toEqual([['ads.alarm', { code: 'pause_failed', ...at }]]);
    expect(await counted()).toEqual([row('meta', 'pause_failed')]);
    expect(heard).toEqual([{ code: 'pause_failed', ...at }]);
    await adsAlarm('pause_failed', at);
    expect(await counted()).toEqual([row('meta', 'pause_failed', 2)]);
  });

  it('counts what has no single platform under all, and needs no listener', async () => {
    await adsAlarm('exposure', { tenantId });
    expect(lines.mock.calls).toEqual([['ads.alarm', { code: 'exposure', tenantId }]]);
    expect(await counted()).toEqual([row('all', 'exposure')]);
  });

  it('the count stands before the listener hears of it', async () => {
    let seen: unknown;
    setAdsAlarm(async () => {
      seen = await counted();
    });
    await adsAlarm('breaker', { tenantId, platform: 'google' });
    expect(seen).toEqual([row('google', 'breaker')]);
  });

  it.each<[string, () => Promise<void>]>([
    ['refuses', () => Promise.reject(new TypeError('fetch failed'))],
    [
      'throws at once',
      () => {
        throw new Error('no address');
      },
    ],
  ])('a database that %s: a line of its own, and the listener still hears', async (_, fails) => {
    const heard = listen();
    count.fails = fails;
    await expect(adsAlarm('gave_up', { tenantId, platform: 'tiktok' })).resolves.toBeUndefined();
    expect(lines.mock.calls.map(([name]) => name)).toEqual(['ads.alarm', 'ads.alarm_not_counted']);
    expect(lines.mock.calls[1]?.[1]).toEqual({ code: 'gave_up', tenantId });
    expect(heard).toHaveLength(1);
    expect(await counted()).toEqual([]);
  });

  it.each<[string, () => void | Promise<void>, string]>([
    ['throws', () => Promise.reject(new TypeError(SECRET)), 'TypeError'],
    [
      'throws at once',
      () => {
        throw Object.assign(new Error(SECRET), { name: SECRET });
      },
      'Error',
    ],
    ['throws a text', () => Promise.reject(SECRET), 'string'],
  ])('a listener that %s is logged by the code alone', async (_, listener, error) => {
    setAdsAlarm(listener);
    await expect(adsAlarm('billing', { tenantId, platform: 'google' })).resolves.toBeUndefined();
    expect(lines.mock.calls).toEqual([
      ['ads.alarm', { code: 'billing', tenantId, platform: 'google' }],
      ['ads.alarm_not_heard', { code: 'billing', tenantId, error }],
    ]);
    expect(await counted()).toEqual([row('google', 'billing')]);
  });

  it('a listener that never answers holds its caller for the limit and no longer', async () => {
    count.fails = async () => {};
    let fail = (_: Error): void => {};
    setAdsAlarm(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const ended = vi.fn();
      const raised = adsAlarm('billing', { tenantId, platform: 'google' }).then(ended);
      await vi.advanceTimersByTimeAsync(LISTENER_LIMIT_MS - 1);
      expect(ended).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await raised;
      // What it throws too late reaches nobody; an unhandled rejection would fail this file.
      fail(new Error(SECRET));
      await vi.advanceTimersByTimeAsync(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
    expect(lines.mock.calls).toEqual([
      ['ads.alarm', { code: 'billing', tenantId, platform: 'google' }],
      ['ads.alarm_not_heard', { code: 'billing', tenantId, error: 'ListenerTimeout' }],
    ]);
  });

  it.each<[string, unknown]>([
    ['a text of a platform', SECRET],
    ['nothing', ''],
    ['65 characters', 'a'.repeat(65)],
    ['a line behind it', '123\n'],
    ['digits of another script', '١٢٣'],
    ['a number', 123],
    ['an object', { id: 'x' }],
  ])('%s is no id: left out, its name under bad_ref', async (_, wrong) => {
    const heard = listen();
    const id = wrong as string;
    await adsAlarm('lead_foreign', {
      tenantId,
      platform: 'meta',
      accountId: id,
      changeId: id,
      ref: { scope: id, form: '12' },
    });
    const kept = { code: 'lead_foreign', tenantId, platform: 'meta', ref: { form: '12' } };
    expect(lines.mock.calls).toEqual([
      ['ads.alarm', { ...kept, bad_ref: ['accountId', 'changeId', 'scope'] }],
    ]);
    expect(heard).toEqual([kept]);
    expect(await counted()).toEqual([row('meta', 'lead_foreign')]);
  });

  it(attackCase('A9-4').title, async () => {
    setAdsAlarm(() => Promise.reject(new Error('LEAK-7f3b')));
    const at = { tenantId, platform: 'google', accountId: newId() } as const;
    const ref = { scope: 'LEAK-7f3a "x', form: `Anna${'a'.repeat(76)}` };
    await expect(adsAlarm('billing', { ...at, ref })).resolves.toBeUndefined();
    expect(lines.mock.calls).toEqual([
      ['ads.alarm', { code: 'billing', ...at, bad_ref: ['scope', 'form'] }],
      ['ads.alarm_not_heard', { code: 'billing', tenantId, error: 'Error' }],
    ]);
    const [alarm] = await withConn('migrator', 'platform', (c) =>
      c.query('select * from platform.ads_alarms where tenant_id = $1::uuid', [tenantId]),
    );
    expect(alarm).toMatchObject(row('google', 'billing'));
    expect(JSON.stringify([lines.mock.calls, alarm])).not.toMatch(/LEAK|Anna/);
  });

  it('takes 64 characters, and nothing but the members it knows', async () => {
    const heard = listen();
    const long = 'a'.repeat(64);
    const more = { message: SECRET };
    await adsAlarm('policy', { tenantId, ...more, ref: { scope: long, ...more } });
    expect(heard).toEqual([{ code: 'policy', tenantId, ref: { scope: long } }]);
    expect(JSON.stringify(lines.mock.calls)).not.toContain('Anna');
  });

  it('never writes under stripe: another platform is counted under all', async () => {
    await adsAlarm('billing', { tenantId, platform: 'stripe' as 'meta' });
    expect(await counted()).toEqual([row('all', 'billing')]);
    // A code of the money is refused there, and its own way is untouched by ours.
    await adsAlarm('dispute' as 'billing', { tenantId });
    expect(await counted()).toEqual([row('all', 'billing')]);
    const [heard, money] = [listen(), vi.fn()];
    setFundsAlarm(money);
    await fundsAlarm({ code: 'dispute', tenantId });
    expect(money).toHaveBeenCalledOnce();
    expect(heard).toEqual([]);
  });

  it.each([[null], [undefined], ['t1'], [SECRET]])(
    'without a tenant (%s) the line is all there is',
    async (none) => {
      const heard = listen();
      const note = vi.fn(async () => {});
      count.fails = note;
      await adsAlarm('ceiling', { tenantId: none as string });
      expect(lines).toHaveBeenCalledOnce();
      expect(JSON.stringify(lines.mock.calls)).not.toContain('Anna');
      expect(note).not.toHaveBeenCalled();
      expect(heard).toEqual([]);
    },
  );

  it('has one listener, and null takes it away', async () => {
    const first = listen();
    const second = listen();
    await adsAlarm('policy', { tenantId });
    setAdsAlarm(null);
    await adsAlarm('policy', { tenantId });
    expect([first.length, second.length]).toEqual([0, 1]);
    expect(await counted()).toEqual([row('all', 'policy', 2)]);
  });
});

describe('a mistake of ours', () => {
  it('is a line that says where, and counted once', async () => {
    const accountId = newId();
    const at = { tenantId, platform: 'tiktok', accountId } as const;
    await noteMistake('balance', { ...at, code: 'ours' }, new TypeError(SECRET));
    expect(lines.mock.calls).toEqual([
      ['ads.our_mistake', { where: 'balance', ...at, code: 'ours', error: 'TypeError' }],
      ['ads.alarm', { code: 'our_mistake', ...at }],
    ]);
    expect(await counted()).toEqual([row('tiktok', 'our_mistake')]);
  });

  it('is the line alone where no alarm can be raised', async () => {
    mistakeLine('need_link', {}, Object.assign(new Error(), { name: SECRET }));
    expect(lines.mock.calls).toEqual([['ads.our_mistake', { where: 'need_link', error: 'Error' }]]);
    expect(await counted()).toEqual([]);
  });
});
