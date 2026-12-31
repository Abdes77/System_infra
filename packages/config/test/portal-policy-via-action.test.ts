// `readsAllOf` and what a link rule asks of the parent (review R8 of chain F repairs 8, S1;
// configuration.md §5.13). The one case in which a reader of a parent is known to read every line
// of its total is a line type read through the very link the rollup walks back, without a
// condition. A branch that asks whether the reader may *update* the parent admits fewer lines than
// the parent's readers have, so it is not that case: the total would tell a reader of the parent
// about lines they do not read. `read`, and no action, are the case as before.
import type { Need } from '@erp/formula';
import type { AccessPolicy, AccessRule, SchemaView, TypePolicy } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { readsAllOf } from '../src/portal-policy.ts';

const id = (n: number): string => `0190f12c-0008-7000-8000-${String(n).padStart(12, '0')}`;
const PARENT = id(1);
const LINE = id(2);
const LINK = id(3);
const OTHER = id(4);
const FALSE = { v: 1, root: { op: 'or', args: [] } } as never;
const schema: SchemaView = {
  types: [
    { id: PARENT, key: 'parent', storage: 'json', fields: [] },
    {
      id: LINE,
      key: 'line',
      storage: 'json',
      fields: [
        { id: LINK, key: 'parent', type: 'reference', targetTypeId: PARENT },
        { id: OTHER, key: 'other', type: 'reference', targetTypeId: PARENT },
      ],
    },
  ],
} as SchemaView;
const DENY: AccessRule = { allow: false };
const entry = (read: AccessRule): TypePolicy => ({
  read,
  create: DENY,
  update: DENY,
  delete: DENY,
  hidden: [],
  readonly: [],
});
/** The total of a parent over its lines, walked back through `LINK`. */
const need = { k: 'rollup', key: 'total', fn: 'sum', typeId: LINE, fieldId: LINK } as Need;
/** The parent is read whole; the lines through `branches` alone. */
const policyOf = (...branches: unknown[]): AccessPolicy => ({
  types: {
    [PARENT]: entry({ allow: true }),
    [LINE]: entry({ allow: true, when: FALSE, via: branches } as AccessRule),
  },
});
const known = (...branches: unknown[]): boolean =>
  readsAllOf(policyOf(...branches), schema, PARENT, need);

describe('readsAllOf: the lines of a parent read through the link of the rollup', () => {
  it('a branch through that link, with no action or `read`, reads every line of the total', () => {
    expect(known({ field: LINK })).toBe(true);
    expect(known({ field: LINK, action: 'read' })).toBe(true);
    expect(known({ field: OTHER }, { field: LINK })).toBe(true);
  });

  it('a branch that asks for update does not: it admits fewer lines than the parent has readers', () => {
    expect(known({ field: LINK, action: 'update' })).toBe(false);
    expect(known({ field: OTHER }, { field: LINK, action: 'update' })).toBe(false);
    // An action nobody knows is not known either (the store refuses such a rule anyway).
    expect(known({ field: LINK, action: 'delete' })).toBe(false);
    // Beside a branch that reads every line, the lines are read.
    expect(known({ field: LINK, action: 'update' }, { field: LINK })).toBe(true);
  });

  it('the cases of before stay: another link, a branch with a condition, lines read whole', () => {
    expect(known({ field: OTHER })).toBe(false);
    expect(known({ field: LINK, when: FALSE })).toBe(false);
    const whole: AccessPolicy = {
      types: { [PARENT]: entry({ allow: true }), [LINE]: entry({ allow: true }) },
    };
    expect(readsAllOf(whole, schema, PARENT, need)).toBe(true);
  });
});
