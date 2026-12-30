// The list of TikTok, the word of staff and the losses (step TADMS20d), on the real tables. Amounts are
// hundredths; "100.00" in a name is 10_000. Day 1 is a day after `NOW`. The six timelines of the money cases are
// played here once more, with the store in the place of the model.
import { readdirSync, readFileSync } from 'node:fs';
import type { TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import * as fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  amountIn,
  type DepositFact,
  freeMinor,
  monthMinor,
  putIn,
} from '../../../src/advertising/managed/deposit-amount.ts';
import { amountBack, leftMinor } from '../../../src/advertising/managed/deposit-loss.ts';
import type { TransferEntry } from '../../../src/advertising/managed/deposit-match.ts';
import {
  applyReading,
  applyTransfers,
  ForeignEntry,
  listedFrom,
  maySettle,
  planTransfers,
  settleDeposit,
  type Word,
  writeOff,
  writeOffReading,
} from '../../../src/advertising/managed/deposit-settle.ts';
import {
  claimRow,
  type EndInput,
  endRow,
  entryColumns,
  insertRow,
  moneyOf,
  readAccount,
} from '../../../src/advertising/managed/deposit-store.ts';
import { type MoneyTimeline, moneyTimelines } from './expected/read.ts';
import {
  inTx,
  later,
  type ManagedTenant,
  managedTenant,
  NOW,
  purgeManagedTenants,
} from './support.ts';

const HOUR = 60;
const DAY = 24 * HOUR;
const SECOND = 1 / 60;
const EXTERNAL = '7111111111111111111';

let tenant: ManagedTenant;
beforeAll(async () => {
  tenant = await managedTenant();
});
afterAll(purgeManagedTenants);

type By = 'staff' | 'job';

/** One TikTok account. Every call is a transaction of its own; `at` in minutes after `NOW`, the zone is UTC. */
class Account {
  readonly id = newId();
  /** The known spending. */
  spent = 0;
  constructor(readonly t: ManagedTenant = tenant) {}
  run = <T>(fn: (tx: TenantWriteTx) => Promise<T>) => inTx(this.t.db, fn);

  read(at: number, balanceMinor: number, suspended = false) {
    const askedAt = later(at);
    return this.run((tx) =>
      applyReading(tx, {
        accountId: this.id,
        balanceMinor,
        minInMinor: null,
        maxBackMinor: null,
        spentMinor: this.spent,
        timeZone: 'UTC',
        day: askedAt.slice(0, 10),
        month: askedAt.slice(0, 7),
        askedAt,
        suspended,
        now: askedAt,
      }),
    );
  }
  list(at: number, entries: readonly TransferEntry[], long = true) {
    return this.run((tx) =>
      applyTransfers(tx, {
        accountId: this.id,
        externalId: EXTERNAL,
        currency: 'EUR',
        timeZone: 'UTC',
        entries,
        spentMinor: this.spent,
        askedAt: later(at),
        long,
        now: later(at),
      }),
    );
  }
  async claim(at: number, deltaMinor: number, balanceMinor = 0) {
    const row = await this.run((tx) =>
      claimRow(tx, {
        accountId: this.id,
        deltaMinor,
        currency: 'EUR',
        cause: deltaMinor > 0 ? 'top_up' : 'lower',
        requestId: `r${Math.round(at)}`,
        balanceMinor,
        now: later(at),
      }),
    );
    if (row === null) throw new Error('another one is open');
    return row;
  }
  async end(at: number, row: DepositFact, to: EndInput['to'], how: EndInput['failedHow'] = null) {
    const ended = await this.run((tx) =>
      endRow(tx, {
        depositId: row.id,
        from: row.state,
        sentAt: row.sentAt,
        to,
        failedHow: how,
        entry: null,
        netMinor: null,
        note: null,
        nextAt: null,
        now: later(at),
      }),
    );
    if (ended === null) throw new Error('not ended');
    return ended;
  }
  sent = async (at: number, minor: number) => this.end(at, await this.claim(at, minor), 'done');
  /** Sent without an answer, and called silent a day later. */
  silent = async (at: number, minor: number) =>
    this.end(at + DAY, await this.claim(at, minor), 'failed', 'silence');
  loss(at: number, deltaMinor: number) {
    const loss = { accountId: this.id, deltaMinor, currency: 'EUR', cause: 'loss' } as const;
    return this.run((tx) => insertRow(tx, { ...loss, entry: null, note: null, now: later(at) }));
  }
  say(at: number, row: { id: string }, was: Word['was'], entryOf: string | null = null) {
    return this.run((tx) =>
      settleDeposit(tx, {
        word: { depositId: row.id, was, entryOf },
        spentMinor: this.spent,
        timeZone: 'UTC',
        note: 'seen on the page',
        now: later(at),
      }),
    );
  }
  stored = () => this.t.db.read((tx) => readAccount(tx, this.id));
  rows = async () => (await this.stored()).rows;
  async row(id: string): Promise<DepositFact> {
    const found = (await this.rows()).find((one) => one.id === id);
    if (!found) throw new Error('no such row');
    return found;
  }
  losses = async () =>
    (await this.rows()).filter((row) => row.cause === 'loss').map((row) => row.deltaMinor);
  putIn = async (at: number) =>
    putIn(
      moneyOf(await this.stored(), { spentMinor: this.spent, timeZone: 'UTC', now: later(at) }),
    );
  /** The spending through the day that counts is the known one unless it is given; null: not settled. */
  async off(at: number, by: By, amountMinor: number | null = null, through?: number | null) {
    const reading = writeOffReading(await this.stored(), {
      by,
      timeZone: 'UTC',
      now: later(at),
    });
    const minor = through === undefined ? this.spent : through;
    const day = reading?.day ?? later(at).slice(0, 10);
    return this.offBy(at, by, amountMinor, minor === null ? null : { day, minor });
  }
  offBy(
    at: number,
    by: By,
    amountMinor: number | null,
    spentThrough: { day: string; minor: number } | null,
  ) {
    return this.run((tx) =>
      writeOff(tx, {
        accountId: this.id,
        amountMinor,
        spentThrough,
        spentMinor: this.spent,
        by,
        timeZone: 'UTC',
        note: null,
        now: later(at),
      }),
    );
  }
  async figures() {
    const { balance } = await this.stored();
    return { out: balance?.outMinor, base: balance?.baseMinor };
  }
}

const entry = (
  id: string,
  at: number,
  deltaMinor: number,
  outOfCenterMinor = deltaMinor,
  transfer = true,
): TransferEntry => ({
  id,
  accountId: EXTERNAL,
  deltaMinor,
  outOfCenterMinor,
  at: later(at),
  transfer,
});
const twin = (at: number) => ({ ok: false, why: 'twin_open', from: later(at) });
const no = (why: string) => ({ ok: false, why, from: null });
const said = { ok: true, reversedMinor: 0 };
const written = (writtenMinor: number) => ({ ok: true, writtenMinor });
const tooEarly = { ok: false, why: 'too_early', allowedMinor: 0 };
const tooMuch = (allowedMinor: number) => ({ ok: false, why: 'too_much', allowedMinor });

describe('a silent deposit is not settled as failed while its entry stands in another row', () => {
  it('100.00 received, 50.00 twice: the entry of the first went to the second', async () => {
    const a = new Account();
    const first = await a.silent(DAY, 5_000);
    const second = await a.sent(2 * DAY + 1, 5_000);
    const taken = entry('t1', 2 * DAY + HOUR, 5_000);
    expect(await a.list(3 * DAY, [taken])).toMatchObject({ done: [second.id], outside: [] });
    // By 5 days and the same amount without an id this would be allowed, and 50.00 more would go.
    expect(await a.say(3 * DAY, first, 'failed')).toEqual(twin(12 * DAY + 1));
    await a.list(12 * DAY, [taken]);
    expect(await a.say(12 * DAY + HOUR, first, 'failed')).toEqual(twin(12 * DAY + 1));
    const put = await a.putIn(12 * DAY);
    expect(put).toBe(10_000);
    expect(freeMinor({ receivedMinor: 10_000, costs: [], putIns: [put] })).toBe(0);
    await a.list(12 * DAY + 1, [taken]);
    expect(await a.say(12 * DAY + HOUR, first, 'failed')).toEqual(said);
    expect(await a.putIn(12 * DAY + HOUR)).toBe(5_000);
  });

  it('the entry of the second on day 6 ends the first', async () => {
    const a = new Account();
    const first = await a.silent(DAY, 5_000);
    await a.sent(2 * DAY + 1, 5_000);
    const taken = entry('t1', 2 * DAY + HOUR, 5_000);
    await a.list(3 * DAY, [taken]);
    const own = entry('t2', 5 * DAY, 5_000);
    expect(await a.list(6 * DAY, [taken, own])).toMatchObject({ done: [first.id], outside: [] });
    expect(await a.row(first.id)).toMatchObject({ state: 'done', transactionId: 't2' });
    expect(await a.putIn(6 * DAY)).toBe(10_000);
    expect(await a.say(20 * DAY, first, 'failed')).toEqual(no('not_open'));
  });

  it('30.00 received, 14.00 and 16.00: the entry "14.00 arrived, 16.00 taken" went to the second', async () => {
    const a = new Account();
    const first = await a.silent(DAY, 1_400);
    const second = await a.sent(5 * DAY, 1_600);
    const taken = entry('t1', 5 * DAY + HOUR, 1_400, 1_600);
    await a.list(6 * DAY, [taken]);
    expect(await a.row(second.id)).toMatchObject({ transactionId: 't1', netMinor: null });
    for (const day of [11, 14]) {
      await a.list(day * DAY, [taken]);
      expect(await a.say(day * DAY + 1, first, 'failed')).toEqual(twin(15 * DAY));
      expect(await a.putIn(day * DAY)).toBe(3_000);
    }
    // The 16.00 moved on day 10 and are listed on day 15.
    await a.list(15 * DAY, [taken, entry('t2', 10 * DAY, 1_600)]);
    expect(await a.say(15 * DAY + 1, first, 'failed')).toEqual(said);
    expect(await a.putIn(15 * DAY + 1)).toBe(3_000);
  });
});

