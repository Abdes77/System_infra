// What advertising may plan with this month: the budget in force, never more than the ceiling, less
// the share of lead finding (part 39). `budgetTotal` is the one place that reads the share: split,
// budget, the guard's input and `adsNeeds` all take it from here.
import { type Actor, commitChange, platformApi, type TenantDb, type TenantWriteTx } from '@erp/db';
import { adsNow, localDayOf } from '../core/clock.ts';
import { lockSettings } from '../core/settings.ts';
import { budgetShare } from '../share-port.ts';
import { ceilingOf } from './ceiling.ts';
import { readFunds } from './funds.ts';
import { type Amount, amountOf, type Rates } from './money.ts';
import { limitRates, loadRates, shareMonths } from './months.ts';
import { rescaleLimits } from './split.ts';

export interface BudgetRow extends Amount {
  /** The total the accounts' limits were last split from; null: never split. */
  splitMinor: number | null;
  /** The total that the accounts' `baseMinor` are parts of; null: never split. */
  baseMinor: number | null;
}

/** The budget in force, or null. It takes no lock: a caller that decides holds the tenant's. */
export async function budgetRow(tx: TenantWriteTx): Promise<BudgetRow | null> {
  const [row] = await tx.query<{
    minor: string;
    currency: string;
    split: string | null;
    base: string | null;
  }>(
    `select amount_minor::text as minor, currency, split_minor::text as split,
            base_minor::text as base
       from tenant.ads_limits where tenant_id = $1::uuid and scope_id = $1::uuid`,
    [tx.tenantId],
  );
  const budget = row === undefined ? null : amountOf(row.minor, row.currency);
  if (row === undefined || budget === null) return null;
  return {
    ...budget,
    splitMinor: amountOf(row.split, row.currency)?.amountMinor ?? null,
    baseMinor: amountOf(row.base, row.currency)?.amountMinor ?? null,
  };
}

export interface BudgetTotal {
  /** The budget in force; 0 without one. */
  budgetMinor: number;
  /** The ceiling in the budget's currency; 0 without a budget, and without a rate. */
  ceilingMinor: number;
  /** What lead finding takes from the budget of the month. */
  claimedMinor: number;
  /** Money kept free for lead finding that the ledger does not show yet. */
  openMinor: number;
  /** What the accounts may have together: the lower of budget and ceiling less the claimed; never below 0. */
  freeMinor: number;
  /** The budget's; null without one. */
  currency: string | null;
}

const NO_SHARE = { claimedMinor: 0, openMinor: 0 };

/** The share of lead finding; an answer that is no amount throws and is never read as 0. */
async function readShare(tx: TenantWriteTx, now: string): Promise<typeof NO_SHARE> {
  const port = budgetShare();
  if (port === null) return NO_SHARE;
  const { claimedMinor, openMinor } = await port.view(tx, await shareMonths(tx, now));
  for (const minor of [claimedMinor, openMinor]) {
    if (!Number.isSafeInteger(minor) || minor < 0) {
      throw new RangeError('the share of lead finding is no amount');
    }
  }
  return { claimedMinor, openMinor };
}

/**
 * The total that limits and spending are held against. `rates` are those of `limitRates` in the same
 * transaction, to the currency of the budget in force (`budgetRow`), `{}` without a budget.
 *
 * The caller holds the tenant's lock (`lockSettings`) and the months, and nothing that comes after
 * the funding. This locks `ads_funding` and then `finder_shares`, both through their ports.
 */
export async function budgetTotal(
  tx: TenantWriteTx,
  { now, rates }: { now: string; rates: Rates },
): Promise<BudgetTotal> {
  // For the lock on the funding alone, which the share port wants its caller to hold.
  await readFunds(tx, null);
  const share = await readShare(tx, now);
  const budget = await budgetRow(tx);
  if (budget === null) {
    return { ...share, budgetMinor: 0, ceilingMinor: 0, freeMinor: 0, currency: null };
  }
  const { amountMinor: budgetMinor, currency } = budget;
  if (rates[currency] !== '1') throw new Error(`budgetTotal: the rates are not to ${currency}`);
  const ceilingMinor = await ceilingOf(tx, { currency, rates });
  const freeMinor = Math.max(0, Math.min(budgetMinor, ceilingMinor) - share.claimedMinor);
  return { ...share, budgetMinor, ceilingMinor, freeMinor, currency };
}

const ACTOR: Actor = { userId: null, staffId: null, requestId: 'advertising.share' };

/**
 * Part 39 calls this after its own commit whenever its share has changed: the limits of the accounts
 * are split again from what is left, in one transaction, and the watchdog is woken. Without a budget
 * in force, or with the same total, no limit is written; the wake is sent all the same.
 */
export async function budgetShareChanged(db: TenantDb): Promise<void> {
  const now = adsNow();
  const rows = await loadRates(localDayOf(now, 'UTC'));
  await commitChange(db, {
    actor: ACTOR,
    action: 'advertising.limits.rescale',
    object: { kind: 'advertising.limits', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockSettings(tx);
      const budget = await budgetRow(tx);
      const rates = budget && (await limitRates(tx, { now, to: budget.currency, rows }));
      const { freeMinor } = await budgetTotal(tx, { now, rates: rates ?? {} });
      return rescaleLimits(tx, { toMinor: freeMinor, now, rates: rates ?? {} });
    },
    audit: (changed) => ({ limits: changed.map((one) => ({ ...one })) }),
    events: () => [{ topic: 'advertising.limits.changed', payload: {} }],
  });
  await platformApi().ads_due_put(db.tenantId, 'watch', now);
}
