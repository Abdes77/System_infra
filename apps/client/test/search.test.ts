// The helpers of the search box (step S099): which page opens a found record, and what a result
// is called.
import { describe, expect, it } from 'vitest';
import { detailHref, titleOf } from '../src/views/search.tsx';

const TYPE = '0190f200-0000-7000-8000-000000000103';
const page = (id: string, params: string[], root: unknown) =>
  ({
    id,
    key: id,
    title: { en: id },
    params: params.map((name) => ({ name })),
    vars: [],
    root,
  }) as never;
const detail = (typeId: string, variable: string) => ({
  id: 'b1',
  type: 'detail',
  v: 1,
  settings: { typeId, recordId: { var: variable } },
});

describe('detailHref', () => {
  it('finds the page whose detail block shows the type, also inside slots', () => {
    const pages = [
      page('p-list', [], { id: 'r', type: 'list', v: 1, settings: { typeId: TYPE } }),
      page('p-other', ['item'], detail('0190f200-0000-7000-8000-000000000999', 'page.item')),
      page('p-deal', ['item'], {
        id: 'tabs',
        type: 'tabs',
        v: 1,
        settings: {},
        slots: { details: [detail(TYPE, 'page.item')] },
      }),
    ];
    expect(detailHref(pages, TYPE, 'rec 1')).toBe('/p/p-deal?item=rec%201');
  });

  it('gives null without a page that takes the record from one of its parameters', () => {
    expect(detailHref([page('p', [], detail(TYPE, 'page.item'))], TYPE, 'x')).toBeNull();
    expect(detailHref([page('p', ['item'], detail(TYPE, 'vars.item'))], TYPE, 'x')).toBeNull();
    expect(detailHref([], TYPE, 'x')).toBeNull();
  });
});

describe('titleOf', () => {
  const type = {
    labelFieldId: 'f-name',
    fields: [{ id: 'f-note' }, { id: 'f-name' }],
  } as never;
  const row = (values: Record<string, unknown>) => ({ id: 'r1', values }) as never;

  it('uses the label field, then the first text value, then the id', () => {
    expect(titleOf(type, row({ 'f-name': 'Acme', 'f-note': 'n' }))).toBe('Acme');
    expect(titleOf(type, row({ 'f-note': 'only a note' }))).toBe('only a note');
    expect(titleOf(type, row({}))).toBe('r1');
    expect(titleOf(undefined, row({ x: 'y' }))).toBe('r1');
  });
});
