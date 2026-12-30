// The filter of a view: every line it can show goes into the editor and comes back as the same
// JSON, and an unfinished one gives no expression.
import type { Expr, ExprNode } from '@erp/records/expr';
import { parseExpr } from '@erp/records/expr';
import { FIELD_TYPES, type FieldTypeKey, SYSTEM_FIELDS } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { fromLines, toLines } from '../../src/condition/model.ts';
import type { ConditionVariable, Line, Lines } from '../../src/condition/types.ts';
import { sentenceOf, treeOf } from '../../src/condition/words.ts';
import type { PickerRecordType } from '../../src/forms/context.tsx';
import {
  viewFilterFields,
  viewFilterNames,
  viewFilterVariables,
} from '../../src/views-editor/condition.ts';

const uuid = (n: number) => `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`;
const t = (key: string, values?: Record<string, unknown>) =>
  values?.name === undefined ? key : `${key} ${values.name}`;

const TYPES = Object.keys(FIELD_TYPES) as FieldTypeKey[];
const idOfType = (type: FieldTypeKey) => uuid(100 + TYPES.indexOf(type));
const OPTIONS = [{ id: 'open', label: { en: 'Open' } }, { id: 'closed' }];
const RECORDS: PickerRecordType = {
  id: uuid(1),
  name: { en: 'Deal' },
  fields: [
    ...TYPES.map((type) => ({
      id: idOfType(type),
      type,
      name: { en: type },
      ...(type === 'choice' || type === 'multiChoice' ? { options: OPTIONS } : {}),
    })),
    { id: uuid(2), type: 'number', name: { en: 'Shown' }, mode: 'read' },
    { id: uuid(3), type: 'colour' as FieldTypeKey, name: { en: 'Colour' } },
    { id: uuid(4), type: 'number', name: { en: 'Stored' }, mode: 'save' },
    { id: uuid(5), type: 'number', name: { en: 'By job' }, mode: 'job' },
  ],
};

const fields = viewFilterFields(RECORDS, t, 'en');
/** As `ViewFilter` hands them on once the workspace has said its currency. */
const withCurrency = fields.map((f) =>
  f.type === 'money' ? { ...f, options: [{ id: 'SEK' }] } : f,
);
const variables = viewFilterVariables(['deal'], undefined, t);

/** Two values of each type, as they are stored. */
const VALUES: Record<FieldTypeKey, unknown[]> = {
  text: ['Anna', 'Bo'],
  longText: ['Anna', 'Bo'],
  number: [0, -2.5],
  money: [
    { amount: 1050, currency: 'EUR' },
    { amount: -5, currency: 'JPY' },
  ],
  date: ['2028-02-29', '2026-01-01'],
  dateTime: ['2026-03-01T09:30:00.000Z', '2026-12-31T23:59:59.999Z'],
  boolean: [true, false],
  choice: ['open', 'closed'],
  multiChoice: ['open', 'closed'],
  reference: [uuid(11), uuid(12)],
  user: [uuid(13), uuid(14)],
  email: ['a@example.com', 'b@example.com'],
  phone: ['+46 1', '+46 2'],
  url: ['https://a.example', 'https://b.example'],
  multiReference: [uuid(15), uuid(16)],
  attachment: [uuid(17), uuid(18)],
  orgUnit: [uuid(19), uuid(20)],
  legalEntity: [uuid(21), uuid(22)],
};

const doc = (root: ExprNode): Expr => ({ v: 1, root });

/** Every node the lines can show for one field: each operator, a value and each fitting variable. */
function nodesOf(field: (typeof fields)[number]): ExprNode[] {
  const left = { field: field.id };
  const [a, b] = VALUES[field.type].map((value) => ({ value })) as [never, never];
  const fitting = variables.filter((v) => v.fits(field)).map((v) => ({ var: v.name }) as never);
  const out: ExprNode[] = [
    { op: 'empty', arg: left },
    { op: 'not', arg: { op: 'empty', arg: left } },
  ];
  for (const op of FIELD_TYPES[field.type].ops) {
    if (op === 'in') {
      out.push({ op, left, right: [a, b] });
      if (fitting.length > 0) out.push({ op, left, right: [...fitting, a] });
    } else if (op === 'hasAny' || op === 'hasAll') {
      out.push({ op, left, right: [a, b] });
    } else {
      out.push({ op, left, right: a });
      if (op !== 'contains' && op !== 'startsWith') {
        for (const right of fitting) out.push({ op, left, right });
      }
    }
  }
  return out;
}

const comesBack = (expr: Expr) => {
  expect(() => parseExpr(expr)).not.toThrow();
  const lines = toLines(expr, withCurrency, variables);
  expect(lines, JSON.stringify(expr)).not.toBeNull();
  expect(fromLines(lines as Lines, withCurrency, variables)).toEqual({
    status: 'complete',
    value: expr,
  });
};

describe('the fields of a view filter', () => {
  it('QU05.54 are the type’s own without the read ones, then the system fields', () => {
    expect(fields.map((f) => f.id)).toEqual([
      ...TYPES.map(idOfType),
      uuid(4),
      uuid(5),
      'id',
      'ownerId',
      'createdAt',
      'createdBy',
      'updatedAt',
      'updatedBy',
    ]);
    expect(fields.find((f) => f.id === 'id')).toEqual({
      id: 'id',
      type: 'reference',
      name: 'records:list.system.id',
      targetTypeId: RECORDS.id,
    });
    for (const f of fields.slice(-6)) {
      expect(f.type).toBe(SYSTEM_FIELDS[f.id as keyof typeof SYSTEM_FIELDS].type);
    }
    expect(fields.find((f) => f.id === idOfType('choice'))?.options).toBe(OPTIONS);
  });

  it('QU05.54 a type this build does not know is not offered; its stored line is kept', () => {
    const expr = doc({ op: 'eq', left: { field: uuid(3) }, right: { value: 'red' } });
    expect(fields.some((f) => f.id === uuid(3))).toBe(false);
    expect(toLines(expr, fields, variables)).toBeNull();
    const names = viewFilterNames(RECORDS, variables, t, 'en');
    expect(names.fields[uuid(3)]?.name).toBe('Colour');
    expect(() => sentenceOf(treeOf(expr), names, t)).not.toThrow();
  });
});

