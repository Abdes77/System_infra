// What the pickers leave out: a field calculated when shown (`mode: 'read'`) cannot be sorted,
// filtered, grouped or totalled by. A value already set stays visible.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { Expr } from '@erp/records/expr';
import type { FieldTypeKey } from '@erp/records/model';
import { act, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ExprEditor,
  FieldListPicker,
  type FormLookups,
  FormLookupsProvider,
  SettingsForm,
} from '../../src';
import { click, type Mounted, mount, setValue } from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

const id = (n: number) => `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const KINDS = ['choice', 'money', 'number', 'date', 'text'] as const;
/** For each kind of field: one stored, one calculated when shown (`read`) and a second such. */
const of = (kind: (typeof KINDS)[number]) => {
  const n = 10 + KINDS.indexOf(kind) * 10;
  return { plain: id(n), read: id(n + 1), set: id(n + 2) };
};
/** A field of a type this build of the builder does not list anywhere. */
const UNKNOWN = id(90);

const lookups: FormLookups = {
  recordTypes: [
    {
      id: TYPE,
      name: { en: 'Item' },
      fields: [
        ...KINDS.flatMap((kind) => {
          const f = of(kind);
          return [
            { id: f.plain, type: kind, name: { en: `${kind} plain` }, mode: 'save' as const },
            { id: f.read, type: kind, name: { en: `${kind} read` }, mode: 'read' as const },
            { id: f.set, type: kind, name: { en: `${kind} set` }, mode: 'read' as const },
          ];
        }),
      ],
    },
  ],
  pages: [],
};
/** The same with a field of an unknown type. */
const later: FormLookups = {
  ...lookups,
  recordTypes: lookups.recordTypes.map((r) => ({
    ...r,
    fields: [
      ...r.fields,
      { id: UNKNOWN, type: 'aTypeOfTomorrow' as FieldTypeKey, name: { en: 'Later' } },
    ],
  })),
};

let view: Mounted;
afterEach(() => view?.unmount());

async function form(type: string, value: Record<string, unknown>, given = lookups) {
  const def = registry.get(type);
  if (!def) throw new Error(type);
  view = mount();
  await view.render(
    <SettingsForm def={def} value={value} lookups={given} onChange={() => undefined} />,
  );
  return view.host;
}

/** The field ids each select of fields offers that has `value` chosen. */
function offered(host: HTMLElement, value: string): string[] {
  const select = [...host.querySelectorAll('select')].find((s) => s.value === value);
  if (!select) throw new Error(`no select shows ${value}`);
  return [...select.options].map((o) => o.value);
}

type Case = [string, string, (typeof KINDS)[number], (field: string) => Record<string, unknown>];
const CASES: Case[] = [
  ['list sort', 'list', 'text', (f) => ({ columns: [], sort: [{ field: f, dir: 'asc' }] })],
  ['board column', 'board', 'choice', (f) => ({ columnFieldId: f })],
  ['board sum', 'board', 'money', (f) => ({ sumFieldId: f })],
  ['chart group', 'chart', 'date', (f) => ({ groupBy: { field: f }, measure: { fn: 'count' } })],
  ['chart measure', 'chart', 'number', (f) => ({ measure: { fn: 'sum', field: f } })],
  ['figure measure', 'figure', 'money', (f) => ({ measure: { fn: 'sum', field: f } })],
  ['calendar start', 'calendar', 'date', (f) => ({ sources: [{ typeId: TYPE, startFieldId: f }] })],
  ['calendar end', 'calendar', 'date', (f) => ({ sources: [{ typeId: TYPE, endFieldId: f }] })],
];

describe('QU05.33 pickers that sort, group or total', () => {
  it.each(CASES)('QU05.33 %s: no read field is offered, a set one stays', async (...given) => {
    const [, type, kind, settings] = given;
    const f = of(kind);
    const value = (field: string) =>
      type === 'calendar' ? settings(field) : { typeId: TYPE, ...settings(field) };

    let host = await form(type, value(f.plain));
    expect(offered(host, f.plain)).toContain(f.plain);
    expect(offered(host, f.plain)).not.toContain(f.read);
    expect(offered(host, f.plain)).not.toContain(f.set);
    view.unmount();

    host = await form(type, value(f.set));
    expect(offered(host, f.set)).toContain(f.set);
    expect(offered(host, f.set)).not.toContain(f.read);
    // It is shown by its name, not as a field that is gone.
    const select = [...host.querySelectorAll('select')].find((s) => s.value === f.set);
    expect(select?.selectedOptions[0]?.textContent).toBe(`${kind} set`);
  });

  it('QU05.33 a column of a list may be any field, a read one and an unknown type too', async () => {
    const columns = [{ field: of('text').plain }];
    const host = await form('list', { typeId: TYPE, columns }, later);
    const options = offered(host, of('text').plain);
    expect(options).toContain(of('text').read);
    expect(options).toContain(UNKNOWN);
  });

  it('QU05.33 a queryable list of fields neither offers nor adds a read one', async () => {
    let items: string[] = [];
    function Held() {
      const [value, set] = useState<string[]>([of('number').set]);
      items = value;
      return (
        <FormLookupsProvider lookups={lookups}>
          <FieldListPicker
            label="Fields"
            typeId={TYPE}
            types={['number']}
            queryable
            value={value}
            onChange={set}
          />
        </FormLookupsProvider>
      );
    }
    view = mount();
    await view.render(<Held />);
    expect(offered(view.host, of('number').set)).not.toContain(of('number').read);
    await click(view.host.querySelector('button[aria-label="Add"]'));
    expect(items).toEqual([of('number').set, of('number').plain]);
    // No field is left to add: the new row starts empty, not with the read one.
    await click(view.host.querySelector('button[aria-label="Add"]'));
    expect(items).toEqual([of('number').set, of('number').plain, '']);
  });
});

describe('QU05.33 the condition', () => {
  const read = of('number').read;
  const plain = of('number').plain;
  const rule = (field: string): Expr => ({
    v: 1,
    root: { op: 'gt', left: { field }, right: { value: 1 } },
  });
  const ruleFields = (host: HTMLElement) =>
    [...host.querySelectorAll('.rule-fields option')].map((o) => (o as HTMLOptionElement).value);

  it('QU05.33 the settings form offers no read field in a condition (omit)', async () => {
    const host = await form('figure', {
      typeId: TYPE,
      measure: { fn: 'count' },
      filter: rule(plain),
    });
    expect(ruleFields(host)).toContain(plain);
    expect(ruleFields(host)).not.toContain(read);
    expect(ruleFields(host)).not.toContain(of('number').set);
  });

  it('QU05.33 a stored rule on an omitted field stays as JSON, unchanged', async () => {
    const seen: unknown[] = [];
    view = mount();
    await view.render(
      <FormLookupsProvider lookups={lookups}>
        <ExprEditor
          typeId={TYPE}
          value={rule(read)}
          onChange={(v) => seen.push(v)}
          omit={new Set([read])}
        />
      </FormLookupsProvider>,
    );
    expect(view.host.querySelector('.queryBuilder')).toBeNull();
    expect(view.host.querySelector('textarea')?.value).toBe(JSON.stringify(rule(read), null, 2));
    expect(seen).toEqual([]);
  });

  it.each([
    ['calculated when shown', read, 'number read', lookups],
    ['of an unknown type', UNKNOWN, 'Later', later],
  ])('QU05.33 a stored rule on a field %s is named, kept and not sent', async (...given) => {
    const [, field, name, from] = given;
    const def = registry.get('figure');
    if (!def) throw new Error('figure');
    const seen: unknown[] = [];
    const filter: Expr = { v: 1, root: { op: 'empty', arg: { field } } };
    view = mount();
    await view.render(
      <SettingsForm
        def={def}
        value={{ typeId: TYPE, measure: { fn: 'count' }, filter }}
        lookups={from}
        onChange={(v) => seen.push(v)}
      />,
    );
    expect(view.host.querySelector('[data-slot="expr-kept"]')?.textContent).toBe(
      `This condition stays as it is, but it reads fields that cannot be chosen here: ${name}.`,
    );
    expect(view.host.querySelector('[data-slot="expr-editor"] textarea')).toHaveProperty(
      'value',
      JSON.stringify(filter, null, 2),
    );
    expect(seen).toEqual([]);
  });

  it('QU05.33 names no field when every rule can be shown', async () => {
    const host = await form(
      'figure',
      { typeId: TYPE, measure: { fn: 'count' }, filter: rule(plain) },
      later,
    );
    expect(host.querySelector('[data-slot="expr-kept"]')).toBeNull();
  });

  it('QU05.33 a condition leaves out a field of a type it has no operators for', async () => {
    const host = await form(
      'figure',
      { typeId: TYPE, measure: { fn: 'count' }, filter: rule(plain) },
      later,
    );
    expect(ruleFields(host)).toContain(plain);
    expect(ruleFields(host)).not.toContain(UNKNOWN);
  });

  it('keeps a half-written line when the form is drawn again', async () => {
    let redraw: () => void = () => undefined;
    const def = registry.get('figure');
    if (!def) throw new Error('figure');
    function Held() {
      const [, set] = useState(0);
      redraw = () => set((n) => n + 1);
      return (
        <SettingsForm
          def={def as NonNullable<typeof def>}
          value={{ typeId: TYPE, measure: { fn: 'count' } }}
          lookups={lookups}
          onChange={() => undefined}
        />
      );
    }
    view = mount();
    await view.render(<Held />);
    const add = [...view.host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Add condition',
    );
    await click(add);
    await setValue(view.host.querySelector('.rule-fields'), plain);
    await act(async () => redraw());
    expect(view.host.querySelector<HTMLSelectElement>('.rule-fields')?.value).toBe(plain);
  });
});
