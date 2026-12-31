/**
 * Booking in the database (track TADY, Q41.504, contract section 4): rows of `tenant.ads_funds`,
 * written inside the caller's `commitChange`. Every booking first locks the tenant's one row of
 * `tenant.ads_funding`, so the bookings of a tenant run one after the other and those of two
 * tenants never wait for each other. Lock order: `ads_settings`, `ads_months` (both of the ad
 * spend track), then `ads_funding`; this track takes only the last one.
 */
import type { SqlRunner, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { MARKERS, planBooking, toMinor } from './ledger.ts';
import {
  type LedgerEntry,
  LedgerError,
  type LedgerState,
  type LedgerView,
  type Parts,
} from './types.ts';

/** The funding state of a tenant, one row of `tenant.ads_funding`. */
export interface FundingRow {
  budgetMinor: number | null;
  wantedMinor: number | null;
  currency: string | null;
  /** Takes over when the month `nextFrom` (`YYYY-MM`) begins; both null or both set. */
  nextBudgetMinor: number | null;
  nextFrom: string | null;
  renew: boolean;
  refundAfter: Date | null;
  stoppedAt: Date | null;
  feeBpOverride: number | null;
  agreedAt: Date | null;
  agreedBy: string | null;
  agreedFeeBp: number | null;
  agreedBudgetMinor: number | null;
}

export type Reader = SqlRunner & { readonly tenantId: string };

/** The members of a row and, for each, its column and the type it is written as. */
export type Columns<T> = Readonly<Record<keyof T, readonly [column: string, type: string]>>;

const FUNDING_COLUMNS: Columns<FundingRow> = {
  budgetMinor: ['budget_minor', 'bigint'],
  wantedMinor: ['wanted_minor', 'bigint'],
  currency: ['currency', 'text'],
  nextBudgetMinor: ['next_budget_minor', 'bigint'],
  nextFrom: ['next_from', 'text'],
  renew: ['renew', 'boolean'],
  refundAfter: ['refund_after', 'timestamptz'],
  stoppedAt: ['stopped_at', 'timestamptz'],
  feeBpOverride: ['fee_bp_override', 'int'],
  agreedAt: ['agreed_at', 'timestamptz'],
  agreedBy: ['agreed_by', 'uuid'],
  agreedFeeBp: ['agreed_fee_bp', 'int'],
  agreedBudgetMinor: ['agreed_budget_minor', 'bigint'],
};

const membersOf = <T>(columns: Columns<T>) => Object.keys(columns) as (keyof T & string)[];

/** The select list that answers the row `readRow` takes. */
export const selectOf = <T>(columns: Columns<T>): string =>
  membersOf(columns)
    .map((member) => `${columns[member][0]} as "${member}"`)
    .join(', ');

const FUNDING = `select ${selectOf(FUNDING_COLUMNS)}
  from tenant.ads_funding where tenant_id = $1::uuid`;
const MAKE_FUNDING = `insert into tenant.ads_funding (tenant_id) values ($1::uuid)
  on conflict (tenant_id) do nothing`;

/** The sum of a part over the rows `where` keeps. */
const sum = (part: string, where = 'true') =>
  `coalesce(sum(${part}_minor) filter (where ${where}), 0)`;
const PARTS = ['media', 'fee', 'tax'] as const;
const IS_MONEY = `split_part(source_key, ':', 1) not in (${MARKERS.map((m) => `'${m}'`).join(', ')})`;
const OF_CHARGE = `charge_id = $3::uuid and kind in ('received', 'refunded', 'disputed')`;
const SAME_KIND = 'charge_id = $3::uuid and kind = $4';
// `stateFor` of ledger.ts over all rows of the tenant, in one statement.
const STATE = `select ${sum('media')} as "left",
    ${sum('media', `kind = 'absorbed'`)} as "absorbed",
    min(currency) filter (where ${IS_MONEY}) as "currency",
    coalesce(bool_or(source_key = $2), false) as "known",
    ${PARTS.map((part) => `${sum(part, OF_CHARGE)} as "rest_${part}"`).join(', ')},
    ${PARTS.map((part) => `-${sum(part, SAME_KIND)} as "taken_${part}"`).join(', ')}
  from tenant.ads_funds where tenant_id = $1::uuid`;
// `ledgerView` of ledger.ts, in one statement.
const VIEW = `select ${sum('media', `kind not in ('spent', 'corrected')`)} as "received",
    -${sum('media', `kind in ('spent', 'corrected')`)} as "spent",
    ${sum('media')} as "left",
    ${sum('media', `kind = 'absorbed'`)} as "absorbed",
    ${sum('fee')} as "fee", ${sum('tax')} as "tax",
    min(currency) filter (where ${IS_MONEY}) as "currency",
    count(distinct currency) filter (where ${IS_MONEY})::int as "currencies"
  from tenant.ads_funds where tenant_id = $1::uuid`;
const INSERT = `insert into tenant.ads_funds
  (tenant_id, id, source_key, kind, media_minor, fee_minor, tax_minor, currency, account_id, day,
   charge_id, note)
  values ($1::uuid, $2::uuid, $3, $4, $5::bigint, $6::bigint, $7::bigint, $8, $9, $10::date,
   $11::uuid, $12)`;

/**
 * An amount as the driver gives it: `bigint` and `numeric` arrive as text. One that is no safe
 * integer is refused (`bad_entry`), never rounded.
 */
export function readMinor(value: unknown): number {
  if (typeof value !== 'string') throw new TypeError('advertising funds: an amount is no text');
  return toMinor(BigInt(value));
}

/** A row as `selectOf` asked for it, its amounts as numbers. */
export function readRow<T>(columns: Columns<T>, row: Record<string, unknown>): T {
  const values = membersOf(columns).map((member) => {
    const value = row[member];
    const isAmount = columns[member][1] === 'bigint' && value !== null;
    return [member, isAmount ? readMinor(value) : value];
  });
  return Object.fromEntries(values) as T;
}

/**
 * The given members as columns, placeholders (from `$<first>`) and parameters; one left out or
 * `undefined` is none of them. An amount that could not be read again is refused (`bad_entry`).
 */
export function givenOf<T>(columns: Columns<T>, patch: Partial<T>, first: number) {
  const given = membersOf(columns).filter((member) => patch[member] !== undefined);
  return {
    columns: given.map((member) => columns[member][0]),
    holders: given.map((member, i) => `$${first + i}::${columns[member][1]}`),
    values: given.map((member) => {
      const value: unknown = patch[member];
      if (typeof value === 'number' && !Number.isSafeInteger(value)) {
        throw new LedgerError('bad_entry');
      }
      return value instanceof Date ? value.toISOString() : value;
    }),
  };
}

/**
 * Makes the tenant's funding row when it is missing, then locks it `for update` until the
 * transaction ends. Every booking and every charge starts here; what they decide by is read
 * after it, in a statement of its own, so that it sees what the holder before committed.
 */
export async function lockFunding(tx: TenantWriteTx): Promise<FundingRow> {
  await tx.query(MAKE_FUNDING, [tx.tenantId]);
  const [row] = await tx.query(`${FUNDING} for update`, [tx.tenantId]);
  if (!row) throw new Error('advertising funds: the funding row is missing after it was made');
  return readRow(FUNDING_COLUMNS, row);
}

/** The funding state without a lock; null when the tenant never had one. */
export async function readFunding(db: Reader): Promise<FundingRow | null> {
  const [row] = await db.query(FUNDING, [db.tenantId]);
  return row ? readRow(FUNDING_COLUMNS, row) : null;
}

/**
 * Sets the given members of the funding row; one left out or `undefined` stays as it is. Call
 * `lockFunding` first: without a row this throws.
 */
export async function saveFunding(tx: TenantWriteTx, patch: Partial<FundingRow>): Promise<void> {
  const { columns, holders, values } = givenOf(FUNDING_COLUMNS, patch, 2);
  if (columns.length === 0) return;
  const sets = columns.map((column, i) => `${column} = ${holders[i]}`);
  const saved = await tx.query(
    `update tenant.ads_funding set ${sets.join(', ')}, updated_at = now()
      where tenant_id = $1::uuid returning 1 as saved`,
    [tx.tenantId, ...values],
  );
  if (saved.length === 0) throw new Error('advertising funds: saveFunding needs lockFunding first');
}

/** `stateFor` over the rows of the tenant, read by the database. Call it under the lock. */
export async function readState(tx: TenantWriteTx, entry: LedgerEntry): Promise<LedgerState> {
  const { sourceKey, chargeId, kind } = entry;
  const [row] = await tx.query(STATE, [tx.tenantId, sourceKey, chargeId, kind]);
  if (!row) throw new Error('advertising funds: the state of the ledger is missing');
  const parts = (of: 'rest' | 'taken'): Parts | null =>
    chargeId === null
      ? null
      : {
          mediaMinor: readMinor(row[`${of}_media`]),
          feeMinor: readMinor(row[`${of}_fee`]),
          taxMinor: readMinor(row[`${of}_tax`]),
        };
  return {
    leftMinor: readMinor(row.left),
    absorbedMinor: readMinor(row.absorbed),
    currency: row.currency as string | null,
    rest: parts('rest'),
    taken: parts('taken'),
    known: row.known === true,
  };
}

/**
 * Books one entry: locks, reads the state, writes what `planBooking` answers (the entry, then its
 * `absorbed` row). Answers the rows written; [] when the source key exists. Throws `LedgerError`
 * before anything is written.
 */
export async function bookEntry(tx: TenantWriteTx, entry: LedgerEntry): Promise<LedgerEntry[]> {
  await lockFunding(tx);
  const rows = planBooking(await readState(tx, entry), entry);
  for (const row of rows) {
    await tx.query(INSERT, [
      tx.tenantId,
      newId(),
      row.sourceKey,
      row.kind,
      row.mediaMinor,
      row.feeMinor,
      row.taxMinor,
      row.currency,
      row.accountId,
      row.day,
      row.chargeId,
      row.note,
    ]);
  }
  return rows;
}

/** The totals of the tenant's ledger, as `ledgerView` over its rows. */
export async function ledgerOf(db: Reader): Promise<LedgerView> {
  const [row] = await db.query(VIEW, [db.tenantId]);
  if (!row) throw new Error('advertising funds: the totals of the ledger are missing');
  if (Number(row.currencies) > 1) throw new LedgerError('currency');
  return {
    receivedMinor: readMinor(row.received),
    spentMinor: readMinor(row.spent),
    leftMinor: readMinor(row.left),
    absorbedMinor: readMinor(row.absorbed),
    feeMinor: readMinor(row.fee),
    taxMinor: readMinor(row.tax),
    currency: row.currency as string | null,
  };
}
