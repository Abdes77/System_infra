// @vitest-environment node
// Storing figures (Q41.1171, step TADSS22a): a reading counts only when it reached its end, an older
// one never writes over a newer one, and `figures_read_at` is never later than what it vouches for.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '../../../src/advertising/core/clock.ts';
import {
  beginRead,
  type CompletedRead,
  completeRead,
  type FiguresRead,
  failRead,
  stopRead,
  storePage,
} from '../../../src/advertising/sync/figures-store.ts';
import type { WireFigure } from '../../../src/advertising/wire.ts';
import { attackCase } from '../attacks/cases.ts';
import { figure, put, putAccount, readTo, rowsOf } from '../figures-setup.ts';
import { inTx, NOBODY, NOW, purgeAll, tenant } from '../limits/setup.ts';

let db: TenantDb;
let other: TenantDb;
beforeAll(async () => {
  db = await tenant();
  other = await tenant();
  // Several connections, open and used, for the cases with two workers.
  await Promise.all([1, 2, 3].map(() => db.read((tx) => tx.query('select pg_sleep(0.05)'))));
});
afterAll(purgeAll);

type Begin = Parameters<typeof beginRead>[2];
const begin = (accountId: string, over: Partial<Begin> = {}, on = db) =>
  beginRead(on, NOBODY, {
    accountId,
    kind: 'watch',
    from: '2027-02-09',
    to: '2027-02-10',
    levels: ['campaign'],
    now: NOW,
    ...over,
  });
const begun = async (accountId: string, over: Partial<Begin> = {}): Promise<FiguresRead> => {
  const read = await begin(accountId, over);
  if (read === null) throw new Error('another worker has it');
  return read;
};
const page = (read: FiguresRead, figures: WireFigure[], next: string | null = null) =>
  inTx(db, (tx) => storePage(tx, read, figures, next));
const stored = async (read: FiguresRead, figures: WireFigure[], next: string | null = null) => {
  const done = await page(read, figures, next);
  if (done?.state !== 'stored') throw new Error(`the page was not stored: ${JSON.stringify(done)}`);
  return done.read;
};
type Judge = Parameters<typeof completeRead>[2];
const complete = (read: FiguresRead, over: Partial<Judge> = {}): Promise<CompletedRead | null> =>
  inTx(db, (tx) =>
    completeRead(tx, read, {
      judgedFrom: null,
      mustStartBy: '2027-02-09',
      levelsNeeded: ['campaign'],
      ...over,
    }),
  );
/** A whole reading: one page per level, holding the figures of that level. */
async function reading(
  accountId: string,
  figures: WireFigure[],
  over: Partial<Begin> = {},
  judge: Partial<Judge> = {},
) {
  let read = await begun(accountId, over);
  for (const level of read.levels) {
    read = await stored(
      read,
      figures.filter((f) => f.level === level),
    );
  }
  return complete(read, judge);
}
/** The row of the reading; its lease as `free` or `held`. */
async function rowOf(accountId: string, kind = 'watch') {
  const [row] = await db.read((tx) =>
    tx.query<{ cursor: unknown; failures: number; error: string | null; lease: string }>(
      `select cursor, failures, last_error as error, complete_at as "completeAt",
              case when lease_until > now() then 'held' else 'free' end as lease
         from tenant.ads_reads
        where tenant_id = $1::uuid and account_id = $2::uuid and kind = $3`,
      [tx.tenantId, accountId, kind],
    ),
  );
  return row;
}
const expireLease = (accountId: string) =>
  inTx(db, (tx) =>
    tx.query(
      `update tenant.ads_reads set lease_until = now() - interval '1 second'
        where tenant_id = $1::uuid and account_id = $2::uuid`,
      [tx.tenantId, accountId],
    ),
  );
const NEVER = { readAt: null, through: null };
const at = (time: string) => `2027-02-${time}:00.000Z`;

