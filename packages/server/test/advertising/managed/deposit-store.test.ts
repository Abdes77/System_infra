// The store of the deposits and of the last look at each balance (step TADMS18d), on the real tables. Amounts
// are hundredths; "100.00" in a name is 10_000. What a reading, a claim and an end leave is compared column by
// column in every order in which they can be written.
import { readdirSync, readFileSync } from 'node:fs';
import type { TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type DepositFact,
  freeMinor,
  monthMinor,
  putIn,
  unexplained,
} from '../../../src/advertising/managed/deposit-amount.ts';
import { lossToReverse } from '../../../src/advertising/managed/deposit-loss.ts';
import {
  matchTransfers,
  type TransferEntry,
} from '../../../src/advertising/managed/deposit-match.ts';
import {
  balanceWithRows,
  blindSince,
  type ClaimInput,
  claimRow,
  type EndInput,
  endRow,
  entryColumns,
  giveEntry,
  insertRow,
  lowerBase,
  moneyOf,
  noteReading,
  noteTransfersRead,
  noteUnreadable,
  type ReadingInput,
  readAccount,
} from '../../../src/advertising/managed/deposit-store.ts';
import { moneyStates, moneyTimelines } from './expected/read.ts';
import {
  inTx,
  later,
  type ManagedTenant,
  managedTenant,
  NOW,
  purgeManagedTenants,
} from './support.ts';

afterAll(purgeManagedTenants);

const HOUR = 60;
const DAY = 24 * HOUR;
type Raw = Record<string, unknown>;

/** One account of a tenant, with the functions of the store each in a transaction of its own. */
class Account {
  readonly id = newId();
  constructor(readonly t: ManagedTenant) {}
  run = <T>(fn: (tx: TenantWriteTx) => Promise<T>) => inTx(this.t.db, fn);
  /** `at` in minutes after `NOW`; the zone is UTC. */
  readingOf(at: number, balanceMinor: number, over: Partial<ReadingInput> = {}): ReadingInput {
    const askedAt = later(at);
    return {
      accountId: this.id,
      balanceMinor,
      minInMinor: null,
      maxBackMinor: null,
      spentMinor: 0,
      timeZone: 'UTC',
      day: askedAt.slice(0, 10),
      month: askedAt.slice(0, 7),
      askedAt,
      suspended: false,
      now: askedAt,
      ...over,
    };
  }
  read = (at: number, balanceMinor: number, over: Partial<ReadingInput> = {}) =>
    this.run((tx) => noteReading(tx, this.readingOf(at, balanceMinor, over)));
  claimOf(at: number, deltaMinor: number, over: Partial<ClaimInput> = {}): ClaimInput {
    return {
      accountId: this.id,
      deltaMinor,
      currency: 'EUR',
      cause: deltaMinor > 0 ? 'top_up' : 'lower',
      requestId: `r${at}`,
      balanceMinor: 0,
      now: later(at),
      ...over,
    };
  }
  async claim(at: number, deltaMinor: number, over: Partial<ClaimInput> = {}) {
    const row = await this.run((tx) => claimRow(tx, this.claimOf(at, deltaMinor, over)));
    if (row === null) throw new Error('another one is open');
    return row;
  }
  end = (at: number, row: DepositFact, over: Partial<EndInput>) =>
    this.run((tx) => endRow(tx, endOf(at, row, over)));
  /** A deposit that is claimed and answered with `done` in the same minute. */
  async sent(at: number, deltaMinor: number): Promise<DepositFact> {
    const done = await this.end(at, await this.claim(at, deltaMinor), { to: 'done' });
    if (done === null) throw new Error('not ended');
    return done;
  }
  /** A list of transfers whose read began at `at` and arrived ten minutes later. */
  listed = (at: number, long: boolean) =>
    this.run((tx) =>
      noteTransfersRead(tx, {
        accountId: this.id,
        readAt: later(at),
        long,
        now: later(at + 10),
      }),
    );
  loss = (at: number, deltaMinor: number) =>
    this.run((tx) =>
      insertRow(tx, {
        accountId: this.id,
        deltaMinor,
        currency: 'EUR',
        cause: 'loss',
        entry: null,
        note: null,
        now: later(at),
      }),
    );
  outside = (at: number, entry: TransferEntry) =>
    this.run((tx) =>
      insertRow(tx, {
        accountId: this.id,
        deltaMinor: entry.deltaMinor,
        currency: 'EUR',
        cause: 'outside',
        entry,
        note: null,
        now: later(at),
      }),
    );
  stored = () => this.t.db.read((tx) => readAccount(tx, this.id));
  money = async (at: number, spentMinor: number) =>
    moneyOf(await this.stored(), { spentMinor, timeZone: 'UTC', now: later(at) });
  raw(table: 'ads_balances' | 'ads_deposits'): Promise<Raw[]> {
    return this.t.db.read(async (tx) => {
      const rows = await tx.query<Raw>(
        `select * from tenant.${table} where account_id = $1::uuid order by ${table === 'ads_deposits' ? 'id' : 'account_id'}`,
        [this.id],
      );
      return rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]),
        ),
      );
    });
  }
  async balance(): Promise<Raw> {
    const [row] = await this.raw('ads_balances');
    if (!row) throw new Error('no balance');
    return row;
  }
}

const endOf = (at: number, row: DepositFact, over: Partial<EndInput>): EndInput => ({
  depositId: row.id,
  from: row.state,
  sentAt: row.sentAt,
  to: 'unknown',
  failedHow: null,
  entry: null,
  netMinor: null,
  note: null,
  nextAt: null,
  now: later(at),
  ...over,
});

const entryOf = (
  id: string,
  deltaMinor: number,
  outOfCenterMinor = deltaMinor,
  over: Partial<TransferEntry> = {},
): TransferEntry => ({
  id,
  accountId: '7111111111111111111',
  deltaMinor,
  outOfCenterMinor,
  at: NOW,
  transfer: true,
  ...over,
});

const account = async () => new Account(await managedTenant());

