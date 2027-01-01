// T12CS06 (design part 12, 2.6, 2.7, 2.9, 4.1; configuration.md §2.3, §2.8, §4.2, §5.8): the
// configuration accepts role conditions with role variables (checked by `parseRoleCondition`),
// link rules (`via`) through a `reference` or `multiReference` field of the rule's own type with a
// live target, and `orgUnit` fields with `orgUnitDefault: 'creator'`; a broken one is refused as a
// broken condition is. `resolveConfig` never tells the browser a user's attributes nor a link
// rule's condition: such an action is opaque. Templates and upgrades carry the new members
// unchanged, the roles of `accessRuleUnits` are what `access.rules` governs, `accessTagUnits` is what
// `access.tags` governs (TUI02S05), and every fixture and
// the CRM template resolve exactly as before.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildAccessPolicy } from '@erp/permissions';
import type { AccessRule } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import { conditionFields } from '../src/format/refs.ts';
import {
  accessRuleUnits,
  accessTagUnits,
  applyPatch,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigLayer,
  type ConfigObject,
  type ConfigStack,
  diffBody,
  effectiveConfig,
  isObjectPatch,
  type ObjectPatch,
  parseConfigDoc,
  planUpgrade,
  type ResolvedAccess,
  referencedIds,
  resolveConfig,
  rolesOf,
  stackIssues,
  toSchemaView,
} from '../src/index.ts';

