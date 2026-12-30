// The list's filter on a unit field (step TUI02S04b): the value is chosen from the tree of units,
// the operators and the expression stay as they were.
import type { ResolvedRecordType } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockRuntimeContext, type UnitsState, unitOptions } from '../../src';
import { FILTER_DELAY_MS, FilterEditor } from '../../src/blocks/list/FilterEditor.tsx';
import { filterableFields } from '../../src/blocks/list/query.ts';
import { fakeRuntime, type Mounted, mount } from '../contract/helpers.tsx';
import { click, itemType, setValue, TYPE, wait } from './helpers.tsx';

const UNIT_FIELD = '0190a2c4-0000-7000-8000-000000000016';
const OSLO = '0190a2c4-0000-7000-8000-000000000021';
const units: UnitsState = {
  status: 'success',
  units: unitOptions([{ id: OSLO, parentId: null, name: { en: 'Oslo' }, archived: false }], 'en'),
  refetch: () => {},
};
const base = itemType();
const type = {
  ...base,
  fields: [
    {
      id: UNIT_FIELD,
      key: 'x_unit',
      typeId: TYPE,
      type: 'orgUnit',
      name: { en: 'Unit' },
      order: 1,
      // A member who may not change the field still filters by it.
      readonly: true,
    },
    ...base.fields,
  ],
} as ResolvedRecordType;

let view: Mounted;
const onChange = vi.fn();
beforeEach(() => {
  view = mount();
});
afterEach(() => {
  view.unmount();
  onChange.mockReset();
});

async function show(withLookup: boolean) {
  await view.render(
    <BlockRuntimeContext.Provider
      value={{
        ...fakeRuntime([]),
        ...(withLookup ? { orgUnits: { useUnits: () => units } } : {}),
      }}
    >
      <FilterEditor fields={filterableFields(type)} onChange={onChange} />
    </BlockRuntimeContext.Provider>,
  );
}
const q = <T extends Element>(sel: string) => view.host.querySelector(sel) as T;
async function addRule(operator: string) {
  await click(q<HTMLButtonElement>('.ruleGroup-addRule'));
  await setValue(q<HTMLSelectElement>('select.rule-fields'), UNIT_FIELD);
  await setValue(q<HTMLSelectElement>('select.rule-operators'), operator);
  expect(q('select.rule-operators').closest('label')?.textContent).toContain('Operator');
}

describe('the filter on a unit field', () => {
  it.each(['eq', 'ne'])('chooses the unit of %s from the tree', async (op) => {
    await show(true);
    await addRule(op);
    const box = q<HTMLInputElement>('input[role=combobox]');
    expect(box.getAttribute('aria-label')).toBe('Value');
    expect(view.host.querySelector('input.rule-value')).toBeNull();
    act(() => box.focus());
    await click(q<HTMLElement>('[role=option]'));
    await wait(FILTER_DELAY_MS + 20);
    expect(onChange).toHaveBeenLastCalledWith({
      v: 1,
      root: { op, left: { field: UNIT_FIELD }, right: { value: OSLO } },
    });
    expect(q('[data-slot=unit-selected]').textContent).toBe('Oslo');
    expect(view.host.textContent).not.toContain(OSLO);
  });

  it('has no value for empty and not empty', async () => {
    await show(true);
    await addRule('empty');
    expect(view.host.querySelector('input[role=combobox]')).toBeNull();
    await setValue(q<HTMLSelectElement>('select.rule-operators'), 'notEmpty');
    expect(view.host.querySelector('input[role=combobox]')).toBeNull();
  });

  it('is read-only with the words while units are switched off', async () => {
    await show(false);
    await addRule('eq');
    const box = q<HTMLInputElement>('[data-type=orgUnit] input');
    expect(box.readOnly).toBe(true);
    expect(box.getAttribute('aria-label')).toBe('Value');
    expect(box.placeholder).toBe('Units are switched off');
  });
});
