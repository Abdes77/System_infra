// The Zod forms of `finance.*` (docs/design/part-15.md R1, R5 and 4.5): the tax codes of the
// country pack, the tax settings, tax registrations and tax provider account of a legal entity, and
// VAT number checks. Codes, countries, schemes, statuses and days are bounded strings here: this
// package may not import the tax package nor `@erp/country-packs`, so their lists and rules stay in
// the server (`packages/server/src/finance/`), which refuses with `VALIDATION`. No input has a
// member for a rate: rates are the pack's alone (Q15.38).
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

// ---------- the tax provider's account ----------

export const taxProviderAccountGetInputSchema = z.strictObject({ legalEntityId: idInput });
export const taxProviderAccountSetInputSchema = z.strictObject({
  legalEntityId: idInput,
  /** The public id of the company's Stripe account; no secret. */
  accountRef: z.string().regex(/^acct_[A-Za-z0-9]{8,64}$/),
  expectedVersion: version,
});
export const taxProviderAccountSchema = z.object({
  legalEntityId: z.string(),
  provider: word,
  /** Null while none is stored. */
  accountRef: z.string().nullable(),
  /** 0 before the first one; above 0 without one after a restore. A set sends what was read. */
  version,
});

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

export type TaxCodesList = z.infer<typeof taxCodesListSchema>;
export type TaxSettingsJson = z.infer<typeof taxSettingsSchema>;
export type TaxRegistrationJson = z.infer<typeof taxRegistrationSchema>;
export type TaxProviderAccountJson = z.infer<typeof taxProviderAccountSchema>;
export type VatCheckJson = z.infer<typeof vatCheckSchema>;

// ---------- period locks (4.4) ----------
// Days, areas and reasons are plain strings; `packages/server/src/finance/periods.ts` refuses a
// wrong one with `VALIDATION`.

/** One lock: the days of the company up to and including `lockedThrough` are closed for `area`. */
export const periodLockSchema = z.object({
  legalEntityId: z.string(),
  area: z.string(),
  lockedThrough: z.string(),
  /** Why it was last reopened; empty after a lock. */
  reason: z.string(),
  version: z.number().int(),
});

/** `finance.periods.list`: every company's locks, or one's; an unknown company has none. */
export const periodsListInputSchema = z
  .strictObject({ legalEntityId: z.string().optional() })
  .optional();
export const periodsListSchema = z.object({
  locks: z.array(periodLockSchema),
  /** What a lock may name: the known areas, then any other the tenant's locks hold. */
  areas: z.array(z.string()),
});

/** `expectedVersion`: the version the caller saw, 0 for "no lock yet"; left out, it is not checked. */
export const periodLockInputSchema = z.strictObject({
  legalEntityId: z.string(),
  area: z.string(),
  through: z.string(),
  expectedVersion: z.number().int().optional(),
});
export const periodReopenInputSchema = z.strictObject({
  legalEntityId: z.string(),
  area: z.string(),
  through: z.string(),
  reason: z.string(),
  expectedVersion: z.number().int(),
});

export type PeriodLockJson = z.infer<typeof periodLockSchema>;