describe('a reading', () => {
  it('in one go: the rows, the instant before the first page, and the last day that is over', async () => {
    const { id } = await putAccount(db);
    await put(db, 'ads_objects', { account_id: id, external_id: 'c1' });
    const first = await begun(id);
    expect(first).toMatchObject({ startedAt: NOW, level: 'campaign', page: null, pages: 0 });
    const second = await stored(first, [figure()], 'p2');
    expect(second).toMatchObject({ level: 'campaign', page: 'p2', pages: 1 });
    expect(await readTo(db, id)).toEqual(NEVER);
    const last = await stored(second, [figure({ id: 'c2', day: '2027-02-10', spendMinor: 30 })]);
    expect(last).toMatchObject({ level: null, page: null });
    expect(await readTo(db, id)).toEqual(NEVER);
    // c2 is in no list yet.
    expect(await complete(last)).toEqual({
      state: 'complete',
      moved: true,
      unknownCampaigns: ['c2'],
    });
    expect(await rowsOf(db, id)).toEqual([
      '2027-02-09 campaign c1: 700 @10 12:00',
      '2027-02-10 campaign c2: 30 @10 12:00',
    ]);
    expect(await readTo(db, id)).toEqual({ readAt: NOW, through: '2027-02-09' });
    expect(await rowOf(id)).toEqual({
      cursor: null,
      failures: 0,
      error: null,
      completeAt: new Date(NOW),
      lease: 'free',
    });
  });

  it('stopped and resumed: the same start, days and levels, whatever is asked for then', async () => {
    const { id } = await putAccount(db);
    const read = await stored(await begun(id, { levels: ['campaign', 'ad'] }), [figure()], 'p2');
    expect(await inTx(db, (tx) => stopRead(tx, read))).toBe(true);
    const later = { now: at('10T18:00'), from: '2027-02-10', levels: ['campaign' as const] };
    const again = await begun(id, later);
    expect({ ...again, lease: '' }).toEqual({ ...read, lease: '' });
    // Whoever let go does nothing more.
    expect(await inTx(db, (tx) => stopRead(tx, read))).toBe(false);
    const ad = await stored(again, []);
    expect(ad).toMatchObject({ level: 'ad', page: null, pages: 0 });
    const end = await stored(ad, [figure({ level: 'ad', id: 'a1' })]);
    // Stopped once more, between the last page and the end.
    await inTx(db, (tx) => stopRead(tx, end));
    const resumed = await begun(id, later);
    expect(resumed.level).toBeNull();
    expect(await complete(resumed)).toMatchObject({ moved: true });
    expect(await readTo(db, id)).toEqual({ readAt: NOW, through: '2027-02-09' });
  });

  it('taken over after the lease: the first worker writes nothing any more', async () => {
    const { id } = await putAccount(db);
    const slow = await stored(await begun(id), [figure()], 'p2');
    expect(await begin(id)).toBeNull();
    await expireLease(id);
    const next = await begun(id);
    expect(next).toMatchObject({ startedAt: NOW, page: 'p2', pages: 1 });

    const before = await rowOf(id);
    expect(await page(slow, [figure({ spendMinor: 1 })])).toBeNull();
    expect(await page(slow, [figure({ spendMinor: -1 })])).toBeNull();
    expect(await inTx(db, (tx) => failRead(tx, slow, 'rate'))).toBeNull();
    expect(await rowOf(id)).toEqual(before);

    const end = await stored(next, []);
    expect(await complete({ ...slow, level: null })).toBeNull();
    expect(await readTo(db, id)).toEqual(NEVER);
    expect(await complete(end)).toMatchObject({ moved: true });
    // Twice is once.
    expect(await complete(end)).toBeNull();
    expect(await rowsOf(db, id)).toEqual(['2027-02-09 campaign c1: 700 @10 12:00']);
  });

  it('two workers at once: one gets it; another kind of reading is another one', async () => {
    const { id } = await putAccount(db);
    const got = await Promise.all([1, 2, 3].map(() => begin(id)));
    expect(got.filter((read) => read !== null)).toHaveLength(1);
    expect(await begin(id, { kind: 'daily' })).not.toBeNull();
  });

  it('puts a day that lost a row to 0, in its own levels and days only', async () => {
    const { id } = await putAccount(db);
    const early = { now: at('10T08:00'), from: '2027-02-08', levels: ['campaign', 'ad'] as const };
    const all = [
      figure(),
      figure({ id: 'c2' }),
      figure({ day: '2027-02-08' }),
      figure({ level: 'ad', id: 'a1' }),
    ];
    await reading(id, all, early);
    // A correction: c1 has less, c2 is gone.
    await reading(id, [figure({ spendMinor: 650 })], {}, { judgedFrom: early.now });
    expect(await rowsOf(db, id)).toEqual([
      '2027-02-08 campaign c1: 700 @10 08:00',
      '2027-02-09 ad a1: 700 @10 08:00',
      '2027-02-09 campaign c1: 650 @10 12:00',
      '2027-02-09 campaign c2: 0 @10 12:00',
    ]);
    const [gone] = await db.read((tx) =>
      tx.query(
        `select impressions::int, clicks::int, platform_leads::float as leads,
                platform_value_minor::int as value from tenant.ads_figures
          where tenant_id = $1::uuid and account_id = $2::uuid and external_id = 'c2'`,
        [tx.tenantId, id],
      ),
    );
    expect(gone).toEqual({ impressions: 0, clicks: 0, leads: 0, value: 0 });
  });

  it('refuses what is no reading', async () => {
    const { id } = await putAccount(db);
    const refused: [Partial<Begin>, string][] = [
      [{ from: '2027-02-10', to: '2027-02-09' }, 'ends before it begins'],
      [{ from: '2027-02-30', to: '2027-03-01' }, 'invalid date'],
      [{ to: '2027-02-11' }, 'ends after today'],
      [{ from: '2025-02-09' }, 'before the days that are kept'],
      [{ levels: [] }, 'at least one'],
      [{ levels: ['ad', 'ad'] }, 'at least one'],
    ];
    for (const [over, why] of refused) await expect(begin(id, over)).rejects.toThrow(why);
    expect(await begin(id, { from: '2025-02-10' })).not.toBeNull();
    // Today is that of the account: in Auckland the 11th began.
    const { id: ahead } = await putAccount(db, { time_zone: 'Pacific/Auckland' });
    expect(await begin(ahead, { to: '2027-02-11' })).not.toBeNull();
  });

  it('stopped so long ago that its days may be cleared begins anew', async () => {
    const { id } = await putAccount(db);
    const read = await stored(await begun(id, { from: '2025-02-10' }), [figure()], 'p2');
    await inTx(db, (tx) => stopRead(tx, read));
    const next = { from: '2027-02-11', to: '2027-02-11', now: at('11T12:00') };
    expect(await begun(id, next)).toMatchObject({
      startedAt: next.now,
      from: next.from,
      level: 'campaign',
      page: null,
      pages: 0,
    });
  });

  it('of a worker whose clock is ahead starts at the time of the database', async () => {
    const { id } = await putAccount(db);
    const today = new Date().toISOString().slice(0, 10);
    // Yesterday, so that the case also holds in the last minutes of a day.
    const day = addDays(today, -1);
    const span = { from: day, to: day };
    const minutes = (n: number) => new Date(Date.now() + n * 60_000).toISOString();
    const ahead = await begun(id, { ...span, now: minutes(4) });
    // Both clocks are of this machine; the second is for its rounding.
    expect(Date.parse(ahead.startedAt)).toBeLessThanOrEqual(Date.now() + 1_000);
    // One that is behind promises less, not more: it stays.
    const now = minutes(-4);
    expect(await begun(id, { ...span, kind: 'daily', now })).toMatchObject({ startedAt: now });
  });

  it('is of one tenant: B sees nothing of it, and does not find the account', async () => {
    const { id } = await putAccount(db);
    const read = await stored(await begun(id), [figure()], 'p2');
    await expect(begin(id, {}, other)).rejects.toThrow('no such account');
    expect(await inTx(other, (tx) => storePage(tx, read, [figure()], null))).toBeNull();
    const end = { ...read, level: null };
    const judge = { judgedFrom: null, mustStartBy: '2027-02-09', levelsNeeded: ['campaign'] };
    expect(await inTx(other, (tx) => completeRead(tx, end, judge as Judge))).toBeNull();
    expect(await inTx(other, (tx) => stopRead(tx, read))).toBe(false);
    expect(await rowsOf(other, id)).toEqual([]);
    expect(await rowsOf(db, id)).toHaveLength(1);
  });
});

