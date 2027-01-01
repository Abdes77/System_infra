// Entity helpers (design part 14, D16 and 4.2): the one implementation that reads and creates a
// tenant's legal entities (`tenant.legal_entities`) for the server, the record store and part 15.
// Every read goes through the given tenant handle; every write is one `commitChange`.
// Exported only through `@erp/records/entities`, never through `system` or the root index.
import {
  type Actor,
  commitChange,
  type JsonObject,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';

export interface LegalEntity {
  id: string;
  code: string;
  name: string;
  legalName: string;
  country: string | null;
  registrationNumber: string;
  vatNumber: string;
  address: { line1?: string; line2?: string; postalCode?: string; city?: string; region?: string };
  baseCurrency: string;
  rateType: string;
  fiscalYearStartMonth: number;
  timeZone: string;
  isDefault: boolean;
  archivedAt: string | null;
  currencyLockedAt: string | null;
  version: number;
}

type EntityRow = {
  id: string;
  code: string;
  name: string;
  legal_name: string;
  country: string | null;
  registration_number: string;
  vat_number: string;
  address: LegalEntity['address'] | string;
  base_currency: string;
  rate_type: string;
  fiscal_year_start_month: number | string;
  time_zone: string;
  is_default: boolean;
  archived_at: Date | string | null;
  currency_locked_at: Date | string | null;
  version: number | string;
};

type SqlRunner = Pick<TenantReadTx, 'query' | 'tenantId'>;

const COLUMNS = `id::text as id, code, name, legal_name, country, registration_number, vat_number,
  address, base_currency, rate_type, fiscal_year_start_month, time_zone, is_default,
  archived_at, currency_locked_at, version`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

const isoOrNull = (value: Date | string | null): string | null =>
  value === null ? null : (value instanceof Date ? value : new Date(value)).toISOString();

function entityOf(row: EntityRow): LegalEntity {
  const address = typeof row.address === 'string' ? JSON.parse(row.address) : row.address;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    legalName: row.legal_name,
    country: row.country,
    registrationNumber: row.registration_number,
    vatNumber: row.vat_number,
    address: (address ?? {}) as LegalEntity['address'],
    baseCurrency: row.base_currency,
    rateType: row.rate_type,
    fiscalYearStartMonth: Number(row.fiscal_year_start_month),
    timeZone: row.time_zone,
    isDefault: row.is_default,
    archivedAt: isoOrNull(row.archived_at),
    currencyLockedAt: isoOrNull(row.currency_locked_at),
    version: Number(row.version),
  };
}

async function selectOne(tx: SqlRunner, where: string, params: unknown[]) {
  const rows = await tx.query<EntityRow>(
    `select ${COLUMNS} from tenant.legal_entities
      where tenant_id = $1::uuid and ${where}
      limit 1`,
    [tx.tenantId, ...params],
  );
  return rows[0] ? entityOf(rows[0]) : null;
}

/** All entities of the tenant, archived ones too, ordered by `code`. */
export function listEntities(db: TenantDb): Promise<LegalEntity[]> {
  return db.read(async (tx) => {
    const rows = await tx.query<EntityRow>(
      `select ${COLUMNS} from tenant.legal_entities where tenant_id = $1::uuid order by code`,
      [tx.tenantId],
    );
    return rows.map(entityOf);
  });
}

/** The entity with this id, or `null` (also for an id of another tenant or a malformed id). */
export async function getEntity(db: TenantDb, id: string): Promise<LegalEntity | null> {
  if (!isUuid(id)) return null;
  return db.read((tx) => selectOne(tx, 'id = $2::uuid', [id]));
}

/** The tenant's default entity, or `null` while it has none (design 3.3). */
export function defaultEntity(db: TenantDb): Promise<LegalEntity | null> {
  return db.read((tx) => defaultEntityIn(tx));
}

/** `defaultEntity`, read in one statement inside the caller's transaction. */
export function defaultEntityIn(tx: SqlRunner): Promise<LegalEntity | null> {
  return selectOne(tx, 'is_default', []);
}

/**
 * The entities of these ids, read in one statement inside the caller's transaction. Ids that
 * name no row of the tenant (another tenant's, malformed ones) are absent from the map.
 */
export function entitiesIn(
  tx: TenantReadTx,
  ids: readonly string[],
): Promise<Map<string, LegalEntity>> {
  return selectMany(tx, ids, '');
}

/**
 * `entitiesIn` with the rows locked `for key share` until `tx` ends: for a caller whose write rests
 * on a member that must not change under it (the fiscal year start of a number). An entity change
 * takes its row `for update` first (`money.entities.update`), so it waits for `tx`, and a caller
 * that waited for it reads the row it committed. `for key share` conflicts with nothing weaker: the
 * plain updates of a row (`setDefaultEntity` on the old default, `lockEntityCurrency`) neither wait
 * for the caller nor make it wait, so two entities locked one after the other cannot deadlock with
 * them. That holds for a caller that took no plain lock before: a transaction that updated one entity
 * (`lockEntityCurrency`) and then locks another here can deadlock with `setDefaultEntity`, which
 * holds the new default and waits for the old one. Such a transaction takes its numbers first.
 */
