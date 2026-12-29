// Warehouse settings (design part 16, 4.3 and 4.4): the org units of kind `warehouse` with the
// legal entity their stock belongs to, whether that stock may go below zero, and their address.
// One row of `tenant.inventory_warehouses` per unit that was set up; a unit without a row is
// listed as not set up (`version` null). A save is one `commitChange` on the caller's tenant
// handle. It locks the settings row `for update` before it judges anything, and posting locks the
// same row `for share` (`warehouseSettings`), so the entity of a warehouse never changes between
// the checks of a posting and its writes. Lock order of a save: settings row, unit, entity; the
// entity only `for key share`, so a change that updated the entity first (`lockEntityCurrency`) and
// then asks for the settings row does not deadlock with a save. A unit with a settings row keeps
// its kind: `saveOrgUnit` refuses another one (`warehouse_in_use`).
// Another tenant's unit or entity is refused exactly as one that does not exist.
import {
  type Actor,
  commitChange,
  type JsonObject,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
  WAREHOUSE_UNSET,
} from '@erp/db';
import type { OrgUnit } from '@erp/permissions';
import { listOrgUnits } from '@erp/permissions/server';
import { lockEntitiesIn } from '@erp/records/entities';

/**
 * One org unit of kind `warehouse`; `legalEntityId` is null until it is set up, and so is `version`,
 * except after a tenant restore that took the settings away: then the next set-up names it.
 */
export interface Warehouse {
  orgUnitId: string;
  code: OrgUnit['code'];
  name: Record<string, string>;
  archived: boolean;
  legalEntityId: string | null;
  allowNegative: boolean;
  address: string;
  version: number | null;
}

/** What preview and posting need to know of a warehouse that is set up. */
export interface WarehouseSettings {
  orgUnitId: string;
  legalEntityId: string;
  allowNegative: boolean;
  /** Whether the org unit is archived. */
  archived: boolean;
}

export interface WarehouseInput {
  orgUnitId: string;
  legalEntityId: string;
  allowNegative: boolean;
  /** Absent: the stored address stays (empty on the first save). */
  address?: string;
  /** The version the caller read; absent when it read none. */
  expectedVersion?: number;
}

/** The settings row is not the one the caller read, or was set up meanwhile. */
export class WarehouseConflict extends Error {
  readonly code = 'CONFLICT';
  readonly reason = 'version';
  constructor() {
    super('the warehouse settings were changed by someone else');
    this.name = 'WarehouseConflict';
  }
}

const WAREHOUSE = 'warehouse';
const ADDRESS_MAX = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id as stored (lower case), or null when it is no UUID and so names nothing. */
const storedId = (id: unknown): string | null =>
  typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null;

type SqlRunner = Pick<TenantReadTx, 'query' | 'tenantId'>;

// ---------- reads ----------

/** The row a tenant restore leaves for a warehouse set up after its point has no entity: null here. */
const SETTINGS_COLUMNS = `org_unit_id::text as org_unit_id,
  nullif(legal_entity_id, '${WAREHOUSE_UNSET}'::uuid)::text as legal_entity_id,
  allow_negative, address, version`;

type SettingsRow = {
  org_unit_id: string;
  legal_entity_id: string | null;
  allow_negative: boolean;
  address: string;
  version: number;
};

type Unit = Pick<OrgUnit, 'id' | 'kind' | 'code' | 'name' | 'archived'>;

const warehouseOf = (unit: Unit, row: SettingsRow | undefined): Warehouse => ({
  orgUnitId: unit.id,
  code: unit.code,
  name: unit.name,
  archived: unit.archived,
  legalEntityId: row?.legal_entity_id ?? null,
  allowNegative: row?.allow_negative ?? false,
  address: row?.address ?? '',
  version: row?.version ?? null,
});

