// The local superuser of `pnpm db:setup` on one tenant database of the run: row-level security
// does not hold it back, so it sees the rows of every tenant. Only for tests that must look across
// tenants (the split's attack case of packages/server/test/isolation/record-storage.test.ts); a
// test that acts as a product role uses `withConn` with that role.
import postgres from 'postgres';
import type { Row, SqlRunner } from '../src/contract.ts';
import { commandEnv, loadDbEnv } from '../src/env.ts';
import { LOCAL_SUPERUSER } from '../src/testing.ts';

/** Runs one statement as the local superuser on the tenant database `databaseId`. */
export async function superuserQuery<R extends Row = Row>(
  databaseId: string,
  text: string,
  params: readonly unknown[] = [],
): Promise<R[]> {
  const { tenantUrls } = loadDbEnv('migrator', commandEnv(undefined));
  const found = tenantUrls[databaseId];
  if (!found) throw new Error(`no tenant database "${databaseId}" is configured`);
  const url = new URL(found);
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    const rows = await sql.unsafe(text, params as never[]);
    return rows.map((row) => ({ ...row })) as unknown as R[];
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Runs `fn` on one connection of the local superuser to the platform database, in a transaction
 * that is always rolled back: `fn` writes platform rows no other session ever sees, and calls a
 * function as an app role after `set local role`.
 */
export async function superuserOnPlatform<T>(fn: (conn: SqlRunner) => Promise<T>): Promise<T> {
  const url = new URL(loadDbEnv('migrator', commandEnv(undefined)).platformUrl);
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  const conn: SqlRunner = {
    async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      const rows = await sql.unsafe(text, params as never[]);
      return rows.map((row) => ({ ...row })) as unknown as R[];
    },
  };
  try {
    await conn.query('begin');
    try {
      return await fn(conn);
    } finally {
      await conn.query('rollback');
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}
