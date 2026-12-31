// The values a user wrote in their own fields (TUP2S02, migration 4721): `tenant.personal_values`,
// as erp_client inside a tenant context, in every tenant database.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { ownRows, personalUser } from '../src/personal.ts';
import { TENANT_TABLES, UNEXPORTED_PERSONAL_TABLES } from '../src/tenant-tables.ts';
import { countOrCode, DENIED, inTenant } from './contract/support.ts';
import { catalogOf, each, indexesUsed, PROTECTED, put } from './personal-table-support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLE = 'personal_values';
const row = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[TABLE]?.(tenant).row as JsonObject),
  ...over,
});
/** Values whose text as `jsonb` (`{"f": "xx"}`) has exactly `bytes` bytes. */
const dataOf = (bytes: number) => ({ f: 'x'.repeat(bytes - 9) });

describe('tenant.personal_values', () => {
  it('personal_values 1: its columns, their types and defaults, and none named version', async () => {
    await each(async ({ id, target }) => {
      const { columns } = await catalogOf(target, TABLE);
      expect(columns, id).toEqual({
        tenant_id: 'uuid not null',
        type_id: 'uuid not null',
        record_id: 'uuid not null',
        user_id: 'uuid not null',
        data: 'jsonb not null',
        lost_since: 'timestamp with time zone',
        updated_at: 'timestamp with time zone not null default now()',
      });
    });
  });

  it('personal_values 2: a new row is not lost and knows when it was written', async () => {
    await each(async ({ id, target, a }) => {
      const rows = await inTenant('client', target, a, async (c) => {
        expect(await put(c, TABLE, row(a))).toBe('ok');
        return c.query(`select lost_since, updated_at = now() as now from tenant.personal_values`);
      });
      expect(rows, id).toEqual([{ lost_since: null, now: true }]);
    });
  });

  it('personal_values 3: one row for a record and a user; a colleague and another tenant have theirs', async () => {
    await each(async ({ id, target, a, b, u, v }) => {
      const record = { type_id: newId(), record_id: newId() };
      const answers = await inTenant(
        'client',
        target,
        a,
        async (c) => [
          await put(c, TABLE, row(a, { ...record, user_id: u })),
          await put(c, TABLE, row(a, { ...record, user_id: u })),
          await put(c, TABLE, row(a, { ...record, user_id: v })),
          await put(c, TABLE, row(a, { ...record, user_id: u, record_id: newId() })),
          await put(c, TABLE, row(a, { ...record, user_id: u, type_id: newId() })),
        ],
        true,
      );
      expect(answers, id).toEqual(['ok', 'personal_values_pkey', 'ok', 'ok', 'ok']);
      const other = await inTenant('client', target, b, (c) =>
        put(c, TABLE, row(b, { ...record, user_id: u })),
      );
      expect(other, id).toBe('ok');
    });
  });

  it('personal_values 4: two indexes, no foreign key, no trigger', async () => {
    await each(async ({ id, target }) => {
      const { indexes, constraints, triggers } = await catalogOf(target, TABLE);
      expect(indexes, id).toEqual({
        personal_values_pkey: 'btree (tenant_id, type_id, record_id, user_id)',
        personal_values_user_idx: 'btree (tenant_id, user_id, type_id, record_id)',
      });
      expect(
        constraints.filter((k) => k.type === 'f'),
        id,
      ).toEqual([]);
      expect(triggers, id).toEqual([]);
    });
  });

  it("personal_values 5: a user's own rows, in the order of type and record, come from the index of the user", async () => {
    await each(async ({ id, target, a, u }) => {
      const own = ownRows(TABLE, personalUser(a, u));
      const used = await indexesUsed(
        target,
        a,
        `select record_id from tenant.personal_values where ${own.text}
          order by type_id, record_id limit 500`,
        [...own.params],
      );
      expect(used, id).toEqual(['personal_values_user_idx']);
    });
  });

  it('personal_values 6: the rows of a page of records are read by an index, never by the whole table', async () => {
    await each(async ({ id, target, a, u }) => {
      const own = ownRows(TABLE, personalUser(a, u));
      const used = await indexesUsed(
        target,
        a,
        `select record_id, data from tenant.personal_values
          where ${own.text} and type_id = $3::uuid and record_id = any($4::uuid[])`,
        [...own.params, newId(), [newId(), newId()]],
      );
      // Both indexes hold all four columns; which one the planner takes is its own affair.
      expect(used, id).toHaveLength(1);
      expect(['personal_values_pkey', 'personal_values_user_idx'], id).toContain(used[0]);
    });
  });

  it('personal_values 7: the one policy of protect, row security on and forced', async () => {
    await each(async ({ id, target }) => {
      const { policies, security } = await catalogOf(target, TABLE);
      expect({ policies, security }, id).toEqual(PROTECTED);
    });
  });

  it('personal_values 8: another tenant reads, changes, deletes and adds nothing', async () => {
    await each(async ({ id, target, a, b }) => {
      const data = { f: 'mine' };
      await inTenant('client', target, a, (c) => put(c, TABLE, row(a, { data })), true);
      const n = (dml: string) => `with x as (${dml} returning 1) select count(*)::int as n from x`;
      const reached = await inTenant(
        'client',
        target,
        b,
        async (c) => [
          await countOrCode(c, 'select count(*)::int as n from tenant.personal_values'),
          await countOrCode(c, n(`update tenant.personal_values set data = '{"f":"theirs"}'`)),
          await countOrCode(c, n('delete from tenant.personal_values')),
          await put(c, TABLE, row(a)),
        ],
        true,
      );
      expect(reached, id).toEqual([0, 0, 0, DENIED]);
      const left = await inTenant('client', target, a, (c) =>
        c.query('select data from tenant.personal_values'),
      );
      expect(left, id).toEqual([{ data }]);
    });
  });

  it('personal_values 9: the values are an object with at least one value', async () => {
    await each(async ({ id, target, a }) => {
      const answers = await inTenant('client', target, a, async (c) => {
        const out: string[] = [];
        for (const data of [{ f: null }, {}, [], ['f'], 'f']) {
          out.push(await put(c, TABLE, row(a, { data })));
        }
        return out;
      });
      const object = 'personal_values_data_object';
      expect(answers, id).toEqual(['ok', 'personal_values_data_filled', object, object, object]);
    });
  });

  it('personal_values 10: the values are at most 65,536 bytes of text', async () => {
    await each(async ({ id, target, a }) => {
      const answers = await inTenant('client', target, a, async (c) => [
        await put(c, TABLE, row(a, { data: dataOf(65_536) })),
        await put(c, TABLE, row(a, { data: dataOf(65_537) })),
      ]);
      expect(answers, id).toEqual(['ok', 'personal_values_data_size']);
    });
  });

  it('personal_values 11: it goes back with a restore, and no list keeps it out of the export', () => {
    expect(TENANT_TABLES[TABLE]).toEqual({ restore: 'restore' });
    expect(UNEXPORTED_PERSONAL_TABLES).not.toContain(TABLE);
  });
});
