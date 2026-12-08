// K1, the tables of versions stored per object (docs/design/part-04.md 5, cases 1 and 2): as the
// client role of tenant B, rows of tenant A in `config_object_revs` and `config_draft_entries`
// are not read, inserted, updated or deleted, and nothing of A changes; as the client role of the
// owner, `config_object_revs` takes a select and an insert and refuses an update and a delete.
import './faults.ts';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { countOrCode, DENIED, insertSql, tbl } from '../../../db/test/contract/support.ts';
import { testApp } from '../../src/testing.ts';
import { tenantRows } from './registry.ts';
import { changed, createWorld, fingerprint, type World } from './world.ts';

const app = testApp();
let w: World;
const SET = `select set_config('app.tenant_id', $1, true)`;
const TABLES = ['config_object_revs', 'config_draft_entries'] as const;
const none = (n: number | string) => n === 0 || n === DENIED;

/** Seeds one row of `table` for `tenantId` as the migrator; the object id of the row. */
async function seed(table: string, tenantId: string): Promise<string> {
  const made = tenantRows[table]?.(tenantId);
  if (!made) throw new Error(`no row factory for ${table}`);
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(SET, [tenantId]);
    const { text, params } = insertSql(table, made.row);
    await c.query(text, params);
    await c.query('commit');
  });
  return String(made.row.object_id);
}

/** Runs `fn` as the client role with `tenantId` set; always rolled back. */
const asClient = <T>(
  tenantId: string,
  fn: (c: Parameters<Parameters<typeof withConn>[2]>[0]) => Promise<T>,
) =>
  withConn('client', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(SET, [tenantId]);
    const out = await fn(c);
    await c.query('rollback');
    return out;
  });

beforeAll(async () => {
  w = await createWorld(app);
}, 180_000);

for (const table of TABLES) {
  describe(`${table} as the client role`, () => {
    it(`tenant table ${table}: tenant B's client role reads, inserts, updates and deletes nothing of tenant A`, async () => {
      const objectA = await seed(table, w.a.ids.tenantId);
      const before = await fingerprint(w.a);
      expect(before[`tenant.${table}`]?.startsWith('1:'), 'A has its row').toBe(true);
      const found = await asClient(w.b.ids.tenantId, async (c) => {
        const out: string[] = [];
        const own = `t.tenant_id = $1::uuid and t.object_id = $2::uuid`;
        const read = await countOrCode(c, `select count(*)::int as n from ${tbl(table)} t`, []);
        if (!none(read)) out.push(`read ${read}`);
        const stmts: Record<string, string> = {
          select: `select count(*)::int as n from ${tbl(table)} t where ${own}`,
          update: `with x as (update ${tbl(table)} t set tenant_id = t.tenant_id where ${own} returning 1) select count(*)::int as n from x`,
          delete: `with x as (delete from ${tbl(table)} t where ${own} returning 1) select count(*)::int as n from x`,
        };
        for (const [verb, text] of Object.entries(stmts)) {
          const n = await countOrCode(c, text, [w.a.ids.tenantId, objectA]);
          if (!none(n)) out.push(`${verb} reached ${n}`);
        }
        const forA = tenantRows[table]?.(w.a.ids.tenantId);
        const { text, params } = insertSql(table, forA?.row ?? {});
        const inserted = await countOrCode(c, text, params);
        if (inserted !== DENIED) out.push(`insert for A answered ${inserted}`);
        return out;
      });
      expect(found).toEqual([]);
      expect(changed(before, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    });

    it(`tenant table ${table}: a client role without a tenant set reaches no row`, async () => {
      const n = await withConn('client', 'tenant', async (c) => {
        await c.query('begin');
        const r = await countOrCode(c, `select count(*)::int as n from ${tbl(table)}`);
        await c.query('rollback');
        return r;
      });
      expect(none(n), `answered ${n}`).toBe(true);
    });
  });
}

describe('config_object_revs grants for the owning tenant', () => {
  it('tenant table config_object_revs: the owner may insert and select, not update or delete', async () => {
    const id = newId();
    const row = {
      tenant_id: w.a.ids.tenantId,
      object_id: id,
      from_version: 2,
      format: 2,
      entry: { n: 2 },
    };
    const out = await asClient(w.a.ids.tenantId, async (c) => {
      const { text, params } = insertSql('config_object_revs', row);
      const inserted = await countOrCode(
        c,
        text.replace('insert into', 'with x as (insert into') +
          ' returning 1) select count(*)::int as n from x',
        params,
      );
      const sel = await countOrCode(
        c,
        `select count(*)::int as n from ${tbl('config_object_revs')} t where t.object_id = $1::uuid`,
        [id],
      );
      const upd = await countOrCode(
        c,
        `with x as (update ${tbl('config_object_revs')} t set format = 3 where t.object_id = $1::uuid returning 1) select count(*)::int as n from x`,
        [id],
      );
      const del = await countOrCode(
        c,
        `with x as (delete from ${tbl('config_object_revs')} t where t.object_id = $1::uuid returning 1) select count(*)::int as n from x`,
        [id],
      );
      return { inserted, sel, upd, del };
    });
    expect(out).toEqual({ inserted: 1, sel: 1, upd: DENIED, del: DENIED });
  });

  it('tenant table config_draft_entries: the owner may insert, update and delete', async () => {
    const id = newId();
    const out = await asClient(w.a.ids.tenantId, async (c) => {
      const { text, params } = insertSql('config_draft_entries', {
        tenant_id: w.a.ids.tenantId,
        object_id: id,
        format: 2,
        entry: { n: 1 },
      });
      const wrap = (s: string) => `with x as (${s} returning 1) select count(*)::int as n from x`;
      const t = tbl('config_draft_entries');
      return [
        await countOrCode(c, wrap(text), params),
        await countOrCode(c, wrap(`update ${t} set format = 3 where object_id = $1::uuid`), [id]),
        await countOrCode(c, wrap(`delete from ${t} where object_id = $1::uuid`), [id]),
      ];
    });
    expect(out).toEqual([1, 1, 1]);
  });
});
