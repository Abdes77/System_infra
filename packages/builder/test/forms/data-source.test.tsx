// The settings form of `datasource.table`: the source is picked from the draft's, its parameters
// are fields made from it, and its columns are checkboxes. What the source no longer has stays
// visible until it is removed.
import {
  type AnyBlockDefinition,
  createRegistry,
  registerStandardBlocks,
  settingsJsonSchema,
} from '@erp/blocks';
import type { LiveObject } from '@erp/config';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { type FormLookups, SettingsForm } from '../../src';
import { emptySettings } from '../../src/forms/index.ts';
import { lookupsOf } from '../../src/page-editor/lookups.ts';
import { button, byLabel, click, type Mounted, mount, setValue } from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);
const def = registry.get('datasource.table') as AnyBlockDefinition;

const id = (n: number) => `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ORDERS = id(1);
const CITIES = id(2);
const source = (sourceId: string, body: object) =>
  ({
    id: sourceId,
    kind: 'data_source',
    key: `x_${sourceId.slice(-2)}`,
    rev: 1,
    body: {
      kind: 'connector',
      connectionKey: 'shop',
      operation: 'get',
      input: {},
      rows: { format: 'csv' },
      ...body,
    },
  }) as unknown as LiveObject;
const lookups = lookupsOf([
  source(ORDERS, {
    name: { en: 'Orders' },
    params: [
      { name: 'city', type: 'text', required: true },
      { name: 'year', type: 'number' },
      { name: 'open', type: 'boolean' },
      { name: 'since', type: 'date' },
    ],
    columns: [
      { key: 'name', name: { en: 'Name' }, type: 'text', from: 'n' },
      { key: 'total', name: { en: 'Total' }, type: 'number', from: 't' },
      { key: 'day', name: { en: 'Day' }, type: 'date', from: 'd' },
    ],
  }),
  source(CITIES, {
    name: { en: 'Cities' },
    params: [],
    columns: [{ key: 'name', name: { en: 'Name' }, type: 'text', from: 'n' }],
  }),
]);

type Settings = Record<string, unknown>;
let view: Mounted | undefined;
let now: { value: Settings; valid: boolean };
afterEach(() => {
  view?.unmount();
  view = undefined;
});

function Form({ initial, from }: { initial: Settings; from: FormLookups }) {
  const [value, setValueNow] = useState(initial);
  return (
    <SettingsForm
      def={def}
      value={value}
      lookups={from}
      onChange={(next, state) => {
        now = { value: next, valid: state.valid };
        setValueNow(next);
      }}
    />
  );
}
async function show(initial: Settings, from: FormLookups = lookups): Promise<HTMLElement> {
  now = { value: initial, valid: def.settings.safeParse(initial).success };
  view = mount();
  await view.render(<Form initial={initial} from={from} />);
  return view.host;
}

const group = (host: HTMLElement, legend: string) =>
  [...host.querySelectorAll('fieldset')].find(
    (f) => f.querySelector('legend')?.textContent === legend,
  ) as HTMLElement;
const param = (host: HTMLElement, name: string) =>
  host.querySelector(`[data-param="${name}"]`) as HTMLElement;
const kindOf = (host: HTMLElement, name: string) =>
  byLabel(param(host, name), 'Kind') as HTMLSelectElement;
const unused = (host: HTMLElement) =>
  [...host.querySelectorAll('[data-slot="data-source-unused"] > span')].map((s) => s.textContent);
const EMPTY = emptySettings(settingsJsonSchema(def));
const START = { dataSourceId: ORDERS, params: {}, pageSize: 25 };

describe('the data source', () => {
  it('is picked by name from the sources of the draft', async () => {
    const host = await show(EMPTY);
    const select = byLabel(host, 'Data source') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Choose…', 'Orders', 'Cities']);
    expect(group(host, 'Parameters').textContent).toContain('Choose a data source first.');
    expect(group(host, 'Columns').textContent).toContain('Choose a data source first.');

    await setValue(select, ORDERS);
    expect(now.value.dataSourceId).toBe(ORDERS);
    expect(now.valid).toBe(true);
    expect(host.querySelectorAll('[data-slot="data-source-param"]')).toHaveLength(4);
    await setValue(select, CITIES);
    expect(group(host, 'Parameters').textContent).toContain('This source has no parameters.');
  });

  it('of an empty draft: the form says that there are none', async () => {
    const host = await show(EMPTY, lookupsOf([]));
    const select = byLabel(host, 'Data source') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Choose…']);
    const hint = document.getElementById(
      select.getAttribute('aria-describedby')?.split(' ')[0] ?? '',
    );
    expect(hint?.textContent).toBe('There are no data sources yet.');
  });

  it('that is gone stays visible', async () => {
    const host = await show({ ...START, dataSourceId: id(9), params: { city: { value: 'x' } } });
    const select = byLabel(host, 'Data source') as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent).toBe(`${id(9)} (not found)`);
    expect(unused(host)).toEqual(['city: no longer used']);
  });
});

describe('the parameters', () => {
  it('have a row each with name, type and whether it is required', async () => {
    const host = await show(START);
    const heads = [...host.querySelectorAll('[data-slot="data-source-param"] > p:first-child')];
    expect(heads.map((p) => [...p.children].map((s) => s.textContent))).toEqual([
      ['city', 'Text', 'Required'],
      ['year', 'Number'],
      ['open', 'Yes or no'],
      ['since', 'Date'],
    ]);
    // Without a value the row says so, and that a required one needs it.
    expect(kindOf(host, 'year').value).toBe('none');
    expect(param(host, 'year').querySelector('input')).toBeNull();
    expect(param(host, 'city').textContent).toContain('This parameter needs a value.');
    expect(param(host, 'year').textContent).not.toContain('needs a value');
  });

  it('take a value of their type, a page variable, or none', async () => {
    const host = await show(START);
    await setValue(kindOf(host, 'city'), 'value');
    await setValue(param(host, 'city').querySelector('input'), 'Gent');
    await setValue(kindOf(host, 'year'), 'value');
    expect(now.value.params).toEqual({ city: { value: 'Gent' }, year: { value: 0 } });
    await setValue(param(host, 'year').querySelector('input[type="number"]'), '2026');
    await setValue(kindOf(host, 'open'), 'value');
    await click(param(host, 'open').querySelector('[role="switch"]'));
    await setValue(kindOf(host, 'since'), 'value');
    await setValue(param(host, 'since').querySelector('input[type="date"]'), '2026-01-05');
    expect(now).toEqual({
      value: {
        ...START,
        params: {
          city: { value: 'Gent' },
          year: { value: 2026 },
          open: { value: true },
          since: { value: '2026-01-05' },
        },
      },
      valid: true,
    });
    expect(param(host, 'city').textContent).not.toContain('needs a value');

    await setValue(kindOf(host, 'city'), 'var');
    expect(now.valid).toBe(false);
    expect(param(host, 'city').querySelector('[data-slot="field-errors"]')).not.toBeNull();
    expect(param(host, 'year').querySelector('[data-slot="field-errors"]')).toBeNull();
    await setValue(byLabel(param(host, 'city'), 'Page variable'), 'page.city');
    await setValue(kindOf(host, 'since'), 'none');
    expect(now.valid).toBe(true);
    expect(now.value.params).toEqual({
      city: { var: 'page.city' },
      year: { value: 2026 },
      open: { value: true },
    });
  });

  it('the source no longer has are kept, named, and go only with Remove', async () => {
    const host = await show({
      ...START,
      params: { town: { value: 'Gent' }, city: { value: 'Luik' }, region: { var: 'page.r' } },
    });
    expect(unused(host)).toEqual(['town: no longer used', 'region: no longer used']);
    // An edit of another parameter does not drop them.
    await setValue(param(host, 'city').querySelector('input'), 'Mons');
    expect(now.value.params).toEqual({
      town: { value: 'Gent' },
      city: { value: 'Mons' },
      region: { var: 'page.r' },
    });
    const remove = button(host, 'Remove town');
    remove?.focus();
    await click(remove);
    expect(now.value.params).toEqual({ city: { value: 'Mons' }, region: { var: 'page.r' } });
    expect(unused(host)).toEqual(['region: no longer used']);
    // The button is gone: the focus is on the list it stood in.
    expect(document.activeElement?.contains(button(host, 'Remove region'))).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('show a stored value of another type as it is, with the right type to choose', async () => {
    const host = await show({
      ...START,
      params: { city: { value: 'x' }, year: { value: 'Gent' }, open: { value: 'true' } },
    });
    const input = (name: string) => param(host, name).querySelector('input');
    expect(input('year')?.value).toBe('Gent');
    expect(input('open')?.value).toBe('true');
    const type = byLabel(param(host, 'year'), 'Type') as HTMLSelectElement;
    expect([...type.options].map((o) => o.textContent)).toEqual(['Number', 'Text']);
    type.focus();
    await setValue(type, 'number');
    expect(now.value.params).toMatchObject({ year: { value: 0 } });
    expect(input('year')?.type).toBe('number');
    expect(document.activeElement).toBe(type);
    // A value of the right type offers no type to choose.
    expect(byLabel(param(host, 'city'), 'Type')).toBeFalsy();
  });

  it('show a stored null as no value', async () => {
    const host = await show({ ...START, params: { year: { value: null } } });
    expect(kindOf(host, 'year').value).toBe('none');
    expect(param(host, 'year').querySelector('input')).toBeNull();
  });

  it('of another source: those of the first are not dropped silently', async () => {
    const host = await show({ ...START, params: { city: { value: 'Luik' } }, columns: ['total'] });
    await setValue(byLabel(host, 'Data source'), CITIES);
    expect(now.value).toMatchObject({ params: { city: { value: 'Luik' } }, columns: ['total'] });
    expect(unused(host)).toEqual(['city: no longer used', 'total: no longer used']);
  });
});

describe('the columns', () => {
  const boxes = (host: HTMLElement) => [
    ...group(host, 'Columns').querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
  ];
  const box = (host: HTMLElement, key: string) => boxes(host).find((b) => b.dataset.column === key);

  it('are checkboxes in the source’s order, and none chosen means all', async () => {
    const host = await show(START);
    expect(boxes(host).map((b) => b.closest('label')?.textContent)).toEqual([
      'Name',
      'Total',
      'Day',
    ]);
    expect(boxes(host).some((b) => b.checked)).toBe(false);
    expect(group(host, 'Columns').textContent).toContain('When none is chosen, all are shown.');
    await click(box(host, 'day'));
    await click(box(host, 'name'));
    expect(now.value.columns).toEqual(['name', 'day']);
    await click(box(host, 'day'));
    await click(box(host, 'name'));
    expect(now.value).toEqual(START);
    expect(now.valid).toBe(true);
  });

  it('the source no longer has are kept, named, and go only with Remove', async () => {
    const host = await show({ ...START, columns: ['old', 'name'] });
    expect(unused(host)).toEqual(['old: no longer used']);
    await click(box(host, 'total'));
    expect(now.value.columns).toEqual(['name', 'total', 'old']);
    await click(button(host, 'Remove old'));
    expect(now.value.columns).toEqual(['name', 'total']);
  });
});

describe('a form that is only opened', () => {
  it.each([
    ['of a new block', EMPTY],
    ['of a stored one without the optional settings', { dataSourceId: ORDERS }],
    ['with what the source no longer has', { ...START, params: { old: { value: 1 } } }],
    ['with a value of another type', { ...START, params: { year: { value: 'Gent' } } }],
  ])('%s writes nothing', async (_, initial) => {
    const seen: unknown[] = [];
    view = mount();
    await view.render(
      <SettingsForm
        def={def}
        value={initial}
        lookups={lookups}
        onChange={(next) => seen.push(next)}
      />,
    );
    expect(seen).toEqual([]);
  });

  it('starts a new block with what the block itself takes for an absent setting', () => {
    expect(EMPTY).toEqual({ dataSourceId: '', params: {}, pageSize: 25 });
    expect(def.settings.parse({ dataSourceId: '' })).toEqual(EMPTY);
  });
});

describe('the rows per page', () => {
  it('are a choice of 10, 25 and 50, stored as numbers', async () => {
    const host = await show({ dataSourceId: CITIES, params: {} });
    const select = byLabel(host, 'Rows per page') as HTMLSelectElement;
    expect(select.value).toBe('25');
    expect([...select.options].map((o) => o.value).filter(Boolean)).toEqual(['10', '25', '50']);
    await setValue(select, '10');
    expect(now.value.pageSize).toBe(10);
    expect(now.valid).toBe(true);
  });
});
