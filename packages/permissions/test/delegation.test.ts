// `covers` (docs/contracts/permissions.md §2.14; design part 12, 2.13, Q12.38): whether an actor
// may hand out or take away a role. Pure: a table of actor roles, a target, and the expected
// reasons (none means covered).
import type { ExprNode } from '@erp/records/expr';
import type { AccessRule, FieldDef, SchemaView } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../../config/test/gen.ts';
import {
  covers,
  expandTagRules,
  OWN_RECORDS,
  type RoleDef,
  type RoleGrants,
  type TypeRule,
} from '../src/index.ts';
import { sortedJson } from '../src/rule-compare.ts';

const T = '0190f400-0000-7000-8000-0000000000a1';
const U = '0190f400-0000-7000-8000-0000000000a2';
const F = '0190f400-0000-7000-8000-0000000000f1';
const G = '0190f400-0000-7000-8000-0000000000f2';
const LINK = '0190f400-0000-7000-8000-0000000000f3';
/** The user id `buildServicePolicy` and `coverIssues` build with (rule-compare.ts). */
const FIXED = '00000000-0000-7000-8000-000000000000';
const ALLOW: AccessRule = { allow: true };
const DENY: AccessRule = { allow: false };
const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
const eq = (field: string, value: string): ExprNode => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const TODO = eq(F, 'todo');
const DONE = eq(F, 'done');
const inVar = (name: string): ExprNode => ({
  op: 'in',
  left: { field: 'ownerId' },
  right: [{ var: name }],
});
const roleOf = (n: number, rules: Record<string, TypeRule>, grants: RoleGrants = {}): RoleDef => ({
  id: `0190f400-0000-7000-8000-00000000000${n}`,
  grants,
  rules,
});
const r = (path: string) => ({ path, code: 'exceeds_own_rights' as const });

const field = (id: string, key: string, tags?: string[]): FieldDef => ({
  id,
  key,
  type: 'text',
  ...(tags ? { tags } : {}),
});
const SCHEMA: SchemaView = deepFreeze({
  types: [
    {
      id: T,
      key: 'task',
      storage: 'json',
      fields: [field(F, 'status'), field(G, 'salary', ['secret'])],
    },
  ],
} as SchemaView);
const expand = (role: RoleDef): RoleDef => expandTagRules([role], SCHEMA)[0] as RoleDef;

const sales = roleOf(1, {
  [T]: {
    read: ALLOW,
    create: ALLOW,
    update: { allow: true, when: OWN_RECORDS },
    fields: { [F]: 'readonly', [G]: 'hidden' },
  },
});

interface Row {
  name: string;
  actor: RoleDef[];
  target: RoleDef;
  /** The reason paths, in order; empty: covered. */
  reasons: string[];
}

