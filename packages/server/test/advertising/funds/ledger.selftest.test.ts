/**
 * Proves the expected results of the ledger right and sharp: the slow reference passes all of
 * them, and each wrong variant of it is caught.
 */
import { AssertionError } from 'node:assert/strict';
import { describe, expect, it } from 'vitest';
import {
  type LedgerApi,
  type LedgerEntry,
  LedgerError,
  type Parts,
} from '../../../src/advertising/funds/types.ts';
import { type Expectation, ledgerCases } from './ledger.cases.ts';
import { ledgerProperties, SEED } from './ledger.properties.ts';
import { referenceLedger as right } from './ledger.reference.ts';

const RUNS = 200;
/** Enough for every property to meet its rule and to catch the variants. */
const VARIANT_RUNS = 50;

describe('ledger expectations: reference', () => {
  const cases = ledgerCases(right);
  const properties = ledgerProperties(right, RUNS);

  it('has at least 40 cases and 9 properties, each with its own name', () => {
    expect(cases.length).toBeGreaterThanOrEqual(40);
    expect(properties.length).toBeGreaterThanOrEqual(9);
    const names = [...cases, ...properties].map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
  });
  it.each(cases)('$name', ({ run }) => run());
  it.each(properties)('$name', ({ run }) => run());
});

const only = (rows: LedgerEntry[]) => rows.filter((row) => row.kind !== 'absorbed');
const plus = (a: Parts | null, b: Parts | null): Parts | null =>
  a &&
  b && {
    mediaMinor: a.mediaMinor + b.mediaMinor,
    feeMinor: a.feeMinor + b.feeMinor,
    taxMinor: a.taxMinor + b.taxMinor,
  };
const plenty: Parts = { mediaMinor: 1e15, feeMinor: 1e15, taxMinor: 1e15 };

