/**
 * What lead finding used of the budget, the ledger kind `shared` (Q41.529, contract section 17.1).
 * The figures of the histories are added up by hand; the generated ones are checked against the
 * reference ledger of TADYS02.
 */
import { getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  pollUntil,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import * as fc from 'fast-check';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { adsFunds } from '../../../../db/src/schema/tenant.ts';
import { bookEntry, ledgerOf, readState } from '../../../src/advertising/funds/book.ts';
import {
  ledgerView,
  planBooking,
  planSpend,
  stateFor,
} from '../../../src/advertising/funds/ledger.ts';
import { bookSpend } from '../../../src/advertising/funds/spend.ts';
import {
  type LedgerApi,
  type LedgerEntry,
  LedgerError,
  type LedgerKind,
} from '../../../src/advertising/funds/types.ts';
import { book, refusal } from './ledger.cases.ts';
import { histories, play, SEED } from './ledger.properties.ts';
import { referenceLedger } from './ledger.reference.ts';
import { change } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const ledger: LedgerApi = { ledgerView, stateFor, planBooking, planSpend };

// ---- Entries ----

const C1 = newId();
const C2 = newId();
const DAY = '2026-12-01';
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
const shared = (n: number, mediaMinor: number, more: Partial<LedgerEntry> = {}) =>
  entry('shared', `finder:${DAY}:${n}`, mediaMinor, { day: DAY, ...more });
const ofDay = (n: number, mediaMinor: number) =>
  entry(n === 1 ? 'spent' : 'corrected', `spent:a1:${DAY}:${n}`, mediaMinor, {
    accountId: 'a1',
    day: DAY,
  });
const disputed = (key: string, mediaMinor: number) =>
  entry('disputed', key, mediaMinor, { chargeId: C1 });
const refunded = (key: string, mediaMinor: number) =>
  entry('refunded', key, mediaMinor, { chargeId: C1 });

/** Each entry, with [received, spent, left, absorbed] after it. */
type Step = [LedgerEntry, [received: number, spent: number, left: number, absorbed: number]];
const HISTORIES: { name: string; steps: Step[] }[] = [
  {
    name: 'an amount of 0 and below: received and left fall by it, spent stays',
    steps: [
      [paid(1_000), [1_000, 0, 1_000, 0]],
      [ofDay(1, -300), [1_000, 300, 700, 0]],
      [shared(1, -100), [900, 300, 600, 0]],
      [shared(2, 0), [900, 300, 600, 0]],
      [shared(3, -600, { day: null }), [300, 300, 0, 0]],
    ],
  },
  {
    name: 'more than is left is absorbed, and a correction pays that hole first',
    steps: [
      [paid(1_000), [1_000, 0, 1_000, 0]],
      [ofDay(1, -700), [1_000, 700, 300, 0]],
      // 300 are there: 200 are ours.
      [shared(1, -500), [700, 700, 0, 200]],
      // 150 back, all of it for the hole; then 100, of which 50 are the tenant's.
      [ofDay(2, 150), [550, 550, 0, 50]],
      [ofDay(3, 100), [500, 450, 50, 0]],
    ],
  },
  {
    name: 'a new payment and money put in by staff do not pay the hole',
    steps: [
      [paid(100), [100, 0, 100, 0]],
      [shared(1, -400), [0, 0, 0, 300]],
      [paid(500, C2), [500, 0, 500, 300]],
      [entry('adjusted', 'adjust:1', 50), [550, 0, 550, 300]],
    ],
  },
  {
    name: 'a dispute after it, then won (contract section 17.6)',
    steps: [
      [paid(100_000), [100_000, 0, 100_000, 0]],
      [shared(1, -40_000), [60_000, 0, 60_000, 0]],
      [disputed('dispute:1', -100_000), [0, 0, 0, 40_000]],
      [disputed('dispute_won:1', 100_000), [60_000, 0, 60_000, 0]],
    ],
  },
  {
    name: 'a dispute before it: what is booked after it is ours too',
    steps: [
      [paid(1_000), [1_000, 0, 1_000, 0]],
      [disputed('dispute:1', -1_000), [0, 0, 0, 0]],
      [shared(1, -400), [0, 0, 0, 400]],
      [disputed('dispute_won:1', 1_000), [600, 0, 600, 0]],
    ],
  },
  {
    name: 'a refund of the rest, which then fails, and one more booking between',
    steps: [
      [paid(1_000), [1_000, 0, 1_000, 0]],
      [shared(1, -300), [700, 0, 700, 0]],
      [refunded('refund:1', -700), [0, 0, 0, 0]],
      [shared(2, -50), [0, 0, 0, 50]],
      [refunded('refund_failed:1', 700), [650, 0, 650, 0]],
    ],
  },
];
const figures = (api: LedgerApi, rows: readonly LedgerEntry[]) => {
  const { receivedMinor, spentMinor, leftMinor, absorbedMinor } = api.ledgerView(rows);
  return [receivedMinor, spentMinor, leftMinor, absorbedMinor];
};

const BAD: [string, LedgerEntry][] = [
  ['above 0', shared(1, 1)],
  ['a fee', shared(1, -1, { feeMinor: -1 })],
  ['a tax', shared(1, -1, { taxMinor: -1 })],
  ['a charge', shared(1, -1, { chargeId: C1 })],
  ['an account', shared(1, -1, { accountId: 'a1' })],
  ['a charge at 0', shared(1, 0, { chargeId: C1 })],
  ['an account at 0', shared(1, 0, { accountId: 'a1' })],
  ['no whole number', shared(1, -0.5)],
  ['a day that is none', shared(1, -1, { day: 'today' })],
];

// ---- Generated histories ----

const uses = fc.array(
  fc.record({
    at: fc.nat({ max: 15 }),
    media: fc.oneof(
      { weight: 1, arbitrary: fc.constant(0) },
      { weight: 6, arbitrary: fc.integer({ min: -2_500, max: -1 }) },
    ),
  }),
  { minLength: 1, maxLength: 5 },
);
/** The entries of a history of TADYS02 with `shared` ones put in between. */
const mixed = fc.tuple(histories, uses).map(([history, used]) => {
  const entries = play(referenceLedger, history).map((it) => it.entry);
  used.forEach(({ at, media }, n) => {
    entries.splice(Math.min(at, entries.length), 0, shared(n + 1, media));
  });
  return entries;
});

describe('shared: the ledger', () => {
  it.each(HISTORIES)('$name', ({ steps }) => {
    let rows: LedgerEntry[] = [];
    for (const [one, expected] of steps) {
      rows = [...rows, ...book(ledger, rows, one)];
      expect(figures(ledger, rows), one.sourceKey).toEqual(expected);
      expect(figures(referenceLedger, rows), one.sourceKey).toEqual(expected);
    }
  });

  it('what is absorbed follows it with its key and day, without charge and account', () => {
    const [, second, ...more] = book(ledger, [paid(300)], shared(1, -500, { note: 'letters' }));
    expect(more).toEqual([]);
    expect(second).toEqual(
      entry('absorbed', `absorbed:finder:${DAY}:1`, 200, { day: DAY, note: null }),
    );
  });

  it('0 is written as 0, also from -0', () => {
    expect(book(ledger, [paid(300)], shared(1, -0))).toEqual([shared(1, 0)]);
  });

  it.each(BAD)('%s is refused: bad_entry', (_what, one) => {
    expect(refusal(() => book(ledger, [paid(1_000)], one))).toBe('bad_entry');
  });

  it('another currency is refused, and a key that exists writes nothing', () => {
    const rows = [paid(1_000), shared(1, -100)];
    expect(refusal(() => book(ledger, rows, shared(2, -1, { currency: 'USD' })))).toBe('currency');
    expect(book(ledger, rows, shared(1, -900))).toEqual([]);
  });

  it('put between the histories of TADYS02: the rules hold, and all is as in the reference', async () => {
    const met = { holes: 0, paidBack: 0, refused: 0 };
    await fc.assert(
      fc.property(mixed, (entries) => {
        let rows: LedgerEntry[] = [];
        for (const one of entries) {
          expect(ledger.stateFor(rows, one)).toEqual(referenceLedger.stateFor(rows, one));
          // An adjustment down may not fit any more: then both refuse it.
          const code = refusal(() => book(referenceLedger, rows, one));
          expect(refusal(() => book(ledger, rows, one))).toBe(code);
          if (code !== null) {
            expect([one.kind, code]).toEqual(['adjusted', 'below_zero']);
            met.refused += 1;
            continue;
          }
          const written = book(ledger, rows, one);
          expect(written).toEqual(book(referenceLedger, rows, one));
          const hadUse = rows.some((row) => row.kind === 'shared');
          if (one.kind === 'shared' && written.length > 1) met.holes += 1;
          if (hadUse && written.some((row) => row.kind === 'absorbed' && row.mediaMinor < 0)) {
            met.paidBack += 1;
          }
          rows = [...rows, ...written];
          const view = ledger.ledgerView(rows);
          expect(view).toEqual(referenceLedger.ledgerView(rows));
          let received = 0;
          for (const { kind, mediaMinor } of rows) {
            if (kind !== 'spent' && kind !== 'corrected') received += mediaMinor;
          }
          expect(view.receivedMinor).toBe(received);
          expect(view.leftMinor).toBeGreaterThanOrEqual(0);
          expect(view.absorbedMinor).toBeGreaterThanOrEqual(0);
        }
      }),
      { seed: SEED, numRuns: 300 },
    );
    // Else the property would pass without meeting what it is about.
    expect(met.holes).toBeGreaterThan(50);
    expect(met.paidBack).toBeGreaterThan(20);
    expect(met.refused).toBeGreaterThan(0);
  });
});

// ---- The database ----

const newDb = async (): Promise<TenantDb> => getTenantDb((await createTestTenant()).tenantId);
const bookAll = (db: TenantDb, ...entries: LedgerEntry[]) =>
  change(db, async (tx) => {
    for (const one of entries) await bookEntry(tx, one);
  });

// Ids of one process go up, so this is the order of booking.
async function rowsIn(tx: Pick<TenantWriteTx, 'query' | 'tenantId'>): Promise<LedgerEntry[]> {
  const rows = await tx.query(
    `select source_key as "sourceKey", kind, media_minor as "mediaMinor", fee_minor as "feeMinor",
        tax_minor as "taxMinor", currency, account_id as "accountId", day::text as "day",
        charge_id as "chargeId", note
      from tenant.ads_funds where tenant_id = $1::uuid order by id`,
    [tx.tenantId],
  );
  return rows.map((row) => ({
    ...(row as unknown as LedgerEntry),
    mediaMinor: Number(row.mediaMinor),
    feeMinor: Number(row.feeMinor),
    taxMinor: Number(row.taxMinor),
  }));
}
const amounts = async (db: TenantDb) =>
  (await db.read(rowsIn)).map((row) => [row.sourceKey, row.mediaMinor]);

/** Books `second` while the transaction of `first` is open; that one ends once `second` waits. */
async function atOnce(db: TenantDb, first: LedgerEntry, second: LedgerEntry) {
  let other: Promise<LedgerEntry[]> | undefined;
  const one = await change(db, async (tx) => {
    const written = await bookEntry(tx, first);
    let pid: unknown;
    other = change(db, async (its) => {
      pid = (await its.query('select pg_backend_pid() as pid'))[0]?.pid;
      return bookEntry(its, second);
    });
    await withConn('client', 'tenant', (c) =>
      pollUntil(async () => {
        if (pid === undefined) return false;
        const waits = 'select 1 from pg_locks where pid = $1::int and not granted';
        return (await c.query(waits, [pid])).length > 0;
      }, 3_000),
    );
    return written;
  });
  return [one, await other];
}

describe('shared: in the database', () => {
  it.each(HISTORIES)('$name', async ({ steps }) => {
    const db = await newDb();
    await change(db, async (tx) => {
      let rows: LedgerEntry[] = [];
      for (const [one, expected] of steps) {
        expect(await readState(tx, one)).toEqual(referenceLedger.stateFor(rows, one));
        const written = await bookEntry(tx, one);
        expect(written).toEqual(book(referenceLedger, rows, one));
        rows = [...rows, ...written];
        const view = await ledgerOf(tx);
        expect(view).toEqual(referenceLedger.ledgerView(rows));
        expect([view.receivedMinor, view.spentMinor, view.leftMinor, view.absorbedMinor]).toEqual(
          expected,
        );
      }
      expect(await rowsIn(tx)).toEqual(rows);
    });
  });

  it('the same key twice books once', async () => {
    const db = await newDb();
    await bookAll(db, paid(1_000), shared(1, -100));
    expect(await change(db, (tx) => bookEntry(tx, shared(1, -100)))).toEqual([]);
    expect(await amounts(db)).toEqual([
      [`paid:${C1}`, 1_000],
      [`finder:${DAY}:1`, -100],
    ]);
  });

  it('a refused entry writes nothing: another currency, or one that is not well formed', async () => {
    const db = await newDb();
    await bookAll(db, paid(1_000));
    const refused: [LedgerEntry, string][] = [
      [shared(1, -1, { currency: 'USD' }), 'currency'],
      ...BAD.map(([, one]): [LedgerEntry, string] => [one, 'bad_entry']),
    ];
    for (const [one, code] of refused) {
      const answer = await change(db, (tx) => bookEntry(tx, one).catch((error: unknown) => error));
      expect(answer).toBeInstanceOf(LedgerError);
      expect((answer as LedgerError).code).toBe(code);
    }
    expect(await amounts(db)).toEqual([[`paid:${C1}`, 1_000]]);
  });

  it('one with a day changes no spending of that day', async () => {
    const db = await newDb();
    // The second is absorbed in part, and that row has the day too.
    await bookAll(db, paid(1_000), shared(1, -100), shared(2, -1_000));
    for (const spendMinor of [300, 300, 450]) {
      const input = { accountId: 'a1', day: DAY, spendMinor, currency: 'EUR' };
      await change(db, (tx) => bookSpend(tx, input));
    }
    expect((await amounts(db)).slice(1)).toEqual([
      [`finder:${DAY}:1`, -100],
      [`finder:${DAY}:2`, -1_000],
      [`absorbed:finder:${DAY}:2`, 100],
      [`spent:a1:${DAY}:1`, -300],
      [`absorbed:spent:a1:${DAY}:1`, 300],
      [`spent:a1:${DAY}:2`, -150],
      [`absorbed:spent:a1:${DAY}:2`, 150],
    ]);
    expect((await db.read(ledgerOf)).spentMinor).toBe(450);
  });

  it('two at once: the second sees what the first took', async () => {
    const db = await newDb();
    await bookAll(db, paid(1_000));
    // Each fits alone; together 400 are missing.
    const [one, other] = await atOnce(db, shared(1, -700), shared(2, -700));
    expect(one).toEqual([shared(1, -700)]);
    expect(other?.map((row) => [row.kind, row.mediaMinor])).toEqual([
      ['shared', -700],
      ['absorbed', 400],
    ]);
    expect(await db.read(ledgerOf)).toMatchObject({ leftMinor: 0, absorbedMinor: 400 });
  });

  it('two at once with the same key: one is booked', async () => {
    const db = await newDb();
    await bookAll(db, paid(1_000));
    expect(await atOnce(db, shared(1, -700), shared(1, -700))).toEqual([[shared(1, -700)], []]);
    expect(await db.read(ledgerOf)).toMatchObject({ leftMinor: 300, absorbedMinor: 0 });
  });

  it('the kinds of the schema are those of the check in the database', async () => {
    const kindsOf = (text: string) => [...text.matchAll(/'(\w+)'/g)].map(([, kind]) => kind);
    const inSchema = getTableConfig(adsFunds).checks.find((c) => c.name === 'ads_funds_kind_check');
    if (!inSchema) throw new Error('the schema has no check of the kinds');
    const kinds = kindsOf(new PgDialect().sqlToQuery(inSchema.value).sql);
    expect(kinds).toContain('shared');
    for (const { id, target } of tenantDatabases()) {
      const [found] = await withConn('migrator', target, (c) =>
        c.query<{ def: string; valid: boolean }>(
          `select pg_get_constraintdef(oid) as def, convalidated as valid from pg_constraint
            where conrelid = 'tenant.ads_funds'::regclass and conname = 'ads_funds_kind_check'`,
        ),
      );
      expect(found?.valid, id).toBe(true);
      expect(kindsOf(found?.def ?? ''), id).toEqual(kinds);
    }
  });
});
