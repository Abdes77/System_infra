// The count of leads per day (Q41.1629): part of writing an origin, once per record and platform.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { beforeEach, describe, expect, it } from 'vitest';
import { countLead, type LeadCountKeys, moveCount } from '../../src/origins/count.ts';
import { arrival, countsOf, inChange, plainTenant, rowsOf, write } from './support.ts';

let db: TenantDb;
beforeEach(async () => {
  db = await plainTenant();
}, 60_000);

const NONE = ['', '', '', ''];
const leads = async () => (await countsOf(db)).map((c) => [c.day, c.platform, c.leads]);

describe('writeOrigin counts', () => {
  it('a website lead with a platform, and none without one', async () => {
    const without = arrival();
    await write(db, without);
    expect(await countsOf(db)).toEqual([]);
    expect(await rowsOf(db, without)).toMatchObject([{ countedDay: null }]);
    const row = arrival({ platform: 'meta', consent: 'denied' });
    await write(db, row);
    expect(await countsOf(db)).toEqual([
      { day: '2026-03-10', platform: 'meta', keys: NONE, leads: 1 },
    ]);
    expect(await rowsOf(db, row)).toMatchObject([{ countedDay: '2026-03-10' }]);
    await write(db, arrival({ platform: 'meta' }));
    expect(await leads()).toEqual([['2026-03-10', 'meta', 2]]);
  });

  it('under our ids of the advertisement', async () => {
    const ids = { accountId: newId(), campaignId: newId(), adGroupId: null, adId: newId() };
    await write(db, arrival({ platform: 'google', ...ids }));
    expect((await countsOf(db)).map((c) => c.keys)).toEqual([
      [ids.accountId, ids.campaignId, '', ids.adId],
    ]);
  });

  it('a record once per platform, and a repeat not at all', async () => {
    const row = arrival();
    await write(db, row);
    const meta = { ...row, sourceKey: 'a', platform: 'meta' };
    await write(db, meta);
    await write(db, meta);
    const later = { ...row, sourceKey: 'b', platform: 'meta', at: '2026-03-12T09:00:00Z' };
    await write(db, later);
    expect(await leads()).toEqual([['2026-03-10', 'meta', 1]]);
    await write(db, { ...row, sourceKey: 'c', platform: 'google' });
    expect(await leads()).toEqual([
      ['2026-03-10', 'google', 1],
      ['2026-03-10', 'meta', 1],
    ]);
    expect((await rowsOf(db, row)).map((r) => r.countedDay)).toEqual([
      null,
      '2026-03-10',
      '2026-03-10',
      null,
    ]);
  });

  it('on the day of the time zone', async () => {
    const at = '2026-03-10T23:30:00Z';
    const zones: [string | null, string][] = [
      ['Asia/Tokyo', '2026-03-11'],
      ['America/New_York', '2026-03-10'],
      [null, '2026-03-10'],
    ];
    for (const [timeZone, day] of zones) {
      const row = arrival({ platform: 'meta', at, timeZone });
      await write(db, row);
      expect(await rowsOf(db, row)).toMatchObject([{ countedDay: day }]);
    }
    expect(await leads()).toEqual([
      ['2026-03-10', 'meta', 2],
      ['2026-03-11', 'meta', 1],
    ]);
  });

  it('once for 20 calls at once, with one key and with 20', async () => {
    const row = arrival({ platform: 'meta' });
    await Promise.all(Array.from({ length: 20 }, () => write(db, row)));
    expect(await leads()).toEqual([['2026-03-10', 'meta', 1]]);
    const other = arrival({ platform: 'google' });
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => write(db, { ...other, sourceKey: `key-${i}` })),
    );
    expect(await leads()).toEqual([
      ['2026-03-10', 'google', 1],
      ['2026-03-10', 'meta', 1],
    ]);
  }, 30_000);

  it('each of 20 records at once', async () => {
    await Promise.all(Array.from({ length: 20 }, () => write(db, arrival({ platform: 'meta' }))));
    expect(await leads()).toEqual([['2026-03-10', 'meta', 20]]);
  }, 30_000);

  it('nothing when the transaction is rolled back', async () => {
    await expect(
      inChange(db, async (tx) => {
        await countLead(tx, keys());
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await countsOf(db)).toEqual([]);
  });
});

const keys = (over: Partial<LeadCountKeys> = {}): LeadCountKeys => ({
  day: '2026-03-10',
  platform: 'meta',
  accountId: null,
  campaignId: null,
  adGroupId: null,
  adId: null,
  ...over,
});

describe('moveCount', () => {
  const move = (from: LeadCountKeys, to: LeadCountKeys) =>
    inChange(db, (tx) => moveCount(tx, from, to));

  it('moves one lead to other keys and never below 0', async () => {
    const other = await plainTenant();
    await write(other, arrival({ platform: 'meta' }));
    await write(db, arrival({ platform: 'meta' }));
    await write(db, arrival({ platform: 'meta' }));
    const adId = newId();
    const to = keys({ day: '2026-03-11', adId });
    const at = (first: number, second: number) => [
      { day: '2026-03-10', platform: 'meta', keys: NONE, leads: first },
      { day: '2026-03-11', platform: 'meta', keys: ['', '', '', adId], leads: second },
    ];
    expect(await move(keys(), to)).toBe(true);
    expect(await countsOf(db)).toEqual(at(1, 1));
    expect(await move(keys(), to)).toBe(true);
    expect(await countsOf(db)).toEqual(at(0, 2));
    expect(await move(keys(), to)).toBe(false);
    expect(await countsOf(db)).toEqual(at(0, 2));
    expect((await countsOf(other)).map((c) => c.leads)).toEqual([1]);
  });

  it('writes nothing for keys nobody was counted under, and keeps the sum for equal keys', async () => {
    expect(await move(keys(), keys({ adId: newId() }))).toBe(false);
    expect(await countsOf(db)).toEqual([]);
    await write(db, arrival({ platform: 'meta' }));
    expect(await move(keys(), keys())).toBe(true);
    expect(await leads()).toEqual([['2026-03-10', 'meta', 1]]);
  });
});