describe('the readings', () => {
  it('has every column of the balance', async () => {
    const a = await account();
    await a.read(0, 5);
    const camel = (c: string) => c.replace(/_([a-z])/g, (_, l: string) => l.toUpperCase());
    const { suspendedSince, ...row } = (await a.stored()).balance ?? {};
    expect(suspendedSince).toBeNull();
    expect(Object.keys(row).sort()).toEqual(
      Object.keys(await a.balance())
        .map(camel)
        .sort(),
    );
  });

  it('the first reading of a month copies the old number to the base before it writes the new one', async () => {
    const a = await account();
    await a.read(-1, 0);
    await a.sent(0, 30_000);
    await a.read(DAY, 29_000, { spentMinor: 500, minInMinor: 100, maxBackMinor: 28_000 });
    expect(await a.balance()).toMatchObject({
      balance_minor: '29000',
      balance_read_at: later(DAY),
      seen_minor: '29500',
      min_in_minor: '100',
      max_back_minor: '28000',
      out_minor: '1000',
      base_month: '2027-03',
      base_minor: null,
    });
    await a.read(31 * DAY, 25_000, { spentMinor: 4_000 });
    expect(await a.balance()).toMatchObject({
      out_minor: '5000',
      base_month: '2027-04',
      base_minor: '1000',
      min_in_minor: null,
      max_back_minor: null,
    });
    await a.read(32 * DAY, 24_000, { spentMinor: 6_000 });
    expect(await a.balance()).toMatchObject({ out_minor: '6000', base_minor: '1000' });
  });

  it('an older reading that arrives later changes nothing', async () => {
    const a = await account();
    await a.sent(0, 10_000);
    expect(await a.read(60, 9_000)).toBe(true);
    const before = await a.balance();
    expect(await a.read(59, 10_000)).toBe(false);
    expect(await a.read(59, 0, { suspended: true })).toBe(false);
    expect(await a.balance()).toEqual(before);
  });

  it('keeps the last reading of each day, the newest 21, and the day of the zone', async () => {
    const a = await account();
    for (let day = 0; day < 23; day++) await a.read(day * DAY, day);
    await a.read(22 * DAY + 5, 99);
    const { balance } = await a.stored();
    expect(balance?.readings.map((one) => one.balanceMinor)).toEqual([
      ...Array.from({ length: 20 }, (_, n) => n + 2),
      99,
    ]);
    expect(balance?.readings.at(-1)).toEqual({
      day: '2027-03-23',
      askedAt: later(22 * DAY + 5),
      balanceMinor: 99,
    });
    // 31 March, 23:30 in UTC is April in Berlin.
    const night = 30 * DAY + 13 * HOUR + 30;
    const berlin = { timeZone: 'Europe/Berlin', day: '2027-04-01', month: '2027-04' };
    await expect(a.read(night, 1, { timeZone: 'Europe/Berlin' })).rejects.toThrow(RangeError);
    await expect(a.read(night, 1, { ...berlin, month: '2027-03' })).rejects.toThrow(RangeError);
    await a.read(night, 1, berlin);
    expect(await a.balance()).toMatchObject({ base_month: '2027-04' });
  });

  it('is refused while a loss is still to be reversed by it', async () => {
    const a = await account();
    await a.sent(0, 10_000);
    await a.read(1, 3_000, { spentMinor: 6_000 });
    await a.loss(8 * DAY, -1_000);
    const before = await a.balance();
    // 500 of the 1,000 lie there again.
    const again = { spentMinor: 6_000 };
    await expect(a.read(9 * DAY, 3_500, again)).rejects.toThrow('a loss has to be reversed');
    expect(await a.balance()).toEqual(before);
    await a.loss(9 * DAY, 500);
    expect(await a.read(9 * DAY, 3_500, again)).toBe(true);
    // Written off while nobody could read the balance: all of it goes first, whatever the limit says.
    await a.read(10 * DAY, 0, { ...again, suspended: true });
    await a.loss(18 * DAY, -3_500);
    await expect(a.read(19 * DAY, 0, again)).rejects.toThrow('a loss has to be');
  });

  it('money in that was done after the balance was asked for never hides a loss to reverse', async () => {
    const a = await account();
    await a.sent(0, 10_000);
    await a.read(1, 0, { spentMinor: 9_000 });
    await a.loss(8 * DAY, -1_000);
    await a.sent(9 * DAY + 1, 5_000);
    // The 1,000 lie there again, and the 5,000 came after this balance was asked for.
    const late = a.readingOf(9 * DAY, 1_000, { spentMinor: 9_000 });
    await expect(a.run((tx) => noteReading(tx, late))).rejects.toThrow('a loss has to be');
    const { rows } = await a.stored();
    const known = { rows, spentMinor: 9_000, seenMinor: null };
    expect(lossToReverse(known, 1_000)).toBe(0);
    expect(balanceWithRows(rows, late)).toBe(6_000);
    expect(lossToReverse(known, balanceWithRows(rows, late))).toBe(1_000);
  });

  it('only money in that was done since the balance was asked for is added to it', async () => {
    const a = await account();
    await a.sent(0, 10_000);
    await a.sent(5, -3_000);
    await a.sent(6, 2_000);
    const { rows } = await a.stored();
    const added = (at: number, balanceMinor: number) =>
      balanceWithRows(rows, { askedAt: later(at), balanceMinor });
    // Money back that was done since is not added: the balance may still have it, and that is the strict side.
    expect(added(1, 10_000)).toBe(12_000);
    // Done in the instant in which it was asked for: the balance may lack it.
    expect(added(6, 7_000)).toBe(9_000);
    expect(added(7, 9_000)).toBe(9_000);
  });

  it('readAccount for update makes the balance row and holds the account until the transaction ends', async () => {
    const a = await account();
    const order: string[] = [];
    let second: Promise<void> = Promise.resolve();
    await a.run(async (tx) => {
      const locked = await readAccount(tx, a.id, 'for update');
      expect(locked).toMatchObject({ rows: [], balance: { accountId: a.id, seenMinor: null } });
      second = a.listed(5, false).then(() => {
        order.push('the second wrote');
      });
      await new Promise((done) => setTimeout(done, 300));
      order.push('the first ends');
    });
    await second;
    expect(order).toEqual(['the first ends', 'the second wrote']);
    expect(await a.balance()).toMatchObject({ transfers_read_at: later(5) });
  });
});

