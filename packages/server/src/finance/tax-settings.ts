// The tax settings of a legal entity (design part 15, R1): the row of `tenant.tax_entity_settings`
// (migration 1500) and the rules on it that need no database. `./tax.ts` reads and sets it, the
// applier `../packs/tax.ts` installs it. The packs module loads that applier and so this file,
// which therefore never imports the packs module.
//
// `offeredCodes` null means every code of the pack. A null default follows the pack's own default,
// also when a later pack version changes it. `knownCodes` are the pack's codes the choice was made
// from: a pack code outside them is new to the company, one inside them and not offered was left out.
import type { CountryPack } from '@erp/country-packs';
import type { TenantReadTx, TenantWriteTx } from '@erp/db';

/** The stored row, unchanged: it may name codes this pack version does not have. */
export interface TaxSettingsRow {
  packId: string;
  offeredCodes: string[] | null;
  defaultSalesCode: string | null;
  defaultPurchaseCode: string | null;
  exemptionOptions: string[];
  knownCodes: string[];
  version: number;
  /** UTC, ISO 8601. */
  updatedAt: string;
}
/** What a change of the row writes. */
export type TaxSettingsValues = Omit<TaxSettingsRow, 'version' | 'updatedAt'>;

/** The settings as callers get them, judged against the shipped pack. */
export interface TaxSettings {
  legalEntityId: string;
  packId: string;
  packVersion: string;
  /** The offered codes in pack order; null: every code. The defaults are offered without being named. */
  offeredCodes: string[] | null;
  defaultSalesCode: string | null;
  defaultPurchaseCode: string | null;
  exemptionOptions: string[];
  /** The stored codes and exemptions the pack does not have (a default: not for its side). */
  dropped: string[];
  /** 0 while the entity has no row of its pack. */
  version: number;
  updatedAt: string | null;
}

type TaxSide = 'sales' | 'purchases';

// ---------- the row ----------

const ROW_JSON = `json_build_object(
    'packId', pack_id, 'offeredCodes', offered_codes, 'defaultSalesCode', default_sales_code,
    'defaultPurchaseCode', default_purchase_code, 'exemptionOptions', exemption_options,
    'knownCodes', known_codes, 'version', version,
    'updatedAt', to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))`;

/** The row of `entityId` (a UUID), of whichever pack, read in the caller's transaction. */
export async function taxSettingsIn(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  entityId: string,
): Promise<TaxSettingsRow | null> {
  const rows = await tx.query<{ settings: TaxSettingsRow }>(
    `select ${ROW_JSON} as settings from tenant.tax_entity_settings
      where tenant_id = $1::uuid and legal_entity_id = $2::uuid`,
    [tx.tenantId, entityId],
  );
  return rows[0]?.settings ?? null;
}

/**
 * Writes `values` as the row of `entityId` and raises its version. The caller holds the tenant's
 * entity lock and read the row under it. A row of another pack is replaced and its version counted
 * on, so a version a form read before is never met again.
 */
export async function writeTaxSettings(
  tx: TenantWriteTx,
  entityId: string,
  values: TaxSettingsValues,
  userId: string | null,
): Promise<TaxSettingsRow> {
  const rows = await tx.query<{ settings: TaxSettingsRow }>(
    `insert into tenant.tax_entity_settings as s
       (tenant_id, legal_entity_id, pack_id, offered_codes, default_sales_code,
        default_purchase_code, exemption_options, known_codes, updated_by)
     values ($1::uuid, $2::uuid, $3, $4::text[], $5, $6, $7::text[], $8::text[], $9::uuid)
     on conflict (tenant_id, legal_entity_id) do update
       set pack_id = excluded.pack_id,
           offered_codes = excluded.offered_codes,
           default_sales_code = excluded.default_sales_code,
           default_purchase_code = excluded.default_purchase_code,
           exemption_options = excluded.exemption_options,
           known_codes = excluded.known_codes,
           version = s.version + 1,
           updated_at = now(),
           updated_by = excluded.updated_by
     returning ${ROW_JSON} as settings`,
    [
      tx.tenantId,
      entityId,
      values.packId,
      values.offeredCodes,
      values.defaultSalesCode,
      values.defaultPurchaseCode,
      values.exemptionOptions,
      values.knownCodes,
      userId,
    ],
  );
  const row = rows[0]?.settings;
  if (!row) throw new Error(`the tax settings of legal entity ${entityId} were not written`);
  return row;
}

