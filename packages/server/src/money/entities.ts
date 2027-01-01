// Legal entity changes (design part 14, 4.2 "Changes"): create, update, archive and restore, and
// the choice of the default entity. Each is one `commitChange` on the caller's tenant handle with
// object `{ kind: 'legal_entity', id }`, audit detail `{ changes }` (`[old, new]` per changed
// member) and one event. Every write takes the tenant's entity lock first, then reads the row and
// the counts it judges by inside the same transaction, so the limit and the one default hold under
// concurrent calls; a unique refusal that still comes (another writer that does not take the lock)
// becomes a `CONFLICT`, never a 500. An unknown, malformed or other tenant's id is the same
// `NOT_FOUND`. Server only; the procedures of `money.entities.*` call these (T14ES05).
import { limitOr } from '@erp/config';
import {
  type Actor,
  commitChange,
  type JsonObject,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { isCurrency, isTimeZone } from '@erp/money';
import { getEntity, type LegalEntity, listEntities } from '@erp/records/entities';
// Only these two of `../packs/`: `index.ts` and `apply.ts` import this file.
import { appliedPackIn } from '../packs/applied.ts';
import { packRegistry } from '../packs/registry.ts';
import { entityName } from './entity-names.ts';

/** The limits key of the number of entities not archived (plan limits with tenant overrides). */
export const MONEY_ENTITIES_LIMIT_KEY = 'money.entities';
/** The number of entities not archived when the limits map has no `money.entities`. */
export const MONEY_ENTITIES_LIMIT_DEFAULT = 50;

/**
 * What an entity change needs of its caller. The handlers of `money.entities.*` build it from the
 * procedure context; tests build it directly. Not `MoneyContext`, which is the API's answer type.
 */
export interface MoneyCallContext {
  db: TenantDb;
  actor: Actor;
  tenant: { id: string; name: string };
  limits: Readonly<Record<string, number>>;
}

export type EntityAddress = LegalEntity['address'];

/** The members of a new entity; `code`, `name` and `baseCurrency` are required. */
export interface EntityInput {
  code: string;
  name: string;
  baseCurrency: string;
  legalName?: string;
  country?: string | null;
  registrationNumber?: string;
  vatNumber?: string;
  address?: EntityAddress;
  rateType?: string;
  fiscalYearStartMonth?: number;
  timeZone?: string;
}
export type EntityPatch = Partial<EntityInput>;

/** An id the tenant does not hold: unknown, malformed or another tenant's, all alike. */
export class MoneyEntityNotFound extends Error {
  readonly code = 'NOT_FOUND';
  constructor() {
    super('legal entity not found');
    this.name = 'MoneyEntityNotFound';
  }
}

/** A code already used (`code_taken`) or a stale version or default flag (`version`). */
export class MoneyEntityConflict extends Error {
  readonly code = 'CONFLICT';
  constructor(readonly reason: 'code_taken' | 'version') {
    super(`legal entity conflict: ${reason}`);
    this.name = 'MoneyEntityConflict';
  }
}

// ---------- rules ----------

const CODE_FORM = /^[A-Z0-9]{1,8}$/;
const COUNTRY_FORM = /^[A-Z]{2}$/;
const RATE_TYPE_FORM = /^[a-z][a-z0-9_]{0,19}$/;
const VAT_FORM = /^[A-Z0-9]{4,20}$/;
const VAT_SEPARATORS = /[\s.-]/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The lengths of design 3.2; an address line has no column check and is held to 200. */
const MAX_LENGTH = { name: 120, legalName: 200, registrationNumber: 40, addressLine: 200 } as const;
const ADDRESS_KEYS = ['line1', 'line2', 'postalCode', 'city', 'region'] as const;

/** The members a change compares, in the order the audit lists them. */
const MEMBERS = [
  'code',
  'name',
  'legalName',
  'country',
  'registrationNumber',
  'vatNumber',
  'address',
  'baseCurrency',
  'rateType',
  'fiscalYearStartMonth',
  'timeZone',
] as const;
type Member = (typeof MEMBERS)[number];
type Values = Pick<LegalEntity, Member>;

const COLUMN_OF: Record<Member, string> = {
  code: 'code',
  name: 'name',
  legalName: 'legal_name',
  country: 'country',
  registrationNumber: 'registration_number',
  vatNumber: 'vat_number',
  address: 'address',
  baseCurrency: 'base_currency',
  rateType: 'rate_type',
  fiscalYearStartMonth: 'fiscal_year_start_month',
  timeZone: 'time_zone',
};

/** The stored values of the members a create leaves out (the column defaults of design 3.2). */
const CREATE_DEFAULTS: Omit<Values, 'code' | 'name' | 'baseCurrency'> = {
  legalName: '',
  country: null,
  registrationNumber: '',
  vatNumber: '',
  address: {},
  rateType: 'spot',
  fiscalYearStartMonth: 1,
  timeZone: 'UTC',
};

/** `vatNumber` as stored: spaces, dots and hyphens removed. */
export const normalizeVatNumber = (value: string): string => value.replace(VAT_SEPARATORS, '');

const text = (value: unknown): value is string => typeof value === 'string';

/** Characters as the column checks count them (`char_length`: code points, not UTF-16 units). */
const charCount = (value: string): number => [...value].length;

/**
 * Text PostgreSQL does not store as given: a NUL character (`text` and `jsonb` refuse it) or half
 * of a surrogate pair (`jsonb` refuses it, `text` would store a replacement character). Refused
 * as an issue of the input, never a failed statement.
 */
const unstorable = (value: string): boolean => value.includes('\u0000') || /\p{Cs}/u.test(value);

/**
 * Checks the members `input` holds and answers them in their stored form; refusals go to
 * `issues`. Members absent from `input` are absent from the answer.
 */
function checked(input: EntityPatch, issues: ValidationIssue[]): Partial<Values> {
  const out: Partial<Values> = {};
  const issue = (path: string, code: string) => issues.push({ path, code });
  const has = (key: Member) => Object.hasOwn(input, key) && input[key] !== undefined;

  if (has('code')) {
    if (text(input.code) && CODE_FORM.test(input.code)) out.code = input.code;
    else issue('code', 'invalid_code');
  }
  for (const key of ['name', 'legalName', 'registrationNumber'] as const) {
    if (!has(key)) continue;
    const value = input[key];
    if (!text(value) || unstorable(value)) issue(key, 'invalid_value');
    else if (charCount(value.trim()) > MAX_LENGTH[key]) issue(key, 'too_long');
    else out[key] = value.trim();
  }
  if (has('country')) {
    const value = input.country;
    if (value === null || value === '') out.country = null;
    else if (text(value) && COUNTRY_FORM.test(value)) out.country = value;
    else issue('country', 'invalid_country');
  }
  if (has('vatNumber')) {
    const value = text(input.vatNumber) ? normalizeVatNumber(input.vatNumber) : null;
    if (value !== null && (value === '' || VAT_FORM.test(value))) out.vatNumber = value;
    else issue('vatNumber', 'invalid_vat_number');
  }
  if (has('address')) {
    const address = checkedAddress(input.address, issue);
    if (address) out.address = address;
  }
  if (has('baseCurrency')) {
    if (text(input.baseCurrency) && isCurrency(input.baseCurrency)) {
      out.baseCurrency = input.baseCurrency;
    } else issue('baseCurrency', 'unknown_currency');
  }
  if (has('rateType')) {
    if (text(input.rateType) && RATE_TYPE_FORM.test(input.rateType)) out.rateType = input.rateType;
    else issue('rateType', 'invalid_rate_type');
  }
  if (has('fiscalYearStartMonth')) {
    const month = input.fiscalYearStartMonth;
    if (Number.isInteger(month) && (month as number) >= 1 && (month as number) <= 12) {
      out.fiscalYearStartMonth = month as number;
    } else issue('fiscalYearStartMonth', 'invalid_value');
  }
  if (has('timeZone')) {
    if (isTimeZone(input.timeZone)) out.timeZone = input.timeZone as string;
    else issue('timeZone', 'invalid_time_zone');
  }
  return out;
}

function checkedAddress(
  value: unknown,
  issue: (path: string, code: string) => void,
): EntityAddress | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    issue('address', 'invalid_value');
    return null;
  }
  const out: Record<string, string> = {};
  let ok = true;
  for (const [key, line] of Object.entries(value)) {
    if (!(ADDRESS_KEYS as readonly string[]).includes(key) || !text(line) || unstorable(line)) {
      issue(`address.${key}`, 'invalid_value');
      ok = false;
    } else if (charCount(line.trim()) > MAX_LENGTH.addressLine) {
      issue(`address.${key}`, 'too_long');
      ok = false;
    } else if (line.trim() !== '') out[key] = line.trim();
  }
  return ok ? (out as EntityAddress) : null;
}

