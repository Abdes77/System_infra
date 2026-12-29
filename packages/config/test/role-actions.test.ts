// T12DS03a (docs/design/part-12.md 2.14; configuration.md §2.8): a role body may carry the named
// actions of a type rule (`TypeRule.actions`). The shape check accepts at most 20 keys of
// `NAMED_ACTION_PATTERN` that are not one of the four, each an access rule judged as the four are
// (`when` by `parseRoleCondition`, `via` against the rule's type); a patch keeps the map as one
// unit; `access.rules` governs a named action with a role variable or `via` as it governs the
// four; `roleVarsUsed` sees them; `rolesOf` passes them through, with the tag expansion. Pure.
import { NAMED_ACTIONS_MAX } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import {
  accessRuleUnits,
  applyPatch,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigObject,
  type ConfigStack,
  diffBody,
  effectiveConfig,
  isObjectPatch,
  parseConfigDoc,
  referencedIds,
  rolesOf,
  stackIssues,
} from '../src/index.ts';
import { roleVarsUsed } from '../src/server/index.ts';

const id = (n: number): string => `0190f12c-0007-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const DEAL = id(10);
const ACCOUNT = id(11);
const NAME = id(20);
const AMOUNT = id(21);
const UNIT = id(22);
const LINK = id(23);
const ACCOUNT_NAME = id(27);
const ROLE = id(30);

type Obj = Record<string, unknown>;
const recordType = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: `${key}s` }, storage: 'json' },
});
const field = (objectId: string, key: string, typeId: string, more: Obj): ConfigObject =>
  ({
    id: objectId,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: { en: key }, order: 1, ...more },
  }) as ConfigObject;
const role = (rules: Obj, extra: Obj = {}, objectId = ROLE): ConfigObject =>
  ({
    id: objectId,
    kind: 'role',
    key: 'clerk',
    rev: 1,
    body: { name: { en: 'Clerk' }, grants: {}, rules, ...extra },
  }) as ConfigObject;

const SCHEMA: ConfigObject[] = [
  recordType(DEAL, 'deal'),
  recordType(ACCOUNT, 'account'),
  field(NAME, 'name', DEAL, { type: 'text' }),
  field(AMOUNT, 'amount', DEAL, { type: 'number' }),
  field(UNIT, 'unit', DEAL, { type: 'orgUnit', orgUnitDefault: 'creator' }),
  field(LINK, 'account', DEAL, { type: 'reference', targetTypeId: ACCOUNT }),
  field(ACCOUNT_NAME, 'name', ACCOUNT, { type: 'text' }),
];
const doc = (objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 2, objects });
const stackOf = (objects: ConfigObject[]): ConfigStack => ({
  layers: [{ templateId: TEMPLATE, version: 1, doc: doc(objects) }],
  doc: doc([]),
});
const issuesOf = (objects: ConfigObject[]): string[] =>
  stackIssues(stackOf(objects)).map((i) => `${i.path} ${i.code}`);
function formatIssues(objects: ConfigObject[]): string[] {
  try {
    parseConfigDoc(doc(objects));
    return [];
  } catch (error) {
    if (!(error instanceof ConfigFormatError)) throw error;
    return error.issues.map((i) => `${i.path} ${i.code}`);
  }
}
const withActions = (actions: unknown, more: Obj = {}): ConfigObject[] => [
  ...SCHEMA,
  role({ [DEAL]: { read: { allow: true }, actions, ...more } }),
];
const shapeError = `objects.${ROLE} invalid_shape`;

const expr = (root: Obj) => ({ v: 1, root });
const byVar = (name: string) => expr({ op: 'in', left: { field: UNIT }, right: [{ var: name }] });
const byValue = expr({ op: 'eq', left: { field: NAME }, right: { value: 'x' } });

describe('the shape of a role body with named actions (§2.8)', () => {
  it('accepts an export rule, and a rule with a condition and link rules', () => {
    expect(formatIssues(withActions({ export: { allow: false } }))).toEqual([]);
    expect(issuesOf(withActions({ export: { allow: false } }))).toEqual([]);
    const full = {
      export: { allow: true, when: byValue },
      approve: { allow: true, when: byVar('user.orgUnits'), via: [{ field: LINK }] },
    };
    expect(formatIssues(withActions(full))).toEqual([]);
    expect(issuesOf(withActions(full))).toEqual([]);
  });

  it('refuses a key outside the pattern, as invalid_shape', () => {
    for (const key of ['Export', '1x', '_x', 'a-b', '', 'x'.repeat(41)]) {
      expect(formatIssues(withActions({ [key]: { allow: true } })), key).toEqual([shapeError]);
    }
    expect(formatIssues(withActions({ ['x'.repeat(40)]: { allow: true } }))).toEqual([]);
  });

  // Review of T12DS03a: the map itself is no rule, even when its keys are `allow` and `when`.
  it('accepts named actions called allow and when, and tag rules of those tags', () => {
    const actions = { allow: { allow: true }, when: { allow: false } };
    expect(formatIssues(withActions(actions))).toEqual([]);
    expect(issuesOf(withActions(actions))).toEqual([]);
    const tags = { allow: 'hidden', when: 'readonly' };
    expect(formatIssues(withActions({ export: { allow: false } }, { tags }))).toEqual([]);
    // A refused condition inside such an entry is still found.
    const bad = { when: { allow: true, when: byVar('user.teams') } };
    expect(formatIssues(withActions(bad))).toEqual([`objects.${ROLE} invalid_condition`]);
  });

  it('refuses a key of the four actions', () => {
    for (const key of ['read', 'create', 'update', 'delete']) {
      expect(formatIssues(withActions({ [key]: { allow: true } })), key).toEqual([shapeError]);
    }
  });

  it('accepts 20 keys and refuses 21', () => {
    const many = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`act_${i}`, { allow: false }]));
    expect(NAMED_ACTIONS_MAX).toBe(20);
    expect(formatIssues(withActions(many(20)))).toEqual([]);
    expect(formatIssues(withActions(many(21)))).toEqual([shapeError]);
  });

  it('refuses what is not a map of access rules', () => {
    for (const actions of [null, [], 'export', 1, { export: true }, { export: { allow: 'yes' } }]) {
      expect(formatIssues(withActions(actions)), JSON.stringify(actions)).toEqual([shapeError]);
    }
    expect(formatIssues(withActions({ export: { allow: true, extra: 1 } }))).toEqual([shapeError]);
    expect(formatIssues(withActions({ export: { allow: true, via: [] } }))).toEqual([shapeError]);
  });

  it('refuses a condition the role parser refuses', () => {
    const misplaced = expr({ op: 'eq', left: { field: UNIT }, right: { var: 'user.orgUnits' } });
    const unknown = byVar('user.teams');
    for (const when of [misplaced, unknown]) {
      expect(formatIssues(withActions({ export: { allow: true, when } }))).toEqual([
        `objects.${ROLE} invalid_condition`,
      ]);
    }
  });

  it('checks the condition against the type, as for the four', () => {
    const when = byVar('user.orgUnits');
    const wrong = expr({ op: 'in', left: { field: AMOUNT }, right: [{ var: 'user.orgUnits' }] });
    expect(issuesOf(withActions({ export: { allow: true, when } }))).toEqual([]);
    expect(issuesOf(withActions({ export: { allow: true, when: wrong } }))).toEqual([
      `objects.${ROLE} invalid_condition`,
    ]);
  });

  it('checks `via` against the rule type: a field of another type or a text field is refused', () => {
    const other = field(id(29), 'owner', ACCOUNT, { type: 'reference', targetTypeId: DEAL });
    const objects = (via: unknown) => [...withActions({ export: { allow: true, via } }), other];
    expect(issuesOf(objects([{ field: LINK }]))).toEqual([]);
    expect(issuesOf(objects([{ field: NAME }]))).toEqual([`objects.${ROLE} invalid_condition`]);
    // A field that is not a field of the rule's type at all.
    expect(issuesOf(objects([{ field: id(29) }]))).toEqual([`objects.${ROLE} missing_ref`]);
  });

  it('lists the `via` field of a named action as a reference of the role', () => {
    const objects = withActions({ export: { allow: true, via: [{ field: LINK }] } });
    expect(referencedIds(objects[objects.length - 1] as ConfigObject)).toContain(LINK);
  });
});

describe('named actions in a patch (one unit, §2.8)', () => {
  const from = {
    name: { en: 'Clerk' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true } } },
  };
  const mine = {
    ...from,
    rules: { [DEAL]: { read: { allow: true }, actions: { export: { allow: false } } } },
  };

  it('round trips through diffBody and applyPatch and keeps the map', () => {
    const patch = diffBody('role', from as never, mine as never);
    expect(patch).toEqual({ set: { [`/rules/${DEAL}/actions`]: { export: { allow: false } } } });
    expect(applyPatch('role', from as never, patch as never).body).toEqual(mine);
    // Changed again, the map is replaced whole.
    const next = {
      ...from,
      rules: { [DEAL]: { read: { allow: true }, actions: { approve: { allow: true } } } },
    };
    expect(diffBody('role', mine as never, next as never)).toEqual({
      set: { [`/rules/${DEAL}/actions`]: { approve: { allow: true } } },
    });
    expect(diffBody('role', mine as never, from as never)).toEqual({
      unset: [`/rules/${DEAL}/actions`],
    });
  });

  it('the path is strict: the map only, never a single key', () => {
    const map = { export: { allow: false } };
    expect(isObjectPatch('role', { set: { [`/rules/${DEAL}/actions`]: map } })).toBe(true);
    expect(isObjectPatch('role', { set: { [`/rules/${DEAL}/actions/export`]: map.export } })).toBe(
      false,
    );
    expect(isObjectPatch('role', { set: { '/rules/not-an-id/actions': map } })).toBe(false);
  });
});

describe('access.rules governs a named action (accessRuleUnits, design 4.1)', () => {
  it('lists a named action with a role variable or via as actions.<key>; others not', () => {
    const body = {
      name: { en: 'r' },
      grants: {},
      rules: {
        [DEAL]: {
          read: { allow: true },
          actions: {
            export: { allow: false },
            plain: { allow: true, when: byValue },
            personal: { allow: true, when: byVar('user.groups') },
            linked: { allow: true, via: [{ field: LINK }] },
          },
        },
      },
    };
    expect(accessRuleUnits('role', body)).toEqual({
      rules: [
        [DEAL, 'actions.linked', { allow: true, via: [{ field: LINK }] }],
        [DEAL, 'actions.personal', { allow: true, when: byVar('user.groups') }],
      ],
    });
  });

  it('a malformed actions member is read without throwing', () => {
    for (const actions of [null, [], 'x', 3]) {
      const body = { rules: { [DEAL]: { actions } } };
      expect(accessRuleUnits('role', body)).toEqual({ rules: [] });
    }
  });
});

describe('roleVarsUsed sees named actions', () => {
  const stack = (rule: Obj): ConfigStack =>
    ({
      layers: [],
      doc: { schemaVersion: 2, objects: [...SCHEMA, role({ [DEAL]: rule })] },
    }) as never;

  it('is true for an allowing named action with a role variable', () => {
    const rule = {
      read: { allow: true },
      actions: { export: { allow: true, when: byVar('user.groups') } },
    };
    expect(roleVarsUsed(stack(rule))).toBe(true);
  });

  it('is false for a named action without one, and one that denies', () => {
    expect(roleVarsUsed(stack({ actions: { export: { allow: true, when: byValue } } }))).toBe(
      false,
    );
    expect(
      roleVarsUsed(stack({ actions: { export: { allow: false, when: byVar('user.groups') } } })),
    ).toBe(false);
  });
});

describe('rolesOf passes the named actions through', () => {
  it('keeps actions in the RoleDef, with and without tag rules expanded', () => {
    const actions = { export: { allow: false } };
    const plain = effectiveConfig(stackOf(withActions(actions)));
    expect(rolesOf(plain, [ROLE])[0]?.rules[DEAL]?.actions).toEqual(actions);
    const tagged = effectiveConfig(
      stackOf([
        ...SCHEMA.filter((o) => o.id !== NAME),
        field(NAME, 'name', DEAL, { type: 'text', tags: ['secret'] }),
        role({ [DEAL]: { read: { allow: true }, actions } }, { tagRules: { secret: 'hidden' } }),
      ]),
    );
    const [def] = rolesOf(tagged, [ROLE]);
    expect(def?.tagRules).toBeUndefined();
    expect(def?.rules[DEAL]?.fields).toEqual({ [NAME]: 'hidden' });
    expect(def?.rules[DEAL]?.actions).toEqual(actions);
  });
});