describe('a reading, a claim and an end in every order', () => {
  type Times = { asked: number; claim: number; end: number };
  type Order = readonly ('reading' | 'claim' | 'end')[];
  const NCE: Order = ['reading', 'claim', 'end'];
  const CNE: Order = ['claim', 'reading', 'end'];
  const CEN: Order = ['claim', 'end', 'reading'];
  const silence = { to: 'failed', failedHow: 'silence' } as const;
  const refused = { to: 'failed', failedHow: 'answer' } as const;
  const done = { to: 'done' } as const;

  /** 100.00 were put in an hour before and 10.00 are spent; then the three, written in this order. */
  async function run(
    t: ManagedTenant,
    order: Order,
    times: Times,
    deltaMinor: number,
    over: Partial<EndInput>,
    balanceMinor: number,
  ) {
    const a = new Account(t);
    await a.sent(-60, 10_000);
    await a.read(-30, 9_500, { spentMinor: 500 });
    let row: DepositFact | null = null;
    for (const what of order) {
      if (what === 'reading') {
        await a.read(times.asked, balanceMinor, { spentMinor: 1_000 });
      } else if (what === 'claim') row = await a.claim(times.claim, deltaMinor);
      else if (row !== null) await a.end(times.end, row, over);
    }
    const { rows, balance } = await a.stored();
    const deposit = (await a.raw('ads_deposits'))[1];
    return {
      seen: balance?.seenMinor,
      out: balance?.outMinor,
      base: balance?.baseMinor,
      balance: balance?.balanceMinor,
      readings: balance?.readings.map((one) => one.balanceMinor),
      since: deposit?.balance_since_minor,
      state: [deposit?.state, deposit?.ended_at],
      putIn: putIn(
        moneyOf(
          { ...(await a.stored()), rows },
          { spentMinor: 1_000, timeZone: 'UTC', now: later(9) },
        ),
      ),
    };
  }

  // Asked first, then claimed, then ended; asked between; asked after both.
  const first = { asked: 1, claim: 2, end: 3 };
  const between = { asked: 2, claim: 1, end: 3 };
  const last = { asked: 3, claim: 1, end: 2 };

  it.each([
    ['done', done, 15_000],
    ['silence', silence, 15_000],
    ['in doubt', { to: 'unknown' }, 15_000],
    ['refused', refused, 10_000],
    ['back to ready', { to: 'ready', nextAt: later(60) }, 10_000],
  ] as const)('money in, %s', async (_, end, put) => {
    const t = await managedTenant();
    // 90.00 there and 10.00 spent, and the 50.00 that were claimed since then.
    const inFirst = [];
    for (const order of [NCE, CNE, CEN])
      inFirst.push(await run(t, order, first, 5_000, end, 9_000));
    expect(inFirst[0]).toMatchObject({ seen: put, out: 1_000, since: null, putIn: put });
    expect(inFirst[0]?.readings).toEqual([9_000]);
    expect(inFirst[1]).toEqual(inFirst[0]);
    expect(inFirst[2]).toEqual(inFirst[0]);

    const inBetween = [];
    for (const order of [CNE, CEN]) {
      inBetween.push(await run(t, order, between, 5_000, end, 9_000));
    }
    expect(inBetween[0]).toMatchObject({ seen: 10_000, out: 1_000, since: '9000', putIn: put });
    // A row that is ready again has no doubt, and its next claim begins a new one.
    const since = end.to === 'ready' ? null : '9000';
    expect(inBetween[1]).toEqual({ ...inBetween[0], since });
  });

  it('money in that is there: after both, the balance has it', async () => {
    const t = await managedTenant();
    const after = await run(t, CEN, last, 5_000, done, 14_000);
    expect(after).toMatchObject({ seen: 15_000, out: 1_000, since: null, putIn: 15_000 });
  });

  it('money back: gone when the balance certainly had it, and never taken off twice', async () => {
    const t = await managedTenant();
    // Stored before the claim: the balance had the 50.00, so they are gone when it is done.
    const sure = await run(t, NCE, first, -5_000, done, 9_000);
    expect(sure).toMatchObject({ seen: 5_000, out: 1_000, readings: [9_000], putIn: 5_000 });
    // It overlaps the claim: the balance may lack them already. Both orders leave the same, on the strict
    // side, and it is no dated reading: the one of half an hour before stays.
    const overlapped = [];
    for (const order of [CNE, CEN])
      overlapped.push(await run(t, order, first, -5_000, done, 9_000));
    expect(overlapped[0]).toMatchObject({ seen: 10_000, readings: [9_500], putIn: 10_000 });
    expect(overlapped[1]).toEqual(overlapped[0]);
    // The base of a month follows from `out`, and is never too high: 1.00 back that the balance of 50.00 may
    // lack counts as gone when the reading overlaps, and only then.
    const outs = [];
    for (const order of [NCE, CNE, CEN]) {
      outs.push((await run(t, order, first, -100, done, 5_000)).out);
    }
    expect(outs).toEqual([5_000, 4_900, 4_900]);
    // Asked for between the two, when the money had left: 40.00 there and 10.00 spent are all that is seen.
    const left = [];
    for (const order of [CNE, CEN]) left.push(await run(t, order, between, -5_000, done, 4_000));
    expect(left[0]).toMatchObject({ seen: 5_000, out: 1_000, since: '4000', readings: [4_000] });
    expect(left[1]).toEqual(left[0]);
    expect(await run(t, CEN, last, -5_000, done, 4_000)).toMatchObject({ seen: 5_000, out: 1_000 });
  });

  it.each([
    ['refused', refused],
    ['silence', silence],
    ['in doubt', { to: 'unknown' }],
  ] as const)('money back, %s: counts as not returned in every order', async (_, end) => {
    const t = await managedTenant();
    for (const [times, orders] of [
      [first, [CNE, CEN]],
      [between, [CNE, CEN]],
    ] as const) {
      const rows = [];
      for (const order of orders) rows.push(await run(t, order, times, -5_000, end, 9_000));
      expect(rows[0]).toMatchObject({ seen: 10_000, putIn: 10_000 });
      expect(rows[1]).toEqual(rows[0]);
    }
    const sure = await run(t, NCE, first, -5_000, end, 9_000);
    expect(sure).toMatchObject({ seen: 10_000, out: 1_000, readings: [9_000], putIn: 10_000 });
  });

  it('money nobody explains is not hidden by money back that the balance lacked already', async () => {
    // 100.00 of ours and 50.00 put in by hand; 30.00 back without an answer, found after a reading.
    const a = await account();
    await a.sent(-60, 10_000);
    const back = await a.claim(0, -3_000);
    await a.end(1, back, { to: 'unknown' });
    await a.read(5, 12_000);
    expect(putIn(await a.money(5, 0))).toBe(12_000);
    await a.end(
      6,
      { ...back, state: 'unknown' },
      { to: 'done', entry: entryOf('t1', -3_000), netMinor: -3_000 },
    );
    expect(putIn(await a.money(6, 0))).toBe(12_000);
  });

  it('in the very instant of a reading: a claim and an end come after it, and a second reading stands', async () => {
    const a = await account();
    // Claimed and done in the millisecond in which the balance was asked for: it may lack the money.
    await a.sent(0, 10_000);
    expect(await a.read(0, 0)).toBe(true);
    expect(await a.balance()).toMatchObject({ seen_minor: '10000', out_minor: '0' });
    expect(await a.read(60, 9_000, { spentMinor: 1_000 })).toBe(true);
    expect((await a.stored()).balance?.readings.map((one) => one.balanceMinor)).toEqual([9_000]);
    const back = await a.claim(61, -5_000);
    // The same instant once more, stored after the claim: it stands, nobody knows whether this answer has the
    // money, so it is no dated reading any more and the money is not taken off when it is done.
    expect(await a.read(60, 9_000, { spentMinor: 1_000 })).toBe(true);
    expect((await a.stored()).balance?.readings).toEqual([]);
    await a.end(62, back, { to: 'done' });
    expect(await a.balance()).toMatchObject({ seen_minor: '10000', balance_read_at: later(60) });
  });

  it('two connections at once leave the numbers of one of the two orders, 20 rounds', async () => {
    const t = await managedTenant();
    for (let round = 0; round < 20; round++) {
      const a = new Account(t);
      await a.sent(-60, 10_000);
      await a.read(-30, 10_000);
      // The first two writers of an account that has no balance yet meet as well.
      const fresh = new Account(t);
      // And the two of an account that has a balance and no deposit: only the balance row can hold them apart.
      const bare = new Account(t);
      await bare.read(-30, 700);
      await Promise.all([
        a.claim(2, 5_000),
        a.read(1, 9_000, { spentMinor: 1_000 }),
        fresh.claim(2, 5_000),
        fresh.read(1, 0),
        bare.claim(2, 5_000),
        bare.read(1, 0, { spentMinor: 1_000 }),
      ]);
      expect(await a.balance()).toMatchObject({ seen_minor: '15000', out_minor: '1000' });
      expect(await fresh.balance()).toMatchObject({ seen_minor: '5000', out_minor: '0' });
      expect(await bare.balance()).toMatchObject({ seen_minor: '6000', out_minor: '1000' });
    }
  });
});

