// Conditions in words (autobuild/steps/TUI02-CONDITION.md, "Pure functions"): a tree of any stored
// condition or of the answer of `access.explain`, what to look up for it, whether it may reach
// everybody without a unit, and one sentence that never holds a raw id. Specification of
// TUI02S02b, which may not change it.
import { text } from '@erp/i18n';
import { describe, expect, it } from 'vitest';
import { roleVariables } from '../../src/condition/model.ts';
import type {
  ConditionIds,
  ConditionNames,
  ConditionVariable,
  WordsNode,
  WordsValue,
} from '../../src/condition/types.ts';
import {
  idsIn,
  mayReachAll,
  reachAllBy,
  sentenceOf,
  treeOf,
  treeOfLines,
} from '../../src/condition/words.ts';
import { i18n } from '../forms/helpers.tsx';
import {
  BRANCH,
  COMPANY,
  COMPANY_A,
  COMPANY_B,
  COMPANY_TYPE,
  CONTACT_A,
  CONTACT_B,
  CONTACT_TYPE,
  CONTACTS,
  DUE,
  ENTITY_A,
  FIELDS,
  FILE_A,
  FILES,
  GONE,
  KEPT_CASES,
  LEAD,
  MANY_UNITS,
  MINIMUM,
  OLD_OPTION,
  OPEN,
  PERSON_A,
  PERSON_B,
  PRICE,
  QUANTITY,
  RECORD_A,
  REFUSED_CASES,
  RUSH,
  SELLER,
  STATUS,
  TAGS,
  TITLE,
  TYPE_ID,
  UNIT_A,
  UNIT_B,
  URGENT,
  VISIT,
  WON,
} from './cases.ts';

const t = (key: string, values?: Record<string, unknown>): string => i18n.t(key, { ...values });

type Json = Record<string, unknown>;
type LineNode = Extract<WordsNode, { kind: 'line' }>;
const doc = (root: unknown): Json => ({ v: 1, root });
const f = (field: string): Json => ({ field });
const val = (value: unknown): Json => ({ value });
const v = (name: string): Json => ({ var: name });
const cmp = (op: string, field: string, right: unknown): Json => ({ op, left: f(field), right });
const not = (arg: Json): Json => ({ op: 'not', arg });
const and = (...args: Json[]): Json => ({ op: 'and', args });
const or = (...args: Json[]): Json => ({ op: 'or', args });
const line = (field: string | null, op: string, values: WordsValue[] | null): LineNode => ({
  kind: 'line',
  field,
  op,
  values,
});

const isOpen = cmp('eq', STATUS, val(OPEN));
const isMine = cmp('eq', 'ownerId', v('user.id'));
const inUnits = cmp('in', BRANCH, [v('user.orgUnits')]);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// ---------- names ----------

const VARIABLE_WORDS: Record<string, string> = {
  'user.id': 'me',
  now: 'now',
  today: 'today',
  'user.orgUnits': 'my units',
  'user.orgUnitsBelow': 'my units and the units below',
  'user.primaryOrgUnit': 'my main unit',
  'user.colleagues': 'my colleagues',
  'user.groups': 'my groups',
  'user.portalRecord': 'the portal user’s own record',
  'page.company': 'the company of the page',
};
const NAMED_FIELDS: ConditionNames['fields'] = Object.fromEntries(
  FIELDS.map((x) => [
    x.id,
    {
      name: typeof x.name === 'string' ? x.name : text(x.name, 'en'),
      type: x.type,
      ...(x.targetTypeId ? { targetTypeId: x.targetTypeId } : {}),
      ...(x.options
        ? { options: Object.fromEntries(x.options.map((o) => [o.id, text(o.label, 'en')])) }
        : {}),
    },
  ]),
);
const FULL: ConditionNames = {
  fields: NAMED_FIELDS,
  variables: VARIABLE_WORDS,
  units: {
    [UNIT_A]: 'North',
    [UNIT_B]: 'South',
    ...Object.fromEntries(MANY_UNITS.map((id, i) => [id, `Unit no. ${i}`])),
  },
  people: { [PERSON_A]: 'Anna Berg', [PERSON_B]: 'Bo Dahl' },
  records: {
    [COMPANY_A]: 'Nordic Bygg',
    [COMPANY_B]: 'Tak & Plåt <AB>',
    [CONTACT_A]: 'Eva Lind',
    [CONTACT_B]: 'Finn Moe',
    [RECORD_A]: 'Job 17',
  },
};
/** The fields are known, and nothing the values name. */
const FIELDS_ONLY: ConditionNames = {
  fields: Object.fromEntries(
    Object.entries(NAMED_FIELDS).map(([id, { options: _, ...rest }]) => [id, rest]),
  ),
  variables: {},
};
const NOTHING: ConditionNames = { fields: {}, variables: {} };

