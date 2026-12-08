// K1, the tables of versions stored per object (docs/design/part-04.md 5, cases 1 and 2): as the
// client role of tenant B, rows of tenant A in `config_object_revs` and `config_draft_entries`
// are not read, inserted, updated or deleted, and nothing of A changes; as an app role of the
// owner, `config_object_revs` takes a select and an insert and refuses an update and a delete.
// Each attack has its control: the same statement as the owner reaches the row.
import './faults.ts';
import type { SqlRunner } from '@erp/db';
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
/** A statement that answers `n`, the rows it reached. */
const counted = (dml: string) => `with x as (${dml} returning 1) select count(*)::int as n from x`;
/** Picks one row by tenant ($1) and object ($2). The table alias is `t`. */
const ROW = `t.tenant_id = $1::uuid and t.object_id = $2::uuid`;
const verbs = (table: string): Record<string, string> => ({
  select: `select count(*)::int as n from ${tbl(table)} t where ${ROW}`,
  update: counted(`update ${tbl(table)} t set tenant_id = t.tenant_id where ${ROW}`),
  delete: counted(`delete from ${tbl(table)} t where ${ROW}`),
});

/** A new row of the factory for `tenantId`. */
function rowFor(table: string, tenantId: string) {
  const made = tenantRows[table]?.(tenantId);
  if (!made) throw new Error(`no row factory for ${table}`);
  return made.row;
}

/** Seeds one row of `table` for `tenantId` as the migrator; the object id of the row. */
async function seed(table: string, tenantId: string): Promise<string> {
  const row = rowFor(table, tenantId);
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(SET, [tenantId]);
    const { text, params } = insertSql(table, row);
    await c.query(text, params);
    await c.query('commit');
  });
  return String(row.object_id);
}

/** Runs `fn` as an app role with `tenantId` set (null: not set); always rolled back. */
const asRole = <T>(
  role: 'client' | 'admin',
  tenantId: string | null,
  fn: (c: SqlRunner) => Promise<T>,
) =>
  withConn(role, 'tenant', async (c) => {
    await c.query('begin');
    if (tenantId !== null) await c.query(SET, [tenantId]);
    const out = await fn(c);
    await c.query('rollback');
    return out;
  });

beforeAll(async () => {
  w = await createWorld(app);
}, 180_000);

for (const table of TABLES) {
  describe(`${table} as the client role`, () => {
    /** The object id of a row of tenant A, seeded for these cases. */
    let objectA = '';
    beforeAll(async () => {
      objectA = await seed(table, w.a.ids.tenantId);
    });

    it(`tenant table ${table}: tenant B's client role reads, inserts, updates and deletes nothing of tenant A`, async () => {
      const a = w.a.ids.tenantId;
      const b = w.b.ids.tenantId;
      // The control: the row is there, and the statement that looks for it finds it as A.
      const asOwner = await asRole('client', a, (c) =>
        countOrCode(c, verbs(table).select ?? '', [a, objectA]),
      );
      expect(asOwner, "A's client role reads A's row").toBe(1);

      const before = await fingerprint(w.a);
      const found = await asRole('client', b, async (c) => {
        const out: string[] = [];
        const others = await countOrCode(
          c,
          `select count(*)::int as n from ${tbl(table)} t where t.tenant_id is distinct from $1::uuid`,
          [b],
        );
        if (!none(others)) out.push(`rows of other tenants read: ${others}`);
        for (const [verb, text] of Object.entries(verbs(table))) {
          const n = await countOrCode(c, text, [a, objectA]);
          if (!none(n)) out.push(`${verb} of A's row reached ${n}`);
        }
        const forA = insertSql(table, rowFor(table, a));
        const inserted = await countOrCode(c, forA.text, forA.params);
        if (inserted !== DENIED) out.push(`an insert for A answered ${inserted}`);
        // A row of B's own, moved to A: an insert into A by another name.
        const mine = rowFor(table, b);
        const own = insertSql(table, mine);
        const made = await countOrCode(c, counted(own.text), own.params);
        if (made !== 1) out.push(`B's insert of its own row answered ${made}`);
        const moved = await countOrCode(
          c,
          counted(`update ${tbl(table)} t set tenant_id = $3::uuid where ${ROW}`),
          [b, mine.object_id, a],
        );
        if (moved !== DENIED) out.push(`moving a row of B to A answered ${moved}`);
        return out;
      });
      expect(found).toEqual([]);
      expect(changed(before, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    });

    it(`tenant table ${table}: a client role without a tenant set reaches no row`, async () => {
      const a = w.a.ids.tenantId;
      const found = await asRole('client', null, async (c) => {
        const out: string[] = [];
        const all = await countOrCode(c, `select count(*)::int as n from ${tbl(table)}`);
        if (!none(all)) out.push(`rows read: ${all}`);
        for (const [verb, text] of Object.entries(verbs(table))) {
          const n = await countOrCode(c, text, [a, objectA]);
          if (!none(n)) out.push(`${verb} of A's row reached ${n}`);
        }
        return out;
      });
      expect(found).toEqual([]);
    });
  });
}

describe('the grants for the owning tenant', () => {
  for (const role of ['client', 'admin'] as const) {
    it(`tenant table config_object_revs: the owner as erp_${role} may insert and select, not update or delete`, async () => {
      const a = w.a.ids.tenantId;
      const id = newId();
      const row = { tenant_id: a, object_id: id, from_version: 2, format: 2, entry: { n: 2 } };
      const t = tbl('config_object_revs');
      const out = await asRole(role, a, async (c) => {
        const { text, params } = insertSql('config_object_revs', row);
        return {
          inserted: await countOrCode(c, counted(text), params),
          sel: await countOrCode(c, verbs('config_object_revs').select ?? '', [a, id]),
          upd: await countOrCode(c, counted(`update ${t} t set format = 3 where ${ROW}`), [a, id]),
          del: await countOrCode(c, verbs('config_object_revs').delete ?? '', [a, id]),
        };
      });
      expect(out).toEqual({ inserted: 1, sel: 1, upd: DENIED, del: DENIED });
    });

    it(`tenant table config_draft_entries: the owner as erp_${role} may insert, select, update and delete`, async () => {
      const a = w.a.ids.tenantId;
      const id = newId();
      const row = { tenant_id: a, object_id: id, format: 2, entry: { n: 1 } };
      const t = tbl('config_draft_entries');
      const out = await asRole(role, a, async (c) => {
        const { text, params } = insertSql('config_draft_entries', row);
        return [
          await countOrCode(c, counted(text), params),
          await countOrCode(c, verbs('config_draft_entries').select ?? '', [a, id]),
          await countOrCode(c, counted(`update ${t} t set format = 3 where ${ROW}`), [a, id]),
          await countOrCode(c, verbs('config_draft_entries').delete ?? '', [a, id]),
        ];
      });
      expect(out).toEqual([1, 1, 1, 1]);
    });
  }
});
