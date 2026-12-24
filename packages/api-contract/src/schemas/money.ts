// The Zod forms of part 14's money types (docs/design/part-14.md 4.3): the legal entity, the money
// context a form reads, the manual rate, the country packs of the entities (P10), and the inputs of
// `money.entities.*`. Codes are plain strings here (at most the shape of a currency code where one
// is required): this package may not import the money package nor `@erp/country-packs`
// (`.dependency-cruiser.cjs`), so the rule checks (known currency, country, time zone, VAT number,
// lengths) stay in the server (`packages/server/src/money/entities.ts`).
import { z } from 'zod';

/** The shape of an ISO 4217 code; whether the code is known is the server's check. */
const currencyCode = z.string().regex(/^[A-Z]{3}$/);

export const entityAddressSchema = z.strictObject({
  line1: z.string().optional(),
  line2: z.string().optional(),
  postalCode: z.string().optional(),
  city: z.string().optional(),
  region: z.string().optional(),
});

/** The full entity (tax number, address): answered to admins only (`money.entities.*`). */
export const legalEntitySchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  legalName: z.string(),
  country: z.string().nullable(),
  registrationNumber: z.string(),
  vatNumber: z.string(),
  address: z.object({
    line1: z.string().optional(),
    line2: z.string().optional(),
    postalCode: z.string().optional(),
    city: z.string().optional(),
    region: z.string().optional(),
  }),
  baseCurrency: z.string(),
  rateType: z.string(),
  fiscalYearStartMonth: z.number().int(),
  timeZone: z.string(),
  isDefault: z.boolean(),
  archivedAt: z.string().nullable(),
  currencyLockedAt: z.string().nullable(),
  version: z.number().int(),
});

/** What every member reads of an entity: no tax number, no address. */
export const moneyContextEntitySchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  baseCurrency: z.string(),
  timeZone: z.string(),
  fiscalYearStartMonth: z.number().int(),
  isDefault: z.boolean(),
  archived: z.boolean(),
});

/**
 * `money.context`: the entities (names only), the default entity, the base currency (the default
 * entity's, `USD` without one) and the usable currencies.
 */
export const moneyContextSchema = z.object({
  entities: z.array(moneyContextEntitySchema),
  defaultEntityId: z.string().nullable(),
  baseCurrency: z.string(),
  currencies: z.array(z.string()),
});

/** A manual exchange rate of the tenant (`money.rates.*`, T14ES06). */
export const manualRateSchema = z.object({
  rateType: z.string(),
  base: z.string(),
  quote: z.string(),
  day: z.string(),
  rate: z.string(),
  note: z.string(),
  createdBy: z.string().nullable(),
  updatedAt: z.string(),
});

/** The members of an entity a caller may set; `patch` of an update holds any of them. */
const entityMembers = {
  code: z.string(),
  name: z.string(),
  baseCurrency: currencyCode,
  legalName: z.string().optional(),
  country: z.string().nullable().optional(),
  registrationNumber: z.string().optional(),
  vatNumber: z.string().optional(),
  address: entityAddressSchema.optional(),
  rateType: z.string().optional(),
  fiscalYearStartMonth: z.number().int().optional(),
  timeZone: z.string().optional(),
};

export const entityCreateInputSchema = z.strictObject(entityMembers);
export const entityPatchSchema = z.strictObject({
  ...entityMembers,
  code: entityMembers.code.optional(),
  name: entityMembers.name.optional(),
  baseCurrency: entityMembers.baseCurrency.optional(),
});
export const entityUpdateInputSchema = z.strictObject({
  id: z.string(),
  expectedVersion: z.number().int(),
  patch: entityPatchSchema,
});
export const entitySetArchivedInputSchema = z.strictObject({
  id: z.string(),
  archived: z.boolean(),
});
export const entitySetDefaultInputSchema = z.strictObject({ id: z.string() });

export const entityListSchema = z.object({
  entities: z.array(legalEntitySchema),
  /** The number of entities not archived the tenant may hold. */
  limit: z.number().int(),
});

/**
 * `money.currencies.list` and `set`: the tenant's own list (`enabled`, in its order) and the codes
 * a money value may be entered in (`usable`: the list with the entities' base currencies in front).
 */
export const currencyListSchema = z.object({
  enabled: z.array(z.string()),
  usable: z.array(z.string()),
});
/** The whole new list; the rules (at most 50, known codes, no repeat) are the server's. */
export const currenciesSetInputSchema = z.strictObject({ codes: z.array(z.string()) });

/** `money.rates.list`: filters, a cursor from the page before, `limit` 1 to 200 (default 50). */
export const ratesListInputSchema = z
  .strictObject({
    rateType: z.string().optional(),
    base: z.string().optional(),
    quote: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    cursor: z.string().max(400).optional(),
    limit: z.number().int().optional(),
  })
  .optional();
export const ratesListSchema = z.object({
  rates: z.array(manualRateSchema),
  nextCursor: z.string().nullable(),
});

/** `money.rates.table`: all three optional; the server's defaults and checks apply. */
export const ratesTableInputSchema = z
  .strictObject({
    base: z.string().optional(),
    day: z.string().optional(),
    rateType: z.string().optional(),
  })
  .optional();