const say = (root: Json, names: ConditionNames = FULL): string =>
  sentenceOf(treeOf(doc(root)), names, t);

function linesIn(node: WordsNode): LineNode[] {
  if (node.kind === 'line') return [node];
  if (node.kind === 'not') return linesIn(node.item);
  return node.kind === 'unknown' ? [] : node.items.flatMap(linesIn);
}
/** The tree with every literal replaced by the null of a record the reader cannot see. */
function unseen(node: WordsNode): WordsNode {
  if (node.kind === 'not') return { kind: 'not', item: unseen(node.item) };
  if ('items' in node) return { kind: node.kind, items: node.items.map(unseen) };
  if (node.kind === 'unknown') return node;
  const values = node.values?.map((x) => ('value' in x ? { value: null } : x)) ?? null;
  return { ...node, values };
}

// ---------- trees ----------

/** The expression a tree stands for: the way back, so that nothing can be lost on the way there. */
function rootOf(node: WordsNode): Json {
  switch (node.kind) {
    case 'all':
      return and(...node.items.map(rootOf));
    case 'any':
      return or(...node.items.map(rootOf));
    case 'not':
      return not(rootOf(node.item));
    case 'unknown':
      throw new Error('a condition nobody can read');
    case 'line': {
      if (node.values === null) throw new Error('a line without its values');
      const operands = [...(node.field === null ? [] : [f(node.field)]), ...node.values];
      const [left, ...right] = operands;
      if (node.op === 'empty') return { op: 'empty', arg: left };
      const several = ['in', 'hasAny', 'hasAll'].includes(node.op);
      return { op: node.op, left, right: several ? right : right[0] };
    }
  }
}

type ExplainLine = Parameters<typeof treeOfLines>[0][number];
/** The comparisons of a condition with their paths, as `access.explain` answers them. */
function explained(node: Json, at: string[] = []): ExplainLine[] {
  const op = node.op as string;
  if (op === 'and' || op === 'or') {
    return (node.args as Json[]).flatMap((a, i) => explained(a, [...at, op, String(i)]));
  }
  if (op === 'not') return explained(node.arg as Json, [...at, 'not']);
  const right = Array.isArray(node.right) ? node.right : [node.right];
  const operands = (op === 'empty' ? [node.arg] : [node.left, ...right]) as WordsValue[];
  const [first, ...rest] = operands;
  const named = first !== undefined && 'field' in first;
  return [
    {
      path: at.join('.'),
      field: named ? first.field : null,
      op,
      values: named ? rest : operands,
    },
  ];
}
const hasEmptyGroup = (node: Json): boolean =>
  Array.isArray(node.args)
    ? node.args.length === 0 || node.args.some(hasEmptyGroup)
    : node.op === 'not' && hasEmptyGroup(node.arg as Json);
const rootsOf = KEPT_CASES.map((c) => ({ name: c.name, root: (c.when as { root: Json }).root }));

describe('treeOf', () => {
  it.each(KEPT_CASES)('loses nothing: $name', ({ when }) => {
    expect(doc(rootOf(treeOf(when)))).toEqual(when);
  });

  it.each(REFUSED_CASES)('is unknown, never an exception: $name', ({ when }) => {
    expect(treeOf(when)).toEqual({ kind: 'unknown' });
  });

  it('is unknown for what is no condition', () => {
    for (const x of [undefined, 0, true, {}, [], doc(undefined), doc('x'), doc({ op: 'not' })]) {
      expect(treeOf(x), JSON.stringify(x)).toEqual({ kind: 'unknown' });
    }
  });

  it('has one node for each part', () => {
    const when = doc(
      and(isOpen, not(or(inUnits, { op: 'empty', arg: f(COMPANY) })), or(), {
        op: 'eq',
        left: v('user.id'),
        right: f('ownerId'),
      }),
    );
    expect(treeOf(when)).toEqual({
      kind: 'all',
      items: [
        line(STATUS, 'eq', [{ value: OPEN }]),
        {
          kind: 'not',
          item: {
            kind: 'any',
            items: [line(BRANCH, 'in', [{ var: 'user.orgUnits' }]), line(COMPANY, 'empty', [])],
          },
        },
        { kind: 'any', items: [] },
        // No field on the left: all the operands, in their order, as `access.explain` gives them.
        line(null, 'eq', [{ var: 'user.id' }, { field: 'ownerId' }]),
      ],
    });
  });
});