/** Every org unit of kind `warehouse`, set up or not, archived ones too, in creation order. */
export async function listWarehouses(db: TenantDb): Promise<Warehouse[]> {
  const units = (await listOrgUnits(db)).filter((unit) => unit.kind === WAREHOUSE);
  if (units.length === 0) return [];
  const rows = await db.read((tx) =>
    tx.query<SettingsRow>(
      `select ${SETTINGS_COLUMNS} from tenant.inventory_warehouses where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  const byUnit = new Map(rows.map((row) => [row.org_unit_id, row]));
  return units.map((unit) => warehouseOf(unit, byUnit.get(unit.id)));
}

/**
 * The settings of these units by unit id (lower case). Absent from the map: a unit the tenant
 * does not hold, one of another kind and a warehouse not set up. `lock: 'share'` needs a write
 * transaction and keeps every row found as it is until that transaction ends: a save waits.
 */
export async function warehouseSettings(
  source: TenantDb | TenantWriteTx,
  orgUnitIds: readonly string[],
  opts: { lock?: 'share' } = {},
): Promise<Map<string, WarehouseSettings>> {
  if ('read' in source) {
    if (opts.lock) throw new TypeError('warehouseSettings: a lock needs a write transaction');
    return source.read((tx) => settingsIn(tx, orgUnitIds, false));
  }
  return settingsIn(source, orgUnitIds, opts.lock === 'share');
}

async function settingsIn(
  tx: SqlRunner,
  orgUnitIds: readonly string[],
  lock: boolean,
): Promise<Map<string, WarehouseSettings>> {
  const ids = [...new Set(orgUnitIds.map(storedId).filter((id) => id !== null))];
  if (ids.length === 0) return new Map();
  const rows = await tx.query<{
    org_unit_id: string;
    legal_entity_id: string;
    allow_negative: boolean;
    archived: boolean;
  }>(
    `select w.org_unit_id::text as org_unit_id, w.legal_entity_id::text as legal_entity_id,
            w.allow_negative, u.archived_at is not null as archived
       from tenant.inventory_warehouses w
       join tenant.org_units u on u.tenant_id = w.tenant_id and u.id = w.org_unit_id
      where w.tenant_id = $1::uuid and w.org_unit_id = any($2::uuid[]) and u.kind = $3
        and w.legal_entity_id <> '${WAREHOUSE_UNSET}'::uuid
      order by w.org_unit_id
      ${lock ? 'for share of w' : ''}`,
    [tx.tenantId, ids, WAREHOUSE],
  );
  return new Map(
    rows.map((row) => [
      row.org_unit_id,
      {
        orgUnitId: row.org_unit_id,
        legalEntityId: row.legal_entity_id,
        allowNegative: row.allow_negative,
        archived: row.archived,
      },
    ]),
  );
}

// ---------- the change ----------

/** The settings row of the unit, locked against every other save and posting. */
async function lockedRow(tx: SqlRunner, orgUnitId: string): Promise<SettingsRow | null> {
  const rows = await tx.query<SettingsRow>(
    `select ${SETTINGS_COLUMNS} from tenant.inventory_warehouses
      where tenant_id = $1::uuid and org_unit_id = $2::uuid for update`,
    [tx.tenantId, orgUnitId],
  );
  return rows[0] ?? null;
}

/** The unit; `for share` waits for an archive or a change of kind in flight. */
async function lockedUnit(tx: SqlRunner, id: string): Promise<Unit | null> {
  const rows = await tx.query<Unit & Record<string, unknown>>(
    `select id::text as id, kind, code, name, archived_at is not null as archived
       from tenant.org_units where tenant_id = $1::uuid and id = $2::uuid for share`,
    [tx.tenantId, id],
  );
  return rows[0] ?? null;
}

/**
 * The refusal code of the entity, or null. The lock waits for an archive in flight, which takes the
 * row `for update`, and not for a change that only holds the entity by a plain update.
 */
async function entityIssue(tx: TenantWriteTx, id: string | null): Promise<string | null> {
  if (id === null) return 'unknown_entity';
  const entity = (await lockEntitiesIn(tx, [id])).get(id);
  if (!entity) return 'unknown_entity';
  return entity.archivedAt === null ? null : 'archived_entity';
}

/**
 * Whether a live balance names the warehouse. A statement of its own after the row lock, so it
 * sees what the posting that lock waited for has committed.
 */
async function hasStock(tx: SqlRunner, orgUnitId: string): Promise<boolean> {
  const rows = await tx.query<{ found: boolean }>(
    `select exists (select 1 from tenant.rt_stock_balance
       where tenant_id = $1::uuid and warehouse_id = $2::uuid and deleted_at is null) as found`,
    [tx.tenantId, orgUnitId],
  );
  return rows[0]?.found === true;
}

/**
 * The refusal code of an address, or null. Characters are code points, as the column check counts
 * them; PostgreSQL stores neither a NUL character nor half of a surrogate pair.
 */
function addressIssue(address: string): string | null {
  if (address.includes('\u0000') || /\p{Cs}/u.test(address)) return 'invalid_value';
  return [...address].length > ADDRESS_MAX ? 'too_long' : null;
}

/** The audit detail: `[old, new]` per changed member, and only whether the address changed. */
function auditOf(before: SettingsRow | null, after: SettingsRow): JsonObject {
  const changes: JsonObject = {};
  if (before?.legal_entity_id !== after.legal_entity_id) {
    changes.legalEntityId = [before?.legal_entity_id ?? null, after.legal_entity_id];
  }
  if (before?.allow_negative !== after.allow_negative) {
    changes.allowNegative = [before?.allow_negative ?? null, after.allow_negative];
  }
  return { changes, addressChanged: (before?.address ?? '') !== after.address };
}

/**
 * `inventory.warehouse.save`: sets a warehouse up, or changes its settings when `expectedVersion`
 * is the stored version. Refusals are a `ValidationError` (`not_warehouse`, `archived_unit`,
 * `unknown_entity`, `archived_entity`, `warehouse_in_use`, `too_long`, `invalid_value`) or a
 * `WarehouseConflict`; they write nothing.
 */
export async function saveWarehouse(
  ctx: { db: TenantDb; actor: Actor },
  input: WarehouseInput,
): Promise<Warehouse> {
  const orgUnitId = storedId(input.orgUnitId);
  if (orgUnitId === null) {
    throw new ValidationError([{ path: 'orgUnitId', code: 'not_warehouse' }]);
  }
  const legalEntityId = storedId(input.legalEntityId);
  let before: SettingsRow | null = null;
  let unit: Unit | null = null;
  const saved = await commitChange<{ row: SettingsRow; warehouse: Warehouse }>(ctx.db, {
    actor: ctx.actor,
    action: 'inventory.warehouse.save',
    object: { kind: WAREHOUSE, id: orgUnitId },
    authorize: async () => {},
    validate: async (tx) => {
      before = await lockedRow(tx, orgUnitId);
      unit = await lockedUnit(tx, orgUnitId);
      if (unit?.kind !== WAREHOUSE) {
        throw new ValidationError([{ path: 'orgUnitId', code: 'not_warehouse' }]);
      }
      if (unit.archived) {
        throw new ValidationError([{ path: 'orgUnitId', code: 'archived_unit' }]);
      }
      if (before?.version !== input.expectedVersion) throw new WarehouseConflict();

      const issues: ValidationIssue[] = [];
      const entity = await entityIssue(tx, legalEntityId);
      if (entity !== null) {
        issues.push({ path: 'legalEntityId', code: entity });
      } else if (
        before !== null &&
        before.legal_entity_id !== legalEntityId &&
        (await hasStock(tx, orgUnitId))
      ) {
        issues.push({ path: 'legalEntityId', code: 'warehouse_in_use' });
      }
      const address = input.address === undefined ? null : addressIssue(input.address);
      if (address !== null) issues.push({ path: 'address', code: address });
      if (issues.length > 0) throw new ValidationError(issues);
    },
    apply: async (tx) => {
      // The insert waits for another first save in flight and writes nothing when that one won;
      // the update cannot lose, its row is locked.
      const rows = await tx.query<SettingsRow>(
        before === null
          ? `insert into tenant.inventory_warehouses
               (tenant_id, org_unit_id, legal_entity_id, allow_negative, address, updated_by)
             values ($1::uuid, $2::uuid, $3::uuid, $4::boolean, coalesce($5::text, ''), $6::uuid)
             on conflict (tenant_id, org_unit_id) do nothing
             returning ${SETTINGS_COLUMNS}`
          : `update tenant.inventory_warehouses
                set legal_entity_id = $3::uuid, allow_negative = $4::boolean,
                    address = coalesce($5::text, address), version = version + 1,
                    updated_at = now(), updated_by = $6::uuid
              where tenant_id = $1::uuid and org_unit_id = $2::uuid
              returning ${SETTINGS_COLUMNS}`,
        [
          tx.tenantId,
          orgUnitId,
          legalEntityId,
          input.allowNegative,
          input.address ?? null,
          ctx.actor.userId,
        ],
      );
      const row = rows[0];
      if (!row) throw new WarehouseConflict();
      return { row, warehouse: warehouseOf(unit as Unit, row) };
    },
    audit: ({ row }) => auditOf(before, row),
    events: () => [{ topic: 'inventory.warehouse.saved', payload: { orgUnitId } }],
  });
  return saved.warehouse;
}