const ROWS: Row[] = [
  { name: 'holding the equal role', actor: [sales], target: sales, reasons: [] },
  {
    name: 'holding the equal role written with other key order',
    actor: [sales],
    target: {
      rules: {
        [T]: {
          fields: { [G]: 'hidden', [F]: 'readonly' },
          update: { when: OWN_RECORDS, allow: true },
          create: ALLOW,
          read: ALLOW,
        },
      },
      grants: {},
      id: sales.id,
    },
    reasons: [],
  },
  {
    name: 'the same id with a wider body is refused',
    actor: [sales],
    target: { ...sales, rules: { [T]: { ...sales.rules[T], update: ALLOW, delete: ALLOW } } },
    reasons: [`rules.${T}.delete`, `rules.${T}.update`],
  },
  {
    name: 'the same id with a changed body that the rules still cover',
    actor: [roleOf(1, { [T]: { read: ALLOW, update: ALLOW } })],
    target: roleOf(1, { [T]: { read: ALLOW } }),
    reasons: [],
  },
  {
    name: 'a grant the actor lacks',
    actor: [roleOf(1, {}, { 'config.edit.pages': true })],
    target: roleOf(2, {}, { manageMembers: true, 'config.edit.pages': true }),
    reasons: ['grants.manageMembers'],
  },
  {
    name: 'customize covers the config keys',
    actor: [roleOf(1, {}, { customize: true })],
    target: roleOf(2, {}, { 'config.edit.roles': true, 'config.publish': true }),
    reasons: [],
  },
  {
    name: 'the config keys do not cover customize',
    actor: [
      roleOf(
        1,
        {},
        {
          'config.edit.pages': true,
          'config.edit.data': true,
          'config.edit.workflows': true,
          'config.edit.roles': true,
          'config.publish': true,
        },
      ),
    ],
    target: roleOf(2, {}, { customize: true }),
    reasons: ['grants.customize'],
  },
  {
    name: 'an unconditional actor rule covers a conditional target',
    actor: [roleOf(1, { [T]: { read: ALLOW, update: ALLOW } })],
    target: roleOf(2, { [T]: { read: when(TODO), update: { allow: true, when: OWN_RECORDS } } }),
    reasons: [],
  },
  {
    name: 'an equal condition',
    actor: [roleOf(1, { [T]: { read: when(TODO) } })],
    target: roleOf(2, { [T]: { read: when(TODO) } }),
    reasons: [],
  },
  {
    name: 'an equal condition of one of several actor roles',
    actor: [roleOf(1, { [T]: { read: when(DONE) } }), roleOf(2, { [T]: { read: when(TODO) } })],
    target: roleOf(3, { [T]: { read: when(TODO) } }),
    reasons: [],
  },
  {
    name: 'a narrower condition written differently is refused',
    actor: [roleOf(1, { [T]: { read: when(TODO) } })],
    target: roleOf(2, { [T]: { read: when({ op: 'and', args: [TODO, eq(G, 'x')] }) } }),
    reasons: [`rules.${T}.actions.export`, `rules.${T}.read`],
  },
  {
    name: 'a wider target condition is refused',
    actor: [roleOf(1, { [T]: { read: when(TODO) } })],
    target: roleOf(2, { [T]: { read: when({ op: 'or', args: [TODO, DONE] }) } }),
    reasons: [`rules.${T}.actions.export`, `rules.${T}.read`],
  },
  {
    name: 'a conditional actor rule never covers an unconditional target',
    actor: [roleOf(1, { [T]: { read: when(TODO) } })],
    target: roleOf(2, { [T]: { read: ALLOW } }),
    reasons: [`rules.${T}.actions.export`, `rules.${T}.read`],
  },
  {
    name: 'an action on a type the actor has no rule for',
    actor: [roleOf(1, { [T]: { read: ALLOW } })],
    target: roleOf(2, { [U]: { read: ALLOW } }),
    reasons: [`rules.${U}.actions.export`, `rules.${U}.read`],
  },
  {
    name: '`via` equal',
    actor: [roleOf(1, { [T]: { read: { ...when(TODO), via: [{ field: LINK }] } } })],
    target: roleOf(2, { [T]: { read: { ...when(TODO), via: [{ field: LINK }] } } }),
    reasons: [],
  },
  {
    name: '`via` without a condition, equal',
    actor: [roleOf(1, { [T]: { read: { allow: true, via: [{ field: LINK }] } } })],
    target: roleOf(2, { [T]: { read: { allow: true, via: [{ field: LINK }] } } }),
    reasons: [],
  },
  {
    name: '`via` different',
    actor: [roleOf(1, { [T]: { read: { ...when(TODO), via: [{ field: LINK }] } } })],
    target: roleOf(2, { [T]: { read: { ...when(TODO), via: [{ field: F }] } } }),
    reasons: [`rules.${T}.actions.export`, `rules.${T}.read`],
  },
  {
    name: 'a plain actor rule does not cover a target with `via`',
    actor: [roleOf(1, { [T]: { read: when(TODO) } })],
    target: roleOf(2, { [T]: { read: { ...when(TODO), via: [{ field: LINK }] } } }),
    reasons: [`rules.${T}.actions.export`, `rules.${T}.read`],
  },
  {
    name: 'an unconditional actor rule covers a target with `via`',
    actor: [roleOf(1, { [T]: { read: ALLOW } })],
    target: roleOf(2, { [T]: { read: { ...when(TODO), via: [{ field: LINK }] } } }),
    reasons: [],
  },
  {
    name: 'a role-variable condition equal as written',
    actor: [roleOf(1, { [T]: { read: when(inVar('user.colleagues')) } })],
    target: roleOf(2, {
      [T]: {
        read: {
          when: {
            root: { right: [{ var: 'user.colleagues' }], left: { field: 'ownerId' }, op: 'in' },
            v: 1,
          },
          allow: true,
        },
      },
    }),
    reasons: [],
  },
  {
    name: 'a role-variable condition different',
    actor: [roleOf(1, { [T]: { read: when(inVar('user.colleagues')) } })],
    target: roleOf(2, { [T]: { read: when(inVar('user.groups')) } }),
    reasons: [`rules.${T}.actions.export`, `rules.${T}.read`],
  },
  {
    name: 'own records (`user.id`) equal as written',
    actor: [roleOf(1, { [T]: { update: { allow: true, when: OWN_RECORDS } } })],
    target: roleOf(2, { [T]: { update: { allow: true, when: OWN_RECORDS } } }),
    reasons: [],
  },
  {
    name: 'a literal id never covers `user.id`',
    actor: [roleOf(1, { [T]: { update: when(eq('ownerId', FIXED)) } })],
    target: roleOf(2, { [T]: { update: { allow: true, when: OWN_RECORDS } } }),
    reasons: [`rules.${T}.update`],
  },
  {
    name: 'a field the actor cannot see, visible to the target',
    actor: [roleOf(1, { [T]: { read: ALLOW, fields: { [G]: 'hidden' } } })],
    target: roleOf(2, { [T]: { read: ALLOW } }),
    reasons: [`rules.${T}.fields.${G}`],
  },
  {
    name: 'a field the actor cannot see, hidden by the target too',
    actor: [roleOf(1, { [T]: { read: ALLOW, fields: { [G]: 'hidden' } } })],
    target: roleOf(2, { [T]: { read: when(TODO), fields: { [G]: 'hidden' } } }),
    reasons: [],
  },
  {
    name: 'a field readonly for the actor, writable for the target',
    actor: [roleOf(1, { [T]: { read: ALLOW, update: ALLOW, fields: { [F]: 'readonly' } } })],
    target: roleOf(2, { [T]: { update: ALLOW } }),
    reasons: [`rules.${T}.fields.${F}`],
  },
  {
    name: 'a field readonly for both',
    actor: [roleOf(1, { [T]: { read: ALLOW, update: ALLOW, fields: { [F]: 'readonly' } } })],
    target: roleOf(2, { [T]: { read: ALLOW, update: ALLOW, fields: { [F]: 'readonly' } } }),
    reasons: [],
  },
  {
    name: 'a tag rule on the actor that the target lacks, after expansion',
    actor: [expand({ ...roleOf(1, { [T]: { read: ALLOW } }), tagRules: { secret: 'hidden' } })],
    target: expand(roleOf(2, { [T]: { read: ALLOW } })),
    reasons: [`rules.${T}.fields.${G}`],
  },
  {
    name: 'a tag rule on the target only, after expansion',
    actor: [expand(roleOf(1, { [T]: { read: ALLOW } }))],
    target: expand({
      ...roleOf(2, { [T]: { read: ALLOW, tags: { secret: 'hidden' } } }),
    }),
    reasons: [],
  },
  {
    name: 'an unexpanded actor role gives nothing',
    actor: [{ ...roleOf(1, { [T]: { read: ALLOW } }), tagRules: { secret: 'hidden' } }],
    target: roleOf(2, { [T]: { read: ALLOW, fields: { [G]: 'hidden' } } }),
    reasons: [`rules.${T}.actions.export`, `rules.${T}.read`],
  },
  {
    name: 'an unexpanded target is refused',
    actor: [roleOf(1, { [T]: { read: ALLOW } })],
    target: { ...roleOf(2, { [T]: { read: ALLOW } }), tagRules: { secret: 'hidden' } },
    reasons: ['tagRules'],
  },
  {
    name: 'a target with `TypeRule.tags` is refused, even when held',
    actor: [roleOf(1, { [T]: { read: ALLOW, tags: { secret: 'hidden' } } })],
    target: roleOf(1, { [T]: { read: ALLOW, tags: { secret: 'hidden' } } }),
    reasons: ['tagRules'],
  },
  {
    name: 'named `export` absent on both',
    actor: [roleOf(1, { [T]: { read: ALLOW } })],
    target: roleOf(2, { [T]: { read: when(TODO) } }),
    reasons: [],
  },
  {
    name: 'named `export` `{ allow: false }` on the actor only',
    actor: [roleOf(1, { [T]: { read: ALLOW, actions: { export: DENY } } })],
    target: roleOf(2, { [T]: { read: ALLOW } }),
    reasons: [`rules.${T}.actions.export`],
  },
  {
    name: 'named `export` `{ allow: false }` on both',
    actor: [roleOf(1, { [T]: { read: ALLOW, actions: { export: DENY } } })],
    target: roleOf(2, { [T]: { read: ALLOW, actions: { export: DENY } } }),
    reasons: [],
  },
  {
    name: 'named `export` of the target narrower than its read, actor exports by read',
    actor: [roleOf(1, { [T]: { read: ALLOW } })],
    target: roleOf(2, { [T]: { read: ALLOW, actions: { export: when(TODO) } } }),
    reasons: [],
  },
  {
    name: 'a named key the actor lacks',
    actor: [roleOf(1, { [T]: { read: ALLOW } })],
    target: roleOf(2, { [T]: { read: ALLOW, actions: { approve: ALLOW } } }),
    reasons: [`rules.${T}.actions.approve`],
  },
  {
    name: 'a named key with an equal condition',
    actor: [roleOf(1, { [T]: { read: ALLOW, actions: { approve: when(TODO) } } })],
    target: roleOf(2, { [T]: { read: ALLOW, actions: { approve: when(TODO) } } }),
    reasons: [],
  },
  {
    name: 'a named key with a role-variable condition equal as written',
    actor: [
      roleOf(1, { [T]: { read: ALLOW, actions: { approve: when(inVar('user.orgUnits')) } } }),
    ],
    target: roleOf(2, { [T]: { read: ALLOW, actions: { approve: when(inVar('user.orgUnits')) } } }),
    reasons: [],
  },
  {
    name: 'a named key with a role-variable condition different',
    actor: [
      roleOf(1, { [T]: { read: ALLOW, actions: { approve: when(inVar('user.orgUnits')) } } }),
    ],
    target: roleOf(2, { [T]: { read: ALLOW, actions: { approve: when(inVar('user.groups')) } } }),
    reasons: [`rules.${T}.actions.approve`],
  },
  {
    name: 'a malformed named map on the actor gives nothing, `export` included',
    actor: [roleOf(1, { [T]: { read: ALLOW, actions: { 'Bad-Key': ALLOW } } })],
    target: roleOf(2, { [T]: { read: ALLOW } }),
    reasons: [`rules.${T}.actions.export`],
  },
  {
    name: 'reasons each once and sorted by path',
    actor: [roleOf(1, { [T]: { read: ALLOW, fields: { [F]: 'hidden', [G]: 'hidden' } } })],
    target: roleOf(
      2,
      { [U]: { delete: ALLOW }, [T]: { read: ALLOW, update: ALLOW } },
      { manageMembers: true },
    ),
    reasons: [
      'grants.manageMembers',
      `rules.${T}.fields.${F}`,
      `rules.${T}.fields.${G}`,
      `rules.${T}.update`,
      `rules.${U}.delete`,
    ],
  },
];

