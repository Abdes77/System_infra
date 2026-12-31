// The own fields of a user (TUP2S02, migration 4720): `tenant.personal_fields`, as erp_client inside
// a tenant context, in every tenant database.
import { describe, expect, it } from 'vitest';
// The model is pure: read here only to compare its list of types with the table's.
import { PERSONAL_FIELD_TYPES } from '../../records/src/model/personal-field.ts';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { ownRows, personalUser } from '../src/personal.ts';
import { TENANT_TABLES, UNEXPORTED_PERSONAL_TABLES } from '../src/tenant-tables.ts';
import { countOrCode, DENIED, inTenant } from './contract/support.ts';
import { catalogOf, each, indexesUsed, PROTECTED, put } from './personal-table-support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLE = 'personal_fields';
const row = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[TABLE]?.(tenant).row as JsonObject),
  ...over,
});
/** Options whose text as `jsonb` has exactly `bytes` bytes. */
const optionsOf = (bytes: number) => ['x'.repeat(bytes - 4)];

describe('tenant.personal_fields', () => {
  it('personal_fields 1: its columns, their types and defaults, and none named version', async () => {
    await each(async ({ id, target }) => {
      const { columns } = await catalogOf(target, TABLE);
      expect(columns, id).toEqual({
        tenant_id: 'uuid not null',
        id: 'uuid not null',
        user_id: 'uuid not null',
        type_id: 'uuid not null',
        label: 'text not null',
        field_type: 'text not null',
        options: `jsonb not null default '[]'::jsonb`,
        position: 'integer not null',
        removed_at: 'timestamp with time zone',
        command_id: 'uuid not null',
        created_at: 'timestamp with time zone not null default now()',
      });
    });
  });

  it('personal_fields 2: a new field has no options, is not removed and knows when it was made', async () => {
    await each(async ({ id, target, a }) => {
      const rows = await inTenant('client', target, a, async (c) => {
        expect(await put(c, TABLE, row(a))).toBe('ok');
        return c.query(
          `select options, removed_at, created_at = now() as now from tenant.personal_fields`,
        );
      });
      expect(rows, id).toEqual([{ options: [], removed_at: null, now: true }]);
    });
  });

  it('personal_fields 3: the key is the tenant and the id', async () => {
    await each(async ({ id, target, a, b }) => {
      const field = newId();
      for (const tenant of [a, b]) {
        const answers = await inTenant(
          'client',
          target,
          tenant,
          async (c) => [
            await put(c, TABLE, row(tenant, { id: field })),
            await put(c, TABLE, row(tenant, { id: field })),
          ],
          true,
        );
        expect(answers, id).toEqual(['ok', 'personal_fields_pkey']);
      }
    });
  });

  it('personal_fields 4: one command makes one field of a user, not of a colleague or another tenant', async () => {
    await each(async ({ id, target, a, b, u, v }) => {
      const command = { command_id: newId() };
      const answers = await inTenant(
        'client',
        target,
        a,
        async (c) => [
          await put(c, TABLE, row(a, { ...command, user_id: u })),
          await put(c, TABLE, row(a, { ...command, user_id: u })),
          await put(c, TABLE, row(a, { ...command, user_id: v })),
          await put(c, TABLE, row(a, { user_id: u })),
        ],
        true,
      );
      expect(answers, id).toEqual(['ok', 'personal_fields_command_key', 'ok', 'ok']);
      const other = await inTenant('client', target, b, (c) =>
        put(c, TABLE, row(b, { ...command, user_id: u })),
      );
      expect(other, id).toBe('ok');
    });
  });

  it('personal_fields 5: three indexes, no foreign key, no trigger', async () => {
    await each(async ({ id, target }) => {
      const { indexes, constraints, triggers } = await catalogOf(target, TABLE);
      expect(indexes, id).toEqual({
        personal_fields_pkey: 'btree (tenant_id, id)',
        personal_fields_command_key: 'btree (tenant_id, user_id, command_id)',
        personal_fields_type_idx: 'btree (tenant_id, user_id, type_id)',
      });
      expect(
        constraints.filter((k) => k.type === 'f'),
        id,
      ).toEqual([]);
      expect(triggers, id).toEqual([]);
    });
  });

  it("personal_fields 6: a user's fields of a type are read by the index of user and type", async () => {
    await each(async ({ id, target, a, u }) => {
      const own = ownRows(TABLE, personalUser(a, u));
      const used = await indexesUsed(
        target,
        a,
        `select id from tenant.personal_fields where ${own.text} and type_id = $3::uuid`,
        [...own.params, newId()],
      );
      expect(used, id).toEqual(['personal_fields_type_idx']);
    });
  });

  it('personal_fields 7: the one policy of protect, row security on and forced', async () => {
    await each(async ({ id, target }) => {
      const { policies, security } = await catalogOf(target, TABLE);
      expect({ policies, security }, id).toEqual(PROTECTED);
    });
  });

  it('personal_fields 8: another tenant reads, changes, deletes and adds nothing', async () => {
    await each(async ({ id, target, a, b }) => {
      await inTenant('client', target, a, (c) => put(c, TABLE, row(a, { label: 'mine' })), true);
      const n = (dml: string) => `with x as (${dml} returning 1) select count(*)::int as n from x`;
      const reached = await inTenant(
        'client',
        target,
        b,
        async (c) => [
          await countOrCode(c, 'select count(*)::int as n from tenant.personal_fields'),
          await countOrCode(c, n(`update tenant.personal_fields set label = 'theirs'`)),
          await countOrCode(c, n('delete from tenant.personal_fields')),
          await put(c, TABLE, row(a)),
        ],
        true,
      );
      expect(reached, id).toEqual([0, 0, 0, DENIED]);
      const left = await inTenant('client', target, a, (c) =>
        c.query('select label from tenant.personal_fields'),
      );
      expect(left, id).toEqual([{ label: 'mine' }]);
    });
  });

  it('personal_fields 9: a label has 1 to 80 characters, counted as characters', async () => {
    await each(async ({ id, target, a }) => {
      const answers = await inTenant('client', target, a, async (c) => {
        const out: string[] = [];
        for (const label of ['', 'x', '\u{1F600}'.repeat(80), 'x'.repeat(81)]) {
          out.push(await put(c, TABLE, row(a, { label })));
        }
        return out;
      });
      const refused = 'personal_fields_label_len';
      expect(answers, id).toEqual([refused, 'ok', 'ok', refused]);
    });
  });

  it('personal_fields 10: the types of the table are the twelve of the model', async () => {
    await each(async ({ id, target, a }) => {
      const { constraints } = await catalogOf(target, TABLE);
      const def = constraints.find((k) => k.name === 'personal_fields_field_type_check')?.def ?? '';
      const listed = [...def.matchAll(/'([^']*)'/g)].map((m) => m[1]);
      expect(listed, id).toEqual([...PERSONAL_FIELD_TYPES]);
      expect(listed, id).toHaveLength(12);
      const answers = await inTenant('client', target, a, async (c) => {
        const out: Record<string, string> = {};
        for (const type of [...PERSONAL_FIELD_TYPES, 'relation', 'TEXT', '']) {
          out[type] = await put(c, TABLE, row(a, { field_type: type }));
        }
        return out;
      });
      const refused = 'personal_fields_field_type_check';
      expect(answers, id).toEqual({
        ...Object.fromEntries(PERSONAL_FIELD_TYPES.map((type) => [type, 'ok'])),
        relation: refused,
        TEXT: refused,
        '': refused,
      });
    });
  });

  it('personal_fields 11: a position is 0 or more', async () => {
    await each(async ({ id, target, a }) => {
      const answers = await inTenant('client', target, a, async (c) => [
        await put(c, TABLE, row(a, { position: -1 })),
        await put(c, TABLE, row(a, { position: 0 })),
      ]);
      expect(answers, id).toEqual(['personal_fields_position_check', 'ok']);
    });
  });

  it('personal_fields 12: options are a list of at most 32,768 bytes', async () => {
    await each(async ({ id, target, a }) => {
      const answers = await inTenant('client', target, a, async (c) => {
        const out: string[] = [];
        for (const options of [[], {}, 'text', optionsOf(32_768), optionsOf(32_769)]) {
          out.push(await put(c, TABLE, row(a, { options })));
        }
        return out;
      });
      const array = 'personal_fields_options_array';
      expect(answers, id).toEqual(['ok', array, array, 'ok', 'personal_fields_options_size']);
    });
  });

  it('personal_fields 13: it goes back with a restore, and no list keeps it out of the export', () => {
    expect(TENANT_TABLES[TABLE]).toEqual({ restore: 'restore' });
    expect(UNEXPORTED_PERSONAL_TABLES).not.toContain(TABLE);
  });
});
