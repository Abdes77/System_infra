// The Zod forms of part 15's invoicing types (docs/design/part-15.md 4.6): the figures of an
// invoice, the settings of a legal entity and the inputs of `invoicing.settings.*`. The bounds here
// only keep an input small: they lie above the limits of the rules (3 accounts, 1,000 characters of
// footer, check digits, pages of the published configuration), so what a person can get wrong is
// refused by the server with its path and code (`packages/server/src/invoicing/settings.ts`).
import { z } from 'zod';
import { recordRowSchema } from './records.ts';

/** An id as sent. Its form is the server's check: a malformed one is `NOT_FOUND`. */
const idSchema = z.string().max(100);

export const invoicingCalculateInputSchema = z.strictObject({ id: idSchema });

/** What an invoice amounts to; amounts are minor units of `currency`, rates are per cent. */
export const invoicingCalculationSchema = z.object({
  currency: z.string(),
  /** The day whose rates apply, `YYYY-MM-DD`. */
  taxPoint: z.string(),
  /** In the order of the document. A line with an `issue` has no tax, and a net only where one is known. */
  lines: z.array(
    z.object({
      id: z.string(),
      net: z.number().int().nullable(),
      category: z.string().nullable(),
      rate: z.string().nullable(),
      /** The code the rules decided, which may differ from the one chosen on the line. */
      taxCode: z.string().nullable(),
      /** Why; null on a posted document and on a credit note. */
      reason: z.string().nullable(),
      issue: z.string().optional(),
    }),
  ),
  /** One row per tax category and rate; per line and jurisdiction for the tax of a provider. */
  breakdown: z.array(
    z.object({
      category: z.string(),
      rate: z.string(),
      /** Null when lines of several codes share the row. */
      taxCode: z.string().nullable(),
      taxable: z.number().int(),
      tax: z.number().int(),
      exemptionCode: z.string().nullable(),
      /** In one language, as the document prints it. */
      exemptionText: z.string().nullable(),
    }),
  ),
  /**
   * The tax comes from a tax provider and is not known: the tax and the total are null, never 0. The
   * net is given where it can be told. Absent, like `jurisdictions`, where the tax is that of our own
   * rules, which is never pending.
   */
  taxPending: z.boolean().optional(),
  /**
   * The tax of a provider summed per jurisdiction, tax code and rate; `level` is null for what no
   * jurisdiction taxes. Empty while the tax is pending.
   */
  jurisdictions: z
    .array(
      z.object({
        level: z.string().nullable(),
        region: z.string().nullable(),
        name: z.string().nullable(),
        code: z.string().nullable(),
        taxCode: z.string(),
        category: z.string(),
        rate: z.string(),
        taxable: z.number().int(),
        tax: z.number().int(),
      }),
    )
    .optional(),
  /** Null, like the others, while an issue stands against the figures. */
  netTotal: z.number().int().nullable(),
  taxTotal: z.number().int().nullable(),
  total: z.number().int().nullable(),
  /** What a posting would refuse; the path of a line is `lines.<id>`. */
  issues: z.array(z.object({ path: z.string(), code: z.string() })),
});

/** The most languages a footer has; the server's rules leave their number open. */
export const INVOICING_FOOTER_LANGUAGES_MAX = 50;

export const invoicingAccountKindSchema = z.enum(['iban', 'bankgiro', 'plusgiro']);

/** The settings of an entity; `version` 0 and `updatedAt` null until the first save. */
export const invoicingSettingsSchema = z.object({
  legalEntityId: z.string(),
  paymentTermsDays: z.number().int(),
  accounts: z.array(
    z.object({
      kind: invoicingAccountKindSchema,
      /** Without spaces and hyphens. */
      account: z.string(),
      bic: z.string().optional(),
    }),
  ),
  ocr: z.boolean(),
  /** `scheme:id`, or empty. */
  peppolId: z.string(),
  /** Null for the built-in page; an id that is no longer published is answered as stored. */
  printPageId: z.string().nullable(),
  emailPageId: z.string().nullable(),
  /** Language to text. */
  footer: z.record(z.string(), z.string()),
  version: z.number().int(),
  updatedAt: z.string().nullable(),
});

export const invoicingSettingsGetInputSchema = z.strictObject({ legalEntityId: idSchema });

