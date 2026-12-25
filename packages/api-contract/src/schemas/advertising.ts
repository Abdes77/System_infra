// The Zod forms of the tenant's advertising procedures (Q41.1185, Q41.1186): the input and the answer of
// each, and the codes of their errors. The procedures themselves are contract/advertising/core.ts. Every
// object is strict, answers too: a member nobody named here, a platform's message among them, fails and
// never leaves. The staff forms (`@erp/api-contract-admin`, advertising/schemas.ts) are built from these.
//
// `feeMinor`, `feePercent` and `taxMinor` are what the customer pays us; what a platform charges us on top
// is `platformFee…` and in staff forms alone. Null is never 0: where a member may be null, its comment
// says what that means, and what nobody can say of a charge is named in `notKnown`.
import { z } from 'zod';
import { localizedTextSchema } from './config.ts';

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
const instant = z.iso.datetime();
/** Text for display that may come from a platform (the name of an account or a Page). */
const name = z.string().max(500);
const accountName = z.string().max(200);
const termsVersion = z.string().min(1).max(60);
const paymentUrl = z.url({ protocol: /^https$/ }).nullable();
/** 12.5 is 12.5 %. */
const percent = z.number().min(0);
const nothing = z.strictObject({});
const ok = z.literal(true);

/** What the tenant's advertising is doing. */
export const advertisingStateSchema = z.enum(['off', 'starting', 'on', 'stopping']);

export const advertisingBudgetSchema = z.strictObject({
  amountMinor: advertisingAmountSchema.min(1),
  currency: advertisingCurrencySchema,
});
/** An amount that may be 0, unlike a budget. */
export const advertisingMoneySchema = z.strictObject({
  amountMinor: advertisingAmountSchema,
  currency: advertisingCurrencySchema,
});

/** The Page, or what a platform has in its place, that the ads of an account are shown under. */
export const advertisingIdentitySchema = z.strictObject({ id: advertisingExternalIdSchema, name });

/**
 * What holds the spending of a managed account back: a hard limit at the platform and our guard, our guard
 * alone where the platform is known to have none, or `unknown`: nobody can say, and nothing starts there.
 */
export const advertisingProtectionSchema = z.enum(['limit_and_guard', 'guard', 'unknown']);
/** A managed account has a protection, `unknown` too; a connected one has null: it is not ours to limit. */
export const advertisingProtectionFits = (account: {
  origin: 'managed' | 'connected';
  protection: z.infer<typeof advertisingProtectionSchema> | null;
}): boolean => (account.origin === 'managed') === (account.protection !== null);

/** The platforms' hosts a link of a need may lead to; the host of a payment page is never one of them. */
export const ADVERTISING_LINK_HOSTS = [
  'ads.google.com',
  'business.google.com',
  'support.google.com',
  'business.facebook.com',
  'www.facebook.com',
  'ads.microsoft.com',
  'ads.tiktok.com',
  'business.tiktok.com',
  'www.linkedin.com',
  'advertising.amazon.com',
] as const;
const linkStart = ADVERTISING_LINK_HOSTS.map((host) => host.replaceAll('.', '\\.')).join('|');
/**
 * An address we built. Host and slash stand right after `https://`, so there is no room for a user part,
 * a port or a second spelling of the host; no space, quote, backslash or letter outside ASCII after it.
 */
const needLink = z
  .string()
  .max(2_000)
  .regex(new RegExp(`^https://(?:${linkStart})/[\\w\\-./~%?=&#+:,;@!$()*]*$`));

// What nobody can say

/**
 * Why a member of `budget.quote`, `budget.get`, `budget.set` or `start` is null. `now`: what is charged and
 * our fee on it. `tax`: the tax, and with it the total. `payment_page`: the address to pay at.
 */
export const advertisingNotKnownSchema = z.strictObject({
  what: z.enum(['now', 'tax', 'payment_page']),
  because: z.enum(['no_money_port', 'no_quote', 'no_address', 'provider_silent']),
});
type NotKnown = z.infer<typeof advertisingNotKnownSchema>;

/**
 * Refuses an answer whose nulls and `notKnown` disagree. Per word: whether one of its members is null, and
 * whether that is fine without a line (nothing is left to pay, so there is no page). A word that is left
 * out has no member in this answer and may be named.
 */