describe('treeOfLines', () => {
  it.each(rootsOf.filter((c) => !hasEmptyGroup(c.root)))(
    'gives the tree of the condition from its paths: $name',
    ({ root }) => {
      expect(treeOfLines(explained(root))).toEqual(treeOf(doc(root)));
    },
  );

  it('reads the answers of access.explain', () => {
    // The answers of packages/server/test/procedures/access-explain.test.ts.
    const state = (path: string, value: string): ExplainLine => ({
      path,
      field: STATUS,
      op: 'ne',
      values: [{ value }],
    });
    expect(
      treeOfLines([
        { path: 'or.0', field: 'ownerId', op: 'in', values: [{ var: 'user.colleagues' }] },
        state('or.1.not.and.0', OPEN),
        state('or.1.not.and.1', WON),
      ]),
    ).toEqual({
      kind: 'any',
      items: [
        line('ownerId', 'in', [{ var: 'user.colleagues' }]),
        {
          kind: 'not',
          item: {
            kind: 'all',
            items: [line(STATUS, 'ne', [{ value: OPEN }]), line(STATUS, 'ne', [{ value: WON }])],
          },
        },
      ],
    });
    expect(
      treeOfLines([
        { path: '', field: COMPANY, op: 'in', values: [{ value: COMPANY_A }, { value: null }] },
      ]),
    ).toEqual(line(COMPANY, 'in', [{ value: COMPANY_A }, { value: null }]));
    expect(treeOfLines([{ path: 'or.1', field: null, op: 'in', values: null }])).toEqual({
      kind: 'any',
      items: [line(null, 'in', null)],
    });
  });

  it('keeps the places in their order beside a part without a comparison', () => {
    const places = [0, 2, 9, 10, 11];
    const lines = places.map((n) => ({
      path: `and.${n}`,
      field: QUANTITY,
      op: 'eq',
      values: [{ value: n }],
    }));
    expect(treeOfLines(lines)).toEqual({
      kind: 'all',
      items: places.map((n) => line(QUANTITY, 'eq', [{ value: n }])),
    });
  });

  it('is unknown without a comparison, never "always", and for a path nobody writes', () => {
    expect(treeOfLines([])).toEqual({ kind: 'unknown' });
    for (const path of ['xor.0', 'and', 'and.x', 'not.0']) {
      const lines = [{ path, field: STATUS, op: 'eq', values: [{ value: OPEN }] }];
      expect(treeOfLines(lines), path).toEqual({ kind: 'unknown' });
    }
  });
});

// ---------- what to look up ----------

