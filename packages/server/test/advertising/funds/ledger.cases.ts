/**
 * The expected results of the advertising ledger (Q41.503 to Q41.505, `autobuild/steps/
 * TADY-contract.md` section 3), worked out by hand before the ledger was written. They take the
 * implementation as a parameter: `ledger.test.ts` runs them against `ledger.ts`,
 * `ledger.selftest.test.ts` against a reference and against wrong variants of it.
 *
 * An amount is written `[media, fee, tax]`, a view `[received, spent, left, absorbed, fee, tax]`;
 * the comment of a case is its sum. The rows before are a history too: `run` books them one by one
 * and must come out at exactly these rows.
 */
import { deepStrictEqual } from 'node:assert/strict';
import {
  type LedgerApi,
  type LedgerEntry,
  LedgerError,
  type LedgerErrorCode,
  type LedgerKind,
  type LedgerState,
  type LedgerView,
  type SpendInput,
  type SpendState,
} from '../../../src/advertising/funds/types.ts';

export interface Expectation {
  name: string;
  run(): void;
}

type Rows = readonly LedgerEntry[];
type Amount = readonly [media: number, fee?: number, tax?: number];
type Figures = readonly [
  received: number,
  spent: number,
  left: number,
  absorbed: number,
  fee: number,
  tax: number,
];

const MAX = Number.MAX_SAFE_INTEGER; // 9,007,199,254,740,991

// ---- Running an implementation (also used by ledger.properties.ts) ----

/** What is booked of one account's day. The `absorbed` rows of the day are no spending. */
export function spendStateOf(rows: Rows, { accountId, day }: SpendInput): SpendState {
  const mine = rows.filter(
    (row) =>
      row.accountId === accountId &&
      row.day === day &&
      (row.kind === 'spent' || row.kind === 'corrected'),
  );
  return {
    rows: mine.length,
    bookedMinor: 0 - mine.reduce((sum, row) => sum + row.mediaMinor, 0),
    currency: mine[0]?.currency ?? null,
  };
}

/** The rows written for an entry. The input is frozen: the ledger is pure. */
export function book(api: LedgerApi, before: Rows, entry: LedgerEntry): LedgerEntry[] {
  const rows = Object.freeze(before.map((row) => Object.freeze({ ...row })));
  const state = Object.freeze(api.stateFor(rows, Object.freeze({ ...entry })));
  return api.planBooking(state, Object.freeze({ ...entry }));
}

/** The rows written for a day's settled total, as `bookSpend` does it. */
export function settle(api: LedgerApi, before: Rows, input: SpendInput): LedgerEntry[] {
  const state = Object.freeze(spendStateOf(before, input));
  const entry = api.planSpend(state, Object.freeze({ ...input }));
  return entry === null ? [] : book(api, before, entry);
}

/** The code `work` is refused with; null when it is not. */
export function refusal(work: () => unknown): LedgerErrorCode | null {
  try {
    work();
    return null;
  } catch (error) {
    if (error instanceof LedgerError) return error.code;
    throw error;
  }
}

// ---- Rows ----

function row(
  kind: LedgerKind,
  sourceKey: string,
  [mediaMinor, feeMinor = 0, taxMinor = 0]: Amount,
  more: Partial<LedgerEntry> = {},
): LedgerEntry {
  const names = { accountId: null, day: null, chargeId: null, note: null };
  return { sourceKey, kind, mediaMinor, feeMinor, taxMinor, currency: 'EUR', ...names, ...more };
}

const paid = (chargeId: string, amount: Amount) =>
  row('received', `paid:in_${chargeId}`, amount, { chargeId });
const refund = (key: string, chargeId: string, amount: Amount) =>
  row('refunded', `refund:${key}`, amount, { chargeId });
const refundFailed = (key: string, chargeId: string, amount: Amount) =>
  row('refunded', `refund_failed:${key}`, amount, { chargeId });
const dispute = (key: string, chargeId: string, amount: Amount) =>
  row('disputed', `dispute:${key}`, amount, { chargeId });
const disputeWon = (key: string, chargeId: string, amount: Amount) =>
  row('disputed', `dispute_won:${key}`, amount, { chargeId });
const adjust = (key: string, media: number) =>
  row('adjusted', `adjust:${key}`, [media], { note: 'Agreed with the customer' });

/** The `n`th row of 1 December 2026 of an account, signed as in the ledger. */
const day = (accountId: string, n: number, media: number) =>
  row(n === 1 ? 'spent' : 'corrected', `spent:${accountId}:2026-12-01:${n}`, [media], {
    accountId,
    day: '2026-12-01',
  });