function namesItsNulls(
  ctx: z.RefinementCtx,
  notKnown: readonly NotKnown[],
  words: Partial<Record<NotKnown['what'], { isNull: boolean; fine?: boolean }>>,
): void {
  const named = notKnown.map(({ what }) => what);
  const refuse = (message: string) => ctx.addIssue({ code: 'custom', path: ['notKnown'], message });
  if (new Set(named).size < named.length) refuse('one member is named twice');
  for (const [what, { isNull, fine = false }] of Object.entries(words)) {
    const isNamed = named.some((word) => word === what);
    if (isNamed && !isNull) refuse(`${what} is named and not null`);
    if (!isNamed && isNull && !fine) refuse(`${what} is null and not named`);
  }
}

// `budget.quote`

/** What is collected for the budget, before and with tax. */
const chargeMembers = {
  /** The advertising alone. */
  mediaMinor: advertisingAmountSchema,
  /** Our fee on it. */
  feeMinor: advertisingAmountSchema,
  /** Null: nobody can say (`tax` in `notKnown`). */
  taxMinor: advertisingAmountSchema.nullable(),
  /** All three together; null as long as the tax is. It goes back as `maxTotalMinor`. */
  totalMinor: advertisingAmountSchema.nullable(),
  currency: advertisingCurrencySchema,
};
interface Sums {
  mediaMinor: number;
  feeMinor: number | null;
  taxMinor: number | null;
  totalMinor: number | null;
}
const addsUp = ({ mediaMinor, feeMinor, taxMinor, totalMinor }: Sums): boolean =>
  feeMinor === null || taxMinor === null
    ? taxMinor === null && totalMinor === null
    : totalMinor === mediaMinor + feeMinor + taxMinor;
export const advertisingChargeSchema = z
  .strictObject(chargeMembers)
  .refine(addsUp, 'the total is not the sum');
/** Null fee: nobody can say (`now` in `notKnown`), because no port of the money is there to ask. */
export const advertisingMonthlyChargeSchema = z
  .strictObject({ ...chargeMembers, feeMinor: advertisingAmountSchema.nullable() })
  .refine(addsUp, 'the total is not the sum');

/** The amount somebody typed. Asking charges and stores nothing. */
export const advertisingBudgetQuoteInputSchema = advertisingBudgetSchema;
export const advertisingBudgetQuoteOutputSchema = z
  .strictObject({
    /** What we collect for a whole month. */
    monthly: advertisingMonthlyChargeSchema,
    /** The part of the budget that the customer pays the platforms itself, in the budget's currency. */
    connectedMinor: advertisingAmountSchema,
    /** What is charged at once, for a raise and a restart too, less what is left over. Null: nobody can say. */
    now: advertisingChargeSchema.nullable(),
    /** `none`: nothing is charged, `now` has zeros. Null exactly when `now` is. */
    kind: z.enum(['first', 'raise', 'none']).nullable(),
    /** The call that would charge it. Null: neither, because there is nothing to charge or nobody can say. */
    chargedBy: z.enum(['budget.set', 'start']).nullable(),
    /** Null: nobody can say (`now` in `notKnown`). */
    feePercent: percent.nullable(),
    minimum: advertisingMoneySchema,
    ceiling: advertisingMoneySchema,
    notKnown: z.array(advertisingNotKnownSchema),
  })
  .superRefine(({ monthly, now, kind, chargedBy, feePercent, notKnown }, ctx) => {
    if ((now === null) !== (kind === null)) {
      ctx.addIssue({ code: 'custom', path: ['kind'], message: 'null exactly when `now` is' });
    }
    // No part of a charge is below 0: a total of 0 is four zeros.
    if (kind === 'none' && (now?.totalMinor !== 0 || chargedBy !== null)) {
      ctx.addIssue({ code: 'custom', path: ['kind'], message: '`none`, and yet a charge' });
    }
    namesItsNulls(ctx, notKnown, {
      now: { isNull: now === null || monthly.feeMinor === null || feePercent === null },
      tax: { isNull: monthly.taxMinor === null || now?.taxMinor === null },
    });
  });

// `budget.get`, `budget.set`

