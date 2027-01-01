// What a field is for a role in the end and why (TUI02S08a), against the engine: `expandTagRules`
// turns the tag rules into entries and `effectivePolicy` says what follows from a hidden field.
import { expandTagRules, type LiveObject, type RoleBody, toSchemaView } from '@erp/config';
import { type AccessPolicy, effectivePolicy, type SchemaView } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  expandedRules,
  type FieldState,
  fieldStates,
  openedBy,
  schemaOf,
  tagRulesOf,
  withTagRule,
} from '../../src/roles-editor/effective.ts';
import type { FieldAccess } from '../../src/roles-editor/model.ts';

const id = (n: number) => `0190f304-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ROLE = id(1);
const PERSON = id(2);
const FIRM = id(3);
const NAME = id(10);
const SALARY = id(11);
const BONUS = id(12);
const YEAR = id(13);
const START = id(14);
const FIRM_OF = id(15);
const FIRM_CITY = id(16);
const CITY = id(17);
const BROKEN = id(18);

const object = (n: string, kind: string, key: string, body: unknown) =>
  ({ id: n, kind, key, rev: 1, body }) as unknown as LiveObject;
const type = (n: string, key: string) =>
  object(n, 'record_type', key, { name: { en: key }, pluralName: { en: key }, storage: 'json' });
const field = (n: string, key: string, typeId: string, body: object) =>
  object(n, 'field', key, { typeId, name: { en: key }, order: 1, type: 'number', ...body });

const PLAIN = [
  type(PERSON, 'x_person'),
  type(FIRM, 'x_firm'),
  field(NAME, 'x_name', PERSON, { type: 'text' }),
  field(SALARY, 'x_salary', PERSON, { tags: ['financial'] }),
  field(BONUS, 'x_bonus', PERSON, { computed: { formula: 'x_salary * 2' } }),
  field(YEAR, 'x_year', PERSON, { computed: { formula: 'x_bonus * 6' } }),
  field(START, 'x_start', PERSON, { defaultValue: { formula: 'x_salary * 3' } }),
  field(FIRM_OF, 'x_firm_of', PERSON, { type: 'reference', targetTypeId: FIRM }),
  field(FIRM_CITY, 'x_firm_city', PERSON, {
    type: 'text',
    computed: { formula: 'x_firm_of.x_city' },
  }),
  field(CITY, 'x_city', FIRM, { type: 'text', tags: ['personal', 'x_place'] }),
];
const SCHEMA = schemaOf(PLAIN) as SchemaView;
const READ = { read: { allow: true } };
const role = (rules: RoleBody['rules'], tagRules?: Record<string, FieldAccess>): RoleBody => ({
  name: { en: 'Role' },
  grants: {},
  rules,
  ...(tagRules ? { tagRules } : {}),
});

/** What the engine makes of the role: its roles expanded, and the policy as the store applies it. */
function engine(body: RoleBody, typeId = PERSON, schema = SCHEMA): Map<string, string> {
  const [expanded] = expandTagRules(
    [{ id: ROLE, grants: {}, rules: body.rules, tagRules: body.tagRules } as never],
    schema,
  );
  const none = { allow: false };
  const policy: AccessPolicy = { types: {} };
  for (const [t, rule] of Object.entries(expanded?.rules ?? {})) {
    const list = (access: string) =>
      Object.keys(rule.fields ?? {}).filter((f) => rule.fields?.[f] === access);
    policy.types[t] = {
      read: rule.read?.allow ? { allow: true } : none,
      create: none,
      update: none,
      delete: none,
      hidden: list('hidden'),
      readonly: list('readonly'),
    };
  }
  const entry = effectivePolicy(policy, schema).types[typeId];
  const fields = schema.types.find((t) => t.id === typeId)?.fields ?? [];
  return new Map(
    fields.map((f) => [
      f.id,
      entry?.hidden.includes(f.id)
        ? 'hidden'
        : entry?.readonly.includes(f.id)
          ? 'readonly'
          : 'visible',
    ]),
  );
}
const accessOf = (states: Map<string, FieldState>) =>
  new Map([...states].map(([f, s]) => [f, s.access]));
const stateOf = (body: RoleBody, fieldId: string, typeId = PERSON, schema = SCHEMA) =>
  fieldStates(schema, ROLE, body, typeId).get(fieldId);

const ACCESS = [undefined, 'readonly', 'hidden'] as const;

describe('what a field is in the end', () => {
  it('has a schema whose computed fields carry the tags of what they read', () => {
    expect(SCHEMA).toEqual(toSchemaView({ objects: PLAIN }));
    const tags = SCHEMA.types.flatMap((t) => t.fields.map((f) => [f.id, f.tags]));
    expect(Object.fromEntries(tags)).toMatchObject({
      [SALARY]: ['financial'],
      [YEAR]: ['financial'],
      [FIRM_CITY]: ['personal', 'x_place'],
    });
  });

  // 3 entries, 3 rules of the role and 3 of the type, the entry on the plain field, on a computed
  // one over it, and on the input of the computed one: 81 cases, every field compared in each.
  for (const [what, on, look] of [
    ['a plain field', SALARY, SALARY],
    ['a computed field', BONUS, BONUS],
    ['the input of a computed field', SALARY, BONUS],
  ] as const) {
    for (const own of ACCESS) {
      for (const ofRole of ACCESS) {
        for (const ofType of ACCESS) {
          it(`${what}: own ${own ?? 'none'}, role tag ${ofRole ?? 'none'}, type tag ${ofType ?? 'none'}`, () => {
            const body = role(
              {
                [FIRM]: READ,
                [PERSON]: {
                  ...READ,
                  ...(own ? { fields: { [on]: own } } : {}),
                  ...(ofType ? { tags: { financial: ofType } } : {}),
                },
              },
              ofRole ? { financial: ofRole } : undefined,
            );
            const states = fieldStates(SCHEMA, ROLE, body, PERSON);
            expect(accessOf(states)).toEqual(engine(body));

            // Why: the entry and the tag, whichever is as strict as what holds in the end.
            const state = states.get(look) as FieldState;
            const tagged = [ofRole, ofType].includes('hidden')
              ? 'hidden'
              : (ofRole ?? ofType ?? undefined);
            const entered = on === look ? own : undefined;
            const strictest = [entered, tagged].includes('hidden') ? 'hidden' : (entered ?? tagged);
            if (strictest !== 'hidden' && on !== look && own === 'hidden') {
              expect(state).toEqual({
                access: 'hidden',
                why: { by: 'source', how: 'computed', fields: [SALARY], types: [] },
              });
            } else if (strictest !== 'hidden' && look === BONUS) {
              expect(state).toEqual({ access: 'readonly', why: { by: 'computed' } });
            } else if (strictest === undefined) {
              expect(state).toEqual({ access: 'visible' });
            } else {
              expect(state).toEqual({
                access: strictest,
                why: {
                  by: 'rules',
                  own: entered === strictest,
                  tags: tagged === strictest ? ['financial'] : [],
                },
              });
            }
          });
        }
      }
    }
  }

  it('names the field a chain of formulas and a starting value come from', () => {
    const body = role({ [FIRM]: READ, [PERSON]: { ...READ, fields: { [SALARY]: 'hidden' } } });
    expect(accessOf(fieldStates(SCHEMA, ROLE, body, PERSON))).toEqual(engine(body));
    const from = { fields: [SALARY], types: [] };
    expect(stateOf(body, YEAR)).toEqual({
      access: 'hidden',
      why: { by: 'source', how: 'computed', ...from },
    });
    expect(stateOf(body, START)).toEqual({
      access: 'hidden',
      why: { by: 'source', how: 'default', ...from },
    });
    expect(stateOf(body, NAME)).toEqual({ access: 'visible' });
  });

  it('names a hidden field of another type, the link to it, and a type the role may not read', () => {
    const over = role({
      [FIRM]: { ...READ, fields: { [CITY]: 'hidden' } },
      [PERSON]: { ...READ, fields: { [FIRM_OF]: 'hidden', [NAME]: 'hidden' } },
    });
    expect(accessOf(fieldStates(SCHEMA, ROLE, over, PERSON))).toEqual(engine(over));
    expect(stateOf(over, FIRM_CITY)).toMatchObject({
      why: { by: 'source', fields: [CITY, FIRM_OF], types: [] },
    });
    const unread = role({ [PERSON]: READ });
    expect(accessOf(fieldStates(SCHEMA, ROLE, unread, PERSON))).toEqual(engine(unread));
    expect(stateOf(unread, FIRM_CITY)).toMatchObject({
      why: { by: 'source', fields: [], types: [FIRM] },
    });
  });

  it('names several tags, and only those as strict as what holds', () => {
    const body = role(
      { [FIRM]: { ...READ, tags: { x_place: 'hidden' }, fields: { [CITY]: 'readonly' } } },
      { personal: 'hidden', x_nobody: 'hidden' },
    );
    expect(stateOf(body, CITY, FIRM)).toEqual({
      access: 'hidden',
      why: { by: 'rules', own: false, tags: ['personal', 'x_place'] },
    });
    const less = withTagRule(body, undefined, 'personal', 'readonly');
    expect(stateOf(less, CITY, FIRM)).toMatchObject({ why: { tags: ['x_place'] } });
  });

  it('takes a type the role may not read yet as one it reads', () => {
    const body = role({ [FIRM]: READ }, { financial: 'hidden' });
    const reading = role({ [FIRM]: READ, [PERSON]: READ }, { financial: 'hidden' });
    expect(accessOf(fieldStates(SCHEMA, ROLE, body, PERSON))).toEqual(engine(reading));
    expect(stateOf(role({ [FIRM]: READ }), BONUS)).toEqual({
      access: 'readonly',
      why: { by: 'computed' },
    });
  });

  it('says that it cannot tell for a formula nobody can read', () => {
    const schema = schemaOf([
      ...PLAIN,
      field(BROKEN, 'x_broken', PERSON, { computed: { formula: 'x_salary *' } }),
    ]) as SchemaView;
    const body = role({ [FIRM]: READ, [PERSON]: { ...READ, fields: { [NAME]: 'hidden' } } });
    expect(accessOf(fieldStates(schema, ROLE, body, PERSON))).toEqual(engine(body, PERSON, schema));
    expect(stateOf(body, BROKEN, PERSON, schema)).toEqual({
      access: 'hidden',
      why: { by: 'source', how: 'computed', fields: [], types: [] },
    });
  });

  it('shows the role of a portal user too', () => {
    const body: RoleBody = {
      ...role({ [PERSON]: READ }, { financial: 'hidden' }),
      audience: 'portal',
    };
    expect(expandedRules(SCHEMA, ROLE, body)[PERSON]?.fields).toEqual({
      [SALARY]: 'hidden',
      [BONUS]: 'hidden',
      [YEAR]: 'hidden',
    });
    expect(stateOf(body, SALARY)?.access).toBe('hidden');
  });
});

describe('a stored calculation over other records, for a portal role', () => {
  const TOTAL = id(20);
  const DOUBLE = id(21);
  const schema = schemaOf([
    ...PLAIN,
    field(TOTAL, 'x_total', FIRM, {
      computed: { formula: 'SUM(x_person.x_salary)', stored: true },
    }),
    field(DOUBLE, 'x_double', FIRM, { computed: { formula: 'x_total * 2' } }),
  ]) as SchemaView;
  const portal = (read: object): RoleBody => ({
    ...role({ [FIRM]: READ, [PERSON]: { read: { allow: true, ...read } } } as RoleBody['rules']),
    audience: 'portal',
  });
  const some = {
    when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
  };
  const total = (body: RoleBody, on = TOTAL) => stateOf(body, on, FIRM, schema);

  it('is hidden where the role is not known to read them all, and so is what reads it', () => {
    expect(schema.types.find((t) => t.id === FIRM)?.fields).toHaveLength(3);
    expect(total(portal(some))).toEqual({ access: 'hidden', why: { by: 'portal' } });
    expect(total(portal(some), DOUBLE)).toEqual({
      access: 'hidden',
      why: { by: 'source', how: 'computed', fields: [TOTAL], types: [] },
    });
    // Reading them all, or those the total itself counts, shows it; so does the role of a member.
    const shown = { access: 'readonly', why: { by: 'computed' } };
    expect(total(portal({}))).toEqual(shown);
    expect(total(portal({ via: [{ field: FIRM_OF }] }))).toEqual(shown);
    expect(total(portal({ via: [{ field: FIRM_OF }], ...some }))?.access).toBe('hidden');
    expect(total({ ...portal(some), audience: undefined } as RoleBody)).toEqual(shown);
  });

  it('is named by its tag or its source where that hides it already', () => {
    expect(total({ ...portal(some), tagRules: { financial: 'hidden' } })).toMatchObject({
      why: { by: 'rules', tags: ['financial'] },
    });
    const body = { ...portal({}), rules: { [FIRM]: READ } } as RoleBody;
    expect(total(body)).toMatchObject({ why: { by: 'source', types: [PERSON] } });
  });

  it('is not said to open with a tag rule that goes', () => {
    const body: RoleBody = { ...portal(some), tagRules: { financial: 'hidden' } };
    const { seen } = openedBy(
      schema,
      ROLE,
      body,
      withTagRule(body, undefined, 'financial', undefined),
    );
    expect(seen.map((s) => s.fieldId)).toContain(SALARY);
    expect(seen.map((s) => s.fieldId)).not.toContain(TOTAL);
  });
});

describe('what a change opens', () => {
  const at = (fieldId: string, typeId = PERSON) => ({ typeId, fieldId });

  it('names each field the role sees again, and none that something else still hides', () => {
    const body = role(
      { [FIRM]: READ, [PERSON]: { ...READ, fields: { [YEAR]: 'hidden' } } },
      { financial: 'hidden' },
    );
    const after = withTagRule(body, undefined, 'financial', undefined);
    expect(openedBy(SCHEMA, ROLE, body, after)).toEqual({
      seen: [at(SALARY), at(BONUS), at(START)],
      writable: [],
    });
    const held = withTagRule(body, PERSON, 'financial', 'hidden');
    expect(
      openedBy(SCHEMA, ROLE, held, withTagRule(held, undefined, 'financial', undefined)),
    ).toEqual({ seen: [], writable: [] });
  });

  it('names a field to write again only where the role writes, and no computed one', () => {
    const rules = (extra: object) => ({ [PERSON]: { ...READ, ...extra } });
    const free = (body: RoleBody) =>
      openedBy(SCHEMA, ROLE, body, withTagRule(body, undefined, 'financial', undefined));
    expect(free(role(rules({}), { financial: 'readonly' }))).toEqual({ seen: [], writable: [] });
    expect(
      free(role(rules({ update: { allow: true } }), { financial: 'readonly' })).writable,
    ).toEqual([at(SALARY)]);
  });

  it('names a field of a type the role writes without reading it as one to write again', () => {
    const free = (action: 'create' | 'update' | 'delete', was: FieldAccess, is?: FieldAccess) => {
      const body = role({ [PERSON]: { [action]: { allow: true } } }, { financial: was });
      return openedBy(SCHEMA, ROLE, body, withTagRule(body, undefined, 'financial', is));
    };
    const salary = { seen: [], writable: [at(SALARY)] };
    // The start value and the calculated fields read the salary and are no fields it writes with it.
    expect(free('create', 'hidden').seen).toEqual([]);
    expect(free('create', 'hidden').writable).toContainEqual(at(SALARY));
    expect(free('update', 'hidden').writable).toContainEqual(at(SALARY));
    expect(free('create', 'hidden').writable).not.toContainEqual(at(BONUS));
    expect(free('update', 'readonly')).toEqual(salary);
    expect(free('update', 'hidden', 'readonly').writable).not.toContainEqual(at(SALARY));
    expect(free('delete', 'hidden')).toEqual({ seen: [], writable: [] });
  });

  it('names nothing of a type the role neither reads nor writes', () => {
    const body = role({ [FIRM]: READ }, { financial: 'hidden', personal: 'hidden' });
    const after = withTagRule(body, undefined, 'financial', undefined);
    expect(openedBy(SCHEMA, ROLE, body, after)).toEqual({ seen: [], writable: [] });
    expect(
      openedBy(SCHEMA, ROLE, body, withTagRule(body, undefined, 'personal', 'readonly')).seen,
    ).toEqual([at(CITY, FIRM)]);
  });
});

describe('a tag rule set and taken away', () => {
  const body = role({ [PERSON]: { ...READ, actions: { export: { allow: false } } } });

  it('stands at the role or at the type, and leaves nothing empty behind', () => {
    const whole = withTagRule(body, undefined, 'x_new', 'hidden');
    expect(whole).toStrictEqual({ ...body, tagRules: { x_new: 'hidden' } });
    expect(withTagRule(whole, undefined, 'x_new', undefined)).toStrictEqual(body);
    const typed = withTagRule(body, PERSON, 'secret', 'readonly');
    expect(tagRulesOf(typed, PERSON)).toEqual({ secret: 'readonly' });
    expect(typed.rules[PERSON]).toMatchObject({ actions: { export: { allow: false } }, ...READ });
    expect(withTagRule(typed, PERSON, 'secret', undefined)).toStrictEqual(body);
    // A type without a rule gets none left over.
    const only = withTagRule(body, FIRM, 'secret', 'hidden');
    expect(only.rules[FIRM]).toEqual({ tags: { secret: 'hidden' } });
    expect(withTagRule(only, FIRM, 'secret', undefined)).toStrictEqual(body);
  });

  it('keeps the place of the others, and is entered in the engine', () => {
    const many = withTagRule(
      withTagRule(body, PERSON, 'financial', 'readonly'),
      PERSON,
      'x_other',
      'hidden',
    );
    const next = withTagRule(many, PERSON, 'financial', 'hidden');
    expect(Object.entries(tagRulesOf(next, PERSON))).toEqual([
      ['financial', 'hidden'],
      ['x_other', 'hidden'],
    ]);
    expect(engine(next).get(SALARY)).toBe('hidden');
  });
});
