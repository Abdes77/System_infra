// Conditions as lines and back (autobuild/steps/TUI02-CONDITION.md, "Pure functions"): `toLines`
// shows a stored condition only when `fromLines` gives the same one again, and `fromLines` never
// answers a smaller condition than the lines on screen. What it builds is checked against the
// engine (`parseRoleCondition`). Specification of TUI02S02b, which may not change it.
import { parseRoleCondition, ROLE_VARIABLES } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { fromLines, roleVariables, toLines } from '../../src/condition/model.ts';
import type { ConditionVariable, Line, Lines } from '../../src/condition/types.ts';
import { i18n } from '../forms/helpers.tsx';
import {
  BODY,
  BRANCH,
  COMPANY,
  COMPANY_A,
  CONTACT_A,
  CONTACT_B,
  CONTACTS,
  DUE,
  EMAIL,
  FIELDS,
  FILE_A,
  FILES,
  KEPT_CASES,
  LEAD,
  MANY_UNITS,
  OPEN,
  OPEN_CASES,
  PERSON_A,
  PRICE,
  QUANTITY,
  REFUSED_CASES,
  RUSH,
  SELLER,
  STATUS,
  TAGS,
  TITLE,
  UNIT_A,
  UNIT_B,
  URGENT,
  VISIT,
  WON,
} from './cases.ts';

const t = (key: string): string => i18n.t(key);
const variables = (): ConditionVariable[] => roleVariables(t);

type Json = Record<string, unknown>;
const doc = (root: unknown): Json => ({ v: 1, root });
const eq = (field: string, value: unknown): Json => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const isOpen = eq(STATUS, OPEN);
const openLine: Line = { field: STATUS, operator: 'eq', value: OPEN };
const wonLine: Line = { field: STATUS, operator: 'eq', value: WON };
const all = (...rules: Lines['rules']): Lines => ({ combinator: 'and', rules });
const any = (...rules: Lines['rules']): Lines => ({ combinator: 'or', rules });

/** `x` with every object in it frozen: a function that changes its argument throws. */
function frozen<T>(x: T): T {
  if (typeof x === 'object' && x !== null && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const member of Object.values(x)) frozen(member);
  }
  return x;
}

describe('roleVariables', () => {
  it('gives the user, the moment and every role variable but the groups', () => {
    const expected = [
      ['user.id', 'value'],
      ['now', 'value'],
      ...ROLE_VARIABLES.filter((v) => v.name !== 'user.groups').map((v) => [v.name, v.kind]),
    ];
    const given = variables().map((v) => [v.name, v.kind]);
    expect(given.sort()).toEqual(expected.sort());
  });

  it('says which may be empty: the units, the units below, the primary unit, the portal record', () => {
    const may = variables().filter((v) => v.mayBeEmpty);
    expect(may.map((v) => v.name).sort()).toEqual([
      'user.orgUnits',
      'user.orgUnitsBelow',
      // Null for every member and for a portal user without a record (vars.ts).
      'user.portalRecord',
      'user.primaryOrgUnit',
    ]);
  });

  const fitting = (name: string): string[] => {
    const variable = variables().find((v) => v.name === name);
    return FIELDS.filter((f) => variable?.fits(f)).map((f) => f.id);
  };
  const people = [LEAD, 'ownerId', 'createdBy', 'updatedBy'];

  it('user.orgUnits fits a unit', () => {
    expect(fitting('user.orgUnits')).toEqual([BRANCH]);
  });
  it('user.orgUnitsBelow fits a unit', () => {
    expect(fitting('user.orgUnitsBelow')).toEqual([BRANCH]);
  });
  it('user.primaryOrgUnit fits a unit', () => {
    expect(fitting('user.primaryOrgUnit')).toEqual([BRANCH]);
  });
  it('user.id fits a person', () => {
    expect(fitting('user.id')).toEqual(people);
  });
  it('user.colleagues fits a person', () => {
    expect(fitting('user.colleagues')).toEqual(people);
  });
  it('user.portalRecord fits a record and a link to one', () => {
    expect(fitting('user.portalRecord')).toEqual([COMPANY, 'id']);
  });
  it('no variable fits a legal entity', () => {
    const seller = FIELDS.find((x) => x.id === SELLER);
    if (!seller) throw new Error('no field of that type');
    expect(variables().filter((v) => v.fits(seller))).toEqual([]);
  });
  it('now fits a date and time', () => {
    expect(fitting('now')).toEqual([VISIT, 'createdAt', 'updatedAt']);
  });

  it('names each in words of its own', () => {
    const labels = variables().map((v) => v.label);
    expect(new Set(labels).size).toBe(7);
    for (const label of labels) expect(label).toMatch(/^[^._:{}]+$/);
  });
});

