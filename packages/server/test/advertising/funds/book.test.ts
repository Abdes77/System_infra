/**
 * Booking in the database (Q41.504, contract section 4). The rows and refusals expected here come
 * from the reference ledger of TADYS02, not from `ledger.ts`. A race is made to happen every time:
 * the first transaction books and stays open until the database says that the second waits.
 */
import { commitChange, getTenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, pollUntil, withConn } from '@erp/db/testing';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  bookEntry,
  type FundingRow,
  ledgerOf,
  lockFunding,
  readFunding,
  readState,
  saveFunding,
} from '../../../src/advertising/funds/book.ts';
import { bookSpend } from '../../../src/advertising/funds/spend.ts';
import {
  type LedgerEntry,
  LedgerError,
  type LedgerKind,
  type SpendInput,
} from '../../../src/advertising/funds/types.ts';
import { book, refusal, settle, spendStateOf } from './ledger.cases.ts';
import { histories, play, SEED } from './ledger.properties.ts';
import { referenceLedger } from './ledger.reference.ts';

// ---- Entries ----

const C1 = newId();
const C2 = newId();
function entry(
  kind: LedgerKind,
  sourceKey: string,
  mediaMinor: number,
  more: Partial<LedgerEntry> = {},
): LedgerEntry {
  const nothing = { feeMinor: 0, taxMinor: 0, accountId: null, day: null, note: null };
  return { ...nothing, sourceKey, kind, mediaMinor, currency: 'EUR', chargeId: null, ...more };
}
const paid = (mediaMinor: number, chargeId = C1) =>
  entry('received', `paid:${chargeId}`, mediaMinor, { chargeId });
const refund = (key: string, mediaMinor: number) =>
  entry('refunded', `refund:${key}`, mediaMinor, { chargeId: C1 });
const adjust = (key: string, mediaMinor: number) =>
  entry('adjusted', `adjust:${key}`, mediaMinor, { note: 'Agreed with the customer' });
const total = (accountId: string, spendMinor: number, day = '2026-12-01'): SpendInput => ({
  accountId,
  day,
  spendMinor,
  currency: 'EUR',
});

// ---- The database ----

/** Runs `work` in one committed change of the tenant. */
const write = <T>(tenantId: string, work: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'advertising.funds.test',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: work,
    audit: () => ({}),
    events: () => [{ topic: 'advertising.funds.updated', payload: { what: 'test' } }],
  });

// Ids of one process go up, and an id is made under the lock, so this is the order of booking.
const ROWS = `select source_key as "sourceKey", kind, media_minor as "mediaMinor",
    fee_minor as "feeMinor", tax_minor as "taxMinor", currency, account_id as "accountId",
    day::text as "day", charge_id as "chargeId", note
  from tenant.ads_funds where tenant_id = $1::uuid order by id`;
/** The ledger as it stands in the table. */
async function rowsIn(tx: Pick<TenantWriteTx, 'query' | 'tenantId'>): Promise<LedgerEntry[]> {
  const rows = await tx.query(ROWS, [tx.tenantId]);
  return rows.map((row) => ({
    ...(row as unknown as LedgerEntry),
    mediaMinor: Number(row.mediaMinor),
    feeMinor: Number(row.feeMinor),
    taxMinor: Number(row.taxMinor),
  }));
}
const rowsOf = (tenantId: string) => getTenantDb(tenantId).read(rowsIn);
const viewOf = (tenantId: string) => getTenantDb(tenantId).read(ledgerOf);

/** One booking: an entry, or the settled total of a day. */
type Booking = LedgerEntry | SpendInput;
const inDatabase = (tx: TenantWriteTx, booking: Booking): Promise<unknown> =>
  'kind' in booking ? bookEntry(tx, booking) : bookSpend(tx, booking);
/** The same booking after `rows` in the reference. */
const inReference = (rows: readonly LedgerEntry[], booking: Booking): LedgerEntry[] =>
  'kind' in booking ? book(referenceLedger, rows, booking) : settle(referenceLedger, rows, booking);

async function tenantWith(...bookings: Booking[]): Promise<string> {
  const { tenantId } = await createTestTenant();
  // Also without a booking: the first write of a tenant registers its database (`hosting.enter`), and
  // a second one at the same time would wait there and not on the lock of the funding row.
  await write(tenantId, async (tx) => {
    for (const booking of bookings) await inDatabase(tx, booking);
  });
  return tenantId;
}