describe('the claim', () => {
  it('takes the row that is ready and begins its doubt anew', async () => {
    const a = await account();
    const row = await a.claim(0, 5_000, { balanceMinor: 700 });
    expect(row).toMatchObject({ deltaMinor: 5_000, state: 'sending', sentAt: NOW, endedAt: null });
    await a.read(5, 800);
    await a.run((tx) =>
      tx.query(
        `update tenant.ads_deposits set reads = 2, paused_seconds = 60, last_complete_at = $2,
                looked_at = $2 where id = $1::uuid`,
        [row.id, NOW],
      ),
    );
    expect(await a.raw('ads_deposits')).toMatchObject([{ balance_since_minor: '800' }]);
    const ready = await a.end(6, row, { to: 'ready', nextAt: later(60) });
    expect(ready).toMatchObject({ id: row.id, state: 'ready', endedAt: null });
    // Another direction, amount and cause are right by then.
    const again = await a.claim(60, -300, { balanceMinor: 900, requestId: 'second' });
    expect(again).toMatchObject({ id: row.id, deltaMinor: -300, cause: 'lower' });
    expect(await a.raw('ads_deposits')).toMatchObject([
      {
        state: 'sending',
        request_id: 'second',
        sent_at: later(60),
        balance_minor: '900',
        reads: 0,
        paused_seconds: 0,
        balance_since_minor: null,
        last_complete_at: null,
        looked_at: null,
      },
    ]);
  });

  it.each([
    [5_000, [900, 1_400, 1_200], '1400'],
    [-500, [900, 300, 600], '300'],
  ])(
    'keeps the highest balance for money in, the lowest for money back: %i',
    async (delta, balances, kept) => {
      const a = await account();
      const row = await a.claim(10, delta);
      await a.read(9, 7);
      expect(await a.raw('ads_deposits')).toMatchObject([{ balance_since_minor: null }]);
      await a.read(11, balances[0] ?? 0);
      await a.end(12, row, { to: 'unknown' });
      await a.read(13, balances[1] ?? 0);
      await a.read(14, balances[2] ?? 0);
      expect(await a.raw('ads_deposits')).toMatchObject([{ balance_since_minor: kept }]);
    },
  );

  it('a reading while the row is ready leaves it null', async () => {
    const a = await account();
    await a.end(1, await a.claim(0, 5_000), { to: 'ready' });
    await a.read(2, 5_000);
    expect(await a.raw('ads_deposits')).toMatchObject([{ balance_since_minor: null }]);
  });

  it('two connections at once: one open deposit, 50 rounds', async () => {
    const t = await managedTenant();
    const a = new Account(t);
    await a.read(-1, 0);
    let put = 0;
    for (let round = 0; round < 50; round++) {
      const claims = [100, 200].map((delta) =>
        a.run((tx) => claimRow(tx, a.claimOf(round, delta))),
      );
      const won = (await Promise.all(claims)).filter((row) => row !== null);
      expect(won).toHaveLength(1);
      const row = won[0] as DepositFact;
      put += row.deltaMinor;
      expect((await a.balance()).seen_minor).toBe(String(put));
      // Half of them go back to `ready`, so that both kinds of claim are raced for.
      if (round % 2 === 0) {
        await a.end(round, row, { to: 'ready' });
        put -= row.deltaMinor;
      } else await a.end(round, row, { to: 'done' });
    }
  });

  it('a second open deposit that no lock saw is answered as "one is open"', async () => {
    const a = await account();
    // Made behind the back of the store, and hidden from its reading by a stand-in for `query`.
    await a.claim(0, 100);
    const second = await a.run((tx) => {
      const blind = {
        ...tx,
        tenantId: tx.tenantId,
        query: async (text: string, params?: unknown[]) => {
          const rows = await tx.query<Raw>(text, params);
          return text.includes('left join') ? rows.map((row) => ({ ...row, d_id: null })) : rows;
        },
      } as unknown as TenantWriteTx;
      return claimRow(blind, a.claimOf(1, 100));
    });
    expect(second).toBeNull();
    expect(await a.raw('ads_deposits')).toHaveLength(1);
  });

  it('refuses another currency and a cause that nobody sends', async () => {
    const a = await account();
    await a.sent(0, 100);
    await expect(a.claim(1, 100, { currency: 'USD' })).rejects.toThrow('another currency');
    for (const cause of ['loss', 'outside', 'lower'] as const) {
      await expect(a.claim(1, 100, { cause })).rejects.toThrow();
    }
    expect((await a.stored()).rows).toHaveLength(1);
  });
});

describe('the end of a deposit', () => {
  it('writes ended_at with every end, and done to done leaves it', async () => {
    const a = await account();
    for (const [n, over] of [
      [10, { to: 'done' }],
      [20, { to: 'failed', failedHow: 'answer' }],
      [30, { to: 'failed', failedHow: 'silence' }],
      [40, { to: 'failed', failedHow: 'staff', note: 'never there' }],
    ] as const) {
      const ended = await a.end(n + 1, await a.claim(n, 100), over);
      expect(ended).toMatchObject({ state: over.to, endedAt: later(n + 1) });
    }
    const [done, answer, silent, staff] = (await a.stored()).rows as DepositFact[];
    if (!done || !answer || !silent || !staff) throw new Error('four rows');
    const entry = entryOf('t1', 90, 100);
    const taxed = await a.end(50, done, { to: 'done', entry, netMinor: 90 });
    expect(taxed).toEqual({ ...done, transactionId: 't1', movedMinor: 100, netMinor: 90 });
    // Found after all, also what staff had settled; that is an end, so it is dated now.
    const found = await a.end(51, silent, {
      to: 'done',
      entry: entryOf('t2', 100),
      netMinor: null,
    });
    expect(found).toMatchObject({ state: 'done', failedHow: null, endedAt: later(51) });
    const settled = await a.end(52, staff, {
      to: 'done',
      entry: entryOf('t3', 100),
      netMinor: 100,
    });
    expect(settled).toMatchObject({ state: 'done', endedAt: later(52) });
    expect((await a.raw('ads_deposits'))[3]).toMatchObject({ note: 'never there' });
    // A certain refusal is never found, a doubt never sent again, a row keeps its entry.
    const wrong: [DepositFact, Partial<EndInput>][] = [
      [answer, { to: 'done', entry: entryOf('t4', 100) }],
      [done, { to: 'failed', failedHow: 'staff' }],
      [done, { to: 'done', entry: entryOf('t5', 100) }],
      [done, { to: 'ready' }],
    ];
    for (const [row, over] of wrong) {
      await expect(a.end(60, row, over)).rejects.toThrow();
    }
    const open = await a.end(61, await a.claim(60, 100), { to: 'unknown' });
    if (!open) throw new Error('no row');
    await expect(a.end(62, open, { to: 'ready' })).rejects.toThrow('does not go from unknown');
    await expect(a.end(62, open, { to: 'failed' })).rejects.toThrow('does not go');
    await expect(a.end(62, open, { to: 'unknown', entry })).rejects.toThrow('does not go');
    // An entry belongs to `done` alone, also where the end itself is allowed.
    const bySilence = { to: 'failed', failedHow: 'silence' } as const;
    await expect(a.end(62, open, { ...bySilence, entry })).rejects.toThrow('does not go');
    expect(await a.end(62, open, bySilence)).toMatchObject({
      state: 'failed',
      transactionId: null,
    });
  });

  it('is null when the row is not as the caller read it', async () => {
    const a = await account();
    const row = await a.claim(0, 100);
    expect(await a.end(1, { ...row, state: 'unknown' }, { to: 'done' })).toBeNull();
    expect(await a.end(1, { ...row, sentAt: later(1) }, { to: 'done' })).toBeNull();
    expect(await a.end(1, { ...row, id: newId() }, { to: 'done' })).toBeNull();
    const answers = await Promise.all([
      a.end(1, row, { to: 'done' }),
      a.end(1, row, { to: 'failed', failedHow: 'answer' }),
    ]);
    expect(answers.filter((one) => one === null)).toHaveLength(1);
  });
});

