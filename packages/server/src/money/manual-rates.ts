// Manual exchange rates of a tenant (design part 14, 4.2 "Manual rates", D8): an admin enters one
// rate per rate type, pair and day; T14ES07's rate source reads them. `setRate` upserts one row of
// `tenant.exchange_rates`, `removeRate` deletes one, each in one `commitChange` on the caller's
// tenant handle with object `{ kind: 'exchange_rate', id: '<rateType>:<base>:<quote>:<day>' }`.
// `listRates` pages through the rows, newest day first, with a keyset cursor the server decodes and
// re-validates: the cursor holds a position only, every filter comes from the call, so a cursor
// never widens a query nor carries another query's or tenant's filter. Rates are strings end to
// end: written normalized as `numeric`, read as `trim_scale(rate)::text`, never a JavaScript number.
// A key the tenant has no row for (another tenant's key too) is the same `NOT_FOUND`.
import { commitChange, type TenantReadTx, ValidationError, type ValidationIssue } from '@erp/db';
import { isCurrency, isRate, normalizeRate } from '@erp/money';
import type { MoneyCallContext } from './entities.ts';

/** One manual rate as the API answers it (`ManualRate`, design 4.3). */
export type ManualRate = {
  rateType: string;
  base: string;
  quote: string;
  day: string;
  rate: string;
  note: string;
  createdBy: string | null;
  updatedAt: string;
};

/** The key of one manual rate; `rateType` defaults to `spot`. */
export interface RateKey {
  rateType?: string;
  base: string;
  quote: string;
  day: string;
}
export interface RateInput extends RateKey {
  rate: string;
  note?: string;
}
export interface RateFilter {
  rateType?: string;
  base?: string;
  quote?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

/** A key the tenant holds no row for: unknown or another tenant's, alike. */
export class MoneyRateNotFound extends Error {
  readonly code = 'NOT_FOUND';
  constructor() {
    super('exchange rate not found');
    this.name = 'MoneyRateNotFound';
  }
}

export const DEFAULT_RATE_TYPE = 'spot';
export const RATES_LIMIT_DEFAULT = 50;
export const RATES_LIMIT_MAX = 200;
const NOTE_MAX = 200;
const FIRST_DAY = '1990-01-01';
const LAST_DAY = '2100-12-31';
const RATE_TYPE_FORM = /^[a-z][a-z0-9_]{0,19}$/;
const DAY_FORM = /^\d{4}-\d{2}-\d{2}$/;

// ---------- rules ----------

/** A real calendar day `YYYY-MM-DD` between 1990-01-01 and 2100-12-31 (checked with `Date` in UTC). */
export function isRateDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY_FORM.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) return false;
  return value >= FIRST_DAY && value <= LAST_DAY;
}
const isRateType = (value: unknown): value is string =>
  typeof value === 'string' && RATE_TYPE_FORM.test(value);
const isCode = (value: unknown): value is string => typeof value === 'string' && isCurrency(value);

/** Text PostgreSQL does not store as given (a NUL, half of a surrogate pair). */
const unstorable = (value: string): boolean => value.includes('\u0000') || /\p{Cs}/u.test(value);

interface Key {
  rateType: string;
  base: string;
  quote: string;
  day: string;
}

/** The key in stored form, or the issues of its members. */
function checkedKey(input: RateKey, issues: ValidationIssue[]): Key {
  const rateType = input.rateType ?? DEFAULT_RATE_TYPE;
  if (!isRateType(rateType)) issues.push({ path: 'rateType', code: 'invalid_rate_type' });
  if (!isCode(input.base)) issues.push({ path: 'base', code: 'unknown_currency' });
  if (!isCode(input.quote)) issues.push({ path: 'quote', code: 'unknown_currency' });
  else if (input.quote === input.base) issues.push({ path: 'quote', code: 'same_currency' });
  if (!isRateDay(input.day)) issues.push({ path: 'day', code: 'invalid_day' });
  return { rateType, base: input.base, quote: input.quote, day: input.day };
}

function refuse(issues: ValidationIssue[]): void {
  if (issues.length > 0) throw new ValidationError(issues);
}

const objectId = (k: Key): string => `${k.rateType}:${k.base}:${k.quote}:${k.day}`;
const keyOf = (k: Key): Key => ({ rateType: k.rateType, base: k.base, quote: k.quote, day: k.day });

// ---------- reads ----------

