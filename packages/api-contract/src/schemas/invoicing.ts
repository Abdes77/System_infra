// The Zod forms of part 15's invoicing types (docs/design/part-15.md 4.6): the settings of a legal
// entity and the inputs of `invoicing.settings.*`. The bounds here only keep an input small: they
// lie above the limits of the rules (3 accounts, 1,000 characters of footer, check digits, pages of
// the published configuration), so what a person can get wrong is refused by the server with its
// path and code (`packages/server/src/invoicing/settings.ts`).
import { z } from 'zod';

/** An id as sent. Its form is the server's check: a malformed one is `NOT_FOUND`. */
const idSchema = z.string().max(100);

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

export type InvoicingSettingsJson = z.infer<typeof invoicingSettingsSchema>;
export type InvoicingSettingsPatchInput = z.infer<typeof invoicingSettingsPatchSchema>;