describe('a stored condition and its lines', () => {
  const shown = KEPT_CASES.filter((c) => c.shown === 'lines');
  const kept = KEPT_CASES.filter((c) => c.shown === 'kept');

  it.each(shown)('comes back as it was: $name', ({ when, fields }) => {
    const lines = toLines(frozen(when), fields, variables());
    if (lines === null) throw new Error('the lines do not show it');
    const back = fromLines(frozen(lines), fields, variables());
    expect(back).toStrictEqual({ status: 'complete', value: when });
    if (back.status === 'complete') expect(() => parseRoleCondition(back.value)).not.toThrow();
  });

  it.each(kept)('is not shown as lines: $name', ({ when, fields }) => {
    expect(toLines(frozen(when), fields, variables())).toBeNull();
  });

  it.each(REFUSED_CASES)('is not shown when the engine refuses it: $name', ({ when }) => {
    expect(toLines(when, FIELDS, variables())).toBeNull();
  });

  it('shows no condition as no line, and nothing else that is no condition', () => {
    expect(toLines(undefined, FIELDS, variables())).toEqual({ combinator: 'and', rules: [] });
    for (const x of [0, '', true, {}, doc(null), doc([]), doc({ op: 'and' })]) {
      expect(toLines(x, FIELDS, variables()), JSON.stringify(x)).toBeNull();
    }
  });

  it('depends on the fields it is given', () => {
    const when = doc({ op: 'and', args: [isOpen, eq(QUANTITY, 1)] });
    expect(toLines(when, FIELDS, variables())).not.toBeNull();
    const fewer = FIELDS.filter((f) => f.id !== QUANTITY);
    expect(toLines(when, fewer, variables())).toBeNull();
    expect(toLines(when, [], variables())).toBeNull();
  });

  it('depends on the variables it is given', () => {
    const when = doc({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });
    expect(toLines(when, FIELDS, variables())).not.toBeNull();
    expect(toLines(when, FIELDS, [])).toBeNull();
  });
});

