// The unit field (step TUI02S04b): a combobox of the tree of units, the name of a stored unit, and
// what stands for it while there is none. No rendered text or attribute holds a unit's id.
import { readFileSync } from 'node:fs';
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  FieldInput,
  FieldValue,
  type UnitNode,
  type UnitsState,
  unitOptions,
  type WidgetField,
} from '../src';
import FormBlock from '../src/blocks/form/Component.tsx';
import type { FormSettings } from '../src/blocks/form/settings.ts';
import { fakeRuntime, i18n, type Mounted, mount } from './contract/helpers';
import { formRuntime, formType, TITLE, TYPE } from './form/helpers';

const uid = (n: number) => `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`;
const node = (n: number, name: string, parent: number | null = null, archived = false) => ({
  id: uid(n),
  parentId: parent === null ? null : uid(parent),
  name: { en: name },
  archived,
});
const UNITS: UnitNode[] = [
  node(1, 'Oslo'),
  node(2, 'Sales', 1),
  node(3, 'Bergen'),
  node(4, 'Sales', 3),
  node(5, 'Closed shop', 1, true),
];
const field: WidgetField = {
  id: '44444444-4444-4444-8444-444444444444',
  key: 'unit',
  type: 'orgUnit',
};

const refetch = vi.fn();
function state(
  units: readonly UnitNode[] = UNITS,
  status: UnitsState['status'] = 'success',
): UnitsState {
  return {
    status,
    units: status === 'success' ? unitOptions(units, 'en') : [],
    refetch,
  };
}
const withUnits = (s: UnitsState = state()): BlockRuntime => ({
  ...fakeRuntime([]),
  orgUnits: { useUnits: () => s },
});

