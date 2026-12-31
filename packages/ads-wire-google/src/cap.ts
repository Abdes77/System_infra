// The cap of an account (Q41.626, with C13 and C14 of docs/research/advertising-wire-google.md).
// Google limits an account only through an account budget, which exists only with monthly
// invoicing. Every change is a proposal that Google reviews: `{ ok: true }` means proposed, and
// until the approval the old limit holds. So nothing may rely on it.
import { madeIn } from './create/links.ts';
import { quoted, select } from './gaql.ts';
import { digits, lastId, resource } from './ids.ts';
import { digitsFor, limitMicros, toMicros, toMinor } from './money.ts';
import { operation } from './operation.ts';
import {
  digitsAt,
  type JsonObject,
  member,
  objectAt,
  optObject,
  optText,
  rowsOf,
  textAt,
  Unreadable,
} from './read.ts';
import { amountRefusal, refusal, refusalError, refusalRequest } from './refuse.ts';
import { adsPost, search } from './request.ts';
import { localText } from './time.ts';
import type { WireContext, WireOperation, WireOperations } from './wire.ts';

const NEEDS_BUDGET = refusal(
  'needs_account_budget',
  null,
  'Google limits an account only through an account budget, and this operation is given none.',
);

/** The contract carries no id of a budget: `accountCapFor` does the work. */
export const setAccountCap: NonNullable<WireOperations['setAccountCap']> = operation({
  effect: 'change',
  refuse: () => NEEDS_BUDGET,
  build: (ctx) => refusalRequest(ctx),
  read: () => ({ ok: false, error: refusalError(NEEDS_BUDGET) }),
});

// ---------- proposing ----------

interface CapInput {
  moreMinor: number;
  spentMinor: number;
}

