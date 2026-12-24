// The Zod forms of the tenant's advertising procedures (Q41.1185, Q41.1186): the input and the answer of
// each, and the codes of their errors. The procedures themselves are contract/advertising/core.ts. Every
// object is strict, answers too: a member nobody named here, a platform's message among them, fails and
// never leaves. The staff forms (`@erp/api-contract-admin`, advertising/schemas.ts) are built from these.
import { z } from 'zod';

/** The most days of a report, the first and the last included. */
export const ADVERTISING_REPORT_DAYS_MAX = 400;

/** The names of `AdsPlatform` of `@erp/server`. */
export const advertisingPlatformSchema = z.enum([
  'google',
  'meta',
  'microsoft',
  'tiktok',
  'linkedin',
  'amazon',
]);

/** Whole minor units, 0 or more. */
export const advertisingAmountSchema = z.int().min(0);
/** The shape of an ISO 4217 code; whether it is known is the server's check. */
export const advertisingCurrencySchema = z.string().regex(/^[A-Z]{3}$/);
/** A real day, `YYYY-MM-DD`. */
export const advertisingDaySchema = z.iso.date();
export const advertisingIdSchema = z.uuid();
/** An id at a platform: 1 to 200 characters, none of them a control character. */
export const advertisingExternalIdSchema = z.string().regex(/^[^\p{C}]{1,200}$/u);
/** A code of ours, never a text; as long as the columns of an account's need and stop allow. */
export const advertisingCodeSchema = z.string().regex(/^[a-z][a-z0-9_]{0,59}$/);

const count = z.int().min(0);
/** Text for display that may come from a platform (the name of an account or a Page). */
const name = z.string().max(500);
const termsVersion = z.string().min(1).max(60);
const paymentUrl = z.url({ protocol: /^https$/ }).nullable();
const nothing = z.strictObject({});
const ok = z.literal(true);

/** What the tenant's advertising is doing. */
export const advertisingStateSchema = z.enum(['off', 'starting', 'on', 'stopping']);

export const advertisingBudgetSchema = z.strictObject({
  amountMinor: advertisingAmountSchema.min(1),
  currency: advertisingCurrencySchema,
});

// `budget.get`, `budget.set`

export const advertisingBudgetGetInputSchema = nothing;
export const advertisingBudgetGetOutputSchema = z.strictObject({
  budget: advertisingBudgetSchema.nullable(),
  /** The fee on the budget. Null, as the percentage: no fee is set, or nobody can say it yet. */
  feeMinor: advertisingAmountSchema.nullable(),
  /** 12.5 is 12.5 %. */
  feePercent: z.number().min(0).nullable(),
  funds: z
    .strictObject({
      leftMinor: advertisingAmountSchema,
      /** Null: no charge is coming. */
      nextChargeOn: advertisingDaySchema.nullable(),
      nextChargeMinor: advertisingAmountSchema,
    })
    .nullable(),
  ceilingMinor: advertisingAmountSchema,
  /** The version of the terms that `start` asks for. It names the fee: null while that is not known. */
  termsVersion: termsVersion.nullable(),
});

export const advertisingBudgetSetInputSchema = advertisingBudgetSchema;
export const advertisingBudgetSetOutputSchema = z.strictObject({
  ok,
  chargeMinor: advertisingAmountSchema,
  paymentUrl,
});
export const advertisingBudgetSetErrorSchema = z.enum([
  'ceiling',
  'below_minimum',
  'fee_not_set',
  'currency',
  'no_customer',
]);

// `start`, `stop`, `status`

export const advertisingStartInputSchema = z.strictObject({
  termsVersion,
  /** Only this platform; left out: all. */
  only: advertisingPlatformSchema.optional(),
});
export const advertisingStartOutputSchema = z.strictObject({
  state: advertisingStateSchema,
  paymentUrl,
});
export const advertisingStartErrorSchema = z.enum([
  'terms_changed',
  'terms_not_ready',
  'no_budget',
  'stopped_by_staff',
]);

export const advertisingStopInputSchema = z.strictObject({ refundNow: z.boolean().optional() });
export const advertisingStopOutputSchema = z.strictObject({
  state: advertisingStateSchema,
  /** How many campaigns are being paused. */
  pausing: count,
});