describe('the form of the lines', () => {
  it('puts a single comparison into a group, with its field, operator and value', () => {
    expect(toLines(doc(isOpen), FIELDS, variables())).toMatchObject({
      combinator: 'and',
      rules: [{ field: STATUS, operator: 'eq', value: OPEN }],
    });
  });

  it('holds a group as a group, in its order', () => {
    const lines = toLines(
      doc({ op: 'or', args: [eq(STATUS, WON), { op: 'and', args: [isOpen, eq(TITLE, 'Roof')] }] }),
      FIELDS,
      variables(),
    );
    expect(lines).toMatchObject({
      combinator: 'or',
      rules: [
        { field: STATUS, value: WON },
        { combinator: 'and', rules: [{ field: STATUS }, { field: TITLE, value: 'Roof' }] },
      ],
    });
  });

  it('has "is not empty" as an operator, not as a negated group', () => {
    const when = doc({ op: 'not', arg: { op: 'empty', arg: { field: COMPANY } } });
    expect(toLines(when, FIELDS, variables())?.rules).toMatchObject([
      { field: COMPANY, operator: 'notEmpty' },
    ]);
  });

  it('holds a variable apart from a text of the same letters', () => {
    const line = (field: string, right: Json) =>
      toLines(doc({ op: 'eq', left: { field }, right }), FIELDS, variables())?.rules[0];
    expect(line('ownerId', { var: 'user.id' })).toMatchObject({ value: { var: 'user.id' } });
    expect(line(TITLE, { value: 'user.id' })).toMatchObject({ value: 'user.id' });
  });

  it('holds the entries of a list as a list, variables among them', () => {
    const right = [{ value: UNIT_A }, { var: 'user.orgUnits' }];
    const when = doc({ op: 'in', left: { field: BRANCH }, right });
    expect(toLines(when, FIELDS, variables())?.rules).toMatchObject([
      { field: BRANCH, operator: 'in', value: [UNIT_A, { var: 'user.orgUnits' }] },
    ]);
  });

  it('holds a date and time as the whole instant, whatever the zone of the browser', () => {
    // `rawOf` cuts the UTC text, which an input reads in the browser's own zone: another instant.
    const at = '2026-03-01T09:30:00.000Z';
    expect(toLines(doc(eq(VISIT, at)), FIELDS, variables())?.rules).toMatchObject([{ value: at }]);
  });
});

/** What a person typed or chose, the condition it stands for, and the same after it is shown again. */
function standsFor(lines: Lines, root: Json): void {
  const complete = { status: 'complete', value: doc(root) };
  expect(fromLines(frozen(lines), FIELDS, variables())).toStrictEqual(complete);
  expect(() => parseRoleCondition(doc(root))).not.toThrow();
  const again = toLines(doc(root), FIELDS, variables());
  if (again === null) throw new Error('the lines do not show it');
  expect(fromLines(again, FIELDS, variables())).toStrictEqual(complete);
}