interface Held {
  done: Promise<unknown>;
  /** Commits; with an error, rolls back. */
  end(error?: Error): void;
}
/** Runs `work` in a transaction of the tenant that stays open until `end`. */
async function hold(
  tenantId: string,
  work: (tx: TenantWriteTx) => Promise<unknown>,
): Promise<Held> {
  let end: Held['end'] = () => {};
  const ended = new Promise<void>((resolve, reject) => {
    end = (error) => (error ? reject(error) : resolve());
  });
  let worked = () => {};
  const ready = new Promise<void>((resolve) => {
    worked = resolve;
  });
  const done = write(tenantId, async (tx) => {
    await work(tx);
    worked();
    await ended;
  });
  await Promise.race([ready, done]);
  return { done, end };
}

/** Books `second` while the transaction of `first` is open; that one ends once `second` waits. */
async function atOnce(tenantId: string, first: Booking, second: Booking, firstFails?: Error) {
  const holder = await hold(tenantId, (tx) => inDatabase(tx, first));
  let pid: unknown;
  const other = write(tenantId, async (tx) => {
    [{ pid }] = (await tx.query('select pg_backend_pid() as pid')) as [{ pid: unknown }];
    await inDatabase(tx, second);
  });
  const settled = Promise.allSettled([holder.done, other]);
  await withConn('client', 'tenant', (c) =>
    pollUntil(async () => {
      if (pid === undefined) return false;
      const waits = 'select 1 from pg_locks where pid = $1::int and not granted';
      return (await c.query(waits, [pid])).length > 0;
    }, 3_000),
  ).finally(() => holder.end(firstFails));
  return settled;
}

// ---- The tests ----

// Chosen among the seeds next to `SEED` because its first 60 steps make and pay back many holes.
const HAPPENINGS = (await fc.sample(histories, { seed: SEED + 3, numRuns: 30 })).flat();