/** The prepaid money of the managed accounts. */
export const advertisingFundsSchema = z.strictObject({
  leftMinor: advertisingAmountSchema,
  /** Null: no charge is coming. */
  nextChargeOn: advertisingDaySchema.nullable(),
  nextChargeMinor: advertisingAmountSchema,
  currency: advertisingCurrencySchema,
});

/** What is asked for and not paid yet. The address lets whoever has it see and pay the invoice. */
export const advertisingOpenChargeSchema = z.strictObject({
  /** What is to be paid, the tax in it as soon as `taxMinor` is known. */
  amountMinor: advertisingAmountSchema,
  /** Null: nobody can say yet (`tax` in `notKnown`); it comes on top. */
  taxMinor: advertisingAmountSchema.nullable(),
  currency: advertisingCurrencySchema,
  /** Why it is still open. Null: nothing went wrong, it only waits. */
  because: advertisingCodeSchema.nullable(),
  /** Null: nobody can say (`payment_page` in `notKnown`). */
  paymentUrl,
});

/** The keys of the two paragraphs LinkedIn asks for. */
export const ADVERTISING_LINKEDIN_PARAGRAPHS = [
  'linkedinPolitical',
  'linkedinDiscrimination',
] as const;
export const advertisingTermsSchema = z.strictObject({
  /** What `start` takes back. */
  version: termsVersion,
  /** False: they may not be accepted here yet (`terms_not_ready`). */
  ready: z.boolean(),
  /** In the order they are shown, with the fee in them. */
  paragraphs: z
    .array(
      z.strictObject({
        key: z.string().regex(/^[a-z][A-Za-z0-9]{0,59}$/),
        text: localizedTextSchema,
      }),
    )
    .refine(
      (all) => ADVERTISING_LINKEDIN_PARAGRAPHS.every((key) => all.some((p) => p.key === key)),
      'a paragraph of LinkedIn is missing',
    ),
  /** What was accepted last, perhaps an older version. Null: nothing yet. */
  accepted: z.strictObject({ version: termsVersion, at: instant }).nullable(),
});

export const advertisingBudgetGetInputSchema = nothing;
export const advertisingBudgetGetOutputSchema = z
  .strictObject({
    /** The one in force. Null: none is. */
    budget: advertisingBudgetSchema.nullable(),
    /** The one wanted and not paid yet. Null: there is none. */
    asked: advertisingBudgetSchema.nullable(),
    /** The fee on `budget`, 0 without one. Null: no fee is set or nobody can say (`now` in `notKnown`). */
    feeMinor: advertisingAmountSchema.nullable(),
    /** Null as `feeMinor`. */
    feePercent: percent.nullable(),
    /** Null: no money of ours is held, or nobody can say. */
    funds: advertisingFundsSchema.nullable(),
    /** In the currency of the budget; without a budget in its own. */
    ceiling: advertisingMoneySchema,
    /** The least budget. Null: nobody can say, as without a platform to use or a rate. */
    minimum: advertisingMoneySchema.nullable(),
    /** The one platform chosen at the start. Null: all. */
    only: advertisingPlatformSchema.nullable(),
    /** The caller is an admin: `budget.set` and `start` are not refused for want of the right. */
    mayOrder: z.boolean(),
    /** Null: nothing is open, or the caller is no admin; the need `pay` of `status` tells everybody. */
    openCharge: advertisingOpenChargeSchema.nullable(),
    /** The terms name the fee: null as long as that is not known. */
    terms: advertisingTermsSchema.nullable(),
    notKnown: z.array(advertisingNotKnownSchema),
  })
  .superRefine(({ feeMinor, feePercent, mayOrder, openCharge, notKnown }, ctx) => {
    if (!mayOrder && openCharge !== null) {
      ctx.addIssue({ code: 'custom', path: ['openCharge'], message: 'for an admin alone' });
    }
    namesItsNulls(ctx, notKnown, {
      now: { isNull: feeMinor === null || feePercent === null },
      tax: { isNull: openCharge?.taxMinor === null },
      payment_page: { isNull: openCharge?.paymentUrl === null },
    });
  });

/**
 * The highest total, tax included, that may be charged: `now.totalMinor` of the quote the person saw. Null:
 * none was shown; then the saved card is not charged and the answer is the payment page.
 */
