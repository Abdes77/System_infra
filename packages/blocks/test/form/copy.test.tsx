// Block `form` in mode create takes values from other records (`copyFrom`): the pure functions
// behind it, and the component with one source record served per type.
import type { BlockNode, ResolvedField, ResolvedRecordType } from '@erp/config';
import type { RecordRow, Values } from '@erp/records/model';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { copiedValues, startingValues } from '../../src/blocks/form/copy.ts';
import { formBlock } from '../../src/blocks/form/definition.ts';
import type { CopySource } from '../../src/blocks/form/settings.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  click,
  type FormRuntime,
  formRuntime,
  formType,
  PRICE,
  QTY,
  row,
  SECRET,
  STATUS,
  setValue,
  TITLE,
  TYPE,
  wait,
} from './helpers.tsx';

const DEAL_TYPE = '0190a2c4-0000-7000-8000-0000000000c1';
const COMPANY_TYPE = '0190a2c4-0000-7000-8000-0000000000c2';
const DEAL = row(21).id;
const COMPANY = row(22).id;
const REF = '0190a2c4-0000-7000-8000-000000000024';
const LOCKED = '0190a2c4-0000-7000-8000-000000000025';
const TAGS = '0190a2c4-0000-7000-8000-000000000029';
const ENTITY = '0190a2c4-0000-7000-8000-00000000002c';
const D_NAME = '0190a2c4-0000-7000-8000-0000000000d1';
const D_COMPANY = '0190a2c4-0000-7000-8000-0000000000d2';
const D_AMOUNT = '0190a2c4-0000-7000-8000-0000000000d3';
const D_TAGS = '0190a2c4-0000-7000-8000-0000000000d4';
const D_HIDDEN = '0190a2c4-0000-7000-8000-0000000000d5';
const D_QTY = '0190a2c4-0000-7000-8000-0000000000d6';
const OTHER = row(30).id;

const field = (id: string, type: string, extra: Record<string, unknown> = {}): ResolvedField =>
  ({
    id,
    key: `x_${id.slice(-2)}`,
    typeId: TYPE,
    type,
    name: { en: `F${id.slice(-2)}` },
    order: 100,
    readonly: false,
    ...extra,
  }) as ResolvedField;

/** The item type with a reference, a read-only, a multi choice and a type this branch lacks. */
function type(): ResolvedRecordType {
  const base = formType();
  return {
    ...base,
    fields: [
      ...base.fields,
      field(REF, 'reference'),
      field(LOCKED, 'text', { readonly: true }),
      field(TAGS, 'multiChoice', { options: [{ id: 'a', label: { en: 'A' } }] }),
      field(ENTITY, 'legalEntity'),
    ],
  } as ResolvedRecordType;
}

const source = (values: Values): RecordRow => ({ ...row(21), values });
const from = (fields: [string, string][], typeId = DEAL_TYPE, page = 'page.deal'): CopySource => ({
  typeId,
  recordId: { var: page },
  fields: fields.map(([f, to]) => ({ from: f, to })),
});

const dealValues: Values = {
  [D_NAME]: 'Big deal',
  [D_COMPANY]: OTHER,
  [D_AMOUNT]: { amount: 12500, currency: 'EUR' },
  [D_TAGS]: ['a'],
};