/** A row for the pure rules. */
const fact = (id: string, sent: number, over: Partial<DepositFact> = {}): DepositFact => ({
  id,
  deltaMinor: 5_000,
  movedMinor: null,
  cause: over.deltaMinor !== undefined && over.deltaMinor < 0 ? 'lower' : 'top_up',
  state: 'done',
  failedHow: null,
  sentAt: later(sent),
  transactionId: null,
  transfer: true,
  netMinor: null,
  endedAt: later(sent),
  ...over,
});
const SILENT = { state: 'failed', failedHow: 'silence' } as const;
const OPEN = { state: 'unknown', endedAt: null } as const;
const OUTSIDE = {
  cause: 'outside',
  transactionId: 'o1',
  movedMinor: 5_000,
  netMinor: 5_000,
} as const;

describe('listedFrom', () => {
  const from = (rows: DepositFact[]) => listedFrom(rows, 'x');
  const x = fact('x', 0, SILENT);

  it('10 days after it was sent, when nothing is tied to it', () => {
    expect(from([x])).toBe(later(10 * DAY));
    const others = [
      fact('other amount', 1, { deltaMinor: 5_001 }),
      fact('too late', 5 * DAY + 10 + SECOND),
      fact('refused', 1, { state: 'failed', failedHow: 'answer' }),
      fact('back', 1, { deltaMinor: -5_000 }),
      fact('by hand', 1, OUTSIDE),
      fact('loss', 1, { cause: 'loss' }),
      fact('not sent yet', 1, { state: 'ready', endedAt: null }),
    ];
    expect(from([x, ...others])).toBe(later(10 * DAY));
  });

  it('after the last tied one: the same amount, one of the three amounts, or an entry of nobody knows whom', () => {
    const at = 5 * DAY + 10;
    for (const over of [
      {},
      { state: 'failed', failedHow: 'staff' } as const,
      { deltaMinor: 7_000, movedMinor: 5_000, netMinor: 4_000, transactionId: 't' },
      { deltaMinor: 7_000, movedMinor: 7_000, netMinor: 5_000, transactionId: 't' },
      { deltaMinor: 7_000, movedMinor: 7_000, netMinor: null, transactionId: 't' },
    ]) {
      expect(from([fact('y', at, over), x])).toBe(later(at + 10 * DAY));
    }
  });

  it('goes on from one to the next, in any order, also over an earlier one', () => {
    const chain = [
      x,
      fact('y', 4 * DAY),
      fact('z', 8 * DAY, { deltaMinor: 6_000, movedMinor: 6_000, transactionId: 't1' }),
      fact('w', 12 * DAY, { deltaMinor: 6_000 }),
      fact('v', 18 * DAY, { deltaMinor: 6_000 }),
    ];
    expect(from(chain)).toBe(later(22 * DAY));
    expect(from([...chain].reverse())).toBe(later(22 * DAY));
    // Only the earlier one has an amount of both.
    const over = { deltaMinor: 6_000, movedMinor: 6_000, netMinor: 5_000, transactionId: 't2' };
    const bridge = fact('u', -3 * DAY, over);
    expect(from([x, bridge, fact('w', DAY, { deltaMinor: 6_000 })])).toBe(later(11 * DAY));
    expect(() => listedFrom([x], 'y')).toThrow();
  });
});

describe('the table of settleDeposit', () => {
  /** What the rule says of row x with these rows, at a time, after a long read. */
  const may = (
    rows: DepositFact[],
    word: Partial<Word>,
    { now = 0, longRead = null }: { now?: number; longRead?: number | null } = {},
  ) =>
    maySettle(
      {
        rows,
        balance: { transfersLongReadAt: longRead === null ? null : later(longRead) },
      },
      { depositId: 'x', was: 'done', entryOf: null, now: later(now), ...word },
    );
  const yes = { ok: true };

  it.each([
    ['silent', SILENT],
    ['unknown', OPEN],
  ])('in, %s: failed from listedFrom on by the long read, done from 5 days on', (_, state) => {
    const rows = [fact('x', 0, state), fact('y', DAY)];
    const failed = (longRead: number | null) =>
      may(rows, { was: 'failed' }, { now: 90 * DAY, longRead });
    expect(failed(null)).toEqual(twin(11 * DAY));
    expect(failed(11 * DAY - SECOND)).toEqual(twin(11 * DAY));
    expect(failed(11 * DAY)).toEqual(yes);
    expect(failed(11 * DAY + SECOND)).toEqual(yes);
    expect(may(rows, {}, { now: 5 * DAY - SECOND })).toEqual(twin(5 * DAY));
    expect(may(rows, {}, { now: 5 * DAY })).toEqual(yes);
    expect(may(rows, {}, { now: 5 * DAY + SECOND })).toEqual(yes);
  });

  it('in, done: not while the money of one that was ended by its entry may be on its way', () => {
    const taken = { movedMinor: 5_000, netMinor: 5_000, transactionId: 't1' };
    const done = (ended: number, over: Partial<DepositFact> = taken) => {
      const other = fact('y', 3 * DAY, { ...over, endedAt: later(3 * DAY + ended) });
      const said = (now: number) => may([fact('x', 0, SILENT), other], {}, { now });
      return [said(5 * DAY), said(8 * DAY - SECOND), said(8 * DAY)];
    };
    expect(done(HOUR)).toEqual([twin(8 * DAY), twin(8 * DAY), yes]);
    expect(done(5)).toEqual([twin(8 * DAY), twin(8 * DAY), yes]);
    // Ended by the answer of its call, without an entry, or with the entry of another amount.
    expect(done(5 - SECOND)).toEqual([yes, yes, yes]);
    expect(done(HOUR, {})).toEqual([yes, yes, yes]);
    const other = { deltaMinor: 6_000, movedMinor: 6_000, netMinor: 6_000 };
    expect(done(HOUR, { ...taken, ...other })).toEqual([yes, yes, yes]);
  });

  it.each([
    ['silent', SILENT],
    ['unknown', OPEN],
  ])('back, %s: failed always, done only with an entry that no deposit has', (_, state) => {
    const back = { deltaMinor: -2_000 };
    const outside = { ...OUTSIDE, ...back, movedMinor: -2_000, netMinor: -2_000 };
    const rows = [
      fact('x', 0, { ...back, ...state }),
      fact('y', 1, { ...back, transactionId: 't1', movedMinor: -2_000, netMinor: -2_000 }),
      fact('o', 1, outside),
    ];
    expect(may(rows, { was: 'failed' })).toEqual(yes);
    expect(may(rows, {}, { now: 90 * DAY, longRead: 90 * DAY })).toEqual(no('no_entry'));
    expect(may(rows, { entryOf: 'y' })).toEqual(no('no_entry'));
    expect(may(rows, { entryOf: 'o' })).toEqual(yes);
  });

  it('done with an entry: which one it may be', () => {
    const listed = { now: 90 * DAY, longRead: 90 * DAY };
    const given = (over: Partial<DepositFact>, sent = 0) =>
      may(
        [fact('x', 0, SILENT), fact('o', sent, { ...OUTSIDE, ...over })],
        { entryOf: 'o' },
        listed,
      );
    expect(given({})).toEqual(yes);
    expect(given({ deltaMinor: 4_800 })).toEqual(yes);
    expect(given({ movedMinor: 5_900 })).toEqual(yes);
    expect(given({}, -10)).toEqual(yes);
    expect(given({}, -10 - SECOND)).toEqual(no('no_entry'));
    expect(given({ deltaMinor: 4_800, movedMinor: 4_900 })).toEqual(no('no_entry'));
    expect(given({ deltaMinor: -5_000, movedMinor: -5_000 })).toEqual(no('no_entry'));
    expect(given({ transfer: false })).toEqual(no('no_entry'));
    expect(given({ state: 'failed', failedHow: 'staff' })).toEqual(no('no_entry'));
    expect(given({ cause: 'top_up' })).toEqual(no('no_entry'));
    const rows = [fact('x', 0, SILENT), fact('o', 0, OUTSIDE)];
    expect(may(rows, { entryOf: 'nobody' }, listed)).toEqual(no('no_entry'));
    expect(may(rows, { entryOf: 'x' }, listed)).toEqual(no('no_entry'));
    expect(may(rows, { was: 'failed', entryOf: 'o' }, listed)).toEqual(no('no_entry'));
  });

  it('done with an entry, money in: only from listedFrom on, also when it is done already', () => {
    for (const state of [SILENT, OPEN, {}]) {
      const rows = [fact('x', 0, state), fact('o', 0, OUTSIDE)];
      const given = (longRead: number) => may(rows, { entryOf: 'o' }, { now: 90 * DAY, longRead });
      expect(given(10 * DAY - SECOND)).toEqual(twin(10 * DAY));
      expect(given(10 * DAY)).toEqual(yes);
      expect(given(10 * DAY + SECOND)).toEqual(yes);
    }
  });

  it('everything else is not open', () => {
    const listed = { now: 90 * DAY, longRead: 90 * DAY };
    for (const over of [
      { state: 'sending', endedAt: null },
      { state: 'ready', endedAt: null },
      { state: 'failed', failedHow: 'answer' },
      { state: 'failed', failedHow: 'staff' },
      { state: 'done' },
      { state: 'done', transactionId: 't1', movedMinor: 5_000 },
      { cause: 'loss' },
      OUTSIDE,
      { ...OUTSIDE, state: 'failed', failedHow: 'staff', transfer: false },
    ] as Partial<DepositFact>[]) {
      for (const deltaMinor of [5_000, -5_000]) {
        const rows = [fact('x', 0, { ...over, deltaMinor }), fact('o', 0, OUTSIDE)];
        for (const was of ['done', 'failed'] as const) {
          expect(may(rows, { was }, listed), JSON.stringify({ over, was })).toEqual(no('not_open'));
        }
      }
    }
    expect(may([], {})).toEqual(no('not_found'));
    // A deposit that is done takes an entry, and no other word.
    const done = [fact('x', 0), fact('o', 0, OUTSIDE)];
    expect(may(done, { was: 'failed', entryOf: 'o' }, listed)).toEqual(no('not_open'));
  });

  it('an entry whose type is unclear takes either word at once, and no entry', () => {
    for (const deltaMinor of [6_000, -6_000]) {
      const rows = [fact('x', 0, { ...OUTSIDE, deltaMinor, transfer: false })];
      expect(may(rows, { was: 'done' })).toEqual(yes);
      expect(may(rows, { was: 'failed' })).toEqual(yes);
      expect(may(rows, { was: 'done', entryOf: 'x' })).toEqual(no('no_entry'));
    }
  });
});

