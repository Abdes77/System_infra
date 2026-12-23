// The campaign planner's switch for all tenants (TADAS03a, autobuild/SPEC.md Q41.1402):
// `platform.ads_planner` of platform migration 4141 and `platform_api.ads_planner_settings()`.
// erp_client reads the two settings through the function and holds nothing on the table; erp_admin
// changes the row. Other tests read the row of the run's database, so a change here is rolled
// back, or made in a scratch database of its own.
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { withConn } from '../src/testing.ts';
import { scratchDatabases } from './dated/scratch.ts';

const DENIED = '42501';
const scratch = scratchDatabases('erp_ads_planner_');

/** Runs `fn` as `role` on the platform database in a transaction that is rolled back. */
const rolledBack = <T>(role: DbRole, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
/** Runs a statement in a savepoint: how many rows it answered, or its constraint or SQLSTATE. */
async function attempt(c: SqlRunner, text: string, params: unknown[] = []) {
  await c.query('savepoint attempt');
  try {
    const rows = await c.query(text, params);
    await c.query('release savepoint attempt');
    return rows.length;
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { constraint_name, code } = e as { constraint_name?: string; code?: string };
    return constraint_name || String(code ?? e);
  }
}
const settings = (c: SqlRunner) => c.query('select * from platform_api.ads_planner_settings()');
const VERBS = ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'];

describe('platform.ads_planner', () => {
  it('erp_client is refused every verb on it, and reads the settings through the function', async () => {
    const got = await rolledBack('client', async (c) => ({
      tried: [
        await attempt(c, 'select 1 from platform.ads_planner'),
        await attempt(c, 'insert into platform.ads_planner (id) values (1)'),
        await attempt(c, 'update platform.ads_planner set enabled = false'),
        await attempt(c, 'delete from platform.ads_planner'),
        await attempt(c, 'truncate platform.ads_planner'),
      ],
      settings: await settings(c),
    }));
    expect(got).toEqual({
      tried: [DENIED, DENIED, DENIED, DENIED, DENIED],
      settings: [{ enabled: true, platform_order: null }],
    });
    // The client may not even use the schema, so the rights on the table are read from the catalog.
    const held = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select verb from unnest($1::text[]) verb
          where has_table_privilege('erp_client', 'platform.ads_planner', verb)
             or (verb in ('select', 'insert', 'update', 'references')
                 and has_any_column_privilege('erp_client', 'platform.ads_planner', verb))`,
        [VERBS],
      ),
    );
    expect(held).toEqual([]);
    expect(await platformApi('client').ads_planner_settings()).toEqual({
      on: true,
      platformOrder: null,
    });
  });

  it('holds one row from the migration on; erp_admin changes it, and the function answers it', async () => {
    const order: JsonObject = { sales: ['first', 'second'] };
    const got = await rolledBack('admin', async (c) => {
      const rows = await c.query('select * from platform.ads_planner');
      const staff = newId();
      const changed = await attempt(
        c,
        `update platform.ads_planner set enabled = false, platform_order = $1::text::jsonb,
                version = version + 1, set_by = $2 returning 1`,
        [JSON.stringify(order), staff],
      );
      const after = await settings(c);
      await c.query('delete from platform.ads_planner');
      return { rows, changed, after, without: await settings(c) };
    });
    expect(got).toEqual({
      rows: [{ id: 1, enabled: true, platform_order: null, version: 1, set_by: null }],
      changed: 1,
      after: [{ enabled: false, platform_order: order }],
      without: [],
    });
  });

  it('refuses a second row, an order that is no object and one over 4,096 bytes', async () => {
    const got = await rolledBack('admin', async (c) => {
      const order = (value: unknown) =>
        attempt(c, 'update platform.ads_planner set platform_order = $1::text::jsonb returning 1', [
          JSON.stringify(value),
        ]);
      // `{"text": "..."}` is 12 bytes besides the text.
      const sized = (bytes: number) => ({ text: 'x'.repeat(bytes - 12) });
      return [
        await attempt(c, 'insert into platform.ads_planner (id) values (2)'),
        await attempt(c, 'insert into platform.ads_planner (id) values (1)'),
        await attempt(c, 'insert into platform.ads_planner default values'),
        await order(['first']),
        await order('first'),
        await order(sized(4097)),
        await order(sized(4096)),
        await order({}),
      ];
    });
    expect(got).toEqual([
      'ads_planner_one_row',
      'ads_planner_pkey',
      'ads_planner_pkey',
      'ads_planner_platform_order_object',
      'ads_planner_platform_order_object',
      'ads_planner_platform_order_size',
      1,
      1,
    ]);
  });
});

describe('platformApi().ads_planner_settings()', () => {
  it('answers erp_client the row staff stored, and "off" when there is no row', async () => {
    const db = await scratch.createMigrated();
    const admin = db.connect('admin');
    const api = platformApi('client', db.env);
    expect(await api.ads_planner_settings()).toEqual({ on: true, platformOrder: null });
    const order: JsonObject = { calls: ['second'], leads: ['first', 'second'] };
    await admin`update platform.ads_planner
                   set enabled = false, platform_order = ${JSON.stringify(order)}::text::jsonb`;
    expect(await api.ads_planner_settings()).toEqual({ on: false, platformOrder: order });
    await admin`update platform.ads_planner set enabled = true`;
    expect(await api.ads_planner_settings()).toEqual({ on: true, platformOrder: order });
    await admin`delete from platform.ads_planner`;
    expect(await api.ads_planner_settings()).toEqual({ on: false, platformOrder: null });
  });
});
