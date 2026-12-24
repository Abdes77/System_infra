// The stop of the personal layer for everyone (TUP5S03, migration 4701): `platform.personal_switch`
// and `platform_api.personal_switch()`, through which alone the client role reads it. The row is one
// that every test of the run shares: whatever changes it here is rolled back, or happens in a database
// of this file's own.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { authDb, platformApi } from '../src/platform-api.ts';
import { withConn } from '../src/testing.ts';
import { countOrCode, DENIED } from './contract/support.ts';
import { createScratch, dropScratch, envFor, SCRATCH_TIMEOUT_MS } from './registry/scratch.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const PARTS = ['layout', 'fields', 'pages', 'share'] as const;
const all = (on: boolean) => ({ layout: on, fields: on, pages: on, share: on });
const FN = 'platform_api.personal_switch()';

/** One transaction on the platform database as `role`, rolled back. */
const rolledBack = <T>(role: 'client' | 'admin', fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
/** A writing statement in a savepoint: the rows it touched, or the SQLSTATE of the refusal. */
const attempt = (c: SqlRunner, text: string, params: readonly unknown[] = []) =>
  countOrCode(c, `with w as (${text} returning 1) select count(*)::int as n from w`, params);

describe('platform.personal_switch', () => {
  it('personal_switch is seeded with one row, all four true and no last change', async () => {
    const rows = await withConn('admin', 'platform', (c) =>
      c.query('select * from platform.personal_switch'),
    );
    expect(rows).toEqual([{ id: 1, ...all(true), reason: null, set_by: null, set_at: null }]);
    expect(await platformApi('client').personal_switch()).toEqual(all(true));
    expect(await platformApi('admin').personal_switch()).toEqual(all(true));
  });

  it('personal_switch takes no second row and no empty value', async () => {
    const got = await rolledBack('admin', async (c) => {
      const second = await attempt(c, 'insert into platform.personal_switch (id) values (2)');
      const sameId = await attempt(c, 'insert into platform.personal_switch (id) values (1)');
      const empty: (number | string)[] = [];
      for (const part of PARTS) {
        empty.push(await attempt(c, `update platform.personal_switch set ${part} = null`));
      }
      return { second, sameId, empty };
    });
    expect(got).toEqual({
      second: CHECK,
      sameId: UNIQUE,
      empty: [NOT_NULL, NOT_NULL, NOT_NULL, NOT_NULL],
    });
  });

  it('personal_switch answers each value as staff set it, without the reason or the staff id', async () => {
    const got = await rolledBack('admin', async (c) => {
      const answers: unknown[] = [];
      for (const part of PARTS) {
        await c.query(
          `update platform.personal_switch
              set layout = true, fields = true, pages = true, share = true,
                  reason = 'a test', set_by = $1::uuid, set_at = now()`,
          [newId()],
        );
        await c.query(`update platform.personal_switch set ${part} = false`);
        answers.push(...(await c.query(`select * from ${FN}`)));
      }
      return answers;
    });
    expect(got).toEqual(PARTS.map((part) => ({ ...all(true), [part]: false })));
  });

  it('personal_switch answers one row of four times false when the stored row is missing', async () => {
    const got = await rolledBack('admin', async (c) => {
      await c.query('delete from platform.personal_switch');
      return c.query(`select * from ${FN}`);
    });
    expect(got).toEqual([all(false)]);
  });

  it('personal_switch gives erp_client no privilege on the table, and only the two app roles run the function', async () => {
    const refused = await rolledBack('client', async (c) => [
      await countOrCode(c, 'select count(*)::int as n from platform.personal_switch'),
      // Without `returning`, which would ask for SELECT as well and hide a granted write.
      await countOrCode(c, 'insert into platform.personal_switch (id) values (1)'),
      await countOrCode(c, 'update platform.personal_switch set share = false'),
      await countOrCode(c, 'delete from platform.personal_switch'),
    ]);
    expect(refused).toEqual([DENIED, DENIED, DENIED, DENIED]);
    // The schema refuses the client too, with the same code, so the table's own grants are read.
    const [grants] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select has_any_column_privilege('erp_client', t.oid, 'SELECT, INSERT, UPDATE') as columns,
                has_table_privilege('erp_client', t.oid,
                  'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as whole
           from pg_class t where t.oid = 'platform.personal_switch'::regclass`,
      ),
    );
    expect(grants).toEqual({ columns: false, whole: false });
    const [held] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select (select array_agg(r.rolname::text order by r.rolname) from pg_roles r
                  where r.rolname like 'erp\\_%' and r.oid <> p.proowner
                    and has_function_privilege(r.oid, p.oid, 'EXECUTE')) as may_run,
                exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as open,
                p.prosecdef as definer, p.proconfig as config
           from pg_proc p where p.oid = '${FN}'::regprocedure`,
      ),
    );
    expect(held).toEqual({
      may_run: ['erp_admin', 'erp_client'],
      open: false,
      definer: true,
      config: ['search_path=pg_catalog, platform, pg_temp'],
    });
  });
});

// Through `platformApi`, which reads on a connection of its own and so sees committed values only.
describe('platformApi().personal_switch', () => {
  let scratch = '';
  beforeAll(async () => {
    scratch = await createScratch('erp_ts6a_psw_');
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => dropScratch(scratch), SCRATCH_TIMEOUT_MS);

  it('personal_switch gives each stored value under its own name, and all false without a row', async () => {
    const env = envFor(scratch);
    const admin = authDb('admin', env);
    const api = platformApi('client', env);
    for (const part of PARTS) {
      await admin.query(
        `update platform.personal_switch
            set layout = $1, fields = $2, pages = $3, share = $4`,
        PARTS.map((p) => p !== part),
      );
      expect(await api.personal_switch(), part).toEqual({ ...all(true), [part]: false });
    }
    await admin.query('delete from platform.personal_switch');
    expect(await api.personal_switch()).toEqual(all(false));
  });
});