function refuse(issues: ValidationIssue[]): void {
  if (issues.length > 0) throw new ValidationError(issues);
}

const limitOf = (ctx: MoneyCallContext): number =>
  limitOr(ctx.limits[MONEY_ENTITIES_LIMIT_KEY], MONEY_ENTITIES_LIMIT_DEFAULT);

/** True when `error` is the unique refusal (SQLSTATE 23505) of `constraint`. */
function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { code?: unknown; constraint_name?: unknown; message?: unknown };
  if (e.code !== '23505') return false;
  return (
    e.constraint_name === constraint ||
    (typeof e.message === 'string' && e.message.includes(constraint))
  );
}

/** A unique refusal of the entity table as the change's `CONFLICT`; anything else unchanged. */
function conflictOf(error: unknown): unknown {
  if (isUniqueViolation(error, 'legal_entities_code_key')) {
    return new MoneyEntityConflict('code_taken');
  }
  if (isUniqueViolation(error, 'legal_entities_default_idx')) {
    return new MoneyEntityConflict('version');
  }
  return error;
}

// ---------- reads inside a change ----------

type SqlRunner = Pick<TenantReadTx, 'query' | 'tenantId'>;

/**
 * The tenant's entity lock: every change here takes it before it reads anything, so the limit
 * count, the free code and the one default are judged on what the previous change committed.
 */