describe('copiedValues', () => {
  const copy = (pairs: [string, string][], values: Values = dealValues) =>
    copiedValues([from(pairs)], [source(values)], type());

  it('copies a reference, a text, money and a multiple choice', () => {
    expect(
      copy([
        [D_COMPANY, REF],
        [D_NAME, TITLE],
        [D_AMOUNT, PRICE],
        [D_TAGS, TAGS],
      ]),
    ).toEqual({
      [REF]: OTHER,
      [TITLE]: 'Big deal',
      [PRICE]: { amount: 12500, currency: 'EUR' },
      [TAGS]: ['a'],
    });
  });

  it('gives nothing for a hidden or empty source field and a value that does not fit', () => {
    expect(copy([[D_HIDDEN, TITLE]])).toEqual({});
    expect(copy([[D_NAME, TITLE]], { [D_NAME]: '' })).toEqual({});
    expect(copy([[D_NAME, QTY]])).toEqual({});
    expect(copy([[D_NAME, REF]])).toEqual({});
    expect(copy([[D_NAME, PRICE]])).toEqual({});
    expect(copy([[D_AMOUNT, TITLE]])).toEqual({});
    expect(copy([[D_TAGS, STATUS]])).toEqual({});
  });

  it('gives nothing to a hidden, read-only or unknown-typed target', () => {
    expect(
      copy([
        [D_NAME, SECRET],
        [D_NAME, LOCKED],
        [D_NAME, ENTITY],
      ]),
    ).toEqual({});
  });

  it('takes the first source that gives a value for a field', () => {
    const list = [from([[D_NAME, TITLE]]), from([[D_NAME, TITLE]]), from([[D_NAME, TITLE]])];
    expect(
      copiedValues(list, [null, source({ [D_NAME]: 'B' }), source({ [D_NAME]: 'C' })], type()),
    ).toEqual({ [TITLE]: 'B' });
    expect(copiedValues(undefined, [], type())).toEqual({});
  });

  it('joins typed over copied over default', () => {
    expect(startingValues({ a: null }, { a: 'c', b: 'c' }, { a: 'd', b: 'd', c: 'd' })).toEqual({
      a: null,
      b: 'c',
      c: 'd',
    });
  });

  it('QU05.8: takes the default formula last, after typed, copied and default', () => {
    const f = { a: 'f', b: 'f', c: 'f', d: 'f' };
    expect(startingValues({ a: 't' }, { a: 'c', b: 'c' }, { a: 'd', b: 'd', c: 'd' }, f)).toEqual({
      a: 't',
      b: 'c',
      c: 'd',
      d: 'f',
    });
  });

  it('QU05.8: a cleared field gets no default formula, one nobody touched does', () => {
    const f = { a: 'f', b: 'f' };
    expect(startingValues({ a: null }, {}, {}, f)).toStrictEqual({ a: null, b: 'f' });
    expect(startingValues({ a: '' }, {}, {}, f)).toStrictEqual({ a: '', b: 'f' });
  });

  it('QU05.8: answers as before when no default formula is given', () => {
    const sources = [{ a: null }, { b: 'c' }, { b: 'd', c: 'd' }] as const;
    expect(startingValues(...sources)).toStrictEqual({ a: null, b: 'c', c: 'd' });
    expect(startingValues(...sources, {})).toStrictEqual(startingValues(...sources));
    expect(startingValues({}, {}, {})).toStrictEqual({});
  });
});

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b3';
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: NODE_ID, type: 'form', v: 1, settings }) as BlockNode;

interface Served {
  status: 'pending' | 'success' | 'error';
  row: RecordRow | null;
}

let view: Mounted;
let registry: BlockRegistry;
let rt: FormRuntime;
let served: Record<string, Served>;
let reads: [string, string][];

