// A field of a type this build does not know, as after a rollback to an older build: whoever
// edits a condition (the role editor hands over every field) must still get the editor.
import type { Expr } from '@erp/records/expr';
import type { FieldTypeKey } from '@erp/records/model';
import { afterEach, expect, it } from 'vitest';
import { ExprEditor, FormLookupsProvider, queryToExpr, type RuleField } from '../../src';
import { operatorsOf } from '../../src/forms/expr-rules.ts';
import { lookups, type Mounted, mount, QTY, setValue, TYPE } from './helpers.tsx';

const NEWER = '0190a2c4-0000-7000-8000-000000000033';
const type = 'constructor' as FieldTypeKey;
const fields: RuleField[] = [
  { id: QTY, type: 'number' },
  { id: NEWER, type },
];

const withNewer = {
  ...lookups,
  recordTypes: lookups.recordTypes.map((r) =>
    r.id === TYPE ? { ...r, fields: [...r.fields, { id: NEWER, type, name: { en: 'Newer' } }] } : r,
  ),
};

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

it('can only be asked whether it is empty', () => {
  expect(operatorsOf(type)).toEqual(['empty', 'notEmpty']);
  const line = (operator: string) => ({
    combinator: 'and',
    rules: [{ field: NEWER, operator, value: 'x' }],
  });
  expect(queryToExpr(line('eq'), fields)).toBeUndefined();
  expect(queryToExpr(line('empty'), fields)?.root).toEqual({ op: 'empty', arg: { field: NEWER } });
});

it('does not take the condition editor off the screen', async () => {
  view = mount();
  const value: Expr = {
    v: 1,
    root: { op: 'gt', left: { field: QTY }, right: { value: 2 } },
  };
  await view.render(
    <FormLookupsProvider lookups={withNewer}>
      <ExprEditor typeId={TYPE} value={value} onChange={() => {}} />
    </FormLookupsProvider>,
  );
  const field = [...view.host.querySelectorAll('select')].find((s) =>
    [...s.options].some((o) => o.value === NEWER),
  );
  expect(field).toBeTruthy();
  await setValue(field as HTMLSelectElement, NEWER);
  const operators = [...view.host.querySelectorAll('select')].at(-1);
  expect([...(operators?.options ?? [])].map((o) => o.value)).toEqual(['empty', 'notEmpty']);
});
