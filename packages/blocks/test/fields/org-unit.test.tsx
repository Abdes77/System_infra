// The field type `orgUnit` in the existing field widgets, the form defaults, the list filter and the
// print text (step T12CS03): without the unit lookup and without the people lookup. The picker and
// the unit's name are in ../unit-picker.test.tsx.
import type { ResolvedRecordType } from '@erp/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  FieldInput,
  FieldValue,
  type WidgetField,
} from '../../src';
import { resolveDefaults } from '../../src/blocks/form/model.ts';
import {
  type FilterField,
  filterToExpr,
  literalOf,
  operatorsOf,
} from '../../src/blocks/list/filter.ts';
import type { PrintContext } from '../../src/contract.ts';
import { printValue } from '../../src/fields/printValue.ts';
import { fakeRuntime, type Mounted, mount } from '../contract/helpers';

const UNIT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const field: WidgetField = {
  id: '55555555-5555-4555-8555-555555555555',
  key: 'unit',
  type: 'orgUnit',
};

const lookups: string[] = [];
/** A runtime with the people lookup: an `orgUnit` field must never ask it. */
const withPeople = (): BlockRuntime => ({
  ...fakeRuntime([]),
  people: {
    usePeople: (query) => {
      lookups.push(`search:${query}`);
      return { status: 'success', people: [{ id: UNIT, name: 'A person' }] };
    },
    useNames: (ids) => {
      lookups.push(...ids.map((i) => `name:${i}`));
      return Object.fromEntries(ids.map((i) => [i, 'A person']));
    },
  },
});

let m: Mounted | undefined;
afterEach(() => {
  m?.unmount();
  m = undefined;
  lookups.length = 0;
});
async function show(node: React.ReactNode) {
  m = mount();
  await m.render(
    <BlockRuntimeContext.Provider value={withPeople()}>{node}</BlockRuntimeContext.Provider>,
  );
  return m.host;
}

describe('orgUnit in the field widgets', () => {
  // Without a unit lookup; with one, see ../unit-picker.test.tsx.
  it('FieldValue says that units are switched off, never the id, without a name lookup', async () => {
    const host = await show(<FieldValue field={field} value={UNIT} />);
    expect(host.textContent).toBe('A unit (units are switched off)');
    expect(host.innerHTML).not.toContain(UNIT);
    expect(lookups).toEqual([]);
  });

  it('FieldInput is read-only with the same words and reports no change', async () => {
    const onChange = vi.fn();
    const host = await show(<FieldInput field={field} value={UNIT} onChange={onChange} />);
    const box = host.querySelector('input') as HTMLInputElement;
    expect(box.getAttribute('role')).not.toBe('combobox');
    expect(box.readOnly).toBe(true);
    expect(box.value).toBe('A unit (units are switched off)');
    expect(host.innerHTML).not.toContain(UNIT);
    expect(onChange).not.toHaveBeenCalled();
    expect(lookups).toEqual([]);
  });
});

describe('orgUnit in the form defaults and the list filter', () => {
  it('a default that is a UUID fills the field, anything else gives none', () => {
    const type = { id: 't', key: 't', fields: [{ ...field }] } as unknown as ResolvedRecordType;
    const scope = { user: { id: UNIT }, now: '2030-01-01T00:00:00.000Z' } as never;
    expect(resolveDefaults([{ field: field.id, from: { value: UNIT } }], type, scope)).toEqual({
      [field.id]: UNIT,
    });
    expect(resolveDefaults([{ field: field.id, from: { value: 'nope' } }], type, scope)).toEqual(
      {},
    );
  });

  it('the filter offers eq, ne and empty, and reads a lower-case UUID', () => {
    expect(operatorsOf('orgUnit')).toEqual(['eq', 'ne', 'empty', 'notEmpty']);
    const f: FilterField = { id: field.id, type: 'orgUnit' };
    expect(literalOf(f, ` ${UNIT.toUpperCase()} `)).toBe(UNIT);
    expect(literalOf(f, 'not-a-unit')).toBeUndefined();
    const expr = filterToExpr(
      { combinator: 'and', rules: [{ field: field.id, operator: 'eq', value: UNIT }] },
      [f],
    );
    expect(expr).toEqual({
      v: 1,
      root: { op: 'eq', left: { field: field.id }, right: { value: UNIT } },
    });
  });
});

describe('orgUnit in the print text', () => {
  it('prints the id, without a name lookup', () => {
    const ctx = {
      lang: 'en',
      t: (k: string) => (k === 'field.empty' ? '—' : k),
      label: () => 'A label',
    } as unknown as PrintContext;
    expect(printValue(field, UNIT, ctx)).toBe(UNIT);
    expect(printValue(field, null, ctx)).toBe('—');
  });
});