describe('the variables of a view filter', () => {
  const fitsOf = (name: string) =>
    TYPES.filter((type) =>
      variables.find((v) => v.name === name)?.fits({ id: '', type, name: '' }),
    );

  it('QU05.54 fit the fields they can be compared with, and none may be empty', () => {
    expect(variables.map((v) => v.name)).toEqual(['user.id', 'today', 'now', 'page.deal']);
    expect(variables.every((v) => v.kind === 'value' && !v.mayBeEmpty)).toBe(true);
    expect(fitsOf('user.id')).toEqual(['user']);
    expect(fitsOf('today')).toEqual(['date']);
    expect(fitsOf('now')).toEqual(['dateTime']);
    expect(fitsOf('page.deal')).toEqual(
      TYPES.filter((type) => FIELD_TYPES[type].ops.includes('eq')),
    );
    expect(fitsOf('page.deal')).not.toContain('longText');
    expect(variables.at(-1)?.label).toBe('builder:forms.valueKind.pageNamed deal');
  });

  it('QU05.54 hold the parameters the stored filter names, once each', () => {
    const stored = doc({
      op: 'or',
      args: [
        { op: 'not', arg: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'page.owner' } } },
        {
          op: 'in',
          left: { field: 'id' },
          right: [{ var: 'page.deal' }, { var: 'page.other' }],
        },
      ],
    });
    expect(viewFilterVariables(['deal', 'deal'], stored, t).map((v) => v.name)).toEqual([
      'user.id',
      'today',
      'now',
      'page.deal',
      'page.other',
      'page.owner',
    ]);
  });
});

describe('the lines and the stored filter', () => {
  it('QU05.54 every field type, operator, system field and variable comes back the same', () => {
    let count = 0;
    for (const field of withCurrency) {
      for (const node of nodesOf(field)) {
        comesBack(doc(node));
        count += 1;
      }
    }
    expect(count).toBeGreaterThan(200);
  });

  it('QU05.54 lines joined by all and any, negated and in groups, come back the same', () => {
    const line = (value: number): ExprNode => ({
      op: 'eq',
      left: { field: idOfType('number') },
      right: { value },
    });
    comesBack(doc({ op: 'and', args: [line(1), { op: 'or', args: [line(2), line(3)] }] }));
    comesBack(doc({ op: 'not', arg: { op: 'or', args: [line(1), line(2)] } }));
  });

  it('QU05.55 a variable right of "contains" is not shown as lines, so never rewritten', () => {
    const expr = doc({
      op: 'contains',
      left: { field: idOfType('text') },
      right: { var: 'page.deal' },
    });
    expect(toLines(expr, withCurrency, variables)).toBeNull();
  });

  const done: Line = { field: idOfType('text'), operator: 'eq', value: 'Anna' };
  const open: Line = { field: idOfType('number'), operator: 'gt', value: '' };
  const read = (lines: Lines, vars: readonly ConditionVariable[] = variables) =>
    fromLines(lines, withCurrency, vars);

  it('QU05.54 an unfinished line, alone, beside others or in a group, gives no expression', () => {
    const cases: Lines[] = [
      { combinator: 'and', rules: [open] },
      { combinator: 'and', rules: [done, open] },
      { combinator: 'or', rules: [done, open] },
      { combinator: 'and', rules: [done, { combinator: 'or', rules: [done, open] }] },
      { combinator: 'and', rules: [done, { combinator: 'and', rules: [] }] },
      { combinator: 'and', not: true, rules: [open, done] },
      { combinator: 'and', rules: [done, { ...done, value: { var: 'today' } }] },
    ];
    for (const lines of cases) expect(read(lines)).toEqual({ status: 'incomplete', open: 1 });
    expect(read({ combinator: 'and', rules: [] })).toEqual({ status: 'empty' });
  });

  it('QU05.54 an amount is read in the workspace currency, never in a guessed one', () => {
    const price = (value: string): Lines => ({
      combinator: 'and',
      rules: [{ field: idOfType('money'), operator: 'gt', value }],
    });
    const complete = (amount: number, currency: string) => ({
      status: 'complete',
      value: doc({
        op: 'gt',
        left: { field: idOfType('money') },
        right: { value: { amount, currency } },
      }),
    });
    // No answer yet, or a workspace that says no currency: the fields carry none.
    for (const unknown of [fields, fields.map((f) => ({ ...f, options: [] }))]) {
      expect(fromLines(price('100'), unknown, variables)).toEqual({
        status: 'incomplete',
        open: 1,
      });
      expect(fromLines(price('100 gbp'), unknown, variables)).toEqual(complete(10000, 'GBP'));
    }
    expect(read(price('100'))).toEqual(complete(10000, 'SEK'));
    expect(read(price('100 EUR'))).toEqual(complete(10000, 'EUR'));
    expect(read(price(''))).toEqual({ status: 'incomplete', open: 1 });
  });
});
