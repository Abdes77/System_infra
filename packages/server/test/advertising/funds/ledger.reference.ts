/**
 * A slow ledger written only to prove the cases and properties right (`ledger.selftest.test.ts`).
 * It adds every row again with exact integers and is never used by the product.
 */
import {
  type LedgerApi,
  type LedgerEntry,
  LedgerError,
  type LedgerErrorCode,
  type LedgerKind,
  type Parts,
} from '../../../src/advertising/funds/types.ts';

const PARTS = ['mediaMinor', 'feeMinor', 'taxMinor'] as const;
/** The kinds that change what is left of a charge. */
const CHARGED: LedgerKind[] = ['received', 'refunded', 'disputed'];

const refuseIf = (wrong: boolean, code: LedgerErrorCode): void => {
  if (wrong) throw new LedgerError(code);
};

function total(rows: readonly LedgerEntry[], part: keyof Parts, ...kinds: LedgerKind[]): number {
  let sum = 0n;
  for (const row of rows) {
    if (kinds.length === 0 || kinds.includes(row.kind)) sum += BigInt(row[part]);
  }
  refuseIf(!Number.isSafeInteger(Number(sum)), 'bad_entry');
  return Number(sum);
}

const each = (of: (part: keyof Parts) => number): Parts => ({
  mediaMinor: of('mediaMinor') + 0,
  feeMinor: of('feeMinor') + 0,
  taxMinor: of('taxMinor') + 0,
});

function wellFormed(entry: LedgerEntry): boolean {
  const { kind, mediaMinor, feeMinor, taxMinor, chargeId } = entry;
  const parts = [mediaMinor, feeMinor, taxMinor];
  const gain = parts.every((n) => n >= 0);
  const loss = parts.every((n) => n <= 0);
  if (!parts.every(Number.isSafeInteger)) return false;
  if (kind === 'received') return gain;
  if (kind === 'refunded' || kind === 'disputed') return chargeId !== null && (gain || loss);
  if (feeMinor !== 0 || taxMinor !== 0) return false;
  return kind === 'spent' || kind === 'shared' ? loss : kind !== 'absorbed';
}

export const referenceLedger: LedgerApi = {
  ledgerView(rows) {
    refuseIf(new Set(rows.map((row) => row.currency)).size > 1, 'currency');
    return {
      receivedMinor: total(rows, 'mediaMinor', ...CHARGED, 'adjusted', 'absorbed', 'shared'),
      spentMinor: 0 - total(rows, 'mediaMinor', 'spent', 'corrected'),
      leftMinor: total(rows, 'mediaMinor'),
      absorbedMinor: total(rows, 'mediaMinor', 'absorbed'),
      feeMinor: total(rows, 'feeMinor'),
      taxMinor: total(rows, 'taxMinor'),
      currency: rows[0]?.currency ?? null,
    };
  },

  stateFor(rows, entry) {
    const { chargeId, kind } = entry;
    const mine = rows.filter((row) => row.chargeId === chargeId);
    return {
      leftMinor: total(rows, 'mediaMinor'),
      absorbedMinor: total(rows, 'mediaMinor', 'absorbed'),
      currency: rows[0]?.currency ?? null,
      rest: chargeId === null ? null : each((part) => total(mine, part, ...CHARGED)),
      taken: chargeId === null ? null : each((part) => 0 - total(mine, part, kind)),
      known: rows.some((row) => row.sourceKey === entry.sourceKey),
    };
  },

  planBooking(state, given) {
    if (state.known) return [];
    refuseIf(!wellFormed(given), 'bad_entry');
    const entry = { ...given, ...each((part) => given[part]) };
    const { kind, mediaMinor: media } = entry;
    refuseIf(state.currency !== null && state.currency !== entry.currency, 'currency');
    if (kind === 'refunded' || kind === 'disputed') {
      const { rest, taken } = state;
      refuseIf(
        PARTS.some((part) => -entry[part] > (rest?.[part] ?? 0)),
        'over_rest',
      );
      refuseIf(
        PARTS.some((part) => entry[part] > (taken?.[part] ?? 0)),
        'over_rest',
      );
    }
    const left = state.leftMinor + media;
    refuseIf(kind === 'adjusted' && left < 0, 'below_zero');
    let absorbed = left < 0 ? -left : 0;
    if (media > 0 && kind !== 'received' && kind !== 'adjusted') {
      absorbed = 0 - Math.min(state.absorbedMinor, media);
    }
    refuseIf(!Number.isSafeInteger(left + absorbed), 'bad_entry');
    refuseIf(!Number.isSafeInteger(state.absorbedMinor + absorbed), 'bad_entry');
    if (absorbed === 0) return [entry];
    const none = { feeMinor: 0, taxMinor: 0, note: null };
    const sourceKey = `absorbed:${entry.sourceKey}`;
    return [entry, { ...entry, ...none, kind: 'absorbed', sourceKey, mediaMinor: absorbed }];
  },

  planSpend(state, { accountId, day, spendMinor, currency }) {
    refuseIf(!Number.isSafeInteger(spendMinor) || spendMinor < 0, 'bad_entry');
    refuseIf(state.currency !== null && state.currency !== currency, 'currency');
    if (state.rows > 0 && spendMinor === state.bookedMinor) return null;
    const kind = state.rows === 0 ? 'spent' : 'corrected';
    const mediaMinor = state.bookedMinor - spendMinor + 0;
    const sourceKey = `spent:${accountId}:${day}:${state.rows + 1}`;
    const none = { feeMinor: 0, taxMinor: 0, chargeId: null, note: null };
    return { ...none, sourceKey, kind, mediaMinor, currency, accountId, day };
  },
};