describe('what an entry writes', () => {
  // [without tax, with it] and what a new row gets: delta, moved, net, whether it is a transfer.
  const NEW: [number, number, ReturnType<typeof entryColumns>][] = [
    [0, 500, { deltaMinor: 500, movedMinor: 500, netMinor: null, transfer: true }],
    [600, 500, { deltaMinor: 500, movedMinor: 600, netMinor: 600, transfer: true }],
    [500, 600, { deltaMinor: 500, movedMinor: 600, netMinor: 500, transfer: true }],
    [500, 0, { deltaMinor: 500, movedMinor: 500, netMinor: 500, transfer: true }],
    [500, -500, { deltaMinor: -500, movedMinor: -500, netMinor: null, transfer: false }],
    [700, -500, { deltaMinor: -500, movedMinor: -500, netMinor: null, transfer: false }],
    [0, 0, null],
  ];
  // Money back counts with the smallest amount that is known, and `moved_minor` is the one farther from 0: where
  // the two amounts of an entry differ, its `net_minor` is the nearer one, whichever of the two that is.
  const backNet = (untaxed: number, whole: number, net: number | null) =>
    untaxed > 0 && whole > 0 && untaxed !== whole ? -Math.min(untaxed, whole) : net && -net;
  const mirrored = NEW.map(([untaxed, whole, want]): (typeof NEW)[number] => [
    -untaxed || 0,
    -whole || 0,
    want && {
      ...want,
      deltaMinor: -want.deltaMinor,
      movedMinor: want.movedMinor && -want.movedMinor,
      netMinor: backNet(untaxed, whole, want.netMinor),
    },
  ]);

  it.each([...NEW, ...mirrored])('a new row for %i and %i', async (untaxed, whole, want) => {
    const entry = entryOf('t1', untaxed, whole);
    expect(entryColumns(entry, untaxed, null)).toEqual(want);
    const a = await account();
    if (want === null) {
      await expect(a.outside(5, entry)).rejects.toThrow('moved nothing');
      expect((await a.stored()).rows).toEqual([]);
      return;
    }
    const made = await a.outside(5, entry);
    const at = { sentAt: NOW, endedAt: later(5), transactionId: 't1' };
    expect(made).toMatchObject({ ...want, ...at, state: 'done', cause: 'outside' });
    expect((await a.stored()).rows).toEqual([made]);
  });

  // The same entries given to a deposit of ours: its own amount stays, and a wrong sign writes nothing.
  const GIVEN: [number, number, number, number | null, number | null][] = [
    [500, 0, 500, 500, null],
    [500, 600, 500, 600, 600],
    [500, 500, 0, 500, 500],
    [500, 500, -500, 500, 500],
    [500, -500, -500, null, null],
    [500, 0, 0, null, null],
    [600, 500, 600, 600, 500],
    [600, 600, 500, 600, 600],
  ];
  it.each([
    ...GIVEN,
    ...GIVEN.map(([delta, untaxed, whole, moved, net]): (typeof GIVEN)[number] => [
      -delta,
      -untaxed || 0,
      -whole || 0,
      moved && -moved,
      backNet(untaxed, whole, net),
    ]),
  ])('a deposit of %i with %i and %i', async (delta, untaxed, whole, moved, net) => {
    const a = await account();
    const row = await a.claim(0, delta);
    const entry = entryOf('t1', untaxed, whole);
    const after = await a.end(1, row, { to: 'done', entry, netMinor: untaxed });
    const written = { deltaMinor: delta, movedMinor: moved, netMinor: net };
    expect(after).toMatchObject({ ...written, transactionId: 't1' });
    expect((await a.stored()).rows).toEqual([after]);
  });

  it('money back of which TikTok keeps a part counts with what came back, also when it is given', async () => {
    // expected/money.json, `moved-more-in-less-back`: 100.00 in with 19.00 of tax on top, 50.00 asked back, 45.00
    // came. With 50.00 counted as returned, 5.00 that TikTok kept would be free, and sent once more.
    const state = moneyStates().find((one) => one.id === 'moved-more-in-less-back');
    if (!state) throw new Error('no state');
    const { spentMinor } = state.given.account;
    const kept = entryOf('t2', -50, -45);
    for (const how of ['listed', 'given'] as const) {
      const a = await account();
      const put = await a.sent(0, 100);
      await a.end(1, put, { to: 'done', entry: entryOf('t1', 100, 119), netMinor: 100 });
      const back = await a.sent(2, -50);
      if (how === 'listed') {
        const { rows } = await a.stored();
        const [pair, ...more] = matchTransfers(kept.accountId, rows, [kept]).matched;
        expect([pair?.depositId, pair?.netMinor, more]).toEqual([back.id, -50, []]);
        await a.end(3, back, { to: 'done', entry: kept, netMinor: pair?.netMinor ?? null });
      } else {
        // The row that the list made of it holds both amounts too, and gives both on.
        const outside = await a.outside(3, kept);
        expect(outside).toMatchObject({ deltaMinor: -45, movedMinor: -50, netMinor: -45 });
        const give = { from: outside.id, to: back.id, netMinor: -50, note: 'seen', now: later(4) };
        await a.run((tx) => giveEntry(tx, give));
      }
      const { rows } = await a.stored();
      expect(rows.find((row) => row.id === back.id)).toMatchObject({
        deltaMinor: -50,
        movedMinor: -50,
        netMinor: -45,
        transactionId: 't2',
      });
      expect(putIn({ rows, spentMinor, seenMinor: null })).toBe(state.expect.putIn);
    }
  });

  it('an amount without tax that is farther from 0 than what was moved is not believed', () => {
    expect(entryColumns(entryOf('t', 500, 500), 501, 500)).toMatchObject({ netMinor: null });
    expect(entryColumns(entryOf('t', -500, -500), -501, -500)).toMatchObject({ netMinor: null });
    expect(() => entryColumns(entryOf('t', 0.5, 1), null, null)).toThrow(RangeError);
  });

  it('an entry whose type is unclear stays so until staff say that it was a transfer', async () => {
    const a = await account();
    await a.sent(0, 10_000);
    const entry = entryOf('t1', -6_000, -6_000, { transfer: false });
    const row = await a.outside(5, entry);
    expect(putIn(await a.money(5, 0))).toBe(10_000);
    const again = await a.end(6, row, { to: 'done', entry, netMinor: -6_000 });
    expect(again).toEqual(row);
    const settled = await a.end(7, row, { to: 'done', isTransfer: true });
    expect(settled).toEqual({ ...row, transfer: true });
    expect(putIn(await a.money(7, 0))).toBe(4_000);
    const other = await a.outside(8, {
      ...entry,
      id: 't2',
      deltaMinor: -10,
      outOfCenterMinor: -10,
    });
    const none = await a.end(9, other, { to: 'failed', failedHow: 'staff' });
    if (!none) throw new Error('no row');
    expect(none).toMatchObject({ state: 'failed', transfer: false, endedAt: later(9) });
    await expect(a.end(10, none, { to: 'done' })).rejects.toThrow('does not go');
  });

  it('is given to a deposit of ours once: three rows for two become two', async () => {
    const a = await account();
    const first = await a.sent(0, 5_000);
    await a.end(2, first, { to: 'done', entry: entryOf('t1', 5_000), netMinor: 5_000 });
    const lost = await a.claim(3, 5_000);
    const silent = await a.end(4, lost, { to: 'failed', failedHow: 'silence' });
    const outside = await a.outside(5, entryOf('t2', 4_800, 5_000));
    expect(putIn(await a.money(5, 0))).toBe(14_800);
    const give = { from: outside.id, to: lost.id, netMinor: 4_800, note: 'seen on the page' };
    await a.run((tx) => giveEntry(tx, { ...give, now: later(6) }));
    const { rows } = await a.stored();
    expect(rows.slice(1)).toEqual([
      {
        ...silent,
        state: 'done',
        failedHow: null,
        endedAt: later(6),
        transactionId: 't2',
        movedMinor: 5_000,
        netMinor: 4_800,
      },
      {
        ...outside,
        state: 'failed',
        failedHow: 'staff',
        endedAt: later(6),
        transactionId: 'given:t2',
      },
    ]);
    expect(putIn(await a.money(6, 0))).toBe(9_800);
    // Not twice, not to a row that has one, not across accounts, and not what is no transfer.
    const other = new Account(a.t);
    const theirs = await other.sent(0, 5_000);
    const third = await a.outside(7, entryOf('t3', 100));
    const unclear = await a.outside(7, entryOf('t4', 5_000, 5_000, { transfer: false }));
    const bare = await a.sent(8, 5_000);
    const back = await a.sent(9, -100);
    for (const [from, to] of [
      [outside.id, bare.id],
      [third.id, first.id],
      [third.id, theirs.id],
      [third.id, back.id],
      [third.id, unclear.id],
      [unclear.id, bare.id],
      [bare.id, first.id],
    ] as [string, string][]) {
      const tried = a.run((tx) => giveEntry(tx, { ...give, from, to, now: later(9) }));
      await expect(tried).rejects.toThrow();
    }
    // One that is done stays done since when it was.
    await a.run((tx) => giveEntry(tx, { ...give, from: third.id, to: bare.id, now: later(10) }));
    expect((await a.stored()).rows.find((row) => row.id === bare.id)).toMatchObject({
      endedAt: bare.endedAt,
      transactionId: 't3',
    });
  });

  it('what is seen follows a deposit that is given its entry', async () => {
    const a = await account();
    await a.read(0, 0);
    const lost = await a.claim(1, 5_000);
    await a.end(2, lost, { to: 'failed', failedHow: 'silence' });
    const outside = await a.outside(3, entryOf('t1', 4_800, 5_000, { at: later(1) }));
    expect(await a.balance()).toMatchObject({ seen_minor: '5000' });
    const give = { from: outside.id, to: lost.id, netMinor: 4_800, note: 'x', now: later(4) };
    await a.run((tx) => giveEntry(tx, give));
    // 48.00 of it arrived. The same reading stored once more says the same: nothing follows from the order.
    expect(await a.balance()).toMatchObject({ seen_minor: '4800' });
    await a.read(0, 0);
    expect(await a.balance()).toMatchObject({ seen_minor: '4800' });
  });

  it('with the longest id that an entry may have', async () => {
    const a = await account();
    const to = await a.sent(0, 100);
    const from = await a.outside(1, entryOf('9'.repeat(100), 100));
    const give = { from: from.id, to: to.id, netMinor: null, note: 'x', now: later(2) };
    await a.run((tx) => giveEntry(tx, give));
    expect((await a.stored()).rows[1]?.transactionId).toBe(`given:${from.id}`);
  });

  it('an outside row and a loss never change what is seen', async () => {
    const a = await account();
    await a.read(0, 700);
    await a.outside(1, entryOf('t1', 300, 300, { at: later(1) }));
    expect(await a.balance()).toMatchObject({ seen_minor: '700' });
    // Nor when the reading is stored after it: what is seen is the same in either order.
    await a.read(0, 700);
    expect(await a.balance()).toMatchObject({ seen_minor: '700' });
    await a.loss(2, -10);
    expect(await a.balance()).toMatchObject({ seen_minor: '700' });
    const wrong = { accountId: a.id, deltaMinor: 1, currency: 'EUR', note: null, now: NOW };
    for (const over of [
      { cause: 'outside', entry: null },
      { cause: 'loss', entry: entryOf('t9', 1) },
    ] as const) {
      await expect(a.run((tx) => insertRow(tx, { ...wrong, ...over }))).rejects.toThrow('belongs');
    }
  });
});