describe('the word of staff on the tables', () => {
  it('one return never counts twice', async () => {
    const a = new Account();
    await a.sent(0, 10_000);
    const lost = await a.silent(DAY, -2_000);
    const other = await a.sent(2 * DAY + 1, -2_000);
    const own = entry('t1', 2 * DAY + 2, -2_000);
    expect(await a.list(3 * DAY, [own])).toMatchObject({ done: [other.id] });
    expect(await a.say(4 * DAY, lost, 'done')).toEqual(no('no_entry'));
    expect(await a.say(4 * DAY, lost, 'done', other.id)).toEqual(no('no_entry'));
    expect(await a.putIn(4 * DAY)).toBe(8_000);
    expect(await a.say(4 * DAY, lost, 'failed')).toEqual(said);
    expect(await a.row(lost.id)).toMatchObject({ state: 'failed', failedHow: 'staff' });
    // The entry of the other one still finds it.
    const second = entry('t2', 2 * DAY + 3, -2_000);
    expect(await a.list(5 * DAY, [own, second])).toMatchObject({ done: [lost.id], outside: [] });
    expect(await a.putIn(5 * DAY)).toBe(6_000);
  });

  it('money back whose entry stands outside is given it, and counts with what came to us', async () => {
    const a = new Account();
    await a.sent(0, 10_000);
    const list = [entry('t1', DAY - 5, -4_500, -5_000)];
    const { outside } = await a.list(DAY - 2, list);
    const lost = await a.silent(DAY, -5_000);
    expect(await a.putIn(2 * DAY)).toBe(5_500);
    expect(await a.say(2 * DAY, lost, 'done')).toEqual(no('no_entry'));
    expect(await a.say(2 * DAY, lost, 'done', outside[0])).toEqual(said);
    expect(await a.row(lost.id)).toMatchObject({ movedMinor: -5_000, netMinor: -4_500 });
    expect(await a.putIn(2 * DAY)).toBe(5_500);
    expect(await a.list(3 * DAY, list)).toMatchObject({ done: [], outside: [] });
  });

  it('three for two: the entry that stood outside is given, and 100.00 count', async () => {
    const a = new Account();
    await a.sent(0, 5_000);
    const list = [entry('t1', 0, 5_000), entry('t2', DAY - 5, 5_000)];
    const { outside } = await a.list(DAY - 2, list);
    const [from = ''] = outside;
    const second = await a.sent(DAY, 5_000);
    await a.read(DAY + 1, 10_000);
    expect(await a.putIn(DAY + 1)).toBe(15_000);
    expect(await a.figures()).toMatchObject({ out: 5_000 });
    await a.list(11 * DAY - 1, list);
    expect(await a.say(11 * DAY, second, 'done', from)).toEqual(twin(11 * DAY));
    await a.list(11 * DAY, list);
    expect(await a.say(11 * DAY, second, 'done', from)).toEqual(said);
    expect(await a.putIn(11 * DAY)).toBe(10_000);
    expect(await a.figures()).toMatchObject({ out: 0 });
    const rows = await a.rows();
    expect(rows.find((row) => row.id === second.id)).toMatchObject({
      transactionId: 't2',
      netMinor: 5_000,
      endedAt: second.endedAt,
    });
    expect(await a.list(12 * DAY, list)).toMatchObject({ done: [], outside: [] });
    expect(await a.rows()).toEqual(rows);
    expect(await a.say(12 * DAY, second, 'done', from)).toEqual(no('not_open'));
  });

  it('a given entry with less than was asked for counts whole until the next list', async () => {
    const a = new Account();
    const list = [entry('t1', 0, 4_800, 5_000)];
    const { outside } = await a.list(1, list);
    const lost = await a.silent(5, 5_000);
    expect(await a.putIn(2 * DAY)).toBe(9_800);
    await a.list(10 * DAY + 5, list);
    expect(await a.say(11 * DAY, lost, 'done', outside[0])).toEqual(said);
    expect(await a.row(lost.id)).toMatchObject({
      state: 'done',
      movedMinor: 5_000,
      netMinor: null,
    });
    expect(await a.putIn(11 * DAY)).toBe(5_000);
    // Nobody asked for 48.00, so it can only be its own.
    expect((await a.list(12 * DAY, list, false)).done).toEqual([lost.id]);
    expect(await a.row(lost.id)).toMatchObject({ netMinor: 4_800 });
    expect(await a.putIn(12 * DAY)).toBe(4_800);
  });

  it('twins end: silent ones of day 1 and day 3 are settled on day 14', async () => {
    const a = new Account();
    const first = await a.silent(DAY, 5_000);
    const second = await a.silent(3 * DAY, 5_000);
    await a.list(12 * DAY, []);
    for (const row of [first, second]) {
      expect(await a.say(12 * DAY, row, 'failed')).toEqual(twin(13 * DAY));
    }
    // A read 48 hours back would have missed an entry that is listed late.
    await a.list(13 * DAY + HOUR, [], false);
    expect(await a.say(13 * DAY + HOUR, first, 'failed')).toEqual(twin(13 * DAY));
    await a.list(14 * DAY, []);
    for (const row of [first, second]) expect(await a.say(14 * DAY, row, 'failed')).toEqual(said);
    expect(await a.putIn(14 * DAY)).toBe(0);
  });

  it('twins that go on for ever: called done, the gap shows what is missing', async () => {
    const a = new Account();
    const lost = await a.silent(0, 5_000);
    const entries: TransferEntry[] = [];
    for (const day of [4, 8, 12, 16]) {
      await a.sent(day * DAY, 5_000);
      entries.push(entry(`t${day}`, day * DAY, 5_000));
      await a.list(day * DAY + 1, entries);
      expect((await a.say(day * DAY + 1, lost, 'failed')).ok).toBe(false);
    }
    expect(await a.say(17 * DAY, lost, 'done')).toEqual(said);
    await a.read(17 * DAY + 1, 20_000);
    await a.list(23 * DAY, entries);
    expect(await a.off(25 * DAY, 'job')).toEqual(written(0));
    expect(await a.off(25 * DAY, 'staff')).toEqual(written(5_000));
    expect(await a.putIn(25 * DAY)).toBe(20_000);
  });

  it('-60.00 of an unclear type frees nothing until it is settled, and settled stays settled', async () => {
    for (const was of ['failed', 'done'] as const) {
      const a = new Account();
      await a.sent(0, 10_000);
      const list = [entry('t0', 0, 10_000), entry('t1', HOUR, -6_000, -6_000, false)];
      const { outside } = await a.list(DAY, list);
      await a.read(DAY + 1, 4_000);
      const id = outside[0] ?? '';
      expect(await a.putIn(DAY + 1)).toBe(10_000);
      expect(await a.figures()).toMatchObject({ out: 6_000 });
      expect(await a.say(2 * DAY, { id }, was)).toEqual(said);
      expect(await a.putIn(2 * DAY)).toBe(was === 'done' ? 4_000 : 10_000);
      expect(await a.figures()).toMatchObject({ out: was === 'done' ? 0 : 6_000 });
      const rows = await a.rows();
      expect(rows.find((row) => row.id === id)).toMatchObject(
        was === 'done'
          ? { state: 'done', transfer: true }
          : { state: 'failed', failedHow: 'staff' },
      );
      expect(await a.list(3 * DAY, list)).toMatchObject({ done: [], outside: [] });
      expect(await a.rows()).toEqual(rows);
      expect(await a.say(3 * DAY, { id }, 'done')).toEqual(no('not_open'));
    }
  });

  it('money in of an unclear type that was none counts no more, in the month neither', async () => {
    const a = new Account();
    const { outside } = await a.list(1, [entry('t1', 0, 6_000, 6_000, false)]);
    await a.read(2, 0);
    expect(await a.putIn(3)).toBe(6_000);
    expect(await a.say(3, { id: outside[0] ?? '' }, 'failed')).toEqual(said);
    expect(await a.putIn(3)).toBe(0);
    expect(await a.figures()).toMatchObject({ out: 0 });
  });
});

