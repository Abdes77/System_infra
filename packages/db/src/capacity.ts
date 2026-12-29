// How large a tenant database is (docs/design/part-30.md 2.12; TS6CS07), for the hourly look at the
// room of the shared databases. Every app role may ask it; it is asked as erp_admin, the role of the
// staff process that looks.
import type { Env } from './env.ts';
import { openTenantPool, tenantStatement } from './tenant-db.ts';

/** How long `databaseSizeBytes` waits for an answer unless told otherwise, in milliseconds. */
export const SIZE_LIMIT_MS = 10_000;

export interface DatabaseSizeOptions {
  env?: Env;
  /** Rejects after this long, opening the connection included (default 10 seconds). */
  timeoutMs?: number;
}

/**
 * The bytes the tenant database `databaseId` takes on disk (`pg_database_size`), as erp_admin: one
 * statement on the pool every admin transaction of that database uses, outside any transaction and
 * for no tenant. Past `timeoutMs` it rejects with the code `TIMEOUT`; the statement itself is left to
 * end by itself and its late answer is dropped.
 */
export async function databaseSizeBytes(
  databaseId: string,
  opts: DatabaseSizeOptions = {},
): Promise<number> {
  const { env, timeoutMs = SIZE_LIMIT_MS } = opts;
  const answer = (async () => {
    const sql = await openTenantPool(databaseId, 'admin', env);
    const text = 'select pg_database_size(current_database())';
    const [row] = await tenantStatement(sql, databaseId, 'admin', env, text);
    const bytes = Number(row?.pg_database_size);
    if (!Number.isSafeInteger(bytes)) throw new Error(`database "${databaseId}" told no size`);
    return bytes;
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`database "${databaseId}" told no size within ${timeoutMs} ms`);
      reject(Object.assign(error, { code: 'TIMEOUT' }));
    }, timeoutMs);
  });
  try {
    // The race also handles a rejection of `answer` that comes after the limit.
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
}