/** The settled total of that day. */
const total = (accountId: string, spendMinor: number, currency = 'EUR'): SpendInput => ({
  accountId,
  day: '2026-12-01',
  spendMinor,
  currency,
});
/** A row and the `absorbed` row that follows it: its key, currency, account, day and charge. */
const withAbsorbed = (of: LedgerEntry, media: number): LedgerEntry[] => [
  of,
  { ...row('absorbed', `absorbed:${of.sourceKey}`, [media]), ...namesOf(of) },
];
const namesOf = ({ currency, accountId, day, chargeId }: LedgerEntry) => ({
  currency,
  accountId,
  day,
  chargeId,
});
const inUsd = (entry: LedgerEntry): LedgerEntry => ({ ...entry, currency: 'USD' });

const viewOf = (
  [receivedMinor, spentMinor, leftMinor, absorbedMinor, feeMinor, taxMinor]: Figures,
  currency: string | null = 'EUR',
): LedgerView => ({
  receivedMinor,
  spentMinor,
  leftMinor,
  absorbedMinor,
  feeMinor,
  taxMinor,
  currency,
});

// ---- Histories that several cases start from ----

/** 1,000 of advertising, 10 % fee, 21 % tax on 1,100: 231. */
const PAID: Rows = [paid('c1', [1000, 100, 231])];
const TWO_CHARGES: Rows = [...PAID, paid('c2', [500, 50, 116])];
/** 1,000 paid, 1,200 spent: 200 are ours. */
const HOLE: Rows = [paid('c1', [1000]), ...withAbsorbed(day('a1', 1, -1200), 200)];
/** Then 500 more are paid. */
const HOLE_THEN_PAID: Rows = [...HOLE, paid('c2', [500])];
/** 300 of 1,000 are spent when all of it goes back: 300 are ours. */
const REFUNDED_ALL: Rows = [
  ...PAID,
  day('a1', 1, -300),
  ...withAbsorbed(refund('r1', 'c1', [-1000, -100, -231]), 300),
];
/** Our refund of 800 failed for the card part, 765 of 1,065; 300 reached the balance. */
const PART_CAME_BACK: Rows = [
  ...PAID,
  refund('r1', 'c1', [-800, -80, -185]),
  refundFailed('re_1:1', 'c1', [575, 57, 133]),
];
/** 600 of 1,000 are spent when the bank takes all of it: 600 are ours. */
const DISPUTED: Rows = [
  ...PAID,
  day('a1', 1, -600),
  ...withAbsorbed(dispute('dp_1:1', 'c1', [-1000, -100, -231]), 600),
];
/** 800 of 1,000 are on their way back when the bank asks for 1,000: 200 fit. */
const DISPUTE_PART: Rows = [
  ...PAID,
  refund('r1', 'c1', [-800, -80, -185]),
  dispute('dp_1:1', 'c1', [-200, -20, -46]),
];
/** The same with 100 spent and a refund from outside: 100 are left, 200 go, 100 are ours. */
const OUTSIDE_PART: Rows = [
  ...PAID,
  day('a1', 1, -100),
  refund('r1', 'c1', [-800, -80, -185]),
  ...withAbsorbed(refund('re_9:1', 'c1', [-200, -20, -46]), 100),
];

