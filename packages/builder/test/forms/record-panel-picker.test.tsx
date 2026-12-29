// The panels to hide or to put first are picked by name (TIP14S03): those registered for the place
// chosen in the same settings, each once, and a key no panel has today is kept.
import {
  type AnyBlockDefinition,
  createRegistry,
  type PanelPlace,
  recordPanels,
  registerRecordPanel,
  registerStandardBlocks,
  settingsJsonSchema,
} from '@erp/blocks';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defaultValueOf, SettingsForm, widgetOf } from '../../src';
import {
  allByLabel,
  button,
  byLabel,
  click,
  lookups,
  type Mounted,
  mount,
  setValue,
  TYPE,
} from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);
const block = registry.get('module_panels') as AnyBlockDefinition;

type Settings = Record<string, unknown>;
const HIDDEN = 'Hidden panels';
const ORDER = 'Order of the panels';
const NO_PANELS = 'No panels exist for this place yet.';

const taken: (() => void)[] = [];
let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  for (const away of taken.splice(0)) away();
  for (const on of ['customer', 'sale'] as const) expect(recordPanels(on)).toEqual([]);
});

/** A test panel of a feature that is off; its name is a text that is in the catalog. */
function panel(on: PanelPlace, key: string, order: number, name: string) {
  taken.push(
    registerRecordPanel({
      on,
      key,
      order,
      feature: 'records.pdf',
      labelKey: `builder:forms.option.${name}`,
      Component: async () => ({ default: () => null }),
    }),
  );
}
function somePanels() {
  panel('customer', 'second', 20, 'offer');
  panel('customer', 'first', 10, 'sale');
  panel('customer', 'third', 30, 'invoice');
  panel('sale', 'lines', 10, 'rental');
}

/** The form of a block; `now()` is the settings as they stand, `valid()` what the form said. */
async function form(settings: Settings, def = block) {
  let now = settings;
  let valid: boolean | undefined;
  function Form() {
    const [value, setSettings] = useState(settings);
    return (
      <SettingsForm
        def={def}
        value={value}
        lookups={lookups}
        onChange={(next, state) => {
          now = next;
          valid = state.valid;
          setSettings(next);
        }}
      />
    );
  }
  view = mount();
  await view.render(<Form />);
  return { host: view.host, now: () => now, valid: () => valid };
}
const base = (more: Settings = {}): Settings => ({
  on: 'customer',
  typeId: TYPE,
  recordId: { var: 'page.item' },
  ...more,
});

/** The list editor under a label, and its rows. */
const group = (host: HTMLElement, label: string) => {
  const found = [...host.querySelectorAll('fieldset')].find(
    (f) => f.querySelector('legend')?.textContent === label,
  );
  if (!found) throw new Error(`no list "${label}"`);
  return found;
};
const rows = (host: HTMLElement, label: string) =>
  allByLabel(group(host, label), label) as HTMLSelectElement[];
const offers = (select: HTMLSelectElement | undefined) =>
  [...(select?.options ?? [])].map((o) => [o.value, o.textContent]);
const add = (host: HTMLElement, label: string) =>
  button(group(host, label), 'Add') as HTMLButtonElement;

describe('the widget', () => {
  it('is known by the items of the list, and a new list is empty', () => {
    const panels = { type: 'array', items: { type: 'string', 'x-widget': 'recordPanel' } };
    expect(widgetOf(panels)).toBe('recordPanelList');
    expect(defaultValueOf(panels)).toEqual([]);
    expect(widgetOf({ type: 'array', items: { type: 'string' } })).toBe('list');
    const { properties } = settingsJsonSchema(block) as { properties: Record<string, Settings> };
    expect(widgetOf(properties.order as Settings)).toBe('recordPanelList');
    expect(widgetOf(properties.hidden as Settings)).toBe('recordPanelList');
  });
});