beforeAll(async () => {
  await formBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  rt = formRuntime({ type: type(), page: { deal: DEAL, company: COMPANY, none: null } });
  served = { [DEAL_TYPE]: { status: 'success', row: source(dealValues) } };
  reads = [];
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

async function show(settings: Record<string, unknown>) {
  const runtime: BlockRuntime = {
    ...rt.runtime,
    useRecord(typeId, id) {
      if (id) reads.push([typeId, id]);
      const at = id ? served[typeId] : undefined;
      return {
        status: at?.status ?? 'success',
        row: at?.row ?? null,
        error: null,
        refetch: () => {},
      };
    },
  };
  await view.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary registry={registry} node={node(settings)} emit={vi.fn()} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !view.host.querySelector('[data-slot="form-block"]'); i++) {
    await wait(10);
  }
}
const q = (sel: string) => view.host.querySelector(sel);
const input = (id: string) => q(`[data-field="${id}"] input, [data-field="${id}"] select`);
const value = (id: string) => (input(id) as HTMLInputElement).value;
const submit = () => q('button[type="submit"]') as HTMLButtonElement;

const create = {
  typeId: TYPE,
  mode: 'create',
  sections: [{ fields: [TITLE, PRICE] }],
  copyFrom: [
    from([
      [D_NAME, TITLE],
      [D_AMOUNT, PRICE],
      [D_COMPANY, REF],
    ]),
  ],
};

describe('form block: values from another record', () => {
  it('starts with the values of the record and saves them', async () => {
    await show(create);
    expect(reads).toContainEqual([DEAL_TYPE, DEAL]);
    expect(value(TITLE)).toBe('Big deal');
    expect(q(`[data-field="${PRICE}"] input`)).toHaveProperty('value', '125.00');
    await click(submit());
    expect(rt.creates[0]?.values).toEqual({
      [TITLE]: 'Big deal',
      [PRICE]: { amount: 12500, currency: 'EUR' },
      [REF]: OTHER,
    });
  });

  it('precedence of a starting value: typed, then copied by copyFrom, then defaults', async () => {
    const settings = { ...create, defaults: [{ field: TITLE, from: { value: 'Default' } }] };
    const saved = () => rt.creates.at(-1)?.values[TITLE];

    served = {};
    await show(settings);
    await click(submit());
    expect(saved()).toBe('Default');

    served = { [DEAL_TYPE]: { status: 'success', row: source(dealValues) } };
    await show(settings);
    await click(submit());
    expect(saved()).toBe('Big deal');

    await setValue(input(TITLE), 'Typed');
    await click(submit());
    expect(saved()).toBe('Typed');

    // The copy arrives after the person typed.
    served = { [DEAL_TYPE]: { status: 'pending', row: null } };
    await show(settings);
    await setValue(input(TITLE), 'Typed early');
    served = { [DEAL_TYPE]: { status: 'success', row: source(dealValues) } };
    await show(settings);
    expect(value(TITLE)).toBe('Typed early');
    await click(submit());
    expect(saved()).toBe('Typed early');
  });

  it('cannot be saved while a source loads, and can be filled in meanwhile', async () => {
    served = { [DEAL_TYPE]: { status: 'pending', row: null } };
    await show(create);
    expect(submit().disabled).toBe(true);
    expect(submit().textContent).toBe('Loading…');
    await setValue(input(TITLE), 'Mine');
    await click(submit());
    q('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(0);
    expect(rt.creates).toEqual([]);
    served = { [DEAL_TYPE]: { status: 'success', row: source(dealValues) } };
    await show(create);
    expect(submit().disabled).toBe(false);
    expect(submit().textContent).toBe('Save');
  });

  it('keeps a typed value the field refuses when the copy arrives, with its message', async () => {
    const settings = {
      ...create,
      sections: [{ fields: [TITLE, QTY] }],
      copyFrom: [
        from([
          [D_NAME, TITLE],
          [D_QTY, QTY],
        ]),
      ],
    };
    const loaded: Served = { status: 'success', row: source({ ...dealValues, [D_QTY]: 5 }) };
    served = { [DEAL_TYPE]: { status: 'pending', row: null } };
    await show(settings);
    await setValue(input(QTY), '1x');
    served = { [DEAL_TYPE]: loaded };
    await show(settings);
    expect(value(TITLE)).toBe('Big deal');
    expect(value(QTY)).toBe('1x');
    expect(q(`[data-field="${QTY}"] [role="alert"]`)).not.toBeNull();
    await click(submit());
    expect(rt.creates).toEqual([]);
    await setValue(input(QTY), '12');
    await click(submit());
    expect(rt.creates[0]?.values).toEqual({ [TITLE]: 'Big deal', [QTY]: 12 });
  });

  it('keeps a refused edit of a value that was already copied', async () => {
    served = { [DEAL_TYPE]: { status: 'success', row: source({ [D_QTY]: 5 }) } };
    await show({
      ...create,
      sections: [{ fields: [QTY] }],
      copyFrom: [from([[D_QTY, QTY]])],
    });
    expect(value(QTY)).toBe('5');
    await setValue(input(QTY), '5x');
    expect(value(QTY)).toBe('5x');
    await click(submit());
    expect(rt.creates).toEqual([]);
  });

  it('gives nothing and does not block the form when a source fails', async () => {
    served = { [DEAL_TYPE]: { status: 'error', row: null } };
    await show(create);
    expect(value(TITLE)).toBe('');
    expect(submit().disabled).toBe(false);
    await setValue(input(TITLE), 'Mine');
    await click(submit());
    expect(rt.creates[0]?.values).toEqual({ [TITLE]: 'Mine' });
  });

  it('reads nothing for a parameter that is null and does not wait', async () => {
    served = { [DEAL_TYPE]: { status: 'pending', row: null } };
    await show({ ...create, copyFrom: [from([[D_NAME, TITLE]], DEAL_TYPE, 'page.none')] });
    expect(reads).toEqual([]);
    expect(submit().disabled).toBe(false);
    expect(value(TITLE)).toBe('');
  });

  it('reads up to three records', async () => {
    served[COMPANY_TYPE] = { status: 'success', row: source({ [D_NAME]: 'Acme' }) };
    await show({
      ...create,
      copyFrom: [
        from([[D_HIDDEN, TITLE]]),
        from([[D_NAME, TITLE]], COMPANY_TYPE, 'page.company'),
        from([[D_AMOUNT, PRICE]]),
      ],
    });
    expect(reads).toContainEqual([COMPANY_TYPE, COMPANY]);
    expect(value(TITLE)).toBe('Acme');
    expect(q(`[data-field="${PRICE}"] input`)).toHaveProperty('value', '125.00');
  });

  it('copies nothing in edit mode', async () => {
    served[TYPE] = { status: 'success', row: row(7) };
    await show({ ...create, mode: 'edit', recordId: { value: row(7).id } });
    expect(reads.every(([t]) => t === TYPE)).toBe(true);
    expect(value(TITLE)).toBe('Item 7');
  });
});