const maxTotalMinor = advertisingAmountSchema.nullable();
export const advertisingBudgetSetInputSchema = z.strictObject({
  ...advertisingBudgetSchema.shape,
  maxTotalMinor,
});

/** Why nothing was charged though the amount was stored (`chargeRefusal` of `@erp/server`). */
export const advertisingChargeRefusalSchema = z.enum([
  'terms_changed',
  'terms_not_ready',
  'staff_stop',
  'platform_stop',
  'stage',
  'not_admin',
  'not_started',
  'above_wanted',
  'no_money_port',
]);
export const advertisingBudgetSetOutputSchema = z
  .strictObject({
    ok,
    /** What this call asks for, the tax in it as soon as `taxMinor` is known; 0: nothing. Null: nobody can say. */
    chargeMinor: advertisingAmountSchema.nullable(),
    /** Null: nobody can say yet (`tax` in `notKnown`). */
    taxMinor: advertisingAmountSchema.nullable(),
    currency: advertisingCurrencySchema,
    /** What has really left the customer, tax included; 0 when the amount was only stored. */
    charged: advertisingAmountSchema,
    /** Null: nothing held the charge back. */
    heldBy: advertisingChargeRefusalSchema.nullable(),
    /** Where to pay the rest. Null: nothing is left to pay, or nobody can say (`payment_page` in `notKnown`). */
    paymentUrl,
    notKnown: z.array(advertisingNotKnownSchema),
  })
  .superRefine(({ chargeMinor, taxMinor, charged, heldBy, paymentUrl: page, notKnown }, ctx) => {
    if (heldBy !== null && (charged > 0 || page !== null)) {
      ctx.addIssue({ code: 'custom', path: ['heldBy'], message: 'held back and charged' });
    }
    // Where nobody can say how much is asked for, nobody can say that nothing is left to pay.
    const isOwed = heldBy === null && (chargeMinor === null || chargeMinor > charged);
    namesItsNulls(ctx, notKnown, {
      now: { isNull: chargeMinor === null },
      tax: { isNull: taxMinor === null },
      payment_page: { isNull: page === null, fine: !isOwed },
    });
  });
/** The one list of `budget.quote`, `budget.set` and the amount of `start`. */
export const advertisingBudgetSetErrorSchema = z.enum([
  'ceiling',
  'below_minimum',
  'fee_not_set',
  'currency',
  'no_customer',
  // The total is above `maxTotalMinor`: nothing was charged.
  'total_changed',
]);
/** What stands beside `total_changed`. In the issue of `VALIDATION`, `message` holds the digits of the total. */
export const advertisingTotalChangedSchema = z.strictObject({
  path: z.literal('maxTotalMinor'),
  code: advertisingBudgetSetErrorSchema.extract(['total_changed']),
  /** The new total, tax included, in the currency of the call. */
  totalMinor: advertisingAmountSchema,
});

// `start`, `stop`, `running`, `status`

/** Accepts the terms, stores the amount, charges and starts, in one call. */
export const advertisingStartInputSchema = z.strictObject({
  termsVersion,
  /** Left out only to take newer terms while advertising runs; else `no_budget`. */
  amount: advertisingBudgetSchema.optional(),
  /** Left out: as null. */
  maxTotalMinor: maxTotalMinor.optional(),
  /** Only this platform; left out: all. */
  only: advertisingPlatformSchema.optional(),
});
export const advertisingStartOutputSchema = z
  .strictObject({
    /** `starting`: accepted and not paid yet; the same call goes on from there. */
    state: advertisingStateSchema,
    /** What has really left the customer, tax included. */
    charged: advertisingAmountSchema,
    /** Null: nothing is left to pay, or nobody can say (`payment_page` in `notKnown`). */
    paymentUrl,
    notKnown: z.array(advertisingNotKnownSchema),
  })
  .superRefine(({ state, charged, paymentUrl: page, notKnown }, ctx) => {
    const isOwed = state === 'starting' && charged === 0;
    namesItsNulls(ctx, notKnown, { payment_page: { isNull: page === null, fine: !isOwed } });
  });