describe('the panels of a place', () => {
  it('are offered by name in their order, and those of another place after a change', async () => {
    somePanels();
    const { host, now } = await form(base({ hidden: ['second'] }));
    expect(offers(rows(host, HIDDEN)[0])).toEqual([
      ['first', 'Sale'],
      ['second', 'Offer'],
      ['third', 'Invoice'],
    ]);
    expect(host.textContent).not.toContain(NO_PANELS);
    await setValue(byLabel(host, 'Place'), 'sale');
    // The key of the old place stays until the person changes it.
    expect(offers(rows(host, HIDDEN)[0])).toEqual([
      ['second', 'second (not found)'],
      ['lines', 'Rental'],
    ]);
    expect(now().hidden).toEqual(['second']);
  });

  it('add, choose, move and remove give settings the block accepts', async () => {
    somePanels();
    const { host, now, valid } = await form(base());
    const accepted = (order: string[]) => {
      expect(now().order).toEqual(order);
      expect(valid()).toBe(true);
      expect(block.settings.safeParse(now()).success).toBe(true);
    };
    await click(add(host, ORDER));
    accepted(['first']);
    await click(add(host, ORDER));
    accepted(['first', 'second']);
    await setValue(rows(host, ORDER)[1], 'third');
    accepted(['first', 'third']);
    await click(button(group(host, ORDER), 'Move item 2 up'));
    accepted(['third', 'first']);
    await click(button(group(host, ORDER), 'Remove item 1'));
    accepted(['first']);
    expect(now().hidden).toBeUndefined();
  });

  it('a chosen panel is not offered twice, and nothing is added when none is left', async () => {
    somePanels();
    const { host, now } = await form(base({ hidden: ['first', 'third'] }));
    const keys = () => rows(host, HIDDEN).map((r) => offers(r).map(([key]) => key));
    expect(keys()).toEqual([
      ['first', 'second'],
      ['second', 'third'],
    ]);
    await click(add(host, HIDDEN));
    expect(now().hidden).toEqual(['first', 'third', 'second']);
    expect(keys()).toEqual([['first'], ['third'], ['second']]);
    expect(add(host, HIDDEN).disabled).toBe(true);
    // The other list is its own.
    expect(add(host, ORDER).disabled).toBe(false);
  });

  it('a key no panel has stays, also when something else is changed', async () => {
    somePanels();
    const { host, now, valid } = await form(base({ hidden: ['gone'] }));
    const [row] = rows(host, HIDDEN);
    expect(row?.value).toBe('gone');
    expect(offers(row)[0]).toEqual(['gone', 'gone (not found)']);
    await click(add(host, HIDDEN));
    expect(now().hidden).toEqual(['gone', 'first']);
    expect(valid()).toBe(true);
  });

  it('none registered: one sentence, nothing to add, a stored row can be removed', async () => {
    const { host, now, valid } = await form(base({ hidden: ['gone', 'lost'] }));
    expect(host.querySelectorAll('[data-slot="no-record-panels"]')).toHaveLength(2);
    expect(host.querySelector('[data-slot="no-record-panels"]')?.textContent).toBe(NO_PANELS);
    expect([add(host, HIDDEN).disabled, add(host, ORDER).disabled]).toEqual([true, true]);
    expect(rows(host, HIDDEN).map((r) => r.value)).toEqual(['gone', 'lost']);
    await click(button(group(host, HIDDEN), 'Remove item 1'));
    expect(now().hidden).toEqual(['lost']);
    expect(valid()).toBe(true);
    expect(add(host, HIDDEN).disabled).toBe(true);
  });

  it('follow the nearest place above, also inside an object of another block', async () => {
    somePanels();
    const keys = z.array(z.string().meta({ 'x-widget': 'recordPanel' }));
    const settings = z.object({
      on: z.string(),
      own: z.object({ on: z.string(), panels: keys }),
      inherited: z.object({ panels: keys }),
    });
    const def = { ...block, type: 'nested', settings } as unknown as AnyBlockDefinition;
    const { host } = await form(
      {
        on: 'customer',
        own: { on: 'sale', panels: ['lines'] },
        inherited: { panels: ['first'] },
      },
      def,
    );
    const lists = allByLabel(host, 'panels') as HTMLSelectElement[];
    expect(lists.map((l) => l.selectedOptions[0]?.textContent)).toEqual(['Rental', 'Sale']);
  });
});
