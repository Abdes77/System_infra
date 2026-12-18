// Tag rules (docs/contracts/permissions.md §1.3, §1.4, §2.12; design part 12, 2.12): a role hides
// or locks every field with a tag at once. `expandTagRules` turns `tagRules` and `TypeRule.tags`
// into `fields` entries with the schema, the stricter entry winning; a role that still carries tag
// rules gives nothing through the policy functions and is never covered. Pure: no database.
import type { AccessPolicy, FieldDef, SchemaView } from '@erp/records/model';
import { withComputedTags } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../../config/test/gen.ts';
import {
  buildAccessPolicy,
  buildServicePolicy,
  coverIssues,
  expandTagRules,
  type FieldAccess,
  grantsOf,
  hasUnexpandedTags,
  intersectPolicies,
  OWN_RECORDS,
  type RoleDef,
  type TypeRule,
} from '../src/index.ts';
import { USER } from './contract/support.ts';

const id = (n: string) => `0190f312-0000-7000-8000-${n.padStart(12, '0')}`;
const CONTACT = id('100');
const DEAL = id('200');
const MISSING = id('900');
const [NAME, EMAIL, SALARY, IBAN, NOTE, MIXED] = ['101', '102', '103', '104', '105', '106'].map(id);
const [AMOUNT, MARGIN] = ['201', '202'].map(id);

const field = (
  n: string,
  key: string,
  tags?: string[],
  more: Partial<FieldDef> = {},
): FieldDef => ({
  id: id(n),
  key,
  type: 'text',
  ...(tags ? { tags } : {}),
  ...more,
});
const SCHEMA: SchemaView = deepFreeze({
  types: [
    {
      id: CONTACT,
      key: 'contact',
      storage: 'json',
      fields: [
        field('101', 'name'),
        field('102', 'email', ['personal']),
        field('103', 'salary', ['financial']),
        field('104', 'iban', ['financial', 'secret']),
        field('105', 'note', ['crm_note']),
        field('106', 'mixed', ['personal', 'secret']),
      ],
    },
    {
      id: DEAL,
      key: 'deal',
      storage: 'json',
      fields: [field('201', 'amount', ['financial']), field('202', 'margin', ['secret'])],
    },
  ],
});

const ALL: TypeRule = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};
const role = (
  n: string,
  rules: Record<string, TypeRule>,
  tagRules?: Record<string, FieldAccess>,
): RoleDef => ({
  id: id(`a${n}`),
  grants: {},
  rules,
  ...(tagRules ? { tagRules } : {}),
});
/** The `fields` of each type of the one expanded role. */
const fieldsOf = (r: RoleDef, schema: SchemaView = SCHEMA) => {
  const [out] = expandTagRules([r], schema);
  return Object.fromEntries(Object.entries(out?.rules ?? {}).map(([t, rule]) => [t, rule.fields]));
};

