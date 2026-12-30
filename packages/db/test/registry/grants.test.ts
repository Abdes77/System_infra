// Who may run the two registry functions (TS6AS01, docs/design/part-30.md 3.1 and 10.3): every
// login role named `erp_*` except the migrator (the owner, which reads the table directly) and the
// two that may never reach a tenant database through it: erp_dispatch (tenancy.md §1.8: nothing on
// platform_api) and erp_finder_import (§1.10: three functions of the place catalogue and no other). A
// role a later track adds fails here until a migration of that track grants it both functions (erp_ops
// gets them at the end of every migrate run, ops-reach.ts), or
// its clause of tenancy.md says that it holds neither; nobody else (PUBLIC) holds them.
import { describe, expect, it } from 'vitest';
import { withConn } from '../../src/testing.ts';

const FUNCTIONS = [
  'platform_api.databases_list()',
  'platform_api.database_endpoint(text)',
  'platform_api.database_region(text)',
];
/**
 * What tenancy.md §1.7 leaves out for a role that holds the others: the region of a database is asked
 * by the region guard and the lists of `region-sweep.ts`, which ask nothing of the staff side
 * (`isStaffSide`), and `erp_ops` holds exactly the six functions that clause names.
 */
const LEFT_OUT = ['erp_ops: EXECUTE on platform_api.database_region(text)'];
/** The login roles that hold neither, each by its clause of tenancy.md. */
const NEITHER = ['erp_dispatch', 'erp_finder_import'];

describe('the grants of the registry functions', () => {
  it('every erp_* login role but erp_migrator, erp_dispatch and erp_finder_import may execute both', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ role: string; fn: string; held: boolean }>(
        `select r.rolname::text as role, f as fn,
                has_function_privilege(r.oid, f::regprocedure, 'EXECUTE') as held
           from pg_roles r, unnest($1::text[]) f
          where r.rolname like 'erp\\_%' and r.rolcanlogin
            and r.rolname <> 'erp_migrator' and r.rolname <> all($2::text[])
          order by 1, 2`,
        [FUNCTIONS, NEITHER],
      ),
    );
    const roles = [...new Set(rows.map((r) => r.role))];
    expect(roles).toEqual(expect.arrayContaining(['erp_admin', 'erp_client', 'erp_ops']));
    const missing = rows.filter((r) => !r.held).map((r) => `${r.role}: EXECUTE on ${r.fn}`);
    expect(missing, 'grant them in a migration of the track that adds the role').toEqual(LEFT_OUT);
  });

  it('PUBLIC, erp_dispatch and erp_finder_import hold neither', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ fn: string; acl: string | null; asked: string[]; holders: string[] }>(
        `select f as fn, p.proacl::text as acl,
                array(select r.rolname::text from pg_roles r
                       where r.rolname = any($2::text[]) order by 1) as asked,
                array(select r.rolname::text from pg_roles r
                       where r.rolname = any($2::text[])
                         and has_function_privilege(r.oid, p.oid, 'EXECUTE') order by 1) as holders
           from unnest($1::text[]) f join pg_proc p on p.oid = f::regprocedure
          order by 1`,
        [FUNCTIONS, NEITHER],
      ),
    );
    expect(rows.map((r) => r.fn).sort()).toEqual([...FUNCTIONS].sort());
    for (const r of rows) {
      // An entry `=X/…` is a grant to PUBLIC; a null ACL would mean the default (PUBLIC executes).
      expect(r.acl, r.fn).not.toBeNull();
      expect(r.acl ?? '', r.fn).not.toMatch(/[{,]=/);
      // Both roles are there (`pnpm db:setup`), so an empty list says something about each.
      expect(r.asked, r.fn).toEqual(NEITHER);
      expect(r.holders, r.fn).toEqual([]);
    }
  });

  // TS6CS07: the `dispatch` credential is for the processes that run the queue, which connect as
  // these two; no other login role needs it, and erp_dispatch holds nothing on platform_api (§1.8).
  it('dispatch_endpoint: erp_client and erp_admin may execute it, no other login role and not PUBLIC', async () => {
    const fn = 'platform_api.dispatch_endpoint(text)';
    const [roles, [row]] = await withConn('migrator', 'platform', async (c) => [
      await c.query<{ role: string }>(
        `select r.rolname::text as role from pg_roles r
          where r.rolname like 'erp\\_%' and r.rolcanlogin and not r.rolsuper
            and has_function_privilege(r.oid, $1::regprocedure, 'EXECUTE')
          order by 1`,
        [fn],
      ),
      await c.query<{ acl: string | null }>(
        'select proacl::text as acl from pg_proc where oid = $1::regprocedure',
        [fn],
      ),
    ]);
    // The migrator owns the function.
    expect(roles.map((r) => r.role)).toEqual(['erp_admin', 'erp_client', 'erp_migrator']);
    expect(row?.acl ?? null).not.toBeNull();
    expect(row?.acl ?? '').not.toMatch(/[{,]=/);
  });
});