describe('a figure that cannot be', () => {
  it(attackCase('A6-2').title, async () => {
    const { id } = await putAccount(db);
    await reading(id, [figure()], { now: at('10T08:00') });
    const before = await readTo(db, id);
    const right = Array.from({ length: 20 }, (_, n) => figure({ id: `c${n + 1}`, spendMinor: 5 }));
    const broken: [Partial<WireFigure>, string][] = [
      [{ spendMinor: -500 }, 'figure_amount'],
      [{ spendMinor: 12.5 }, 'figure_amount'],
      [{ clicks: 9_007_199_254_740_992 }, 'figure_amount'],
      [{ day: '2027-02-11' }, 'figure_day'],
      [{ level: 'ad' }, 'figure_level'],
      [{ impressions: -1 }, 'figure_amount'],
      [{ impressions: Number.NaN }, 'figure_amount'],
      [{ valueMinor: Number.POSITIVE_INFINITY }, 'figure_amount'],
      [{ spendMinor: '5' as unknown as number }, 'figure_amount'],
      [{ leads: -0.5 }, 'figure_amount'],
      [{ leads: Number.NaN }, 'figure_amount'],
      [{ leads: 1e10 }, 'figure_amount'],
      [{ day: '2027-02-08' }, 'figure_day'],
      [{ day: '2027-02-09T00:00' }, 'figure_day'],
      [{ day: '' }, 'figure_day'],
      [{ id: '' }, 'figure_id'],
      [{ id: 'a\u0000b' }, 'figure_id'],
      [{ id: '\ud800' }, 'figure_id'],
      [{ id: 'x'.repeat(201) }, 'figure_id'],
      // The same campaign and day as the first row, with another amount.
      [{ id: 'c1', spendMinor: 6 }, 'figure_twice'],
    ];
    for (const [n, [over, code]] of broken.entries()) {
      const read = await begun(id);
      expect(await page(read, [...right, figure({ id: 'x', ...over })])).toEqual({
        state: 'failed',
        code,
      });
      expect(await rowOf(id)).toMatchObject({
        cursor: null,
        failures: n + 1,
        error: code,
        lease: 'free',
      });
    }
    expect(await rowsOf(db, id)).toEqual(['2027-02-09 campaign c1: 700 @10 08:00']);
    expect(await readTo(db, id)).toEqual(before);
    // The next reading begins anew, and once complete the failures are over.
    await reading(id, right, { now: at('10T13:00') }, { judgedFrom: before.readAt });
    expect(await rowOf(id)).toMatchObject({ failures: 0, error: null });
    expect((await readTo(db, id)).readAt).toBe(at('10T13:00'));
  });

  it(attackCase('A6-3').title, async () => {
    const { id } = await putAccount(db);
    const many = 1_000_000_000_000_000;
    const row = figure({ clicks: many, impressions: many, spendMinor: 1_000 });
    expect(await reading(id, [row])).toMatchObject({ state: 'complete', moved: true });
    const [back] = await db.read((tx) =>
      tx.query<{ clicks: string; impressions: string }>(
        `select clicks::text, impressions::text from tenant.ads_figures
          where tenant_id = $1::uuid and account_id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    expect(back).toEqual({ clicks: '1000000000000000', impressions: '1000000000000000' });
    expect(Number(back?.clicks)).toBe(many);
  });

  it('takes the same row twice in a page, the largest numbers and a part of a lead', async () => {
    const { id } = await putAccount(db);
    const most = Number.MAX_SAFE_INTEGER;
    const row = figure({ spendMinor: most, leads: 1.23456, valueMinor: most });
    await reading(id, [row, { ...row }, figure({ id: 'tiny', leads: 1e-7 })]);
    expect(await rowsOf(db, id)).toEqual([
      `2027-02-09 campaign c1: ${most} @10 12:00`,
      '2027-02-09 campaign tiny: 700 @10 12:00',
    ]);
  });

  it('keeps no words of a platform as the error', async () => {
    const { id } = await putAccount(db);
    const read = await begun(id);
    await expect(inTx(db, (tx) => failRead(tx, read, 'Token abc is bad'))).rejects.toThrow('code');
    expect(await rowOf(id)).toMatchObject({ failures: 0, error: null, lease: 'held' });
  });
});

describe('the lock of a page', () => {
  it('is on the account however the caller spelled its id', async () => {
    // Letters, so that it has two spellings.
    const { id } = await putAccount(db, { id: `${newId().slice(0, -4)}abcd` });
    const read = await begun(id.toUpperCase());
    expect(read.accountId).toBe(id);
    const lockedBy = () =>
      db.read(async (tx) => {
        const [row] = await tx.query<{ xmax: string }>(
          `select xmax::text from tenant.ads_accounts where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id],
        );
        return row?.xmax;
      });
    const before = await lockedBy();
    await stored(read, [figure()]);
    // A row lock leaves its transaction on the row.
    expect(await lockedBy()).not.toBe(before);
  });
});

