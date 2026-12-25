// The Zod forms of the staff procedures `admin.advertising.*` of one tenant (Q41.1187): the input and the
// answer of each, and the codes of their errors. Every object is strict, answers too. The words of a
// platform (`errorMessage`) are in a change (`changes.list`, `.get`) and nowhere else; a plan is what the
// kernel (`@erp/ads`) makes of it, so here only its size is looked at.
//
// A staff id never stands alone: `advertisingStaffSchema`. Null is never 0; the comment of a member that may
// be null says what null means. `platformFee…` is what a platform charges us on top, our cost and never the
// customer's; no tenant's form has it.
import { schemas } from '@erp/api-contract';
import { z } from 'zod';

const {
  advertisingAmountSchema: amount,
  advertisingBudgetSchema: budget,
  advertisingCodeSchema: code,
  advertisingCurrencySchema: currency,
  advertisingDaySchema: day,
  advertisingExternalIdSchema: externalId,
  advertisingFundsSchema: funds,
  advertisingIdentitySchema: identity,
  advertisingIdSchema: id,
  advertisingMoneySchema: money,
  advertisingNeedSchema: need,
  advertisingPlatformSchema: platform,
  advertisingProtectionSchema: protection,
  advertisingStateSchema: state,
  advertisingProtectionFits,
} = schemas;

/** The most bytes of a plan as JSON text: the size its column holds. */
export const ADVERTISING_PLAN_BYTES_MAX = 256 * 1024;
/** The most changes decided at once. */
export const ADVERTISING_DECIDE_MAX = 200;

const instant = z.iso.datetime();
const version = z.int().min(1);
const count = z.int().min(0);
const ok = z.strictObject({ ok: z.literal(true) });
/** Why staff did it: 1 to 500 characters, more than white space, and none a database cannot hold. */
const reason = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .regex(/^[^\0\p{Cs}]*$/u);
const oneTenant = z.strictObject({ tenantId: id });
const onePlan = z.strictObject({ tenantId: id, planId: id });
const oneVersion = z.strictObject({ tenantId: id, planId: id, version });
const params = z.record(z.string(), z.union([z.string(), z.number()]));

/** An email address anywhere in a text, as `staffDisplayName` of `@erp/server-admin` looks for it. */
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
/**
 * Who of the staff it was. The name alone, never the address; null when the name is blank or holds an
 * address, or when nobody has the id any more.
 */
export const advertisingStaffSchema = z.strictObject({
  id,
  name: z
    .string()
    .refine((name) => name.trim() !== '' && !EMAIL.test(name), 'blank, or an address')
    .nullable(),
});
/** Null: no member of staff did it, or nobody can say who. */
const staff = advertisingStaffSchema.nullable();

/** Whether what the platforms are asked for goes out by itself, after staff said yes, or not at all. */
export const advertisingModeSchema = z.enum(['automatic', 'approve', 'suggest']);

const bytes = new TextEncoder();
function isPlanSize(value: unknown): boolean {
  try {
    const text = JSON.stringify(value) as string | undefined;
    return text !== undefined && bytes.encode(text).length <= ADVERTISING_PLAN_BYTES_MAX;
  } catch {
    // A circle, a `bigint`, or deeper than the stack.
    return false;
  }
}
/** Any JSON value of at most 256 KiB; `checkPlan` judges it. */
export const advertisingPlanSchema = z.unknown().refine(isPlanSize, 'too large, or no JSON');

// `tenant.*`

/** What an account may spend a month, in its own currency; an account that is missing may spend nothing. */
export const advertisingLimitSchema = z.strictObject({
  accountId: id,
  amountMinor: amount,
  currency,
  setBy: staff,
});
/** The most that this and the next month can cost by the guard. */
export const advertisingWorstCaseSchema = z.strictObject({
  totalMinor: amount,
  totalNextMinor: amount,
  currency,
});

