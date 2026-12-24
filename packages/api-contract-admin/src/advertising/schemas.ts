// The Zod forms of the staff procedures `admin.advertising.*` of one tenant (Q41.1187): the input and the
// answer of each, and the codes of their errors. Every object is strict, answers too. The words of a
// platform (`errorMessage`) are in the answer of `changes.list` and in no other; a plan is what the
// kernel (`@erp/ads`) makes of it, so here only its size is looked at.
import { schemas } from '@erp/api-contract';
import { z } from 'zod';

const {
  advertisingAmountSchema: amount,
  advertisingBudgetSchema: budget,
  advertisingCodeSchema: code,
  advertisingCurrencySchema: currency,
  advertisingDaySchema: day,
  advertisingExternalIdSchema: externalId,
  advertisingIdSchema: id,
  advertisingNeedSchema: need,
  advertisingPlatformSchema: platform,
  advertisingStateSchema: state,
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

export const advertisingTenantGetInputSchema = oneTenant;
export const advertisingTenantGetOutputSchema = z.strictObject({
  state,
  mode: advertisingModeSchema,
  /** The stop in force, or null. `reason` is what staff wrote. */
  stopped: z
    .strictObject({ at: instant, byStaff: z.boolean(), reason: z.string().max(500).nullable() })
    .nullable(),
  budget: budget.nullable(),
  ceiling: z.strictObject({ amountMinor: amount, currency }),
  /** Each in the currency of its account; an account that is missing may spend nothing. */
  limits: z.array(z.strictObject({ accountId: id, amountMinor: amount, currency })),
  accounts: z.array(
    z.strictObject({
      accountId: id,
      platform,
      origin: z.enum(['managed', 'connected']),
      /** Null until the platform has opened it. */
      externalId: externalId.nullable(),
      name: z.string().max(200),
      currency,
      timeZone: z.string().min(1).max(64),
      status: z.enum(['requested', 'active', 'lost_access', 'closed']),
      /** Null: the mode of the tenant. */
      mode: advertisingModeSchema.nullable(),
      stopCause: code.nullable(),
      figuresThrough: day.nullable(),
    }),
  ),
  /** What was spent per month, newest first, in the budget's currency; null: a rate is missing. */
  months: z.array(
    z.strictObject({
      month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      currency,
      spentMinor: amount.nullable(),
    }),
  ),
  needs: z.array(need),
  /** The most that this and the next month can cost by the guard; null: it cannot be computed. */
  worstCase: z.strictObject({ totalMinor: amount, totalNextMinor: amount, currency }).nullable(),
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
export const advertisingLimitsSetOutputSchema = ok;
export const advertisingLimitsSetErrorSchema = z.enum(['over_budget']);

export const advertisingLimitsSetCeilingInputSchema = z.strictObject({
  tenantId: id,
  /** Null gives back the ceiling every tenant has. */
  amountMinor: amount.nullable(),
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
  plan: advertisingPlanSchema,
  problems: z.array(advertisingPlanProblemSchema),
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
});

export const advertisingPlansPreviewInputSchema = oneVersion;
export const advertisingPlansPreviewOutputSchema = z.strictObject({
  problems: z.array(advertisingPlanProblemSchema),
  /** What a launch would write, each with what the guard says to it. */
  changes: z.array(
    z.strictObject({
      kind: code,
      accountId: id,
      platform,
      /** The key of the campaign in the plan. */
      campaignKey: z.string().max(300),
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
export const advertisingChangesListOutputSchema = z.strictObject({
  changes: z.array(
    z.strictObject({
      changeId: id,
      accountId: id,
      platform,
      planId: id.nullable(),
      /** The kind of the action (`set_budget`). */
      kind: code,
      raising: z.boolean(),
      reason: z.strictObject({ code, figures: params }),
      /** `month_turn`: it waits for the month to turn, until `nextAt`. */
      state: z.enum([...CHANGE_STATES, 'month_turn']),
      waitReason: code.nullable(),
      cancelReason: code.nullable(),
      nextAt: instant.nullable(),
      errorCode: z.string().max(100).nullable(),
      /** The platform's own words: here and in no other answer. */
      errorMessage: z.string().max(1000).nullable(),
      createdAt: instant,
      sentAt: instant.nullable(),
      approvedAt: instant.nullable(),
    }),
  ),
  nextCursor: z.string().min(1).max(400).nullable(),
});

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
