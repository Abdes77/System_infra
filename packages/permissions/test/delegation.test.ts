// `covers` (docs/contracts/permissions.md §2.14; design part 12, 2.13, Q12.38): whether an actor
// may hand out or take away a role. Pure: a table of actor roles, a target, and the expected
// reasons (none means covered).
import type { ExprNode } from '@erp/records/expr';
import type { AccessPolicy, AccessRule, FieldDef, SchemaView } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../../config/test/gen.ts';
import {
  covers,
  coversChangedConditions,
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
/** The rule of a portal role (design part 20, 2.11), and other spellings of the same variable. */
const PORTAL_VAR = { var: 'user.portalRecord' };
const PORTAL: ExprNode = { op: 'eq', left: { field: 'id' }, right: PORTAL_VAR };
const not = (arg: ExprNode): ExprNode => ({ op: 'not', arg });
const PORTAL_SPELLINGS: [string, ExprNode][] = [
  ['eq', PORTAL],
  ['eq, the sides swapped', { op: 'eq', left: PORTAL_VAR, right: { field: 'id' } }],
  ['ne', { op: 'ne', left: { field: 'id' }, right: PORTAL_VAR }],
  ['in', { op: 'in', left: { field: 'id' }, right: [{ value: FIXED }, PORTAL_VAR] }],
  ['the left of in', { op: 'in', left: PORTAL_VAR, right: [{ field: 'id' }] }],
  ['empty', { op: 'empty', arg: PORTAL_VAR }],
  ['under not', not(PORTAL)],
  ['under two nots, inside an or', { op: 'or', args: [TODO, not(not(PORTAL))] }],
  ['beside own records', { op: 'and', args: [OWN_RECORDS.root, PORTAL] }],
];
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

describe('covers: user.portalRecord is null for whoever hands it out (§2.14)', () => {
  const FOUR = ['read', 'create', 'update', 'delete'] as const;
  const viaOf = (rule: AccessRule, linkField = LINK): AccessRule => ({
    ...rule,
    via: [{ field: linkField }],
  });
  const answer = (...paths: string[]) =>
    paths.length === 0 ? { ok: true } : { ok: false, reasons: paths.map(r) };
  /** The paths of one refused action: a refused read refuses the export that is the read. */
  const pathsOf = (action: string): string[] =>
    action === 'read' ? [`rules.${T}.actions.export`, `rules.${T}.read`] : [`rules.${T}.${action}`];

  describe.each(PORTAL_SPELLINGS)('%s', (_, root) => {
    it.each(FOUR)('%s: an equal rule does not cover it, an unconditional one does', (action) => {
      const target = roleOf(2, { [T]: { [action]: when(root) } });
      const holding = (rule: AccessRule) =>
        covers([roleOf(1, { [T]: { [action]: rule } })], target);
      expect(holding(when(root))).toEqual(answer(...pathsOf(action)));
      expect(holding(ALLOW)).toEqual({ ok: true });
      expect(holding(viaOf(ALLOW))).toEqual(answer(...pathsOf(action)));
      expect(holding(viaOf(when(root)))).toEqual(answer(...pathsOf(action)));
      expect(holding(DENY)).toEqual(answer(...pathsOf(action)));
    });

    it.each(['export', 'approve'])('the named action %s: the same', (key) => {
      const target = roleOf(2, {
        [T]: { read: ALLOW, actions: { export: DENY, [key]: when(root) } },
      });
      const holding = (rule: AccessRule) =>
        covers([roleOf(1, { [T]: { read: ALLOW, actions: { [key]: rule } } })], target);
      expect(holding(when(root))).toEqual(answer(`rules.${T}.actions.${key}`));
      expect(holding(ALLOW)).toEqual({ ok: true });
      expect(holding(viaOf(ALLOW))).toEqual(answer(`rules.${T}.actions.${key}`));
    });

    it('through a link: an equal rule does not cover it, an unconditional one does', () => {
      const target = roleOf(2, { [T]: { read: viaOf(when(root)) } });
      expect(covers([roleOf(1, { [T]: { read: viaOf(when(root)) } })], target)).toEqual(
        answer(...pathsOf('read')),
      );
      expect(covers([roleOf(1, { [T]: { read: ALLOW } })], target)).toEqual({ ok: true });
    });
  });

  it('export as the read: an actor who reads all and exports nothing does not cover it', () => {
    const target = roleOf(2, { [T]: { read: when(PORTAL) } });
    const reader = roleOf(1, { [T]: { read: ALLOW, actions: { export: DENY } } });
    expect(covers([reader], target)).toEqual(answer(`rules.${T}.actions.export`));
    const ownExport = roleOf(1, { [T]: { read: ALLOW, actions: { export: when(PORTAL) } } });
    expect(covers([ownExport], target)).toEqual(answer(`rules.${T}.actions.export`));
  });

  it('what somebody without the record reads does not cover the rule, whatever the text', () => {
    // The member's own policy for the rule is "no record", or every record under `not`.
    const target = roleOf(2, { [T]: { read: when(not(PORTAL)) } });
    const everyRecord = roleOf(1, { [T]: { read: when(not({ op: 'or', args: [] })) } });
    expect(covers([everyRecord], target)).toEqual(answer(...pathsOf('read')));
  });

  it('holding this very role still covers it; the same rules under another id do not', () => {
    const company = roleOf(1, { [T]: { read: when(PORTAL) } });
    expect(covers([company], company)).toEqual({ ok: true });
    expect(covers([company], company, { linked: true })).toEqual({ ok: true });
    expect(covers([company], { ...company, id: roleOf(2, {}).id })).toEqual(
      answer(...pathsOf('read')),
    );
  });

  it('a link rule beside it is held only without a condition and without `via`', () => {
    // The linked type U is opened by the variable; the member's own link leads to nothing.
    const linkRule = viaOf(ALLOW);
    const target = roleOf(2, { [T]: { read: linkRule }, [U]: { read: when(PORTAL) } });
    const reader = { [U]: { read: ALLOW } };
    expect(covers([roleOf(1, { ...reader, [T]: { read: linkRule } })], target)).toEqual(
      answer(...pathsOf('read')),
    );
    expect(covers([roleOf(1, { ...reader, [T]: { read: ALLOW } })], target)).toEqual({ ok: true });
    // Each action and named action of the target with `via`, and only those.
    const wide = roleOf(2, {
      [T]: {
        create: viaOf(ALLOW),
        update: viaOf(when(TODO)),
        delete: when(TODO),
        actions: { approve: viaOf(ALLOW), post: when(TODO) },
      },
      [U]: { read: when(PORTAL) },
    });
    expect(covers([roleOf(1, { ...reader, [T]: wide.rules[T] as TypeRule })], wide)).toEqual(
      answer(`rules.${T}.actions.approve`, `rules.${T}.create`, `rules.${T}.update`),
    );
    // The variable in a named action of the target counts as well.
    const byName = roleOf(2, {
      [T]: { read: linkRule },
      [U]: { read: ALLOW, actions: { export: when(PORTAL) } },
    });
    expect(covers([roleOf(1, { ...reader, [T]: { read: linkRule } })], byName)).toEqual(
      answer(...pathsOf('read')),
    );
  });

  it('`linked` judges every link rule so, for a target that does not name the variable', () => {
    const target = roleOf(2, {
      [T]: { read: viaOf(ALLOW), update: when(TODO), actions: { approve: viaOf(when(TODO)) } },
    });
    const same = roleOf(1, target.rules);
    const refused = answer(
      `rules.${T}.actions.approve`,
      `rules.${T}.actions.export`,
      `rules.${T}.read`,
    );
    for (const options of [undefined, {}, { linked: false }]) {
      expect(covers([same], target, options)).toEqual({ ok: true });
    }
    expect(covers([same], target, { linked: true })).toEqual(refused);
    const free = roleOf(1, {
      [T]: { read: ALLOW, update: when(TODO), actions: { approve: ALLOW } },
    });
    expect(covers([free], target, { linked: true })).toEqual({ ok: true });
  });

  const plain = (row: (typeof ROWS)[number]) => !/"(via|var)"/.test(JSON.stringify(row.target));
  it.each(ROWS.filter(plain))(
    '`linked` changes nothing for a target without a link rule and without a variable: $name',
    ({ actor, target }) => {
      expect(covers(actor, target, { linked: true })).toEqual(covers(actor, target));
    },
  );

  it.each(ROWS.filter((row) => !plain(row)))('`linked` only refuses more: $name', (row) => {
    const reasonsOf = (options?: { linked: boolean }) => {
      const result = covers(row.actor, row.target, options);
      return result.ok ? [] : result.reasons;
    };
    expect(reasonsOf({ linked: true })).toEqual(expect.arrayContaining(reasonsOf()));
  });

  // T20BS06a: a portal user has no units, groups or colleagues and another `user.id`, so any
  // variable of the same rule stands for something else for them than for the member.
  const UNIT_FIELD = { field: G };
  const OTHER_MEANING: [string, ExprNode][] = [
    [
      'not the own unit',
      not({ op: 'eq', left: UNIT_FIELD, right: { var: 'user.primaryOrgUnit' } }),
    ],
    [
      'not in the own units',
      not({ op: 'in', left: UNIT_FIELD, right: [{ var: 'user.orgUnits' }] }),
    ],
    ['another owner', { op: 'ne', left: { field: 'ownerId' }, right: { var: 'user.id' } }],
    ['own records', OWN_RECORDS.root],
    ['a colleague', inVar('user.colleagues')],
    [
      'deep inside an or',
      { op: 'or', args: [TODO, { op: 'and', args: [DONE, not(inVar('user.groups'))] }] },
    ],
  ];

  describe.each(OTHER_MEANING)('`linked`, a rule with a variable: %s', (_, root) => {
    /** The answer without `linked` first: an equal rule covers, as before. */
    const judged = (mine: TypeRule, wanted: TypeRule) => {
      const [actor, target] = [[roleOf(1, { [T]: mine })], roleOf(2, { [T]: wanted })];
      for (const options of [undefined, {}, { linked: false }]) {
        expect(covers(actor, target, options)).toEqual({ ok: true });
      }
      return covers(actor, target, { linked: true });
    };

    it.each(FOUR)('%s: an equal rule does not cover it, an unconditional one does', (action) => {
      const rule = { [action]: when(root) };
      expect(judged(rule, rule)).toEqual(answer(...pathsOf(action)));
      expect(judged({ [action]: ALLOW }, rule)).toEqual({ ok: true });
    });

    it.each(['export', 'approve'])('the named action %s: the same', (key) => {
      const rule = { read: ALLOW, actions: { export: DENY, [key]: when(root) } };
      expect(judged(rule, rule)).toEqual(answer(`rules.${T}.actions.${key}`));
      expect(judged({ read: ALLOW, actions: { [key]: ALLOW } }, rule)).toEqual({ ok: true });
    });

    it('beside `via`: the same', () => {
      const rule = { read: viaOf(when(root)) };
      expect(judged(rule, rule)).toEqual(answer(...pathsOf('read')));
      expect(judged({ read: ALLOW }, rule)).toEqual({ ok: true });
    });

    it('two actor rules that allow every record together do not cover it', () => {
      const target = roleOf(2, { [T]: { read: when(root) } });
      const actors = [
        roleOf(1, { [T]: { read: when(root) } }),
        roleOf(3, { [T]: { read: when(not(root)) } }),
      ];
      expect(covers(actors, target, { linked: true })).toEqual(answer(...pathsOf('read')));
    });
  });

  it('`linked`, `export` as the read: an actor who exports by an equal rule does not cover it', () => {
    const rule = when(not(inVar('user.orgUnits')));
    const target = roleOf(2, { [T]: { read: rule } });
    const actor = roleOf(1, { [T]: { read: ALLOW, actions: { export: rule } } });
    expect(covers([actor], target)).toEqual({ ok: true });
    expect(covers([actor], target, { linked: true })).toEqual(answer(`rules.${T}.actions.export`));
  });
});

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

// Review finding F1: which records a condition over a hidden field admits tells its value, so
// whoever does not see the field neither hands out nor takes away a role with one.
describe('covers: a condition over a field hidden from the actor (§2.14)', () => {
  const HIDDEN = { fields: { [G]: 'hidden' as const } };
  const RICH = eq(G, 'much');
  const actor = roleOf(1, { [T]: { read: ALLOW, update: ALLOW, ...HIDDEN } });
  const target = (rule: TypeRule) => roleOf(2, { [T]: { ...HIDDEN, ...rule } });
  const reasons = (who: RoleDef[], rule: TypeRule, options?: Parameters<typeof covers>[2]) => {
    const said = covers(who, target(rule), options);
    return said.ok ? [] : said.reasons.map((x) => x.path);
  };

  it('is covered by no unconditional rule: read, another action, a named one, export', () => {
    expect(reasons([actor], { read: when(RICH) })).toEqual([
      `rules.${T}.actions.export`,
      `rules.${T}.read`,
    ]);
    const deep = when({ op: 'and', args: [TODO, not(RICH)] });
    expect(reasons([actor], { read: ALLOW, update: deep })).toEqual([`rules.${T}.update`]);
    expect(reasons([actor], { read: ALLOW, actions: { export: when(RICH) } })).toEqual([
      `rules.${T}.actions.export`,
    ]);
    // A condition over what the actor sees is covered as before.
    expect(reasons([actor], { read: when(TODO) })).toEqual([]);
  });

  it('is covered by an equal rule of one role, by the role itself, and by whoever sees the field', () => {
    const equal = roleOf(3, { [T]: { read: when(RICH), ...HIDDEN } });
    expect(reasons([actor, equal], { read: when(RICH) })).toEqual([]);
    expect(reasons([actor, equal], { read: when(eq(G, 'more')) })).toHaveLength(2);
    expect(reasons([actor, target({ read: when(RICH) })], { read: when(RICH) })).toEqual([]);
    expect(reasons([actor, roleOf(3, { [T]: { read: ALLOW } })], { read: when(RICH) })).toEqual([]);
  });

  it('through a link that is hidden from the actor it is covered only by the role itself', () => {
    const own = { fields: { [LINK]: 'hidden' as const } };
    const via: TypeRule = { read: { allow: true, via: [{ field: LINK }] }, ...own };
    const both = [roleOf(1, { [T]: { read: ALLOW, ...own } }), roleOf(3, { [T]: via })];
    const said = covers(both, roleOf(2, { [T]: via }));
    expect(said).toEqual({
      ok: false,
      reasons: [r(`rules.${T}.actions.export`), r(`rules.${T}.read`)],
    });
    expect(covers(both, both[1] as RoleDef)).toEqual({ ok: true });
  });

  it('counts what the store hides as well (`applied`), and asks for it only for a condition', () => {
    let asked = 0;
    const applied = (policy: AccessPolicy) => {
      asked += 1;
      const entry = policy.types[T];
      if (entry === undefined) return [];
      return [{ types: { [T]: { ...entry, hidden: [...entry.hidden, F] } } }];
    };
    expect(reasons([actor], { read: ALLOW }, { applied })).toEqual([]);
    expect(asked).toBe(0);
    expect(reasons([actor], { read: when(TODO) }, { applied })).toHaveLength(2);
    expect(asked).toBe(1);
  });

  it('nor may the write change such a field beneath a condition that stays', () => {
    const stays = target({ read: when(RICH) });
    const changed = { fields: new Set([G]), links: new Set<string>() };
    const both = [r(`rules.${T}.actions.export`), r(`rules.${T}.read`)];
    expect(coversChangedConditions([actor], stays, changed)).toEqual({ ok: false, reasons: both });
    const sees = roleOf(3, { [T]: { read: ALLOW } });
    expect(coversChangedConditions([sees], stays, changed)).toEqual({ ok: true });
    const other = { fields: new Set([F]), links: new Set<string>() };
    expect(coversChangedConditions([actor], target({ read: when(TODO) }), other)).toEqual({
      ok: true,
    });
  });
});
