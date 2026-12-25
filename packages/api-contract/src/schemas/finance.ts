// The Zod forms of `finance.*` (docs/design/part-15.md R1 and 4.5): the tax codes of the country
// pack, the tax settings and tax registrations of a legal entity, VAT number checks, and the alerts
// of the sales tax thresholds (R6). Codes, countries, schemes, statuses and days are bounded strings
// here: this package may not import the tax package nor `@erp/country-packs`, so their lists and
// rules stay in the server (`packages/server/src/finance/`), which refuses with `VALIDATION`. No
// input has a member for a rate: rates are the pack's alone (Q15.38).
import { z } from 'zod';

/** An id a caller sends; the server answers a malformed one `NOT_FOUND`. */
const idInput = z.string().max(200);
/** A code, a country, a scheme, a status or a day. */
const word = z.string().max(40);
/** A language map. */
const languageMap = z.record(z.string(), z.string());
const version = z.number().int();

// ---------- tax codes ----------

export const taxCodesListInputSchema = z.strictObject({
  legalEntityId: idInput,
  /** `YYYY-MM-DD`; today where the entity is when left out. */
  day: word.optional(),
});
/** A code of the entity's pack as it stands on the day asked for. */
export const listedTaxCodeSchema = z.object({
  id: z.string(),
  code: word,
  name: languageMap,
  category: word,
  rateClass: word,
  country: word,
  /** A decimal in percent; `'0'` when a provider rates the code. */
  rate: z.string(),
  exemptionCode: z.string().optional(),
  exemptionText: languageMap.optional(),
  packId: z.string(),
  packVersion: z.string(),
  purchaseKind: word.optional(),
  providerRated: z.boolean(),
  /** `sales`, `purchases` or `both`. */
  appliesTo: word,
  /** Whether the entity's settings offer the code in forms. */
  offered: z.boolean(),
  source: z.literal('pack'),
});
export const taxCodesListSchema = z.object({
  packId: z.string(),
  packVersion: z.string(),
  day: word,
  codes: z.array(listedTaxCodeSchema),
});

// ---------- tax settings ----------

export const taxSettingsGetInputSchema = z.strictObject({ legalEntityId: idInput });
export const taxSettingsSchema = z.object({
  legalEntityId: z.string(),
  packId: z.string(),
  packVersion: z.string(),
  /** Null: every code of the pack. */
  offeredCodes: z.array(word).nullable(),
  defaultSalesCode: word.nullable(),
  defaultPurchaseCode: word.nullable(),
  exemptionOptions: z.array(z.string()),
  /** Stored codes and exemptions the pack does not have. */
  dropped: z.array(z.string()),
  /** 0 while the entity has no settings of its own: these are the pack's defaults. */
  version,
  updatedAt: z.string().nullable(),
});
/** A member left out stays as it is. */
export const taxSettingsSetInputSchema = z.strictObject({
  legalEntityId: idInput,
  expectedVersion: version,
  /** Null: every code of the pack. */
  offeredCodes: z.array(word).max(200).nullable().optional(),
  /** Null: the pack's default. */
  defaultSalesCode: word.nullable().optional(),
  defaultPurchaseCode: word.nullable().optional(),
  exemptionOptions: z.array(word).max(100).optional(),
});

// ---------- tax registrations ----------

export const taxRegistrationSchema = z.object({
  id: z.string(),
  legalEntityId: z.string(),
  country: word,
  /** A state of the United States, only under `us_sales_tax`. */
  region: word.nullable(),
  scheme: word,
  vatNumber: z.string(),
  /** Both days are included; `validTo` null: open. */
  validFrom: word,
  validTo: word.nullable(),
  version,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const taxRegistrationsListInputSchema = z.strictObject({ legalEntityId: idInput });
export const taxRegistrationsListSchema = z.object({
  registrations: z.array(taxRegistrationSchema),
});
/** The length of a VAT number is the server's check; this only bounds what it reads. */
const vatNumberInput = z.string().max(200);
export const taxRegistrationCreateInputSchema = z.strictObject({
  legalEntityId: idInput,
  country: word,
  region: word.nullable().optional(),
  scheme: word,
  vatNumber: vatNumberInput.optional(),
  validFrom: word,
  validTo: word.nullable().optional(),
});
/** Entity, country, region and scheme cannot change; `validTo: null` opens the registration again. */
export const taxRegistrationUpdateInputSchema = z.strictObject({
  id: idInput,
  expectedVersion: version,
  patch: z.strictObject({
    vatNumber: vatNumberInput.optional(),
    validFrom: word.optional(),
    validTo: word.nullable().optional(),
  }),
});
export const taxRegistrationRemoveInputSchema = z.strictObject({ id: idInput });
export const taxRegistrationRemovedSchema = z.object({ removed: z.literal(true) });

// ---------- VAT number checks ----------

export const vatCheckInputSchema = z.strictObject({
  /** With its country prefix. */
  vatNumber: vatNumberInput,
  /** The entity that asks: VIES ties its request identifier to that entity's own number. */
  legalEntityId: idInput.optional(),
});
export const vatCheckSchema = z.object({
  /** `valid`, `invalid` or `unavailable`. */
  status: word,
  country: word,
  /** Without its prefix. */
  number: z.string(),
  name: z.string(),
  address: z.string(),
  requestIdentifier: z.string(),
  checkedAt: z.string(),
  /** `vies` or `fixture`; null when VAT checks are switched off and nobody was asked. */
  source: word.nullable(),
});
export const vatHistoryInputSchema = z.strictObject({ vatNumber: vatNumberInput });
/** Newest first. */
export const vatHistorySchema = z.object({ checks: z.array(vatCheckSchema) });

// ---------- sales tax thresholds of the US states (`finance.nexus`) ----------

/** A company reached the threshold of a state in a period; it holds no amount and no count. */
export const nexusAlertSchema = z.object({
  id: z.string(),
  legalEntityId: z.string(),
  /** The two-letter code of the state. */
  region: word,
  /** Days; both days of the period are included. */
  reachedOn: word,
  periodFrom: word,
  periodTo: word,
  packVersion: z.string(),
  /** ISO, UTC; null while the alert is open. */
  acknowledgedAt: z.string().nullable(),
  /** The user who closed it. */
  acknowledgedBy: z.string().nullable(),
});
export const nexusAcknowledgeInputSchema = z.strictObject({ alertId: idInput });

export type TaxCodesList = z.infer<typeof taxCodesListSchema>;
export type TaxSettingsJson = z.infer<typeof taxSettingsSchema>;
export type TaxRegistrationJson = z.infer<typeof taxRegistrationSchema>;
export type VatCheckJson = z.infer<typeof vatCheckSchema>;
export type NexusAlertJson = z.infer<typeof nexusAlertSchema>;