/** Refusals of `start` alone; somebody who is no admin gets `FORBIDDEN`. */
export const advertisingStartOwnErrorSchema = z.enum([
  'terms_changed',
  'terms_not_ready',
  'no_budget',
  'stopped_by_staff',
  'platform_stop',
  'stage',
  // The last stop is not through yet.
  'stopping',
  'above_wanted',
  'no_money_port',
]);
export const advertisingStartErrorSchema = z.union([
  advertisingStartOwnErrorSchema,
  advertisingBudgetSetErrorSchema,
]);

export const advertisingStopInputSchema = z.strictObject({ refundNow: z.boolean().optional() });
export const advertisingStopOutputSchema = z.strictObject({
  state: advertisingStateSchema,
  /** How many campaigns are being paused. */
  pausing: count,
});

/** What a customer needs to stop, at every stage and without the feature: no amount and no name. */
export const advertisingRunningInputSchema = nothing;
export const advertisingRunningOutputSchema = z.strictObject({
  state: advertisingStateSchema,
  /** How many campaigns run. */
  running: count,
  /** How many are being paused. */
  stopping: count,
  /** Why it does not run, or not all of it; never what staff wrote. Null: nothing stopped it. */
  reason: z.enum(['stopped', 'unpaid', 'feature_off', 'limit']).nullable(),
  /** Accounts whose campaigns go on until somebody stops them at the platform. */
  notStoppable: z.array(
    z.strictObject({ accountId: advertisingIdSchema, platform: advertisingPlatformSchema }),
  ),
  /** False only where `stop` itself would be refused. */
  mayStop: z.boolean(),
});

/** What somebody must do; `platform` null: a need of no platform (part 39: `mailbox`). */
export const advertisingNeedSchema = z.strictObject({
  code: advertisingCodeSchema,
  platform: advertisingPlatformSchema.nullable(),
  /**
   * What it is about. It may be the id of a request that has no account yet, so it need not be in
   * `accounts` of `status`. Null: it is about no single account.
   */
  accountId: advertisingIdSchema.nullable(),
  /** Our own name of the campaign or account, one line of plain text. Null: there is none to show. */
  name: z
    .string()
    .max(200)
    .regex(/^[^\p{Cc}\p{Cs}\p{Zl}\p{Zp}]+$/u)
    .nullable(),
  /** Where at the platform it is done: built by us, never a payment page. Null: it is done here. */
  link: needLink.nullable(),
});
export const advertisingStatusInputSchema = nothing;
export const advertisingStatusOutputSchema = z.strictObject({
  state: advertisingStateSchema,
  platforms: z.array(
    z.strictObject({
      platform: advertisingPlatformSchema,
      /** Without an account: `preparing`, `waiting_for_you` or `not_used`. */
      state: z.enum(['running', 'preparing', 'waiting_for_you', 'not_used', 'paused']),
      /** Why it is paused or waits. Null: it does neither, or nobody can say why. */
      because: advertisingCodeSchema.nullable(),
    }),
  ),
  needs: z.array(advertisingNeedSchema),
  /** A code: what staff wrote about a stop is not the tenant's to read. Null: it is not paused. */
  pausedBecause: advertisingCodeSchema.nullable(),
  /** Only staff can end the stop. */
  stoppedByStaff: z.boolean(),
  /** The one platform chosen at the start. Null: all. */
  only: advertisingPlatformSchema.nullable(),
  /** Every account that is not closed; `accounts.disconnect` takes its `accountId`. */
  accounts: z.array(
    z
      .strictObject({
        accountId: advertisingIdSchema,
        platform: advertisingPlatformSchema,
        origin: z.enum(['managed', 'connected']),
        name: accountName,
        status: z.enum(['requested', 'active', 'lost_access']),
        /** Null: none was chosen yet. */
        identity: advertisingIdentitySchema.nullable(),
        /** Null: a connected account. */
        protection: advertisingProtectionSchema.nullable(),
      })
      .refine(advertisingProtectionFits, 'a managed account has a protection, no other one'),
  ),
  /** When the figures were read, the oldest of all accounts. Null: one was never read. */
  figuresReadAt: instant.nullable(),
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
  /** Null, as the next: there was none, or no figure was read. */
  costPerLeadMinor: advertisingAmountSchema.nullable(),
  costPerCustomerMinor: advertisingAmountSchema.nullable(),
});
export type AdvertisingReportRow = z.infer<typeof advertisingReportRowSchema>;
/** A row as the procedure answers it. */
export const advertisingResultsRowSchema = advertisingReportRowSchema.extend({
  /**
   * Our fee on it, not part of `spendMinor`; 0 where only connected accounts spent. Null: a managed account
   * spent, and nobody can say what the fee is.
   */
  feeMinor: advertisingAmountSchema.nullable(),
  /** False: no figure was read for it; its spending, fee, views and clicks are 0 and not shown. */
  known: z.boolean(),
});
export type AdvertisingResultsRow = z.infer<typeof advertisingResultsRowSchema>;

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
/**
 * The report as `adsReport` of `@erp/server` answers it until its rows are `AdvertisingResultsRow`: here a
 * fee nobody knows is 0. No procedure answers it; `results` answers the whole form below.
 */