describe('an account that nobody can read', () => {
  it('suspended on the last day of a month and read three times: since when stays the first', async () => {
    const a = await account();
    await a.sent(0, 10_000);
    await a.read(29 * DAY, 4_000, { spentMinor: 6_000 });
    const before = await a.balance();
    const since = { day: '2027-03-31', at: later(30 * DAY) };
    // The third one was asked for first and arrives last.
    for (const at of [30 * DAY + 60, 31 * DAY, 30 * DAY]) {
      expect(await a.read(at, 0, { spentMinor: 6_000, suspended: true })).toBe(true);
    }
    const now = await a.balance();
    const mark = { day: since.day, askedAt: since.at, balanceMinor: 0, suspended: true };
    const readings = [...(before.readings as unknown[]), mark];
    expect({ ...now, updated_at: null }).toEqual({ ...before, readings, updated_at: null });
    const { balance } = await a.stored();
    expect(balance?.suspendedSince).toEqual(since);
    expect(balance?.readings.map((one) => one.day)).toEqual(['2027-03-30']);
    expect(blindSince(balance, 'UTC')).toEqual(since);
    // A balance that was asked for before the suspension says nothing about its end.
    await a.read(29 * DAY + 60, 4_000, { spentMinor: 6_000 });
    expect((await a.stored()).balance?.suspendedSince).toEqual(since);
    await a.run((tx) => noteUnreadable(tx, { accountId: a.id, now: later(31 * DAY) }));
    await a.read(32 * DAY, 4_000, { spentMinor: 6_000 });
    const good = (await a.stored()).balance;
    expect(good).toMatchObject({ suspendedSince: null, unreadableSince: null, baseMinor: 6_000 });
    expect(blindSince(good, 'UTC')).toBeNull();
  });

  it('money-4 by moneyOf: 40.00 written off while it is suspended frees them', async () => {
    const steps = moneyTimelines().find((one) => one.id === 'money-4')?.steps ?? [];
    const want = (hour: number) => (steps.find((s) => s.hour === hour)?.putIn.first ?? 0) * 100;
    const at = (hour: number) => hour * HOUR;
    const a = await account();
    await a.sent(at(1), 10_000);
    await a.read(at(2), 10_000);
    await a.read(at(32), 0, { spentMinor: 6_000, suspended: true });
    expect(putIn(await a.money(at(32), 6_000))).toBe(want(32));
    // From its first moment, not only after the 7 days of a closed account.
    expect(await a.money(at(32), 6_000)).toMatchObject({ seenMinor: null });
    await a.loss(at(201), -4_000);
    expect((await a.stored()).balance?.seenMinor).toBe(10_000);
    expect(await a.money(at(201), 6_000)).toMatchObject({ seenMinor: null });
    expect(putIn(await a.money(at(201), 6_000))).toBe(want(201));
    // It appears again: the loss goes back first, then the reading is stored.
    await a.loss(at(301), 4_000);
    await a.read(at(301), 4_000, { spentMinor: 6_000 });
    expect(putIn(await a.money(at(301), 6_000))).toBe(want(301));
    await a.sent(at(302), -4_000);
    expect(putIn(await a.money(at(302), 6_000))).toBe(want(302));
    await a.read(at(303), 0, { spentMinor: 6_000 });
    await a.sent(at(304), 4_000);
    expect(putIn(await a.money(at(304), 6_000))).toBe(want(304));
  });

  it('a closed account: since the first failed look, or since staff closed it by hand', async () => {
    const a = await account();
    await a.sent(0, 10_000);
    await a.read(10, 4_000, { spentMinor: 6_000 });
    const failed = (at: number) =>
      a.run((tx) => noteUnreadable(tx, { accountId: a.id, now: later(at) }));
    const set = (column: string, at: number) =>
      a.run((tx) =>
        tx.query(`update tenant.ads_balances set ${column} = $2 where account_id = $1::uuid`, [
          a.id,
          later(at),
        ]),
      );
    const since = async (zone = 'UTC') => blindSince((await a.stored()).balance, zone);
    // Asked for before the reading that stands: the account was read since.
    await failed(9);
    expect((await a.stored()).balance?.unreadableSince).toBeNull();
    await failed(30);
    await failed(40);
    await failed(20);
    expect((await a.stored()).balance?.unreadableSince).toBe(later(20));
    // An open account only fails to answer.
    expect(await since()).toBeNull();
    await set('closed_at', 50);
    expect(await since()).toEqual({ day: '2027-03-01', at: later(20) });
    expect(await since('Pacific/Kiritimati')).toEqual({ day: '2027-03-02', at: later(20) });
    const last = 20 + 7 * DAY;
    expect(await a.money(last - 1, 6_000)).toMatchObject({ seenMinor: 10_000 });
    expect(await a.money(last, 6_000)).toMatchObject({ seenMinor: null });
    await set('closed_by_hand_at', 15);
    expect(await since()).toEqual({ day: '2027-03-01', at: later(15) });
    // Read again after staff said so.
    await a.read(60, 4_000, { spentMinor: 6_000 });
    expect(await since()).toBeNull();
    expect(await a.money(90 * DAY, 6_000)).toMatchObject({ seenMinor: 10_000 });
  });
});