export const advertisingTenantGetInputSchema = oneTenant;
export const advertisingTenantGetOutputSchema = z.strictObject({
  state,
  mode: advertisingModeSchema,
  modeSetBy: staff,
  /** The stop in force. Null: there is none. */
  stopped: z
    .strictObject({
      at: instant,
      byStaff: z.boolean(),
      /** Null also for a stop by the tenant, whose person is not shown here. */
      by: staff,
      /** What staff wrote. Null: nothing. */
      reason: z.string().max(500).nullable(),
    })
    .refine((stop) => stop.byStaff || stop.by === null, 'staff in a stop that is not theirs')
    .nullable(),
  /** Null: none is in force. */
  budget: budget.nullable(),
  ceiling: money,
  limits: z.array(advertisingLimitSchema),
  accounts: z.array(
    z
      .strictObject({
        accountId: id,
        platform,
        origin: z.enum(['managed', 'connected']),
        /** Null until the platform has opened it. */
        externalId: externalId.nullable(),
        name: z.string().max(200),
        /** Null: none was chosen yet. */
        identity: identity.nullable(),
        currency,
        timeZone: z.string().min(1).max(64),
        status: z.enum(['requested', 'active', 'lost_access', 'closed']),
        /** Null: the mode of the tenant. */
        mode: advertisingModeSchema.nullable(),
        modeSetBy: staff,
        /** Null: a connected account. */
        protection: protection.nullable(),
        /** Null: it is not stopped. */
        stopCause: code.nullable(),
        stoppedByStaff: z.boolean(),
        stoppedBy: staff,
        /** The last day its figures are complete for. Null: it was never read. */
        figuresThrough: day.nullable(),
        /** Null: it was never read. */
        figuresReadAt: instant.nullable(),
        /** In its currency. Null: no figure of this month was read. */
        spentThisMonthMinor: amount.nullable(),
      })
      .refine(advertisingProtectionFits, 'a managed account has a protection, no other one')
      .refine((a) => a.stoppedByStaff || a.stoppedBy === null, 'staff in a stop not theirs'),
  ),
  /** Per month, newest first, in the budget's currency. */
  months: z.array(
    z
      .strictObject({
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        currency,
        /** Null: a rate is missing. */
        spentMinor: amount.nullable(),
        /** What the platforms' own fees cost us. Null: nobody can say, a day was not read or a rate is missing. */
        platformFeeMinor: amount.nullable(),
        /** The part of it that rests on the dearest rate, because the country is not known. Null as the fee. */
        platformFeeUnknownMinor: amount.nullable(),
      })
      .refine(
        ({ platformFeeMinor: fee, platformFeeUnknownMinor: part }) =>
          fee === null || part === null ? fee === part : part <= fee,
        'a part without its fee, or above it',
      ),
  ),
  /** The prepaid money in short; all of it is `funds.*`. Null: there is none, or nobody can say. */
  funds: funds.nullable(),
  needs: z.array(need),
  /** Null: it cannot be computed. */
  worstCase: advertisingWorstCaseSchema.nullable(),
});

export const advertisingTenantSetModeInputSchema = z.strictObject({
  tenantId: id,
  /** Left out: the tenant's own mode. */
  accountId: id.optional(),
  mode: advertisingModeSchema,
});
export const advertisingTenantSetModeOutputSchema = ok;

export const advertisingTenantStopInputSchema = z.strictObject({
  tenantId: id,
  accountId: id.optional(),
  reason,
});
export const advertisingTenantStopOutputSchema = z.strictObject({ state, pausing: count });
export const advertisingTenantStartInputSchema = advertisingTenantStopInputSchema;
export const advertisingTenantStartOutputSchema = z.strictObject({ state });

// `limits.*`

export const advertisingLimitsSetInputSchema = z.strictObject({
  tenantId: id,
  accountId: id,
  /** In the currency of the account. */
  amountMinor: amount,
});
/** The limits of all accounts as they are after it. */
export const advertisingLimitsSetOutputSchema = z.strictObject({
  limits: z.array(advertisingLimitSchema),
});
export const advertisingLimitsSetErrorSchema = z.enum(['over_budget']);

