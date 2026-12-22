// The rows of `tenant.api_keys` (docs/design/part-09.md 3.1).
import type { TenantDb } from '@erp/db';

/** A key as the server reads it. `secretHash` never leaves the server. */
export interface ApiKeyRow {
  id: string;
  name: string;
  roleId: string;
  /** Lower-case hex SHA-256 of the secret's text. */
  secretHash: string;
  last4: string;
  status: 'active' | 'revoked';
  expiresAt: Date | null;
  version: number;
  createdAt: Date;
  createdBy: string;
}

/**
 * One key of this tenant by its primary key, or null. Read on every request and never cached
 * (design 2.11): a revoked key stops at once.
 */
export async function readApiKey(db: TenantDb, keyId: string): Promise<ApiKeyRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<{
      id: string;
      name: string;
      role_id: string;
      secret_hash: string;
      last4: string;
      status: 'active' | 'revoked';
      expires_at: Date | null;
      version: number;
      created_at: Date;
      created_by: string;
    }>(
      `select id::text, name, role_id::text, secret_hash, last4, status, expires_at, version,
              created_at, created_by::text
         from tenant.api_keys
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, keyId],
    ),
  );
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    roleId: row.role_id,
    secretHash: row.secret_hash,
    last4: row.last4,
    status: row.status,
    expiresAt: row.expires_at,
    version: row.version,
    createdAt: row.created_at,
    createdBy: row.created_by,
  };
}
