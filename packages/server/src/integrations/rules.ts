// The sync rules of a tenant (docs/design/part-37.md section 3; autobuild/SPEC.md Q37.73, Q37.74):
// the rows of `tenant.integration_sync_rules` (TINTS01), read through the tenant read transaction.
// A rule pushes the records of one type, read as its role (`records.ts`), to one object of a
// connection when they are created or updated and its conditions hold. The mapping is parsed with
// `parseMapping` (`mapping.ts`) and the conditions with `parseExpr` of `@erp/records/expr`: JSON,
// never code. A row that no longer parses (written by something other than the save check of
// TINTS10) counts as no rule: it plans and delivers nothing, and is logged by its id only.
import type { TenantDb } from '@erp/db';
import { type Expr, parseExpr } from '@erp/records/expr';
import { type MappingEntry, parseMapping } from './mapping.ts';

/** The events a rule may take (`events` of the row). */
export type SyncEvent = 'created' | 'updated';

/** One row of `tenant.integration_sync_rules`, its columns in camelCase, parsed. */
export interface SyncRule {
  tenantId: string;
  id: string;
  name: string;
  connectionId: string;
  /** The adapter's object the records go to (`contact`, `deal`, ...). */
  object: string;
  typeId: string;
  events: SyncEvent[];
  /** The role the records are read as (`ruleStore` of `records.ts`). */
  roleId: string;
  mapping: MappingEntry[];
  /** `min_conditions`: the record store's condition a record must meet; null: every record. */
  conditions: Expr | null;
  active: boolean;
  version: number;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface RuleSqlRow {
  [column: string]: unknown;
  tenant_id: string;
  id: string;
  name: string;
  connection_id: string;
  object: string;
  type_id: string;
  events: string[];
  role_id: string;
  mapping: unknown;
  min_conditions: unknown;
  active: boolean;
  version: number;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

const SELECT_RULE = `select tenant_id::text, id::text, name, connection_id::text, object,
  type_id::text, events, role_id::text, mapping, min_conditions, active, version,
  created_by::text, created_at, updated_at
  from tenant.integration_sync_rules`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isEvent = (e: string): e is SyncEvent => e === 'created' || e === 'updated';

/** The rule of a row; null (logged by id) when its mapping or its conditions do not parse. */
function toRule(row: RuleSqlRow): SyncRule | null {
  let mapping: MappingEntry[];
  let conditions: Expr | null;
  try {
    mapping = parseMapping(row.mapping);
    conditions = row.min_conditions === null ? null : parseExpr(row.min_conditions);
  } catch {
    console.warn('integrations.rule_unreadable', { ruleId: row.id });
    return null;
  }
  return {
    tenantId: row.tenant_id,
    id: row.id,
    name: row.name,
    connectionId: row.connection_id,
    object: row.object,
    typeId: row.type_id,
    events: (row.events ?? []).filter(isEvent),
    roleId: row.role_id,
    mapping,
    conditions,
    active: row.active,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** One rule of this tenant, active or not, or null (also for a malformed id or a bad row). */
export async function readRule(db: TenantDb, id: string): Promise<SyncRule | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const [row] = await db.read((tx) =>
    tx.query<RuleSqlRow>(`${SELECT_RULE} where id = $1::uuid`, [id]),
  );
  return row ? toRule(row) : null;
}

/**
 * The active rules of this tenant for records of `typeId` whose `events` hold `event`, oldest
 * first, in one read transaction.
 */
export async function activeRulesFor(
  db: TenantDb,
  typeId: string,
  event: SyncEvent,
): Promise<SyncRule[]> {
  if (typeof typeId !== 'string' || !UUID.test(typeId) || !isEvent(event)) return [];
  const rows = await db.read((tx) =>
    tx.query<RuleSqlRow>(
      `${SELECT_RULE} where type_id = $1::uuid and active and $2 = any(events)
        order by created_at, id`,
      [typeId, event],
    ),
  );
  return rows.map(toRule).filter((r): r is SyncRule => r !== null);
}