export const advertisingLimitsSetCeilingInputSchema = z.strictObject({
  tenantId: id,
  /** Null gives back the ceiling every tenant has. */
  ceiling: money.nullable(),
});
export const advertisingLimitsSetCeilingOutputSchema = ok;

// `plans.*`

const planStatus = z.enum(['draft', 'running', 'ended']);
export const advertisingPlanProblemSchema = z.strictObject({
  code,
  /** JSON pointer into the plan. */
  path: z.string(),
  severity: z.enum(['error', 'warning']),
  params,
});

/** At most 200 are kept, errors first; the number of those that are not in the list. */
const problemsLeftOut = count;

export const advertisingPlansListInputSchema = oneTenant;
export const advertisingPlansListOutputSchema = z.strictObject({
  plans: z.array(
    z.strictObject({
      planId: id,
      status: planStatus,
      currentVersion: version,
      /** Null: it was never launched. */
      runningVersion: version.nullable(),
      updatedAt: instant,
    }),
  ),
});

export const advertisingPlansGetInputSchema = z.strictObject({
  tenantId: id,
  planId: id,
  /** Left out: the current one. */
  version: version.optional(),
});
export const advertisingPlansGetOutputSchema = z.strictObject({
  planId: id,
  status: planStatus,
  version,
  /** Who made this version: the planner (`ai`) or staff. */
  source: z.enum(['ai', 'staff']),
  createdAt: instant,
  savedBy: staff,
  /** Null also: the plan was never launched. */
  launchedBy: staff,
  /** The day the plan ends. Null: it goes on. */
  lastDay: day.nullable(),
  plan: advertisingPlanSchema,
  problems: z.array(advertisingPlanProblemSchema),
  problemsLeftOut,
});

export const advertisingPlansSaveInputSchema = z.strictObject({
  tenantId: id,
  /** Left out: a new plan. */
  planId: id.optional(),
  plan: advertisingPlanSchema,
});
export const advertisingPlansSaveOutputSchema = z.strictObject({
  planId: id,
  version,
  problems: z.array(advertisingPlanProblemSchema),
  problemsLeftOut,
});

/** What a change sets: a text, or a number, which is minor units of the account's currency when it is money. */
const changed = z.union([z.string().max(1_000), z.number()]);
/** The change as a difference. */
const difference = {
  /** The currency of the account. */
  currency,
  /** Null: there was nothing before, or it is not known. */
  from: changed.nullable(),
  /** Null: nothing of one value, such as an object that is made. */
  to: changed.nullable(),
};

export const advertisingPlansPreviewInputSchema = oneVersion;
export const advertisingPlansPreviewOutputSchema = z.strictObject({
  problems: z.array(advertisingPlanProblemSchema),
  problemsLeftOut,
  /** With this plan launched. Null: it cannot be computed. */
  worstCase: advertisingWorstCaseSchema.nullable(),
  /** What a launch would write, each with what the guard says to it. */
  changes: z.array(
    z.strictObject({
      kind: code,
      accountId: id,
      platform,
      /** The key of the campaign in the plan. */
      campaignKey: z.string().max(300),
      ...difference,
      /** The figures behind it, by their name. */
      figures: params,
      verdict: z.enum(['allowed', 'needs_approval', 'refused', 'suggested']),
      reasons: z.array(code),
    }),
  ),
});

export const advertisingPlansLaunchInputSchema = oneVersion;
/** How many changes were written. */
export const advertisingPlansLaunchOutputSchema = z.strictObject({ changes: count });
export const advertisingPlansEndInputSchema = onePlan;
export const advertisingPlansEndOutputSchema = z.strictObject({ pausing: count });

// `changes.*`

const CHANGE_STATES = [
  'proposed',
  'waiting',
  'ready',
  'sending',
  'unknown',
  'applied',
  'failed',
  'refused',
  'cancelled',
] as const;
/** The states of the journal. */
export const advertisingChangeStateSchema = z.enum(CHANGE_STATES);

