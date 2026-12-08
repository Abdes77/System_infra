// Block `form` starts a new record with values from the page (`defaults`): the pure resolver by
// operand kind and field type, the schema, old settings that load unchanged, and the component.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BlockNode, ResolvedField, ResolvedRecordType } from '@erp/config';
import type { Scope } from '@erp/records/expr';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  registerStandardBlocks,
} from '../src';
import { formBlock } from '../src/blocks/form/definition.ts';
import { resolveDefaults } from '../src/blocks/form/model.ts';
import { type FormDefault, formSettings } from '../src/blocks/form/settings.ts';
import { type Mounted, mount } from './contract/helpers.tsx';
import {
  click,
  type FormRuntime,
  formRuntime,
  formType,
  QTY,
  RECORD,
  STATUS,
  setValue,
  TITLE,
  TYPE,
  wait,
} from './form/helpers.tsx';

const DUE = '0190a2c4-0000-7000-8000-000000000021';
const WHEN = '0190a2c4-0000-7000-8000-000000000022';
const ACTIVE = '0190a2c4-0000-7000-8000-000000000023';
const REF = '0190a2c4-0000-7000-8000-000000000024';
const LOCKED = '0190a2c4-0000-7000-8000-000000000025';
const HIDDEN = '0190a2c4-0000-7000-8000-000000000026';
const OFF = '0190a2c4-0000-7000-8000-000000000027';
const PEOPLE = '0190a2c4-0000-7000-8000-000000000028';
const TAGS = '0190a2c4-0000-7000-8000-000000000029';
const MAIL = '0190a2c4-0000-7000-8000-00000000002a';
const LINK = '0190a2c4-0000-7000-8000-00000000002b';
const OTHER = '0190a2c4-0000-7000-8000-0000000000e1';

const field = (
  id: string,
  type: ResolvedField['type'],
  extra: Record<string, unknown> = {},
): ResolvedField =>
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

/** The item type with a date, a date-time, a boolean, a reference and a read-only field more. */
function type(): ResolvedRecordType {
  const base = formType();
  return {
    ...base,
    fields: [
      ...base.fields,
      field(DUE, 'date'),
      field(WHEN, 'dateTime'),
      field(ACTIVE, 'boolean'),
      field(REF, 'reference'),
      field(LOCKED, 'text', { readonly: true }),
      field(OFF, 'text'),
      field(PEOPLE, 'user'),
      field(TAGS, 'multiChoice', { options: [{ id: 'a', label: { en: 'A' } }] }),
      field(MAIL, 'email'),
      field(LINK, 'url'),
    ],
  } as ResolvedRecordType;
}

const scope = (page: Record<string, string | number | boolean | null> = {}): Scope => ({
  user: { id: '0190a2c4-0000-7000-8000-0000000000ff' },
  now: '2030-01-01T10:00:00.000Z',
  today: '2030-01-01',
  page,
  vars: { v: 'from vars' },
});
const dflt = (fieldId: string, from: FormDefault['from']): FormDefault => ({
  field: fieldId,
  from,
});
const resolve = (defaults: FormDefault[], s = scope(), payload?: EventPayload) =>
  resolveDefaults(defaults, type(), s, payload);