/** Writes only the known codes: nothing a caller is shown changes, so the version stays. */
export async function writeKnownCodes(
  tx: TenantWriteTx,
  entityId: string,
  knownCodes: string[],
): Promise<void> {
  await tx.query(
    `update tenant.tax_entity_settings set known_codes = $3::text[]
      where tenant_id = $1::uuid and legal_entity_id = $2::uuid`,
    [tx.tenantId, entityId, knownCodes],
  );
}

// ---------- the rules ----------

/** Every code of the pack, sales and purchases, in pack order. */
export const packCodeNames = (pack: CountryPack): string[] =>
  (pack.tax?.codes ?? []).map((code) => code.code);

/** The ids of the pack's exemptions, in pack order. */
export const packExemptionIds = (pack: CountryPack): string[] =>
  (pack.tax?.exemptions ?? []).map((exemption) => exemption.id);

/** True when the pack has `code` and it applies to `side`. */
export const appliesToSide = (pack: CountryPack, code: string, side: TaxSide): boolean =>
  (pack.tax?.codes ?? []).some(
    (own) => own.code === code && (own.appliesTo === side || own.appliesTo === 'both'),
  );

/** `before` and the entries of `more` it lacks, each once. */
export const union = (before: readonly string[], more: readonly string[]): string[] => [
  ...new Set([...before, ...more]),
];

/** The settings of an entity that chose nothing: every code, the pack's defaults, all codes known. */
export const packDefaults = (pack: CountryPack): TaxSettingsValues => ({
  packId: pack.id,
  offeredCodes: null,
  defaultSalesCode: null,
  defaultPurchaseCode: null,
  exemptionOptions: [],
  knownCodes: packCodeNames(pack),
});

/** `row` when it is of `pack`; a row of another pack says nothing of this one. */
export const rowOfPack = (row: TaxSettingsRow | null, pack: CountryPack): TaxSettingsRow | null =>
  row?.packId === pack.id ? row : null;

/** What `stored` means under the shipped `pack`; the row itself is not changed. */
export function settingsFrom(
  legalEntityId: string,
  pack: CountryPack,
  stored: TaxSettingsRow | null,
): TaxSettings {
  const row = rowOfPack(stored, pack);
  const values = row ?? packDefaults(pack);
  const dropped = new Set<string>();
  const held = (list: readonly string[], own: string[]): string[] => {
    for (const entry of list) if (!own.includes(entry)) dropped.add(entry);
    return own.filter((entry) => list.includes(entry));
  };
  const defaultOf = (code: string | null, side: TaxSide): string | null => {
    if (code !== null && appliesToSide(pack, code, side)) return code;
    if (code !== null) dropped.add(code);
    return pack.tax?.defaults[side] ?? null;
  };
  return {
    legalEntityId,
    packId: pack.id,
    packVersion: pack.version,
    offeredCodes: values.offeredCodes && held(values.offeredCodes, packCodeNames(pack)),
    defaultSalesCode: defaultOf(values.defaultSalesCode, 'sales'),
    defaultPurchaseCode: defaultOf(values.defaultPurchaseCode, 'purchases'),
    exemptionOptions: held(values.exemptionOptions, packExemptionIds(pack)),
    dropped: [...dropped],
    version: row?.version ?? 0,
    updatedAt: row?.updatedAt ?? null,
  };
}

/** Whether a form offers `code`: it is in the list, there is no list, or it is a default. */
export const isOffered = (settings: TaxSettings, code: string): boolean =>
  settings.offeredCodes === null ||
  settings.offeredCodes.includes(code) ||
  code === settings.defaultSalesCode ||
  code === settings.defaultPurchaseCode;