/** Only the members sent are written. */
export const invoicingSettingsPatchSchema = z.strictObject({
  paymentTermsDays: z.number().optional(),
  accounts: z
    .array(
      z.strictObject({
        kind: invoicingAccountKindSchema,
        account: z.string().max(100),
        bic: z.string().max(100).optional(),
      }),
    )
    .max(20)
    .optional(),
  ocr: z.boolean().optional(),
  peppolId: z.string().max(200).optional(),
  printPageId: idSchema.nullable().optional(),
  emailPageId: idSchema.nullable().optional(),
  footer: z
    .record(z.string().max(35), z.string().max(4000))
    .refine((map) => Object.keys(map).length <= INVOICING_FOOTER_LANGUAGES_MAX)
    .optional(),
});

/** `expectedVersion` is the version read; it may be left out only until the first save. */
export const invoicingSettingsSetInputSchema = z.strictObject({
  legalEntityId: idSchema,
  expectedVersion: z.number().int().min(0).optional(),
  patch: invoicingSettingsPatchSchema,
});

/**
 * `exchangeRate`: units of the company's currency for one of the invoice's, as decimal text.
 * `expectedTotal`: the total the person was shown, in minor units. A screen always sends it;
 * a call of the assistant without it is refused.
 */
export const invoicingPostInputSchema = z.strictObject({
  id: idSchema,
  expectedVersion: z.number().int(),
  commandId: z.string().uuid(),
  exchangeRate: z.string().max(30).optional(),
  expectedTotal: z.strictObject({ amount: z.number(), currency: z.string().max(10) }).optional(),
});

/** Not posted: a draft that waits until the tax provider of its company answers. */
export const invoicingWaitingSchema = z.object({
  status: z.literal('waiting_tax_provider'),
  /** Of the draft now. */
  version: z.number().int(),
  /** ISO, UTC. */
  nextAttemptAt: z.string(),
});
/** The posted record as the caller may read it, or the draft that waits. */
export const invoicingPostOutputSchema = z.union([invoicingWaitingSchema, recordRowSchema]);

export const invoicingCreditInputSchema = z.strictObject({
  id: idSchema,
  commandId: z.string().uuid(),
});
/** The draft that was made. */
export const invoicingCreditOutputSchema = z.object({ id: z.string() });

export const invoicingPaymentMethodSchema = z.enum(['bank', 'card', 'cash', 'other']);

/** Money paid on an invoice or, with a negative amount, paid back. A voided one does not count. */
export const invoicingPaymentSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  /** `YYYY-MM-DD` */
  paidOn: z.string(),
  /** Minor units. */
  amount: z.object({ amount: z.number().int(), currency: z.string() }),
  method: invoicingPaymentMethodSchema,
  reference: z.string(),
  note: z.string(),
  /** Null, like the reason, for a payment that counts. */
  voidedAt: z.string().nullable(),
  voidReason: z.string().nullable(),
  createdAt: z.string(),
  createdBy: z.string().nullable(),
});

export const invoicingPaymentsListInputSchema = z.strictObject({ documentId: idSchema });
export const invoicingPaymentsListOutputSchema = z.object({
  payments: z.array(invoicingPaymentSchema),
});
/** The server's rules are 500 characters of text and a real day; these only keep an input small. */
export const invoicingPaymentRecordInputSchema = z.strictObject({
  documentId: idSchema,
  paidOn: z.string().max(30),
  amount: z.strictObject({ amount: z.number(), currency: z.string().max(10) }),
  method: invoicingPaymentMethodSchema,
  reference: z.string().max(2000).optional(),
  note: z.string().max(2000).optional(),
  commandId: z.string().uuid(),
});
export const invoicingPaymentVoidInputSchema = z.strictObject({
  id: idSchema,
  reason: z.string().max(2000),
});

export type InvoicingWaitingJson = z.infer<typeof invoicingWaitingSchema>;
export type InvoicingPaymentJson = z.infer<typeof invoicingPaymentSchema>;
export type InvoicingCalculationJson = z.infer<typeof invoicingCalculationSchema>;
export type InvoicingSettingsJson = z.infer<typeof invoicingSettingsSchema>;
export type InvoicingSettingsPatchInput = z.infer<typeof invoicingSettingsPatchSchema>;