describe('fromLines on finished edits', () => {
  it('takes a text, without the blanks around it', () => {
    standsFor(all({ field: TITLE, operator: 'contains', value: ' roof ' }), {
      op: 'contains',
      left: { field: TITLE },
      right: { value: 'roof' },
    });
  });

  it('takes a mail address in small letters', () => {
    standsFor(
      all({ field: EMAIL, operator: 'eq', value: 'Info@Nordic.test' }),
      eq(EMAIL, 'info@nordic.test'),
    );
  });

  it('takes a typed number', () => {
    standsFor(all({ field: QUANTITY, operator: 'lte', value: '-2.5' }), {
      op: 'lte',
      left: { field: QUANTITY },
      right: { value: -2.5 },
    });
  });

  it('takes a typed nought', () => {
    standsFor(all({ field: QUANTITY, operator: 'eq', value: '0' }), eq(QUANTITY, 0));
  });

  it('takes an amount with a currency', () => {
    standsFor(all({ field: PRICE, operator: 'gt', value: '10,50 sek' }), {
      op: 'gt',
      left: { field: PRICE },
      right: { value: { amount: 1050, currency: 'SEK' } },
    });
  });

  it('takes a date', () => {
    standsFor(all({ field: DUE, operator: 'ne', value: '2028-02-29' }), {
      op: 'ne',
      left: { field: DUE },
      right: { value: '2028-02-29' },
    });
  });

  it('takes a date and time, typed in the zone of the browser', () => {
    standsFor(all({ field: VISIT, operator: 'lt', value: '2026-07-01T09:30' }), {
      op: 'lt',
      left: { field: VISIT },
      right: { value: new Date('2026-07-01T09:30').toISOString() },
    });
  });

  it('takes yes, chosen from a list', () => {
    standsFor(all({ field: URGENT, operator: 'eq', value: 'true' }), eq(URGENT, true));
  });

  it('takes an id in capitals', () => {
    standsFor(
      all({ field: COMPANY, operator: 'eq', value: COMPANY_A.toUpperCase() }),
      eq(COMPANY, COMPANY_A),
    );
  });

  it('takes "is empty", whatever stayed behind as value', () => {
    standsFor(all({ field: BODY, operator: 'empty', value: 'x' }), {
      op: 'empty',
      arg: { field: BODY },
    });
  });

  it('takes "is not empty", without a value', () => {
    standsFor(all({ field: 'ownerId', operator: 'notEmpty' }), {
      op: 'not',
      arg: { op: 'empty', arg: { field: 'ownerId' } },
    });
  });

  it('takes several typed numbers', () => {
    standsFor(all({ field: QUANTITY, operator: 'in', value: ['1', 2, '3.5'] }), {
      op: 'in',
      left: { field: QUANTITY },
      right: [{ value: 1 }, { value: 2 }, { value: 3.5 }],
    });
  });

  it('takes several texts, one with a comma', () => {
    standsFor(all({ field: TITLE, operator: 'in', value: ['Roof, north', 'Wall'] }), {
      op: 'in',
      left: { field: TITLE },
      right: [{ value: 'Roof, north' }, { value: 'Wall' }],
    });
  });

  it('takes people and variables', () => {
    standsFor(
      all({
        field: 'ownerId',
        operator: 'in',
        value: [{ var: 'user.colleagues' }, PERSON_A, { var: 'user.id' }],
      }),
      {
        op: 'in',
        left: { field: 'ownerId' },
        right: [{ var: 'user.colleagues' }, { value: PERSON_A }, { var: 'user.id' }],
      },
    );
  });

  it('takes several records as a list', () => {
    standsFor(all({ field: CONTACTS, operator: 'hasAll', value: [CONTACT_B, CONTACT_A] }), {
      op: 'hasAll',
      left: { field: CONTACTS },
      right: [{ value: CONTACT_B }, { value: CONTACT_A }],
    });
  });

  it('takes several records joined by commas, as ExprEditor holds them', () => {
    standsFor(all({ field: CONTACTS, operator: 'hasAny', value: `${CONTACT_A},${CONTACT_B}` }), {
      op: 'hasAny',
      left: { field: CONTACTS },
      right: [{ value: CONTACT_A }, { value: CONTACT_B }],
    });
  });

  it('takes an option of several and a file', () => {
    standsFor(
      any(
        { field: TAGS, operator: 'hasAny', value: [RUSH] },
        { field: FILES, operator: 'hasAny', value: [FILE_A] },
      ),
      {
        op: 'or',
        args: [
          { op: 'hasAny', left: { field: TAGS }, right: [{ value: RUSH }] },
          { op: 'hasAny', left: { field: FILES }, right: [{ value: FILE_A }] },
        ],
      },
    );
  });

  it('takes a group of one line for that line', () => {
    standsFor(any(all(openLine)), isOpen);
  });

  it('takes a negated group of one line', () => {
    standsFor({ combinator: 'or', not: true, rules: [openLine] }, { op: 'not', arg: isOpen });
  });

  it('takes a negated group of several lines', () => {
    standsFor(all(openLine, { combinator: 'or', not: true, rules: [wonLine, openLine] }), {
      op: 'and',
      args: [isOpen, { op: 'not', arg: { op: 'or', args: [eq(STATUS, WON), isOpen] } }],
    });
  });

  it('takes a group that says it is not negated', () => {
    standsFor(
      { combinator: 'or', not: false, rules: [openLine, wonLine] },
      { op: 'or', args: [isOpen, eq(STATUS, WON)] },
    );
  });

  it('leaves out what the query builder adds to its rules', () => {
    const rule = { id: 'r-1', path: [0], valueSource: 'value', ...openLine };
    const group = { id: 'g-1', path: [], ...any(rule, { ...wonLine, disabled: false } as Line) };
    expect(fromLines(group as Lines, FIELDS, variables())).toStrictEqual({
      status: 'complete',
      value: doc({ op: 'or', args: [isOpen, eq(STATUS, WON)] }),
    });
  });
});

