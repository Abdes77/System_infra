// The tax codes and tax settings of a legal entity (design part 15, R1). Codes and rates are the
// shipped country pack's, on a day; the tenant stores only its choice (`./tax-settings.ts`), so a
// rate change takes effect on its day with no tenant write. What is offered is a choice for forms:
// a calculation, or a reader of posted lines, uses `packCodesAt` and `taxFind`, which it never
// narrows. Every function refuses with `requirePack` first and answers for an archived entity too;
// a change of one is refused. Who may call is the caller's check. Server only.
import {
  type CountryPack,
  findTaxCode,
  type PackTaxCode,
  type PackTaxCodeInfo,
  taxCodesOn,
} from '@erp/country-packs';
import {
  commitChange,
  type JsonObject,
  type TenantDb,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { localDay } from '@erp/money';
import type { DetermineInput, LanguageMap } from '@erp/tax';
import { lockEntities, lockedEntity, type MoneyCallContext } from '../money/entities.ts';
import { requirePack } from '../packs/index.ts';
import { FinanceConflict } from './errors.ts';
import {
  appliesToSide,
  isOffered,
  packCodeNames,
  packDefaults,
  packExemptionIds,
  rowOfPack,
  settingsFrom,
  type TaxSettings,
  type TaxSettingsRow,
  type TaxSettingsValues,
  taxSettingsIn,
  union,
  writeTaxSettings,
} from './tax-settings.ts';

export type { TaxSettings } from './tax-settings.ts';

/** A tax code of the entity's pack with its rate on a day (`'0'` when a provider rates it). */
export type PackCode = PackTaxCodeInfo & { appliesTo: PackTaxCode['appliesTo'] };
/** A code as the tax settings list it. */
export type ListedTaxCode = PackCode & { name: LanguageMap; offered: boolean; source: 'pack' };

// ---------- codes ----------

/** `answer()`, with the lookups' refusal of a malformed day as a `ValidationError`. */
function onDay<T>(answer: () => T): T {
  try {
    return answer();
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new ValidationError([{ path: 'day', code: 'invalid_day' }]);
  }
}

/** Every code of `pack` valid on `day` beside its definition, in pack order. */
function codesOf(pack: CountryPack, day: string): { info: PackTaxCodeInfo; own: PackTaxCode }[] {
  const defined = new Map((pack.tax?.codes ?? []).map((own) => [own.code, own]));
  return onDay(() => taxCodesOn(pack, day)).flatMap((info) => {
    const own = defined.get(info.code);
    return own ? [{ info, own }] : [];
  });
}

/**
 * Every code of the entity's pack valid on `day`, sales and purchases, whatever its settings offer:
 * what a calculation looks a chosen code up in, and what explains a posted line.
 */
export async function packCodesAt(
  db: TenantDb,
  legalEntityId: string,
  day: string,
): Promise<PackCode[]> {
  const { pack } = await requirePack({ db }, legalEntityId, 'invoicing');
  return codesOf(pack, day).map(({ info, own }) => ({ ...info, appliesTo: own.appliesTo }));
}

/** The codes of `packCodesAt` the entity offers in its forms; its defaults always are. */
export async function taxCodesAt(
  db: TenantDb,
  legalEntityId: string,
  day: string,
): Promise<PackCode[]> {
  const { entity, pack } = await requirePack({ db }, legalEntityId, 'invoicing');
  const codes = codesOf(pack, day);
  const settings = await storedSettings(db, entity.id, pack);
  return codes
    .filter(({ info }) => isOffered(settings, info.code))
    .map(({ info, own }) => ({ ...info, appliesTo: own.appliesTo }));
}

/**
 * The `find` of `determineTax` for the entity on `day`: the pack's sales codes, offered or not, and
 * the one-stop-shop codes of other states, which no list holds.
 */
export async function taxFind(
  db: TenantDb,
  legalEntityId: string,
  day: string,
): Promise<DetermineInput['find']> {
  const { pack } = await requirePack({ db }, legalEntityId, 'invoicing');
  return onDay(() => findTaxCode(pack, day));
}

/** The codes of `packCodesAt` for the settings; `day` defaults to today where the entity is. */
export async function taxCodeList(
  db: TenantDb,
  legalEntityId: string,
  day?: string,
): Promise<{ packId: string; packVersion: string; day: string; codes: ListedTaxCode[] }> {
  const { entity, pack } = await requirePack({ db }, legalEntityId, 'invoicing');
  const on = day === undefined ? localDay(new Date(), entity.timeZone) : day;
  const codes = codesOf(pack, on);
  const settings = await storedSettings(db, entity.id, pack);
  return {
    packId: pack.id,
    packVersion: pack.version,
    day: on,
    codes: codes.map(({ info, own }) => ({
      ...info,
      appliesTo: own.appliesTo,
      name: { ...own.name },
      offered: isOffered(settings, info.code),
      source: 'pack',
    })),
  };
}

// ---------- settings ----------

const storedSettings = async (db: TenantDb, id: string, pack: CountryPack): Promise<TaxSettings> =>
  settingsFrom(id, pack, await db.read((tx) => taxSettingsIn(tx, id)));

/** The tax settings of an entity; the pack's defaults with `version: 0` before it has any. */
export async function settingsOf(db: TenantDb, legalEntityId: string): Promise<TaxSettings> {
  const { entity, pack } = await requirePack({ db }, legalEntityId, 'invoicing');
  return storedSettings(db, entity.id, pack);
}

export interface TaxSettingsInput {
  legalEntityId: string;
  /** The `version` of `settingsOf` the choice was made on. */
  expectedVersion: number;
  /** null: every code, also those a later pack version adds. */
  offeredCodes?: readonly string[] | null;
  /** null: the pack's default. */
  defaultSalesCode?: string | null;
  defaultPurchaseCode?: string | null;
  exemptionOptions?: readonly string[];
}

/** The refusals of the sent members against the shipped pack. */
function issuesOf(pack: CountryPack, input: TaxSettingsInput): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const judge = (member: string, sent: readonly string[], own: string[], code: string): void => {
    for (const [i, entry] of sent.entries()) {
      if (!own.includes(entry)) issues.push({ path: `${member}.${i}`, code });
    }
  };
  judge('offeredCodes', input.offeredCodes ?? [], packCodeNames(pack), 'unknown_code');
  for (const [member, side] of [
    ['defaultSalesCode', 'sales'],
    ['defaultPurchaseCode', 'purchases'],
  ] as const) {
    const code = input[member] ?? null;
    if (code !== null && !appliesToSide(pack, code, side)) {
      issues.push({ path: member, code: 'unknown_code' });
    }
  }
  const exemptions = packExemptionIds(pack);
  judge('exemptionOptions', input.exemptionOptions ?? [], exemptions, 'unknown_exemption');
  return issues;
}