export function lockEntitiesIn(
  tx: TenantWriteTx,
  ids: readonly string[],
): Promise<Map<string, LegalEntity>> {
  return selectMany(tx, ids, ' order by id for key share');
}

async function selectMany(
  tx: SqlRunner,
  ids: readonly string[],
  tail: '' | ' order by id for key share',
): Promise<Map<string, LegalEntity>> {
  const wanted = [...new Set(ids.filter(isUuid).map((id) => id.toLowerCase()))];
  const found = new Map<string, LegalEntity>();
  if (wanted.length === 0) return found;
  const rows = await tx.query<EntityRow>(
    `select ${COLUMNS} from tenant.legal_entities
      where tenant_id = $1::uuid and id = any($2::uuid[])${tail}`,
    [tx.tenantId, wanted],
  );
  for (const row of rows) found.set(row.id, entityOf(row));
  return found;
}

/** Sets `currency_locked_at` when it is null, inside the caller's transaction. */
export async function lockEntityCurrency(tx: TenantWriteTx, id: string): Promise<void> {
  if (!isUuid(id)) return;
  await tx.query(
    `update tenant.legal_entities set currency_locked_at = now()
      where tenant_id = $1::uuid and id = $2::uuid and currency_locked_at is null`,
    [tx.tenantId, id],
  );
}

/**
 * Thrown inside a change that finds the row it read no longer fit (made default meanwhile, or its
 * code changed); the change writes nothing and the caller reads anew.
 */
class LostRace extends Error {}

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

/** Attempts before a lost race is given up; each lost race leaves a row the next attempt finds. */
const ENSURE_ATTEMPTS = 3;

/**
 * Returns the tenant's default entity, creating it when there is none: a row with `code` is made
 * default (and restored when archived), else a new row is inserted. When a concurrent call wins,
 * this call returns the winner's row.
 */
export async function ensureDefaultEntity(
  db: TenantDb,
  actor: Actor,
  init: { name: string; code?: string; baseCurrency?: string },
): Promise<LegalEntity> {
  const code = init.code ?? 'MAIN';
  const baseCurrency = init.baseCurrency ?? 'USD';
  for (let attempt = 1; ; attempt++) {
    const current = await db.read(async (tx) => ({
      fallback: await selectOne(tx, 'is_default', []),
      withCode: await selectOne(tx, 'code = $2', [code]),
    }));
    if (current.fallback) return current.fallback;
    try {
      return current.withCode
        ? await makeDefault(db, actor, current.withCode)
        : await insertDefault(db, actor, { name: init.name, code, baseCurrency });
    } catch (error) {
      // The change's transaction is over here: the loser of a race reads the winner's row anew.
      if (!(error instanceof LostRace) && !isUniqueViolation(error)) throw error;
      const winner = await defaultEntity(db);
      if (winner) return winner;
      if (attempt >= ENSURE_ATTEMPTS) throw error;
    }
  }
}

function makeDefault(db: TenantDb, actor: Actor, entity: LegalEntity): Promise<LegalEntity> {
  // The archive time the change clears, as it was under the row lock (not as first read).
  let archivedBefore: string | null = null;
  return commitChange<LegalEntity>(db, {
    actor,
    action: 'money.entity.default',
    object: { kind: 'legal_entity', id: entity.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const locked = await tx.query<{ archived_at: Date | string | null }>(
        `select archived_at from tenant.legal_entities
          where tenant_id = $1::uuid and id = $2::uuid and code = $3 and not is_default
          for update`,
        [tx.tenantId, entity.id, entity.code],
      );
      if (!locked[0]) throw new LostRace('the entity was made default or renamed meanwhile');
      archivedBefore = isoOrNull(locked[0].archived_at);
      const rows = await tx.query<EntityRow>(
        `update tenant.legal_entities
            set is_default = true, archived_at = null,
                version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid
          returning ${COLUMNS}`,
        [tx.tenantId, entity.id],
      );
      if (!rows[0]) throw new Error(`legal entity ${entity.id} was not updated`);
      return entityOf(rows[0]);
    },
    audit: (after) => {
      const changes: JsonObject = { isDefault: [false, true] };
      if (archivedBefore !== null) changes.archivedAt = [archivedBefore, after.archivedAt];
      return { changes };
    },
    events: (after) => [{ topic: 'money.entity.updated', payload: { id: after.id } }],
  });
}

function insertDefault(
  db: TenantDb,
  actor: Actor,
  values: { name: string; code: string; baseCurrency: string },
): Promise<LegalEntity> {
  const id = newId();
  return commitChange<LegalEntity>(db, {
    actor,
    action: 'money.entity.create',
    object: { kind: 'legal_entity', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query<EntityRow>(
        `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency, is_default)
         values ($1::uuid, $2::uuid, $3, $4, $5, true)
         returning ${COLUMNS}`,
        [tx.tenantId, id, values.code, values.name, values.baseCurrency],
      );
      if (!rows[0]) throw new Error(`legal entity ${id} was not written`);
      return entityOf(rows[0]);
    },
    audit: () => ({
      changes: {
        id: [null, id],
        code: [null, values.code],
        name: [null, values.name],
        baseCurrency: [null, values.baseCurrency],
        isDefault: [null, true],
      },
    }),
    events: () => [{ topic: 'money.entity.created', payload: { id } }],
  });
}