describe('fromLines on unfinished edits', () => {
  it.each(OPEN_CASES)('hands on no condition: $name', ({ lines, fields, open }) => {
    expect(fromLines(frozen(lines), fields, variables())).toStrictEqual(
      open === 0 ? { status: 'empty' } : { status: 'incomplete', open },
    );
  });

  it.each(OPEN_CASES)('nor in a group beside a finished line: $name', ({ lines, fields, open }) => {
    const change = fromLines(any(openLine, lines), fields, variables());
    expect(change.status).toBe('incomplete');
    expect(change).not.toHaveProperty('value');
    if (open > 0) expect(change).toStrictEqual({ status: 'incomplete', open });
  });
});

describe('what the engine would refuse for its size', () => {
  const deep = (groups: number, inner: Line): Lines =>
    Array.from({ length: groups - 1 }).reduce<Lines>((g) => any(openLine, g), all(openLine, inner));
  const myUnits: Line = { field: BRANCH, operator: 'in', value: [{ var: 'user.orgUnitsBelow' }] };
  const many = (n: number): Lines['rules'] =>
    Array.from({ length: n }, (_, i) => ({ field: QUANTITY, operator: 'eq', value: i }));

  const refuses = (lines: Lines): void => {
    const change = fromLines(lines, FIELDS, variables());
    expect(change.status).toBe('incomplete');
    if (change.status === 'incomplete') expect(change.open).toBeGreaterThanOrEqual(1);
    expect(change).not.toHaveProperty('value');
  };
  const takes = (lines: Lines): void => {
    const change = fromLines(lines, FIELDS, variables());
    expect(change.status).toBe('complete');
    if (change.status === 'complete') expect(() => parseRoleCondition(change.value)).not.toThrow();
  };

  it('is not finished: 101 lines in one group', () => {
    refuses(any(...many(101)));
  });
  it('is not finished: more than 200 lines and groups', () => {
    refuses(all(any(...many(100)), any(...many(98))));
  });
  it('is not finished: a line at the eleventh level', () => {
    refuses(deep(10, wonLine));
  });
  it('is not finished: a list variable at the tenth level', () => {
    refuses(deep(9, myUnits));
  });

  it('is not finished: a line at the tenth level, with a list variable at the second', () => {
    // Without a unit the engine keeps the whole condition one level deeper (vars.ts,
    // `expandRoleVarsChecked`), wherever the variable stands.
    refuses(all(myUnits, deep(8, wonLine)));
  });

  it('is finished: 100 lines in one group', () => {
    takes(any(...many(100)));
  });
  it('is finished: 200 lines and groups', () => {
    takes(all(any(...many(100)), any(...many(97))));
  });
  it('is finished: a line at the tenth level', () => {
    takes(deep(9, wonLine));
  });
  it('is finished: a list variable at the eighth level', () => {
    takes(deep(7, myUnits));
  });
  it('is finished: a list variable at the ninth level', () => {
    takes(deep(8, myUnits));
  });
  it('is finished: 200 entries', () => {
    takes(all({ field: BRANCH, operator: 'in', value: MANY_UNITS.slice(0, 200) }));
  });
});