export const advertisingResultsOutputSchema = z.strictObject({
  rows: z.array(advertisingReportRowSchema),
  /** The last day the figures of every account are complete for; null: one was never read. */
  figuresThrough: advertisingDaySchema.nullable(),
  /** Whether `leads` were counted in the tenant's CRM or by the platforms. */
  leadsFrom: z.enum(['crm', 'platform']),
});
/** What `results` answers. */
export const advertisingResultsAnswerSchema = advertisingResultsOutputSchema
  .extend({
    rows: z.array(advertisingResultsRowSchema),
    /** False: nobody can say how many customers there were; `customers` of the rows is then not shown. */
    customersKnown: z.boolean(),
    /**
     * What was read of all rows, in one currency by the rates frozen for their months. Null: nobody can say,
     * because a rate is missing or no row has a figure.
     */
    total: z
      .strictObject({
        spendMinor: advertisingAmountSchema,
        /** Null: the fee of a part is not known, so the sum is not either; `spendMinor` still is. */
        feeMinor: advertisingAmountSchema.nullable(),
        currency: advertisingCurrencySchema,
      })
      .nullable(),
    /** When the figures were read, the oldest of all accounts. Null: one was never read. */
    figuresReadAt: instant.nullable(),
  })
  .superRefine(({ rows, total }, ctx) => {
    if (total === null) return;
    const refuse = (member: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: ['total', member], message });
    if (total.feeMinor !== null && rows.some(({ feeMinor }) => feeMinor === null)) {
      refuse('feeMinor', 'a sum with a part nobody knows');
    }
    if (rows.length > 0 && rows.every(({ known }) => !known)) {
      refuse('spendMinor', 'a sum of figures nobody read');
    }
  });
export type AdvertisingResultsAnswer = z.infer<typeof advertisingResultsAnswerSchema>;
/** The days begin before those kept. In the issue of `VALIDATION`, `message` holds `firstKept`. */
export const advertisingResultsErrorSchema = z.strictObject({
  path: z.literal('from'),
  code: z.literal('DAYS_NOT_KEPT'),
  /** The first day that can be asked for. */
  firstKept: advertisingDaySchema,
});

// `accounts.*`

export const advertisingAccountsConnectInputSchema = z.strictObject({
  connectionId: advertisingIdSchema,
  externalId: advertisingExternalIdSchema,
  /** Null: the platform has none above this account. */
  parentExternalId: advertisingExternalIdSchema.nullable(),
});
export const advertisingAccountsConnectOutputSchema = z.strictObject({
  accountId: advertisingIdSchema,
});
export const advertisingAccountsConnectErrorSchema = z.enum([
  'account_in_use',
  'not_usable',
  'currency_unknown',
  'feature_off',
]);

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
  identities: z.array(advertisingIdentitySchema),
  /** True: a list was not ready, so what is missing here may be there; ask again. */
  again: z.boolean(),
});

export const advertisingAccountsIdentityInputSchema = z.strictObject({
  platform: advertisingPlatformSchema,
  connectionId: advertisingIdSchema,
  identityId: advertisingExternalIdSchema,
});
export const advertisingAccountsIdentityOutputSchema = z.strictObject({ ok });
export const advertisingAccountsIdentityErrorSchema = z.enum([
  'not_found',
  'account_in_use',
  'refused',
]);

export const advertisingAccountsDisconnectInputSchema = z.strictObject({
  accountId: advertisingIdSchema,
});
export const advertisingAccountsDisconnectOutputSchema = z.strictObject({ pausing: count });