/** What somebody must do; `platform` null: a need of no platform (part 39: `mailbox`). */
export const advertisingNeedSchema = z.strictObject({
  code: advertisingCodeSchema,
  platform: advertisingPlatformSchema.nullable(),
});
export const advertisingStatusInputSchema = nothing;
export const advertisingStatusOutputSchema = z.strictObject({
  state: advertisingStateSchema,
  platforms: z.array(
    z.strictObject({
      platform: advertisingPlatformSchema,
      state: z.enum(['running', 'preparing', 'waiting_for_you', 'not_used', 'paused']),
    }),
  ),
  needs: z.array(advertisingNeedSchema),
  /** A code: what staff wrote about a stop is not the tenant's to read. */
  pausedBecause: advertisingCodeSchema.nullable(),
});

// `results`

/**
 * A row of the report. Rows of two currencies are never added, so `key` and `currency` together name a
 * row. The `key` is the platform, `<day>:<platform>`, or by ad our id of the ad in `ads_objects` or
 * `other:<platform>`, what no ad explains.
 */
export const advertisingReportRowSchema = z.strictObject({
  key: z.string().min(1).max(200),
  label: z.string().min(1).max(200),
  platform: advertisingPlatformSchema,
  /** What the platform charged, unchanged. */
  spendMinor: advertisingAmountSchema,
  /** Our fee on it, on managed accounts only; not part of `spendMinor`. */
  feeMinor: advertisingAmountSchema,
  currency: advertisingCurrencySchema,
  impressions: count,
  clicks: count,
  leads: count,
  customers: count,
  /** Null when there was none. */
  costPerLeadMinor: advertisingAmountSchema.nullable(),
  costPerCustomerMinor: advertisingAmountSchema.nullable(),
});
export type AdvertisingReportRow = z.infer<typeof advertisingReportRowSchema>;

const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

export const advertisingResultsInputSchema = z
  .strictObject({
    from: advertisingDaySchema,
    to: advertisingDaySchema,
    by: z.enum(['platform', 'day', 'ad']),
  })
  .superRefine(({ from, to }, ctx) => {
    const days = dayNumber(to) - dayNumber(from) + 1;
    if (days < 1) ctx.addIssue({ code: 'custom', path: ['to'], message: 'to before from' });
    if (days > ADVERTISING_REPORT_DAYS_MAX) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'too many days' });
    }
  });
export const advertisingResultsOutputSchema = z.strictObject({
  rows: z.array(advertisingReportRowSchema),
  /** The last day the figures of every account are complete for; null: one was never read. */
  figuresThrough: advertisingDaySchema.nullable(),
  /** Whether `leads` were counted in the tenant's CRM or by the platforms. */
  leadsFrom: z.enum(['crm', 'platform']),
});

// `accounts.*`

export const advertisingAccountsConnectInputSchema = z.strictObject({
  connectionId: advertisingIdSchema,
  externalId: advertisingExternalIdSchema,
  parentExternalId: advertisingExternalIdSchema.nullable(),
});
export const advertisingAccountsConnectOutputSchema = z.strictObject({
  accountId: advertisingIdSchema,
});

export const advertisingAccountsDiscoverInputSchema = z.strictObject({
  connectionId: advertisingIdSchema,
});
export const advertisingAccountsDiscoverOutputSchema = z.strictObject({
  accounts: z.array(
    z.strictObject({
      externalId: advertisingExternalIdSchema,
      /** What `accounts.connect` takes; null: the platform has none above this account. */
      parentExternalId: advertisingExternalIdSchema.nullable(),
      name,
      currency: advertisingCurrencySchema,
      timeZone: z.string().min(1).max(64),
      usable: z.boolean(),
      /** Not free. It never says who has it. */
      inUse: z.boolean(),
    }),
  ),
  identities: z.array(z.strictObject({ id: advertisingExternalIdSchema, name })),
});

export const advertisingAccountsIdentityInputSchema = z.strictObject({
  platform: advertisingPlatformSchema,
  connectionId: advertisingIdSchema,
  identityId: advertisingExternalIdSchema,
});
export const advertisingAccountsIdentityOutputSchema = z.strictObject({ ok });

export const advertisingAccountsDisconnectInputSchema = z.strictObject({
  accountId: advertisingIdSchema,
});
export const advertisingAccountsDisconnectOutputSchema = z.strictObject({ pausing: count });