export function ledgerCases(api: LedgerApi): Expectation[] {
  const cases: Expectation[] = [];

  /** Books `before` row by row; it must be a history this ledger writes itself. */
  const start = (before: Rows): Rows => {
    let rows: LedgerEntry[] = [];
    for (const entry of before) {
      if (entry.kind !== 'absorbed') rows = [...rows, ...book(api, rows, entry)];
    }
    deepStrictEqual(rows, [...before], 'the rows before');
    return before;
  };
  const check = (
    name: string,
    before: Rows,
    write: () => LedgerEntry[],
    expected: Rows | LedgerErrorCode,
    after: Figures,
    currency?: string | null,
  ) => {
    const run = () => {
      start(before);
      let written: LedgerEntry[] = [];
      const code = refusal(() => {
        written = write();
      });
      deepStrictEqual(code ?? written, typeof expected === 'string' ? expected : [...expected]);
      deepStrictEqual(api.ledgerView([...before, ...written]), viewOf(after, currency));
    };
    cases.push({ name, run });
  };
  type Rest = [expected: Rows | LedgerErrorCode, after: Figures, currency?: string | null];
  const books = (name: string, before: Rows, entry: LedgerEntry, ...rest: Rest) =>
    check(name, before, () => book(api, before, entry), ...rest);
  const settles = (name: string, before: Rows, input: SpendInput, ...rest: Rest) =>
    check(name, before, () => settle(api, before, input), ...rest);
  const views = (name: string, rows: Rows, after: Figures, currency?: string | null) =>
    check(name, rows, () => [], [], after, currency);
  const states = (
    name: string,
    rows: Rows,
    entry: LedgerEntry,
    left: Omit<LedgerState, 'currency' | 'known'>,
  ) => {
    const expected = { ...left, currency: 'EUR', known: false };
    cases.push({ name, run: () => deepStrictEqual(api.stateFor(start(rows), entry), expected) });
  };
  const parts = ([mediaMinor, feeMinor = 0, taxMinor = 0]: Amount) => ({
    mediaMinor,
    feeMinor,
    taxMinor,
  });

  // ---- The view ----

  views('view: an empty ledger has no currency', [], [0, 0, 0, 0, 0, 0], null);
  // received 1000 - 200 - 400 + 400 + 25 - 5 = 820; spent 300 + 50 = 350; left 820 - 350 = 470
  // fee 100 - 20 - 40 + 40 = 80; tax 231 - 46 - 92 + 92 = 185
  views(
    'view: every kind but absorbed',
    [
      ...PAID,
      day('a1', 1, -300),
      day('a1', 2, -50),
      refund('r1', 'c1', [-200, -20, -46]),
      dispute('dp_1:1', 'c1', [-400, -40, -92]),
      disputeWon('dp_1:1', 'c1', [400, 40, 92]),
      adjust('q1', 25),
      adjust('q2', -5),
    ],
    [820, 350, 470, 0, 80, 185],
  );
  // absorbed counts as received: 1000 + 200 = 1200; spent 1200; left 0
  views('view: absorbed counts as received', HOLE, [1200, 1200, 0, 200, 0, 0]);

  // ---- Received ----

  // from nothing: 1000 / 100 / 231
  books(
    'received: the first payment',
    [],
    PAID[0] as LedgerEntry,
    PAID,
    [1000, 0, 1000, 0, 100, 231],
  );
  // 1000 + 500 = 1500; fee 100 + 50 = 150; tax 231 + 116 = 347
  books(
    'received: a second payment adds to the first',
    PAID,
    paid('c2', [500, 50, 116]),
    [paid('c2', [500, 50, 116])],
    [1500, 0, 1500, 0, 150, 347],
  );
  // received 1000 + 200 + 500 = 1700; spent 1200; left 500, all of the new money; still 200 ours
  books(
    'received: a new payment never pays an old hole',
    HOLE,
    paid('c2', [500]),
    [paid('c2', [500])],
    [1700, 1200, 500, 200, 0, 0],
  );

  // ---- Spent ----

  // left 1000 - 300 = 700
  settles(
    'spent: a part of the money',
    PAID,
    total('a1', 300),
    [day('a1', 1, -300)],
    [1000, 300, 700, 0, 100, 231],
  );
  // left 1000 - 1000 = 0, which is not below 0
  settles(
    'spent: all of the money, to the cent',
    PAID,
    total('a1', 1000),
    [day('a1', 1, -1000)],
    [1000, 1000, 0, 0, 100, 231],
  );
  // 1000 - 1001 = -1: 1 is ours; received 1000 + 1 = 1001
  settles(
    'spent: one cent more than the money',
    PAID,
    total('a1', 1001),
    withAbsorbed(day('a1', 1, -1001), 1),
    [1001, 1001, 0, 1, 100, 231],
  );
  // 0 - 40: all 40 are ours
  settles(
    'spent: without any payment',
    [],
    total('a1', 40),
    withAbsorbed(day('a1', 1, -40), 40),
    [40, 40, 0, 40, 0, 0],
  );
  // left 0 - 50: 50 more are ours, 200 + 50 = 250; received 1000 + 250; spent 1200 + 50
  settles(
    'spent: a second hole adds to the first',
    HOLE,
    total('a2', 50),
    withAbsorbed(day('a2', 1, -50), 50),
    [1250, 1250, 0, 250, 0, 0],
  );
  // left 500 - 600 = -100; absorbed 200 + 100 = 300; received 1500 + 300; spent 1200 + 600
  settles(
    'spent: money paid after a hole is used up before a new one',
    HOLE_THEN_PAID,
    total('a2', 600),
    withAbsorbed(day('a2', 1, -600), 100),
    [1800, 1800, 0, 300, 0, 0],
  );
  // another account has its own first row: 300 + 200 = 500
  settles(
    'spent: two accounts on one day are two days',
    [...PAID, day('a1', 1, -300)],
    total('a2', 200),
    [day('a2', 1, -200)],
    [1000, 500, 500, 0, 100, 231],
  );
  // another day has its own first row: 300 + 70 = 370
  settles(
    'spent: another day of the same account starts at 1',
    [...PAID, day('a1', 1, -300)],
    { ...total('a1', 70), day: '2026-12-02' },
    [{ ...day('a1', 1, -70), sourceKey: 'spent:a1:2026-12-02:1', day: '2026-12-02' }],
    [1000, 370, 630, 0, 100, 231],
  );
  settles(
    'spent: a day with 0 is remembered',
    PAID,
    total('a1', 0),
    [day('a1', 1, 0)],
    [1000, 0, 1000, 0, 100, 231],
  );
  settles(
    'spent: a day with 0 is remembered once',
    [...PAID, day('a1', 1, 0)],
    total('a1', 0),
    [],
    [1000, 0, 1000, 0, 100, 231],
  );
  // 0 is booked, so 70 is a correction, row 2
  settles(
    'spent: spending that arrives after a 0 is a correction',
    [...PAID, day('a1', 1, 0)],
    total('a1', 70),
    [day('a1', 2, -70)],
    [1000, 70, 930, 0, 100, 231],
  );
  settles(
    'spent: a total below 0 is refused',
    PAID,
    total('a1', -1),
    'bad_entry',
    [1000, 0, 1000, 0, 100, 231],
  );
  // it would leave 1001 of 1000 paid
  settles(
    'spent: a correction to a total below 0 is refused',
    [...PAID, day('a1', 1, -300)],
    total('a1', -1),
    'bad_entry',
    [1000, 300, 700, 0, 100, 231],
  );

  // ---- Corrected ----

  settles(
    'corrected: the same total writes nothing',
    [...PAID, day('a1', 1, -300)],
    total('a1', 300),
    [],
    [1000, 300, 700, 0, 100, 231],
  );
  // 450 - 300 = 150 more; left 700 - 150 = 550
  settles(
    'corrected: up, only the difference',
    [...PAID, day('a1', 1, -300)],
    total('a1', 450),
    [day('a1', 2, -150)],
    [1000, 450, 550, 0, 100, 231],
  );
  // the total of the day is 300 + 150 = 450, not 150
  settles(
    'corrected: the same total after a correction writes nothing',
    [...PAID, day('a1', 1, -300), day('a1', 2, -150)],
    total('a1', 450),
    [],
    [1000, 450, 550, 0, 100, 231],
  );
  // 300 - 120 = 180 back; left 700 + 180 = 880
  settles(
    'corrected: down, only the difference',
    [...PAID, day('a1', 1, -300)],
    total('a1', 120),
    [day('a1', 2, 180)],
    [1000, 120, 880, 0, 100, 231],
  );
  // 450 - 0: everything back, row 3
  settles(
    'corrected: down to 0',
    [...PAID, day('a1', 1, -300), day('a1', 2, -150)],
    total('a1', 0),
    [day('a1', 3, 450)],
    [1000, 0, 1000, 0, 100, 231],
  );
  // 1100 - 900 = 200 more, 100 are left: 100 are ours; received 1000 + 100
  settles(
    'corrected: up past the money',
    [...PAID, day('a1', 1, -900)],
    total('a1', 1100),
    withAbsorbed(day('a1', 2, -200), 100),
    [1100, 1100, 0, 100, 100, 231],
  );
  // 50 back, all of it ours: 200 - 50 = 150; received 1000 + 150; spent 1150
  settles(
    'corrected: down by less than the hole gives nothing to the tenant',
    HOLE,
    total('a1', 1150),
    withAbsorbed(day('a1', 2, 50), -50),
    [1150, 1150, 0, 150, 0, 0],
  );
  // the other 150: 150 - 150 = 0; the day has two rows of spending, so this is row 3
  settles(
    'corrected: down again takes back the rest of the hole',
    [...HOLE, ...withAbsorbed(day('a1', 2, 50), -50)],
    total('a1', 1000),
    withAbsorbed(day('a1', 3, 150), -150),
    [1000, 1000, 0, 0, 0, 0],
  );
  // 300 back: 200 are ours, 100 the tenant's
  settles(
    'corrected: down by more than the hole gives the rest to the tenant',
    HOLE,
    total('a1', 900),
    withAbsorbed(day('a1', 2, 300), -200),
    [1000, 900, 100, 0, 0, 0],
  );
  // nothing is ours any more: all 100 are the tenant's, 100 + 100 = 200
  settles(
    'corrected: what is taken back is not taken back twice',
    [...HOLE, ...withAbsorbed(day('a1', 2, 300), -200)],
    total('a1', 800),
    [day('a1', 3, 100)],
    [1000, 800, 200, 0, 0, 0],
  );
  // 100 back go to the hole although 500 are left: absorbed 200 - 100; received 1500 + 100
  settles(
    'corrected: down pays the hole also while new money is there',
    HOLE_THEN_PAID,
    total('a1', 1100),
    withAbsorbed(day('a1', 2, 100), -100),
    [1600, 1100, 500, 100, 0, 0],
  );

  // ---- Refunded ----

  // 1000 - 400, 100 - 40, 231 - 92
  books(
    'refund: a part',
    PAID,
    refund('r1', 'c1', [-400, -40, -92]),
    [refund('r1', 'c1', [-400, -40, -92])],
    [600, 0, 600, 0, 60, 139],
  );
  // rest 600 / 60 / 139, all of it
  books(
    'refund: exactly the rest',
    [...PAID, refund('r1', 'c1', [-400, -40, -92])],
    refund('r2', 'c1', [-600, -60, -139]),
    [refund('r2', 'c1', [-600, -60, -139])],
    [0, 0, 0, 0, 0, 0],
  );
  // only the fee: the advertising money stays
  books(
    'refund: a fee without media',
    PAID,
    refund('r1', 'c1', [0, -100, 0]),
    [refund('r1', 'c1', [0, -100, 0])],
    [1000, 0, 1000, 0, 0, 231],
  );
  // left 700 - 1000 = -300: 300 are ours; received 1000 - 1000 + 300
  books(
    'refund: of money that is spent',
    [...PAID, day('a1', 1, -300)],
    refund('r1', 'c1', [-1000, -100, -231]),
    withAbsorbed(refund('r1', 'c1', [-1000, -100, -231]), 300),
    [300, 300, 0, 300, 0, 0],
  );
  // the same sum; the note is about the refund, so the absorbed row has none
  const noted = { ...refund('r1', 'c1', [-1000, -100, -231]), note: 'Asked by phone' };
  books(
    'refund: its note is not repeated on what we absorbed',
    [...PAID, day('a1', 1, -300)],
    noted,
    withAbsorbed(noted, 300),
    [300, 300, 0, 300, 0, 0],
  );
  const PART_REFUNDED: Rows = [...PAID, refund('r1', 'c1', [-400, -40, -92])];
  // rest 600 / 60 / 139
  books(
    'refund: above the rest in media',
    PART_REFUNDED,
    refund('r2', 'c1', [-601, -60, -139]),
    'over_rest',
    [600, 0, 600, 0, 60, 139],
  );
  books(
    'refund: above the rest in the fee',
    PART_REFUNDED,
    refund('r2', 'c1', [-600, -61, -139]),
    'over_rest',
    [600, 0, 600, 0, 60, 139],
  );
  books(
    'refund: above the rest in the tax',
    PART_REFUNDED,
    refund('r2', 'c1', [-600, -60, -140]),
    'over_rest',
    [600, 0, 600, 0, 60, 139],
  );
  // c2 is empty, 500 - 500; the 1000 of c1 are not its money
  books(
    'refund: another charge does not lend its rest',
    [...TWO_CHARGES, refund('r1', 'c2', [-500, -50, -116])],
    refund('r2', 'c2', [-1]),
    'over_rest',
    [1000, 0, 1000, 0, 100, 231],
  );
  books(
    'refund: of a charge that was never paid',
    PAID,
    refund('r1', 'c9', [-1]),
    'over_rest',
    [1000, 0, 1000, 0, 100, 231],
  );
  books(
    'refund: without a charge is refused',
    PAID,
    { ...refund('r1', 'c1', [-1]), chargeId: null },
    'bad_entry',
    [1000, 0, 1000, 0, 100, 231],
  );
  // the 300 ours are no money of c1: its rest is 1000 - 1000 = 0
  books(
    'refund: what we absorbed is no rest of the charge',
    REFUNDED_ALL,
    refund('r2', 'c1', [-1]),
    'over_rest',
    [300, 300, 0, 300, 0, 0],
  );
  // 300 are left of 1000 after the dispute of 700
  books(
    'refund: what is disputed cannot be refunded too',
    [paid('c1', [1000]), dispute('dp_1:1', 'c1', [-700])],
    refund('r1', 'c1', [-301]),
    'over_rest',
    [300, 0, 300, 0, 0, 0],
  );

  // ---- A refund that failed ----

  // back to 1000 / 100 / 231
  books(
    'refund failed: in full',
    [...PAID, refund('r1', 'c1', [-1000, -100, -231])],
    refundFailed('r1', 'c1', [1000, 100, 231]),
    [refundFailed('r1', 'c1', [1000, 100, 231])],
    [1000, 0, 1000, 0, 100, 231],
  );
  // 1065 went out, 300 of it to the balance; the card part 765 is 575 + 57 + 133
  // 1000 - 800 + 575 = 775; 100 - 80 + 57 = 77; 231 - 185 + 133 = 179
  books(
    'refund failed: only the card part comes back',
    PART_CAME_BACK.slice(0, 2),
    refundFailed('re_1:1', 'c1', [575, 57, 133]),
    PART_CAME_BACK.slice(2),
    [775, 0, 775, 0, 77, 179],
  );
  // taken 800 - 575 = 225, 80 - 57 = 23, 185 - 133 = 52: exactly that may still come back
  books(
    'refund failed: the other part later',
    PART_CAME_BACK,
    refundFailed('re_1:2', 'c1', [225, 23, 52]),
    [refundFailed('re_1:2', 'c1', [225, 23, 52])],
    [1000, 0, 1000, 0, 100, 231],
  );
  books(
    'refund failed: more media than was taken',
    PART_CAME_BACK,
    refundFailed('re_1:2', 'c1', [226, 23, 52]),
    'over_rest',
    [775, 0, 775, 0, 77, 179],
  );
  books(
    'refund failed: more fee than was taken',
    PART_CAME_BACK,
    refundFailed('re_1:2', 'c1', [225, 24, 52]),
    'over_rest',
    [775, 0, 775, 0, 77, 179],
  );
  books(
    'refund failed: more tax than was taken',
    PART_CAME_BACK,
    refundFailed('re_1:2', 'c1', [225, 23, 53]),
    'over_rest',
    [775, 0, 775, 0, 77, 179],
  );
  // refunds took 100, the dispute 300: a refund brings back 100 at most
  books(
    'refund failed: what a dispute took is not a refund',
    [paid('c1', [1000]), refund('r1', 'c1', [-100]), dispute('dp_1:1', 'c1', [-300])],
    refundFailed('r1', 'c1', [101]),
    'over_rest',
    [600, 0, 600, 0, 0, 0],
  );
  // 1000 back: 300 are ours, 700 the tenant's; received 0 + 300 + 1000 - 300
  books(
    'refund failed: takes back what we absorbed first',
    REFUNDED_ALL,
    refundFailed('r1', 'c1', [1000, 100, 231]),
    withAbsorbed(refundFailed('r1', 'c1', [1000, 100, 231]), -300),
    [1000, 300, 700, 0, 100, 231],
  );

  // ---- Disputes ----

  // left 400 - 1000 = -600: 600 are ours
  books(
    'dispute: lost after most of it was spent',
    DISPUTED.slice(0, 2),
    dispute('dp_1:1', 'c1', [-1000, -100, -231]),
    DISPUTED.slice(2),
    [600, 600, 0, 600, 0, 0],
  );
  // 1000 back: 600 are ours, 400 the tenant's
  books(
    'dispute: won, everything as before',
    DISPUTED,
    disputeWon('dp_1:1', 'c1', [1000, 100, 231]),
    withAbsorbed(disputeWon('dp_1:1', 'c1', [1000, 100, 231]), -600),
    [1000, 600, 400, 0, 100, 231],
  );
  // the correction took back 100, so 500 of the 1000 are ours and 500 the tenant's
  books(
    'dispute: won after a correction took back a part',
    [...DISPUTED, ...withAbsorbed(day('a1', 2, 100), -100)],
    disputeWon('dp_1:1', 'c1', [1000, 100, 231]),
    withAbsorbed(disputeWon('dp_1:1', 'c1', [1000, 100, 231]), -500),
    [1000, 500, 500, 0, 100, 231],
  );
  // 1500 - 500; 150 - 50; 347 - 116
  books(
    'dispute: of one of two charges',
    TWO_CHARGES,
    dispute('dp_2:1', 'c2', [-500, -50, -116]),
    [dispute('dp_2:1', 'c2', [-500, -50, -116])],
    [1000, 0, 1000, 0, 100, 231],
  );
  books(
    'dispute: more comes back than was taken',
    DISPUTED,
    disputeWon('dp_1:1', 'c1', [1001, 100, 231]),
    'over_rest',
    [600, 600, 0, 600, 0, 0],
  );

  // ---- Losses booked in two parts ----

  // our refund took 800 / 80 / 185, so the rest is 200 / 20 / 46
  books(
    'dispute in two parts: all of it does not fit beside our refund',
    DISPUTE_PART.slice(0, 2),
    dispute('dp_1:1', 'c1', [-1000, -100, -231]),
    'over_rest',
    [200, 0, 200, 0, 20, 46],
  );
  books(
    'dispute in two parts: the first part is the rest',
    DISPUTE_PART.slice(0, 2),
    dispute('dp_1:1', 'c1', [-200, -20, -46]),
    DISPUTE_PART.slice(2),
    [0, 0, 0, 0, 0, 0],
  );
  // our refund failed: 0 + 800, and then the bank takes these 800
  books(
    'dispute in two parts: the second part after our refund failed',
    [...DISPUTE_PART, refundFailed('r1', 'c1', [800, 80, 185])],
    dispute('dp_1:2', 'c1', [-800, -80, -185]),
    [dispute('dp_1:2', 'c1', [-800, -80, -185])],
    [0, 0, 0, 0, 0, 0],
  );
  // left 1000 - 100 - 800 = 100; 100 - 200 = -100: 100 are ours
  books(
    'outside refund in two parts: the first part meets spent money',
    OUTSIDE_PART.slice(0, 3),
    refund('re_9:1', 'c1', [-200, -20, -46]),
    OUTSIDE_PART.slice(3),
    [100, 100, 0, 100, 0, 0],
  );
  // 800 back: 100 are ours, 700 the tenant's; received 1000 - 800 - 200 + 800 = 800
  books(
    'outside refund in two parts: ours is refused and comes back',
    OUTSIDE_PART,
    refundFailed('r1', 'c1', [800, 80, 185]),
    withAbsorbed(refundFailed('r1', 'c1', [800, 80, 185]), -100),
    [800, 100, 700, 0, 80, 185],
  );
  // left 700 - 800 = -100: 100 are ours again
  books(
    'outside refund in two parts: the second part',
    [...OUTSIDE_PART, ...withAbsorbed(refundFailed('r1', 'c1', [800, 80, 185]), -100)],
    refund('re_9:2', 'c1', [-800, -80, -185]),
    withAbsorbed(refund('re_9:2', 'c1', [-800, -80, -185]), 100),
    [100, 100, 0, 100, 0, 0],
  );

  // ---- Adjusted ----

  // 1000 + 50; the note stays on the row
  books('adjusted: up', PAID, adjust('q1', 50), [adjust('q1', 50)], [1050, 0, 1050, 0, 100, 231]);
  // 1200 + 300 received, 200 stay ours
  books(
    'adjusted: up never pays a hole',
    HOLE,
    adjust('q1', 300),
    [adjust('q1', 300)],
    [1500, 1200, 300, 200, 0, 0],
  );
  // 1000 - 990 = 10 left, 10 - 10 = 0
  books(
    'adjusted: down to exactly 0',
    [...PAID, day('a1', 1, -990)],
    adjust('q1', -10),
    [adjust('q1', -10)],
    [990, 990, 0, 0, 100, 231],
  );
  // 10 - 11 = -1: refused, never absorbed
  books(
    'adjusted: below 0 is refused',
    [...PAID, day('a1', 1, -990)],
    adjust('q1', -11),
    'below_zero',
    [1000, 990, 10, 0, 100, 231],
  );

  // ---- The same key twice ----

  books('twice: a payment', PAID, PAID[0] as LedgerEntry, [], [1000, 0, 1000, 0, 100, 231]);
  // nothing is left of the charge, and still it is no error
  books(
    'twice: a refund of everything, with what we absorbed',
    REFUNDED_ALL,
    refund('r1', 'c1', [-1000, -100, -231]),
    [],
    [300, 300, 0, 300, 0, 0],
  );
  books(
    'twice: a dispute won',
    [...DISPUTED, ...withAbsorbed(disputeWon('dp_1:1', 'c1', [1000, 100, 231]), -600)],
    disputeWon('dp_1:1', 'c1', [1000, 100, 231]),
    [],
    [1000, 600, 400, 0, 100, 231],
  );
  // 10 are left, 10 are taken, and the second time it is not below 0
  books(
    'twice: an adjustment down',
    [...PAID, day('a1', 1, -990), adjust('q1', -10)],
    adjust('q1', -10),
    [],
    [990, 990, 0, 0, 100, 231],
  );

  // ---- A second currency ----

  books(
    'currency: a payment in another one',
    PAID,
    inUsd(paid('c2', [500])),
    'currency',
    [1000, 0, 1000, 0, 100, 231],
  );
  books(
    'currency: a refund in another one',
    PAID,
    inUsd(refund('r1', 'c1', [-100])),
    'currency',
    [1000, 0, 1000, 0, 100, 231],
  );
  settles(
    'currency: a first day in another one',
    PAID,
    total('a1', 300, 'USD'),
    'currency',
    [1000, 0, 1000, 0, 100, 231],
  );
  settles(
    'currency: the same total of a day in another one',
    [...PAID, day('a1', 1, -300)],
    total('a1', 300, 'USD'),
    'currency',
    [1000, 300, 700, 0, 100, 231],
  );
  cases.push({
    name: 'currency: rows of two have no view',
    run: () => {
      const rows = [...PAID, inUsd(paid('c2', [500]))];
      deepStrictEqual(
        refusal(() => api.ledgerView(rows)),
        'currency',
      );
    },
  });

  // ---- Safe integers, -0 and signs ----

  books(
    'limit: the largest payment',
    [],
    paid('c1', [MAX]),
    [paid('c1', [MAX])],
    [MAX, 0, MAX, 0, 0, 0],
  );
  // left would be 2^53, which is not exact
  books(
    'limit: one cent above the largest amount left',
    [paid('c1', [MAX])],
    paid('c2', [1]),
    'bad_entry',
    [MAX, 0, MAX, 0, 0, 0],
  );
  // 9,007,199,254,740,991 - 9,007,199,254,740,990 = 1
  settles(
    'limit: large spending is exact',
    [paid('c1', [MAX])],
    total('a1', MAX - 1),
    [day('a1', 1, 1 - MAX)],
    [MAX, MAX - 1, 1, 0, 0, 0],
  );
  settles('limit: the largest hole', [], total('a1', MAX), withAbsorbed(day('a1', 1, -MAX), MAX), [
    MAX,
    MAX,
    0,
    MAX,
    0,
    0,
  ]);
  settles(
    'limit: one cent above the largest hole',
    withAbsorbed(day('a1', 1, -MAX), MAX),
    total('a2', 1),
    'bad_entry',
    [MAX, MAX, 0, MAX, 0, 0],
  );
  const refused = (name: string, entry: LedgerEntry) =>
    books(`refused: ${name}`, PAID, entry, 'bad_entry', [1000, 0, 1000, 0, 100, 231]);
  refused('an amount above the safe integers', paid('c2', [1, MAX + 1]));
  refused('a fraction of a cent', paid('c2', [0.5]));
  refused('an amount that is no number', paid('c2', [100, 10, Number.NaN]));
  refused('a payment below 0', paid('c2', [-1]));
  refused('spending above 0', day('a1', 1, 1));
  refused('a fee on spending', { ...day('a1', 1, -10), feeMinor: -1 });
  refused('a fee on a correction', { ...day('a1', 2, -10), feeMinor: -1 });
  refused('a tax on an adjustment', { ...adjust('q1', 10), taxMinor: 2 });
  refused('a refund with parts of both signs', refund('r1', 'c1', [-10, 1, 0]));
  // deepStrictEqual tells -0 from 0, in the rows and in the view
  books(
    'minus zero: in an entry it is written as 0',
    PAID,
    refund('r1', 'c1', [-0, -100, -0]),
    [refund('r1', 'c1', [0, -100, 0])],
    [1000, 0, 1000, 0, 0, 231],
  );
  settles(
    'minus zero: as a total of a day it is 0',
    PAID,
    total('a1', -0),
    [day('a1', 1, 0)],
    [1000, 0, 1000, 0, 100, 231],
  );

  // ---- What a booking knows ----

  const SEVERAL: Rows = [
    ...TWO_CHARGES,
    ...PART_CAME_BACK.slice(1),
    day('a1', 1, -1200),
    ...withAbsorbed(dispute('dp_1:1', 'c1', [-300, -30, -70]), 225),
  ];
  // left 1000 + 500 - 800 + 575 - 1200 = 75; 75 - 300 = -225: 225 are ours
  // rest of c1: 1000 - 800 + 575 - 300 = 475; 100 - 80 + 57 - 30 = 47; 231 - 185 + 133 - 70 = 109
  // refunds took 800 - 575 = 225, 80 - 57 = 23, 185 - 133 = 52
  states('state: before a refund', SEVERAL, refund('r2', 'c1', [-1]), {
    leftMinor: 0,
    absorbedMinor: 225,
    rest: parts([475, 47, 109]),
    taken: parts([225, 23, 52]),
  });
  states('state: before a dispute', SEVERAL, dispute('dp_1:2', 'c1', [-1]), {
    leftMinor: 0,
    absorbedMinor: 225,
    rest: parts([475, 47, 109]),
    taken: parts([300, 30, 70]),
  });
  states('state: a charge with nothing booked', SEVERAL, refund('r2', 'c9', [-1]), {
    leftMinor: 0,
    absorbedMinor: 225,
    rest: parts([0]),
    taken: parts([0]),
  });
  states('state: an entry without a charge', SEVERAL, day('a2', 1, -1), {
    leftMinor: 0,
    absorbedMinor: 225,
    rest: null,
    taken: null,
  });
  cases.push({
    name: 'state: an empty ledger, and a key that exists',
    run: () => {
      const first = adjust('q1', 5);
      const empty = { leftMinor: 0, absorbedMinor: 0, currency: null, rest: null, taken: null };
      deepStrictEqual(api.stateFor([], first), { ...empty, known: false });
      const known = { ...empty, leftMinor: 5, currency: 'EUR', known: true };
      deepStrictEqual(api.stateFor([first], first), known);
    },
  });

  return cases;
}
