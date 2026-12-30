// The expression editor: rules of `react-querybuilder` in, an expression of `@erp/records/expr`
// out, and back. An expression the rules cannot show is kept as JSON, never rewritten.
import { type Expr, parseExpr } from '@erp/records/expr';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ExprEditor,
  exprToQuery,
  FormLookupsProvider,
  queryToExpr,
  type RuleField,
} from '../../src';
import {
  click,
  lookups,
  type Mounted,
  mount,
  PRICE,
  QTY,
  STATUS,
  setValue,
  TITLE,
  TYPE,
} from './helpers.tsx';

const fields: RuleField[] = [
  { id: TITLE, type: 'text' },
  { id: QTY, type: 'number' },
  { id: PRICE, type: 'money' },
  { id: STATUS, type: 'choice', options: ['open', 'closed'] },
];

describe('rules and expressions', () => {
  const exprs: Expr[] = [
    { v: 1, root: { op: 'gt', left: { field: QTY }, right: { value: 25 } } },
    { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: TITLE } } } },
    {
      v: 1,
      root: {
        op: 'or',
        args: [
          { op: 'eq', left: { field: STATUS }, right: { value: 'open' } },
          {
            op: 'gte',
            left: { field: PRICE },
            right: { value: { amount: 1050, currency: 'EUR' } },
          },
        ],
      },
    },
    {
      v: 1,
      root: {
        op: 'not',
        arg: {
          op: 'and',
          args: [
            { op: 'contains', left: { field: TITLE }, right: { value: 'abc' } },
            { op: 'lt', left: { field: QTY }, right: { value: 3 } },
          ],
        },
      },
    },
  ];

  it('every expression the rules show comes back as the same expression, and is valid', () => {
    for (const expr of exprs) {
      const query = exprToQuery(expr, fields);
      expect(query, JSON.stringify(expr)).not.toBeNull();
      const back = queryToExpr(query as never, fields);
      expect(back).toEqual(expr);
      expect(() => parseExpr(back)).not.toThrow();
    }
  });

  it('an expression the rules cannot show is null, and so is one of an unknown field', () => {
    const page: Expr = { v: 1, root: { op: 'empty', arg: { var: 'page.item' } } };
    expect(exprToQuery(page, fields)).toBeNull();
    const unknown: Expr = { v: 1, root: { op: 'empty', arg: { field: 'nope' } } };
    expect(exprToQuery(unknown, fields)).toBeNull();
    expect(exprToQuery(undefined, fields)).toEqual({ combinator: 'and', rules: [] });
  });

  it('leaves out rules that are not complete', () => {
    const group = {
      combinator: 'and',
      rules: [
        { field: QTY, operator: 'gt', value: '' },
        { field: TITLE, operator: 'eq', value: 'x' },
      ],
    };
    expect(queryToExpr(group, fields)).toEqual({
      v: 1,
      root: { op: 'eq', left: { field: TITLE }, right: { value: 'x' } },
    });
    expect(queryToExpr({ combinator: 'and', rules: [] }, fields)).toBeUndefined();
  });
});

let view: Mounted;
afterEach(() => view?.unmount());

function Harness({ initial, seen }: { initial: Expr | undefined; seen: (Expr | undefined)[] }) {
  const [value, set] = useState(initial);
  return (
    <FormLookupsProvider lookups={lookups}>
      <ExprEditor
        typeId={TYPE}
        label="Filter"
        value={value}
        onChange={(v) => {
          seen.push(v);
          set(v);
        }}
      />
    </FormLookupsProvider>
  );
}

async function show(initial: Expr | undefined) {
  const seen: (Expr | undefined)[] = [];
  view = mount();
  await view.render(<Harness initial={initial} seen={seen} />);
  return seen;
}
const q = (sel: string) => view.host.querySelector(sel);