describe('a list of TikTok', () => {
  it('the same list twice: what it found stands, and nothing is written again', async () => {
    const a = new Account();
    const taxed = await a.sent(0, 11_900);
    const back = await a.sent(1, -1_000);
    const list = [
      entry('t1', 0, 10_000, 11_900),
      entry('t2', 1, -900, -1_000),
      entry('t3', 2, 700),
      entry('t4', 3, -300, -300, false),
      entry('t5', 4, 0),
    ];
    const first = await a.list(10, list, false);
    expect(first).toMatchObject({ done: [taxed.id, back.id], ourCostMinor: 2_000 });
    expect(first.outside).toHaveLength(2);
    const rows = await a.rows();
    expect(rows[0]).toMatchObject({ movedMinor: 11_900, netMinor: 10_000 });
    expect(rows[1]).toMatchObject({ movedMinor: -1_000, netMinor: -900 });
    expect(await a.putIn(10)).toBe(10_000 - 900 + 700);
    const again = { done: [], outside: [], ourCostMinor: 2_000, reversedMinor: 0 };
    expect(await a.list(20, list)).toEqual(again);
    expect(await a.list(30, [...list].reverse())).toEqual(again);
    expect(await a.rows()).toEqual(rows);
    expect((await a.stored()).balance).toMatchObject({
      transfersReadAt: later(30),
      transfersLongReadAt: later(30),
    });
  });

  it('an entry of another account in the middle of the list writes nothing at all', async () => {
    const a = new Account();
    const row = await a.claim(0, 5_000);
    const before = await a.stored();
    const foreign = { ...entry('t2', 1, 700), accountId: '7222222222222222222' };
    const list = [entry('t1', 0, 5_000), foreign, entry('t3', 2, 100)];
    // Also when the caller catches it and commits.
    const caught = await a.run((tx) =>
      applyTransfers(tx, {
        accountId: a.id,
        externalId: EXTERNAL,
        currency: 'EUR',
        timeZone: 'UTC',
        entries: list,
        spentMinor: 0,
        askedAt: later(5),
        long: true,
        now: later(5),
      }).catch((error: unknown) => error),
    );
    expect(caught).toBeInstanceOf(ForeignEntry);
    expect(String(caught)).not.toMatch(/7222|7111/);
    expect(await a.stored()).toEqual(before);
    expect(await a.row(row.id)).toMatchObject({ state: 'sending', transactionId: null });
  });

  it('an entry of 10^15 is counted to the last hundredth', async () => {
    const a = new Account();
    const huge = 10 ** 15;
    await a.list(1, [entry('t1', 0, huge)]);
    expect(await a.putIn(1)).toBe(huge);
    await expect(a.list(2, [entry('t2', 0, 2 ** 53)])).rejects.toThrow(RangeError);
    expect(await a.rows()).toHaveLength(1);
  });

  it('money back of which nothing came to us ends no deposit back', async () => {
    const a = new Account();
    await a.sent(0, 10_000);
    const back = await a.claim(1, -500);
    const list = [entry('t0', 0, 10_000), entry('t1', 2, -500, 0)];
    const { done, outside } = await a.list(3, list);
    expect(done).not.toContain(back.id);
    expect(await a.row(outside[0] ?? '')).toMatchObject({ transfer: false, deltaMinor: -500 });
    expect(await a.putIn(3)).toBe(10_000);
    expect(await a.list(4, list)).toMatchObject({ done: [], outside: [] });
  });

  it('money back that is found: the figures of the month fall once', async () => {
    const a = new Account();
    await a.sent(0, 10_000);
    const early = await a.silent(1, -1_000);
    await a.read(2 * DAY, 9_000);
    // Called silent before this reading, so it counted as not returned in it.
    expect(await a.figures()).toMatchObject({ out: 1_000 });
    await a.list(2 * DAY + 1, [entry('t1', 1, -1_000)]);
    expect(await a.row(early.id)).toMatchObject({ state: 'done' });
    expect(await a.figures()).toMatchObject({ out: 0 });
    // In doubt at the reading: it counted as returned already.
    const open = await a.end(2 * DAY + 3, await a.claim(2 * DAY + 2, -500), 'unknown');
    await a.read(2 * DAY + 4, 8_500);
    expect(await a.figures()).toMatchObject({ out: 0 });
    expect((await a.list(2 * DAY + 5, [entry('t2', 2 * DAY + 2, -500)])).done).toEqual([open.id]);
    expect(await a.figures()).toMatchObject({ out: 0 });
    // By hand, before and after the last reading.
    await a.list(2 * DAY + 6, [entry('t3', 2 * DAY, -200)]);
    expect(await a.figures()).toMatchObject({ out: -200 });
    await a.list(2 * DAY + 7, [entry('t4', 2 * DAY + 5, -200)]);
    expect(await a.figures()).toMatchObject({ out: -200 });
    // In doubt at the reading and called silent since: it counted as returned too.
    const late = await a.claim(2 * DAY + 10, -300);
    await a.read(2 * DAY + 11, 7_800);
    await a.end(3 * DAY + 11, late, 'failed', 'silence');
    expect((await a.list(3 * DAY + 12, [entry('t5', 2 * DAY + 10, -300)])).done).toEqual([late.id]);
    expect(await a.figures()).toMatchObject({ out: 0 });
    // Of an unclear type: it has not come back.
    await a.list(3 * DAY + 13, [entry('t6', 2 * DAY, -100, -100, false)]);
    expect(await a.figures()).toMatchObject({ out: 0 });
    // Money in by hand lowers nothing.
    await a.list(3 * DAY + 14, [entry('t7', 2 * DAY, 700)]);
    expect(await a.figures()).toMatchObject({ out: 0 });
  });

  it('tax inside a deposit that was silent lowers no figure of the month: it never counted there', async () => {
    const a = new Account();
    const lost = await a.silent(0, 10_000);
    await a.read(DAY + 1, 9_000);
    expect(await a.figures()).toMatchObject({ out: 0 });
    expect((await a.list(DAY + 2, [entry('t1', 5, 9_000, 10_000)])).done).toEqual([lost.id]);
    expect(await a.row(lost.id)).toMatchObject({ state: 'done', netMinor: 9_000 });
    expect(await a.figures()).toMatchObject({ out: 0 });
  });

  it('a return that counted twice counts once when its entry is given: no figure of the month falls', async () => {
    const a = new Account();
    await a.sent(0, 10_000);
    const list = [entry('t0', 0, 10_000), entry('t1', DAY - 5, -2_000)];
    const { outside } = await a.list(DAY - 2, list);
    const back = await a.sent(DAY, -2_000);
    await a.read(DAY + 1, 8_000);
    expect(await a.figures()).toMatchObject({ out: 0 });
    expect(await a.say(DAY + 2, back, 'done', outside[0])).toEqual(said);
    expect(await a.row(back.id)).toMatchObject({ state: 'done', transactionId: 't1' });
    expect(await a.figures()).toMatchObject({ out: 0 });
    expect(await a.putIn(DAY + 2)).toBe(8_000);
  });

  it('less that arrived is proven only once the deposits this very list ties to it are listed too', () => {
    // 14.00 silent, 16.00 and 18.00 done. One list brings "14.00 arrived, 16.00 taken" and "16.00 arrived,
    // 18.00 taken". The 18.00 were sent on day 4: until day 14 their own entry may be missing, and then the
    // second entry is the one of the 16.00, which moved whole.
    const rows = [
      fact('d', 0, { deltaMinor: 1_400, ...SILENT }),
      fact('e', 1, { deltaMinor: 1_600 }),
      fact('f', 4 * DAY, { deltaMinor: 1_800 }),
    ];
    const entries = [entry('t1', DAY, 1_400, 1_600), entry('t2', 5 * DAY, 1_600, 1_800)];
    const nets = (at: number, long = true) =>
      planTransfers(EXTERNAL, rows, { entries, askedAt: later(at), long }).pairs.map(
        (pair) => `${pair.row.id} ${pair.netMinor}`,
      );
    expect(nets(14 * DAY - SECOND)).toEqual(['e null', 'f null']);
    expect(nets(14 * DAY, false)).toEqual(['e null', 'f null']);
    expect(nets(14 * DAY)).toEqual(['e 1400', 'f 1600']);
  });

  it('an entry that took another amount than was asked for proves nothing, however long it is listed', () => {
    const held = { transactionId: 't1', movedMinor: 1_800, netMinor: null };
    const rows = [fact('x', 0, { deltaMinor: 1_800, ...held })];
    const list = { askedAt: later(40 * DAY), long: true };
    const other = [entry('t1', 1, 1_600, 1_700)];
    expect(planTransfers(EXTERNAL, rows, { ...list, entries: other })).toEqual({
      pairs: [],
      outside: [],
    });
    // It took what was asked for, and nobody asked for 16.00: they arrived.
    const own = [entry('t1', 1, 1_600, 1_800)];
    expect(planTransfers(EXTERNAL, rows, { ...list, entries: own }).pairs).toMatchObject([
      { netMinor: 1_600 },
    ]);
  });

  it('a list counts from the instant its read began, not from the one it is written at', async () => {
    const a = new Account();
    const lost = await a.silent(0, 5_000);
    const readFrom = (askedAt: number, now: number) =>
      a.run((tx) =>
        applyTransfers(tx, {
          accountId: a.id,
          externalId: EXTERNAL,
          currency: 'EUR',
          timeZone: 'UTC',
          entries: [],
          spentMinor: 0,
          askedAt: later(askedAt),
          long: true,
          now: later(now),
        }),
      );
    // It began a minute before every entry of the deposit had to be listed, and took an hour.
    await readFrom(10 * DAY - 1, 10 * DAY + HOUR);
    const began = later(10 * DAY - 1);
    expect((await a.stored()).balance).toMatchObject({
      transfersReadAt: began,
      transfersLongReadAt: began,
    });
    expect(await a.say(10 * DAY + HOUR, lost, 'failed')).toEqual(twin(10 * DAY));
    await readFrom(10 * DAY, 10 * DAY + HOUR);
    expect(await a.say(10 * DAY + HOUR, lost, 'failed')).toEqual(said);
  });

  it("money that moved counts in the month of the account's zone, by the list and by the word of staff", async () => {
    // NOW is 1 March 2027, 10:00 UTC. 22:00 UTC on 31 March is midnight of 1 April in Berlin.
    const timeZone = 'Europe/Berlin';
    const night = 30 * DAY + 12 * HOUR;
    const a = new Account();
    await a.sent(0, 10_000);
    await a.read(20 * DAY, 10_000);
    const transfers = (at: number, entries: TransferEntry[]) =>
      a.run((tx) =>
        applyTransfers(tx, {
          accountId: a.id,
          externalId: EXTERNAL,
          currency: 'EUR',
          timeZone,
          entries,
          spentMinor: 0,
          askedAt: later(at),
          long: true,
          now: later(at),
        }),
      );
    const unclear = entry('t1', night + 30, -1_000, -1_000, false);
    const { outside } = await transfers(night + 40, [unclear]);
    // The first reading of April there, while it is still March in UTC.
    const askedAt = later(night + 45);
    const reading = { balanceMinor: 9_000, minInMinor: null, maxBackMinor: null, spentMinor: 0 };
    const april = { timeZone, day: '2027-04-01', month: '2027-04', askedAt, now: askedAt };
    await a.run((tx) =>
      applyReading(tx, { accountId: a.id, ...reading, ...april, suspended: false }),
    );
    expect(await a.figures()).toEqual({ out: 1_000, base: 0 });
    // Staff: it was a transfer. It moved in April, so the base of April, which is March's last word, stays.
    const word = { depositId: outside[0] ?? '', was: 'done', entryOf: null } as const;
    const settled = await a.run((tx) =>
      settleDeposit(tx, {
        word,
        spentMinor: 0,
        timeZone,
        note: 'a transfer',
        now: later(night + 50),
      }),
    );
    expect(settled).toEqual(said);
    expect(await a.figures()).toEqual({ out: 0, base: 0 });
    // Money back by hand of the same night, found by the list.
    await transfers(night + 55, [unclear, entry('t2', night + 35, -500)]);
    expect(await a.figures()).toEqual({ out: -500, base: 0 });
  });

  it('1.00 that is listed late, taxed, twice and under the id of another account counts once', async () => {
    const a = new Account();
    const row = await a.end(1, await a.claim(0, 100), 'unknown');
    // It moved on day 4 and is listed on day 9, with 0.19 of tax on top.
    const own = entry('t1', 4 * DAY, 100, 119);
    expect(await a.list(8 * DAY, [])).toMatchObject({ done: [], outside: [] });
    const foreign = { ...own, id: 't2', accountId: '7222222222222222222' };
    await expect(a.list(9 * DAY, [own, foreign])).rejects.toBeInstanceOf(ForeignEntry);
    expect(await a.row(row.id)).toMatchObject({ state: 'unknown', transactionId: null });
    const once = { done: [row.id], outside: [], ourCostMinor: 19 };
    expect(await a.list(9 * DAY, [own, { ...own }])).toMatchObject(once);
    const again = { done: [], outside: [], ourCostMinor: 19 };
    expect(await a.list(10 * DAY, [{ ...own }, own], false)).toMatchObject(again);
    expect(await a.rows()).toHaveLength(1);
    expect(await a.row(row.id)).toMatchObject({ state: 'done', movedMinor: 119, netMinor: 100 });
    expect(await a.putIn(10 * DAY)).toBe(100);
  });
});