describe('resolveDefaults: operands', () => {
  it('takes a literal', () => {
    expect(resolve([dflt(TITLE, { value: 'Call' }), dflt(QTY, { value: 3 })])).toEqual({
      [TITLE]: 'Call',
      [QTY]: 3,
    });
  });
  it('reads page and variable names, the user, today and now', () => {
    const s = scope({ date: '2031-05-06', name: 'Page text' });
    expect(
      resolve([dflt(DUE, { var: 'page.date' }), dflt(TITLE, { var: 'page.name' })], s),
    ).toEqual({ [DUE]: '2031-05-06', [TITLE]: 'Page text' });
    expect(resolve([dflt(TITLE, { var: 'vars.v' })])).toEqual({ [TITLE]: 'from vars' });
    expect(resolve([dflt(PEOPLE, { var: 'user.id' })])).toEqual({
      [PEOPLE]: '0190a2c4-0000-7000-8000-0000000000ff',
    });
    expect(resolve([dflt(DUE, { var: 'today' })])).toEqual({ [DUE]: '2030-01-01' });
    expect(resolve([dflt(WHEN, { var: 'now' })])).toEqual({ [WHEN]: '2030-01-01T10:00:00.000Z' });
    expect(resolve([dflt(TITLE, { var: 'page.missing' }), dflt(QTY, { var: 'other.x' })])).toEqual(
      {},
    );
  });
  it('reads a payload member only when a payload is passed', () => {
    const list = [dflt(TITLE, { field: 'subject' })];
    expect(resolve(list)).toEqual({});
    expect(resolve(list, scope(), { subject: 'Hello' })).toEqual({ [TITLE]: 'Hello' });
    expect(resolve(list, scope(), { other: 'x' })).toEqual({});
  });
  it('puts an ISO instant of the page into a date-time field, stored as an instant', () => {
    const s = scope({ start: '2027-03-28T09:00:00+02:00' });
    expect(resolve([dflt(WHEN, { var: 'page.start' })], s)).toEqual({
      [WHEN]: '2027-03-28T07:00:00.000Z',
    });
    expect(
      resolve([dflt(WHEN, { var: 'page.start' })], scope({ start: '2027-03-28T09:00:00Z' })),
    ).toEqual({ [WHEN]: '2027-03-28T09:00:00.000Z' });
  });
});

describe('resolveDefaults: values that do not fit', () => {
  const one = (fieldId: string, value: string | number | boolean | null) =>
    resolve([dflt(fieldId, { var: 'page.x' })], scope({ x: value }));

  it('leaves out a wrong date', () => {
    expect(one(DUE, '2027-03-28')).toEqual({ [DUE]: '2027-03-28' });
    for (const bad of ['2027-02-30', '2027-3-28', '2027-03-28T09:00:00Z', 5, true, '']) {
      expect(one(DUE, bad)).toEqual({});
    }
  });
  it('leaves out a date-time without a zone, a bare date or a bad instant', () => {
    for (const bad of ['2027-03-28', '2027-03-28T09:00', '2027-03-28T09:00:00', 'soon', 7, false]) {
      expect(one(WHEN, bad)).toEqual({});
    }
    expect(one(WHEN, '2027-03-28T25:00:00Z')).toEqual({});
  });
  it('leaves out a wrong number, boolean, choice and reference', () => {
    expect(one(QTY, '5')).toEqual({});
    expect(one(QTY, true)).toEqual({});
    expect(one(QTY, 5)).toEqual({ [QTY]: 5 });
    expect(one(ACTIVE, 'true')).toEqual({});
    expect(one(ACTIVE, false)).toEqual({ [ACTIVE]: false });
    expect(one(STATUS, 'closed')).toEqual({ [STATUS]: 'closed' });
    expect(one(STATUS, 'nope')).toEqual({});
    expect(one(REF, 'not-a-uuid')).toEqual({});
    expect(one(REF, OTHER)).toEqual({ [REF]: OTHER });
    expect(one(TITLE, 4)).toEqual({});
  });
  it('leaves out a text the record store would refuse and stores the accepted form', () => {
    expect(one(TITLE, 'two\nlines')).toEqual({});
    expect(one(TITLE, 'x'.repeat(501))).toEqual({});
    expect(one(TITLE, '   ')).toEqual({});
    expect(one(TITLE, '  Call  ')).toEqual({ [TITLE]: 'Call' });
    expect(one(MAIL, 'not an address')).toEqual({});
    expect(one(MAIL, 'Ana@Example.com')).toEqual({ [MAIL]: 'ana@example.com' });
    expect(one(LINK, 'javascript:alert(1)')).toEqual({});
    expect(one(LINK, 'https://example.com/a')).toEqual({ [LINK]: 'https://example.com/a' });
  });
  it('gives no default to money, multiChoice, null and empty values, system, unknown, hidden and read-only fields', () => {
    expect(resolve([dflt(TAGS, { value: 'a' })])).toEqual({});
    expect(resolve([dflt('0190a2c4-0000-7000-8000-000000000013', { value: 5 })])).toEqual({});
    expect(resolve([dflt(TITLE, { value: '' })])).toEqual({});
    expect(resolve([dflt(TITLE, { var: 'page.n' })], scope({ n: null }))).toEqual({});
    expect(resolve([dflt('title', { value: 'x' }), dflt(HIDDEN, { value: 'x' })])).toEqual({});
    expect(resolve([dflt(LOCKED, { value: 'x' })])).toEqual({});
    expect(resolveDefaults(undefined, type(), scope())).toEqual({});
  });
});