function amount(value: number, what: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${what} is not a whole number of 0 or more`);
  }
  return value;
}

/** Google counts what a budget has served from its start, so the limit holds what is spent too. */
function limitOf({ moreMinor, spentMinor }: CapInput): number {
  const limit = amount(moreMinor, 'moreMinor') + amount(spentMinor, 'spentMinor');
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new TypeError('moreMinor and spentMinor give no limit');
  }
  return limit;
}

/**
 * Proposes that the account may cost `moreMinor` from now on. `spentMinor` comes only from
 * `readAccountBudget`; without a budget the new one counts from 0. A credit of Google that is
 * larger than `moreMinor` or than the amount served leaves more than that (C14), so the caller
 * reads the budget again after the approval.
 */
export function accountCapFor(ids: {
  billingSetupId: string;
  accountBudgetId: string | null;
}): WireOperation<CapInput, { ok: true }> {
  const { billingSetupId, accountBudgetId } = ids;
  return operation({
    effect: 'change',
    check(ctx, input) {
      digits(billingSetupId, 'billingSetupId');
      if (accountBudgetId !== null) digits(accountBudgetId, 'accountBudgetId');
      digitsFor(ctx);
      limitOf(input);
      if (accountBudgetId === null && input.spentMinor !== 0) {
        throw new TypeError('spentMinor is not 0 although there is no budget yet');
      }
    },
    refuse: (ctx, input) =>
      limitMicros(ctx, limitOf(input)) === null ? amountRefusal('moreMinor') : null,
    build(ctx, input) {
      const proposedSpendingLimitMicros = limitMicros(ctx, limitOf(input));
      const proposal =
        accountBudgetId === null
          ? {
              create: {
                proposalType: 'CREATE',
                billingSetup: resource(ctx, 'billingSetups', billingSetupId),
                proposedName: 'Advertising budget',
                proposedStartTimeType: 'NOW',
                proposedEndTimeType: 'FOREVER',
                proposedSpendingLimitMicros,
              },
            }
          : {
              // Needed here, and an error for any other type (C13).
              updateMask: 'proposedSpendingLimitMicros',
              create: {
                proposalType: 'UPDATE',
                accountBudget: resource(ctx, 'accountBudgets', accountBudgetId),
                proposedSpendingLimitMicros,
              },
            };
      return adsPost(ctx, '/accountBudgetProposals:mutate', { operation: proposal });
    },
    read(ctx, _input, json) {
      madeIn(ctx, objectAt(json, 'result'), 'accountBudgetProposals');
      return { ok: true, value: { ok: true } };
    },
  });
}

// ---------- reading ----------

const MICROS = /^\d{1,19}$/;
const TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/** Exact, unlike a float: a large amount in a currency of small units passes 2^53 millionths. */
function microsAt(budget: JsonObject, key: string): bigint | null {
  const value = member(budget, key);
  if (value === undefined) return null;
  const text = Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== 'string' || !MICROS.test(text)) {
    throw new Unreadable(`${key} is not an amount`);
  }
  return BigInt(text);
}

/** Null for a budget without a limit. With neither member of the pair it is unreadable. */
function spendingLimit(budget: JsonObject, which: 'approved' | 'adjusted'): bigint | null {
  if (optText(budget, `${which}SpendingLimitType`) === 'INFINITE') return null;
  const micros = microsAt(budget, `${which}SpendingLimitMicros`);
  if (micros === null) throw new Unreadable(`${which}SpendingLimitMicros is missing`);
  return micros;
}

/** Rounded down, so that neither limit nor spending reads higher than Google's. */
function minorOf(ctx: WireContext, micros: bigint): number {
  const digits = digitsFor(ctx);
  const unit = BigInt(toMicros(1, digits));
  return toMinor((micros - (micros % unit)).toString(), digits);
}

/** A credit comes on top of the limit we propose, so it comes off both (C14). */
function amountsOf(ctx: WireContext, budget: JsonObject) {
  const adjusted = spendingLimit(budget, 'adjusted');
  const approved = spendingLimit(budget, 'approved');
  // Google may leave a 0 out. Too low is safe here: it only makes the next limit lower.
  const served = microsAt(budget, 'amountServedMicros') ?? 0n;
  if (adjusted === null) return { limitMinor: null, spentMinor: minorOf(ctx, served) };
  const credit = approved !== null && adjusted > approved ? adjusted - approved : 0n;
  const spent = served > credit ? served - credit : 0n;
  return {
    limitMinor: minorOf(ctx, spent + adjusted - served),
    spentMinor: minorOf(ctx, spent),
  };
}

/** A time of the account's zone; null when it is absent or empty. */
function timeAt(budget: JsonObject, key: string): string | null {
  const text = optText(budget, key) || null;
  if (text !== null && !TIME.test(text)) throw new Unreadable(`${key} is not a time`);
  return text;
}

function startOf(budget: JsonObject): string {
  // A budget from before 2019 has only the proposed start.
  const start = timeAt(budget, 'approvedStartDateTime') ?? timeAt(budget, 'proposedStartDateTime');
  if (start === null) throw new Unreadable('approvedStartDateTime is missing');
  return start;
}

/** The budget that runs at `now`, or null. In the second two of them share, the later one. */
function runningAt(budgets: readonly JsonObject[], now: string): JsonObject | null {
  let running: { budget: JsonObject; start: string } | null = null;
  for (const budget of budgets) {
    const end = timeAt(budget, 'approvedEndDateTime');
    if (end !== null && end < now) continue;
    const start = startOf(budget);
    if (start > now || (running !== null && start <= running.start)) continue;
    running = { budget, start };
  }
  return running?.budget ?? null;
}

function billingSetupOf(ctx: WireContext, budget: JsonObject): string {
  const name = textAt(budget, 'billingSetup');
  const id = digits(lastId(name), 'billingSetup');
  if (name !== resource(ctx, 'billingSetups', id)) {
    throw new Unreadable('billingSetup is not of this account');
  }
  return id;
}

const BUDGET_QUERY = select({
  fields: [
    'account_budget.id',
    'account_budget.status',
    'account_budget.billing_setup',
    'account_budget.approved_start_date_time',
    'account_budget.proposed_start_date_time',
    'account_budget.approved_end_date_time',
    'account_budget.approved_end_time_type',
    'account_budget.approved_spending_limit_micros',
    'account_budget.approved_spending_limit_type',
    'account_budget.adjusted_spending_limit_micros',
    'account_budget.adjusted_spending_limit_type',
    'account_budget.amount_served_micros',
    'account_budget.pending_proposal.account_budget_proposal',
  ],
  from: 'account_budget',
  where: [`account_budget.status = ${quoted('APPROVED')}`],
});

/**
 * The approved budget that runs now, or null. `limitMinor − spentMinor` is what the account may
 * still cost; `limitMinor` null: no limit. `spentMinor` is for `accountCapFor` alone, never the
 * cost of the account. A first budget that still waits for approval is not found here.
 */
export const readAccountBudget: WireOperation<
  Record<string, never>,
  {
    accountBudgetId: string;
    billingSetupId: string;
    limitMinor: number | null;
    spentMinor: number;
    pending: boolean;
  } | null
> = operation({
  effect: 'read',
  build: (ctx) => search(ctx, BUDGET_QUERY),
  read(ctx, _input, json) {
    const rows = rowsOf(ctx.accountId, json);
    // One that waits or was cancelled is no limit, whatever the query asked for.
    const budgets = rows
      .map((row) => objectAt(row, 'accountBudget'))
      .filter((budget) => textAt(budget, 'status') === 'APPROVED');
    const budget = runningAt(budgets, localText(ctx.now, ctx.timeZone));
    if (budget === null) return { ok: true, value: null };
    const proposal = optObject(budget, 'pendingProposal');
    return {
      ok: true,
      value: {
        accountBudgetId: digitsAt(budget, 'id'),
        billingSetupId: billingSetupOf(ctx, budget),
        ...amountsOf(ctx, budget),
        pending: proposal !== null && Boolean(optText(proposal, 'accountBudgetProposal')),
      },
    };
  },
});