describe('what counts as put in is never less than what arrived', () => {
  const minutes = (max: number) => fc.integer({ min: 0, max });
  const deposit = fc.record({
    /** After the one before it. */
    wait: minutes(6 * DAY),
    asked: fc.constantFrom(14, 16, 18, 20),
    tax: fc.constantFrom('none', 'inside', 'top'),
    /** `lost`: silent, and it never moves. */
    how: fc.constantFrom('done', 'silent', 'silent', 'lost'),
    moves: minutes(5 * DAY),
    listed: minutes(5 * DAY),
    early: minutes(10),
  });
  const history = fc.record({
    deposits: fc.array(deposit, { minLength: 2, maxLength: 6 }),
    /** Minutes between two lists; each third one is short. */
    every: fc.integer({ min: 5 * HOUR, max: 40 * HOUR }),
    /** `gives`: staff also give every outside entry they may, and call done what may be called so. */
    staff: fc.constantFrom('fails', 'gives'),
    backwards: fc.boolean(),
  });

  it.each([1, 2, 3, 4, 5, 6])('500 lists of seed %i', async (seed) => {
    let settled = 0;
    const holds = (one: typeof history extends fc.Arbitrary<infer T> ? T : never) => {
      let at = 0;
      const sent = one.deposits.map((d, n) => {
        at += d.wait;
        const moved = at + d.moves;
        const arrives = d.how === 'lost' ? 0 : d.asked - (d.tax === 'inside' ? 2 : 0);
        const taken = d.asked + (d.tax === 'top' ? 2 : 0);
        const line = entry(`t${n}`, moved - d.early, arrives, taken);
        return { ...d, at, id: `d${n}`, arrives, listedAt: moved + d.listed, line };
      });
      let rows: DepositFact[] = [];
      for (let now = 0; now < at + 14 * DAY; now += one.every) {
        for (const d of sent) {
          if (d.at > now || rows.some((row) => row.id === d.id)) continue;
          const state = d.how === 'done' ? {} : SILENT;
          rows.push(fact(d.id, d.at, { deltaMinor: d.asked, ...state }));
        }
        const entries = sent.flatMap((d) => (d.how !== 'lost' && d.listedAt <= now ? d.line : []));
        if (one.backwards) entries.reverse();
        const long = Math.round(now / one.every) % 3 !== 2;
        const list = { entries, askedAt: later(now), long };
        const { pairs, outside } = planTransfers(EXTERNAL, rows, list);
        for (const pair of pairs) {
          const columns = entryColumns(pair.entry, pair.netMinor, pair.row.deltaMinor);
          rows = rows.map((row) =>
            row.id === pair.row.id
              ? {
                  ...row,
                  state: 'done',
                  failedHow: null,
                  transactionId: pair.entry.id,
                  movedMinor: columns?.movedMinor ?? null,
                  netMinor: columns?.netMinor ?? null,
                }
              : row,
          );
        }
        for (const line of outside) {
          const columns = entryColumns(line, line.deltaMinor, null);
          if (!columns) continue;
          const known = { ...columns, transactionId: line.id, sentAt: line.at };
          rows.push(fact(`o${line.id}`, now, { cause: 'outside', ...known }));
        }
        if (long) {
          const balance = { transfersLongReadAt: later(now) };
          const may = (row: DepositFact, was: Word['was'], entryOf: string | null = null) =>
            maySettle({ rows, balance }, { depositId: row.id, was, entryOf, now: later(now) }).ok;
          for (const { id } of [...rows]) {
            const row = rows.find((r) => r.id === id);
            if (!row) continue;
            const from = rows.find((r) => one.staff === 'gives' && may(row, 'done', r.id));
            const change = (which: DepositFact, over: Partial<DepositFact>) => {
              rows = rows.map((r) => (r.id === which.id ? { ...r, ...over } : r));
              settled += 1;
            };
            if (from) {
              const { transactionId, movedMinor, netMinor } = from;
              const net = (netMinor ?? 0) >= row.deltaMinor ? netMinor : null;
              const got = { transactionId, movedMinor, netMinor: net };
              change(row, { state: 'done', failedHow: null, ...got });
              change(from, { state: 'failed', failedHow: 'staff', transactionId: `given:${id}` });
            } else if (may(row, 'failed')) change(row, { state: 'failed', failedHow: 'staff' });
          }
        }
        // Also what is still on its way.
        const arrives = sent.reduce((sum, d) => (d.at <= now ? sum + d.arrives : sum), 0);
        expect(putIn({ rows, spentMinor: 0, seenMinor: null })).toBeGreaterThanOrEqual(arrives);
      }
      // In the end every deposit is known for what it was.
      if (one.staff === 'fails')
        expect(rows.some((row) => row.failedHow === 'silence')).toBe(false);
    };
    await fc.assert(fc.property(history, holds), { seed, numRuns: 500 });
    expect(settled).toBeGreaterThan(200);
  });
});

type Sent = Extract<MoneyTimeline['steps'][number], { event: 'back' }>['sent'];

/** Plays a timeline of the money cases on the tables and answers every place where they say something else. */
async function playOnTables(timeline: MoneyTimeline): Promise<string[]> {
  const wrong: string[] = [];
  const at = (hour: number) => hour * HOUR - 10 * HOUR;
  const accounts = new Map<string, Account>();
  const deposits = new Map<string, DepositFact>();
  const entries = new Map<string, TransferEntry[]>();
  const suspended = new Set<string>();
  let receivedMinor = 0;
  let outMinor = 0;
  let left: number | undefined;
  for (const [index, step] of timeline.steps.entries()) {
    const now = at(step.hour);
    const same = (what: string, got: unknown, wanted: unknown) => {
      if (got !== wanted) wrong.push(`step ${index + 1}: ${what} ${got}, not ${wanted}`);
    };
    const putIns = async () => {
      const all: [string, number][] = [];
      for (const [name, one] of accounts) all.push([name, await one.putIn(now)]);
      return all;
    };
    if (step.event === 'paid') receivedMinor += step.minor;
    else if (step.event === 'closed') {
      left = 0;
      for (const one of accounts.values()) {
        const { rows, balance } = await one.stored();
        const ends = rows.flatMap((row) => (row.cause === 'loss' ? [] : (row.endedAt ?? [])));
        left += leftMinor(
          { rows, spentMinor: one.spent, seenMinor: balance?.seenMinor ?? null },
          {
            balance: balance?.balanceReadAt
              ? { minor: balance.balanceMinor ?? 0, readAt: balance.balanceReadAt }
              : null,
            lastDepositEndedAt: ends.sort().at(-1) ?? null,
            lastPauseAt: later(now),
          },
        );
      }
    } else if (step.event !== 'deleted') {
      const { account: name } = step;
      const a = accounts.get(name) ?? new Account();
      accounts.set(name, a);
      const listed = entries.get(name) ?? [];
      entries.set(name, listed);
      const { balance } = await a.stored();
      const balanceMinor = balance?.balanceMinor ?? 0;
      const send = async (deltaMinor: number, sent: Sent) => {
        const row = await a.claim(now, deltaMinor, balanceMinor);
        const { answer } = sent;
        const to = ({ done: 'done', refused: 'failed', none: 'unknown' } as const)[answer];
        deposits.set(
          sent.deposit,
          await a.end(now, row, to, answer === 'refused' ? 'answer' : null),
        );
        if (sent.movedAtHour !== null) outMinor += deltaMinor;
      };
      switch (step.event) {
        case 'in': {
          const deltaMinor = amountIn({
            needMinor: balanceMinor + step.wantMinor,
            balanceMinor,
            monthMinor: 1_000_000,
            freeMinor: freeMinor({
              receivedMinor,
              costs: [],
              putIns: (await putIns()).map(([, minor]) => minor),
            }),
            minInMinor: null,
          }).deltaMinor;
          same('in', deltaMinor, step.deltaMinor);
          if (step.sent && deltaMinor > 0) await send(deltaMinor, step.sent);
          break;
        }
        case 'back': {
          const all = { ask: { how: 'all' }, balanceMinor, maxBackMinor: null } as const;
          same('back', amountBack(all), step.deltaMinor);
          await send(step.deltaMinor, step.sent);
          break;
        }
        case 'reported':
          a.spent += step.minor;
          break;
        case 'reading': {
          const read = await a.read(now, step.balanceMinor, suspended.has(name));
          same('written', read.written, true);
          same('reversed', read.reversedMinor, step.reversedMinor ?? 0);
          break;
        }
        case 'list': {
          if (step.entry) {
            listed.push(entry(step.entry.id, at(step.entry.atHour), step.entry.deltaMinor));
          }
          const { outside } = await a.list(now, listed);
          same('rows of nobody', outside.length, 0);
          const found = deposits.get(step.deposit ?? '');
          if (found) {
            const row = await a.row(found.id);
            same('its row', `${row.state} ${row.transactionId}`, `done ${step.entry?.id}`);
          }
          const silent = deposits.get(step.silence ?? '');
          if (silent) await a.end(now, silent, 'failed', 'silence');
          break;
        }
        case 'suspended':
          suspended.add(name);
          break;
        case 'lifted':
          suspended.delete(name);
          break;
        case 'written_off':
          await a.list(now, listed);
          expect(await a.off(now, 'staff', step.minor + 1)).toEqual(tooMuch(step.minor));
          expect(await a.off(now, 'staff', step.minor)).toEqual(written(step.minor));
          break;
      }
    }
    if (step.event === 'deleted') continue;
    same('putIn', JSON.stringify(Object.fromEntries(await putIns())), JSON.stringify(step.putIn));
  }
  if (outMinor !== timeline.expect.outMinor) wrong.push(`out ${outMinor}`);
  if (left !== timeline.expect.leftMinor) wrong.push(`left ${left}`);
  return wrong;
}