/** `sent` once each in the order of `own`, then the entries of `stored` that `own` lacks. */
const chosen = (sent: readonly string[], own: string[], stored: readonly string[]): string[] => [
  ...own.filter((entry) => sent.includes(entry)),
  ...stored.filter((entry) => !own.includes(entry)),
];

/** `before` with the sent members; every other member stays as it is stored. */
function changed(
  pack: CountryPack,
  before: TaxSettingsValues,
  input: TaxSettingsInput,
): TaxSettingsValues {
  const codes = packCodeNames(pack);
  const next: TaxSettingsValues = {
    packId: before.packId,
    offeredCodes: before.offeredCodes,
    defaultSalesCode: before.defaultSalesCode,
    defaultPurchaseCode: before.defaultPurchaseCode,
    exemptionOptions: before.exemptionOptions,
    knownCodes: before.knownCodes,
  };
  if (input.offeredCodes !== undefined) {
    // "Every code" also offered the known codes this build lacks: a newer build's pack has them.
    next.offeredCodes =
      input.offeredCodes &&
      chosen(input.offeredCodes, codes, before.offeredCodes ?? before.knownCodes);
    next.knownCodes = union(before.knownCodes, codes);
  }
  if (input.defaultSalesCode !== undefined) next.defaultSalesCode = input.defaultSalesCode;
  if (input.defaultPurchaseCode !== undefined) next.defaultPurchaseCode = input.defaultPurchaseCode;
  if (input.exemptionOptions !== undefined) {
    next.exemptionOptions = chosen(
      input.exemptionOptions,
      packExemptionIds(pack),
      before.exemptionOptions,
    );
  }
  return next;
}

/** `[old, new]` of every stored member that differs. */
function changesOf(before: TaxSettingsValues, after: TaxSettingsValues): JsonObject {
  const changes: JsonObject = {};
  for (const member of [
    'offeredCodes',
    'defaultSalesCode',
    'defaultPurchaseCode',
    'exemptionOptions',
    'knownCodes',
  ] as const) {
    if (JSON.stringify(before[member]) !== JSON.stringify(after[member])) {
      changes[member] = [before[member], after[member]];
    }
  }
  return changes;
}

/** Ends the change when the row already holds what was sent: nothing is written. */
class NothingToSet extends Error {
  constructor(readonly row: TaxSettingsRow) {
    super('the tax settings are unchanged');
  }
}

/**
 * `finance.tax.settings.set`: writes the sent members. It takes the locks of `applyPack` in its
 * order, so a set and an apply, two sets, or a set and an archive of the entity run one after the
 * other and each judges what the other left. The gate runs before: it takes a connection of its
 * own, and an applied entity keeps its country, so the pack cannot change in between.
 */
export async function setSettings(
  ctx: MoneyCallContext,
  input: TaxSettingsInput,
): Promise<TaxSettings> {
  const { entity, pack } = await requirePack({ db: ctx.db }, input.legalEntityId, 'invoicing');
  const id = entity.id;
  let before: TaxSettingsValues | null = null;
  let after: TaxSettingsValues | null = null;
  try {
    const row = await commitChange<TaxSettingsRow>(ctx.db, {
      actor: ctx.actor,
      action: 'finance.tax.settings.set',
      object: { kind: 'legal_entity', id },
      authorize: async () => {},
      validate: async (tx) => {
        await lockEntities(tx);
        const { archivedAt } = await lockedEntity(tx, id);
        if (archivedAt !== null) {
          throw new ValidationError([{ path: 'legalEntityId', code: 'archived' }]);
        }
        const stored = rowOfPack(await taxSettingsIn(tx, id), pack);
        if ((stored?.version ?? 0) !== input.expectedVersion) {
          throw new FinanceConflict('stale_version');
        }
        const issues = issuesOf(pack, input);
        if (issues.length > 0) throw new ValidationError(issues);
        before = stored ?? packDefaults(pack);
        after = changed(pack, before, input);
        if (stored && Object.keys(changesOf(before, after)).length === 0) {
          throw new NothingToSet(stored);
        }
      },
      apply: (tx) => writeTaxSettings(tx, id, after as TaxSettingsValues, ctx.actor.userId),
      audit: () => ({
        changes: changesOf(before as TaxSettingsValues, after as TaxSettingsValues),
      }),
      events: () => [{ topic: 'finance.tax.changed', payload: { kind: 'settings', id } }],
    });
    return settingsFrom(id, pack, row);
  } catch (error) {
    if (error instanceof NothingToSet) return settingsFrom(id, pack, error.row);
    throw error;
  }
}