describe('the settings schema', () => {
  const base = { typeId: TYPE, mode: 'create', sections: [{ fields: [TITLE] }] };
  it('accepts a list of defaults and refuses a field twice, a bad id and too many', () => {
    const ok = formSettings.safeParse({
      ...base,
      defaults: [dflt(TITLE, { value: 'a' }), dflt(DUE, { var: 'page.date' })],
    });
    expect(ok.success).toBe(true);
    const twice = formSettings.safeParse({
      ...base,
      defaults: [dflt(TITLE, { value: 'a' }), dflt(TITLE, { var: 'page.date' })],
    });
    expect(twice.success).toBe(false);
    expect(
      formSettings.safeParse({ ...base, defaults: [dflt('x_title', { value: 'a' })] }).success,
    ).toBe(false);
    expect(
      formSettings.safeParse({
        ...base,
        defaults: Array.from({ length: 61 }, (_, i) =>
          dflt(`0190a2c4-0000-7000-8000-${String(i).padStart(12, '1')}`, { value: 'a' }),
        ),
      }).success,
    ).toBe(false);
    expect(
      formSettings.safeParse({
        ...base,
        defaults: [{ field: TITLE, from: { value: 'a', var: 'b' } }],
      }).success,
    ).toBe(false);
  });
  it('loads old settings unchanged: the gallery forms have no defaults and the version is 1', () => {
    const dir = join(import.meta.dirname, '..', '..', '..', 'e2e', 'fixtures', 'gallery');
    const ids = new Map<string, string>();
    const idOf = (ref: string) => {
      if (!ids.has(ref)) {
        ids.set(ref, `0190f200-0000-7000-8000-${String(ids.size + 1).padStart(12, '0')}`);
      }
      return ids.get(ref) as string;
    };
    const fill = (v: unknown): unknown => {
      if (typeof v === 'string') return v.startsWith('$id:') ? idOf(v) : v;
      if (Array.isArray(v)) return v.map(fill);
      if (v && typeof v === 'object') {
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
      }
      return v;
    };
    for (const file of ['form.json', 'form-new.json']) {
      const page = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        root: { settings: unknown };
      };
      const settings = fill(page.root.settings);
      const parsed = formSettings.safeParse(settings);
      expect(parsed.success, file).toBe(true);
      expect(parsed.data).toEqual(settings);
      expect(parsed.data).not.toHaveProperty('defaults');
    }
    expect(formBlock.version).toBe(1);
  });
});

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b2';
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: NODE_ID, type: 'form', v: 1, settings }) as BlockNode;

let view: Mounted;
let registry: BlockRegistry;
let rt: FormRuntime;