/** One currency's rate against `base`: 1 unit of the currency is `rate` units of `base`. */
export const tableRateSchema = z.object({
  rate: z.string(),
  day: z.string(),
  source: z.enum(['manual', 'ecb']),
  stale: z.boolean(),
});
export const ratesTableSchema = z.object({
  base: z.string(),
  day: z.string(),
  rateType: z.string(),
  rates: z.record(z.string(), tableRateSchema),
  missing: z.array(z.string()),
});

/** The key of one manual rate; `rateType` defaults to `spot`. */
const rateKey = {
  rateType: z.string().optional(),
  base: z.string(),
  quote: z.string(),
  day: z.string(),
};
/** `money.rates.set`: the rate as a decimal string, never a number. */
export const rateSetInputSchema = z.strictObject({
  ...rateKey,
  rate: z.string(),
  note: z.string().optional(),
});
export const rateRemoveInputSchema = z.strictObject(rateKey);
/** What `money.rates.remove` answers: the four keys of the removed row. */
export const rateKeySchema = z.object({
  rateType: z.string(),
  base: z.string(),
  quote: z.string(),
  day: z.string(),
});

/** An entity id a caller sends to `money.packs.*`; the server answers a malformed one `NOT_FOUND`. */
const entityIdInput = z.string().max(200);
/** Per part of a pack, the pack version it was last applied at. */
const packParts = z.record(z.string(), z.string());

export const packListInputSchema = z.strictObject({}).optional();
/** `money.packs.list`: the country packs the platform ships; the same for every tenant. */
export const packListSchema = z.object({
  packs: z.array(
    z.object({
      id: z.string(),
      /** A language map. */
      name: z.record(z.string(), z.string()),
      countries: z.array(z.string()),
      version: z.string(),
      /** `regime` and `engine` are null for a pack without tax data. */
      regime: z.string().nullable(),
      engine: z.string().nullable(),
    }),
  ),
});

export const packStatusInputSchema = z
  .strictObject({ legalEntityId: entityIdInput.optional() })
  .optional();
/** Where an entity stands with the pack of its country. */
export const packStatusSchema = z.object({
  legalEntityId: z.string(),
  country: z.string().nullable(),
  packId: z.string().nullable(),
  status: z.enum(['ready', 'not_applied', 'outdated', 'no_pack', 'no_country']),
  /** What was applied of the pack `packId`; `version` is the pack's. */
  applied: z.object({ version: z.string(), parts: packParts, appliedAt: z.string() }).nullable(),
  latestVersion: z.string().nullable(),
  /** The `expectedVersion` of an apply; 0 before the first one. */
  rowVersion: z.number().int(),
});

/** The form of the country is the server's check (`invalid_country`). */
export const packDefaultsInputSchema = z.strictObject({ country: z.string() });
/** What a new entity of the country starts from; without a pack only the months are set. */
export const packDefaultsSchema = z.object({
  packId: z.string().nullable(),
  currency: z.string().nullable(),
  timeZone: z.string().nullable(),
  fiscalYearStartMonth: z.number().int(),
  allowedStartMonths: z.array(z.number().int()),
  locale: z
    .object({
      language: z.string(),
      numberLocale: z.string(),
      dateFormat: z.string(),
      currency: z.string(),
      timeZone: z.string(),
      weekStart: z.number().int(),
    })
    .nullable(),
});

export const packApplyInputSchema = z.strictObject({
  legalEntityId: entityIdInput,
  expectedVersion: z.number().int().optional(),
});
/** The stored row of an entity's applied pack; `version` is the row's, `packVersion` the pack's. */
export const appliedPackSchema = z.object({
  legalEntityId: z.string(),
  packId: z.string(),
  packVersion: z.string(),
  parts: packParts,
  appliedAt: z.string(),
  appliedBy: z.string().nullable(),
  version: z.number().int(),
});

/** `money.numbering.list`: the counters of one record type, or of every type. */
export const numberCountersInputSchema = z
  .strictObject({ typeId: z.string().optional() })
  .optional();
export const numberCountersSchema = z.object({
  counters: z.array(
    z.object({
      typeId: z.string(),
      fieldId: z.string(),
      /** Empty for a field without a pattern, else `<period>|<per>`. */
      scope: z.string(),
      nextValue: z.number().int(),
      /** The text the next number would have. */
      sample: z.string(),
    }),
  ),
  /** Whether the answer's bound left out a counter the caller may see. */
  more: z.boolean(),
});
/** `money.numbering.setNext`: the field and the scope are judged by the server. */
export const numberCounterSetInputSchema = z.strictObject({
  fieldId: z.string(),
  scope: z.string(),
  next: z.number().int().min(1).max(999_999_999_999),
});
export const numberCounterSetSchema = z.object({
  fieldId: z.string(),
  scope: z.string(),
  nextValue: z.number().int(),
});

export type LegalEntityJson = z.infer<typeof legalEntitySchema>;
export type MoneyContext = z.infer<typeof moneyContextSchema>;
export type ManualRate = z.infer<typeof manualRateSchema>;
export type CurrencyList = z.infer<typeof currencyListSchema>;
export type RatesTable = z.infer<typeof ratesTableSchema>;
export type PackList = z.infer<typeof packListSchema>;
export type PackStatus = z.infer<typeof packStatusSchema>;
export type PackDefaults = z.infer<typeof packDefaultsSchema>;
export type AppliedPack = z.infer<typeof appliedPackSchema>;