let m: Mounted | undefined;
afterEach(async () => {
  m?.unmount();
  m = undefined;
  refetch.mockReset();
  await act(async () => void (await i18n.changeLanguage('en')));
});
const tree = (node: React.ReactNode, runtime: BlockRuntime) => (
  <BlockRuntimeContext.Provider value={runtime}>{node}</BlockRuntimeContext.Provider>
);
async function show(node: React.ReactNode, runtime: BlockRuntime) {
  m = mount();
  await m.render(tree(node, runtime));
  return m.host;
}
function type(el: Element, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function key(el: Element, k: string) {
  const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  act(() => {
    el.dispatchEvent(event);
  });
  return event;
}
async function edit(value: string | null, runtime = withUnits()) {
  const onChange = vi.fn();
  const host = await show(<FieldInput field={field} value={value} onChange={onChange} />, runtime);
  const box = host.querySelector('input') as HTMLInputElement;
  return { host, onChange, box };
}
const options = (h: HTMLElement) => [...h.querySelectorAll('[role=option]')];
const names = (h: HTMLElement) => options(h).map((o) => o.querySelector('span')?.textContent);
const selected = (h: HTMLElement) => h.querySelector('[data-slot=unit-selected]')?.textContent;
/** Every text a person could read or hear: text, values, placeholders and labels. */
const readable = (h: HTMLElement) =>
  [
    h.textContent,
    ...[...h.querySelectorAll('*')].flatMap((e) => [
      (e as HTMLInputElement).value,
      ...[...e.attributes].map((a) => a.value),
    ]),
  ].join(' ');
const noIds = (h: HTMLElement) => expect(readable(h)).not.toContain('0190a2c4-0000-7000-8000-0000');

describe('UnitPicker', () => {
  it('is a combobox of the units in tree order, without the archived ones', async () => {
    const { host, box } = await edit(null);
    expect(box.getAttribute('role')).toBe('combobox');
    expect(box.getAttribute('aria-expanded')).toBe('false');
    act(() => box.focus());
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('[role=listbox]')?.id).toBe(box.getAttribute('aria-controls'));
    expect(host.querySelector('[role=listbox]')?.getAttribute('aria-label')).toBe('Units');
    expect(names(host)).toEqual(['Bergen', 'Sales', 'Oslo', 'Sales']);
    expect(options(host).map((o) => o.getAttribute('data-depth'))).toEqual(['0', '1', '0', '1']);
    expect((options(host)[1] as HTMLElement).style.paddingInlineStart).toBe('1.75rem');
    noIds(host);
  });

  it('gives the path as a second line to equal names only', async () => {
    const { host, box } = await edit(null);
    act(() => box.focus());
    expect(options(host).map((o) => o.querySelector('[data-slot=unit-path]')?.textContent)).toEqual(
      [undefined, 'Bergen / Sales', undefined, 'Oslo / Sales'],
    );
  });

  it('works by keyboard: arrows, Enter, Escape', async () => {
    const { host, onChange, box } = await edit(null);
    act(() => box.focus());
    const active = () => box.getAttribute('aria-activedescendant');
    expect(active()).toBe(options(host)[0]?.id);
    key(box, 'ArrowDown');
    expect(active()).toBe(options(host)[1]?.id);
    key(box, 'ArrowUp');
    key(box, 'ArrowUp');
    expect(active()).toBe(options(host)[3]?.id);
    expect(key(box, 'Enter').defaultPrevented).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith(uid(2));
    expect(box.getAttribute('aria-expanded')).toBe('false');

    key(box, 'ArrowDown');
    expect(box.getAttribute('aria-expanded')).toBe('true');
    // Handled before a listener of the document sees it, so a drawer around the form stays open.
    let handled: boolean | undefined;
    const drawer = (e: KeyboardEvent) => {
      handled = e.defaultPrevented;
    };
    document.addEventListener('keydown', drawer, true);
    key(box, 'Escape');
    document.removeEventListener('keydown', drawer, true);
    expect(handled).toBe(true);
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('opens on the stored unit, so that Enter alone does not replace it', async () => {
    const { host, onChange, box } = await edit(uid(1));
    act(() => box.focus());
    const active = () => box.getAttribute('aria-activedescendant');
    expect(active()).toBe(options(host)[2]?.id);
    key(box, 'Enter');
    expect(onChange.mock.calls.flat()).toEqual([uid(1)]);
    key(box, 'ArrowDown');
    expect(active()).toBe(options(host)[2]?.id);
    key(box, 'ArrowDown');
    expect(active()).toBe(options(host)[3]?.id);
    // A search that was taken back is no choice either.
    type(box, 'berg');
    expect(active()).toBe(options(host)[0]?.id);
    type(box, '');
    expect(active()).toBe(options(host)[2]?.id);
  });

  it.each([
    ['archived', uid(5)],
    ['unknown', uid(99)],
  ])('keeps a stored %s unit on Enter until an option is chosen', async (_, stored) => {
    const { host, onChange, box } = await edit(stored);
    act(() => box.focus());
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(box.getAttribute('aria-activedescendant')).toBeNull();
    expect(key(box, 'Enter').defaultPrevented).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    key(box, 'ArrowUp');
    expect(box.getAttribute('aria-activedescendant')).toBe(options(host)[3]?.id);
    key(box, 'ArrowDown');
    expect(box.getAttribute('aria-activedescendant')).toBe(options(host)[0]?.id);
    key(box, 'Enter');
    expect(onChange.mock.calls).toEqual([[uid(3)]]);
  });

  it('opens on the stored unit also when an arrow was pressed while units were loading', async () => {
    const { host, onChange, box } = await edit(uid(1), withUnits(state(UNITS, 'pending')));
    act(() => box.focus());
    key(box, 'ArrowDown');
    await m?.render(
      tree(<FieldInput field={field} value={uid(1)} onChange={onChange} />, withUnits()),
    );
    expect(box.getAttribute('aria-activedescendant')).toBe(options(host)[2]?.id);
    key(box, 'Enter');
    expect(onChange.mock.calls).toEqual([[uid(1)]]);
  });

  it('keeps the line with the name while the list is open, so nothing below moves', async () => {
    const { host, box } = await edit(uid(2));
    act(() => box.focus());
    expect(options(host).length).toBe(4);
    expect(selected(host)).toBe('Sales');
    act(() => box.blur());
    expect(selected(host)).toBe('Sales');
  });

  it('searches, picks with a click, and closes when the focus leaves', async () => {
    const { host, onChange, box } = await edit(null);
    act(() => box.focus());
    type(box, 'oslo');
    expect(names(host)).toEqual(['Oslo', 'Sales']);
    act(() => (options(host)[0] as HTMLElement).click());
    expect(onChange).toHaveBeenLastCalledWith(uid(1));
    act(() => box.click());
    type(box, 'zzz');
    expect(host.querySelector('[role=status]')?.textContent).toBe('No units match');
    expect(box.getAttribute('aria-expanded')).toBe('false');
    act(() => box.blur());
    expect(host.querySelector('[data-slot=unit-popup]')).toBeNull();
    expect(box.value).toBe('');
  });

  it('shows the name of the stored unit and clears it', async () => {
    const { host, onChange, box } = await edit(uid(2));
    expect(selected(host)).toBe('Sales');
    expect(box.placeholder).toBe('Sales');
    noIds(host);
    const clear = host.querySelector('button') as HTMLButtonElement;
    expect(clear.textContent).toBe('Clear unit');
    act(() => {
      clear.focus();
      clear.click();
    });
    expect(onChange).toHaveBeenLastCalledWith(null);
    // The button goes with the value: the focus is on the input, not lost with it. The list stays
    // closed, so that Enter right after it does not choose the first unit.
    expect(document.activeElement).toBe(box);
    expect(host.querySelector('[data-slot=unit-popup]')).toBeNull();
    key(box, 'Enter');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('keeps an archived unit that is stored, and lets it be replaced', async () => {
    const { host, onChange, box } = await edit(uid(5));
    expect(selected(host)).toBe('Closed shop (archived)');
    act(() => box.focus());
    expect(names(host)).not.toContain('Closed shop');
    act(() => (options(host)[2] as HTMLElement).click());
    expect(onChange).toHaveBeenLastCalledWith(uid(1));
  });

  it('says that a unit no longer exists, never its id', async () => {
    const { host } = await edit(uid(99));
    expect(selected(host)).toBe('A unit that no longer exists');
    noIds(host);
  });

  it('says that units are loading', async () => {
    const { host } = await edit(uid(1), withUnits(state(UNITS, 'pending')));
    expect(host.querySelector('[role=status]')?.textContent).toBe('Loading units…');
    expect((host.querySelector('input') as HTMLInputElement).placeholder).toBe('Loading units…');
    noIds(host);
  });

  it('says that there are no units yet', async () => {
    const { host, box } = await edit(null, withUnits(state([])));
    act(() => box.focus());
    expect(host.querySelector('[role=status]')?.textContent).toBe('There are no units yet.');
    expect(host.querySelector('[role=listbox]')).toBeNull();
  });

  it('keeps the value on an error and asks again on request', async () => {
    const { host, onChange } = await edit(uid(1), withUnits(state(UNITS, 'error')));
    expect(host.querySelector('[role=alert]')?.textContent).toBe('Units could not be loaded');
    const retry = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Try again');
    act(() => retry?.click());
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
    noIds(host);
  });

  it('draws at most 50 of 1,000 units and finds the others', async () => {
    const many = Array.from({ length: 1000 }, (_, i) =>
      node(i + 1, `Unit ${String(i).padStart(4, '0')}`),
    );
    const { host, box } = await edit(null, withUnits(state(many)));
    act(() => box.focus());
    expect(options(host)).toHaveLength(50);
    expect(host.querySelector('[role=status]')?.textContent).toBe('Type to find more');
    type(box, '0999');
    expect(names(host)).toEqual(['Unit 0999']);
    expect(host.querySelector('[role=status]')).toBeNull();
  });

  it('works right to left, indented from the start', async () => {
    const bundle = JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8')) as {
      records: object;
    };
    i18n.addResourceBundle('ar-XB', 'records', bundle.records, true, true);
    await act(async () => void (await i18n.changeLanguage('ar-XB')));
    const { host, box } = await edit(uid(5));
    expect(selected(host)).toContain('⟦');
    expect(selected(host)).toContain('Closed shop');
    act(() => box.focus());
    const lower = options(host)[1] as HTMLElement;
    expect(lower.style.paddingInlineStart).toBe('1.75rem');
    // Only the logical side is set, so it turns with the page.
    expect(lower.getAttribute('style')).toBe('padding-inline-start: 1.75rem;');
    noIds(host);
  });
});

describe('FieldValue of a unit field', () => {
  it('shows the name, the archived mark and the words for an unknown unit', async () => {
    const host = await show(
      <>
        <FieldValue field={field} value={uid(2)} />
        <FieldValue field={field} value={uid(5)} />
        <FieldValue field={field} value={uid(99)} />
        <FieldValue field={field} value={null} />
      </>,
      withUnits(),
    );
    expect([...host.querySelectorAll('[data-slot=field-value]')].map((e) => e.textContent)).toEqual(
      ['Sales', 'Closed shop (archived)', 'A unit that no longer exists', '—'],
    );
    noIds(host);
  });

  it('says loading, and on an error asks again without opening the row', async () => {
    const loading = await show(
      <FieldValue field={field} value={uid(1)} />,
      withUnits(state(UNITS, 'pending')),
    );
    expect(loading.textContent).toBe('Loading units…');
    m?.unmount();
    const row = vi.fn();
    const host = await show(
      // biome-ignore lint/a11y/noStaticElementInteractions: stands for the row of a list
      // biome-ignore lint/a11y/useKeyWithClickEvents: stands for the row of a list
      <div onClick={row}>
        <FieldValue field={field} value={uid(1)} />
      </div>,
      withUnits(state(UNITS, 'error')),
    );
    expect(host.querySelector('[role=alert]')?.textContent).toBe('Units could not be loaded');
    act(() => host.querySelector('button')?.click());
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(row).not.toHaveBeenCalled();
  });
});

describe('without a unit lookup', () => {
  it('says that units are switched off, read-only and without the id', async () => {
    const onChange = vi.fn();
    const host = await show(
      <>
        <FieldInput field={field} value={uid(1)} onChange={onChange} />
        <FieldValue field={field} value={uid(1)} />
      </>,
      // A member's runtime; a customer, who gets no list of the members, reads a dash.
      {
        ...fakeRuntime([]),
        people: {
          usePeople: () => ({ status: 'success', people: [] }),
          useNames: () => ({}),
        },
      },
    );
    const box = host.querySelector('input') as HTMLInputElement;
    expect(box.readOnly).toBe(true);
    expect(box.value).toBe('A unit (units are switched off)');
    expect(box.getAttribute('role')).toBeNull();
    expect(host.querySelector('[data-slot=field-value]')?.textContent).toBe(
      'A unit (units are switched off)',
    );
    noIds(host);
    m?.unmount();
    const empty = await show(
      <FieldInput field={field} value={null} onChange={onChange} />,
      fakeRuntime([]),
    );
    expect((empty.querySelector('input') as HTMLInputElement).value).toBe('');
    expect(empty.querySelector('input')?.placeholder).toBe('Units are switched off');
  });

  it('switches both ways on an open field', async () => {
    const node = (
      <>
        <FieldInput field={field} value={uid(2)} onChange={() => {}} />
        <FieldValue field={field} value={uid(2)} />
      </>
    );
    const host = await show(node, withUnits());
    const box = () => host.querySelector('input') as HTMLInputElement;
    act(() => box().focus());
    expect(options(host).length).toBe(4);
    await m?.render(tree(node, fakeRuntime([])));
    expect(box().value).toBe('A unit (units are switched off)');
    expect(options(host)).toEqual([]);
    await m?.render(tree(node, withUnits()));
    expect(box().getAttribute('role')).toBe('combobox');
    expect(selected(host)).toBe('Sales');
    expect(host.querySelector('[data-slot=field-value]')?.textContent).toBe('Sales');
    await m?.render(tree(node, fakeRuntime([])));
    expect(box().readOnly).toBe(true);
    noIds(host);
  });
});

describe('a save the server refuses for a unit', () => {
  it.each([
    ['unknown_org_unit', 'Choose a unit of this organization.'],
    ['archived_org_unit', 'This unit is archived. Choose an active unit.'],
  ])('shows the sentence of %s at the field until it is edited', async (code, sentence) => {
    const UNIT_FIELD = uid(70);
    const base = formType();
    const rt = formRuntime({
      type: {
        ...base,
        fields: [...base.fields, { ...field, id: UNIT_FIELD, name: { en: 'Unit' }, order: 90 }],
      } as typeof base,
    });
    const actions = rt.runtime.useAction();
    actions.createRecord = async () => {
      throw Object.assign(new Error('refused'), {
        code: 'VALIDATION',
        issues: [{ path: UNIT_FIELD, code }],
      });
    };
    const settings: FormSettings = {
      typeId: TYPE,
      mode: 'create',
      sections: [{ fields: [TITLE, UNIT_FIELD] }],
      defaults: [],
    } as unknown as FormSettings;
    function Form() {
      const [emit] = useState(() => vi.fn());
      return <FormBlock id={uid(71)} settings={settings} emit={emit} />;
    }
    const host = await show(<Form />, { ...rt.runtime, orgUnits: { useUnits: () => state() } });
    type(host.querySelector(`[data-field="${TITLE}"] input`) as Element, 'New');
    await act(async () => host.querySelector<HTMLButtonElement>('button[type=submit]')?.click());
    const refused = () => host.querySelector(`[data-field="${UNIT_FIELD}"] [role=alert]`);
    expect(refused()?.textContent).toBe(sentence);
    const box = host.querySelector(`[data-field="${UNIT_FIELD}"] input`) as HTMLInputElement;
    expect(box.getAttribute('aria-describedby')).toBe(refused()?.id);
    act(() => box.focus());
    key(box, 'Enter');
    expect(refused()).toBeNull();
    expect(box.getAttribute('aria-describedby')).toBeNull();
  });
});
