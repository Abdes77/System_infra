/**
 * The ledger of a tenant's advertising money (track TADY, Q41.503 and Q41.505): what is left, what
 * a booking writes and what it refuses. Pure: rows in, rows out; `book.ts` and `spend.ts` read the
 * state from the database and write the rows.
 *
 * `left` is the sum of the media of all rows and is never below 0. When money is spent or taken
 * back that is not there, an `absorbed` row covers the difference: we carry it. Money that comes
 * back pays that hole first; a new payment never does.
 */
import {
  type LedgerEntry,
  LedgerError,
  type LedgerErrorCode,
  type LedgerKind,
  type LedgerState,
  type LedgerView,
  type Parts,
  type SpendInput,
  type SpendState,
} from './types.ts';

const PARTS = ['mediaMinor', 'feeMinor', 'taxMinor'] as const;
/** The kinds that make up what a charge still holds. */
const OF_CHARGE: readonly LedgerKind[] = ['received', 'refunded', 'disputed'];
const SPENDING: readonly LedgerKind[] = ['spent', 'corrected'];
/**
 * How the key of a row begins that only remembers something: it is no money. Its amounts are 0, and
 * the currency it had to be given says nothing about the currency of the ledger.
 */
export const MARKERS: readonly string[] = ['share_open', 'fee_missing', 'key_off', 'key_on'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function refuseIf(wrong: boolean, code: LedgerErrorCode): void {
  if (wrong) throw new LedgerError(code);
}

/** An exact sum as a number; refused (`bad_entry`) when it is no safe integer. */
export function toMinor(sum: bigint): number {
  const minor = Number(sum);
  refuseIf(!Number.isSafeInteger(minor), 'bad_entry');
  return minor;
}

/** The exact sum of one part of the rows; a partial sum may pass the safe integers. */
function sumOf(rows: readonly LedgerEntry[], part: keyof Parts): bigint {
  return rows.reduce((sum, row) => sum + BigInt(row[part]), 0n);
}

function eachPart(of: (part: keyof Parts) => number): Parts {
  return { mediaMinor: of('mediaMinor'), feeMinor: of('feeMinor'), taxMinor: of('taxMinor') };
}

const isMoney = ({ sourceKey }: LedgerEntry): boolean =>
  !MARKERS.includes(sourceKey.split(':', 1)[0] as string);

/** The totals of a ledger. Rows of two currencies have none (`currency`). */
export function ledgerView(rows: readonly LedgerEntry[]): LedgerView {
  const money = rows.filter(isMoney);
  const currency = money[0]?.currency ?? null;
  refuseIf(
    money.some((row) => row.currency !== currency),
    'currency',
  );
  const left = sumOf(rows, 'mediaMinor');
  const spent = -sumOf(
    rows.filter((row) => SPENDING.includes(row.kind)),
    'mediaMinor',
  );
  const absorbed = rows.filter((row) => row.kind === 'absorbed');
  return {
    receivedMinor: toMinor(left + spent),
    spentMinor: toMinor(spent),
    leftMinor: toMinor(left),
    absorbedMinor: toMinor(sumOf(absorbed, 'mediaMinor')),
    feeMinor: toMinor(sumOf(rows, 'feeMinor')),
    taxMinor: toMinor(sumOf(rows, 'taxMinor')),
    currency,
  };
}

/** What booking `entry` needs to know of the rows; `book.ts` reads the same with one statement. */
export function stateFor(rows: readonly LedgerEntry[], entry: LedgerEntry): LedgerState {
  const { chargeId, kind } = entry;
  const ofCharge = rows.filter((row) => row.chargeId === chargeId);
  const charged = ofCharge.filter((row) => OF_CHARGE.includes(row.kind));
  const sameKind = ofCharge.filter((row) => row.kind === kind);
  const absorbed = rows.filter((row) => row.kind === 'absorbed');
  return {
    leftMinor: toMinor(sumOf(rows, 'mediaMinor')),
    absorbedMinor: toMinor(sumOf(absorbed, 'mediaMinor')),
    currency: rows.find(isMoney)?.currency ?? null,
    rest: chargeId === null ? null : eachPart((part) => toMinor(sumOf(charged, part))),
    taken: chargeId === null ? null : eachPart((part) => toMinor(-sumOf(sameKind, part))),
    known: rows.some((row) => row.sourceKey === entry.sourceKey),
  };
}

/** Safe integers with the signs of the kind (`LedgerEntry`), and a day written as one. */
function isWellFormed(entry: LedgerEntry): boolean {
  // PostgreSQL would take `today` too, and book it on the day the statement runs.
  if (entry.day !== null && !DAY.test(entry.day)) return false;
  const amounts = PARTS.map((part) => entry[part]);
  if (!amounts.every(Number.isSafeInteger)) return false;
  const noneBelow = amounts.every((amount) => amount >= 0);
  const noneAbove = amounts.every((amount) => amount <= 0);
  const mediaOnly = entry.feeMinor === 0 && entry.taxMinor === 0;
  switch (entry.kind) {
    case 'received':
      return noneBelow;
    case 'refunded':
    case 'disputed':
      return entry.chargeId !== null && (noneBelow || noneAbove);
    case 'spent':
      return mediaOnly && noneAbove;
    case 'shared':
      return mediaOnly && noneAbove && entry.chargeId === null && entry.accountId === null;
    case 'corrected':
    case 'adjusted':
      return mediaOnly;
    default:
      // `absorbed` follows from another row; nobody books it by itself.
      return false;
  }
}

/** What we carry (above 0) or take back (below 0) because of an entry. */
function absorbedBy(state: LedgerState, { kind, mediaMinor }: LedgerEntry): number {
  if (kind === 'received' || kind === 'adjusted') return 0;
  if (mediaMinor > 0) return 0 - Math.min(state.absorbedMinor, mediaMinor);
  return Math.max(0, 0 - (state.leftMinor + mediaMinor));
}

/**
 * The rows to write: the entry, then its `absorbed` row if there is one. A key that exists writes
 * nothing and is no error, whatever else is true of the entry. Throws `LedgerError`.
 */
export function planBooking(state: LedgerState, given: LedgerEntry): LedgerEntry[] {
  if (state.known) return [];
  refuseIf(!isWellFormed(given), 'bad_entry');
  // `+ 0` makes 0 of -0.
  const entry: LedgerEntry = { ...given, ...eachPart((part) => given[part] + 0) };
  refuseIf(state.currency !== null && state.currency !== entry.currency, 'currency');
  if (entry.kind === 'refunded' || entry.kind === 'disputed') {
    const { rest, taken } = state;
    const tooMuch = PARTS.some(
      (part) => -entry[part] > (rest?.[part] ?? 0) || entry[part] > (taken?.[part] ?? 0),
    );
    refuseIf(tooMuch, 'over_rest');
  }
  const absorbed = absorbedBy(state, entry);
  // The two of the entry first: they have opposite signs, so that sum is always exact.
  const left = state.leftMinor + (entry.mediaMinor + absorbed);
  refuseIf(left < 0, 'below_zero');
  // Past the safe integers the ledger could not be read exactly any more.
  refuseIf(!Number.isSafeInteger(left), 'bad_entry');
  refuseIf(!Number.isSafeInteger(state.absorbedMinor + absorbed), 'bad_entry');
  if (absorbed === 0) return [entry];
  const cause: LedgerEntry = {
    ...entry,
    sourceKey: `absorbed:${entry.sourceKey}`,
    kind: 'absorbed',
    mediaMinor: absorbed,
    feeMinor: 0,
    taxMinor: 0,
    note: null,
  };
  return [entry, cause];
}

/**
 * The entry of a day's settled total: the first is `spent`, also with 0, so that the day is
 * remembered; a later one is `corrected` with the difference only, and null when there is none.
 */
export function planSpend(state: SpendState, input: SpendInput): LedgerEntry | null {
  const { accountId, day, spendMinor, currency } = input;
  refuseIf(!Number.isSafeInteger(spendMinor) || spendMinor < 0 || !DAY.test(day), 'bad_entry');
  refuseIf(state.currency !== null && state.currency !== currency, 'currency');
  if (state.rows > 0 && spendMinor === state.bookedMinor) return null;
  return {
    sourceKey: `spent:${accountId}:${day}:${state.rows + 1}`,
    kind: state.rows === 0 ? 'spent' : 'corrected',
    mediaMinor: state.bookedMinor - spendMinor,
    feeMinor: 0,
    taxMinor: 0,
    currency,
    accountId,
    day,
    chargeId: null,
    note: null,
  };
}