describe('covers (§2.14)', () => {
  it.each(ROWS)('$name', ({ actor, target, reasons }) => {
    const frozenActor = deepFreeze(structuredClone(actor));
    const frozenTarget = deepFreeze(structuredClone(target));
    const result = covers(frozenActor, frozenTarget);
    expect(result).toEqual(
      reasons.length === 0 ? { ok: true } : { ok: false, reasons: reasons.map(r) },
    );
    expect(frozenActor).toEqual(actor);
    expect(frozenTarget).toEqual(target);
  });

  it('holding an older body of the same id does not cover a changed one', () => {
    const older = roleOf(1, { [T]: { read: when(TODO) } });
    const changed = roleOf(1, { [T]: { read: when(DONE) } });
    expect(covers([older], changed)).toEqual({
      ok: false,
      reasons: [r(`rules.${T}.actions.export`), r(`rules.${T}.read`)],
    });
  });

  it('a role id that occurs twice counts once, the first', () => {
    const first = roleOf(1, { [T]: { read: when(TODO) } });
    const second = roleOf(1, { [T]: { read: ALLOW } });
    expect(covers([first, second], roleOf(2, { [T]: { read: ALLOW } }))).toEqual({
      ok: false,
      reasons: [r(`rules.${T}.actions.export`), r(`rules.${T}.read`)],
    });
  });

  it('gives an equal result for equal input, whatever the order of the actor roles', () => {
    const a = roleOf(1, { [T]: { read: when(TODO) } }, { customize: true });
    const b = roleOf(2, { [T]: { update: ALLOW, fields: { [F]: 'readonly' } } });
    const target = roleOf(3, { [T]: { read: when(TODO), update: ALLOW } }, { manageMembers: true });
    expect(covers([a, b], target)).toEqual(covers([b, a], target));
  });

  it('compares as written: keys sorted at every depth, arrays in order, non-JSON equal to nothing', () => {
    expect(sortedJson({ b: [1, { d: 2, c: null }], a: 'x', u: undefined })).toBe(
      '{"a":"x","b":[1,{"c":null,"d":2}]}',
    );
    expect(sortedJson([2, 1])).not.toBe(sortedJson([1, 2]));
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    for (const bad of [cycle, [undefined], Number.NaN, 1n, () => 1, new Date(0), undefined]) {
      expect(sortedJson(bad)).toBeNull();
    }
  });
});