/** The columns of a row in the shape of `ManualRate`; the rate as trimmed text. */
const RATE_COLUMNS = `rate_type as "rateType", base, quote, day::text as day,
  trim_scale(rate)::text as rate, note, created_by::text as "createdBy",
  to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "updatedAt"`;

type SqlRunner = Pick<TenantReadTx, 'query' | 'tenantId'>;

async function rowOf(tx: SqlRunner, k: Key, lock: boolean): Promise<ManualRate | null> {
  const rows = await tx.query<ManualRate>(
    `select ${RATE_COLUMNS} from tenant.exchange_rates
      where tenant_id = $1::uuid and rate_type = $2 and base = $3 and quote = $4
        and day = $5::date${lock ? ' for update' : ''}`,
    [tx.tenantId, k.rateType, k.base, k.quote, k.day],
  );
  return rows[0] ?? null;
}

/** The position after a row, as URL-safe base64 of JSON; holds no filter. */
interface Position {
  day: string;
  base: string;
  quote: string;
  rateType: string;
}
export const encodeRateCursor = (p: Position): string =>
  Buffer.from(JSON.stringify([p.day, p.base, p.quote, p.rateType]), 'utf8').toString('base64url');

/** The position a cursor names, re-validated member by member; anything else is refused. */
function decodeRateCursor(cursor: unknown): Position {
  const refused = new ValidationError([{ path: 'cursor', code: 'invalid_cursor' }]);
  if (typeof cursor !== 'string' || cursor.length > 200 || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    throw refused;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw refused;
  }
  if (!Array.isArray(parsed) || parsed.length !== 4) throw refused;
  const [day, base, quote, rateType] = parsed as unknown[];
  if (!isRateDay(day) || !isCode(base) || !isCode(quote) || !isRateType(rateType)) throw refused;
  const position = { day, base, quote, rateType };
  // Only the exact text the server writes is read (no padding, no ignored trailing bits).
  if (encodeRateCursor(position) !== cursor) throw refused;
  return position;
}

/**
 * `money.rates.list`: the tenant's manual rates matching the filter, newest day first, then
 * `base`, `quote` and rate type; `limit` 1 to 200 (default 50); `nextCursor` null on the last page.
 */
export async function listRates(
  ctx: MoneyCallContext,
  filter: RateFilter = {},
): Promise<{ rates: ManualRate[]; nextCursor: string | null }> {
  const issues: ValidationIssue[] = [];
  if (filter.rateType !== undefined && !isRateType(filter.rateType)) {
    issues.push({ path: 'rateType', code: 'invalid_rate_type' });
  }
  for (const key of ['base', 'quote'] as const) {
    if (filter[key] !== undefined && !isCode(filter[key])) {
      issues.push({ path: key, code: 'unknown_currency' });
    }
  }
  for (const key of ['from', 'to'] as const) {
    if (filter[key] !== undefined && !isRateDay(filter[key])) {
      issues.push({ path: key, code: 'invalid_day' });
    }
  }
  const limit = filter.limit ?? RATES_LIMIT_DEFAULT;
  if (!Number.isInteger(limit) || limit < 1 || limit > RATES_LIMIT_MAX) {
    issues.push({ path: 'limit', code: 'invalid_value' });
  }
  refuse(issues);
  const position = filter.cursor === undefined ? null : decodeRateCursor(filter.cursor);

  const rows = await ctx.db.read(async (tx) => {
    const where = ['tenant_id = $1::uuid'];
    const params: unknown[] = [tx.tenantId];
    const add = (sql: string, value: unknown): void => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (filter.rateType !== undefined) add('rate_type = ?', filter.rateType);
    if (filter.base !== undefined) add('base = ?', filter.base);
    if (filter.quote !== undefined) add('quote = ?', filter.quote);
    if (filter.from !== undefined) add('day >= ?::date', filter.from);
    if (filter.to !== undefined) add('day <= ?::date', filter.to);
    if (position) {
      params.push(position.day, position.base, position.quote, position.rateType);
      const n = params.length;
      where.push(
        `(day < $${n - 3}::date or (day = $${n - 3}::date and
          (base collate "C", quote collate "C", rate_type collate "C")
            > ($${n - 2} collate "C", $${n - 1} collate "C", $${n} collate "C")))`,
      );
    }
    params.push(limit + 1);
    return tx.query<ManualRate>(
      `select ${RATE_COLUMNS} from tenant.exchange_rates
        where ${where.join(' and ')}
        order by day desc, base collate "C", quote collate "C", rate_type collate "C"
        limit $${params.length}`,
      params,
    );
  });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor = rows.length > limit && last ? encodeRateCursor(last) : null;
  return { rates: page, nextCursor };
}