describe('a list of transfers that was read to its end', () => {
  const short = 'transfers_read_at';
  const long = 'transfers_long_read_at';

  it('a short read leaves the long one, a long read is both, and only the two are written', async () => {
    const a = await account();
    await a.sent(0, 10_000);
    await a.read(1, 9_000, { spentMinor: 1_000 });
    const before = { ...(await a.balance()), updated_at: null };
    const now = async () => ({ ...(await a.balance()), updated_at: null });
    await a.listed(10, false);
    expect(await now()).toEqual({ ...before, [short]: later(10) });
    await a.listed(20, true);
    expect(await now()).toEqual({ ...before, [short]: later(20), [long]: later(20) });
    await a.listed(30, false);
    expect(await now()).toEqual({ ...before, [short]: later(30), [long]: later(20) });
    expect((await a.stored()).balance).toMatchObject({
      transfersReadAt: later(30),
      transfersLongReadAt: later(20),
    });
  });

  it('an older read that arrives later moves neither instant back', async () => {
    const a = await account();
    await a.listed(20, true);
    await a.listed(40, false);
    const before = await a.balance();
    await a.listed(39, false);
    await a.listed(19, true);
    await a.listed(40, false);
    expect(await a.balance()).toEqual(before);
    // Older than the short read, newer than the long one: it is news for the long one alone.
    await a.listed(30, true);
    expect(await a.balance()).toMatchObject({ [short]: later(40), [long]: later(30) });
  });

  it('makes the balance row of an account that has none, with nothing else in it', async () => {
    for (const isLong of [false, true]) {
      const a = await account();
      expect(await a.raw('ads_balances')).toEqual([]);
      await a.listed(5, isLong);
      expect(await a.balance()).toMatchObject({
        balance_minor: null,
        balance_read_at: null,
        seen_minor: null,
        readings: [],
        [short]: later(5),
        [long]: isLong ? later(5) : null,
      });
    }
  });
});