describe('figures_read_at', () => {
  it('stays with a half reading', async () => {
    const { id } = await putAccount(db);
    const half = await stored(await begun(id), [figure()], 'p2');
    await expect(complete(half)).rejects.toThrow('not at its end');
    // One level of two is half as well.
    const { id: two } = await putAccount(db);
    const one = await stored(await begun(two, { levels: ['campaign', 'account'] }), [figure()]);
    await expect(complete(one)).rejects.toThrow('not at its end');
    expect([await readTo(db, id), await readTo(db, two)]).toEqual([NEVER, NEVER]);
  });

  it(attackCase('A6-8').title, async () => {
    const { id } = await putAccount(db);
    const slow = await begun(id, { kind: 'daily', now: at('10T10:00') });
    await inTx(db, (tx) => stopRead(tx, slow));
    await reading(id, [figure({ spendMinor: 4_000 })], { now: at('10T10:05') });
    const daily = await begun(id, { kind: 'daily', now: at('10T10:20') });
    const end = await stored(daily, [figure({ spendMinor: 1_500 }), figure({ id: 'c2' })]);
    expect(await complete(end, { judgedFrom: at('10T10:05') })).toMatchObject({ moved: false });
    expect(await rowsOf(db, id)).toEqual([
      '2027-02-09 campaign c1: 4000 @10 10:05',
      '2027-02-09 campaign c2: 700 @10 10:00',
    ]);
    expect(await readTo(db, id)).toEqual({ readAt: at('10T10:05'), through: '2027-02-09' });
  });

  it(attackCase('A7-9').title, async () => {
    const last = { readAt: '2027-02-05T10:00:00.000Z', through: '2027-02-04' };
    const { id } = await putAccount(db, {
      figures_read_at: last.readAt,
      figures_through: last.through,
    });
    const judge = { judgedFrom: last.readAt, mustStartBy: '2027-02-04' };
    expect(await reading(id, [figure()], {}, judge)).toMatchObject({ moved: false });
    expect(await readTo(db, id)).toEqual(last);
    const now = at('10T12:10');
    const whole = { from: '2027-02-04', now };
    expect(await reading(id, [figure()], whole, judge)).toMatchObject({ moved: true });
    expect(await readTo(db, id)).toEqual({ readAt: now, through: '2027-02-09' });
  });

  it('of an account connected on the 20th is set by a reading from its first day only', async () => {
    const { id } = await putAccount(db);
    // 1 February 2027 is a Monday: the week that holds it begins on that day.
    const judge = { mustStartBy: '2027-02-01' };
    const now = at('20T09:00');
    const to = '2027-02-20';
    expect(await reading(id, [], { from: to, to, now }, judge)).toMatchObject({ moved: false });
    expect(await readTo(db, id)).toEqual(NEVER);
    const whole = { from: '2027-02-01', to, now };
    expect(await reading(id, [], whole, judge)).toMatchObject({ moved: true });
    expect(await readTo(db, id)).toEqual({ readAt: now, through: '2027-02-19' });
  });

  it('stays when it is another one than the caller judged from', async () => {
    const readAt = at('10T09:00');
    const { id } = await putAccount(db, { figures_read_at: readAt });
    for (const judgedFrom of [null, at('10T08:00'), at('10T09:01')]) {
      expect(await reading(id, [figure()], {}, { judgedFrom })).toMatchObject({ moved: false });
    }
    expect((await readTo(db, id)).readAt).toBe(readAt);
    expect(await reading(id, [figure()], {}, { judgedFrom: readAt })).toMatchObject({
      moved: true,
    });
  });

  it('stays when the reading ends before today, or lacks a level that is needed', async () => {
    const { id } = await putAccount(db);
    const yesterday = { to: '2027-02-09' };
    expect(await reading(id, [figure()], yesterday)).toMatchObject({ moved: false });
    const both = { levelsNeeded: ['campaign', 'account'] as const };
    expect(await reading(id, [figure()], {}, both)).toMatchObject({ moved: false });
    expect(await reading(id, [figure()], {}, { levelsNeeded: [] })).toMatchObject({ moved: false });
    expect(await readTo(db, id)).toEqual(NEVER);
  });

  it('counts the days by the start, not by the end: a reading over midnight', async () => {
    // 23:30 on 10 February in Auckland (UTC+13).
    const { id } = await putAccount(db, { time_zone: 'Pacific/Auckland' });
    const now = at('10T10:30');
    const read = await stored(await begun(id, { now }), [figure()], 'p2');
    await inTx(db, (tx) => stopRead(tx, read));
    const end = await stored(await begun(id, { now: at('11T10:30'), to: '2027-02-11' }), []);
    expect(await complete(end)).toMatchObject({ moved: true });
    expect(await readTo(db, id)).toEqual({ readAt: now, through: '2027-02-09' });
  });

  it('needs the level account at TikTok, asked for or not', async () => {
    const { id, externalId } = await putAccount(db, { platform: 'tiktok' });
    const rows = [figure(), figure({ level: 'account', id: externalId, spendMinor: 900 })];
    expect(await reading(id, rows)).toMatchObject({ moved: false });
    expect(await readTo(db, id)).toEqual(NEVER);
    const levels = ['campaign', 'account'] as const;
    expect(await reading(id, rows, { levels })).toMatchObject({ moved: true });
  });
});