// ---------- changes ----------

/**
 * `money.rate.set`: inserts the row of the key, or updates its `rate`, `note` and `updated_at`.
 * `created_by` is the caller on insert and kept on update. A `note` that is not sent keeps the
 * stored one ('' on insert); '' clears it. Answers the stored row.
 */
export async function setRate(ctx: MoneyCallContext, input: RateInput): Promise<ManualRate> {
  const issues: ValidationIssue[] = [];
  const key = checkedKey(input, issues);
  if (!isRate(input.rate)) issues.push({ path: 'rate', code: 'invalid_rate' });
  /** `null`: not sent. */
  let note: string | null = null;
  if (input.note !== undefined) {
    if (typeof input.note !== 'string' || unstorable(input.note)) {
      issues.push({ path: 'note', code: 'invalid_value' });
    } else if ([...input.note.trim()].length > NOTE_MAX) {
      issues.push({ path: 'note', code: 'too_long' });
    } else note = input.note.trim();
  }
  refuse(issues);
  const rate = normalizeRate(input.rate);
  let before: ManualRate | null = null;
  return commitChange<ManualRate>(ctx.db, {
    actor: ctx.actor,
    action: 'money.rate.set',
    object: { kind: 'exchange_rate', id: objectId(key) },
    authorize: async () => {},
    validate: async (tx) => {
      // A rate that is not there yet has no row to lock: of two people who make it at once, the
      // second must read the first one's row, or its audit row says that there was none before.
      await tx.query(
        `select pg_advisory_xact_lock(
           hashtextextended('tenant.exchange_rates:' || $1::text || ':' || $2::text, 0))`,
        [tx.tenantId, objectId(key)],
      );
      before = await rowOf(tx, key, true);
    },
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.exchange_rates
           (tenant_id, rate_type, base, quote, day, rate, note, created_by)
         values ($1::uuid, $2, $3, $4, $5::date, $6::numeric, coalesce($7::text, ''), $8::uuid)
         on conflict (tenant_id, rate_type, base, quote, day)
         do update set rate = excluded.rate, note = coalesce($7::text, exchange_rates.note),
           updated_at = now()`,
        [
          tx.tenantId,
          key.rateType,
          key.base,
          key.quote,
          key.day,
          rate,
          note,
          ctx.actor.userId ?? null,
        ],
      );
      const after = await rowOf(tx, key, false);
      if (!after) throw new Error(`exchange rate ${objectId(key)} was not written`);
      return after;
    },
    audit: (after) => {
      const old = before as ManualRate | null;
      return {
        changes: {
          rate: [old?.rate ?? null, after.rate],
          note: [old?.note ?? null, after.note],
        },
      };
    },
    events: () => [{ topic: 'money.rate.set', payload: { ...keyOf(key) } }],
  });
}

/** `money.rate.remove`: deletes the row of the key; `NOT_FOUND` when the tenant has none. */
export async function removeRate(ctx: MoneyCallContext, input: RateKey): Promise<Key> {
  const issues: ValidationIssue[] = [];
  const key = checkedKey(input, issues);
  refuse(issues);
  let before: ManualRate | null = null;
  await commitChange<ManualRate>(ctx.db, {
    actor: ctx.actor,
    action: 'money.rate.remove',
    object: { kind: 'exchange_rate', id: objectId(key) },
    authorize: async () => {},
    validate: async (tx) => {
      before = await rowOf(tx, key, true);
      if (!before) throw new MoneyRateNotFound();
    },
    apply: async (tx) => {
      await tx.query(
        `delete from tenant.exchange_rates
          where tenant_id = $1::uuid and rate_type = $2 and base = $3 and quote = $4
            and day = $5::date`,
        [tx.tenantId, key.rateType, key.base, key.quote, key.day],
      );
      return before as ManualRate;
    },
    audit: (old) => ({ changes: { rate: [old.rate, null], note: [old.note, null] } }),
    events: () => [{ topic: 'money.rate.removed', payload: { ...keyOf(key) } }],
  });
  return keyOf(key);
}