export async function lockEntities(tx: SqlRunner): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended('tenant.legal_entities:' || $1, 0))`,
    [tx.tenantId],
  );
}

async function idOf(tx: SqlRunner, id: string): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `select id::text as id from tenant.legal_entities
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, id],
  );
  if (!rows[0]) throw new MoneyEntityNotFound();
  return rows[0].id;
}

/** The row of `id` locked for this transaction, read through the entity helpers' shape. */
export async function lockedEntity(tx: SqlRunner, id: string): Promise<LegalEntity> {
  await idOf(tx, id);
  const entity = await entityIn(tx, id);
  if (!entity) throw new MoneyEntityNotFound();
  return entity;
}

/** One entity read in the caller's transaction (the helpers read in their own). */
export async function entityIn(tx: SqlRunner, id: string): Promise<LegalEntity | null> {
  const rows = await tx.query<{ entity: LegalEntity }>(
    `select json_build_object(
        'id', id::text, 'code', code, 'name', name, 'legalName', legal_name, 'country', country,
        'registrationNumber', registration_number, 'vatNumber', vat_number, 'address', address,
        'baseCurrency', base_currency, 'rateType', rate_type,
        'fiscalYearStartMonth', fiscal_year_start_month, 'timeZone', time_zone,
        'isDefault', is_default,
        'archivedAt', to_char(archived_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'currencyLockedAt',
          to_char(currency_locked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'version', version) as entity
       from tenant.legal_entities where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
  return rows[0]?.entity ?? null;
}

async function liveCount(tx: SqlRunner): Promise<number> {
  const rows = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.legal_entities
      where tenant_id = $1::uuid and archived_at is null`,
    [tx.tenantId],
  );
  return Number(rows[0]?.n ?? 0);
}

async function codeTaken(tx: SqlRunner, code: string, except: string | null): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from tenant.legal_entities
      where tenant_id = $1::uuid and code = $2 and ($3::uuid is null or id <> $3::uuid)`,
    [tx.tenantId, code, except],
  );
  return rows.length > 0;
}

async function hasDefault(tx: SqlRunner): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from tenant.legal_entities where tenant_id = $1::uuid and is_default`,
    [tx.tenantId],
  );
  return rows.length > 0;
}

/**
 * Whether a number was taken, or a counter set, in a fiscal year of the entity (Q14.52). Asked
 * under the entity's row lock: who inserts such a counter holds the row `for key share` first
 * (`lockEntitiesIn`), so a counter still open is waited for and then seen.
 */
