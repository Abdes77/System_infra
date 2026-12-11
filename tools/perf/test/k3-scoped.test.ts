// The pure parts of the scoped K3 harness (T12CS11): the schema view, the policy and the ids.
import { describe, expect, it } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { PADDED_SIZES, padIds, quarterOf, scopedPolicy, scopedSchema } from '../k3-scoped.ts';
import { type PerfState, schemaOf } from '../model.ts';

const state = (): PerfState => ({
  bigTenantId: newId(),
  smallTenantIds: [],
  typeId: newId(),
  fields: {
    status: newId(),
    category: newId(),
    amount: newId(),
    price: newId(),
    day: newId(),
    moment: newId(),
    title: newId(),
    assignee: newId(),
  },
  statusOptions: ['status_1'],
  categoryOptions: ['category_1'],
  unusedCategory: 'category_archived',
  userIds: Array.from({ length: 50 }, () => newId()),
  bigRecords: 2_000_000,
  smallTenants: 0,
  perSmallTenant: 0,
  seededAt: new Date().toISOString(),
});

describe('the scoped schema', () => {
  it('presents assignee as orgUnit and changes nothing else', () => {
    const s = state();
    const base = schemaOf(s).types[0]?.fields ?? [];
    const scoped = scopedSchema(s).types[0]?.fields ?? [];
    expect(scoped).toHaveLength(base.length);
    for (const [i, field] of scoped.entries()) {
      const was = base[i];
      if (field.id === s.fields.assignee) {
        expect(field.type).toBe('orgUnit');
        expect({ ...field, type: was?.type }).toEqual(was);
      } else {
        expect(field).toEqual(was);
      }
    }
  });
});

describe('the scoped policy', () => {
  const read = (ids: string[], s: PerfState) => {
    const rule = scopedPolicy(s, s.userIds[0] as string, ids).types[s.typeId]?.read;
    if (!rule?.allow || !rule.when) throw new Error('no read condition');
    return rule.when.root as unknown as { op: string; args?: any[]; left?: any; right?: any[] };
  };

  it('takes about a quarter of the distinct ids', () => {
    expect(quarterOf(state().userIds)).toHaveLength(13);
    expect(quarterOf(['a', 'a'])).toEqual(['a']);
  });

  it('reads one `in` over the unit field with the chosen ids', () => {
    const s = state();
    const ids = quarterOf(s.userIds);
    const node = read(ids, s);
    expect(node.op).toBe('in');
    expect(node.left).toEqual({ field: s.fields.assignee });
    expect(node.right?.map((v) => v.value).sort()).toEqual([...ids].sort());
  });

  it('chunks above 200 ids into `or` nodes of `in`', () => {
    const s = state();
    for (const size of PADDED_SIZES) {
      const ids = padIds(quarterOf(s.userIds), size);
      expect(new Set(ids).size).toBe(size);
      const node = read(ids, s);
      expect(node.op).toBe('or');
      const parts = node.args as { op: string; left: unknown; right: unknown[] }[];
      expect(parts).toHaveLength(Math.ceil(size / 200));
      for (const p of parts) {
        expect(p.op).toBe('in');
        expect(p.left).toEqual({ field: s.fields.assignee });
        expect(p.right.length).toBeLessThanOrEqual(200);
      }
      expect(parts.reduce((n, p) => n + p.right.length, 0)).toBe(size);
    }
  });
});