describe('the timelines of the money cases on the tables', () => {
  it.each(moneyTimelines())('$id: $title', async (timeline) => {
    // Before the first deposit an account has nothing put in, and the timelines name it all the same.
    const wrong = (await playOnTables(timeline)).filter(
      (line) => !/^step \d+: putIn \{\}, not \{"first":0\}$/.test(line),
    );
    expect(wrong).toEqual([]);
  });
});

/** 100.00 in, 60.00 spent and known, a reading of 0 a day later: 40.00 are written off on day 9. */
async function fortyWrittenOff() {
  const a = new Account();
  await a.sent(0, 10_000);
  a.spent = 6_000;
  await a.read(DAY, 0);
  await a.list(7 * DAY, []);
  expect(await a.off(9 * DAY, 'staff')).toEqual(written(4_000));
  expect(await a.putIn(9 * DAY)).toBe(6_000);
  return a;
}

describe('a loss never outlives its money', () => {
  it('found again by a reading', async () => {
    const a = await fortyWrittenOff();
    expect(await a.figures()).toMatchObject({ out: 6_000 });
    expect(await a.read(10 * DAY, 1_500)).toEqual({ written: true, reversedMinor: 1_500 });
    expect(await a.putIn(10 * DAY)).toBe(7_500);
    // The older one arrives later: nothing.
    expect(await a.read(10 * DAY - 1, 4_000)).toEqual({ written: false, reversedMinor: 0 });
    expect(await a.read(11 * DAY, 4_000)).toEqual({ written: true, reversedMinor: 2_500 });
    expect(await a.losses()).toEqual([-4_000, 1_500, 2_500]);
    expect(await a.putIn(11 * DAY)).toBe(10_000);
  });

  it('a reading of the instant of the one that stands is stored, an older one is not', async () => {
    const a = new Account();
    await a.sent(0, 10_000);
    expect(await a.read(DAY, 9_000)).toEqual({ written: true, reversedMinor: 0 });
    expect(await a.read(DAY, 8_000)).toEqual({ written: true, reversedMinor: 0 });
    expect(await a.read(DAY - SECOND, 7_000)).toEqual({ written: false, reversedMinor: 0 });
    expect((await a.stored()).balance).toMatchObject({
      balanceMinor: 8_000,
      balanceReadAt: later(DAY),
    });
  });

  it('an older reading whose instant is written without milliseconds corrects nothing', async () => {
    const a = await fortyWrittenOff();
    expect(await a.read(10 * DAY + SECOND / 2, 0)).toEqual({ written: true, reversedMinor: 0 });
    // Half a second older, in the form "…T10:00:00Z": as a text it would sort after the one that stands.
    const askedAt = `${later(10 * DAY).slice(0, 19)}Z`;
    const reading = {
      balanceMinor: 4_000,
      minInMinor: null,
      maxBackMinor: null,
      spentMinor: a.spent,
    };
    const day = { timeZone: 'UTC', day: askedAt.slice(0, 10), month: askedAt.slice(0, 7), askedAt };
    const older = await a.run((tx) =>
      applyReading(tx, { accountId: a.id, ...reading, ...day, suspended: false, now: askedAt }),
    );
    expect(older).toEqual({ written: false, reversedMinor: 0 });
    expect(await a.losses()).toEqual([-4_000]);
  });

  it('found again by a reading that was asked for before more money went in', async () => {
    const a = await fortyWrittenOff();
    await a.sent(10 * DAY + 1, 5_000);
    expect(await a.read(10 * DAY, 1_500)).toEqual({ written: true, reversedMinor: 1_500 });
    expect(await a.losses()).toEqual([-4_000, 1_500]);
  });

  it('found again by the list', async () => {
    const a = new Account();
    await a.sent(0, 10_000);
    const back = await a.silent(1, -4_000);
    a.spent = 6_000;
    await a.read(DAY + 2, 0);
    await a.list(7 * DAY, []);
    // Called silent it may have come back, so it is no gap; called failed it is.
    expect(await a.off(9 * DAY, 'staff')).toEqual(written(0));
    expect(await a.say(9 * DAY, back, 'failed')).toEqual(said);
    expect(await a.off(9 * DAY, 'staff')).toEqual(written(4_000));
    const list = [entry('t1', 1, -4_000)];
    expect(await a.list(10 * DAY, list)).toMatchObject({ done: [back.id], reversedMinor: 4_000 });
    expect(await a.putIn(10 * DAY)).toBe(6_000);
    expect(await a.list(11 * DAY, list)).toMatchObject({ done: [], reversedMinor: 0 });
    expect(await a.losses()).toEqual([-4_000, 4_000]);
  });

  it('found again by staff', async () => {
    const a = new Account();
    await a.sent(0, 5_000);
    const list = [entry('t1', 0, 5_000), entry('t2', 1, 5_000)];
    const { outside } = await a.list(3, list);
    const second = await a.sent(5, 5_000);
    a.spent = 6_000;
    await a.read(DAY, 4_000);
    await a.list(7 * DAY, list);
    // Three count where two arrived: that looks like a loss.
    expect(await a.off(9 * DAY, 'staff')).toEqual(written(5_000));
    await a.list(11 * DAY, list);
    expect(await a.say(11 * DAY, second, 'done', outside[0])).toEqual({
      ok: true,
      reversedMinor: 5_000,
    });
    expect(await a.putIn(11 * DAY)).toBe(10_000);
    expect(await a.figures()).toMatchObject({ out: 6_000 });
  });

  it('also when only tax inside a deposit was proven', async () => {
    const a = new Account();
    const silent = await a.silent(-3 * DAY, 9_000);
    await a.sent(0, 10_000);
    a.spent = 5_000;
    await a.read(DAY, 4_000);
    // The tax of 10.00 is not proven yet: an entry says so only when it can be no other deposit's.
    await a.loss(DAY, -1_000);
    const list = [entry('t1', 1, 9_000, 10_000)];
    // The loss that stands is our cost; then the tax is, and the loss is taken back.
    expect(await a.list(2 * DAY, list)).toMatchObject({ reversedMinor: 0, ourCostMinor: 1_000 });
    expect(await a.list(10 * DAY, list)).toMatchObject({
      reversedMinor: 1_000,
      ourCostMinor: 1_000,
    });
    expect(await a.say(10 * DAY, silent, 'failed')).toEqual(said);
    expect(await a.putIn(10 * DAY)).toBe(9_000);
  });

  it('stands while the last balance speaks for it, whatever is found', async () => {
    // Money back that moved since the last balance was still in it.
    const back = new Account();
    await back.sent(0, 10_000);
    back.spent = 5_000;
    await back.loss(1, -3_000);
    expect(await back.read(DAY, 2_000)).toMatchObject({ reversedMinor: 0 });
    await back.sent(DAY + 5, -2_000);
    const own = [entry('t1', DAY + 5, -2_000)];
    expect(await back.list(DAY + 9, own)).toMatchObject({ reversedMinor: 0 });
    // By hand, before that balance: it was not in it.
    // And an entry of an unclear type that moved since has not come back: it makes no room for the loss.
    const byHand = [...own, entry('t2', DAY - 5, -500), entry('t3', DAY + 6, -700, -700, false)];
    expect(await back.list(DAY + 10, byHand)).toMatchObject({ reversedMinor: 2_500 });
    // Money in that moved since the last balance is found: what it brings is no loss that came back.
    const a = await fortyWrittenOff();
    const lost = await a.silent(10 * DAY, 1_000);
    await a.read(12 * DAY, 0);
    const late = [entry('t1', 13 * DAY, 1_000)];
    expect(await a.list(14 * DAY, late)).toMatchObject({ done: [lost.id], reversedMinor: 0 });
    expect(await a.losses()).toEqual([-4_000]);
  });

  it('an unclear entry that staff call a transfer: the loss stands only where the last balance had that money', async () => {
    const play = async (movedAt: number) => {
      const a = new Account();
      await a.sent(0, 10_000);
      a.spent = 5_000;
      await a.loss(1, -3_000);
      expect(await a.read(DAY, 2_000)).toMatchObject({ reversedMinor: 0 });
      const unclear = entry('t1', movedAt, -2_000, -2_000, false);
      const { outside, reversedMinor } = await a.list(DAY + 9, [unclear]);
      expect(reversedMinor).toBe(0);
      return a.say(DAY + 10, { id: outside[0] ?? '' }, 'done');
    };
    // It moved after the balance was asked for, which still had it.
    expect(await play(DAY + 5)).toEqual(said);
    // It moved before: the balance lacked it already, so 20.00 of the loss lie there again.
    expect(await play(DAY - 5)).toEqual({ ok: true, reversedMinor: 2_000 });
  });

  it('written off blind: the first reading that succeeds takes back all of it', async () => {
    const a = new Account();
    await a.sent(0, 10_000);
    await a.read(1, 10_000);
    await a.read(DAY, 0, true);
    await a.list(7 * DAY, []);
    expect(await a.off(8 * DAY - 1, 'staff')).toEqual(written(0));
    // Through the last settled day, that one or later; the day before it is too early.
    const day = (n: number, minor = 0) => ({ day: later(n * DAY).slice(0, 10), minor });
    expect(await a.offBy(8 * DAY, 'staff', null, day(0))).toEqual(tooEarly);
    expect(await a.offBy(8 * DAY, 'staff', 10_001, day(6))).toEqual(tooMuch(10_000));
    expect(await a.offBy(8 * DAY, 'staff', null, day(6))).toEqual(written(10_000));
    expect(await a.putIn(8 * DAY)).toBe(0);
    // A list and a further look at the suspended account leave it.
    await a.list(9 * DAY, [entry('t1', 0, 10_000)]);
    expect(await a.read(9 * DAY, 0, true)).toEqual({ written: true, reversedMinor: 0 });
    expect(await a.losses()).toEqual([-10_000]);
    // Lifted, 20.00 spent, and no figure shows it.
    expect(await a.read(10 * DAY, 8_000)).toEqual({ written: true, reversedMinor: 10_000 });
    expect(await a.putIn(10 * DAY)).toBe(10_000);
    expect((await a.stored()).balance?.suspendedSince).toBeNull();
  });
});

