// A database of its own for the tests that call `feed.expire()` (migration 0600). The function
// truncates the parts of the change feed ahead and waits one second for the lock of each; any open
// transaction that read the feed holds them all, and a `pg_dump` of the restore tests
// (tools/tenant-restore/capture.ts) holds them for longer than that. In the product the expiry then
// waits for its next turn (packages/server/src/feed/expire-job.ts); a test that called it in the
// shared test database failed by what another file did there. In a copy of the scratch template,
// made by the same migrations, there is no other file: nothing holds a part, and nothing but the
// test's own call empties one.
import { afterAll, vi } from 'vitest';
import type { DbTarget, SqlRunner } from '../src/contract.ts';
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

/**
 * What decides whether `feed.expire()` may do its work in a database and whether the ring takes a
 * row, one line per fact, read from the catalogs alone. The function runs as its owner and truncates
 * parts of the ring: it is refused (42501) when a part belongs to another role, when a schema or a
 * built-in is closed to the owner, or when the caller may not execute it; a truncate fires triggers
 * and is stopped by foreign keys; a row is refused by a constraint. The call made in a copy speaks
 * for a database that gives the same lines, as far as a catalog can tell: a damaged file, a full disk
 * or a lock that is never let go shows in none.
 *
 * No table of the feed is opened, so the read takes no lock on one: neither a reader of the feed nor
 * a truncate that waits for it can hold it up. That is why a policy, a rule and a check are here by
 * name and kind, without their expressions: PostgreSQL opens the table to write one out.
 * `feed-roles.test.ts` compares the policy texts of the parts, and tries the insert policy of
 * `feed.ticks`, in every tenant database; a changed text of its read policy (`ticks_read`) shows only
 * where `changes.test.ts` reads the ticks, in the main database.
 */
export async function feedFacts(q: SqlRunner): Promise<string[]> {
  const acl = (column: string) =>
    `coalesce((select string_agg(x::text, ' ' order by x::text) from unnest(${column}) x), 'none')`;
  const rows = await q.query<{ fact: string }>(
    `with rel as (
       select c.*, n.nspname || '.' || c.relname as name
         from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('feed', 'feed_part')
           or (n.nspname = 'tenant' and c.relname ~ '^change_(log|feed)')
     )
     select fact from (
       select 'schema ' || nspname || ' owner ' || pg_get_userbyid(nspowner) || ' acl ' || ${acl("coalesce(nspacl, acldefault('n', nspowner))")}
         from pg_catalog.pg_namespace where nspname in ('feed', 'feed_part')
       union all
       select 'function ' || pg_get_userbyid(proowner) || ' acl ' || ${acl("coalesce(proacl, acldefault('f', proowner))")} || ' '
              || pg_get_functiondef(p.oid)
         from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'feed' and p.proname = 'expire'
       union all
       select 'relation ' || name || ' kind ' || relkind::text || ' owner ' || pg_get_userbyid(relowner)
              || ' acl ' || ${acl("coalesce(relacl, acldefault('r', relowner))")} || ' rls ' || relrowsecurity || relforcerowsecurity
              || ' persistence ' || relpersistence::text || ' options ' || coalesce(reloptions::text, '')
              || ' part of ' || coalesce((select p.name from pg_catalog.pg_inherits i
                                            join rel p on p.oid = i.inhparent
                                           where i.inhrelid = rel.oid), 'none')
         from rel
       union all
       select 'trigger ' || t.tgname || ' on ' || name || ' type ' || t.tgtype || ' enabled '
              || t.tgenabled::text || ' calls ' || t.tgfoid::regproc::text
         from pg_catalog.pg_trigger t join rel on rel.oid = t.tgrelid where not t.tgisinternal
       union all
       select 'foreign key ' || k.conname || ' on ' || k.conrelid::regclass::text || ' to ' || name
         from pg_catalog.pg_constraint k join rel on rel.oid = k.confrelid where k.contype = 'f'
       union all
       select 'constraint ' || k.conname || ' on ' || name || ' ' || k.contype::text || ' columns '
              || coalesce(k.conkey::text, '') || ' validated ' || k.convalidated
         from pg_catalog.pg_constraint k join rel on rel.oid = k.conrelid
       union all
       select 'column ' || a.attname || ' of ' || name || ' ' || format_type(a.atttypid, a.atttypmod)
              || ' not null ' || a.attnotnull || ' acl ' || ${acl('a.attacl')}
              || ' default ' || case when a.attgenerated <> '' then 'generated'
                                     else coalesce(pg_get_expr(d.adbin, 0), 'none') end
         from pg_catalog.pg_attribute a join rel on rel.oid = a.attrelid
         left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attnum > 0 and not a.attisdropped
       union all
       select 'rule ' || r.rulename || ' on ' || name || ' event ' || r.ev_type::text
              || ' instead ' || r.is_instead || ' enabled ' || r.ev_enabled::text
         from pg_catalog.pg_rewrite r join rel on rel.oid = r.ev_class
       union all
       select 'policy ' || polname || ' on ' || name || ' for ' || polcmd::text || ' permissive '
              || polpermissive || ' to ' || polroles::regrole[]::text
         from pg_catalog.pg_policy join rel on rel.oid = polrelid
       union all
       select 'built-in closed to erp_migrator ' || p.oid::regprocedure::text
         from pg_catalog.pg_proc p
        where p.pronamespace = 'pg_catalog'::regnamespace
          and not has_function_privilege('erp_migrator', p.oid, 'execute')
       union all
       select 'setting of role ' || coalesce(nullif(setrole, 0)::regrole::text, 'any') || ' here '
              || setconfig::text
         from pg_catalog.pg_db_role_setting
        where setdatabase = (select oid from pg_catalog.pg_database
                              where datname = current_database())
     ) facts(fact) order by 1`,
  );
  return rows.map((r) => r.fact);
}

/** The relations of the feed and the owner of each, and the owner `feed.expire()` runs as. */
export async function feedOwners(q: SqlRunner): Promise<{ runsAs: string[]; owners: string[] }> {
  const runsAs = await q.query<{ owner: string }>(
    `select pg_get_userbyid(proowner)::text as owner from pg_catalog.pg_proc
      where pronamespace = (select oid from pg_catalog.pg_namespace where nspname = 'feed')
        and proname = 'expire' and prosecdef`,
  );
  const owners = await q.query<{ part: string }>(
    `select c.relname || ' ' || pg_get_userbyid(c.relowner) as part
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'feed_part' and c.relkind = 'r' order by 1`,
  );
  return { runsAs: runsAs.map((r) => r.owner), owners: owners.map((r) => r.part) };
}