/** Mistakes a builder could make, each one a small change of the reference. */
const wrong: Record<string, Partial<LedgerApi>> = {
  'a new payment pays an old hole': {
    planBooking(state, entry) {
      const rows = right.planBooking(state, entry);
      const back = Math.min(state.absorbedMinor, entry.mediaMinor);
      if (rows.length === 0 || entry.kind !== 'received' || back === 0) return rows;
      const sourceKey = `absorbed:${entry.sourceKey}`;
      const none = { feeMinor: 0, taxMinor: 0 };
      return [...rows, { ...entry, ...none, kind: 'absorbed', sourceKey, mediaMinor: -back }];
    },
  },
  'absorbed is not taken back': {
    planBooking(state, entry) {
      const rows = right.planBooking(state, entry);
      return entry.mediaMinor > 0 ? only(rows) : rows;
    },
  },
  'absorbed is taken back twice': {
    stateFor(rows, entry) {
      const ours = rows.filter((row) => row.kind === 'absorbed' && row.mediaMinor > 0);
      const absorbedMinor = ours.reduce((sum, row) => sum + row.mediaMinor, 0);
      return { ...right.stateFor(rows, entry), absorbedMinor };
    },
  },
  'the whole loss is absorbed, not the difference': {
    planBooking(state, entry) {
      const rows = right.planBooking(state, entry);
      if (entry.mediaMinor >= 0) return rows;
      return rows.map((row) =>
        row.kind === 'absorbed' ? { ...row, mediaMinor: -entry.mediaMinor } : row,
      );
    },
  },
  'a loss above the rest is cut silently': {
    planBooking(state, entry) {
      const { rest } = state;
      if (rest === null || entry.mediaMinor > 0) return right.planBooking(state, entry);
      return right.planBooking(state, {
        ...entry,
        mediaMinor: Math.max(entry.mediaMinor, -rest.mediaMinor),
        feeMinor: Math.max(entry.feeMinor, -rest.feeMinor),
        taxMinor: Math.max(entry.taxMinor, -rest.taxMinor),
      });
    },
  },
  'only the media of a loss is compared with the rest': {
    planBooking(state, entry) {
      const rest = state.rest && { ...plenty, mediaMinor: state.rest.mediaMinor };
      return right.planBooking({ ...state, rest }, entry);
    },
  },
  'the rest of a charge forgets its disputes': {
    stateFor(rows, entry) {
      const state = right.stateFor(rows, entry);
      const disputed = right.stateFor(rows, { ...entry, kind: 'disputed' }).taken;
      return { ...state, rest: plus(state.rest, disputed) };
    },
  },
  'what is absorbed counts as rest of the charge': {
    stateFor(rows, entry) {
      const asReceived = rows.map(
        (row): LedgerEntry => (row.kind === 'absorbed' ? { ...row, kind: 'received' } : row),
      );
      return { ...right.stateFor(rows, entry), rest: right.stateFor(asReceived, entry).rest };
    },
  },
  'a gain above what was taken is accepted': {
    planBooking: (state, entry) =>
      right.planBooking({ ...state, taken: state.taken && plenty }, entry),
  },
  'a gain is compared with refunds and disputes together': {
    stateFor(rows, entry) {
      const state = right.stateFor(rows, entry);
      const kind = entry.kind === 'refunded' ? 'disputed' : 'refunded';
      return { ...state, taken: plus(state.taken, right.stateFor(rows, { ...entry, kind }).taken) };
    },
  },
  'a repeated key is booked': {
    planBooking: (state, entry) => right.planBooking({ ...state, known: false }, entry),
  },
  'a repeated key is an error': {
    planBooking(state, entry) {
      if (state.known) throw new LedgerError('bad_entry');
      return right.planBooking(state, entry);
    },
  },
  'a correction is booked as the new total': {
    planSpend(state, input) {
      const entry = right.planSpend(state, input);
      return entry && { ...entry, mediaMinor: 0 - input.spendMinor };
    },
  },
  'every booking of a day has the key of the first': {
    planSpend(state, input) {
      const entry = right.planSpend(state, input);
      return entry && { ...entry, sourceKey: `spent:${input.accountId}:${input.day}:1` };
    },
  },
  'a later booking of a day is spent again': {
    planSpend(state, input) {
      const entry = right.planSpend(state, input);
      return entry && { ...entry, kind: 'spent' };
    },
  },
  'the first booking of a day is a correction': {
    planSpend(state, input) {
      const entry = right.planSpend(state, input);
      return entry && { ...entry, kind: 'corrected' };
    },
  },
  'the same total writes a row of 0': {
    planSpend: (state, input) =>
      right.planSpend(state, input) ??
      right.planSpend({ ...state, bookedMinor: 0 }, { ...input, spendMinor: 0 }) ?? {
        ...(right.planSpend({ ...state, rows: 0 }, input) as LedgerEntry),
        kind: 'corrected',
        mediaMinor: 0,
        sourceKey: `spent:${input.accountId}:${input.day}:${state.rows + 1}`,
      },
  },
  'a day with 0 is forgotten': {
    planSpend: (state, input) =>
      state.rows === 0 && input.spendMinor === 0 ? null : right.planSpend(state, input),
  },
  'currencies are mixed in bookings': {
    planBooking: (state, entry) => right.planBooking({ ...state, currency: null }, entry),
  },
  'currencies are mixed in the view': {
    ledgerView: (rows) =>
      right.ledgerView(rows.map((row) => ({ ...row, currency: rows[0]?.currency ?? 'EUR' }))),
  },
  'the currency of a day is not compared': {
    planSpend: (state, input) => right.planSpend({ ...state, currency: null }, input),
  },
  'what is left before the last payment is forgotten': {
    stateFor(rows, entry) {
      const last = rows.findLastIndex((row) => row.kind === 'received');
      const { leftMinor } = right.ledgerView(rows.slice(Math.max(0, last)));
      return { ...right.stateFor(rows, entry), leftMinor: Math.max(0, leftMinor) };
    },
  },
  'an adjustment below 0 is absorbed': {
    planBooking(state, entry) {
      if (entry.kind !== 'adjusted') return right.planBooking(state, entry);
      const rows = right.planBooking(state, { ...entry, kind: 'corrected' });
      return rows.map((row) => (row.kind === 'corrected' ? { ...row, kind: 'adjusted' } : row));
    },
  },
  'absorbed is not part of what was received': {
    ledgerView(rows) {
      const view = right.ledgerView(rows);
      return { ...view, receivedMinor: view.receivedMinor - view.absorbedMinor };
    },
  },
  'minus zero is written': {
    planBooking(state, entry) {
      const { mediaMinor, feeMinor, taxMinor } = entry;
      return right
        .planBooking(state, entry)
        .map((row) => (row.kind === entry.kind ? { ...row, mediaMinor, feeMinor, taxMinor } : row));
    },
  },
  'the view shows minus zero': {
    ledgerView(rows) {
      const view = right.ledgerView(rows);
      return { ...view, spentMinor: -(0 - view.spentMinor) };
    },
  },
  'the absorbed row repeats the note': {
    planBooking: (state, entry) =>
      right.planBooking(state, entry).map((row) => ({ ...row, note: entry.note })),
  },
  'a correction may carry a fee': {
    planBooking(state, entry) {
      if (entry.kind !== 'corrected') return right.planBooking(state, entry);
      const { feeMinor } = entry;
      const [first, ...more] = right.planBooking(state, { ...entry, feeMinor: 0 });
      return first ? [{ ...first, feeMinor }, ...more] : [];
    },
  },
  'signs are not checked': {
    planBooking(state, entry) {
      try {
        return right.planBooking(state, entry);
      } catch (error) {
        const { mediaMinor, feeMinor, taxMinor } = entry;
        if (![mediaMinor, feeMinor, taxMinor].every(Number.isSafeInteger)) throw error;
        if (error instanceof LedgerError && error.code === 'bad_entry') return [entry];
        throw error;
      }
    },
  },
  'amounts are not checked for safe integers': {
    planBooking(state, entry) {
      try {
        return right.planBooking(state, entry);
      } catch (error) {
        if (error instanceof LedgerError && error.code === 'bad_entry') {
          if (entry.kind === 'received' && !(entry.mediaMinor < 0)) return [entry];
        }
        throw error;
      }
    },
  },
};

