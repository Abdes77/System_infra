// The settings form is generated from each block's schema: no editor code per block. For every
// standard block the form renders without the unsupported-schema fallback and an edit yields
// settings the block's schema accepts; labels, errors, lists, operands and pickers work.
import {
  type AnyBlockDefinition,
  createRegistry,
  defineBlock,
  registerStandardBlocks,
  settingsJsonSchema,
} from '@erp/blocks';
import { act, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { emptySettings, SettingsForm } from '../../src';
import { widgetOf } from '../../src/forms/schema.ts';
import {
  button,
  byLabel,
  click,
  labels,
  lookups,
  type Mounted,
  mount,
  OTHER_TYPE,
  PAGE,
  PAGE_2,
  PRICE,
  QTY,
  SOURCE,
  STATUS,
  setValue,
  TITLE,
  TYPE,
} from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

type Settings = Record<string, unknown>;
const sections = [{ fields: [TITLE, QTY] }];
const SAMPLES: Record<string, Settings> = {
  list: {
    typeId: TYPE,
    columns: [{ field: TITLE }, { field: QTY, total: 'sum' }],
    sort: [],
    pageSize: 25,
    userFilter: true,
  },
  form: { typeId: TYPE, mode: 'edit', recordId: { var: 'page.item' }, sections },
  detail: { typeId: TYPE, recordId: { var: 'page.item' }, sections },
  board: {
    typeId: TYPE,
    columnFieldId: STATUS,
    titleFieldId: TITLE,
    cardFieldIds: [QTY],
    pageSize: 100,
  },
  figure: { typeId: TYPE, measure: { fn: 'count' }, format: 'standard' },
  chart: {
    typeId: TYPE,
    groupBy: { field: STATUS },
    measure: { fn: 'sum', field: PRICE },
    kind: 'bar',
  },
  text: { text: { en: '# Hello' } },
  tabs: {
    tabs: [
      { id: 'one', label: { en: 'One' } },
      { id: 'two', label: { en: 'Two' } },
    ],
    variable: 'tab',
  },
  button: { label: { en: 'Go' }, style: 'primary' },
  chat: { title: { en: 'Ask' }, placeholder: { en: 'Hint' } },
  'print.button': { typeId: TYPE, recordId: { var: 'page.item' } },
  'print.document': { typeId: TYPE },
  'email.document': { typeId: TYPE, subject: { en: 'Your invoice' } },
  'datasource.table': {
    dataSourceId: SOURCE,
    params: { city: { value: 'Gent' } },
    columns: ['name'],
    pageSize: 25,
  },
  // The test lookups have no date field; the schema checks only that the start is a field id.
  calendar: {
    sources: [{ typeId: TYPE, startFieldId: QTY, titleFieldId: TITLE, colorFieldId: STATUS }],
    view: 'month',
    weekStart: 'locale',
    allowMove: true,
  },
  timeline: {
    typeId: TYPE,
    recordId: { var: 'page.item' },
    title: { en: 'Activity' },
    comments: true,
    changes: true,
    events: true,
    compose: true,
    pageSize: 25,
  },
  inboxLeads: { label: { en: 'Inbox' } },
  inboxConversation: { leadId: { var: 'page.lead' } },
  meetings: { label: { en: 'Meetings' }, bookingId: { var: 'page.booking' } },
  module_panels: { on: 'customer', typeId: TYPE, recordId: { var: 'page.item' } },
  settings: {
    module: { value: 'shell' },
    params: { entity: { var: 'page.entity' } },
    sources: true,
  },
  'report.chart': {
    typeId: TYPE,
    groupBy: { field: STATUS },
    measure: { fn: 'sum', field: PRICE },
    kind: 'bar',
  },
  'report.list': {
    typeId: TYPE,
    columns: [TITLE, PRICE],
    sort: [{ field: TITLE, dir: 'asc' }],
    limit: 100,
  },
  'report.compare': {
    typeId: TYPE,
    dateFieldId: QTY,
    fromVar: 'from',
    toVar: 'to',
    measure: { fn: 'count' },
    compareWith: 'previousPeriod',
  },
  'report.pivot': {
    typeId: TYPE,
    rows: { field: STATUS },
    columns: { field: QTY },
    measure: { fn: 'sum', field: PRICE },
    maxColumns: 20,
  },
  'report.export': { formats: ['pdf', 'xlsx'], paper: 'A4' },
  'report.params': {
    items: [
      { kind: 'period', fromVar: 'from', toVar: 'to', initial: 'thisMonth' },
      { kind: 'choice', var: 'status', typeId: TYPE, fieldId: STATUS },
    ],
  },
  'report.table': {
    typeId: TYPE,
    groupBy: { field: STATUS },
    measures: [
      { key: 'n', fn: 'count' },
      { key: 'price', fn: 'sum', field: PRICE },
    ],
    calculated: [{ key: 'each', label: { en: 'Each' }, formula: 'price / n', format: 'money' }],
    totalRow: true,
    sort: { by: 'price', dir: 'desc' },
    limit: 100,
  },
};

/** What a person does to one block's form, and the value the settings then hold. */
const EDITS: Record<string, (host: HTMLElement) => Promise<(s: Settings) => unknown>> = {
  list: async (h) => {
    await setValue(byLabel(h, 'Rows per page'), '50');
    return (s) => s.pageSize;
  },
  form: async (h) => {
    await setValue(byLabel(h, 'Mode'), 'create');
    return (s) => s.mode;
  },
  detail: async (h) => {
    await setValue(byLabel(h, 'Page variable'), 'page.other');
    return (s) => s.recordId;
  },
  board: async (h) => {
    await setValue(byLabel(h, 'Cards per page'), '40');
    return (s) => s.pageSize;
  },
  figure: async (h) => {
    await setValue(byLabel(h, 'Number format'), 'compact');
    return (s) => s.format;
  },
  chart: async (h) => {
    await setValue(byLabel(h, 'Chart kind'), 'pie');
    return (s) => s.kind;
  },
  text: async (h) => {
    await setValue(byLabel(h, 'Text in en'), '## Changed');
    return (s) => s.text;
  },
  tabs: async (h) => {
    await setValue(byLabel(h, 'Variable'), 'active');
    return (s) => s.variable;
  },
  button: async (h) => {
    await setValue(byLabel(h, 'Style'), 'outline');
    return (s) => s.style;
  },
  chat: async (h) => {
    // The first language map of the form is the title.
    await setValue(byLabel(h, 'Text in en'), 'Ask me');
    return (s) => s.title;
  },
  'print.button': async (h) => {
    await setValue(byLabel(h, 'Print template'), PAGE_2);
    return (s) => s.templatePageId;
  },
  'print.document': async (h) => {
    await setValue(byLabel(h, 'Paper size'), 'A5');
    return (s) => s.paper;
  },
  'email.document': async (h) => {
    await setValue(byLabel(h, 'Record type'), OTHER_TYPE);
    return (s) => s.typeId;
  },
  'datasource.table': async (h) => {
    await setValue(byLabel(h, 'Rows per page'), '50');
    return (s) => s.pageSize;
  },
  calendar: async (h) => {
    await setValue(byLabel(h, 'View'), 'week');
    return (s) => s.view;
  },
  timeline: async (h) => {
    await setValue(byLabel(h, 'Entries shown'), '5');
    return (s) => s.pageSize;
  },
  inboxLeads: async (h) => {
    await setValue(byLabel(h, 'Text in en'), 'Leads');
    return (s) => s.label;
  },
  inboxConversation: async (h) => {
    await setValue(byLabel(h, 'Page variable'), 'page.other');
    return (s) => s.leadId;
  },
  meetings: async (h) => {
    await setValue(byLabel(h, 'Page variable'), 'page.other');
    return (s) => s.bookingId;
  },
  module_panels: async (h) => {
    await setValue(byLabel(h, 'Place'), 'sale');
    return (s) => s.on;
  },
  settings: async (h) => {
    await setValue(byLabel(h, 'Name of the module'), 'intake');
    return (s) => s.module;
  },
  'report.chart': async (h) => {
    await setValue(byLabel(h, 'Chart type'), 'line');
    return (s) => s.kind;
  },
  'report.list': async (h) => {
    await setValue(byLabel(h, 'Rows per page'), '50');
    return (s) => s.limit;
  },
  'report.compare': async (h) => {
    await setValue(byLabel(h, 'Compare with'), 'previousYear');
    return (s) => s.compareWith;
  },
  'report.pivot': async (h) => {
    await setValue(byLabel(h, 'Most columns'), '5');
    return (s) => s.maxColumns;
  },
  'report.export': async (h) => {
    await setValue(byLabel(h, 'Paper'), 'Letter');
    return (s) => s.paper;
  },
  'report.params': async (h) => {
    await setValue(byLabel(h, 'Initial period'), 'lastYear');
    return (s) => (s.items as Settings[])[0]?.initial;
  },
  'report.table': async (h) => {
    await setValue(byLabel(h, 'Most rows'), '20');
    return (s) => s.limit;
  },
};
const EXPECTED: Record<string, unknown> = {
  list: 50,
  form: 'create',
  detail: { var: 'page.other' },
  board: 40,
  figure: 'compact',
  chart: 'pie',
  text: { en: '## Changed' },
  tabs: 'active',
  button: 'outline',
  chat: { en: 'Ask me' },
  'datasource.table': 50,
  calendar: 'week',
  'print.button': PAGE_2,
  'print.document': 'A5',
  'email.document': OTHER_TYPE,
  timeline: 5,
  inboxLeads: { en: 'Leads' },
  inboxConversation: { var: 'page.other' },
  meetings: { var: 'page.other' },
  module_panels: 'sale',
  settings: { value: 'intake' },
  'report.chart': 'line',
  'report.list': 50,
  'report.compare': 'previousYear',
  'report.pivot': 5,
  'report.export': 'Letter',
  'report.params': 'lastYear',
  'report.table': 20,
};

interface Seen {
  value: Settings;
  valid: boolean;
}

/** The form with its state held by a parent, as the page editor holds it. */
function Harness({
  def,
  initial,
  seen,
}: {
  def: AnyBlockDefinition;
  initial: Settings;
  seen: Seen[];
}) {
  const [value, setValueState] = useState(initial);
  return (
    <SettingsForm
      def={def}
      value={value}
      lookups={lookups}
      onChange={(v, state) => {
        seen.push({ value: v, valid: state.valid });
        setValueState(v);
      }}
    />
  );
}

let view: Mounted;
afterEach(() => view?.unmount());

async function show(def: AnyBlockDefinition, initial: Settings): Promise<Seen[]> {
  const seen: Seen[] = [];
  view = mount();
  await view.render(<Harness def={def} initial={initial} seen={seen} />);
  return seen;
}

/** A block of the test's own: only its settings schema matters to the form. */
function demo(settings: z.ZodType, type = 'demo'): AnyBlockDefinition {
  return defineBlock({
    type,
    version: 1,
    feature: registry.get('list')?.feature as never,
    settings,
    migrate: (s) => s as never,
    component: async () => ({ default: () => null }),
  });
}

describe('the settings form of every standard block', () => {
  for (const def of registry.list()) {
    it(`${def.type}: renders every setting and an edit gives settings the schema accepts`, async () => {
      const sample = SAMPLES[def.type] as Settings;
      expect(def.settings.safeParse(sample).success, 'the sample is valid').toBe(true);
      const seen = await show(def, sample);
      const host = view.host;
      expect(host.querySelector('[data-slot="unsupported-schema"]')).toBeNull();
      expect(host.querySelector('[data-slot="settings-form"]')).not.toBeNull();

      const read = await (EDITS[def.type] as (h: HTMLElement) => Promise<(s: Settings) => unknown>)(
        host,
      );
      const last = seen.at(-1);
      expect(last, 'the edit was handed on').toBeDefined();
      expect(read((last as Seen).value)).toEqual(EXPECTED[def.type]);
      expect((last as Seen).valid).toBe(true);
      expect(def.settings.safeParse((last as Seen).value).success).toBe(true);
    });
  }

  for (const def of registry.list()) {
    it(`${def.type}: sends nothing by itself, and an edit keeps what the form does not show`, async () => {
      const stored: Settings = { ...SAMPLES[def.type], later: { a: [] } };
      const seen = await show(def, stored);
      expect(seen).toEqual([]);
      await (EDITS[def.type] as (h: HTMLElement) => Promise<unknown>)(view.host);
      const value = seen.at(-1)?.value as Settings;
      const changed = Object.keys({ ...stored, ...value }).filter(
        (key) => JSON.stringify(stored[key]) !== JSON.stringify(value[key]),
      );
      expect(changed).toHaveLength(1);
    });
  }

  it('list: an edit writes no default over a setting that is not there', async () => {
    const stored: Settings = {
      typeId: TYPE,
      viewId: PAGE,
      // A field the lookups do not know: the condition is shown as JSON.
      filter: { v: 1, root: { op: 'empty', arg: { field: PAGE_2 } } },
    };
    const seen = await show(registry.get('list') as AnyBlockDefinition, stored);
    expect(seen).toEqual([]);
    await setValue(byLabel(view.host, 'Rows per page'), '50');
    expect(seen.at(-1)?.value).toStrictEqual({ ...stored, pageSize: 50 });
  });

  it('settings: what the settings belong to is added, named letter by letter, bound and removed', async () => {
    const def = registry.get('settings') as AnyBlockDefinition;
    const stored: Settings = { module: { value: 'shell' }, sources: true };
    const seen = await show(def, stored);
    const params = () => seen.at(-1)?.value.params;
    const row = () => view.host.querySelector('[data-slot="operand-row"]') as HTMLElement;
    const group = [...view.host.querySelectorAll('fieldset')].find((one) =>
      one.textContent?.includes('What the settings belong to'),
    ) as HTMLElement;
    await click(group.querySelector('button') as HTMLElement);
    expect(params()).toEqual({ param1: { value: '' } });
    const name = row().querySelector('input') as HTMLInputElement;
    name.focus();
    for (const typed of ['e', 'en', 'ent']) await setValue(name, typed);
    expect(params()).toEqual({ ent: { value: '' } });
    expect(document.activeElement).toBe(name);
    await setValue(row().querySelector('select') as HTMLSelectElement, 'var');
    await setValue(row().querySelectorAll('input')[1] as HTMLInputElement, 'page.entity');
    expect(params()).toEqual({ ent: { var: 'page.entity' } });
    expect(seen.at(-1)?.valid).toBe(true);
    await click(row().querySelector('button') as HTMLElement);
    // Without a row it is no setting.
    expect(seen.at(-1)?.value).toStrictEqual(stored);
  });

  it('QU05.47: the saved view of a block is picked, never typed', () => {
    const withView = registry.list().flatMap((def) => {
      const json = settingsJsonSchema(def) as { properties: Record<string, Settings> };
      const view = json.properties.viewId;
      return view ? [[def.type, widgetOf(view)]] : [];
    });
    expect(withView).toEqual([
      ['board', 'view'],
      ['chart', 'view'],
      ['figure', 'view'],
      ['list', 'view'],
    ]);
  });

  it('covers every block of registerStandardBlocks', () => {
    expect(registry.list().map((d) => d.type)).toEqual(Object.keys(SAMPLES).sort());
  });

  it('labels every property of every block with its catalog text, never a raw key', async () => {
    for (const def of registry.list()) {
      await show(def, SAMPLES[def.type] as Settings);
      const text = labels(view.host).join('|');
      expect(text, def.type).not.toMatch(/settings\./);
      view.unmount();
    }
  });
});

describe('labels', () => {
  const schema = z.object({
    known: z.string().meta({ title: 'Known title', 'x-label': 'records:list.settings.pageSize' }),
    unknown: z.string().meta({ title: 'Own title', 'x-label': 'records:nothing.settings.here' }),
    bare: z.string().meta({ title: 'Only a title' }),
  });

  it('shows the catalog text of x-label, and the title for a key the catalog does not have', async () => {
    await show(demo(schema), { known: 'a', unknown: 'b', bare: 'c' });
    expect(labels(view.host)).toEqual(['Rows per page', 'Own title', 'Only a title']);
  });
});

describe('a schema type without a widget', () => {
  it('renders a JSON text area and a visible notice', async () => {
    const schema = z.object({
      when: z.date().optional().meta({ title: 'When', 'x-label': 'records:demo.settings.when' }),
      name: z.string().meta({ title: 'Name', 'x-label': 'records:demo.settings.name' }),
    });
    const json = settingsJsonSchema(demo(schema)) as { properties: Record<string, unknown> };
    expect(json.properties.when).not.toHaveProperty('type');
    const seen = await show(demo(schema), { name: 'x' });
    const fallback = view.host.querySelector('[data-slot="unsupported-schema"]');
    expect(fallback).not.toBeNull();
    expect(fallback?.querySelector('p')?.textContent).toBe(
      'This setting has no editor yet. Edit it as JSON.',
    );
    const area = fallback?.querySelector('textarea');
    expect(area).not.toBeNull();
    await setValue(area, '"2030-01-01"');
    expect(seen.at(-1)?.value).toEqual({ name: 'x', when: '2030-01-01' });
    // Text that is not JSON yet changes nothing.
    const before = seen.length;
    await setValue(area, '"2030');
    expect(seen.length).toBe(before);
  });
});

describe('validation', () => {
  it('shows the block schema message next to the field and reports the state as invalid', async () => {
    const list = registry.get('list') as AnyBlockDefinition;
    const seen = await show(list, SAMPLES.list as Settings);
    await setValue(byLabel(view.host, 'Rows per page'), '500');
    expect(seen.at(-1)?.valid).toBe(false);
    const row = byLabel(view.host, 'Rows per page')?.closest('[data-slot="settings-row"]');
    expect(row?.querySelector('[data-slot="field-errors"]')?.textContent).toMatch(/200/);
    // Others show none.
    const other = byLabel(view.host, 'Users may filter')?.closest('[data-slot="settings-row"]');
    expect(other?.querySelector('[data-slot="field-errors"]')).toBeNull();
    await setValue(byLabel(view.host, 'Rows per page'), '20');
    expect(seen.at(-1)?.valid).toBe(true);
    expect(view.host.querySelector('[data-slot="field-errors"]')).toBeNull();
  });

  it('shows a refinement of the whole block where it belongs', async () => {
    const form = registry.get('form') as AnyBlockDefinition;
    await show(form, { typeId: TYPE, mode: 'edit', sections });
    const row = view.host
      .querySelector('[data-slot="operand-editor"]')
      ?.closest('[data-slot="settings-row"]');
    expect(row?.querySelector('[data-slot="field-errors"]')?.textContent).toMatch(/record id/);
  });
});

describe('widgets', () => {
  it('a switch edits a boolean, and shows the default of an unset one', async () => {
    const list = registry.get('list') as AnyBlockDefinition;
    const { userFilter: _u, ...rest } = SAMPLES.list as Settings;
    const seen = await show(list, rest);
    const sw = byLabel(view.host, 'Users may filter');
    expect(sw?.getAttribute('aria-checked')).toBe('true');
    await click(sw);
    expect(seen.at(-1)?.value.userFilter).toBe(false);
  });

  it('a record type picker offers the types by name and keeps an unknown one visible', async () => {
    const list = registry.get('list') as AnyBlockDefinition;
    const gone = '0190a2c4-0000-7000-8000-0000000000ee';
    const seen = await show(list, { ...(SAMPLES.list as Settings), typeId: gone });
    const select = byLabel(view.host, 'Record type') as HTMLSelectElement;
    const options = [...select.options].map((o) => o.textContent);
    expect(options).toEqual([`${gone} (not found)`, 'Item', 'Contact']);
    await setValue(select, TYPE);
    expect(seen.at(-1)?.value.typeId).toBe(TYPE);
  });

  it('a field picker offers the fields of the chosen type, limited to field types where the block says so', async () => {
    const board = registry.get('board') as AnyBlockDefinition;
    await show(board, SAMPLES.board as Settings);
    const column = byLabel(view.host, 'Column field (single choice)') as HTMLSelectElement;
    expect([...column.options].map((o) => o.value)).toEqual([STATUS]);
    const sum = byLabel(view.host, 'Sum per column (money field)') as HTMLSelectElement;
    expect([...sum.options].map((o) => o.value)).toEqual(['', PRICE]);
    const title = byLabel(view.host, 'Card title') as HTMLSelectElement;
    expect([...title.options].map((o) => o.value)).toEqual([TITLE, QTY, PRICE, STATUS]);
  });

  it('a field picker of references offers the system fields as well, and a multiple one orders its fields', async () => {
    const list = registry.get('list') as AnyBlockDefinition;
    const seen = await show(list, SAMPLES.list as Settings);
    const first = view.host.querySelectorAll<HTMLSelectElement>('select[aria-label="Field"]')[0];
    expect([...(first as HTMLSelectElement).options].map((o) => o.value)).toEqual([
      TITLE,
      QTY,
      PRICE,
      STATUS,
      'id',
      'ownerId',
      'createdAt',
      'createdBy',
      'updatedAt',
      'updatedBy',
      'version',
    ]);
    await setValue(first, 'createdAt');
    expect(((seen.at(-1) as Seen).value.columns as { field: string }[])[0]?.field).toBe(
      'createdAt',
    );

    const board = registry.get('board') as AnyBlockDefinition;
    const seen2 = await show(board, SAMPLES.board as Settings);
    await click(button(view.host, 'Add'));
    expect(seen2.at(-1)?.value.cardFieldIds).toEqual([QTY, TITLE]);
    await click(button(view.host, 'Move item 2 up'));
    expect(seen2.at(-1)?.value.cardFieldIds).toEqual([TITLE, QTY]);
  });

  it('a list of objects adds, removes and reorders its items', async () => {
    const list = registry.get('list') as AnyBlockDefinition;
    const seen = await show(list, SAMPLES.list as Settings);
    const columns = () =>
      ((seen.at(-1) as Seen).value.columns as { field: string }[]).map((c) => c.field);
    await click(button(view.host, 'Move item 1 down'));
    expect(columns()).toEqual([QTY, TITLE]);
    await click(button(view.host, 'Add'));
    expect(columns()).toEqual([QTY, TITLE, '']);
    await click(button(view.host, 'Remove item 3'));
    expect(columns()).toEqual([QTY, TITLE]);
    await click(button(view.host, 'Remove item 2'));
    expect(columns()).toEqual([QTY]);
    expect((seen.at(-1) as Seen).valid).toBe(true);
    // The last column may go (a list can take its columns from a saved view), but without a view
    // the form says what is missing and the settings are not valid.
    await click(button(view.host, 'Remove item 1'));
    expect(columns()).toEqual([]);
    expect((seen.at(-1) as Seen).valid).toBe(false);
    expect(view.host.textContent).toContain('a list needs a column or a saved view');
  });

  it('an operand shows each branch of the union with its own label, and edits one at a time', async () => {
    const detail = registry.get('detail') as AnyBlockDefinition;
    const seen = await show(detail, SAMPLES.detail as Settings);
    const kind = byLabel(view.host, 'Kind') as HTMLSelectElement;
    expect([...kind.options].map((o) => o.textContent)).toEqual(['Record id', 'Page variable']);
    expect(kind.value).toBe('var');
    await setValue(kind, 'value');
    expect(seen.at(-1)?.value.recordId).toEqual({ value: '' });
    await setValue(view.host.querySelector('input[aria-label="Record id"]'), 'abc');
    expect(seen.at(-1)?.value.recordId).toEqual({ value: 'abc' });
  });

  const recordIdInput = () => view.host.querySelector('input[aria-label="Record id"]');

  it('an optional operand emptied again is no setting, and the other kind can still be chosen', async () => {
    const seen = await show(registry.get('form') as AnyBlockDefinition, {
      typeId: TYPE,
      mode: 'create',
      sections,
    });
    const last = () => seen.at(-1) as Seen;
    await setValue(recordIdInput(), TITLE);
    expect(last().value.recordId).toEqual({ value: TITLE });
    await setValue(recordIdInput(), '');
    expect(last().value).not.toHaveProperty('recordId');
    expect(last().valid).toBe(true);
    const kind = byLabel(view.host, 'Kind') as HTMLSelectElement;
    await setValue(kind, 'var');
    // An emptied variable is not dropped: the form keeps showing the kind the person chose.
    expect(last()).toMatchObject({ value: { recordId: { var: '' } }, valid: false });
    expect(kind.value).toBe('var');
    await setValue(byLabel(view.host, 'Page variable'), 'page.item');
    await setValue(byLabel(view.host, 'Page variable'), '');
    expect(last()).toMatchObject({ value: { recordId: { var: '' } }, valid: false });
    await setValue(kind, 'value');
    expect(last().value).not.toHaveProperty('recordId');
    expect(last().valid).toBe(true);
  });

  it('a form in edit mode reports its emptied record id, and accepts the next one', async () => {
    const seen = await show(registry.get('form') as AnyBlockDefinition, {
      ...(SAMPLES.form as Settings),
      recordId: { value: TITLE },
    });
    await setValue(recordIdInput(), '');
    expect(seen.at(-1)?.valid).toBe(false);
    expect(view.host.textContent).toContain('a form in edit mode names the record id');
    await setValue(recordIdInput(), QTY);
    expect(seen.at(-1)).toMatchObject({ value: { recordId: { value: QTY } }, valid: true });
  });

  it('a required operand emptied keeps its empty value, also inside a list', async () => {
    const seen = await show(registry.get('detail') as AnyBlockDefinition, {
      ...(SAMPLES.detail as Settings),
      recordId: { value: TITLE },
    });
    await setValue(recordIdInput(), '');
    expect(seen.at(-1)?.value.recordId).toEqual({ value: '' });
    view.unmount();

    const seen2 = await show(registry.get('form') as AnyBlockDefinition, {
      typeId: TYPE,
      mode: 'create',
      sections,
      defaults: [{ field: TITLE, from: { value: 'x' } }],
    });
    await setValue(view.host.querySelector('input[aria-label="Value"]'), '');
    expect(seen2.at(-1)).toMatchObject({
      value: { defaults: [{ field: TITLE, from: { value: '' } }] },
      valid: true,
    });
  });

  it('zero and no are values of an optional operand, not an emptied one', async () => {
    const operand = z.union([
      z.strictObject({ value: z.union([z.string(), z.number(), z.boolean()]) }),
      z.strictObject({ var: z.string().min(1) }),
    ]);
    const def = demo(z.strictObject({ from: operand.optional().meta({ 'x-widget': 'operand' }) }));
    const seen = await show(def, {});
    const literal = byLabel(view.host, 'Type') as HTMLSelectElement;
    await setValue(literal, 'number');
    expect(seen.at(-1)).toEqual({ value: { from: { value: 0 } }, valid: true });
    await setValue(literal, 'boolean');
    expect(seen.at(-1)).toEqual({ value: { from: { value: false } }, valid: true });
    await setValue(literal, 'text');
    expect(seen.at(-1)).toEqual({ value: {}, valid: true });
  });

  it('an empty value saved before is accepted, and typing and emptying it removes it', async () => {
    const seen = await show(registry.get('form') as AnyBlockDefinition, {
      typeId: TYPE,
      mode: 'create',
      sections,
      recordId: { value: '' },
    });
    await setValue(recordIdInput(), 'x');
    await setValue(recordIdInput(), '');
    expect(seen.at(-1)?.value).not.toHaveProperty('recordId');
    expect(seen.at(-1)?.valid).toBe(true);
  });

  it('an expression hint opens the expression editor on the fields of the chosen type', async () => {
    const list = registry.get('list') as AnyBlockDefinition;
    const seen = await show(list, SAMPLES.list as Settings);
    const editor = view.host.querySelector('[data-slot="expr-editor"]') as HTMLElement;
    expect(editor.getAttribute('aria-label')).toBe('Filter');
    await click(
      [...editor.querySelectorAll('button')].find((b) => b.textContent === 'Add condition'),
    );
    await setValue(editor.querySelector('.rule-fields'), QTY);
    await setValue(editor.querySelector('.rule-operators'), 'gt');
    await setValue(editor.querySelector('.rule-value'), '5');
    const last = seen.at(-1) as Seen;
    expect(last.value.filter).toEqual({
      v: 1,
      root: { op: 'gt', left: { field: QTY }, right: { value: 5 } },
    });
    expect(last.valid).toBe(true);
  });

  it('a language map has a row per language and Markdown has a text area each', async () => {
    const text = registry.get('text') as AnyBlockDefinition;
    const seen = await show(text, { text: { en: 'Hello' } });
    expect(view.host.querySelector('textarea[aria-label="Text in en"]')).not.toBeNull();
    await setValue(byLabel(view.host, 'Add a language'), 'de');
    expect(seen.at(-1)?.value.text).toEqual({ en: 'Hello', de: '' });
    await setValue(byLabel(view.host, 'Text in de'), 'Hallo');
    await click(button(view.host, 'Remove en'));
    expect(seen.at(-1)?.value.text).toEqual({ de: 'Hallo' });
    // The text of the button block is a one-line map.
    const btn = registry.get('button') as AnyBlockDefinition;
    await show(btn, { label: { en: 'Go' } });
    expect(view.host.querySelector('input[aria-label="Text in en"]')).not.toBeNull();
  });

  it('a page picker follows the page hint, and a missing optional value is cleared', async () => {
    const schema = z.object({
      page: z.string().optional().meta({
        title: 'Target page',
        'x-label': 'records:demo.settings.page',
        'x-widget': 'page',
      }),
      mode: z
        .enum(['a', 'b'])
        .optional()
        .meta({ title: 'Mode', 'x-label': 'records:demo.settings.mode' }),
    });
    const seen = await show(demo(schema), {});
    const select = byLabel(view.host, 'Target page') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Choose…', 'Items', 'Contacts']);
    await setValue(select, PAGE_2);
    expect(seen.at(-1)?.value).toEqual({ page: PAGE_2 });
    await setValue(select, '');
    expect(seen.at(-1)?.value).toEqual({});
    await setValue(byLabel(view.host, 'Mode'), 'b');
    expect(seen.at(-1)?.value).toEqual({ mode: 'b' });
    expect(PAGE).not.toBe(PAGE_2);
  });

  it('every standard block type renders from its schema alone: a block of a new type needs no editor code', async () => {
    const schema = z.object({
      title: z.string().max(20).meta({ title: 'Title', 'x-label': 'records:demo.settings.title' }),
      count: z
        .number()
        .int()
        .min(1)
        .default(3)
        .meta({ title: 'Count', 'x-label': 'records:demo.settings.count' }),
      items: z
        .array(
          z.object({
            name: z.string().meta({ title: 'Name', 'x-label': 'records:demo.settings.name' }),
          }),
        )
        .default([])
        .meta({ title: 'Items', 'x-label': 'records:demo.settings.items' }),
    });
    const seen = await show(demo(schema), { title: 'x', items: [] });
    expect(view.host.querySelector('[data-slot="unsupported-schema"]')).toBeNull();
    expect((byLabel(view.host, 'Count') as HTMLInputElement).value).toBe('3');
    await click(button(view.host, 'Add'));
    expect(seen.at(-1)?.value.items).toEqual([{ name: '' }]);
    await setValue(byLabel(view.host, 'Name'), 'first');
    expect(seen.at(-1)?.value.items).toEqual([{ name: 'first' }]);
    await act(async () => {});
  });
});

describe('a Markdown text in one language (`x-widget: markdown` on a string)', () => {
  const settings = z.object({
    markdown: z.string().max(5000).meta({ title: 'Text', 'x-widget': 'markdown' }),
    tone: z.enum(['info', 'warning']).meta({ title: 'Tone' }),
  });
  const def = defineBlock<z.infer<typeof settings>>({
    type: 'test.markdown',
    version: 1,
    feature: 'core',
    settings,
    migrate: (value) => settings.parse(value),
    component: async () => ({ default: () => null }),
  });

  it('is a field of several lines; a new block starts complete and nothing changes untouched', async () => {
    const start = emptySettings(settingsJsonSchema(def));
    expect(start).toEqual({ markdown: '', tone: 'info' });
    expect(def.settings.parse(start)).toEqual(start);
    const changes: unknown[] = [];
    const stored = { markdown: 'one\n\n- two', tone: 'warning' };
    const ui = mount();
    await ui.render(
      <SettingsForm def={def} value={stored} lookups={lookups} onChange={(v) => changes.push(v)} />,
    );
    const field = ui.host.querySelector('textarea') as HTMLTextAreaElement;
    expect(field.value).toBe(stored.markdown);
    expect(field.maxLength).toBe(5000);
    const tone = ui.host.querySelector('select') as HTMLSelectElement;
    expect([...tone.options].map((o) => o.value)).toEqual(['info', 'warning']);
    expect([...tone.options].map((o) => o.text)).toEqual(['Information', 'Warning']);
    expect(changes).toEqual([]);
    await setValue(field, 'one\nthree');
    expect(changes.at(-1)).toEqual({ markdown: 'one\nthree', tone: 'warning' });
    await setValue(field, '');
    expect(changes.at(-1)).toEqual({ markdown: '', tone: 'warning' });
    ui.unmount();
  });
});
