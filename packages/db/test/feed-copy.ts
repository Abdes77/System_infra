// A database of its own for the tests that call `feed.expire()` (migration 0600). The function
// truncates the parts of the change feed ahead and waits one second for the lock of each; any open
// transaction that read the feed holds them all, and a `pg_dump` of the restore tests
// (tools/tenant-restore/capture.ts) holds them for longer than that. In the product the expiry then
// waits for its next turn (packages/server/src/feed/expire-job.ts); a test that called it in the
// shared test database failed by what another file did there. In a copy of the scratch template,
// made by the same migrations, there is no other file: nothing holds a part, and nothing but the
// test's own call empties one.
import { afterAll, vi } from 'vitest';
import type { DbTarget } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { endTenantPools } from '../src/tenant-db.ts';
import { scratchDatabases } from './dated/scratch.ts';

/** The id by which `stubTenant` makes the copy a tenant database of the environment. */
const COPY_ID = 'feedcopy';

export interface FeedCopy {
  /** What `current_database()` answers there. */
  name: string;
  /** Its id and target once `stubTenant` ran. */
  id: string;
  target: DbTarget;
  /** One statement as the local superuser in the copy. */
  psql(sql: string): string;
  /** Names the copy as one more tenant database, until `vi.unstubAllEnvs()`. */
  stubTenant(): void;
  /** Makes the copy the only database, platform and tenant, until `vi.unstubAllEnvs()`. */
  stubOnly(): void;
  /** Writes one row, of no known tenant, into every part of the ring. */
  fill(): void;
  /** The parts that hold storage; `feed.expire()` truncates those of them that are ahead. */
  filled(): string[];
}

/**
 * Call it once at the top level of a test file, `make` in a hook with `SCRATCH_TIMEOUT_MS`; the
 * copy is dropped after the file. A file that stubs calls `vi.unstubAllEnvs()` in an `afterEach` or
 * `afterAll` at its own top level (vitest.config.ts, `UNDOABLE_REASONS`).
 */
export function feedCopies(prefix: string): { make(): Promise<FeedCopy> } {
  const scratch = scratchDatabases(prefix);
  // Registered after the drop of `scratchDatabases`, so it runs before it.
  afterAll(() => endTenantPools());
  return {
    async make() {
      const db = await scratch.createMigrated();
      return {
        name: db.name,
        id: COPY_ID,
        target: `tenant:${COPY_ID}`,
        psql: db.psql,
        stubTenant() {
          for (const role of ['CLIENT', 'ADMIN', 'MIGRATOR']) {
            const name = `${role}_TENANT_DATABASE_URL`;
            vi.stubEnv(`${name}_${COPY_ID.toUpperCase()}`, db.env[name] ?? '');
          }
        },
        stubOnly() {
          for (const name of Object.keys(process.env)) {
            if (/DATABASE_URL/.test(name)) vi.stubEnv(name, '');
          }
          for (const [name, url] of Object.entries(db.env)) vi.stubEnv(name, url);
        },
        fill() {
          const tenant = newId();
          db.psql(
            `insert into tenant.change_log (tenant_id, slot, id, subject, kind)
               select '${tenant}', n, gen_random_uuid(), 'feed.copy', 'subject'
                 from generate_series(0, 15) n;
             insert into feed.ticks (slot, txid, tenant_id)
               select n, 1, '${tenant}' from generate_series(0, 3) n`,
          );
        },
        filled: () =>
          db
            .psql(
              `select c.relname from pg_class c
                where c.relnamespace = 'feed_part'::regnamespace and c.relkind = 'r'
                  and pg_relation_size(c.oid) > 0 order by 1`,
            )
            .split('\n')
            .filter(Boolean),
      };
    },
  };
}