describe('at once', () => {
  const ROUNDS = 50;
  const rounds = async (play: (round: number) => Promise<void>) => {
    for (let round = 0; round < ROUNDS; round += 10) {
      await Promise.all(Array.from({ length: 10 }, (_, n) => play(round + n)));
    }
  };
  /** 100.00 in, 40.00 of them a loss that stands. */
  const withLoss = async () => {
    const a = new Account();
    await a.sent(0, 10_000);
    a.spent = 6_000;
    await a.loss(1, -4_000);
    return a;
  };

  it('two readers and a claim: the loss is reversed once', async () => {
    await rounds(async () => {
      const a = await withLoss();
      const [one, two] = await Promise.all([
        a.read(DAY, 4_000),
        a.read(DAY, 4_000),
        a.claim(DAY + 1, 100),
      ]);
      expect([one.reversedMinor, two.reversedMinor].sort()).toEqual([0, 4_000]);
      expect(await a.losses()).toEqual([-4_000, 4_000]);
    });
  });

  it('a reader, a member of staff and a claim: one result', async () => {
    await rounds(async () => {
      const a = await withLoss();
      const back = await a.silent(2, -1_000);
      const [read, word] = await Promise.all([
        a.read(2 * DAY, 4_000),
        a.say(2 * DAY + 1, back, 'failed'),
        a.claim(2 * DAY + 2, 100),
      ]);
      expect(read).toEqual({ written: true, reversedMinor: 4_000 });
      expect(word).toEqual(said);
      expect(await a.losses()).toEqual([-4_000, 4_000]);
      expect(await a.putIn(2 * DAY + 2)).toBe(10_100);
    });
  });

  it('a reading while a deposit ends that went in after it was asked for: the loss is seen', async () => {
    await rounds(async () => {
      const a = await withLoss();
      const row = await a.claim(DAY + 1, 5_000);
      const [read] = await Promise.all([a.read(DAY, 1_500), a.end(DAY + 1, row, 'done')]);
      expect(read).toEqual({ written: true, reversedMinor: 1_500 });
    });
  });

  it('the same list twice and a claim: each entry is written once', async () => {
    await rounds(async () => {
      const a = new Account();
      const row = await a.sent(0, 5_000);
      const list = [entry('t1', 0, 5_000), entry('t2', 1, 700)];
      const [one, two] = await Promise.all([a.list(5, list), a.list(5, list), a.claim(6, 100)]);
      expect([...one.done, ...two.done]).toEqual([row.id]);
      expect([...one.outside, ...two.outside]).toHaveLength(1);
      expect(await a.rows()).toHaveLength(3);
    });
  });

  it('staff, the job and a claim: a gap is written off once', async () => {
    await rounds(async () => {
      const a = new Account();
      await a.sent(0, 100);
      a.spent = 90;
      await a.read(DAY, 1);
      await a.list(7 * DAY, []);
      const answers = await Promise.all([
        a.off(8 * DAY, 'staff'),
        a.off(8 * DAY, 'job'),
        a.claim(8 * DAY + 1, 100),
      ]);
      const offs = answers.slice(0, 2);
      expect(offs).toContainEqual(written(9));
      expect(offs).toContainEqual(written(0));
      expect(await a.losses()).toEqual([-9]);
    });
  });

  it('two of the staff and a list: one word stands', async () => {
    await rounds(async () => {
      const a = new Account();
      const lost = await a.silent(0, 5_000);
      await a.list(10 * DAY, []);
      const answers = await Promise.all([
        a.say(10 * DAY, lost, 'failed'),
        a.say(10 * DAY, lost, 'done'),
        a.list(10 * DAY + 1, []),
      ]);
      const [failed, done] = answers;
      expect([failed, done]).toContainEqual(no('not_open'));
      expect([failed, done]).toContainEqual(said);
      expect((await a.row(lost.id)).state).toBe(failed.ok ? 'failed' : 'done');
    });
  });
});