describe('idsIn', () => {
  const ids = (root: Json) => {
    const found = idsIn(treeOf(doc(root)), NAMED_FIELDS);
    const records = Object.entries(found.records).filter(([, list]) => list.length > 0);
    return {
      units: [...found.units].sort(),
      people: [...found.people].sort(),
      records: Object.fromEntries(records.map(([type, list]) => [type, [...list].sort()])),
    };
  };
  const none: ConditionIds = { units: [], people: [], records: {} };

  const holds = (root: Json, expected: Partial<ConditionIds>): void =>
    expect(ids(root)).toEqual({ ...none, ...expected });

  it('finds units', () => {
    const units = cmp('in', BRANCH, [val(UNIT_A), v('user.orgUnits'), val(UNIT_B)]);
    holds(units, { units: [UNIT_A, UNIT_B] });
  });
  it('finds a person', () => {
    holds(cmp('ne', LEAD, val(PERSON_A)), { people: [PERSON_A] });
  });
  it('finds people of system fields', () => {
    const either = or(cmp('eq', 'ownerId', val(PERSON_A)), cmp('in', 'createdBy', [val(PERSON_B)]));
    holds(either, { people: [PERSON_A, PERSON_B] });
  });
  it('finds records by their type', () => {
    const both = and(
      cmp('in', COMPANY, [val(COMPANY_A), val(COMPANY_B)]),
      cmp('hasAny', CONTACTS, [val(CONTACT_A)]),
    );
    holds(both, {
      records: { [COMPANY_TYPE]: [COMPANY_A, COMPANY_B], [CONTACT_TYPE]: [CONTACT_A] },
    });
  });
  it('finds the record itself, of the type of the rule', () => {
    holds(cmp('eq', 'id', val(RECORD_A)), { records: { [TYPE_ID]: [RECORD_A] } });
  });
  it('finds ids under not', () => {
    holds(or(isOpen, not(cmp('eq', BRANCH, val(UNIT_A)))), { units: [UNIT_A] });
  });
  it('finds an id on the left of its field', () => {
    const turned = { op: 'eq', left: val(PERSON_A), right: f('ownerId') };
    holds(turned, { people: [PERSON_A] });
  });
  // Nothing to look up: no server knows a name for these.
  it('leaves out a file', () => {
    holds(cmp('hasAny', FILES, [val(FILE_A)]), {});
  });
  it('leaves out a legal entity', () => {
    holds(cmp('in', SELLER, [val(ENTITY_A)]), {});
  });
  it('leaves out a text that is an id', () => {
    holds(cmp('eq', TITLE, val(UNIT_A)), {});
  });
  it('leaves out options', () => {
    holds(cmp('hasAny', TAGS, [val(RUSH)]), {});
  });
  it('leaves out variables', () => {
    holds(or(isMine, inUnits), {});
  });
  it('leaves out what stands beside a field that is gone', () => {
    holds(cmp('eq', GONE, val(COMPANY_A)), {});
  });
  it('leaves out what is no id', () => {
    // `people.list` and `org.unitsList` refuse a whole call for one id that is none.
    holds(or(cmp('eq', LEAD, val('Anna')), cmp('eq', BRANCH, val(5))), {});
  });

  it('gives each id once', () => {
    const twice = or(cmp('eq', LEAD, val(PERSON_A)), cmp('eq', 'ownerId', val(PERSON_A)));
    expect(idsIn(treeOf(doc(twice)), NAMED_FIELDS).people).toEqual([PERSON_A]);
    const inLists = or(cmp('eq', COMPANY, val(COMPANY_A)), cmp('in', COMPANY, [val(COMPANY_A)]));
    expect(idsIn(treeOf(doc(inLists)), NAMED_FIELDS).records).toEqual({
      [COMPANY_TYPE]: [COMPANY_A],
    });
  });

  it('leaves out records the reader cannot see and fields without a name', () => {
    const tree: WordsNode = {
      kind: 'all',
      items: [
        line(COMPANY, 'in', [{ value: null }, { value: COMPANY_A }]),
        line(null, 'in', null),
        { kind: 'unknown' },
      ],
    };
    expect(idsIn(tree, NAMED_FIELDS)).toMatchObject({
      units: [],
      people: [],
      records: { [COMPANY_TYPE]: [COMPANY_A] },
    });
  });
});

// ---------- people without a unit ----------

