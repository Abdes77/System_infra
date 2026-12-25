// The guard of design part 33, 2.3: a generated table (`tenant.rt_m_…`) on the `test` target
// would break the frozen catalog tests, so any test that makes one belongs on `moved`.
import { describe, expect, it } from 'vitest';
import { tenantDatabases, withConn } from '../../src/testing.ts';
import {
  ensureMoved,
  generatedTablesIn,
  movedEnv,
  movedMissingMigrations,
  movedTenant,
  scratchGuardDatabase,
} from './support.ts';

describe('no generated table on the databases of this run', () => {
  it('finds no tenant.rt_m_ table in any tenant database', async () => {
    const found: string[] = [];
    for (const db of tenantDatabases()) {
      const names = await withConn('migrator', db.target, generatedTablesIn);
      found.push(...names.map((n) => `${db.name}: tenant.${n}`));
    }
    expect(
      found,
      `generated tables on the test target; a test that makes one runs on "moved": ${found.join(', ')}`,
    ).toEqual([]);
  });

  it('has both databases of the moved target answering, with every migration', async () => {
    // The global setup migrated them; nothing here migrates.
    expect(await movedMissingMigrations()).toEqual([]);
  });

  it('the guard query finds ordinary and partitioned rt_m_ tables only (on moved, rolled back)', async () => {
    // On a scratch copy of the template of its own, dropped at the end also when the case fails:
    // apply.test.ts keeps real generated tables on the shared `moved` tenant database between its
    // cases, and Vitest runs the files side by side; a rollback does not hide other sessions'
    // committed tables (race found by TS10AS12).
    const scratch = await scratchGuardDatabase();
    const names = await withConn(
      'migrator',
      scratch.target,
      async (conn) => {
        await conn.query('begin');
        try {
          await conn.query('create table tenant.rt_m_review_r (a int)');
          await conn.query('create table tenant.rt_m_review_p (a int) partition by list (a)');
          // `_` is escaped: a lookalike name is no generated table; a view is no table.
          await conn.query('create table tenant.rtxmxreview (a int)');
          await conn.query('create view tenant.rt_m_review_v as select 1 as a');
          return await generatedTablesIn(conn);
        } finally {
          await conn.query('rollback');
        }
      },
      scratch.env,
    ).finally(() => scratch.drop());
    expect(names).toEqual(['rt_m_review_p', 'rt_m_review_r']);
  });

  it('ensureMoved finds moved ready, and movedTenant inserts a tenant on database main there', async () => {
    await ensureMoved();
    const id = await movedTenant();
    try {
      const rows = await withConn(
        'migrator',
        'platform',
        (conn) =>
          conn.query<{ database_id: string }>(
            'select database_id from platform.tenants where id = $1',
            [id],
          ),
        movedEnv(),
      );
      expect(rows).toEqual([{ database_id: 'main' }]);
      // Not on the test target's platform database.
      const onTest = await withConn('migrator', 'platform', (conn) =>
        conn.query('select 1 from platform.tenants where id = $1', [id]),
      );
      expect(onTest).toEqual([]);
    } finally {
      await withConn(
        'migrator',
        'platform',
        (conn) => conn.query('delete from platform.tenants where id = $1', [id]),
        movedEnv(),
      );
    }
  });
});