describe('booking: database', () => {
  // The generated histories one after the other in one ledger, with ids the table takes.
  const STEPS = 60;
  const ids = new Map<string, string>();
  const withUuid = (row: LedgerEntry): LedgerEntry => {
    if (row.chargeId === null) return row;
    if (!ids.has(row.chargeId)) ids.set(row.chargeId, newId());
    return { ...row, chargeId: ids.get(row.chargeId) as string };
  };
  const steps = play(referenceLedger, HAPPENINGS)
    .slice(0, STEPS)
    .map((it) => ({
      entry: withUuid(it.entry),
      written: it.written.map(withUuid),
      after: it.after.map(withUuid),
    }));

  it('the generated steps meet every kind, a hole that is made and one that is paid back', () => {
    expect(steps).toHaveLength(STEPS);
    const rows = steps.at(-1)?.after ?? [];
    expect(new Set(rows.map((row) => row.kind)).size).toBe(7);
    for (const kind of ['refunded', 'disputed', 'corrected', 'absorbed']) {
      const signs = rows.filter((row) => row.kind === kind).map((row) => Math.sign(row.mediaMinor));
      expect(signs, kind).toEqual(expect.arrayContaining([-1, 1]));
    }
  });

  // Four transactions of fifteen steps in one case: each step reads what the ones before wrote.
  it('rows, state and totals are those of the reference after each of 60 steps', async () => {
    const tenantId = await tenantWith();
    for (let from = 0; from < STEPS; from += 15) {
      await write(tenantId, async (tx) => {
        for (const { entry: one, written, after } of steps.slice(from, from + 15)) {
          if (one.kind === 'spent' || one.kind === 'corrected') {
            const { accountId, day } = one as { accountId: string; day: string };
            const { bookedMinor } = spendStateOf(after, total(accountId, 0, day));
            await bookSpend(tx, total(accountId, bookedMinor, day));
          } else {
            expect(await bookEntry(tx, one)).toEqual(written);
          }
          const rows = await rowsIn(tx);
          expect(rows).toEqual(after);
          const next = { ...one, sourceKey: 'new' };
          for (const probe of [one, next, { ...next, kind: 'disputed' as const }]) {
            expect(await readState(tx, probe)).toEqual(referenceLedger.stateFor(rows, probe));
          }
          expect(await ledgerOf(tx)).toEqual(referenceLedger.ledgerView(rows));
        }
      });
    }
    expect(await rowsOf(tenantId)).toEqual(steps.at(-1)?.after);
  });

  it('an empty ledger has no currency and no rest', async () => {
    const tenantId = await tenantWith();
    expect(await viewOf(tenantId)).toEqual(referenceLedger.ledgerView([]));
    const state = await write(tenantId, (tx) => readState(tx, refund('r1', -1)));
    expect(state).toEqual(referenceLedger.stateFor([], refund('r1', -1)));
  });

  it('a key that exists writes nothing, whatever else is true of the entry', async () => {
    const all = [paid(1_000), total('a1', 300), refund('r1', -1_000)];
    const tenantId = await tenantWith(...all);
    const before = await rowsOf(tenantId);
    // 1000 paid, 300 spent, 1000 back: 300 are ours.
    expect(before.map((row) => [row.sourceKey, row.mediaMinor])).toEqual([
      [`paid:${C1}`, 1_000],
      ['spent:a1:2026-12-01:1', -300],
      ['refund:r1', -1_000],
      ['absorbed:refund:r1', 300],
    ]);
    const again = [
      refund('r1', -1_000),
      { ...paid(5), currency: 'USD' },
      // The key of a row of another kind, and of one we wrote ourselves.
      { ...adjust('q1', 5), sourceKey: `paid:${C1}` },
      { ...adjust('q1', 5), sourceKey: 'absorbed:refund:r1' },
    ];
    for (const one of again) {
      expect(await write(tenantId, (tx) => bookEntry(tx, one))).toEqual([]);
    }
    await write(tenantId, (tx) => bookSpend(tx, total('a1', 300)));
    expect(await rowsOf(tenantId)).toEqual(before);
  });

  it('a refused entry writes nothing', async () => {
    const tenantId = await tenantWith(paid(1_000));
    const refused: [Booking, string][] = [
      [refund('r1', -1_001), 'over_rest'],
      [adjust('q1', -1_001), 'below_zero'],
      [{ ...paid(5, C2), currency: 'USD' }, 'currency'],
      [{ ...total('a1', 5), currency: 'USD' }, 'currency'],
      [paid(0.5, C2), 'bad_entry'],
      [total('a1', -1), 'bad_entry'],
    ];
    for (const [booking, code] of refused) {
      const answer = await write(tenantId, async (tx) =>
        inDatabase(tx, booking).catch((error: unknown) => error),
      );
      expect(answer).toBeInstanceOf(LedgerError);
      expect((answer as LedgerError).code).toBe(code);
    }
    expect(await rowsOf(tenantId)).toEqual([paid(1_000)]);
  });

  it('a day that is no date is refused, not booked on another day', async () => {
    const tenantId = await tenantWith(paid(1_000));
    for (const day of ['2026-02-30', 'today', '2026-12-1']) {
      await expect(write(tenantId, (tx) => bookSpend(tx, total('a1', 5, day)))).rejects.toThrow();
    }
    const entered = (day: string) =>
      write(tenantId, (tx) =>
        bookEntry(tx, entry('spent', 'spent:a1:x:1', -5, { accountId: 'a1', day })),
      );
    await expect(entered('2026-02-30')).rejects.toThrow('date');
    // The database would book these: `today` on the day of the test.
    for (const day of ['today', '2026-12-1']) {
      await expect(entered(day)).rejects.toThrow(new LedgerError('bad_entry'));
    }
    expect(await rowsOf(tenantId)).toEqual([paid(1_000)]);
  });

  it('the row and what we absorbed for it go together when the caller fails', async () => {
    const tenantId = await tenantWith(paid(1_000));
    const failed = write(tenantId, async (tx) => {
      await bookSpend(tx, total('a1', 1_200));
      expect(await rowsIn(tx)).toHaveLength(3);
      throw new Error('the caller failed');
    });
    await expect(failed).rejects.toThrow('the caller failed');
    expect(await rowsOf(tenantId)).toEqual([paid(1_000)]);
  });

  it('large amounts are exact, and one past the safe integers is refused, not rounded', async () => {
    const MAX = Number.MAX_SAFE_INTEGER;
    const tenantId = await tenantWith(paid(MAX), total('a1', MAX - 1));
    expect(await viewOf(tenantId)).toMatchObject({ receivedMinor: MAX, leftMinor: 1 });
    // Written past the ledger: 2 more make a total of 2^53 + 1 received.
    await write(tenantId, (tx) =>
      tx.query(
        `insert into tenant.ads_funds (tenant_id, id, source_key, kind, media_minor, fee_minor,
           tax_minor, currency) values ($1::uuid, $2::uuid, 'raw', 'received', 2, 0, 0, 'EUR')`,
        [tx.tenantId, newId()],
      ),
    );
    await expect(viewOf(tenantId)).rejects.toThrow(new LedgerError('bad_entry'));
  });

  it('rows of two currencies have no totals', async () => {
    const tenantId = await tenantWith(paid(1_000));
    // Written past the ledger, which refuses it.
    await write(tenantId, (tx) =>
      tx.query(
        `insert into tenant.ads_funds (tenant_id, id, source_key, kind, media_minor, fee_minor,
           tax_minor, currency) values ($1::uuid, $2::uuid, 'raw', 'received', 2, 0, 0, 'USD')`,
        [tx.tenantId, newId()],
      ),
    );
    await expect(viewOf(tenantId)).rejects.toThrow(new LedgerError('currency'));
  });
});

