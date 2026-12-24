// The split of the budget over the tenant's accounts (Q41.1131): `ads_limits` has a row per account,
// and what they allow together is never more than `budgetTotal` leaves free. A missing row is no
// limit, so nothing may spend. Every change of a limit keeps the highest one of the month (Q41.1137).
import { type TenantWriteTx, ValidationError } from '@erp/db';
import { localDayOf, monthOf } from '../core/clock.ts';
import { type Amount, amountOf, checkedMinor, mostFor, type Rates, sumUp } from './money.ts';
import { type BudgetRow, budgetRow, budgetTotal } from './share.ts';

export type LimitSetBy = 'tenant' | 'planner' | 'staff';

export interface LimitRow extends Amount {
  peakMonth: string | null;
  peakMinor: number | null;
  /** The limit as it was last set, a part of the budget row's `baseMinor`; null: never set. */
  baseMinor: number | null;
}

/** A limit that was changed; `beforeMinor` null: the account had none. */
export interface LimitChange {
  accountId: string;
  beforeMinor: number | null;
  amountMinor: number;
}

/**
 * The highest limit that `month`, the present month in the account's own zone, has had. The columns
 * alone do not say it: they are of the month of the last change, and a month without a change has run
 * with the limit as it is. Nobody else reads the two columns.
 */
export function peakOf(
  row: Pick<LimitRow, 'amountMinor' | 'peakMonth' | 'peakMinor'>,
  month: string,
): number {
  return row.peakMonth === month && row.peakMinor !== null ? row.peakMinor : row.amountMinor;
}

interface Account {
  id: string;
  currency: string;
  timeZone: string;
  closed: boolean;
  limit: LimitRow | null;
}

/** The tenant's accounts by id, each with its limit; the rows of `ads_limits` are locked. */
async function lockedAccounts(tx: TenantWriteTx): Promise<Account[]> {
  const limits = await tx.query<{
    scope: string;
    minor: string;
    currency: string;
    peakMonth: string | null;
    peakMinor: string | null;
    base: string | null;
  }>(
    `select scope_id as scope, amount_minor::text as minor, currency,
            peak_month as "peakMonth", peak_minor::text as "peakMinor",
            base_minor::text as base
       from tenant.ads_limits where tenant_id = $1::uuid order by scope_id for update`,
    [tx.tenantId],
  );
  const byScope = new Map(
    limits.map((l) => [
      l.scope,
      {
        amountMinor: checkedMinor(Number(l.minor), 'a stored limit'),
        currency: l.currency,
        peakMonth: l.peakMonth,
        peakMinor: amountOf(l.peakMinor, l.currency)?.amountMinor ?? null,
        baseMinor: amountOf(l.base, l.currency)?.amountMinor ?? null,
      },
    ]),
  );
  const accounts = await tx.query<Omit<Account, 'limit'>>(
    `select id, currency, time_zone as "timeZone", status = 'closed' as closed
       from tenant.ads_accounts where tenant_id = $1::uuid order by id`,
    [tx.tenantId],
  );
  return accounts.map((a) => ({ ...a, limit: byScope.get(a.id) ?? null }));
}

/** Writes one limit; `setBy` null keeps who set it (the tenant, whose budget it is, for a new row). */
async function writeLimit(
  tx: TenantWriteTx,
  account: Account,
  { amountMinor, setBy, now }: { amountMinor: number; setBy: LimitSetBy | null; now: string },
): Promise<LimitChange> {
  const month = monthOf(localDayOf(now, account.timeZone));
  const peak = Math.max(account.limit === null ? 0 : peakOf(account.limit, month), amountMinor);
  await tx.query(
    `insert into tenant.ads_limits as l
       (tenant_id, scope_id, amount_minor, currency, set_by, set_at, peak_month, peak_minor)
     values ($1::uuid, $2::uuid, $3::bigint, $4, coalesce($5::text, 'tenant'), $6::timestamptz, $7,
             $8::bigint)
     on conflict (tenant_id, scope_id) do update
       set amount_minor = excluded.amount_minor, currency = excluded.currency,
           set_by = coalesce($5::text, l.set_by), set_at = excluded.set_at,
           peak_month = excluded.peak_month, peak_minor = excluded.peak_minor, updated_at = now()`,
    [tx.tenantId, account.id, amountMinor, account.currency, setBy, now, month, peak],
  );
  return { accountId: account.id, beforeMinor: account.limit?.amountMinor ?? null, amountMinor };
}

/** Writes the total of the split and, unless null, the one the bases of the accounts are parts of. */
async function writeSplit(
  tx: TenantWriteTx,
  { totalMinor, baseMinor }: { totalMinor: number; baseMinor: number | null },
): Promise<void> {
  await tx.query(
    `update tenant.ads_limits
        set split_minor = $2::bigint, base_minor = coalesce($3::bigint, base_minor),
            updated_at = now()
      where tenant_id = $1::uuid and scope_id = $1::uuid`,
    [tx.tenantId, totalMinor, baseMinor],
  );
}

