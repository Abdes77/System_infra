// Helpers of the public API's tests: a key written directly (no procedure makes one yet) and a call
// of `/api/v1` as a program makes it.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { mintApiKey } from '../../src/api-keys/format.ts';
import type { TestApp } from '../../src/testing.ts';

/** Runs one statement on the tenant's own rows as the migrator. */
export async function tenantSql(tenantId: string, text: string, params: unknown[]): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query(text, params);
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/**
 * An API key of the tenant that acts as the role; active and without an end unless `over` says,
 * with an id and a creator of its own unless `over` names them.
 */
export async function keyFor(
  tenant: { tenantId: string },
  roleId: string,
  over: { expiresAt?: Date; status?: 'revoked'; id?: string; createdBy?: string } = {},
): Promise<{ id: string; key: string }> {
  const id = over.id ?? newId();
  const { key, secretHash, last4 } = mintApiKey(tenant.tenantId, id);
  await tenantSql(
    tenant.tenantId,
    `insert into tenant.api_keys
       (tenant_id, id, name, role_id, secret_hash, last4, status, expires_at, created_by)
     values ($1::uuid, $2::uuid, 'Test key', $3::uuid, $4, $5, $6, $7::timestamptz, $8::uuid)`,
    [
      tenant.tenantId,
      id,
      roleId,
      secretHash,
      last4,
      over.status ?? 'active',
      over.expiresAt?.toISOString() ?? null,
      over.createdBy ?? newId(),
    ],
  );
  return { id, key };
}

/** The request of a program: `path` is `records/list`; `key: null` sends no `authorization`. */
export const v1Request = (
  host: string,
  key: string | null,
  path: string,
  input?: unknown,
  headers: Record<string, string> = {},
): Request =>
  new Request(`https://${host}/api/v1/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key === null ? {} : { authorization: `Bearer ${key}` }),
      ...headers,
    },
    body: JSON.stringify(input ?? {}),
  });

/** `POST https://<host>/api/v1/<path>`; `body` is the parsed JSON, undefined for an empty one. */
export async function v1(
  app: Pick<TestApp, 'fetch'>,
  host: string,
  key: string | null,
  path: string,
  input?: unknown,
): Promise<{ status: number; body: unknown; headers: Headers }> {
  const res = await app.fetch(v1Request(host, key, path, input));
  const text = await res.text();
  return {
    status: res.status,
    body: text === '' ? undefined : JSON.parse(text),
    headers: res.headers,
  };
}
