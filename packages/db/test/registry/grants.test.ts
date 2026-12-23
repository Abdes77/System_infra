// Who may run the two registry functions (TS6AS01, docs/design/part-30.md 3.1 and 10.3): every
// login role named `erp_*` except the migrator (the owner, which reads the table directly) and
// erp_dispatch (tenancy.md §1.8: nothing on platform_api). A role a later track adds fails here
// until a migration of that track grants it both functions; nobody else (PUBLIC) holds them.
import { describe, expect, it } from 'vitest';
import { withConn } from '../../src/testing.ts';

const FUNCTIONS = ['platform_api.databases_list()', 'platform_api.database_endpoint(text)'];

describe('the grants of the registry functions', () => {
  it('every erp_* login role but erp_migrator and erp_dispatch may execute both', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ role: string; fn: string; held: boolean }>(
        `select r.rolname::text as role, f as fn,
                has_function_privilege(r.oid, f::regprocedure, 'EXECUTE') as held
           from pg_roles r, unnest($1::text[]) f
          where r.rolname like 'erp\\_%' and r.rolcanlogin
            and r.rolname not in ('erp_migrator', 'erp_dispatch')
          order by 1, 2`,
        [FUNCTIONS],
      ),
    );
    const roles = [...new Set(rows.map((r) => r.role))];
    expect(roles).toEqual(expect.arrayContaining(['erp_admin', 'erp_client']));
    const missing = rows.filter((r) => !r.held).map((r) => `${r.role}: EXECUTE on ${r.fn}`);
    expect(missing, 'grant them in a migration of the track that adds the role').toEqual([]);
  });

  it('PUBLIC and erp_dispatch hold neither', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ fn: string; acl: string | null; dispatch: boolean | null }>(
        `select f as fn, p.proacl::text as acl,
                (select has_function_privilege(r.oid, p.oid, 'EXECUTE')
                   from pg_roles r where r.rolname = 'erp_dispatch') as dispatch
           from unnest($1::text[]) f join pg_proc p on p.oid = f::regprocedure
          order by 1`,
        [FUNCTIONS],
      ),
    );
    expect(rows.map((r) => r.fn).sort()).toEqual([...FUNCTIONS].sort());
    for (const r of rows) {
      // An entry `=X/…` is a grant to PUBLIC; a null ACL would mean the default (PUBLIC executes).
      expect(r.acl, r.fn).not.toBeNull();
      expect(r.acl ?? '', r.fn).not.toMatch(/[{,]=/);
      expect(r.dispatch ?? false, `erp_dispatch: ${r.fn}`).toBe(false);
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