describe('the level account', () => {
  const levels = ['campaign', 'account'] as const;

  it('has a row of 0 for a day without one, and keeps a newer reading', async () => {
    const { id, externalId } = await putAccount(db);
    const spent = figure({ level: 'account', id: externalId, spendMinor: 800 });
    const slow = await begun(id, { kind: 'daily', levels, now: at('10T10:00') });
    await reading(id, [figure(), spent], { levels, now: at('10T10:05') });
    const end = await stored(await stored(slow, []), []);
    expect(await complete(end)).toMatchObject({ state: 'complete' });
    expect(await rowsOf(db, id)).toEqual([
      `2027-02-09 account ${externalId}: 800 @10 10:05`,
      '2027-02-09 campaign c1: 700 @10 10:05',
      `2027-02-10 account ${externalId}: 0 @10 10:05`,
    ]);
  });

  it('missing on a day on which a campaign spent fails the reading', async () => {
    const { id, externalId } = await putAccount(db);
    const spent = figure({ level: 'account', id: externalId, spendMinor: 800 });
    await reading(id, [figure(), spent], { levels, now: at('10T08:00') });
    const before = await rowsOf(db, id);
    const judge = { judgedFrom: at('10T08:00') };
    expect(await reading(id, [figure({ spendMinor: 900 })], { levels }, judge)).toEqual({
      state: 'failed',
      code: 'account_missing',
    });
    expect(await rowOf(id)).toMatchObject({ cursor: null, failures: 1, error: 'account_missing' });
    expect((await readTo(db, id)).readAt).toBe(at('10T08:00'));
    // The account's 800 did not become 0.
    expect(await rowsOf(db, id)).toContain(before[0]);
    // Nor by a reading of the level alone, against the campaign's spending of an earlier one.
    expect(await reading(id, [], { levels: ['account'], now: at('10T13:00') }, judge)).toEqual({
      state: 'failed',
      code: 'account_missing',
    });
    expect(await rowsOf(db, id)).toContain(before[0]);
  });
});
