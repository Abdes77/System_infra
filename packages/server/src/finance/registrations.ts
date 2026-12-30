// The tax registrations of a legal entity (design part 15, R1; Q15.32): the rows of
// `tenant.tax_registrations` (migration 1501), held to the entity's country pack. A row's entity,
// country, region and scheme are its identity; its VAT number and its days can change. A removed
// row is gone, so the audit row of every change says what decides the tax: identity and days,
// never a VAT number (it can hold a personal number), which is in no event either. A calculation
// takes `registrationsOn`, never the list: `determineTax` and `determineSaleTax` treat every row
// they get as active. Who may call is the caller's check. Server only.
import type { CountryPack } from '@erp/country-packs';
import {
  commitChange,
  type JsonObject,
  type TenantDb,
  type TenantReadTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { isEuCountry, normalizeVatNumber, type SaleTaxInput } from '@erp/tax';
import { lockEntities, lockedEntity, type MoneyCallContext } from '../money/entities.ts';
import { requirePack } from '../packs/index.ts';
import { FinanceConflict, FinanceNotFound } from './errors.ts';

export type RegistrationScheme = SaleTaxInput['seller']['registrations'][number]['scheme'];

export interface TaxRegistration {
  id: string;
  legalEntityId: string;
  country: string;
  /** A state of the United States, only under `us_sales_tax`. */
  region: string | null;
  scheme: RegistrationScheme;
  /** With its prefix under `vat` and `oss` (empty only under `oss`), else free text. */
  vatNumber: string;
  /** A day, `YYYY-MM-DD`, itself included. */
  validFrom: string;
  /** A day, itself included; null: open. */
  validTo: string | null;
  version: number;
  /** UTC, ISO 8601. */
  createdAt: string;
  updatedAt: string;
}

/** A registration as `seller.registrations` of `determineSaleTax` takes it. */
export type ActiveRegistration = Pick<TaxRegistration, 'country' | 'region' | 'scheme'>;

export interface RegistrationInput {
  legalEntityId: string;
  country: string;
  region?: string | null;
  scheme: RegistrationScheme;
  vatNumber?: string;
  validFrom: string;
  validTo?: string | null;
}

/** A member left out stays; `validTo: null` opens the registration again. */
export interface RegistrationPatch {
  vatNumber?: string;
  validFrom?: string;
  validTo?: string | null;
}

const MAX_PERMIT_NUMBER = 40;
const KEY_INDEX = 'tax_registrations_key';
const EVENT = 'finance.tax.changed';
const OBJECT = 'tax_registration';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_FORM = /^\d{4}-\d{2}-\d{2}$/;

// ---------- the rows ----------

type SqlRunner = Pick<TenantReadTx, 'query' | 'tenantId'>;

const utc = (column: string): string =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const ROW_JSON = `json_build_object(
    'id', id, 'legalEntityId', legal_entity_id, 'country', country, 'region', region,
    'scheme', scheme, 'vatNumber', vat_number, 'validFrom', valid_from, 'validTo', valid_to,
    'version', version, 'createdAt', ${utc('created_at')}, 'updatedAt', ${utc('updated_at')})`;
const ORDER = `country, coalesce(region, ''), scheme`;

async function registrationIn(tx: SqlRunner, id: string): Promise<TaxRegistration | null> {
  const rows = await tx.query<{ registration: TaxRegistration }>(
    `select ${ROW_JSON} as registration from tenant.tax_registrations
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
  return rows[0]?.registration ?? null;
}

/** The row of `id`, or null; unknown, malformed and another tenant's are alike. */
export const findRegistration = async (
  db: TenantDb,
  id: string,
): Promise<TaxRegistration | null> =>
  typeof id === 'string' && UUID.test(id) ? db.read((tx) => registrationIn(tx, id)) : null;

/** The row of `id`, else `FinanceNotFound`. */
async function registrationOf(db: TenantDb, id: string): Promise<TaxRegistration> {
  const row = await findRegistration(db, id);
  if (!row) throw new FinanceNotFound();
  return row;
}

/** The one row `apply` wrote. */
function written(rows: { registration: TaxRegistration }[], id: string): TaxRegistration {
  const row = rows[0]?.registration;
  if (!row) throw new Error(`tax registration ${id} was not written`);
  return row;
}

// ---------- reads ----------

/** Every registration of the entity, past and coming ones too, by country, region and scheme. */
export async function listRegistrations(
  db: TenantDb,
  legalEntityId: string,
): Promise<TaxRegistration[]> {
  const { entity } = await requirePack({ db }, legalEntityId, 'invoicing');
  const rows = await db.read((tx) =>
    tx.query<{ registration: TaxRegistration }>(
      `select ${ROW_JSON} as registration from tenant.tax_registrations
        where tenant_id = $1::uuid and legal_entity_id = $2::uuid order by ${ORDER}`,
      [tx.tenantId, entity.id],
    ),
  );
  return rows.map((row) => row.registration);
}

/** The registrations valid on `day`, its first and last day included. */
export async function registrationsOn(
  db: TenantDb,
  legalEntityId: string,
  day: string,
): Promise<ActiveRegistration[]> {
  const { entity } = await requirePack({ db }, legalEntityId, 'invoicing');
  if (!isDay(day)) throw new ValidationError([{ path: 'day', code: 'invalid_day' }]);
  return db.read((tx) => registrationsIn(tx, entity.id, day));
}

/**
 * The same on the caller's transaction, for an entity and a day `registrationsOn` answered before.
 * While `tx` holds the entity's row, no registration of it changes.
 */
export async function registrationsIn(
  tx: SqlRunner,
  legalEntityId: string,
  day: string,
): Promise<ActiveRegistration[]> {
  const rows = await tx.query<Pick<ActiveRegistration, keyof ActiveRegistration>>(
    `select country, region, scheme from tenant.tax_registrations
      where tenant_id = $1::uuid and legal_entity_id = $2::uuid
        and valid_from <= $3::date and (valid_to is null or valid_to >= $3::date)
      order by ${ORDER}`,
    [tx.tenantId, legalEntityId, day],
  );
  return [...rows];
}

// ---------- the rules ----------

/** A day of the calendar as `date` holds it (no year 0). */
function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY_FORM.test(value) || value < '0001') return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function judgeDays(validFrom: unknown, validTo: unknown, issues: ValidationIssue[]): void {
  if (!isDay(validFrom)) issues.push({ path: 'validFrom', code: 'invalid_day' });
  if (validTo !== null && !isDay(validTo)) issues.push({ path: 'validTo', code: 'invalid_day' });
  else if (isDay(validFrom) && validTo !== null && validTo < validFrom) {
    issues.push({ path: 'validTo', code: 'invalid_range' });
  }
}

/** The number as it is stored; a refusal is added to `issues`. */
function numberOf(
  scheme: RegistrationScheme,
  country: string,
  sent: unknown,
  issues: ValidationIssue[],
): string {
  const refuse = (code: string): string => {
    issues.push({ path: 'vatNumber', code });
    return '';
  };
  if (scheme === 'us_sales_tax') {
    // A permit number has no common shape; it must be text the column holds as it is.
    if (typeof sent !== 'string' || sent.includes('\u0000') || /\p{Cs}/u.test(sent)) {
      return refuse('invalid_value');
    }
    const number = sent.trim();
    return [...number].length > MAX_PERMIT_NUMBER ? refuse('too_long') : number;
  }
  if (scheme === 'oss' && typeof sent === 'string' && sent.trim() === '') return '';
  const answer = normalizeVatNumber(sent as string, country);
  return answer.ok ? answer.full : refuse(answer.code);
}

type Values = Pick<
  TaxRegistration,
  'country' | 'region' | 'scheme' | 'vatNumber' | 'validFrom' | 'validTo'
>;

/** What a create writes, or every refusal of the input against the pack. */
function judged(pack: CountryPack, input: RegistrationInput): Values {
  const issues: ValidationIssue[] = [];
  const { scheme } = input;
  // Never undefined: `normalizeVatNumber` would then take the country from the number's prefix.
  const country = typeof input.country === 'string' ? input.country : '';
  const region = input.region ?? null;
  const validTo = input.validTo ?? null;
  const sent = input.vatNumber === undefined ? '' : input.vatNumber;
  let vatNumber = '';
  if (!pack.tax?.registrationSchemes.includes(scheme)) {
    issues.push({ path: 'scheme', code: 'scheme_not_in_pack' });
  } else if (scheme === 'us_sales_tax') {
    if (!pack.countries.includes(country)) {
      issues.push({ path: 'country', code: 'unknown_country' });
    }
    if (!region) issues.push({ path: 'region', code: 'region_required' });
    else if (!pack.tax.regions?.some((own) => own.code === region && own.salesTax)) {
      issues.push({ path: 'region', code: 'unknown_region' });
    }
    vatNumber = numberOf(scheme, country, sent, issues);
  } else {
    if (region !== null) issues.push({ path: 'region', code: 'unknown_region' });
    if (scheme === 'oss' && !isEuCountry(country)) {
      issues.push({ path: 'country', code: 'unknown_country' });
    } else {
      vatNumber = numberOf(scheme, country, sent, issues);
    }
  }
  judgeDays(input.validFrom, validTo, issues);
  if (issues.length > 0) throw new ValidationError(issues);
  return { country, region, scheme, vatNumber, validFrom: input.validFrom, validTo };
}

/**
 * `before` with the sent members, judged as one row. The identity is not judged again: it cannot
 * change, and a registration whose scheme or region a later pack drops can still be ended.
 */
function patched(before: TaxRegistration, patch: RegistrationPatch): Values {
  const issues: ValidationIssue[] = [];
  const { country, region, scheme } = before;
  const vatNumber =
    patch.vatNumber === undefined
      ? before.vatNumber
      : numberOf(scheme, country, patch.vatNumber, issues);
  const validFrom = patch.validFrom === undefined ? before.validFrom : patch.validFrom;
  const validTo = patch.validTo === undefined ? before.validTo : patch.validTo;
  judgeDays(validFrom, validTo, issues);
  if (issues.length > 0) throw new ValidationError(issues);
  return { country, region, scheme, vatNumber, validFrom, validTo };
}

// ---------- changes ----------

/**
 * The tenant's entity lock and the entity's row, as `setSettings` takes them, so two changes of a
 * registration, or one and an archive of the entity, run one after the other.
 */
async function holdLiveEntity(tx: SqlRunner, id: string): Promise<void> {
  await lockEntities(tx);
  const { archivedAt } = await lockedEntity(tx, id);
  if (archivedAt !== null) {
    throw new ValidationError([{ path: 'legalEntityId', code: 'archived' }]);
  }
}

/** The row read again under the lock: it may have changed or gone since it was found. */
async function heldRegistration(tx: SqlRunner, id: string): Promise<TaxRegistration> {
  const row = await registrationIn(tx, id);
  if (!row) throw new FinanceNotFound();
  return row;
}

const identityOf = (row: TaxRegistration): JsonObject => ({
  legalEntityId: row.legalEntityId,
  country: row.country,
  region: row.region,
  scheme: row.scheme,
});
/** What a row decided, for the audit of its creation and removal. */
const heldBy = (row: TaxRegistration): JsonObject => ({
  ...identityOf(row),
  validFrom: row.validFrom,
  validTo: row.validTo,
});
const eventsOf = (id: string) => () => [{ topic: EVENT, payload: { kind: 'registration', id } }];

/** True for the unique refusal (SQLSTATE 23505) of the registration's key. */
function isKeyTaken(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { code?: unknown; constraint_name?: unknown; message?: unknown };
  return (
    e.code === '23505' &&
    (e.constraint_name === KEY_INDEX ||
      (typeof e.message === 'string' && e.message.includes(KEY_INDEX)))
  );
}

/**
 * `finance.tax.registration.create`: one registration of an entity per country, region and scheme.
 * The gate runs before the change: it takes a connection of its own, and an applied entity keeps
 * its country, so the pack cannot change in between.
 */
export async function createRegistration(
  ctx: MoneyCallContext,
  input: RegistrationInput,
): Promise<TaxRegistration> {
  const { entity, pack } = await requirePack({ db: ctx.db }, input.legalEntityId, 'invoicing');
  const id = newId();
  let values: Values | null = null;
  try {
    return await commitChange<TaxRegistration>(ctx.db, {
      actor: ctx.actor,
      action: 'finance.tax.registration.create',
      object: { kind: OBJECT, id },
      authorize: async () => {},
      validate: async (tx) => {
        await holdLiveEntity(tx, entity.id);
        values = judged(pack, input);
        const taken = await tx.query(
          `select 1 as one from tenant.tax_registrations
            where tenant_id = $1::uuid and legal_entity_id = $2::uuid and country = $3
              and coalesce(region, '') = $4 and scheme = $5`,
          [tx.tenantId, entity.id, values.country, values.region ?? '', values.scheme],
        );
        if (taken.length > 0) throw new FinanceConflict('registration_exists');
      },
      apply: async (tx) => {
        const v = values as Values;
        const rows = await tx.query<{ registration: TaxRegistration }>(
          `insert into tenant.tax_registrations
             (tenant_id, id, legal_entity_id, country, region, scheme, vat_number, valid_from,
              valid_to)
           values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8::date, $9::date)
           returning ${ROW_JSON} as registration`,
          [
            tx.tenantId,
            id,
            entity.id,
            v.country,
            v.region,
            v.scheme,
            v.vatNumber,
            v.validFrom,
            v.validTo,
          ],
        );
        return written(rows, id);
      },
      audit: heldBy,
      events: eventsOf(id),
    });
  } catch (error) {
    if (isKeyTaken(error)) throw new FinanceConflict('registration_exists');
    throw error;
  }
}

/** Ends an update when the row already holds what was sent: nothing is written. */
class NothingToUpdate extends Error {
  constructor(readonly row: TaxRegistration) {
    super('the tax registration is unchanged');
  }
}

/** `finance.tax.registration.update`: the VAT number and the days of `patch`. */
export async function updateRegistration(
  ctx: MoneyCallContext,
  input: { id: string; expectedVersion: number; patch: RegistrationPatch },
): Promise<TaxRegistration> {
  const found = await registrationOf(ctx.db, input.id);
  const { id } = found;
  await requirePack({ db: ctx.db }, found.legalEntityId, 'invoicing');
  let before: TaxRegistration | null = null;
  let after: Values | null = null;
  try {
    return await commitChange<TaxRegistration>(ctx.db, {
      actor: ctx.actor,
      action: 'finance.tax.registration.update',
      object: { kind: OBJECT, id },
      authorize: async () => {},
      validate: async (tx) => {
        await holdLiveEntity(tx, found.legalEntityId);
        before = await heldRegistration(tx, id);
        if (before.version !== input.expectedVersion) throw new FinanceConflict('stale_version');
        after = patched(before, input.patch ?? {});
        const { vatNumber, validFrom, validTo } = before;
        if (
          after.vatNumber === vatNumber &&
          after.validFrom === validFrom &&
          after.validTo === validTo
        ) {
          throw new NothingToUpdate(before);
        }
      },
      apply: async (tx) => {
        const v = after as Values;
        const rows = await tx.query<{ registration: TaxRegistration }>(
          `update tenant.tax_registrations
              set vat_number = $3, valid_from = $4::date, valid_to = $5::date,
                  version = version + 1, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid
           returning ${ROW_JSON} as registration`,
          [tx.tenantId, id, v.vatNumber, v.validFrom, v.validTo],
        );
        return written(rows, id);
      },
      audit: (row) => {
        const old = before as TaxRegistration;
        const detail = identityOf(row);
        for (const day of ['validFrom', 'validTo'] as const) {
          if (old[day] !== row[day]) detail[day] = [old[day], row[day]];
        }
        if (old.vatNumber !== row.vatNumber) detail.vatNumberChanged = true;
        return detail;
      },
      events: eventsOf(id),
    });
  } catch (error) {
    if (error instanceof NothingToUpdate) return error.row;
    throw error;
  }
}

/**
 * `finance.tax.registration.remove`: the row is deleted, and its audit row is what says it was in
 * force. No pack is asked for: a registration can always be removed from a live entity.
 */
export async function removeRegistration(
  ctx: MoneyCallContext,
  input: { id: string },
): Promise<void> {
  const found = await registrationOf(ctx.db, input.id);
  const { id } = found;
  let before: TaxRegistration | null = null;
  await commitChange<TaxRegistration>(ctx.db, {
    actor: ctx.actor,
    action: 'finance.tax.registration.remove',
    object: { kind: OBJECT, id },
    authorize: async () => {},
    validate: async (tx) => {
      await holdLiveEntity(tx, found.legalEntityId);
      before = await heldRegistration(tx, id);
    },
    apply: async (tx) => {
      await tx.query(
        `delete from tenant.tax_registrations where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      );
      return before as TaxRegistration;
    },
    // The version: a restore of the tenant brings the row back above it (docs/HOWTO.md).
    audit: (row) => ({ ...heldBy(row), version: row.version }),
    events: eventsOf(id),
  });
}
