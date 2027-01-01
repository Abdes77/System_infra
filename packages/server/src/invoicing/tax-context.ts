// What a tax engine needs of a legal entity on a day, and whether a buyer's VAT number is valid
// (design part 15, R1, R5 and D13): the rules are the pack's (`src/packs`) and those of
// `src/finance`; this file only brings them together for `./tax-engine.ts`. Everything here takes
// connections of its own, and a posting may wait for VIES: call it before a `commitChange`, never
// inside one. Server only; who may call is the caller's check.
import type { CountryPack } from '@erp/country-packs';
import { type TenantDb, ValidationError } from '@erp/db';
import type { LegalEntity } from '@erp/records/entities';
import { normalizeVatNumber } from '@erp/tax';
import { type ActiveRegistration, registrationsOn } from '../finance/registrations.ts';
import { packCodesAt, settingsOf, taxFind } from '../finance/tax.ts';
import {
  checkVatNumber,
  storedVatCheck,
  type VatCheck,
  type VatDeps,
  type VatRequester,
} from '../finance/vat.ts';
import type { MoneyCallContext } from '../money/entities.ts';
import { requirePack } from '../packs/index.ts';
import type { TaxContext } from './tax-engine.ts';

/** A check this old still answers (D13). */
const CHECK_MAX_DAYS = 30;
/** How old a valid check may be when nobody can be asked now (D13). */
const FALLBACK_MAX_DAYS = 365;

export interface EntityTaxContext {
  /** As stored; an archived one too. */
  entity: LegalEntity;
  pack: CountryPack;
  context: TaxContext;
  /** The registrations valid on the day, for `seller.registrations`. */
  registrations: ActiveRegistration[];
}

/**
 * The tax context of an entity on `day` (`YYYY-MM-DD`, the tax point). The refusals of
 * `requirePack` go through unchanged. Its codes are every sales code of the pack, also one the
 * entity does not offer (any more): what is offered is a choice for forms, and a draft may hold
 * such a code.
 */
export async function taxContextFor(
  db: TenantDb,
  legalEntityId: string,
  day: string,
): Promise<EntityTaxContext> {
  const { entity, pack } = await requirePack({ db }, legalEntityId, 'invoicing');
  const [packCodes, find, settings, registrations] = await Promise.all([
    packCodesAt(db, entity.id, day),
    taxFind(db, entity.id, day),
    settingsOf(db, entity.id),
    registrationsOn(db, entity.id, day),
  ]);
  const codes = packCodes.flatMap(({ appliesTo, ...code }) =>
    appliesTo === 'purchases' ? [] : [code],
  );
  return {
    entity,
    pack,
    context: { pack, day, codes, find, defaultCode: settings.defaultSalesCode },
    registrations,
  };
}

export interface BuyerVatQuestion {
  /** With its country prefix. */
  vatNumber: string;
  /** The seller: VIES ties its answer to the seller's own number, and only such a check counts. */
  legalEntityId: string;
  /** `posting` may ask VIES; `draft` only looks at what is stored. */
  ask: 'draft' | 'posting';
}

/** What names a check of a VAT number, without the number: the id VIES gave it and its day. */
export interface VatEvidence {
  requestIdentifier: string;
  /** `YYYY-MM-DD`, UTC. */
  day: string;
}

const evidenceOf = ({ requestIdentifier, checkedAt }: VatCheck): VatEvidence => ({
  requestIdentifier,
  day: checkedAt.slice(0, 10),
});

export interface BuyerVatAnswer {
  /** null: not known. */
  valid: boolean | null;
  /** Nobody could be asked now and no stored check is good enough: a posting is refused. */
  issue?: 'vat_check_unavailable';
  /** The check a posting went by: the evidence of the seller, for its audit row. */
  check?: VatEvidence;
}

const isRefusal = (error: unknown, path: string, code: string): boolean =>
  error instanceof ValidationError &&
  error.issues.length === 1 &&
  error.issues[0]?.path === path &&
  error.issues[0]?.code === code;

/** What `checkVatNumber` says now, or null when nobody can be asked now. */
async function askedNow(
  ctx: MoneyCallContext,
  vatNumber: string,
  requester: VatRequester,
  deps: VatDeps,
): Promise<VatCheck | null> {
  try {
    const input = { vatNumber, requester, maxAgeDays: CHECK_MAX_DAYS };
    const check = await checkVatNumber(ctx, input, deps);
    return check.status === 'unavailable' ? null : check;
  } catch (error) {
    if (isRefusal(error, 'vatNumber', 'too_many')) return null;
    throw error;
  }
}

/** The stored check a draft goes by; reads only. */
async function storedForDraft(
  db: TenantDb,
  vatNumber: string,
  requester: VatRequester,
  deps: VatDeps,
): Promise<VatCheck | null> {
  const input = { vatNumber, maxAgeDays: CHECK_MAX_DAYS };
  try {
    return await storedVatCheck(db, { ...input, requester }, deps);
  } catch (error) {
    if (!isRefusal(error, 'legalEntityId', 'archived')) throw error;
    // The draft of an archived entity is still shown with its figures. It cannot be posted, so
    // no posting can differ from what another entity's check of the number says here.
    return storedVatCheck(db, input, deps);
  }
}

/**
 * Whether the buyer's VAT number is valid (D13). A draft takes the newest stored check of the last
 * 30 days and never calls VIES, counts or writes. A posting asks when it has no such check; when
 * VIES does not answer, or the day's calls are used up, a valid check of the last 365 days is
 * enough, unless a newer one said `invalid`. Text that is no VAT number is not valid, and nobody is
 * asked. Call it only when a line needs the answer (`vatQuestion` of `./compute.ts`).
 */
export async function buyerVatValid(
  ctx: MoneyCallContext,
  { vatNumber, legalEntityId, ask }: BuyerVatQuestion,
  deps: VatDeps = {},
): Promise<BuyerVatAnswer> {
  if (!normalizeVatNumber(vatNumber).ok) return { valid: false };
  const requester = { legalEntityId };
  if (ask === 'draft') {
    const stored = await storedForDraft(ctx.db, vatNumber, requester, deps);
    return { valid: stored && stored.status === 'valid' };
  }
  const check = await askedNow(ctx, vatNumber, requester, deps);
  if (check) return { valid: check.status === 'valid', check: evidenceOf(check) };
  const input = { vatNumber, requester, maxAgeDays: FALLBACK_MAX_DAYS };
  const older = await storedVatCheck(ctx.db, input, deps);
  return older?.status === 'valid'
    ? { valid: true, check: evidenceOf(older) }
    : { valid: null, issue: 'vat_check_unavailable' };
}