interface Broken {
  name: string;
  message: string;
  /** A property's own assertion failed, not the booking of the history it starts from. */
  asserted: boolean;
}

/** The expectations that an implementation breaks. */
function broken(expectations: Expectation[]): Broken[] {
  return expectations.flatMap(({ name, run }): Broken[] => {
    try {
      run();
      return [];
    } catch (error) {
      const asserted = error instanceof Error && error.cause instanceof AssertionError;
      return [{ name, message: String(error), asserted }];
    }
  });
}

const results = new Map<string, ReturnType<typeof caughtBy>>();
function caughtBy(variant: string) {
  const api = { ...right, ...wrong[variant] };
  return {
    cases: broken(ledgerCases(api)),
    properties: broken(ledgerProperties(api, VARIANT_RUNS)),
  };
}
/** What catches a variant; worked out once. */
function resultOf(variant: string) {
  const result = results.get(variant) ?? caughtBy(variant);
  results.set(variant, result);
  return result;
}

describe('ledger expectations: wrong variants', () => {
  it.each(Object.keys(wrong))('%s', (variant) => {
    const { cases, properties } = resultOf(variant);
    expect(cases.length + properties.length).toBeGreaterThan(0);
  });

  it('no property is empty: the assertion of each one catches a variant, and names its seed', () => {
    const all = ledgerProperties(right, VARIANT_RUNS);
    expect(broken(all)).toEqual([]);
    const found = Object.keys(wrong).flatMap((variant) => resultOf(variant).properties);
    // Some variants refuse every history, which would fail a property that asserts nothing too.
    const caught = new Set(found.filter(({ asserted }) => asserted).map(({ name }) => name));
    expect(caught).toEqual(new Set(all.map(({ name }) => name)));
    for (const { message } of found) expect(message).toContain(`seed ${SEED}`);
  });
});
