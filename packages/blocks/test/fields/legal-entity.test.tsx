// The field type `legalEntity` in the existing field widgets, the form defaults and the list
// filter (step T14FS01): the plain-id path of `user`, without the people lookup. The company
// picker and the company's name on screen are deferred (autobuild/UI_DEFERRED.md).
import type { ResolvedRecordType } from '@erp/config';
import { act } from 'react';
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
import { fakeRuntime, type Mounted, mount } from '../contract/helpers';

const ENTITY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const field: WidgetField = {
  id: '55555555-5555-4555-8555-555555555555',
  key: 'company',
  type: 'legalEntity',
};

const lookups: string[] = [];
/** A runtime with the people lookup: an `legalEntity` field must never ask it. */
const withPeople = (): BlockRuntime => ({
  ...fakeRuntime([]),
  people: {
    usePeople: (query) => {
      lookups.push(`search:${query}`);
      return { status: 'success', people: [{ id: ENTITY, name: 'A person' }] };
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

describe('legalEntity in the field widgets', () => {
  it('FieldValue shows the id, left to right, without a name lookup', async () => {
    const host = await show(<FieldValue field={field} value={ENTITY} />);
    expect(host.textContent).toBe(ENTITY);
    expect(host.querySelector('[dir="ltr"]')).not.toBeNull();
    expect(lookups).toEqual([]);
  });

  it('FieldInput is a plain text input that stores the lower-case id', async () => {
    const onChange = vi.fn();
    const host = await show(<FieldInput field={field} value={null} onChange={onChange} />);
    const box = host.querySelector('input') as HTMLInputElement;
    expect(box.getAttribute('role')).not.toBe('combobox');
    expect(box.getAttribute('dir')).toBe('ltr');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      set?.call(box, ENTITY.toUpperCase());
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith(ENTITY);
    expect(lookups).toEqual([]);
  });
});

describe('legalEntity in the form defaults and the list filter', () => {
  it('a default that is a UUID fills the field, anything else gives none', () => {
    const type = { id: 't', key: 't', fields: [{ ...field }] } as unknown as ResolvedRecordType;
    const scope = { user: { id: ENTITY }, now: '2030-01-01T00:00:00.000Z' } as never;
    expect(resolveDefaults([{ field: field.id, from: { value: ENTITY } }], type, scope)).toEqual({
      [field.id]: ENTITY,
    });
    expect(resolveDefaults([{ field: field.id, from: { value: 'nope' } }], type, scope)).toEqual(
      {},
    );
  });

  it('the filter offers eq, ne and empty, and reads a lower-case UUID', () => {
    expect(operatorsOf('legalEntity')).toEqual(['eq', 'ne', 'empty', 'notEmpty']);
    const f: FilterField = { id: field.id, type: 'legalEntity' };
    expect(literalOf(f, ` ${ENTITY.toUpperCase()} `)).toBe(ENTITY);
    expect(literalOf(f, 'not-a-company')).toBeUndefined();
    const expr = filterToExpr(
      { combinator: 'and', rules: [{ field: field.id, operator: 'eq', value: ENTITY }] },
      [f],
    );
    expect(expr).toEqual({
      v: 1,
      root: { op: 'eq', left: { field: field.id }, right: { value: ENTITY } },
    });
  });
});