describe('booking: funding row', () => {
  const EMPTY: FundingRow = {
    budgetMinor: null,
    wantedMinor: null,
    currency: null,
    nextBudgetMinor: null,
    nextFrom: null,
    renew: false,
    refundAfter: null,
    stoppedAt: null,
    feeBpOverride: null,
    agreedAt: null,
    agreedBy: null,
    agreedFeeBp: null,
    agreedBudgetMinor: null,
  };
  const FULL: FundingRow = {
    budgetMinor: 100_000,
    wantedMinor: Number.MAX_SAFE_INTEGER,
    currency: 'EUR',
    nextBudgetMinor: 0,
    nextFrom: '2027-01',
    renew: true,
    refundAfter: new Date('2027-01-31T10:00:00.123Z'),
    stoppedAt: new Date('2027-01-01T10:00:00Z'),
    feeBpOverride: 0,
    agreedAt: new Date('2026-12-01T10:00:00Z'),
    agreedBy: newId(),
    agreedFeeBp: 1_000,
    agreedBudgetMinor: 100_000,
  };

  it('is made by the first lock and keeps what is saved', async () => {
    const tenantId = await tenantWith();
    const read = () => getTenantDb(tenantId).read(readFunding);
    expect(await read()).toBeNull();
    expect(await write(tenantId, lockFunding)).toEqual(EMPTY);
    expect(await read()).toEqual(EMPTY);
    const saved = await write(tenantId, async (tx) => {
      await lockFunding(tx);
      await saveFunding(tx, FULL);
      return lockFunding(tx);
    });
    expect(saved).toEqual(FULL);
    // Only what is given changes; undefined is not given, null and false are.
    const patch = { renew: false, stoppedAt: null, currency: undefined };
    await write(tenantId, (tx) => saveFunding(tx, patch));
    await write(tenantId, (tx) => saveFunding(tx, {}));
    expect(await read()).toEqual({ ...FULL, renew: false, stoppedAt: null });
  });

  it('refuses an amount that could not be read again, and a save before the first lock', async () => {
    const tenantId = await tenantWith();
    const save = (patch: Partial<FundingRow>) => write(tenantId, (tx) => saveFunding(tx, patch));
    await expect(save({ renew: true })).rejects.toThrow('lockFunding first');
    await write(tenantId, lockFunding);
    for (const budgetMinor of [2 ** 53, 0.5, Number.NaN]) {
      await expect(save({ budgetMinor })).rejects.toThrow(new LedgerError('bad_entry'));
    }
  });
});