describe('a write-off never pays for spending that is not reported yet, and never for money in silence', () => {
  /** Day 0 is the reading's; the list was read 6 days after it. In whole units, as in the contract. */
  const R = 0;
  const setUp = async (one: {
    inMinor?: number;
    spent: number;
    balance: number;
    before?: (a: Account) => Promise<unknown>;
    listed?: TransferEntry[];
    suspended?: boolean;
  }) => {
    const a = new Account();
    await a.sent(-4 * DAY, one.inMinor ?? 100);
    await one.before?.(a);
    a.spent = one.spent;
    await a.list(R - 1, one.listed ?? []);
    await a.read(R, one.balance, one.suspended);
    await a.list(R + 6 * DAY, one.listed ?? []);
    return a;
  };
  const inAt = -4 * DAY;
  const cases: [string, Parameters<typeof setUp>[0], number, number][] = [
    ['A 100 in, 90 spent, 9 tax out of the balance', { spent: 90, balance: 1 }, 9, 9],
    ['B 400 in, 40 a day, a day late', { inMinor: 400, spent: 120, balance: 280 }, 0, 0],
    [
      'C 100 in, 50 in silence, 90 spent',
      { spent: 90, balance: 10, before: (a) => a.silent(-3 * DAY, 50) },
      0,
      0,
    ],
    [
      'E 100 in, 30 back in doubt, 60 spent',
      {
        spent: 60,
        balance: 10,
        before: async (a) => a.end(-DAY, await a.claim(-DAY, -30), 'unknown'),
      },
      0,
      0,
    ],
    [
      'F 100 in, an unclear entry of -60, 40 spent',
      { spent: 40, balance: 0, listed: [entry('t1', -DAY, -60, -60, false)] },
      0,
      0,
    ],
    [
      'G 100 asked, 119 taken, 100 arrived',
      { spent: 40, balance: 60, listed: [entry('t1', inAt, 100, 119)] },
      0,
      0,
    ],
    [
      'H 100 asked, 91 arrived',
      { spent: 40, balance: 51, listed: [entry('t1', inAt, 91, 100)] },
      0,
      0,
    ],
  ];

  it.each(cases)('%s', async (_, given, staff, job) => {
    const a = await setUp(given);
    expect(await a.off(R + 8 * DAY, 'staff', staff + 1)).toEqual(tooMuch(staff));
    expect(await a.off(R + 8 * DAY, 'job')).toEqual(written(job));
    // D: written off before, so nothing is left.
    expect(await a.off(R + 8 * DAY, 'staff')).toEqual(written(staff - job));
    expect(await a.off(R + 9 * DAY, 'job')).toEqual(written(0));
    expect(await a.losses()).toEqual(job > 0 ? [-job] : []);
  });

  it('I nobody can read it, 55 spent: staff may, the job never', async () => {
    const a = await setUp({ spent: 55, balance: 0, suspended: true });
    expect(await a.off(R + 8 * DAY, 'job')).toEqual(tooEarly);
    expect(await a.off(R + 8 * DAY, 'staff')).toEqual(written(45));
  });

  it('J too young a reading, a list 48 hours back, figures or a day that are not the ones', async () => {
    const a = await setUp({ spent: 90, balance: 1 });
    for (const by of ['staff', 'job'] as const) {
      expect(await a.off(R + 7 * DAY - 1, by)).toEqual(tooEarly);
      expect(await a.off(R + 8 * DAY, by, null, null)).toEqual(tooEarly);
      for (const day of ['2027-02-28', '2027-03-02']) {
        expect(await a.offBy(R + 8 * DAY, by, null, { day, minor: 90 })).toEqual(tooEarly);
      }
    }
    const b = new Account();
    await b.sent(inAt, 100);
    b.spent = 90;
    await b.read(R, 1);
    await b.list(R + 6 * DAY, [], false);
    expect(await b.off(R + 8 * DAY, 'staff')).toEqual(tooEarly);
    await b.list(R + 5 * DAY - 1, []);
    expect(await b.off(R + 8 * DAY, 'job')).toEqual(tooEarly);
    await b.list(R + 5 * DAY, []);
    expect(await b.off(R + 8 * DAY, 'job')).toEqual(written(9));
    await expect(b.off(R + 8 * DAY, 'staff', 0)).rejects.toThrow(RangeError);
  });

  it('a larger gap than tax can be waits for staff, who may take a part of it', async () => {
    const a = await setUp({ spent: 80, balance: 10 });
    expect(await a.off(R + 8 * DAY, 'job')).toEqual(written(0));
    expect(await a.off(R + 8 * DAY, 'job', 10)).toEqual(tooMuch(0));
    expect(await a.off(R + 8 * DAY, 'staff', 4)).toEqual(written(4));
    expect(await a.off(R + 8 * DAY, 'staff', 7)).toEqual(tooMuch(6));
  });

  it('with what stands already it is more than tax can be: the job leaves it', async () => {
    const a = await setUp({ spent: 85, balance: 3, before: (one) => one.loss(-DAY, -8) });
    expect(await a.off(R + 8 * DAY, 'job')).toEqual(written(0));
    expect(await a.off(R + 8 * DAY, 'staff')).toEqual(written(4));
  });

  it('a loss that was taken back no longer counts against what the job may bear', async () => {
    const before = async (one: Account) => {
      await one.loss(-2 * DAY, -8);
      await one.loss(-DAY, 8);
    };
    const a = await setUp({ spent: 90, balance: 1, before });
    expect(await a.off(R + 8 * DAY, 'job')).toEqual(written(9));
  });

  it('said done, still on its way: nothing once the balance has it again', async () => {
    const play = async (there: number) => {
      const a = new Account();
      await a.sent(0, 10_000);
      const late = await a.silent(1, 5_000);
      expect(await a.say(5 * DAY + 1, late, 'done')).toEqual(said);
      await a.read(6 * DAY, 10_000);
      await a.list(12 * DAY, []);
      await a.read(13 * DAY + 1, there);
      return a.off(14 * DAY, 'staff');
    };
    expect(await play(10_000)).toEqual(written(5_000));
    expect(await play(15_000)).toEqual(written(0));
    expect(await play(12_000)).toEqual(written(3_000));
  });

  it('on every day of a month with figures a day late: never more than TikTok took, in the end all of it', async () => {
    // 1,000.00 in. On each of 30 evenings 30.00 are spent and 3.00 of tax leave the balance. A reading at ten
    // in the morning of day d has d evenings in it; the figures of that morning end the day before yesterday.
    const EACH = 3_000;
    const TAX = 300;
    const evenings = (day: number) => Math.min(Math.max(day, 0), 30);
    const a = new Account();
    await a.sent(0, 100_000);
    const list = [entry('t0', 0, 100_000)];
    let off = 0;
    for (let day = 1; day <= 40; day += 1) {
      const now = day * DAY;
      a.spent = EACH * evenings(day - 1);
      const read = await a.read(now, 100_000 - (EACH + TAX) * evenings(day));
      expect(read).toEqual({ written: true, reversedMinor: 0 });
      await a.list(now + 1, list, day % 7 === 0);
      for (const by of ['job', 'staff'] as const) {
        const how = { by, timeZone: 'UTC', now: later(now + 2) };
        const reading = writeOffReading(await a.stored(), how);
        if (reading === null) {
          const through = { day: later(now).slice(0, 10), minor: a.spent };
          expect(await a.offBy(now + 2, by, null, through)).toEqual(tooEarly);
          continue;
        }
        const its = (Date.parse(reading.askedAt) - Date.parse(NOW)) / (DAY * 60_000);
        // Settled: the whole day of that reading, with its evening.
        const through = { day: reading.day, minor: EACH * evenings(its + 1) };
        const done = await a.offBy(now + 2, by, null, through);
        if (!done.ok) throw new Error(`day ${day}: ${done.why}`);
        off += done.writtenMinor;
        // Spending that no figure shows yet is never a loss: at most what TikTok had taken by that reading.
        expect(off, `day ${day}`).toBeLessThanOrEqual(TAX * evenings(its));
      }
    }
    expect(off).toBe(TAX * 30);
    expect(await a.putIn(41 * DAY)).toBe(100_000 - TAX * 30);
    expect(await a.figures()).toMatchObject({ out: 100_000 - TAX * 30 - 1_000 });
  });
});

describe("tax never locks the customer's money", () => {
  const free = async (a: Account, at: number, receivedMinor: number) =>
    freeMinor({ receivedMinor, costs: [], putIns: [await a.putIn(at)] });

  it('119.00 taken for 100.00: nothing is asked back; tax out of the balance goes on the eighth day', async () => {
    const a = new Account();
    await a.sent(0, 10_000);
    const list = [entry('t1', 0, 10_000, 11_900)];
    expect(await a.list(1, list)).toMatchObject({ ourCostMinor: 1_900 });
    expect(await free(a, 1, 10_000)).toBe(0);
    const ask = { how: 'lower', monthMinor: 0, freeMinor: 0 } as const;
    expect(amountBack({ ask, balanceMinor: 10_000, maxBackMinor: null })).toBe(0);
    a.spent = 9_000;
    await a.read(DAY, 100);
    await a.list(7 * DAY, list);
    expect(await a.off(8 * DAY - 1, 'job')).toEqual(tooEarly);
    expect(await a.off(8 * DAY, 'job')).toEqual(written(900));
    expect(await free(a, 8 * DAY, 10_000)).toBe(900);
  });

  it('14.00 and 16.00 count 28.00 once both are known to be listed', async () => {
    const a = new Account();
    await a.sent(0, 1_400);
    await a.sent(DAY, 1_600);
    await a.read(DAY + 10, 2_800);
    const list = [entry('t1', DAY + 1, 1_400, 1_600), entry('t2', DAY + 2, 1_400, 1_600)];
    await a.list(2 * DAY, list);
    expect(await a.putIn(2 * DAY)).toBe(3_000);
    expect(await a.figures()).toMatchObject({ out: 200 });
    await a.list(11 * DAY - 1, list);
    await a.list(12 * DAY, list, false);
    expect(await a.putIn(12 * DAY)).toBe(3_000);
    expect(await a.list(11 * DAY, list)).toMatchObject({ outside: [], ourCostMinor: 400 });
    expect(await a.putIn(12 * DAY)).toBe(2_800);
    expect(await a.figures()).toMatchObject({ out: 0 });
  });
});

describe('attack cases', () => {
  it("another tenant's deposit is not found, also as entryOf, nor its account", async () => {
    const theirs = new Account(await managedTenant());
    const lost = await theirs.silent(0, 5_000);
    const { outside } = await theirs.list(1, [entry('t1', -DAY, 5_000)]);
    await theirs.list(10 * DAY, []);
    const before = await theirs.stored();
    const a = new Account();
    const own = await a.silent(0, 5_000);
    await a.list(10 * DAY, []);
    expect(await a.say(10 * DAY, lost, 'failed')).toEqual(no('not_found'));
    expect(await a.say(10 * DAY, { id: newId() }, 'done')).toEqual(no('not_found'));
    expect(await a.say(10 * DAY, own, 'done', outside[0])).toEqual(no('no_entry'));
    const wrong = { accountId: theirs.id, amountMinor: 1, spentThrough: null, spentMinor: 0 };
    const tried = { ...wrong, by: 'staff', timeZone: 'UTC', note: null, now: NOW } as const;
    expect(await a.run((tx) => writeOff(tx, tried))).toEqual(tooEarly);
    // Not even an empty balance row is left behind.
    expect((await a.t.db.read((tx) => readAccount(tx, theirs.id))).balance).toBeNull();
    expect(await theirs.stored()).toEqual(before);
  });

  it('the base goes with the loss: after the turn of the month the limit holds for late spending', async () => {
    const a = new Account();
    await a.sent(0, 30_000);
    a.spent = 20_000;
    await a.read(20 * DAY, 7_000);
    await a.read(31 * DAY, 7_000);
    await a.list(31 * DAY + 1, []);
    expect(await a.figures()).toEqual({ out: 23_000, base: 23_000 });
    expect(await a.off(32 * DAY, 'staff')).toEqual(written(3_000));
    expect(await a.figures()).toEqual({ out: 20_000, base: 20_000 });
    // 30.00 are spent in April and in no figure. With the old base they would not count.
    await a.read(33 * DAY, 4_000);
    const month = monthMinor({
      limitMinor: 20_000,
      nextLimitMinor: null,
      figuresMonthMinor: 0,
      putInMinor: putIn({ rows: await a.rows(), spentMinor: a.spent, seenMinor: null }),
      balanceMinor: 4_000,
      baseMinor: (await a.figures()).base ?? null,
      spentBeforeMonthMinor: 20_000,
    });
    expect(month).toBe(20_000 - 3_000 - 4_000);
  });

  it('nobody but applyReading stores a reading', () => {
    const src = new URL('../../../src/', import.meta.url);
    const callers = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
      (file) =>
        /\.tsx?$/.test(file) && /\bnoteReading\b/.test(readFileSync(new URL(file, src), 'utf8')),
    );
    const folder = 'advertising/managed';
    expect(callers.sort()).toEqual([`${folder}/deposit-settle.ts`, `${folder}/deposit-store.ts`]);
    const own = readFileSync(new URL(`${folder}/deposit-settle.ts`, src), 'utf8');
    expect(own.match(/\bnoteReading\(/g)).toHaveLength(1);
  });
});
