// The local superuser of `pnpm db:setup` on one tenant database of the run: row-level security
// does not hold it back, so it sees the rows of every tenant. Only for tests that must look across
// tenants (the split's attack case of packages/server/test/isolation/record-storage.test.ts); a
// test that acts as a product role uses `withConn` with that role.
import postgres from 'postgres';
import type { Row } from '../src/contract.ts';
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