describe('booking: two at once', () => {
  interface Race {
    name: string;
    before: Booking[];
    first: Booking;
    second: Booking;
    /** Worked out by hand: left and absorbed afterwards. */
    left: number;
    absorbed: number;
  }
  const races: Race[] = [
    // The funding row does not exist yet: the second waits for the first to make it.
    {
      name: 'same key, the first payment of the tenant',
      before: [],
      first: paid(1_000),
      second: paid(1_000),
      left: 1_000,
      absorbed: 0,
    },
    {
      name: 'same key, a refund',
      before: [paid(1_000), total('a1', 600)],
      first: refund('r1', -500),
      second: refund('r1', -500),
      left: 0,
      absorbed: 100,
    },
    {
      name: 'same day, the same total',
      before: [paid(1_000)],
      first: total('a1', 300),
      second: total('a1', 300),
      left: 700,
      absorbed: 0,
    },
    // 300, then 150 more.
    {
      name: 'same day, another total',
      before: [paid(1_000)],
      first: total('a1', 300),
      second: total('a1', 450),
      left: 550,
      absorbed: 0,
    },
    // Each fits alone; together 400 are missing.
    {
      name: 'different keys, spending that does not fit twice',
      before: [paid(1_000)],
      first: total('a1', 700),
      second: total('a2', 700),
      left: 0,
      absorbed: 400,
    },
    // 200 are ours: 150 back, then 100 back, of which 50 are the tenant's.
    {
      name: 'different keys, two corrections that pay one hole',
      before: [paid(1_000), total('a1', 600), total('a2', 600)],
      first: total('a1', 450),
      second: total('a2', 500),
      left: 50,
      absorbed: 0,
    },
    {
      name: 'different keys, two refunds above the rest of the charge',
      before: [paid(1_000), paid(1_000, C2)],
      first: refund('r1', -600),
      second: refund('r2', -600),
      left: 1_400,
      absorbed: 0,
    },
    {
      name: 'different keys, two adjustments below 0',
      before: [paid(1_000)],
      first: adjust('q1', -600),
      second: adjust('q2', -600),
      left: 400,
      absorbed: 0,
    },
    {
      name: 'different keys, two payments',
      before: [],
      first: paid(1_000),
      second: paid(500, C2),
      left: 1_500,
      absorbed: 0,
    },
  ];

  it.each(races)('$name', async ({ before, first, second, left, absorbed }) => {
    const tenantId = await tenantWith(...before);
    const [one, other] = await atOnce(tenantId, first, second);
    let rows: LedgerEntry[] = [];
    for (const booking of [...before, first]) rows = [...rows, ...inReference(rows, booking)];
    const code = refusal(() => {
      rows = [...rows, ...inReference(rows, second)];
    });
    expect(one.status).toBe('fulfilled');
    expect(other.status === 'rejected' ? other.reason.code : null).toBe(code);
    expect(await rowsOf(tenantId)).toEqual(rows);
    expect(await viewOf(tenantId)).toMatchObject({ leftMinor: left, absorbedMinor: absorbed });
  });

  it('the first is rolled back: the second books as if it had been alone', async () => {
    const tenantId = await tenantWith(paid(1_000));
    const gone = new Error('rolled back');
    const settled = await atOnce(tenantId, total('a1', 900), total('a1', 700), gone);
    expect(settled).toMatchObject([{ status: 'rejected', reason: gone }, { status: 'fulfilled' }]);
    expect((await rowsOf(tenantId)).map((row) => [row.sourceKey, row.mediaMinor])).toEqual([
      [`paid:${C1}`, 1_000],
      ['spent:a1:2026-12-01:1', -700],
    ]);
  });

  it('eight at once: no update is lost and left is never below 0', async () => {
    const tenantId = await tenantWith(paid(1_000));
    const four = [1, 2, 3, 4];
    await Promise.all([
      ...four.map((n) => write(tenantId, (tx) => bookSpend(tx, total(`a${n}`, 400)))),
      ...four.map(() => write(tenantId, (tx) => bookEntry(tx, paid(500, C2)))),
    ]);
    const rows = await rowsOf(tenantId);
    // Whatever the order was, it is a history the reference writes itself.
    let expected: LedgerEntry[] = [];
    for (const row of rows.filter(({ kind }) => kind !== 'absorbed')) {
      expected = [...expected, ...inReference(expected, row)];
      expect(referenceLedger.ledgerView(expected).leftMinor).toBeGreaterThanOrEqual(0);
    }
    expect(rows).toEqual(expected);
    expect(rows.filter(({ kind }) => kind === 'spent')).toHaveLength(4);
    expect(rows.filter(({ kind }) => kind === 'received')).toHaveLength(2);
    expect((await viewOf(tenantId)).spentMinor).toBe(1_600);
  });
});

describe('booking: tenants apart', () => {
  it('tenant B books while tenant A holds its lock, with the same keys and charge', async () => {
    const [a, b] = await Promise.all([tenantWith(paid(1_000)), tenantWith()]);
    let ended = false;
    const holder = await hold(a, (tx) => bookSpend(tx, total('a1', 1_200)));
    const done = holder.done.finally(() => {
      ended = true;
    });
    try {
      await write(b, async (tx) => {
        await bookEntry(tx, paid(500));
        await bookSpend(tx, total('a1', 100));
      });
      expect(ended).toBe(false);
      expect(await viewOf(b)).toMatchObject({
        receivedMinor: 500,
        spentMinor: 100,
        leftMinor: 400,
      });
      // What A has booked is not committed yet.
      expect(await viewOf(a)).toMatchObject({ leftMinor: 1_000, absorbedMinor: 0 });
    } finally {
      holder.end();
    }
    await done;
    expect(await viewOf(a)).toMatchObject({ spentMinor: 1_200, leftMinor: 0, absorbedMinor: 200 });
    expect(await rowsOf(b)).toHaveLength(2);
  });
});
