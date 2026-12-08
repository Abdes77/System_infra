// The connections of a tenant (docs/design/part-08.md 3.1 and 4.2): rows of
// `tenant.integration_connections`, read through the tenant read transaction. The secret box is
// returned sealed; only `callConnector` opens it, and nothing here returns a secret value.
import type { JsonObject } from '@erp/config';
import type { TenantDb } from '@erp/db';
import type { SecretBox } from './secret-box.ts';

/** One row of `tenant.integration_connections`, its columns in camelCase. */
export interface ConnectionRow {
  tenantId: string;
  id: string;
  key: string;
  name: string;
  connector: string;
  host: string;
  settings: JsonObject;
  /** Null when no secret is set. */
  secretBox: SecretBox | null;
  secretNames: string[];
  status: 'active' | 'disabled';
  version: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  updatedBy: string | null;
  lastTestAt: Date | null;
  lastTestOk: boolean | null;
  lastTestCode: string | null;
}

interface ConnectionSqlRow {
  [column: string]: unknown;
  tenant_id: string;
  id: string;
  key: string;
  name: string;
  connector: string;
  host: string;
  settings: JsonObject;
  secret_box: SecretBox | null;
  secret_names: string[];
  status: 'active' | 'disabled';
  version: number;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
  last_test_at: Date | null;
  last_test_ok: boolean | null;
  last_test_code: string | null;
}

const SELECT_CONNECTION = `select tenant_id::text, id::text, key, name, connector, host, settings,
  secret_box, secret_names, status, version, created_at, updated_at, created_by::text,
  updated_by::text, last_test_at, last_test_ok, last_test_code
  from tenant.integration_connections`;

function toConnection(row: ConnectionSqlRow): ConnectionRow {
  return {
    tenantId: row.tenant_id,
    id: row.id,
    key: row.key,
    name: row.name,
    connector: row.connector,
    host: row.host,
    settings: row.settings ?? {},
    secretBox: row.secret_box ?? null,
    secretNames: [...(row.secret_names ?? [])],
    status: row.status,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    lastTestAt: row.last_test_at,
    lastTestOk: row.last_test_ok,
    lastTestCode: row.last_test_code,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One connection of this tenant in one read transaction, or null (also for a malformed id). */
export async function readConnection(db: TenantDb, id: string): Promise<ConnectionRow | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  return db.read(async (tx) => {
    const rows = await tx.query<ConnectionSqlRow>(`${SELECT_CONNECTION} where id = $1::uuid`, [id]);
    const row = rows[0];
    return row ? toConnection(row) : null;
  });
}