describe('the expression editor', () => {
  it('builds an expression from a rule, and none when the rules are gone', async () => {
    const seen = await show(undefined);
    const add = [...view.host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Add condition',
    );
    await click(add);
    await setValue(q('.rule-fields'), QTY);
    await setValue(q('.rule-operators'), 'gt');
    await setValue(q('.rule-value'), '25');
    expect(seen.at(-1)).toEqual({
      v: 1,
      root: { op: 'gt', left: { field: QTY }, right: { value: 25 } },
    });
    const fieldsOffered = [...view.host.querySelectorAll('.rule-fields option')].map(
      (o) => (o as HTMLOptionElement).value,
    );
    expect(fieldsOffered).toEqual([TITLE, QTY, PRICE, STATUS]);
    await click(q('.rule-remove'));
    expect(seen.at(-1)).toBeUndefined();
  });

  it('shows an existing expression as rules', async () => {
    const expr: Expr = { v: 1, root: { op: 'gt', left: { field: QTY }, right: { value: 25 } } };
    const seen = await show(expr);
    expect((q('.rule-fields') as HTMLSelectElement).value).toBe(QTY);
    expect((q('.rule-value') as HTMLInputElement).value).toBe('25');
    expect(q('[data-slot="expr-json-notice"]')).toBeNull();
    expect(seen.at(-1) ?? expr).toEqual(expr);
  });

  it('names every control of a rule with a label, not with a title alone (QU05.38)', async () => {
    await show({ v: 1, root: { op: 'gt', left: { field: QTY }, right: { value: 25 } } });
    const named = [
      ['.ruleGroup-combinators', 'Combine with'],
      ['.rule-fields', 'Field'],
      ['.rule-operators', 'Operator'],
      ['.rule-value', 'Value'],
    ] as const;
    for (const [control, name] of named) {
      const el = q(control) as HTMLSelectElement | HTMLInputElement;
      expect(el.labels?.[0]?.querySelector('span')?.textContent, control).toBe(name);
    }
  });

  it('the button that takes a rule or a group away says so, not "×" (QU05.38)', async () => {
    const rule = { op: 'gt', left: { field: QTY }, right: { value: 25 } } as const;
    const other = { op: 'eq', left: { field: TITLE }, right: { value: 'a' } } as const;
    await show({
      v: 1,
      root: { op: 'and', args: [other, { op: 'or', args: [rule, other] }] },
    });
    const said = (sel: string) => {
      const copy = q(sel)?.cloneNode(true) as Element;
      for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
      return copy.textContent;
    };
    expect(said('.rule-remove')).toBe('Remove condition');
    expect(said('.ruleGroup-remove')).toBe('Remove group');
  });

  it('leaves no name behind where a rule has no value, and sends nothing by itself', async () => {
    const seen = await show({
      v: 1,
      root: {
        op: 'or',
        args: [
          { op: 'empty', arg: { field: TITLE } },
          { op: 'eq', left: { field: STATUS }, right: { value: 'open' } },
          {
            op: 'gte',
            left: { field: PRICE },
            right: { value: { amount: 1050, currency: 'EUR' } },
          },
        ],
      },
    });
    const labels = [...view.host.querySelectorAll('label')];
    expect(labels.length).toBeGreaterThan(0);
    for (const l of labels) expect(l.control, l.textContent ?? '').not.toBeNull();
    expect(view.host.querySelectorAll('.rule-value')).toHaveLength(2);
    expect(seen).toEqual([]);
  });

  it('names every control with a label, not with a title only', async () => {
    await show({
      v: 1,
      root: {
        op: 'and',
        args: [
          { op: 'gt', left: { field: QTY }, right: { value: 25 } },
          { op: 'eq', left: { field: STATUS }, right: { value: 'open' } },
        ],
      },
    });
    const controls = [
      ...view.host.querySelectorAll<HTMLInputElement>('.queryBuilder :is(select, input)'),
    ].filter((control) => !control.closest('.ruleGroup-notToggle'));
    // The switch "Not" of the group stands in a label that is seen.
    const not = view.host.querySelector<HTMLInputElement>('.ruleGroup-notToggle input');
    expect(not?.labels?.[0]?.textContent).toBe('Not');
    // And or or, then the field, the comparison and the value of each of the two rules.
    expect(controls).toHaveLength(7);
    for (const control of controls) {
      const name = control.closest('label')?.querySelector('.sr-only')?.textContent;
      expect(name, control.outerHTML).toBeTruthy();
      expect(name).toBe(control.title);
    }
  });

  it('keeps an expression the rules cannot show as JSON, and checks what is typed there', async () => {
    const page: Expr = { v: 1, root: { op: 'empty', arg: { var: 'page.item' } } };
    const seen = await show(page);
    expect(q('[data-slot="expr-json-notice"]')?.textContent).toMatch(/JSON/);
    expect(q('.queryBuilder')).toBeNull();
    const area = q('textarea');
    expect((area as HTMLTextAreaElement).value).toBe(JSON.stringify(page, null, 2));
    await setValue(area, '{"v":1,"root":{"op":"nope"}}');
    expect(seen).toEqual([]);
    expect(q('[data-slot="field-errors"]')).not.toBeNull();
    const next: Expr = { v: 1, root: { op: 'empty', arg: { var: 'page.other' } } };
    await setValue(area, JSON.stringify(next));
    expect(seen.at(-1)).toEqual(next);
    expect(q('[data-slot="field-errors"]')).toBeNull();
    await setValue(area, '');
    expect(seen.at(-1)).toBeUndefined();
    expect(lookups.recordTypes.length).toBeGreaterThan(0);
  });
});
