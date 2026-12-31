// TS10BS25: `pnpm db:storage revert` beside record types that move to a table of their own
// (docs/design/part-33.md 2.12). On the old tables no trigger notes a save, so a type on its way there, or
// there already, would lose the saves made since: the revert refuses and changes nothing. The placements
// are rows alone, no generated table is made; on the target `moved` all the same, as every test with one.
import { afterAll, describe, expect, it } from 'vitest';
import type { Row } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { revertTenantRecords } from '../src/records-split.ts';
import { setRecordStorage } from '../src/storage.ts';
import { withConn } from '../src/testing.ts';
import {
  asMovedTenant,
  deleteMovedRows,
  deleteMovedTenants,
  ensureMoved,
  movedEnv,
  movedTenant,
  underGeneratedLock,
} from './generated/support.ts';

const env = movedEnv();
const tenants: string[] = [];
afterAll(async () => {
  for (const id of tenants) {
    // Under the lock of the phase: a purge walks every table of the schema.
    await withConn(
      'admin',
      'tenant',
      (c) => underGeneratedLock(c, () => c.query('select tenant_fn.purge_tenant($1::uuid)', [id])),
      env,
    );
  }
  await deleteMovedRows(tenants);
  await deleteMovedTenants(tenants);
}, 120_000);

/** A split tenant with two records of a type without a placement, one of them with a long text. */
async function splitTenant(): Promise<{ id: string; records: string[] }> {
  await ensureMoved();
  const id = await movedTenant();
  tenants.push(id);
  await setRecordStorage(id, 'split', env);
  const records = [newId(), newId()].sort();
  const typeId = newId();
  await asMovedTenant(id, (c) =>
    c.query(
      `insert into tenant.records_v2 (tenant_id, id, type_id, data, data_long)
       values ($1::uuid, $2::uuid, $4::uuid, '{"n": 1}', '{}'),
              ($1::uuid, $3::uuid, $4::uuid, '{"n": 2}', '{"notes": "long"}')`,
      [id, ...records, typeId],
    ),
  );
  return { id, records };
}

/** A placement in any state, as the migrator may insert one; the type's id. */
async function place(tenantId: string, state: string): Promise<string> {
  const typeId = newId();
  const table = `rt_m_${typeId.replaceAll('-', '')}00000000`;
  await asMovedTenant(tenantId, (c) =>
    c.query(
      `insert into tenant.record_type_placements (tenant_id, type_id, state, table_name, table_created_at)
       values ($1::uuid, $2::uuid, $3, $4, now())`,
      [tenantId, typeId, state, state === 'flagged' || state === 'planned' ? null : table],
    ),
  );
  return typeId;
}

const placements = (tenantId: string): Promise<Row[]> =>
  asMovedTenant(tenantId, (c) =>
    c.query(
      'select * from tenant.record_type_placements where tenant_id = $1::uuid order by type_id',
      [tenantId],
    ),
  );
/** Everything the revert writes, and the placements. */
const all = async (tenantId: string) => ({
  placements: await placements(tenantId),
  ...(await asMovedTenant(tenantId, async (c) => ({
    old: await c.query('select * from tenant.records where tenant_id = $1::uuid order by id', [
      tenantId,
    ]),
    state: await c.query('select value from tenant.storage_state where tenant_id = $1::uuid', [
      tenantId,
    ]),
    audit: await c.query(
      `select action from (select tenant_id, action from tenant.audit_log
                           union all select tenant_id, action from tenant.audit_log_v2) a
        where a.tenant_id = $1::uuid and a.action = 'record_storage.revert'`,
      [tenantId],
    ),
  }))),
});

describe('db:storage revert beside types with a placement', () => {
  for (const state of ['created', 'copying', 'ready', 'switching', 'moved', 'reverting']) {
    it(`the storage revert refuses while a type of the tenant is moving or has moved: ${state}`, async () => {
      const { id } = await splitTenant();
      const stays = await place(id, 'flagged');
      const [first, second] = [await place(id, state), await place(id, state)];
      const before = await all(id);
      expect(before.state).toEqual([{ value: 'split' }]);

      const refused = await revertTenantRecords(id, env).then(
        () => '',
        (error: Error) => error.message,
      );
      expect(refused).toContain(`${first} (${state}), ${second} (${state})`);
      expect(refused).toContain('move them back first');
      expect(refused).not.toContain(stays);
      expect(await all(id)).toEqual(before);
    }, 60_000);
  }

  it('the storage revert works as before beside flagged, planned, cancelled and reverted types', async () => {
    const { id, records } = await splitTenant();
    for (const state of ['flagged', 'planned', 'failed', 'cancelled', 'reverted']) {
      await place(id, state);
    }
    // A type of another workspace is none of this one's.
    const other = await splitTenant();
    await place(other.id, 'moved');
    const [before, theirs] = [await placements(id), await all(other.id)];
    expect(await revertTenantRecords(id, env)).toMatchObject({
      previous: 'split',
      records: 2,
      removed: 0,
    });
    const after = await all(id);
    expect(after.state).toEqual([{ value: 'legacy' }]);
    expect(after.audit).toHaveLength(1);
    expect(after.old.map((r) => [r.id, r.data])).toEqual([
      [records[0], { n: 1 }],
      [records[1], { n: 2, notes: 'long' }],
    ]);
    expect(after.placements).toEqual(before);
    expect(await all(other.id)).toEqual(theirs);
  }, 60_000);

  it('a type that begins to move while the revert waits for its lock is seen', async () => {
    const { id } = await splitTenant();
    const typeId = newId();
    await asMovedTenant(id, async (c) => {
      // As the start of a copy: the exclusive records lock, then the state.
      await c.query('begin');
      await c.query(
        `select pg_advisory_xact_lock(hashtextextended('erp.records:' || $1::uuid::text, 0))`,
        [id],
      );
      const refused = expect(revertTenantRecords(id, env)).rejects.toThrow(`${typeId} (copying)`);
      await new Promise((r) => setTimeout(r, 300));
      await c.query(
        `insert into tenant.record_type_placements (tenant_id, type_id, state) values ($1::uuid, $2::uuid, 'copying')`,
        [id, typeId],
      );
      await c.query('commit');
      await refused;
    });
    expect((await all(id)).old).toEqual([]);
  }, 60_000);
});