/** Writes the base of one account, or with null: every account's limit, as it is now, is its base. */
async function writeBase(
  tx: TenantWriteTx,
  one: { accountId: string; baseMinor: number } | null,
): Promise<void> {
  await tx.query(
    `update tenant.ads_limits
        set base_minor = coalesce($3::bigint, amount_minor), updated_at = now()
      where tenant_id = $1::uuid and scope_id <> $1::uuid
        and ($2::uuid is null or scope_id = $2::uuid)`,
    [tx.tenantId, one?.accountId ?? null, one?.baseMinor ?? null],
  );
}

const refuse = (code: string, path = 'limits'): never => {
  throw new ValidationError([{ path, code }]);
};

/**
 * Sets the limits of the named accounts, each in the account's currency; the others keep theirs. It
 * throws a `ValidationError` and has written nothing: `not_found` for an account that is not this
 * tenant's, `account_closed`, `no_rate` when a limit above 0 cannot be converted, and `over_budget`
 * when the limits of all open accounts, each rounded up, come to more than `freeMinor` of
 * `budgetTotal`, which is 0 without a budget in force.
 *
 * The caller holds the tenant's lock (`lockSettings`) and the months, from which `rates` come
 * (`limitRates`), and nothing that comes after the months.
 */
export async function setAccountLimits(
  tx: TenantWriteTx,
  input: {
    limits: readonly { accountId: string; amountMinor: number }[];
    setBy: LimitSetBy;
    now: string;
    rates: Rates;
  },
): Promise<LimitChange[]> {
  const { limits, setBy, now, rates } = input;
  const wanted = new Map<string, number>();
  for (const [at, { accountId, amountMinor }] of limits.entries()) {
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
      refuse('invalid_value', `limits.${at}.amountMinor`);
    }
    if (wanted.has(accountId)) refuse('duplicate', `limits.${at}.accountId`);
    wanted.set(accountId, amountMinor);
  }
  const { freeMinor, currency } = await budgetTotal(tx, { now, rates });
  const accounts = await lockedAccounts(tx);
  const named = limits.map(({ accountId }, at) => {
    const account = accounts.find((a) => a.id === accountId);
    if (account === undefined) return refuse('not_found', `limits.${at}.accountId`);
    if (account.closed) return refuse('account_closed', `limits.${at}.accountId`);
    return account;
  });
  const after = accounts
    .filter((a) => !a.closed)
    .map((a) => {
      const amountMinor = wanted.get(a.id);
      if (amountMinor !== undefined) return { amountMinor, currency: a.currency };
      return a.limit ?? { amountMinor: 0, currency: a.currency };
    });
  if (currency === null) {
    if (after.some((a) => a.amountMinor > 0)) refuse('over_budget');
  } else {
    const sum = sumUp(after, currency, rates);
    if (sum === null) refuse('no_rate');
    else if (sum > BigInt(freeMinor)) refuse('over_budget');
  }
  const changes: LimitChange[] = [];
  for (const account of named) {
    const amountMinor = wanted.get(account.id) as number;
    changes.push(await writeLimit(tx, account, { amountMinor, setBy, now }));
  }
  if (currency !== null) {
    // From here on every share is what it is after this split.
    await writeBase(tx, null);
    await writeSplit(tx, { totalMinor: freeMinor, baseMinor: freeMinor });
  }
  return changes;
}

/**
 * The parts `bases` of `from` as parts of `to`, rounded down. Each is rounded up when it is converted,
 * and a rate can have risen since the split, so the sum could still pass `to`: then all are made
 * smaller by the same part until it does not.
 */
function sharesOf(
  bases: readonly Amount[],
  { from, to, currency, rates }: { from: number; to: number; currency: string; rates: Rates },
): number[] {
  // A limit without a rate cannot be added. It falls like the others, and the guard spends nothing on it.
  const known = bases.map((b) => b.amountMinor > 0 && (rates[b.currency] ?? null) !== null);
  let target = BigInt(to);
  for (;;) {
    const next = bases.map((b) => Number((BigInt(b.amountMinor) * target) / BigInt(from)));
    const sum = sumUp(
      next.flatMap((amountMinor, at) =>
        known[at] ? [{ amountMinor, currency: (bases[at] as Amount).currency }] : [],
      ),
      currency,
      rates,
    ) as bigint;
    if (sum <= BigInt(to)) return next;
    // Smaller at every turn, because `to` is less than `sum`.
    target = (target * BigInt(to)) / sum;
  }
}

interface Rescaled {
  /** The new limit of each open account, in their order. */
  limits: number[];
  /** Only for an only account, which now has all: its new base and the total that is a part of. */
  base: { minor: number; ofMinor: number } | null;
}