describe('mayReachAll', () => {
  const primary = v('user.primaryOrgUnit');
  const portal = v('user.portalRecord');
  const isPrimary = cmp('eq', BRANCH, primary);
  const variables = (): ConditionVariable[] => roleVariables(t);

  const may = (root: Json): boolean => mayReachAll(treeOf(doc(root)), variables());

  // `ne` with nothing is true (vars.ts, `expandCompare`), and so is `not` of what is false.
  it('is true: is not my primary unit', () => {
    expect(may(cmp('ne', BRANCH, primary))).toBe(true);
  });
  it('is true: is not, with the unit on the left', () => {
    expect(may({ op: 'ne', left: primary, right: f(BRANCH) })).toBe(true);
  });
  it('is true: not my primary unit', () => {
    expect(may(not(isPrimary))).toBe(true);
  });
  it('is true: not in my units', () => {
    expect(may(not(inUnits))).toBe(true);
  });
  it('is true: not in my units or below', () => {
    expect(may(not(cmp('in', BRANCH, [v('user.orgUnitsBelow')])))).toBe(true);
  });
  it('is true: my units in a negated group', () => {
    expect(may(not(or(isOpen, inUnits)))).toBe(true);
  });
  it('is true: deep in a negated group', () => {
    expect(may(and(isOpen, not(or(isMine, and(isOpen, isPrimary)))))).toBe(true);
  });
  it('is true: three times not', () => {
    expect(may(not(not(not(inUnits))))).toBe(true);
  });
  it('is true: is not, under not twice', () => {
    expect(may(not(not(cmp('ne', BRANCH, primary))))).toBe(true);
  });
  it('is true: is not, under not once', () => {
    // It may warn too often, never too seldom: under `ne` a variable counts whatever is around it.
    expect(may(not(cmp('ne', BRANCH, primary)))).toBe(true);
  });
  it('is true: beside a line that holds for some', () => {
    expect(may(and(isOpen, cmp('ne', BRANCH, primary)))).toBe(true);
  });
  it('is true: not in my groups, though the editor does not offer them', () => {
    expect(may(not(cmp('in', 'id', [v('user.groups')])))).toBe(true);
  });
  it('is true: I have no primary unit (vars.ts, `expandEmpty`)', () => {
    expect(may({ op: 'empty', arg: primary })).toBe(true);
  });

  it('is true: is not the record of the portal user', () => {
    expect(may(cmp('ne', 'id', portal))).toBe(true);
  });
  it('is true: not the record of the portal user', () => {
    expect(may(not(cmp('eq', 'id', portal)))).toBe(true);
  });
  it('is true: not among the record of the portal user and others', () => {
    expect(may(not(cmp('in', COMPANY, [val(COMPANY_A), portal])))).toBe(true);
  });
  it('is true: the portal user stands for no record', () => {
    expect(may({ op: 'empty', arg: portal })).toBe(true);
  });
  it('is true: not the record of the portal user, though the caller does not offer it', () => {
    expect(mayReachAll(treeOf(doc(not(cmp('eq', 'id', portal)))), [])).toBe(true);
  });

  it('says who: people without a unit, without a portal record, or both', () => {
    const by = (root: Json) => reachAllBy(treeOf(doc(root)), variables());
    const noPortal = not(cmp('eq', 'id', portal));
    expect(by(not(inUnits))).toEqual({ unit: true, portal: false });
    expect(by(not(cmp('in', 'id', [v('user.groups')])))).toEqual({ unit: true, portal: false });
    expect(by(noPortal)).toEqual({ unit: false, portal: true });
    expect(by(or(noPortal, not(inUnits)))).toEqual({ unit: true, portal: true });
    expect(by(or(cmp('eq', 'id', portal), inUnits))).toEqual({ unit: false, portal: false });
  });

  it('is false: the record of the portal user', () => {
    expect(may(cmp('eq', 'id', portal))).toBe(false);
  });
  it('is false: is not a legal entity by its id', () => {
    expect(may(cmp('ne', SELLER, val(ENTITY_A)))).toBe(false);
  });
  it('is false: my units', () => {
    expect(may(inUnits)).toBe(false);
  });
  it('is false: my primary unit', () => {
    expect(may(isPrimary)).toBe(false);
  });
  it('is false: my units or own records', () => {
    expect(may(or(isMine, inUnits))).toBe(false);
  });
  it('is false: not twice', () => {
    expect(may(not(not(inUnits)))).toBe(false);
  });
  it('is false: is not me', () => {
    expect(may(cmp('ne', 'ownerId', v('user.id')))).toBe(false);
  });
  it('is false: not owned by colleagues', () => {
    expect(may(not(cmp('in', 'ownerId', [v('user.colleagues')])))).toBe(false);
  });
  it('is false: is not a unit by its id', () => {
    expect(may(cmp('ne', BRANCH, val(UNIT_A)))).toBe(false);
  });
  it('is false: a negated group beside my units', () => {
    expect(may(and(inUnits, not(isOpen)))).toBe(false);
  });
  it('is false: in my groups', () => {
    expect(may(cmp('in', 'id', [v('user.groups')]))).toBe(false);
  });
  it('is false: a field that is empty', () => {
    expect(may({ op: 'empty', arg: f(BRANCH) })).toBe(false);
  });
  it('is false: always', () => {
    expect(may(and())).toBe(false);
  });

  it('follows the variables of another caller', () => {
    const theirs = (mayBeEmpty: boolean): ConditionVariable[] => [
      { name: 'trigger.unit', kind: 'value', label: 'its unit', mayBeEmpty, fits: () => true },
    ];
    const tree = line(BRANCH, 'ne', [{ var: 'trigger.unit' }]);
    expect(mayReachAll(tree, theirs(true))).toBe(true);
    expect(mayReachAll(tree, theirs(false))).toBe(false);
  });
});