const id = (n: number): string => `0190f12c-0006-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const DEAL = id(10);
const ACCOUNT = id(11);
const GONE = id(12);
const NAME = id(20);
const AMOUNT = id(21);
const UNIT = id(22);
const LINK = id(23);
const LINKS = id(24);
const GHOST = id(25);
const PARENT = id(26);
const ACCOUNT_NAME = id(27);
const MISSING = id(28);
const ROLE = id(30);
const ROLE_PLAIN = id(31);
const ROLE_LINK = id(32);
const ROLE_ALL = id(33);
const USER = id(90);
const UNIT_A = id(91);
const UNIT_B = id(92);

const VARIABLES = [
  'user.orgUnits',
  'user.orgUnitsBelow',
  'user.groups',
  'user.colleagues',
  'user.primaryOrgUnit',
  'user.portalRecord',
] as const;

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
const role = (objectId: string, key: string, rules: Obj): ConfigObject =>
  ({
    id: objectId,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as ConfigObject;

/** Two record types: deals point at accounts through a reference and a multi-reference. */
const SCHEMA: ConfigObject[] = [
  recordType(DEAL, 'deal'),
  recordType(ACCOUNT, 'account'),
  field(NAME, 'name', DEAL, { type: 'text' }),
  field(AMOUNT, 'amount', DEAL, { type: 'number' }),
  field(UNIT, 'unit', DEAL, { type: 'orgUnit', orgUnitDefault: 'creator' }),
  field(LINK, 'account', DEAL, { type: 'reference', targetTypeId: ACCOUNT }),
  field(LINKS, 'accounts', DEAL, { type: 'multiReference', targetTypeId: ACCOUNT }),
  field(ACCOUNT_NAME, 'name', ACCOUNT, { type: 'text' }),
  field(PARENT, 'parent', ACCOUNT, { type: 'reference', targetTypeId: ACCOUNT }),
];

const doc = (objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 2, objects });
const stackOf = (objects: ConfigObject[]): ConfigStack => ({
  layers: [{ templateId: TEMPLATE, version: 1, doc: doc(objects) }],
  doc: doc([]),
});
const issuesOf = (objects: ConfigObject[]): string[] =>
  stackIssues(stackOf(objects)).map((i) => `${i.path} ${i.code}`);
/** The issues `parseConfigDoc` gives for the document, as `path code`; [] when it parses. */
function formatIssues(objects: ConfigObject[]): string[] {
  try {
    parseConfigDoc(doc(objects));
    return [];
  } catch (error) {
    if (!(error instanceof ConfigFormatError)) throw error;
    return error.issues.map((i) => `${i.path} ${i.code}`);
  }
}

const expr = (root: Obj) => ({ v: 1, root });
const inVar = (left: Obj, name: string) => expr({ op: 'in', left, right: [{ var: name }] });
/** Where each variable stands in a condition the type accepts. */
function conditionWith(name: (typeof VARIABLES)[number]): Obj {
  if (name === 'user.primaryOrgUnit') {
    return expr({ op: 'eq', left: { field: UNIT }, right: { var: name } });
  }
  if (name === 'user.portalRecord') {
    return expr({ op: 'eq', left: { field: 'id' }, right: { var: name } });
  }
  if (name === 'user.colleagues') return inVar({ field: 'ownerId' }, name);
  return inVar({ field: UNIT }, name);
}
const readRule = (rule: Obj): Obj => ({ [DEAL]: { read: { allow: true, ...rule } } });

describe('role variables in a role condition (§2.8; design 2.7)', () => {
  it.each(VARIABLES)('accepts %s where it may stand', (name) => {
    const objects = [...SCHEMA, role(ROLE, 'scoped', readRule({ when: conditionWith(name) }))];
    expect(formatIssues(objects)).toEqual([]);
    expect(issuesOf(objects)).toEqual([]);
  });

  it('refuses a misplaced and an unknown variable as invalid_condition', () => {
    const misplaced = expr({ op: 'eq', left: { field: UNIT }, right: { var: 'user.orgUnits' } });
    const leftOfIn = inVar({ var: 'user.groups' }, 'user.orgUnits');
    const inHasAny = expr({
      op: 'hasAny',
      left: { field: LINKS },
      right: [{ var: 'user.orgUnits' }],
    });
    const unknown = inVar({ field: UNIT }, 'user.teams');
    for (const when of [misplaced, leftOfIn, inHasAny, unknown]) {
      const objects = [...SCHEMA, role(ROLE, 'scoped', readRule({ when }))];
      expect(formatIssues(objects), JSON.stringify(when)).toEqual([
        `objects.${ROLE} invalid_condition`,
      ]);
    }
  });

  it('checks the condition against the type with the variables replaced', () => {
    // A number field compared with unit ids: the type refuses it.
    const objects = [
      ...SCHEMA,
      role(ROLE, 'scoped', readRule({ when: inVar({ field: AMOUNT }, 'user.orgUnits') })),
    ];
    expect(formatIssues(objects)).toEqual([]);
    expect(issuesOf(objects)).toEqual([`objects.${ROLE} invalid_condition`]);
  });

  it('keeps refusing what parseExpr refuses', () => {
    const when = expr({ op: 'like', left: { field: NAME }, right: { value: 'x' } });
    const objects = [...SCHEMA, role(ROLE, 'scoped', readRule({ when }))];
    expect(formatIssues(objects)).toEqual([`objects.${ROLE} invalid_condition`]);
  });
});

describe('link rules (§2.8; design 2.9)', () => {
  const linked = (via: unknown, more: Obj = {}) => [
    ...SCHEMA,
    role(ROLE, 'linked', readRule({ via, ...more })),
  ];

  it('accepts a reference and a multi-reference field of the type with a live target', () => {
    expect(formatIssues(linked([{ field: LINK }]))).toEqual([]);
    expect(issuesOf(linked([{ field: LINK }]))).toEqual([]);
    expect(issuesOf(linked([{ field: LINKS }]))).toEqual([]);
    expect(issuesOf(linked([{ field: LINK }, { field: LINKS }]))).toEqual([]);
    const withWhen = linked([{ field: LINK }], { when: conditionWith('user.orgUnits') });
    expect(issuesOf(withWhen)).toEqual([]);
  });

  it('lists each link field as a reference of the role', () => {
    const [roleObject] = linked([{ field: LINKS }]).slice(-1);
    expect(referencedIds(roleObject as ConfigObject)).toContain(LINKS);
  });

  it('refuses a text field as invalid_condition', () => {
    expect(issuesOf(linked([{ field: NAME }]))).toEqual([`objects.${ROLE} invalid_condition`]);
    expect(issuesOf(linked([{ field: UNIT }]))).toEqual([`objects.${ROLE} invalid_condition`]);
  });

  it('refuses a field of another type and a missing field as missing_ref', () => {
    expect(issuesOf(linked([{ field: PARENT }]))).toEqual([`objects.${ROLE} missing_ref`]);
    expect(issuesOf(linked([{ field: MISSING }]))).toEqual([`objects.${ROLE} missing_ref`]);
  });

  it('refuses a field whose target is not live', () => {
    const objects = [
      ...linked([{ field: GHOST }]),
      field(GHOST, 'ghost', DEAL, { type: 'reference', targetTypeId: GONE }),
    ];
    expect(issuesOf(objects)).toEqual([
      `objects.${GHOST} invalid_target`,
      `objects.${ROLE} invalid_condition`,
    ]);
  });

  it('accepts what an entry asks of the linked record: read or update (chain F repair F3)', () => {
    for (const action of ['read', 'update']) {
      expect(formatIssues(linked([{ field: LINK, action }]))).toEqual([]);
      expect(issuesOf(linked([{ field: LINK, action }]))).toEqual([]);
      expect(issuesOf(linked([{ field: LINKS, action }, { field: LINK }]))).toEqual([]);
    }
    // The link field is still a reference of the role, and still judged as a link field.
    const [roleObject] = linked([{ field: LINKS, action: 'update' }]).slice(-1);
    expect(referencedIds(roleObject as ConfigObject)).toContain(LINKS);
    expect(issuesOf(linked([{ field: NAME, action: 'update' }]))).toEqual([
      `objects.${ROLE} invalid_condition`,
    ]);
    expect(issuesOf(linked([{ field: MISSING, action: 'update' }]))).toEqual([
      `objects.${ROLE} missing_ref`,
    ]);
  });

  it('refuses any other action, and any other member, as invalid_shape', () => {
    for (const entry of [
      { field: LINK, action: 'delete' },
      { field: LINK, action: 'create' },
      { field: LINK, action: 'export' },
      { field: LINK, action: 'Update' },
      { field: LINK, action: '' },
      { field: LINK, action: null },
      { field: LINK, action: 1 },
      { field: LINK, action: ['update'] },
      { field: LINK, action: 'update', actions: 'read' },
      { action: 'update' },
    ]) {
      expect(formatIssues(linked([entry])), JSON.stringify(entry)).toEqual([
        `objects.${ROLE} invalid_shape`,
      ]);
    }
  });

  it('refuses 21 entries, none, an entry with `when` and the object form as invalid_shape', () => {
    const many = Array.from({ length: 21 }, () => ({ field: LINK }));
    expect(formatIssues(linked(many.slice(0, 20)))).toEqual([]);
    for (const via of [
      many,
      [],
      [{ field: LINK, when: conditionWith('user.orgUnits') }],
      { field: LINK },
      [{ field: 'not-an-id' }],
    ]) {
      expect(formatIssues(linked(via)), JSON.stringify(via).slice(0, 80)).toEqual([
        `objects.${ROLE} invalid_shape`,
      ]);
    }
  });
});

describe('the field type orgUnit and its option orgUnitDefault (§2.3; design 2.6)', () => {
  it('accepts orgUnitDefault on an orgUnit field and hands it to the schema', () => {
    expect(issuesOf(SCHEMA)).toEqual([]);
    const schema = toSchemaView(effectiveConfig(stackOf(SCHEMA)));
    const unit = schema.types.find((t) => t.id === DEAL)?.fields.find((f) => f.id === UNIT);
    expect(unit).toEqual({ id: UNIT, key: 'unit', type: 'orgUnit', orgUnitDefault: 'creator' });
  });

  it('refuses it on a text field as invalid_setting, and any other value as invalid_shape', () => {
    const text = field(id(40), 'code', DEAL, { type: 'text', orgUnitDefault: 'creator' });
    expect(issuesOf([...SCHEMA, text])).toEqual([`objects.${id(40)} invalid_setting`]);
    const other = field(id(41), 'home', DEAL, { type: 'orgUnit', orgUnitDefault: 'owner' });
    expect(formatIssues([...SCHEMA, other])).toEqual([`objects.${id(41)} invalid_shape`]);
  });
});

describe('what the browser sees (§5.8)', () => {
  const plainWhen = expr({ op: 'eq', left: { field: NAME }, right: { value: 'open' } });
  const objects = [
    ...SCHEMA,
    role(ROLE, 'scoped', readRule({ when: conditionWith('user.orgUnitsBelow') })),
    role(ROLE_LINK, 'linked', readRule({ via: [{ field: LINK }] })),
    role(ROLE_PLAIN, 'plain', readRule({ when: plainWhen })),
    role(ROLE_ALL, 'all', {
      [DEAL]: {
        read: { allow: true },
        update: { allow: true, when: conditionWith('user.primaryOrgUnit') },
      },
    }),
  ];
  const input = { ...stackOf(objects), features: [] };
  const access = (roles: string[], user: Obj = { id: USER }) =>
    resolveConfig(input, roles, user as { id: string }).recordTypes.find((t) => t.id === DEAL)
      ?.access;
  const OPAQUE: ResolvedAccess = { allow: true, opaque: true };

  it('is opaque for a role with a role variable and for a link rule', () => {
    expect(issuesOf(objects)).toEqual([]);
    expect(access([ROLE])?.read).toEqual(OPAQUE);
    expect(access([ROLE_LINK])?.read).toEqual(OPAQUE);
    expect(access([ROLE, ROLE_PLAIN])?.read).toEqual(OPAQUE);
    expect(access([ROLE_LINK, ROLE_PLAIN])?.read).toEqual(OPAQUE);
    expect(access([ROLE_ALL])?.update).toEqual(OPAQUE);
  });

  it("gives today's answer for other roles", () => {
    expect(access([ROLE_PLAIN])?.read).toEqual({ allow: true, when: plainWhen });
    expect(access([ROLE_PLAIN])?.update).toEqual({ allow: false });
    // An unconditional role absorbs the others: allowed, nothing to hide.
    expect(access([ROLE_ALL])?.read).toEqual({ allow: true });
    expect(access([ROLE_ALL, ROLE, ROLE_LINK])?.read).toEqual({ allow: true });
  });

  it('holds no attribute and no condition of a link rule, whatever the user carries', () => {
    const user = {
      id: USER,
      orgUnits: [UNIT_A],
      orgUnitsBelow: [UNIT_A, UNIT_B],
      groups: [UNIT_B],
      colleagues: [USER],
      primaryOrgUnit: UNIT_A,
    };
    const all = [ROLE, ROLE_LINK, ROLE_PLAIN, ROLE_ALL];
    for (const roles of [[ROLE], [ROLE_LINK], [ROLE_ALL], all]) {
      const withAttributes = resolveConfig(input, roles, user);
      expect(withAttributes).toEqual(resolveConfig(input, roles, { id: USER }));
      const text = JSON.stringify(withAttributes);
      expect(text).not.toContain(UNIT_A);
      expect(text).not.toContain(UNIT_B);
      expect(text).not.toContain('"args":[]');
    }
  });
});

describe('templates and upgrades carry the new members unchanged', () => {
  const linkRole = role(ROLE, 'agent', {
    [DEAL]: {
      read: { allow: true, when: conditionWith('user.colleagues'), via: [{ field: LINKS }] },
      update: { allow: true, when: conditionWith('user.primaryOrgUnit') },
    },
  });
  const v1: ConfigLayer = {
    templateId: TEMPLATE,
    version: 1,
    doc: doc(SCHEMA.filter((o) => o.id !== UNIT)),
  };
  const v2: ConfigLayer = { templateId: TEMPLATE, version: 2, doc: doc([...SCHEMA, linkRole]) };
  const bodyOf = (stack: ConfigStack, objectId: string) =>
    effectiveConfig(stack).objects.find((o) => o.id === objectId)?.body;

  it('upgrades a tenant document to a version with a link rule and an orgUnit field', () => {
    // The tenant has its own role and field on v1; the upgrade brings the template's new objects.
    const own = role(id(50), 'x_own', readRule({ via: [{ field: LINK }] }));
    const ownField = field(id(51), 'x_branch', DEAL, {
      type: 'orgUnit',
      orgUnitDefault: 'creator',
    });
    const tenant = doc([own, ownField]);
    expect(stackIssues({ layers: [v1], doc: tenant })).toEqual([]);
    const plan = planUpgrade({ layers: [v1], doc: tenant }, v2);
    expect(plan.issues).toEqual([]);
    const after: ConfigStack = { layers: [v2], doc: plan.doc };
    expect(stackIssues(after)).toEqual([]);
    expect(bodyOf(after, ROLE)).toEqual(linkRole.body);
    expect(bodyOf(after, UNIT)).toEqual((SCHEMA.find((o) => o.id === UNIT) as Obj).body);
    expect(bodyOf(after, id(50))).toEqual(own.body);
    expect(bodyOf(after, id(51))).toEqual(ownField.body);
  });

  it('merges a tenant patch of such a role with the template change, members unchanged', () => {
    // v2 → v3: the template changes the role's update rule; the tenant renamed the role.
    const v3Role = role(ROLE, 'agent', {
      [DEAL]: {
        ...((linkRole.body as { rules: Obj }).rules[DEAL] as Obj),
        delete: { allow: true },
      },
    });
    const v3: ConfigLayer = { templateId: TEMPLATE, version: 3, doc: doc([...SCHEMA, v3Role]) };
    const renamed = { ...(linkRole.body as Obj), name: { en: 'Field agent' } };
    const patch = diffBody('role', linkRole.body as never, renamed as never) as ObjectPatch;
    expect(isObjectPatch('role', patch)).toBe(true);
    const tenant = {
      schemaVersion: 2,
      objects: [
        { id: ROLE, kind: 'role', key: 'agent', rev: 1, base: { layer: TEMPLATE, rev: 1 }, patch },
      ],
    } as unknown as ConfigDoc;
    expect(stackIssues({ layers: [v2], doc: tenant })).toEqual([]);
    const plan = planUpgrade({ layers: [v2], doc: tenant }, v3);
    expect(plan.issues).toEqual([]);
    const after: ConfigStack = { layers: [v3], doc: plan.doc };
    expect(stackIssues(after)).toEqual([]);
    expect(bodyOf(after, ROLE)).toEqual({ ...(v3Role.body as Obj), name: { en: 'Field agent' } });
  });

  it('diffs and patches the members unit by unit, and a field patch may set orgUnitDefault', () => {
    const before = { name: { en: 'agent' }, grants: {}, rules: {} };
    const p = diffBody('role', before as never, linkRole.body as never) as ObjectPatch;
    expect(applyPatch('role', before as never, p).body).toEqual(linkRole.body);
    const unitBody = (SCHEMA.find((o) => o.id === UNIT) as { body: Obj }).body;
    const { orgUnitDefault: _d, ...withoutDefault } = unitBody;
    const fp = diffBody('field', withoutDefault as never, unitBody as never) as ObjectPatch;
    expect(fp).toEqual({ set: { '/orgUnitDefault': 'creator' } });
    expect(isObjectPatch('field', fp)).toBe(true);
    expect(applyPatch('field', withoutDefault as never, fp).body).toEqual(unitBody);
  });
});

describe('what access.rules governs (accessRuleUnits, design 4.1)', () => {
  it('lists the rules with a role variable or via, and the orgUnit type and its option', () => {
    const body = {
      name: { en: 'r' },
      grants: {},
      rules: {
        [DEAL]: {
          read: { allow: true, via: [{ field: LINK }] },
          create: { allow: true },
          update: { allow: true, when: conditionWith('user.groups') },
          delete: { allow: true, when: expr({ op: 'empty', arg: { field: NAME } }) },
        },
      },
    };
    expect(accessRuleUnits('role', body)).toEqual({
      rules: [
        [DEAL, 'read', { allow: true, via: [{ field: LINK }] }],
        [DEAL, 'update', { allow: true, when: conditionWith('user.groups') }],
      ],
    });
    expect(accessRuleUnits('role', { ...body, rules: {} })).toEqual({ rules: [] });
    expect(accessRuleUnits('field', { type: 'orgUnit', orgUnitDefault: 'creator' })).toEqual({
      type: 'orgUnit',
      orgUnitDefault: 'creator',
    });
    expect(accessRuleUnits('field', { type: 'text' })).toEqual({});
    expect(accessRuleUnits('page', { root: {} })).toEqual({});
    expect(accessRuleUnits('role', undefined)).toEqual({ rules: [] });
  });

  // T12DS03a (design part 12, 2.14): a named action is governed as the four, as `actions.<key>`.
  it('lists a named action with a role variable or via as actions.<key>, a plain one not', () => {
    const body = {
      name: { en: 'r' },
      grants: {},
      rules: {
        [DEAL]: {
          read: { allow: true },
          actions: {
            export: { allow: false },
            approve: { allow: true, when: conditionWith('user.orgUnits') },
            linked: { allow: true, via: [{ field: LINK }] },
          },
        },
      },
    };
    expect(accessRuleUnits('role', body)).toEqual({
      rules: [
        [DEAL, 'actions.approve', { allow: true, when: conditionWith('user.orgUnits') }],
        [DEAL, 'actions.linked', { allow: true, via: [{ field: LINK }] }],
      ],
    });
    // Without the personal part the body needs no key; with it, the unit is what a gate compares.
    const plain = { ...body, rules: { [DEAL]: { actions: { export: { allow: false } } } } };
    expect(accessRuleUnits('role', plain)).toEqual({ rules: [] });
  });
});

// TUI02S05 (design part 12, 2.12, 4.1)
describe('what access.tags governs (accessTagUnits, design 4.1)', () => {
  const read = { allow: true };
  const roleBody = (more: Obj) => ({ name: { en: 'r' }, grants: {}, rules: {}, ...more });

  it('gives the tags of a field, their order without meaning', () => {
    const text = { typeId: DEAL, type: 'text', name: { en: 'f' }, order: 1 };
    expect(accessTagUnits('field', text)).toEqual({});
    const tags = ['secret', 'financial'];
    expect(accessTagUnits('field', { ...text, tags })).toEqual({ tags: ['financial', 'secret'] });
    expect(accessTagUnits('field', { ...text, tags: ['financial', 'secret'] })).toEqual(
      accessTagUnits('field', { ...text, tags }),
    );
    // The body itself is left as it is.
    expect(tags).toEqual(['secret', 'financial']);
  });

  it('gives the tag rules of a role and of its type rules, the types sorted, and nothing else', () => {
    const body = roleBody({
      rules: {
        [ACCOUNT]: { read, tags: { secret: 'readonly' } },
        [GONE]: { read, fields: { [NAME]: 'hidden' } },
        [DEAL]: { read, tags: { financial: 'hidden' } },
      },
      tagRules: { personal: 'hidden' },
    });
    expect(accessTagUnits('role', body)).toEqual({
      tagRules: { personal: 'hidden' },
      types: [
        [DEAL, { financial: 'hidden' }],
        [ACCOUNT, { secret: 'readonly' }],
      ],
    });
    expect(accessTagUnits('role', roleBody({ rules: { [DEAL]: { read } } }))).toEqual({
      types: [],
    });
  });

  it('takes an empty list or map as none, and gives a value of another shape as it is', () => {
    expect(accessTagUnits('field', { tags: [] })).toEqual({});
    expect(
      accessTagUnits('role', roleBody({ tagRules: {}, rules: { [DEAL]: { read, tags: {} } } })),
    ).toEqual({ types: [] });
    expect(accessTagUnits('field', { tags: 'secret' })).toEqual({ tags: 'secret' });
    expect(accessTagUnits('role', roleBody({ tagRules: ['secret'] }))).toEqual({
      tagRules: ['secret'],
      types: [],
    });
  });

  it('is empty for no body and for every other kind', () => {
    expect(accessTagUnits('field', undefined)).toEqual({});
    expect(accessTagUnits('role', undefined)).toEqual({ types: [] });
    expect(accessTagUnits('role', { rules: [], tagRules: null })).toEqual({
      tagRules: null,
      types: [],
    });
    expect(accessTagUnits('page', { tags: ['secret'], tagRules: { secret: 'hidden' } })).toEqual(
      {},
    );
  });
});

// ---------- every fixture and the CRM template resolve exactly as before ----------

const FIXTURES = join(import.meta.dirname, '..', 'fixtures');

/** Every fixture of `fixtures/v1` and `fixtures/v2` as a stack, as `fixtures.test.ts` opens it. */
function fixtureStacks(): [string, ConfigStack][] {
  const out: [string, ConfigStack][] = [];
  for (const folder of ['v1', 'v2']) {
    const load = (n: string) =>
      JSON.parse(
        readFileSync(join(FIXTURES, folder, n.endsWith('.json') ? n : `${n}.json`), 'utf8'),
      );
    const files = readdirSync(join(FIXTURES, folder))
      .filter((f) => f.endsWith('.json'))
      .sort();
    for (const file of files) {
      const f = load(file);
      const template = f.templateId !== undefined;
      const layers = (template ? [file] : (f.on as string[])).map((n) => {
        const l = load(n);
        return { templateId: l.templateId, version: l.version, doc: l.doc };
      });
      out.push([
        `${folder}/${file}`,
        { layers, doc: template ? { schemaVersion: 1, objects: [] } : f.doc },
      ]);
    }
  }
  return out;
}
const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const CRM_STACK: ConfigStack = {
  layers: [{ templateId: crm.id, version: 1, doc: crm.doc }],
  doc: { schemaVersion: 1, objects: [] },
};
/** No role, each role alone, every role together. */
function roleSets(stack: ConfigStack): string[][] {
  const roles = effectiveConfig(stack)
    .objects.filter((o) => o.kind === 'role')
    .map((o) => o.id);
  return [[], ...roles.map((r) => [r]), roles];
}

/**
 * The sha256 of `JSON.stringify` of the results of `roleSets` for each fixture, for the user
 * `0190f12c-0000-7000-8000-0000000000aa` and no feature, computed by the code before T12CS06.
 * TS10AS15 (configuration.md §5.9) changed only the pages of the results for role sets that may
 * not read a field a page names: those pages lost the parts naming it, and every other part of
 * every result (record types, access, roles, grants, navigation, pages naming no hidden field) is
 * as T12CS06 left it, compared case by case with the code before TS10AS15 (step report).
 * What the hashes pin (TS10AS18): the results of today, so that a later change of `resolveConfig`
 * that alters any of them shows. 20 of the 22 were computed again by the code of TS10AS15 itself,
 * so for the pages they prove nothing about the rule of §5.9: that a hidden field is named nowhere
 * is proven by `packages/permissions/test/matrix/part-ts10a-pages.test.ts`, by
 * `resolve-preview.test.ts` and, through the API, by
 * `packages/server/test/isolation/config-resolved-pages.test.ts`.
 * TUI10S06a (configuration.md §5.9) computed 21 of the 23 again with its own code: the results for
 * role sets that may read no column of a list lost that list, which stood there with
 * `columns: []`, and nothing else, compared case by case with the code before it (step report).
 */
const BEFORE: Record<string, string> = {
  'v1/crm-template-v1.json': 'ef649d0e013ecd59d18478965c94225c9c903bbd9274be20ad289d691c4c00c4',
  'v1/crm-template-v2.json': '55055ea71a75bec344c8149fd292a1df6113d38edc704fae62b67fc35324a875',
  'v1/nested-nav-template.json': '6371911dd2cc7ecec98cea1cd84cd8e649729c845ac2415b03ddff60c105b6f6',
  'v1/tabs-page-template.json': '0d84596492de054e7f3fee2a597397eef32226db4e7eec8c2aefe8b0c65c896b',
  'v1/tenant-added-field.json': 'bdf5bcbfb5dc87cf285d5493f1332a0e02ef61fba4cc529e04fb2e334fe0c554',
  'v1/tenant-customized-on-v2.json':
    '4e989b526647357b43ddce07c0e3c92280fe4ba0e1c7d83f81edada91f09ce87',
  'v1/tenant-customized.json': '76dc2d04dfcb627b7161fd95486213aa0318e77990afe86a5512ac3bba273b23',
  'v1/tenant-drawer.json': '6ce7dca60afcbd8b5ff192ed52c402c1db5e6e639f6eff7c69bd5beb2b034830',
  'v1/tenant-empty.json': 'ef649d0e013ecd59d18478965c94225c9c903bbd9274be20ad289d691c4c00c4',
  'v1/tenant-overridden-page.json':
    '3fab4f91ccae8e13ecefd0e567efc309e5c5fbac60f37c4bf531a29038b1ac8a',
  'v1/tenant-removed-nav.json': '6d730aeeed4947b139854493cce276be6e5613494ebbfe3bc8c8fc02a75e5b5b',
  'v2/apps-template-v1.json': '2c1301b0600e87a2944d6dd03550d19767f9fc22782fbd42af632ef0fa7e6053',
  'v2/apps-template-v2.json': '4356521f809451641116c4bed339f0cd63d5330c078d57af7d2c16642202e9ef',
  'v2/tenant-block-roles.json': '003184cf7715050ef89cd4aa6d3b5d9dcd8d81361e5c0e630ef12d25d132b778',
  'v2/tenant-empty.json': '2c1301b0600e87a2944d6dd03550d19767f9fc22782fbd42af632ef0fa7e6053',
  'v2/tenant-legacy-override.json':
    'c9f1b8b8ce7613a7af5d64e86062bc3b67a0fed994268a1a5d454f4a347e654d',
  'v2/tenant-many-roles.json': 'bdf20990bed33741ac97268324da719bb772a44ee853038a2add316148f88e7d',
  'v2/tenant-page-patch.json': '7de5e263660fb560df329bdac20221406da2660e922012178dc830a0bd9981bc',
  'v2/tenant-patches-all-kinds.json':
    '8894b60a880e7537c84ab792193e3dfd84f2ee3294f0d26b755072dd91c74664',
  'v2/tenant-theme-modal.json': '09b72375f8cb10b3be00433f0bf60dc17fa5bab6d903c4b72a72e1df0ddce316',
  'v2/tenant-workflows.json': '4356521f809451641116c4bed339f0cd63d5330c078d57af7d2c16642202e9ef',
  // Part 9: views only, and no feature is on, so it resolves as its template.
  'v2/tenant-views.json': '4356521f809451641116c4bed339f0cd63d5330c078d57af7d2c16642202e9ef',
  // The same for data sources (T09FS01).
  'v2/tenant-data-sources.json': '4356521f809451641116c4bed339f0cd63d5330c078d57af7d2c16642202e9ef',
};
const BEFORE_USER = '0190f12c-0000-7000-8000-0000000000aa';
/** The role `sales` and the record type `quote_line` of the CRM template. */
const CRM_SALES = '0190f200-0000-7000-8000-000000002002';
const CRM_QUOTE_LINE = '0190f200-0000-7000-8000-000000000107';

/** §5.8 as it read before T12CS06: opaque only for a condition that reads a hidden field. */
function accessBefore(rule: AccessRule, hidden: ReadonlySet<string>): ResolvedAccess {
  if (!rule.allow) return { allow: false };
  if (rule.when === undefined) return { allow: true };
  if (conditionFields(rule.when).some((f) => hidden.has(f))) return { allow: true, opaque: true };
  return { allow: true, when: rule.when };
}

describe('every fixture and the CRM template resolve exactly as before', () => {
  const stacks = fixtureStacks();

  it('covers every fixture', () => {
    expect(stacks.map(([name]) => name).sort()).toEqual(Object.keys(BEFORE).sort());
  });

  it.each(stacks)('%s gives the results it gave before', (name, stack) => {
    const results = roleSets(stack).map((roles) =>
      resolveConfig({ ...stack, features: [] }, roles, { id: BEFORE_USER }),
    );
    const hash = createHash('sha256').update(JSON.stringify(results)).digest('hex');
    expect(hash).toBe(BEFORE[name]);
  });

  it.each([...stacks, ['crm template', CRM_STACK] as [string, ConfigStack]])(
    '%s: every action reads as the rule of before',
    (_name, stack) => {
      const effective = effectiveConfig(stack);
      /** The link rules met, as `<role ids>:<type id>.<action>`. */
      const linked: string[] = [];
      for (const roles of roleSets(stack)) {
        const policy = buildAccessPolicy(rolesOf(effective, roles), { id: USER });
        const result = resolveConfig({ ...stack, features: [] }, roles, { id: USER });
        for (const type of result.recordTypes) {
          const p = policy.types[type.id];
          if (!p) throw new Error(`no policy for ${type.id}`);
          const hidden = new Set(p.hidden);
          for (const action of ['read', 'create', 'update', 'delete'] as const) {
            if (p[action].via === undefined) {
              expect(type.access[action]).toEqual(accessBefore(p[action], hidden));
            } else {
              // A link rule did not exist before T12CS06; the browser cannot decide it (§5.8).
              expect(type.access[action]).toEqual({ allow: true, opaque: true });
              linked.push(`${roles.join('+')}:${type.id}.${action}`);
            }
          }
        }
      }
      // Every rule but these reads as before. The only link rules of a fixture or of the CRM
      // template are those of the role `sales` on the lines of a quote (chain F repair F3): a line
      // follows the quote it belongs to. With the administrator's role beside it they are absorbed.
      expect(linked).toEqual(
        _name === 'crm template'
          ? ['create', 'update', 'delete'].map(
              (action) => `${CRM_SALES}:${CRM_QUOTE_LINE}.${action}`,
            )
          : [],
      );
    },
  );
});