describe('the base of the month', () => {
  it('tax that lowers the balance frees nothing', async () => {
    const a = await account();
    await a.sent(0, 10_000);
    const look = async (at: number, balance: number) => {
      await a.read(at, balance, { spentMinor: 9_000 });
      const put = putIn(await a.money(at, 9_000));
      return [put, freeMinor({ receivedMinor: 10_000, costs: [], putIns: [put] })];
    };
    expect(await look(DAY, 1_000)).toEqual([10_000, 0]);
    expect(await look(2 * DAY, 100)).toEqual([10_000, 0]);
    expect((await a.stored()).balance?.readings.map((r) => [r.day, r.balanceMinor])).toEqual([
      ['2027-03-02', 1_000],
      ['2027-03-03', 100],
    ]);
  });

  it('old-gap-of-tax: a loss lowers it, late spending still counts, a reversal raises it again', async () => {
    const state = moneyStates().find((one) => one.id === 'old-gap-of-tax');
    if (!state) throw new Error('no state');
    const { given, expect: want } = state;
    const a = await account();
    await a.sent(0, 300);
    await a.read(DAY, given.balanceMinor, { spentMinor: 200 });
    // The gap of 30 shows in no figure: 300 put in, 70 there.
    await a.read(31 * DAY, given.balanceMinor, { spentMinor: 200 });
    expect(await a.balance()).toMatchObject({ base_minor: '230', out_minor: '230' });
    const month = async (balanceMinor: number) =>
      monthMinor({
        ...given,
        balanceMinor,
        putInMinor: putIn({ ...(await a.money(31 * DAY, 200)), seenMinor: null }),
        baseMinor: (await a.stored()).balance?.baseMinor ?? null,
      });
    expect(await month(70)).toBe(want.month);
    const write = (byMinor: number) =>
      a.run(async (tx) => {
        const row = { accountId: a.id, currency: 'EUR', cause: 'loss', entry: null } as const;
        await insertRow(tx, { ...row, deltaMinor: -byMinor, note: null, now: later(32 * DAY) });
        await lowerBase(tx, { accountId: a.id, byMinor, moved: null });
      });
    await write(30);
    expect(await a.balance()).toMatchObject({ base_minor: '200', out_minor: '200' });
    expect(await month(70)).toBe(want.month);
    // 30 are spent and in no figure: 40 there. With the old base they would not count: 160.
    expect(await month(40)).toBe(200 - 30 - 40);
    await write(-30);
    expect(await a.balance()).toMatchObject({ base_minor: '230', out_minor: '230' });
  });

  it('money back that is found later lowers what it was part of, and null stays null', async () => {
    const a = await account();
    const lower = (byMinor: number, at: number | null) =>
      a.run((tx) => {
        const moved = at === null ? null : { month: later(at).slice(0, 7), at: later(at) };
        return lowerBase(tx, { accountId: a.id, byMinor, moved });
      });
    const both = async () => {
      const { out_minor: out, base_minor: base } = await a.balance();
      return [out, base];
    };
    await lower(5, null);
    expect(await both()).toEqual([null, null]);
    await a.read(0, 0, { spentMinor: 100 });
    await lower(5, null);
    expect(await both()).toEqual(['95', null]);
    await a.read(31 * DAY, 0, { spentMinor: 100 });
    expect(await both()).toEqual(['100', '95']);
    await lower(10, 20 * DAY);
    expect(await both()).toEqual(['90', '85']);
    // In the month of the base; at the instant of the last reading; after it.
    await lower(10, 31 * DAY);
    expect(await both()).toEqual(['80', '85']);
    await lower(10, 31 * DAY + 1);
    expect(await both()).toEqual(['80', '85']);
    await lower(100, null);
    expect(await both()).toEqual(['-20', '-15']);
  });
});

describe('attack cases', () => {
  it('a tenant reads and writes nothing of another one, also with its ids', async () => {
    const mine = await account();
    const row = await mine.claim(0, 10_000);
    const outside = await mine.outside(1, entryOf('t1', 10_000));
    await mine.read(2, 10_000);
    const before = [await mine.raw('ads_balances'), await mine.raw('ads_deposits')];
    // The other tenant, with the id of this account.
    const b = Object.assign(await account(), { id: mine.id });
    const nothing = { accountId: mine.id, currency: null, rows: [], balance: null };
    expect(await b.stored()).toEqual(nothing);
    expect(await b.end(3, row, { to: 'done' })).toBeNull();
    const give = { from: outside.id, to: row.id, netMinor: null, note: 'x', now: NOW };
    await expect(b.run((tx) => giveEntry(tx, give))).rejects.toThrow('no such deposit');
    await b.read(90, 0, { suspended: true });
    await b.read(91, 5);
    await b.run((tx) => noteUnreadable(tx, { accountId: b.id, now: later(95) }));
    await b.listed(95, true);
    await b.run((tx) => lowerBase(tx, { accountId: b.id, byMinor: 5, moved: null }));
    await b.loss(96, -1);
    expect(await b.claim(97, 100)).toMatchObject({ deltaMinor: 100 });
    expect([await mine.raw('ads_balances'), await mine.raw('ads_deposits')]).toEqual(before);
    expect((await b.stored()).rows).toHaveLength(2);
  });

  it('10^15 and a balance below 0', async () => {
    const a = await account();
    const huge = 10 ** 15;
    await a.sent(0, huge);
    await a.read(1, huge);
    expect(await a.balance()).toMatchObject({
      balance_minor: String(huge),
      seen_minor: String(huge),
    });
    expect((await a.stored()).rows[0]?.deltaMinor).toBe(huge);
    await a.read(2, -700, { spentMinor: huge });
    const { balance } = await a.stored();
    expect(balance).toMatchObject({ balanceMinor: -700, seenMinor: huge, outMinor: huge });
    expect(unexplained(await a.money(2, huge))).toBe(0);
    // Beyond what a number holds: refused going in, and never rounded coming out.
    await expect(a.claim(3, 2 ** 53)).rejects.toThrow(RangeError);
    await a.run((tx) =>
      tx.query(
        `update tenant.ads_deposits set delta_minor = 9007199254740993 where account_id = $1::uuid`,
        [a.id],
      ),
    );
    await expect(a.stored()).rejects.toThrow(RangeError);
  });

  it('no other file writes the two tables', () => {
    const root = new URL('../../../../../', import.meta.url);
    const writes: string[] = [];
    for (const group of ['packages', 'apps']) {
      for (const name of readdirSync(new URL(`${group}/`, root))) {
        const src = new URL(`${group}/${name}/src/`, root);
        let files: string[] = [];
        try {
          files = readdirSync(src, { recursive: true, encoding: 'utf8' });
        } catch {
          continue;
        }
        for (const file of files.filter((one) => /\.tsx?$/.test(one))) {
          const code = readFileSync(new URL(file, src), 'utf8');
          // Any statement that writes, and the tables of the schema, which a query builder would take.
          const sql =
            /(insert\s+into|update|delete\s+from|merge\s+into|truncate)\s+(only\s+)?"?(tenant"?\.)?"?ads_(deposits|balances)\b/i;
          const built = /\b(insert|update|delete)\(\s*(\w+\.)?ads(Deposits|Balances)\b/;
          if (sql.test(code) || built.test(code)) writes.push(`${name}/${file}`);
        }
      }
    }
    expect(writes).toEqual(['server/advertising/managed/deposit-store.ts']);
    const own = new URL('packages/server/src/advertising/managed/deposit-store.ts', root);
    expect(readFileSync(own, 'utf8')).not.toMatch(/delete\s+from/i);
  });
});