// ---------- sentences ----------

/** What no sentence may hold: an id, an option's id, a variable's name, a key without its text. */
function expectWords(sentence: string, what: string): void {
  expect(sentence.trim(), what).not.toBe('');
  expect(sentence, what).not.toMatch(UUID);
  expect(sentence, what).not.toMatch(
    /user\.(orgUnits|primaryOrgUnit|colleagues|groups|portalRecord)|page\./,
  );
  expect(sentence, what).not.toMatch(/condition\.|list\.op|\{\{|undefined|\bnull\b|\[object/);
}

describe('sentenceOf', () => {
  it.each(KEPT_CASES)('names everything and shows no id: $name', ({ when }) => {
    const tree = treeOf(when);
    const sentence = sentenceOf(tree, FULL, t);
    expectWords(sentence, 'all names');
    expect(sentence).not.toMatch(/opt_/);
    for (const { field, values } of linesIn(tree)) {
      const used = [field, ...(values ?? []).map((x) => ('field' in x ? x.field : null))];
      for (const id of used) {
        if (id === null) continue;
        const known = Object.hasOwn(NAMED_FIELDS, id) ? NAMED_FIELDS[id]?.name : undefined;
        expect(sentence).toContain(known ?? 'a field that is not here any more');
      }
      // A long list may be cut; a short one names every entry. Without a field in the comparison
      // nobody knows what kind of id it holds, so nothing was looked up for it (`idsIn`).
      if (values === null || values.length > 5) continue;
      if (used.every((id) => id === null)) {
        for (const x of values) if ('var' in x) expect(sentence).toContain(VARIABLE_WORDS[x.var]);
        continue;
      }
      for (const x of values) {
        if ('var' in x) expect(sentence).toContain(VARIABLE_WORDS[x.var]);
        if (!('value' in x) || typeof x.value !== 'string') continue;
        const { units, people, records } = FULL;
        const name = units?.[x.value] ?? people?.[x.value] ?? records?.[x.value];
        if (name !== undefined) expect(sentence).toContain(name);
      }
    }
  });

  it.each(KEPT_CASES)('shows no id when names are missing: $name', ({ when }) => {
    const tree = treeOf(when);
    const fieldsOnly = sentenceOf(tree, FIELDS_ONLY, t);
    expectWords(fieldsOnly, 'only the fields');
    expect(fieldsOnly).not.toMatch(/opt_/);
    const nothing = sentenceOf(tree, NOTHING, t);
    expectWords(nothing, 'no name at all');
    expect(nothing).not.toMatch(/ownerId|(created|updated)(At|By)|constructor/);
    expectWords(sentenceOf(unseen(tree), FULL, t), 'values nobody may see');
  });

  it('reads the sentence of the design file', () => {
    const below = cmp('in', BRANCH, [v('user.orgUnitsBelow')]);
    expect(say(below)).toBe('Branch is one of my units and the units below');
    // The words the editor offers the variables with are the words of the sentence.
    const variables = Object.fromEntries(roleVariables(t).map((x) => [x.name, x.label]));
    expect(say(below, { ...FULL, variables })).toBe(
      'Branch is one of my units and the units below',
    );
    expect(say(inUnits, { ...FULL, variables })).toBe('Branch is one of my units');
  });

  it('says the record of the portal user as the variable is offered', () => {
    const variables = Object.fromEntries(roleVariables(t).map((x) => [x.name, x.label]));
    const names = { ...FULL, variables };
    const portal = v('user.portalRecord');
    expect(say(cmp('eq', 'id', portal), names)).toBe("Record is the portal user's own record");
    expect(say(cmp('eq', COMPANY, portal), names)).toBe("Company is the portal user's own record");
  });

  // The field, the operator of the catalog (`records:list.op.*`) and the value.
  it('says the operator: eq', () => {
    expect(say(isMine)).toMatch(/^Owner is \W*me\W*$/);
  });
  it('says the operator: ne', () => {
    expect(say(cmp('ne', BRANCH, val(UNIT_A)))).toMatch(/^Branch is not \W*North\W*$/);
  });
  it('says the operator: lt', () => {
    expect(say(cmp('lt', QUANTITY, val(5)))).toMatch(/^Quantity less than \W*5\W*$/);
  });
  it('says the operator: lte', () => {
    expect(say(cmp('lte', QUANTITY, val(5)))).toMatch(/^Quantity at most \W*5\W*$/);
  });
  it('says the operator: gt, with money', () => {
    expect(say(cmp('gt', PRICE, val({ amount: 1050, currency: 'EUR' })))).toMatch(
      /^Price greater than .*10\.50/,
    );
  });
  it('says the operator: gte, with a date', () => {
    expect(say(cmp('gte', DUE, val('2026-03-01')))).toMatch(/^Due date at least .*2026/);
  });
  it('says the operator: contains', () => {
    expect(say(cmp('contains', TITLE, val('roof')))).toMatch(/^Title contains \W*roof\W*$/);
  });
  it('says the operator: startsWith', () => {
    expect(say(cmp('startsWith', TITLE, val('RF')))).toMatch(/^Title starts with \W*RF\W*$/);
  });
  it('says the operator: in', () => {
    expect(say(cmp('in', STATUS, [val(OPEN), val(WON)]))).toMatch(
      /^Status is one of .*Open.*Won\W*$/,
    );
  });
  it('says the operator: hasAny', () => {
    expect(say(cmp('hasAny', TAGS, [val(RUSH)]))).toMatch(/^Tags has any of \W*Rush\W*$/);
  });
  it('says the operator: hasAll', () => {
    expect(say(cmp('hasAll', CONTACTS, [val(CONTACT_A)]))).toMatch(
      /^Contacts has all of \W*Eva Lind\W*$/,
    );
  });
  it('says the operator: empty', () => {
    expect(say({ op: 'empty', arg: f(COMPANY) })).toMatch(/^Company is empty$/);
  });
  it('says the operator: empty under not', () => {
    expect(say(not({ op: 'empty', arg: f(COMPANY) }))).toMatch(/^Company is not empty$/);
  });
  it('says the operator: a field beside a field', () => {
    expect(say(cmp('gt', QUANTITY, f(MINIMUM)))).toMatch(/^Quantity greater than \W*Minimum\W*$/);
  });

  it('says what it cannot name in a neutral way', () => {
    const sentence = (node: WordsNode) => sentenceOf(node, FIELDS_ONLY, t);
    expect(sentence(line(null, 'in', null))).toContain('a field you cannot see');
    expect(sentence(line(COMPANY, 'eq', [{ value: null }]))).toContain('a record you cannot see');
    const named = (field: string, op: string, id: string) =>
      sentence(line(field, op, [{ value: id }]));
    expect(named(BRANCH, 'eq', UNIT_A)).toContain('a unit that is not here any more');
    expect(named(LEAD, 'eq', PERSON_A)).toContain('a person who is not here any more');
    expect(named('ownerId', 'in', PERSON_A)).toContain('a person who is not here any more');
    expect(named(COMPANY, 'eq', COMPANY_A)).toContain('a record that cannot be named');
    expect(named(CONTACTS, 'hasAny', CONTACT_A)).toContain('a record that cannot be named');
    expect(named(SELLER, 'eq', ENTITY_A)).toContain('a legal entity that cannot be named');
    expect(named(SELLER, 'in', 'Nordic')).toContain('a legal entity that cannot be named');
    expect(named('id', 'eq', RECORD_A)).toContain('a record that cannot be named');
    expect(named(GONE, 'eq', 'x')).toContain('a field that is not here any more');
  });

  it('does not take a field it can name for one the reader cannot see', () => {
    const sentence = say({ op: 'eq', left: v('user.id'), right: f('ownerId') });
    expect(sentence).toMatch(/me.*Owner/);
    expect(sentence).not.toContain('cannot see');
  });

  it('says never, always and what this page does not know', () => {
    expect(say(or())).toBe('never');
    expect(say(and())).toBe('always');
    expect(say(or(isMine, or()))).toMatch(/Owner.*\bnever\b/);
    expect(sentenceOf({ kind: 'unknown' }, FULL, t)).toBe('a condition this page does not know');
  });

  // Two conditions of different meaning never read the same.
  it('tells apart: all and any', () => {
    expect(say(and(isOpen, isMine))).not.toBe(say(or(isOpen, isMine)));
  });
  it('tells apart: a group in a group', () => {
    expect(say(and(isOpen, or(isMine, inUnits)))).not.toBe(say(or(and(isOpen, isMine), inUnits)));
  });
  it('tells apart: not one line and not a group', () => {
    expect(say(and(not(isOpen), isMine))).not.toBe(say(not(and(isOpen, isMine))));
  });
  it('tells apart: not all and not any', () => {
    expect(say(not(and(isOpen, isMine)))).not.toBe(say(not(or(isOpen, isMine))));
  });
  it('tells apart: with and without not', () => {
    expect(say(not(inUnits))).not.toBe(say(inUnits));
  });
  it('tells apart: not once and twice', () => {
    expect(say(not(isOpen))).not.toBe(say(not(not(isOpen))));
  });
  it('tells apart: never and always', () => {
    expect(say(or(isOpen, or()))).not.toBe(say(or(isOpen, and())));
  });
  it('tells apart: yes and no', () => {
    expect(say(cmp('eq', URGENT, val(true)))).not.toBe(say(cmp('eq', URGENT, val(false))));
  });
  it('tells apart: any of and all of', () => {
    expect(say(cmp('hasAny', TAGS, [val(RUSH)]))).not.toBe(say(cmp('hasAll', TAGS, [val(RUSH)])));
  });
  it('tells apart: before and after', () => {
    expect(say(cmp('lt', VISIT, v('now')))).not.toBe(say(cmp('gt', VISIT, v('now'))));
  });
  it('tells apart: two currencies', () => {
    expect(say(cmp('gt', PRICE, val({ amount: 100, currency: 'EUR' })))).not.toBe(
      say(cmp('gt', PRICE, val({ amount: 100, currency: 'USD' }))),
    );
  });
  it('tells apart: the two sides of a comparison', () => {
    expect(say({ op: 'lt', left: val(5), right: f(QUANTITY) })).not.toBe(
      say(cmp('lt', QUANTITY, val(5))),
    );
  });

  it('shows names as they were written', () => {
    const name = 'Tak & <b>Plåt</b> {{count}}';
    const names: ConditionNames = { ...FULL, records: { [COMPANY_A]: name } };
    expect(say(cmp('eq', COMPANY, val(COMPANY_A)), names)).toContain(name);
    expect(say(cmp('eq', COMPANY, val(COMPANY_B)))).toContain('Tak & Plåt <AB>');
    const fields = { [COMPANY]: { name, type: 'reference' as const } };
    expect(say({ op: 'empty', arg: f(COMPANY) }, { fields, variables: {} })).toContain(name);
  });

  it('does not show the name of a variable that has no words', () => {
    for (const name of ['user.id', 'trigger.person']) {
      const sentence = sentenceOf(line(LEAD, 'eq', [{ var: name }]), FIELDS_ONLY, t);
      expectWords(sentence, name);
      expect(sentence).toContain('Lead');
      expect(sentence).not.toContain(name);
    }
  });

  it('does not show the id of an option that is gone', () => {
    const sentence = say(cmp('in', STATUS, [val(OLD_OPTION), val(OPEN)]));
    expect(sentence).toContain('Open');
    expect(sentence).not.toContain(OLD_OPTION);
  });

  it('uses only texts of the catalog, by keys with their namespace', () => {
    const keys = new Map<string, Record<string, unknown> | undefined>();
    const noting = (key: string, values?: Record<string, unknown>): string => {
      keys.set(key, values);
      return t(key, values);
    };
    for (const { when } of KEPT_CASES) {
      for (const names of [FULL, FIELDS_ONLY, NOTHING]) {
        sentenceOf(treeOf(when), names, noting);
        sentenceOf(unseen(treeOf(when)), names, noting);
      }
    }
    sentenceOf({ kind: 'unknown' }, FULL, noting);
    sentenceOf(line(null, 'in', null), FULL, noting);
    roleVariables(noting);
    expect(keys.size).toBeGreaterThan(10);
    for (const [key, values] of keys) {
      expect(key).toMatch(/^(builder:condition|records:list\.op)\./);
      expect(i18n.exists(key, { ...values }), key).toBe(true);
    }
  });
});