async function hasFiscalCounter(tx: SqlRunner, id: string): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from tenant.record_counter_scopes
      where tenant_id = $1::uuid and scope like 'FY%|' || $2::text limit 1`,
    [tx.tenantId, id],
  );
  return rows.length > 0;
}

/** The members of `entity` an audit compares, as JSON. */
const valuesOf = (entity: LegalEntity): Values => {
  const out = {} as Record<Member, unknown>;
  for (const key of MEMBERS) out[key] = entity[key];
  return out as Values;
};

/** JSON text with object keys sorted, so two addresses compare by content, not key order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/** `[old, new]` of every member that differs. */
function changesOf(before: Partial<LegalEntity>, after: Partial<LegalEntity>): JsonObject {
  const changes: JsonObject = {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof LegalEntity>;
  for (const key of keys) {
    if (key === 'version') continue;
    const old = before[key] ?? null;
    const next = after[key] ?? null;
    if (!same(old, next)) changes[key] = [old, next] as JsonObject[string];
  }
  return changes;
}

/** The entity as a caller sees it: an empty stored name is the workspace's name (D5). */
const shown = (ctx: MoneyCallContext, entity: LegalEntity): LegalEntity => ({
  ...entity,
  name: entityName(entity, ctx.tenant.name),
});

/** Writes `values` (stored form) and the given flags to the row, raising `version`. */
async function writeRow(
  tx: TenantWriteTx,
  id: string,
  values: Partial<Values>,
  flags: { isDefault?: boolean; archived?: boolean } = {},
): Promise<LegalEntity> {
  const sets: string[] = [];
  const params: unknown[] = [tx.tenantId, id];
  for (const key of MEMBERS) {
    if (!(key in values)) continue;
    const value = values[key];
    params.push(key === 'address' ? JSON.stringify(value) : value);
    sets.push(`${COLUMN_OF[key]} = $${params.length}${key === 'address' ? '::jsonb' : ''}`);
  }
  if (flags.isDefault !== undefined) {
    params.push(flags.isDefault);
    sets.push(`is_default = $${params.length}::boolean`);
  }
  if (flags.archived !== undefined) {
    sets.push(flags.archived ? 'archived_at = now()' : 'archived_at = null');
  }
  await tx.query(
    `update tenant.legal_entities
        set ${[...sets, 'version = version + 1', 'updated_at = now()'].join(', ')}
      where tenant_id = $1::uuid and id = $2::uuid`,
    params,
  );
  const after = await entityIn(tx, id);
  if (!after) throw new Error(`legal entity ${id} was not updated`);
  return after;
}

const isUuid = (id: unknown): id is string => typeof id === 'string' && UUID.test(id);

// ---------- reads ----------

/** All entities of the tenant, archived ones too, by code, with the name rule applied. */
export async function listEntitiesFor(ctx: MoneyCallContext): Promise<LegalEntity[]> {
  return (await listEntities(ctx.db)).map((entity) => shown(ctx, entity));
}

/** The entity of `id` with the name rule applied; `NOT_FOUND` when the tenant holds none. */
export async function getEntityFor(ctx: MoneyCallContext, id: string): Promise<LegalEntity> {
  const entity = isUuid(id) ? await getEntity(ctx.db, id) : null;
  if (!entity) throw new MoneyEntityNotFound();
  return shown(ctx, entity);
}

// ---------- changes ----------

/**
 * `money.entity.create`. The first entity of a tenant without a default becomes the default, so
 * the flag is never on zero rows once an entity exists.
 */
export async function createEntity(
  ctx: MoneyCallContext,
  input: EntityInput,
): Promise<LegalEntity> {
  const issues: ValidationIssue[] = [];
  const given = checked(input, issues);
  for (const key of ['code', 'name', 'baseCurrency'] as const) {
    if (input[key] === undefined) issues.push({ path: key, code: 'required' });
  }
  refuse(issues);
  const id = newId();
  let makeDefault = false;
  try {
    const created = await commitChange<LegalEntity>(ctx.db, {
      actor: ctx.actor,
      action: 'money.entity.create',
      object: { kind: 'legal_entity', id },
      authorize: async () => {},
      validate: async (tx) => {
        await lockEntities(tx);
        if (await codeTaken(tx, given.code as string, null)) {
          throw new MoneyEntityConflict('code_taken');
        }
        if ((await liveCount(tx)) >= limitOf(ctx)) {
          refuse([{ path: 'entities', code: 'too_many' }]);
        }
        makeDefault = !(await hasDefault(tx));
      },
      apply: async (tx) => {
        const v = { ...CREATE_DEFAULTS, ...given } as Values;
        await tx.query(
          `insert into tenant.legal_entities
             (tenant_id, id, code, name, legal_name, country, registration_number, vat_number,
              address, base_currency, rate_type, fiscal_year_start_month, time_zone, is_default)
           values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13,
                   $14::boolean)`,
          [
            tx.tenantId,
            id,
            v.code,
            v.name,
            v.legalName,
            v.country,
            v.registrationNumber,
            v.vatNumber,
            JSON.stringify(v.address),
            v.baseCurrency,
            v.rateType,
            v.fiscalYearStartMonth,
            v.timeZone,
            makeDefault,
          ],
        );
        const after = await entityIn(tx, id);
        if (!after) throw new Error(`legal entity ${id} was not written`);
        return after;
      },
      audit: (after) => ({
        changes: changesOf({}, { id: after.id, ...valuesOf(after), isDefault: after.isDefault }),
      }),
      events: () => [{ topic: 'money.entity.created', payload: { id } }],
    });
    return shown(ctx, created);
  } catch (error) {
    throw conflictOf(error);
  }
}

/**
 * What an applied country pack refuses of a change (design part 14, Q14.93): once a row of
 * `tenant.country_pack_entities` exists, the country is fixed, and the fiscal year starts only in
 * a month the pack of the stored country allows. Only a member that really changes is judged, so
 * a stored month the pack no longer allows stays. A pack without `fiscalYear`, or a country whose
 * pack is gone, sets no rule for the month.
 */
async function packIssues(
  tx: SqlRunner,
  before: LegalEntity,
  given: Partial<Values>,
): Promise<ValidationIssue[]> {
  const country = given.country !== undefined && given.country !== before.country;
  const month = given.fiscalYearStartMonth;
  const newMonth = month !== undefined && month !== before.fiscalYearStartMonth;
  if (!(country || newMonth) || !(await appliedPackIn(tx, before.id))) return [];
  const issues: ValidationIssue[] = [];
  if (country) issues.push({ path: 'country', code: 'locked' });
  if (newMonth) {
    const answer = packRegistry().packFor(before.country);
    const allowed = answer.ok ? answer.pack.fiscalYear?.allowedStartMonths : undefined;
    if (allowed && !allowed.includes(month)) {
      issues.push({ path: 'fiscalYearStartMonth', code: 'not_in_pack' });
    }
  }
  return issues;
}

/**
 * `money.entity.update`: the members of `patch`, when `expectedVersion` is the stored one. A patch
 * that changes nothing is answered with the stored entity, nothing written.
 */
export async function updateEntity(
  ctx: MoneyCallContext,
  input: { id: string; expectedVersion: number; patch: EntityPatch },
): Promise<LegalEntity> {
  if (!isUuid(input.id)) throw new MoneyEntityNotFound();
  // The stored form: the audit row, the command log and the events name the row as it is kept.
  const id = input.id.toLowerCase();
  let before: LegalEntity | null = null;
  let given: Partial<Values> = {};
  try {
    const result = await commitChange<{ before: LegalEntity; after: LegalEntity }>(ctx.db, {
      actor: ctx.actor,
      action: 'money.entity.update',
      object: { kind: 'legal_entity', id },
      authorize: async () => {},
      validate: async (tx) => {
        await lockEntities(tx);
        before = await lockedEntity(tx, id);
        if (before.version !== input.expectedVersion) throw new MoneyEntityConflict('version');
        const issues: ValidationIssue[] = [];
        given = checked(input.patch ?? {}, issues);
        if (
          given.baseCurrency !== undefined &&
          given.baseCurrency !== before.baseCurrency &&
          before.currencyLockedAt !== null
        ) {
          issues.push({ path: 'baseCurrency', code: 'locked' });
        }
        if (
          given.fiscalYearStartMonth !== undefined &&
          given.fiscalYearStartMonth !== before.fiscalYearStartMonth &&
          (await hasFiscalCounter(tx, before.id))
        ) {
          issues.push({ path: 'fiscalYearStartMonth', code: 'locked' });
        }
        issues.push(...(await packIssues(tx, before, given)));
        refuse(issues);
        const after = { ...valuesOf(before), ...given };
        if (same(valuesOf(before), after)) throw new SettledMeanwhile(before);
        if (
          given.code !== undefined &&
          given.code !== before.code &&
          (await codeTaken(tx, given.code, before.id))
        ) {
          throw new MoneyEntityConflict('code_taken');
        }
      },
      apply: async (tx) => {
        const old = before as LegalEntity;
        return { before: old, after: await writeRow(tx, old.id, given) };
      },
      audit: (r) => ({ changes: changesOf(valuesOf(r.before), valuesOf(r.after)) }),
      events: () => [{ topic: 'money.entity.updated', payload: { id } }],
    });
    return shown(ctx, result.after);
  } catch (error) {
    if (error instanceof SettledMeanwhile) return shown(ctx, error.entity);
    throw conflictOf(error);
  }
}

/**
 * `money.entity.archive` and `money.entity.restore`. The default entity is never archived; a
 * restore counts against the limit. An entity already in the asked state is answered unchanged,
 * with nothing written.
 */
export async function setEntityArchived(
  ctx: MoneyCallContext,
  input: { id: string; archived: boolean },
): Promise<LegalEntity> {
  if (!isUuid(input.id)) throw new MoneyEntityNotFound();
  // The stored form: the audit row, the command log and the events name the row as it is kept.
  const id = input.id.toLowerCase();
  const current = await getEntityFor(ctx, id);
  if ((current.archivedAt !== null) === input.archived) return current;
  let before: LegalEntity | null = null;
  const result = await commitChange<{ before: LegalEntity; after: LegalEntity }>(ctx.db, {
    actor: ctx.actor,
    action: input.archived ? 'money.entity.archive' : 'money.entity.restore',
    object: { kind: 'legal_entity', id },
    authorize: async () => {},
    validate: async (tx) => {
      await lockEntities(tx);
      before = await lockedEntity(tx, id);
      if ((before.archivedAt !== null) === input.archived) throw new SettledMeanwhile(before);
      if (input.archived && before.isDefault) refuse([{ path: 'id', code: 'is_default' }]);
      if (!input.archived && (await liveCount(tx)) >= limitOf(ctx)) {
        refuse([{ path: 'entities', code: 'too_many' }]);
      }
    },
    apply: async (tx) => ({
      before: before as LegalEntity,
      after: await writeRow(tx, id, {}, { archived: input.archived }),
    }),
    audit: (r) => ({
      changes: { archivedAt: [r.before.archivedAt, r.after.archivedAt] },
    }),
    events: () => [{ topic: 'money.entity.updated', payload: { id } }],
  }).catch((error: unknown) => {
    if (error instanceof SettledMeanwhile) return { before: error.entity, after: error.entity };
    throw conflictOf(error);
  });
  return shown(ctx, result.after);
}

/**
 * `money.entity.default`: makes `id` the default; the old default loses the flag in the same
 * transaction. An archived entity is refused; the default itself is answered unchanged.
 */
export async function setDefaultEntity(
  ctx: MoneyCallContext,
  input: { id: string },
): Promise<LegalEntity> {
  if (!isUuid(input.id)) throw new MoneyEntityNotFound();
  // The stored form: the audit row, the command log and the events name the row as it is kept.
  const id = input.id.toLowerCase();
  const current = await getEntityFor(ctx, id);
  if (current.isDefault) return current;
  let previous: string | null = null;
  let before: LegalEntity | null = null;
  const result = await commitChange<{ before: LegalEntity; after: LegalEntity }>(ctx.db, {
    actor: ctx.actor,
    action: 'money.entity.default',
    object: { kind: 'legal_entity', id },
    authorize: async () => {},
    validate: async (tx) => {
      await lockEntities(tx);
      before = await lockedEntity(tx, id);
      if (before.isDefault) throw new SettledMeanwhile(before);
      if (before.archivedAt !== null) refuse([{ path: 'id', code: 'archived' }]);
    },
    apply: async (tx) => {
      const old = await tx.query<{ id: string }>(
        `update tenant.legal_entities
            set is_default = false, version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and is_default
          returning id::text as id`,
        [tx.tenantId],
      );
      previous = old[0]?.id ?? null;
      return {
        before: before as LegalEntity,
        after: await writeRow(tx, id, {}, { isDefault: true }),
      };
    },
    audit: () => ({ changes: { isDefault: [false, true] } }),
    events: () => [
      { topic: 'money.entity.updated', payload: { id } },
      ...(previous ? [{ topic: 'money.entity.updated', payload: { id: previous } }] : []),
    ],
  }).catch((error: unknown) => {
    if (error instanceof SettledMeanwhile) return { before: error.entity, after: error.entity };
    throw conflictOf(error);
  });
  return shown(ctx, result.after);
}

/**
 * Thrown from `validate` when the locked row already is what the change asks (a concurrent call
 * made it so): the transaction rolls back, nothing is written, and the caller answers the row.
 */
class SettledMeanwhile extends Error {
  constructor(readonly entity: LegalEntity) {
    super('the entity already is in the asked state');
  }
}
