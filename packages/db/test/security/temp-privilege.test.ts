// TEMP on the app databases (track TSEC1, QSEC1.5; docs/contracts/tenancy.md §1.1): migration
// 0095 revokes it from PUBLIC, so no app role may create a temporary table, type or function.
// Tests that need one as an app role use withTempObjects, which still works.
import { describe, expect, it } from 'vitest';
import type { DbTarget } from '../../src/contract.ts';
import { tenantDatabases, withConn, withTempObjects } from '../../src/testing.ts';

const APP_ROLES = ['erp_client', 'erp_admin', 'erp_ops', 'erp_dispatch'] as const;
const TIMEOUT = 30_000;

const targets: DbTarget[] = ['platform', ...tenantDatabases().map((db) => db.target)];

/** Whether PUBLIC (grantee 0) holds TEMPORARY in the privileges of the current database. */
const publicHasTemp = (target: DbTarget) =>
  withConn('migrator', target, async (c) => {
    const [row] = await c.query<{ n: number }>(
      `select count(*)::int as n
         from pg_catalog.pg_database d,
              pg_catalog.aclexplode(coalesce(d.datacl, pg_catalog.acldefault('d', d.datdba))) a
        where d.datname = pg_catalog.current_database()
          and a.grantee = 0 and a.privilege_type = 'TEMPORARY'`,
    );
    return (row?.n ?? 0) > 0;
  });

/** `has_database_privilege(<role>, current_database(), 'TEMP')` for each app role. */
const roleTemp = (target: DbTarget) =>
  withConn('migrator', target, async (c) => {
    const out: Record<string, boolean> = {};
    for (const role of APP_ROLES) {
      const [row] = await c.query<{ temp: boolean }>(
        `select pg_catalog.has_database_privilege($1, pg_catalog.current_database(), 'TEMP')
           as temp`,
        [role],
      );
      out[role] = row?.temp ?? true;
    }
    return out;
  });

/** The SQLSTATE of `create temp table` as the given role, or 'ok' when it succeeded. */
const createTemp = (role: 'client' | 'admin', target: DbTarget) =>
  withConn(role, target, async (c) =>
    c.query('create temp table tsec1_temp_privilege (a int)').then(
      () => 'ok',
      (e: { code?: unknown }) => (typeof e.code === 'string' ? e.code : 'error'),
    ),
  );

const none = Object.fromEntries(APP_ROLES.map((r) => [r, false]));

describe('TEMP on the app databases (0095)', () => {
  for (const target of targets) {
    describe(target, () => {
      it('PUBLIC holds no TEMPORARY on the database', async () => {
        expect(await publicHasTemp(target)).toBe(false);
      });

      it('erp_client, erp_admin, erp_ops and erp_dispatch hold no TEMP', async () => {
        expect(await roleTemp(target)).toEqual(none);
      });

      it('client and admin cannot create a temporary table (42501)', async () => {
        expect(await createTemp('client', target)).toBe('42501');
        expect(await createTemp('admin', target)).toBe('42501');
      });

      it('withTempObjects still creates one, and the role holds no TEMP afterwards', {
        timeout: TIMEOUT,
      }, async () => {
        const rows = await withTempObjects('client', target, async (c) => {
          await c.query('create temporary table tsec1_wto (id int)');
          await c.query('insert into tsec1_wto values (1)');
          return c.query<{ id: number }>('select id from tsec1_wto');
        });
        expect(rows).toEqual([{ id: 1 }]);
        expect(await roleTemp(target)).toEqual(none);
        expect(await publicHasTemp(target)).toBe(false);
      });
    });
  }
});