beforeAll(async () => {
  await formBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  rt = formRuntime({ type: type() });
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

/** The runtime of `rt` with the page scope of `page`; a new object makes the block re-read it. */
function withPage(page: Record<string, string | number | boolean | null>): BlockRuntime {
  const base = rt.runtime.usePageScope();
  const next = { ...base, scope: { ...base.scope, page } };
  return { ...rt.runtime, usePageScope: () => next };
}
async function show(settings: Record<string, unknown>, runtime: BlockRuntime = rt.runtime) {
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
const save = () =>
  click([...view.host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Save'));

const create = {
  typeId: TYPE,
  mode: 'create',
  sections: [{ fields: [TITLE, QTY, STATUS, DUE] }],
  defaults: [
    dflt(DUE, { var: 'page.date' }),
    dflt(TITLE, { value: 'Log a call' }),
    dflt(OFF, { value: 'not shown' }),
    dflt(WHEN, { var: 'page.start' }),
  ],
};

describe('form block: defaults in a create form', () => {
  it('shows the defaults in the inputs and sends them, also for a field no section shows', async () => {
    await show(create, withPage({ date: '2031-05-06', start: '2031-05-06T08:30:00Z' }));
    expect(value(DUE)).toBe('2031-05-06');
    expect(value(TITLE)).toBe('Log a call');
    expect(q(`[data-field="${OFF}"]`)).toBeNull();
    await save();
    expect(rt.creates).toEqual([
      {
        typeId: TYPE,
        values: {
          [DUE]: '2031-05-06',
          [TITLE]: 'Log a call',
          [OFF]: 'not shown',
          [WHEN]: '2031-05-06T08:30:00.000Z',
        },
      },
    ]);
  });

  it('keeps an edited field when the page scope changes and updates an untouched default', async () => {
    await show(create, withPage({ date: '2031-05-06' }));
    await setValue(input(TITLE), 'My own title');
    await show(create, withPage({ date: '2031-06-07' }));
    expect(value(TITLE)).toBe('My own title');
    expect(value(DUE)).toBe('2031-06-07');
    await save();
    expect(rt.creates[0]?.values).toMatchObject({ [DUE]: '2031-06-07', [TITLE]: 'My own title' });
  });

  it('keeps a default the person cleared cleared', async () => {
    await show(create, withPage({ date: '2031-05-06' }));
    await setValue(input(DUE), '');
    await show(create, withPage({ date: '2031-06-07' }));
    expect(value(DUE)).toBe('');
    await save();
    expect(rt.creates[0]?.values).not.toHaveProperty(DUE);
  });

  it('shows the defaults again after a save', async () => {
    await show(create, withPage({ date: '2031-05-06' }));
    await setValue(input(TITLE), 'Changed');
    await setValue(input(QTY), '4');
    await save();
    expect(rt.creates).toHaveLength(1);
    expect(value(TITLE)).toBe('Log a call');
    expect(value(QTY)).toBe('');
    expect(value(DUE)).toBe('2031-05-06');
  });

  it('shows the defaults again after a cancel', async () => {
    await show(create, withPage({ date: '2031-05-06' }));
    await setValue(input(TITLE), 'Changed');
    await click(
      [...view.host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel'),
    );
    expect(value(TITLE)).toBe('Log a call');
  });

  it('gives no default for a value that does not fit the field', async () => {
    await show(create, withPage({ date: 'tomorrow' }));
    expect(value(DUE)).toBe('');
    await setValue(input(TITLE), 'Title only');
    await save();
    expect(rt.creates[0]?.values).not.toHaveProperty(DUE);
  });
});

describe('form block: defaults in an edit form', () => {
  it('ignores defaults in mode edit', async () => {
    await show({
      typeId: TYPE,
      mode: 'edit',
      recordId: { var: 'page.item' },
      sections: [{ fields: [TITLE, DUE] }],
      defaults: [dflt(TITLE, { value: 'Default' }), dflt(DUE, { value: '2031-01-01' })],
    });
    expect(rt.reads.at(-1)).toBe(RECORD);
    expect(value(TITLE)).toBe('Item 7');
    expect(value(DUE)).toBe('');
    expect((q('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  });
});