describe('variables of another caller', () => {
  // Names only the caller's own server knows: neither `parseExpr` nor `parseRoleCondition` does.
  const own = (name: string, more: Partial<ConditionVariable>): ConditionVariable => ({
    name,
    kind: 'value',
    label: name,
    mayBeEmpty: false,
    fits: (f) => f.type === 'user',
    ...more,
  });
  const theirs = [
    own('trigger.person', {}),
    own('trigger.lead', { mayBeEmpty: true }),
    own('trigger.team', { kind: 'list' }),
  ];
  const line = (operator: string, value: unknown): Lines => all({ field: LEAD, operator, value });
  const left = { field: LEAD };

  const bothWays = (lines: Lines, root: Json): void => {
    const complete = { status: 'complete', value: doc(root) };
    expect(fromLines(lines, FIELDS, theirs)).toStrictEqual(complete);
    const shown = toLines(doc(root), FIELDS, theirs);
    if (shown === null) throw new Error('the lines do not show it');
    expect(fromLines(shown, FIELDS, theirs)).toStrictEqual(complete);
  };
  const neither = (op: string, name: string): void => {
    const right = { var: name };
    const change = fromLines(line(op, right), FIELDS, theirs);
    expect(change).toStrictEqual({ status: 'incomplete', open: 1 });
    expect(toLines(doc({ op, left, right }), FIELDS, theirs)).toBeNull();
  };

  it('go both ways: a value', () => {
    const right = { var: 'trigger.person' };
    bothWays(line('eq', right), { op: 'eq', left, right });
  });
  it('go both ways: is not, with a value that is never empty', () => {
    const right = { var: 'trigger.person' };
    bothWays(line('ne', right), { op: 'ne', left, right });
  });
  it('go both ways: a list among ids', () => {
    const team = { var: 'trigger.team' };
    const right = [team, { value: PERSON_A }];
    bothWays(line('in', [team, PERSON_A]), { op: 'in', left, right });
  });
  it('keep to the same rules: is not, with a value that may be empty', () => {
    neither('ne', 'trigger.lead');
  });
  it('keep to the same rules: a list variable in a comparison', () => {
    neither('eq', 'trigger.team');
  });
  it('keep to the same rules: a variable of another caller', () => {
    neither('eq', 'user.id');
  });
});

describe('any condition at all', () => {
  /** The same numbers in every run (mulberry32). */
  function numbers(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('is shown exactly or not at all', () => {
    const next = numbers(20261223);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)] as T;
    const values = [
      ...[
        'Roof',
        ' x',
        '',
        'true',
        '7',
        'A@b.test',
        OPEN,
        WON,
        RUSH,
        'opt_old',
        7,
        -0.5,
        true,
        false,
      ],
      ...['2026-03-01', '2026-3-1', '2026-03-01T09:30:00.000Z', '2026-03-01T09:30', PERSON_A],
      ...[UNIT_A, UNIT_B.toUpperCase(), COMPANY_A, CONTACT_A, { amount: 1, currency: 'EUR' }],
    ].map((value) => ({ value }));
    const names = [...ROLE_VARIABLES.map((v) => v.name), 'user.id', 'now', 'today'];
    const operand = (): Json => (next() < 0.7 ? pick(values) : { var: pick(names) });
    const left = (): Json => (next() < 0.95 ? { field: pick(FIELDS).id } : operand());
    const node = (depth: number): Json => {
      const x = next();
      if (depth < 4 && x < 0.2) {
        const args = Array.from({ length: Math.floor(next() * 4) }, () => node(depth + 1));
        return { op: pick(['and', 'or']), args };
      }
      if (depth < 4 && x < 0.3) return { op: 'not', arg: node(depth + 1) };
      if (x < 0.4) return { op: 'empty', arg: left() };
      if (x < 0.6) {
        const right = Array.from({ length: 1 + Math.floor(next() * 3) }, operand);
        return { op: pick(['in', 'hasAny', 'hasAll']), left: left(), right };
      }
      const ops = ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'contains', 'startsWith'];
      return { op: pick(ops), left: left(), right: operand() };
    };
    let shown = 0;
    for (let i = 0; i < 5000; i++) {
      const when = doc(node(1));
      const lines = toLines(when, FIELDS, variables());
      if (lines === null) continue;
      shown += 1;
      const back = fromLines(lines, FIELDS, variables());
      expect(back, JSON.stringify(when)).toStrictEqual({ status: 'complete', value: when });
      expect(() => parseRoleCondition(when), JSON.stringify(when)).not.toThrow();
    }
    expect(shown).toBeGreaterThan(200);
  });
});