export const advertisingChangesListInputSchema = z.strictObject({
  tenantId: id,
  platform: platform.optional(),
  state: advertisingChangeStateSchema.optional(),
  /** `nextCursor` of the page before; left out: the newest changes. */
  cursor: z.string().min(1).max(400).optional(),
});
/** One change of the journal, in the list and alone. */
export const advertisingChangeSchema = z.strictObject({
  changeId: id,
  accountId: id,
  platform,
  /** Null: it is of no plan. */
  planId: id.nullable(),
  /** The key of the campaign in its plan. Null: it is about the account, or a campaign of no plan. */
  campaignKey: z.string().max(300).nullable(),
  /** The kind of the action (`set_budget`). */
  kind: code,
  /** Who or what asked for it: the kinds of the kernel's `ChangeBasis`. */
  basis: z.enum(['plan', 'policy', 'staff', 'undo', 'test', 'runner', 'safety']),
  ...difference,
  raising: z.boolean(),
  reason: z.strictObject({ code, figures: params }),
  /** `month_turn`: it waits for the month to turn, until `nextAt`. */
  state: z.enum([...CHANGE_STATES, 'month_turn']),
  /** Null: it does not wait. */
  waitReason: code.nullable(),
  /** Null: it was not cancelled. */
  cancelReason: code.nullable(),
  /** The guard's sums, as if the change were applied. Null: it was not judged, or they cannot be computed. */
  guard: z
    .strictObject({
      /** This and the next month of the account, in its currency. */
      accountMinor: amount,
      accountNextMinor: amount,
      /** This and the next month of all accounts, in the budget's currency. */
      totalMinor: amount,
      totalNextMinor: amount,
      totalCurrency: currency,
      /** The prepaid money it all needs. Null: the tenant has no managed account. */
      fundsNeeded: money.nullable(),
    })
    .nullable(),
  /** Why the guard did not simply allow it; empty: it did, or was not asked. */
  guardReasons: z.array(code),
  /** It waits for a yes of staff (`changes.decide`). */
  needsApproval: z.boolean(),
  /** `changes.undo` would not refuse it now. */
  undoable: z.boolean(),
  /** Null: no next try is planned. */
  nextAt: instant.nullable(),
  /** Null: the platform refused nothing. */
  errorCode: z.string().max(100).nullable(),
  /** The platform's own words: in a change and in no other answer. Null: there are none. */
  errorMessage: z.string().max(1000).nullable(),
  createdAt: instant,
  /** Null: it was not sent. */
  sentAt: instant.nullable(),
  /** Null: nobody approved it. */
  approvedAt: instant.nullable(),
  /** Who approved or rejected it, or asked for it. */
  decidedBy: staff,
  /** Null also: it was not undone. */
  undoneBy: staff,
});
export const advertisingChangesListOutputSchema = z.strictObject({
  changes: z.array(advertisingChangeSchema),
  /** Null: this is the last page. */
  nextCursor: z.string().min(1).max(400).nullable(),
});
/** An id nobody has and one of another tenant are the same `NOT_FOUND`. */
export const advertisingChangesGetInputSchema = z.strictObject({ tenantId: id, changeId: id });
export const advertisingChangesGetOutputSchema = advertisingChangeSchema;

export const advertisingChangesDecideInputSchema = z.strictObject({
  tenantId: id,
  ids: z
    .array(id)
    .min(1)
    .max(ADVERTISING_DECIDE_MAX)
    .refine((ids) => new Set(ids).size === ids.length, 'an id stands twice'),
  decision: z.enum(['approve', 'reject']),
});
/** How many changes were decided. */
export const advertisingChangesDecideOutputSchema = z.strictObject({ decided: count });
export const advertisingChangesDecideErrorSchema = z.enum(['suggest_only', 'too_old']);

export const advertisingChangesUndoInputSchema = z.strictObject({ tenantId: id, changeId: id });
/** The new change that sets the old one back. */
export const advertisingChangesUndoOutputSchema = z.strictObject({ changeId: id });
export const advertisingChangesUndoErrorSchema = z.enum([
  'not_applied',
  'changed_since',
  'not_undoable',
]);