describe('expandTagRules (§1.4)', () => {
  it.each([
    {
      name: 'a role-level rule reaches every type the role has a rule for',
      role: role('1', { [CONTACT]: ALL, [DEAL]: ALL }, { financial: 'hidden' }),
      want: {
        [CONTACT]: { [SALARY]: 'hidden', [IBAN]: 'hidden' },
        [DEAL]: { [AMOUNT]: 'hidden' },
      },
    },
    {
      name: 'a type-level rule reaches only its own type',
      role: role('2', { [CONTACT]: ALL, [DEAL]: { ...ALL, tags: { financial: 'readonly' } } }),
      want: { [CONTACT]: undefined, [DEAL]: { [AMOUNT]: 'readonly' } },
    },
    {
      name: 'role-level and type-level rules together',
      role: role(
        '3',
        { [CONTACT]: { ...ALL, tags: { personal: 'readonly' } }, [DEAL]: ALL },
        { secret: 'hidden' },
      ),
      want: {
        [CONTACT]: { [EMAIL]: 'readonly', [IBAN]: 'hidden', [MIXED]: 'hidden' },
        [DEAL]: { [MARGIN]: 'hidden' },
      },
    },
    {
      name: 'an explicit readonly with a hidden tag is hidden',
      role: role(
        '4',
        { [CONTACT]: { ...ALL, fields: { [EMAIL]: 'readonly' } } },
        {
          personal: 'hidden',
        },
      ),
      want: { [CONTACT]: { [EMAIL]: 'hidden', [MIXED]: 'hidden' } },
    },
    {
      name: 'an explicit hidden with a readonly tag stays hidden',
      role: role('5', {
        [CONTACT]: { ...ALL, fields: { [SALARY]: 'hidden' }, tags: { financial: 'readonly' } },
      }),
      want: { [CONTACT]: { [SALARY]: 'hidden', [IBAN]: 'readonly' } },
    },
    {
      name: 'two tags on one field: the stricter wins, whichever level gives it',
      role: role(
        '6',
        { [CONTACT]: { ...ALL, tags: { secret: 'hidden' } } },
        {
          financial: 'readonly',
          personal: 'readonly',
        },
      ),
      want: {
        [CONTACT]: {
          [EMAIL]: 'readonly',
          [SALARY]: 'readonly',
          [IBAN]: 'hidden',
          [MIXED]: 'hidden',
        },
      },
    },
    {
      name: "a tenant's own tag works like a built-in one",
      role: role('c', { [CONTACT]: ALL }, { crm_note: 'readonly' }),
      want: { [CONTACT]: { [NOTE]: 'readonly' } },
    },
    {
      name: 'an unknown tag changes nothing',
      role: role(
        '7',
        { [CONTACT]: { ...ALL, fields: { [NAME]: 'readonly' } } },
        {
          unknown_tag: 'hidden',
        },
      ),
      want: { [CONTACT]: { [NAME]: 'readonly' } },
    },
    {
      name: 'a type the schema lacks changes nothing',
      role: role(
        '8',
        { [MISSING]: { ...ALL, fields: { [NAME]: 'readonly' }, tags: { financial: 'hidden' } } },
        { personal: 'hidden' },
      ),
      want: { [MISSING]: { [NAME]: 'readonly' } },
    },
    {
      name: 'a field of another type changes nothing',
      role: role(
        '9',
        { [DEAL]: { ...ALL, fields: { [EMAIL]: 'readonly' } } },
        {
          personal: 'hidden',
        },
      ),
      want: { [DEAL]: { [EMAIL]: 'readonly' } },
    },
  ])('$name', ({ role: r, want }) => {
    expect(fieldsOf(r)).toEqual(want);
  });

  it('a computed field is tagged by the union of what its formula reads', () => {
    const schema = withComputedTags({
      types: [
        {
          id: CONTACT,
          key: 'contact',
          storage: 'json',
          fields: [
            field('101', 'name'),
            field('103', 'salary', ['financial'], { type: 'number' }),
            field('107', 'label', undefined, { computed: { formula: 'name & salary' } }),
            field('108', 'plain', undefined, { computed: { formula: 'name & "x"' } }),
          ],
        },
      ],
    });
    expect(schema.types[0]?.fields.find((f) => f.id === id('107'))?.tags).toEqual(['financial']);
    const r = role('a', { [CONTACT]: ALL }, { financial: 'hidden' });
    expect(fieldsOf(r, schema)).toEqual({
      [CONTACT]: { [SALARY]: 'hidden', [id('107')]: 'hidden' },
    });
  });

  it('a type or field id that occurs twice in the schema gets the union of their tags', () => {
    const schema = {
      types: [
        { id: CONTACT, key: 'contact', storage: 'json', fields: [field('101', 'name')] },
        {
          id: CONTACT,
          key: 'contact',
          storage: 'json',
          fields: [field('101', 'name', ['personal']), field('103', 'salary', ['financial'])],
        },
        {
          id: DEAL,
          key: 'deal',
          storage: 'json',
          fields: [field('201', 'amount', ['financial']), field('201', 'amount', ['secret'])],
        },
      ],
    } as SchemaView;
    const r = role(
      'd',
      { [CONTACT]: ALL, [DEAL]: ALL },
      { personal: 'hidden', secret: 'readonly' },
    );
    expect(fieldsOf(r, schema)).toEqual({
      [CONTACT]: { [NAME]: 'hidden' },
      [DEAL]: { [AMOUNT]: 'readonly' },
    });
  });

  it('is pure: no tag rules left, the arguments unchanged, equal input deep-equal output', () => {
    const roles = deepFreeze([
      role(
        '1',
        { [CONTACT]: { ...ALL, fields: { [NAME]: 'readonly' }, tags: { personal: 'hidden' } } },
        { secret: 'readonly' },
      ),
      role('2', { [DEAL]: { read: { allow: true, when: OWN_RECORDS } } }),
    ]);
    const before = structuredClone(roles);
    const out = expandTagRules(roles, SCHEMA);
    expect(roles).toEqual(before);
    expect(expandTagRules(structuredClone(roles), structuredClone(SCHEMA))).toEqual(out);
    expect(out.map(hasUnexpandedTags)).toEqual([false, false]);
    expect(out[0]).not.toHaveProperty('tagRules');
    expect(out[0]?.rules[CONTACT]).not.toHaveProperty('tags');
    expect(out[0]?.rules[CONTACT]?.fields).toEqual({
      [NAME]: 'readonly',
      [EMAIL]: 'hidden',
      [IBAN]: 'readonly',
      [MIXED]: 'hidden',
    });
    // The result shares no object with the arguments.
    const changed = out[0]?.rules[CONTACT]?.fields as Record<string, FieldAccess>;
    changed[NAME] = 'hidden';
    expect(roles[0]?.rules[CONTACT]?.fields?.[NAME]).toBe('readonly');
    expect(out[1]).toEqual(roles[1]);
  });

  it('keeps a malformed tag map, so the role stays unexpanded and fails closed', () => {
    const roles = [
      { ...role('1', { [CONTACT]: ALL }), tagRules: { personal: 'invisible' } },
      role('2', { [CONTACT]: { ...ALL, tags: ['personal'] } as unknown as TypeRule }),
    ] as RoleDef[];
    const out = expandTagRules(roles, SCHEMA);
    expect(out.map(hasUnexpandedTags)).toEqual([true, true]);
    for (const r of out) {
      expect(buildAccessPolicy([r], { id: USER }).types[CONTACT]?.read).toEqual({ allow: false });
    }
  });
});

