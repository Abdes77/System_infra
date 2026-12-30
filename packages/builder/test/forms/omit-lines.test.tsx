// The condition editor with ids that are not offered (`omit`): the choice of fields in the lines
// and in the groups inside them, and a stored condition on such a field, which stays as it is.
import type { Expr, ExprNode } from '@erp/records/expr';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ExprEditor, FormLookupsProvider } from '../../src';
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

let view: Mounted;
afterEach(() => view.unmount());

/** The first field of the type is left out: a new line starts with the first field. */
const OMIT = new Set([TITLE]);
const title: ExprNode = { op: 'eq', left: { field: TITLE }, right: { value: 'x' } };
const qty: ExprNode = { op: 'gt', left: { field: QTY }, right: { value: 1 } };

async function show(initial: Expr | undefined) {
  const seen: (Expr | undefined)[] = [];
  function Held() {
    const [value, set] = useState(initial);
    return (
      <FormLookupsProvider lookups={lookups}>
        <ExprEditor
          typeId={TYPE}
          value={value}
          omit={OMIT}
          onChange={(v) => {
            seen.push(v);
            set(v);
          }}
        />
      </FormLookupsProvider>
    );
  }
  view = mount();
  await view.render(<Held />);
  return seen;
}
const press = (name: string, nth = 0) =>
  click([...view.host.querySelectorAll('button')].filter((b) => b.textContent === name)[nth]);
const selects = () => [...view.host.querySelectorAll<HTMLSelectElement>('.rule-fields')];

describe('fields that are not offered', () => {
  it('are in no line and in no line of a group, and a new line does not start with one', async () => {
    const seen = await show(undefined);
    await press('Add condition');
    await press('Add group');
    if (selects().length < 2) await press('Add condition', 1);
    expect(selects().length).toBe(2);
    for (const select of selects()) {
      expect([...select.options].map((o) => o.value)).toEqual([QTY, PRICE, STATUS]);
      expect(select.value).toBe(QTY);
    }
    const values = () => [...view.host.querySelectorAll('.rule-value')];
    await setValue(values()[0], '1');
    await setValue(values()[1], '2');
    expect(JSON.stringify(seen.at(-1))).toContain(QTY);
    expect(JSON.stringify(seen)).not.toContain(TITLE);
  });

  it.each<[string, ExprNode]>([
    ['alone', title],
    ['beside a field that is offered', { op: 'and', args: [qty, title] }],
    [
      'deep in groups',
      { op: 'or', args: [qty, { op: 'not', arg: { op: 'and', args: [qty, title] } }] },
    ],
    ['asked for empty', { op: 'not', arg: { op: 'empty', arg: { field: TITLE } } }],
  ])('a stored condition on one stays as it is: %s', async (_, root) => {
    const stored: Expr = { v: 1, root };
    const seen = await show(stored);
    expect(selects()).toEqual([]);
    expect(view.host.querySelector('textarea')?.value).toBe(JSON.stringify(stored, null, 2));
    expect(seen).toEqual([]);
  });
});