/** The limits of the open accounts for a total of `toMinor`, or null: they stay as they are. */
function rescaled(
  open: readonly Account[],
  { budget, toMinor, rates }: { budget: BudgetRow; toMinor: number; rates: Rates },
): Rescaled | null {
  const from = budget.baseMinor ?? 0;
  const { currency } = budget;
  const has = (code: string) => (rates[code] ?? null) !== null;
  const bases = open.map((a) => ({
    amountMinor: a.limit?.baseMinor ?? 0,
    currency: a.currency,
  }));
  const only = open.length === 1 ? open[0] : undefined;
  const needed = only ? [only.currency] : bases.flatMap((b) => (b.amountMinor ? b.currency : []));
  // Nothing is raised on a rate nobody knows; the next call, with a rate, still sees the old total.
  const known = needed.every(has);
  if (toMinor > (budget.splitMinor ?? 0) && !known) return null;
  const rate = only && rates[only.currency];
  if (only && rate) {
    const all = (total: number) => mostFor(total, only.currency, currency, rate);
    // The base is of the larger total, because a small one would round it too much.
    const ofMinor = Math.max(toMinor, from);
    return { limits: [all(toMinor)], base: { minor: all(ofMinor), ofMinor } };
  }
  if (from === 0) return null;
  const limits = sharesOf(bases, { from, to: toMinor, currency, rates });
  if (known) return { limits, base: null };
  // A rate that had risen has made them smaller than their shares: that is not taken back unseen.
  const capped = limits.map((next, at) => Math.min(next, open[at]?.limit?.amountMinor ?? 0));
  return { limits: capped, base: null };
}

/**
 * Splits the limits again after the total has changed to `toMinor` (`freeMinor` of `budgetTotal`):
 * every account keeps the share it was last given, rounded down once however often the total has
 * changed since, and an only account gets all. Nothing is written when the total is 0, because the
 * guard's total lets nothing be spent meanwhile; when it is the total of the last split, unless an only
 * account has come since; without a budget in force; when no limit was ever set and there are several
 * accounts; and when it would raise a limit whose currency has no rate.
 *
 * The caller holds the tenant's lock (`lockSettings`) and the months, from which `rates` come
 * (`limitRates`), and no account, change or object.
 */
export async function rescaleLimits(
  tx: TenantWriteTx,
  { toMinor, now, rates }: { toMinor: number; now: string; rates: Rates },
): Promise<LimitChange[]> {
  if (checkedMinor(toMinor, 'the total') === 0) return [];
  const budget = await budgetRow(tx);
  if (budget === null) return [];
  if (rates[budget.currency] !== '1') {
    throw new Error(`rescaleLimits: the rates are not to ${budget.currency}`);
  }
  const open = (await lockedAccounts(tx)).filter((a) => !a.closed);
  // An only account that nobody ever split: it came after the others were closed (`openLimit`).
  const isNewAndOnly = open.length === 1 && (open[0]?.limit?.baseMinor ?? null) === null;
  if (budget.splitMinor === toMinor && !isNewAndOnly) return [];
  const next = rescaled(open, { budget, toMinor, rates });
  if (next === null || open.length === 0) return [];
  const changes: LimitChange[] = [];
  for (const [at, account] of open.entries()) {
    const amountMinor = next.limits[at] as number;
    if (amountMinor === (account.limit?.amountMinor ?? 0)) continue;
    changes.push(await writeLimit(tx, account, { amountMinor, setBy: null, now }));
  }
  const { base } = next;
  if (base) await writeBase(tx, { accountId: (open[0] as Account).id, baseMinor: base.minor });
  await writeSplit(tx, { totalMinor: toMinor, baseMinor: base?.ofMinor ?? null });
  return changes;
}

/**
 * Gives a new account its row with a limit of 0, until somebody splits; an account that has one keeps
 * it. Where it is the tenant's only account, `rescaleLimits` gives it all.
 *
 * The caller holds the tenant's lock (`lockSettings`) and has just written the account.
 */
export async function openLimit(
  tx: TenantWriteTx,
  { accountId, setBy, now }: { accountId: string; setBy: LimitSetBy; now: string },
): Promise<void> {
  const [account] = await tx.query<{ currency: string }>(
    'select currency from tenant.ads_accounts where tenant_id = $1::uuid and id = $2::uuid',
    [tx.tenantId, accountId],
  );
  if (account === undefined) return refuse('not_found', 'accountId');
  await tx.query(
    `insert into tenant.ads_limits (tenant_id, scope_id, amount_minor, currency, set_by, set_at)
     values ($1::uuid, $2::uuid, 0, $3, $4, $5::timestamptz)
     on conflict (tenant_id, scope_id) do nothing`,
    [tx.tenantId, accountId, account.currency, setBy, now],
  );
}