describe('an unexpanded role fails closed (§1.4, §2.12)', () => {
  const DENIED = {
    read: { allow: false },
    create: { allow: false },
    update: { allow: false },
    delete: { allow: false },
    hidden: [],
    readonly: [],
  };
  const withTagRules = role('1', { [CONTACT]: ALL, [DEAL]: ALL }, { personal: 'hidden' });
  const withTypeTags = role('2', {
    [CONTACT]: { ...ALL, tags: { personal: 'hidden' } },
    [DEAL]: ALL,
  });
  const plain = role('3', { [CONTACT]: { read: { allow: true }, fields: { [NAME]: 'hidden' } } });

  it('hasUnexpandedTags', () => {
    expect([withTagRules, withTypeTags, plain].map(hasUnexpandedTags)).toEqual([true, true, false]);
  });

  it('buildAccessPolicy: a role with tagRules gives nothing, a type rule with tags gives nothing', () => {
    expect(buildAccessPolicy([withTagRules], { id: USER })).toEqual({
      types: { [CONTACT]: DENIED, [DEAL]: DENIED },
    });
    const typeLevel = buildAccessPolicy([withTypeTags], { id: USER });
    expect(typeLevel.types[CONTACT]).toEqual(DENIED);
    expect(typeLevel.types[DEAL]?.read).toEqual({ allow: true });
    // Beside another role: only the other role counts, its hidden field stays hidden.
    expect(buildAccessPolicy([withTagRules, plain], { id: USER }).types[CONTACT]).toEqual({
      ...DENIED,
      read: { allow: true },
      hidden: [NAME],
    });
    // Expanded, the same role allows and hides its tagged fields.
    const expanded = buildAccessPolicy(expandTagRules([withTagRules], SCHEMA), { id: USER });
    expect(expanded.types[CONTACT]?.read).toEqual({ allow: true });
    expect(expanded.types[CONTACT]?.hidden).toEqual([EMAIL, MIXED].sort());
  });

  it('buildServicePolicy and intersectPolicies allow nothing for it', () => {
    expect(buildServicePolicy([withTagRules])).toEqual({
      types: { [CONTACT]: DENIED, [DEAL]: DENIED },
    });
    expect(buildServicePolicy([withTypeTags]).types[CONTACT]).toEqual(DENIED);
    const everything: AccessPolicy = {
      types: {},
      all: { ...ALL, hidden: [], readonly: [] } as AccessPolicy['types'][string],
    };
    expect(intersectPolicies(everything, buildAccessPolicy([withTagRules], { id: USER }))).toEqual({
      types: { [CONTACT]: DENIED, [DEAL]: DENIED },
    });
  });

  it('coverIssues returns an action issue for every type and action its rules allow', () => {
    const everything = {
      policy: {
        types: {},
        all: { ...ALL, hidden: [], readonly: [] },
      } as unknown as AccessPolicy,
      grants: grantsOf([
        { id: id('f'), grants: { customize: true, manageMembers: true }, rules: {} },
      ]),
    };
    const actions = (typeId: string, list: string[]) =>
      list.map((action) => ({ kind: 'action', typeId, action }));
    const all4 = ['read', 'create', 'update', 'delete'];
    const want = [CONTACT, DEAL].sort().flatMap((t) => actions(t, all4));
    expect(coverIssues(everything, withTagRules)).toEqual(want);
    expect(coverIssues(everything, withTypeTags)).toEqual(want);
    // Even the holder of the same role holds none of it; grants are compared as always.
    const same = { ...withTagRules, grants: { manageMembers: true } };
    expect(
      coverIssues(
        { policy: buildAccessPolicy([same], { id: USER }), grants: grantsOf([same]) },
        same,
      ),
    ).toEqual(want);
    expect(coverIssues({ ...everything, grants: grantsOf([]) }, same)).toEqual([
      { kind: 'grant', grant: 'manageMembers' },
      ...want,
    ]);
    // Only the actions its rules allow.
    const reader = role(
      '4',
      { [DEAL]: { read: { allow: true, when: OWN_RECORDS } } },
      {
        secret: 'hidden',
      },
    );
    expect(coverIssues(everything, reader)).toEqual(actions(DEAL, ['read']));
    // Expanded, the holder of everything holds all of it.
    const [expanded] = expandTagRules([withTagRules], SCHEMA);
    expect(coverIssues(everything, expanded as RoleDef)).toEqual([]);
  });
});
