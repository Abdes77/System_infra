// T12CS06 (design part 12, 2.6, 2.7, 2.9): the API's own schemas carry what the configuration
// accepts, so nothing of a role variable, a link rule (`via`) or `orgUnitDefault` is dropped
// between `builder.draftApply` and the store. A `via` entry is strict: a member the policy would
// not read (`when`) is refused, never dropped. Role variables are for role rules only: a filter
// and a display condition keep `exprSchema`, which refuses them.
import { ROLE_VARIABLES, VIA_BRANCHES_MAX } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import { schemas } from '../src/index.ts';

const id = (n: number): string => `0190f12c-0006-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const FIELD = id(2);
const LINK = id(3);

const expr = (root: Record<string, unknown>) => ({ v: 1, root });
/** A condition with the variable where design 2.7 lets it stand. */
function conditionWith(v: (typeof ROLE_VARIABLES)[number]) {
  return v.kind === 'list'
    ? expr({ op: 'in', left: { field: FIELD }, right: [{ var: v.name }, { var: 'user.id' }] })
    : expr({ op: 'eq', left: { field: FIELD }, right: { var: v.name } });
}
const roleBody = (read: unknown) => ({
  name: { en: 'Scoped' },
  grants: {},
  rules: { [TYPE]: { read } },
});

describe('a role rule through the API schemas', () => {
  it('names the six role variables of @erp/permissions', () => {
    expect(ROLE_VARIABLES.map((v) => v.name)).toEqual([
      'user.orgUnits',
      'user.orgUnitsBelow',
      'user.groups',
      'user.colleagues',
      'user.primaryOrgUnit',
      'user.portalRecord',
    ]);
  });

  it.each(ROLE_VARIABLES)('keeps a condition with $name and a link rule unchanged', (v) => {
    const body = roleBody({ allow: true, when: conditionWith(v), via: [{ field: LINK }] });
    expect(schemas.roleBodySchema.parse(body)).toEqual(body);
    // As an operation's body (`update` states no kind: the first form that accepts it) and as an
    // object of a document (`draftGet`).
    expect(schemas.objectBodySchema.parse(body)).toEqual(body);
    const object = { id: id(9), kind: 'role', key: 'x_scoped', rev: 1, body };
    expect(schemas.configObjectSchema.parse(object)).toEqual(object);
  });

  it('keeps a variable under and, or and not, and in empty', () => {
    const when = expr({
      op: 'or',
      args: [
        { op: 'not', arg: conditionWith(ROLE_VARIABLES[0] as never).root },
        { op: 'and', args: [{ op: 'empty', arg: { var: 'user.primaryOrgUnit' } }] },
      ],
    });
    const body = roleBody({ allow: true, when });
    expect(schemas.roleBodySchema.parse(body)).toEqual(body);
  });

  it('refuses an unknown user variable', () => {
    const when = expr({ op: 'in', left: { field: FIELD }, right: [{ var: 'user.teams' }] });
    expect(schemas.roleBodySchema.safeParse(roleBody({ allow: true, when })).success).toBe(false);
  });

  it('accepts 1 to 20 link fields, each exactly { field }; refuses anything else whole', () => {
    const many = Array.from({ length: VIA_BRANCHES_MAX + 1 }, () => ({ field: LINK }));
    const ok = (via: unknown): boolean =>
      schemas.roleBodySchema.safeParse(roleBody({ allow: true, via })).success;
    expect(VIA_BRANCHES_MAX).toBe(20);
    expect(ok(many.slice(0, 1))).toBe(true);
    expect(ok(many.slice(0, VIA_BRANCHES_MAX))).toBe(true);
    expect(ok(many)).toBe(false);
    expect(ok([])).toBe(false);
    // The object form of design 2.9 and a branch as the policy has it: refused, never dropped.
    expect(ok({ field: LINK })).toBe(false);
    expect(ok([{ field: LINK, when: expr({ op: 'and', args: [] }) }])).toBe(false);
    expect(ok([{ field: LINK, extra: 1 }])).toBe(false);
    expect(ok([{}])).toBe(false);
    expect(ok([{ field: 1 }])).toBe(false);
    expect(ok(null)).toBe(false);
  });
});

describe('what a link rule asks of the linked record (chain F repair F3)', () => {
  it('a role rule keeps `action` on an entry, and an entry without one stays without', () => {
    for (const via of [
      [{ field: LINK, action: 'update' }],
      [{ field: LINK, action: 'read' }, { field: FIELD }],
    ]) {
      const body = roleBody({ allow: true, via });
      expect(schemas.roleBodySchema.parse(body)).toEqual(body);
      expect(schemas.objectBodySchema.parse(body)).toEqual(body);
    }
  });

  it('an action nobody knows is refused whole, never dropped', () => {
    const ok = (via: unknown): boolean =>
      schemas.roleBodySchema.safeParse(roleBody({ allow: true, via })).success;
    for (const action of ['delete', 'create', 'export', 'Update', '', null, 1]) {
      expect(ok([{ field: LINK, action }]), String(action)).toBe(false);
    }
    expect(ok([{ field: LINK, action: 'update', extra: 1 }])).toBe(false);
    expect(ok([{ action: 'update' }])).toBe(false);
  });

  it('a policy rule keeps what its branches ask', () => {
    const rule = {
      allow: true,
      when: expr({ op: 'or', args: [] }),
      via: [
        { field: LINK, action: 'update' },
        { field: FIELD, when: expr({ op: 'empty', arg: { field: FIELD } }), action: 'read' },
        { field: LINK },
      ],
    };
    expect(schemas.accessRuleSchema.parse(rule)).toEqual(rule);
    const bad = { ...rule, via: [{ field: LINK, action: 'delete' }] };
    expect(schemas.accessRuleSchema.safeParse(bad).success).toBe(false);
  });
});

describe('role variables are for role rules only', () => {
  it.each(ROLE_VARIABLES)('a filter and a display condition refuse $name', (v) => {
    const when = conditionWith(v);
    expect(schemas.exprSchema.safeParse(when).success).toBe(false);
    const node = { id: id(4), type: 'text', v: 1, settings: {}, visibleWhen: when };
    expect(schemas.blockNodeSchema.safeParse(node).success).toBe(false);
    // The same condition without the variable is a filter.
    const plain = expr({ op: 'eq', left: { field: FIELD }, right: { var: 'user.id' } });
    expect(schemas.exprSchema.parse(plain)).toEqual(plain);
  });

  it('what the browser is told about an action holds no role variable', () => {
    const told = { allow: true, when: conditionWith(ROLE_VARIABLES[0] as never) };
    expect(schemas.resolvedAccessSchema.safeParse(told).success).toBe(false);
    expect(schemas.resolvedAccessSchema.parse({ allow: true, opaque: true })).toEqual({
      allow: true,
      opaque: true,
    });
  });
});

describe('the rule of a policy and the field body', () => {
  it('a policy rule keeps its branches, each with its own condition', () => {
    const rule = {
      allow: true,
      when: expr({ op: 'or', args: [] }),
      via: [{ field: LINK }, { field: FIELD, when: expr({ op: 'empty', arg: { field: FIELD } }) }],
    };
    expect(schemas.accessRuleSchema.parse(rule)).toEqual(rule);
  });

  it('a field body keeps orgUnitDefault, also as the browser gets it', () => {
    const body = {
      typeId: TYPE,
      type: 'orgUnit',
      name: { en: 'Branch' },
      order: 1,
      orgUnitDefault: 'creator',
    };
    expect(schemas.fieldBodySchema.parse(body)).toEqual(body);
    expect(schemas.objectBodySchema.parse(body)).toEqual(body);
    const resolved = { ...body, id: FIELD, key: 'x_branch', readonly: false };
    expect(schemas.resolvedFieldSchema.parse(resolved)).toEqual(resolved);
    const other = { ...body, orgUnitDefault: 'owner' };
    expect(schemas.fieldBodySchema.safeParse(other).success).toBe(false);
  });

  it('a field body of type legalEntity passes the API schemas as it is (T14FS01)', () => {
    const body = { typeId: TYPE, type: 'legalEntity', name: { en: 'Company' }, order: 1 };
    expect(schemas.fieldBodySchema.parse(body)).toEqual(body);
    expect(schemas.objectBodySchema.parse(body)).toEqual(body);
    const resolved = { ...body, id: FIELD, key: 'x_company', readonly: false };
    expect(schemas.resolvedFieldSchema.parse(resolved)).toEqual(resolved);
  });
});
