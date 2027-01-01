import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  FieldInput,
  FieldValue,
  type Person,
  type WidgetField,
} from '../src';
import { fakeRuntime, type Mounted, mount } from './contract/helpers';

const ANA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const GONE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const NONAME = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PEOPLE: Person[] = [
  { id: ANA, name: 'Ana Silva' },
  { id: BEN, name: 'Ben Okafor' },
  { id: NONAME, name: '' },
];
const field: WidgetField = {
  id: '44444444-4444-4444-8444-444444444444',
  key: 'owner',
  type: 'user',
};

const searches: string[] = [];
function withPeople(status: 'pending' | 'success' = 'success'): BlockRuntime {
  return {
    ...fakeRuntime([]),
    people: {
      usePeople: (query) => {
        searches.push(query);
        const q = query.toLowerCase();
        return {
          status,
          people: q ? PEOPLE.filter((p) => p.name.toLowerCase().includes(q)) : [],
        };
      },
      useNames: (ids) =>
        Object.fromEntries(
          ids.flatMap((i) => {
            const p = PEOPLE.find((x) => x.id === i);
            return p ? [[i, p.name]] : [];
          }),
        ),
    },
  };
}

let m: Mounted | undefined;
afterEach(() => {
  m?.unmount();
  m = undefined;
  searches.length = 0;
});
async function show(node: React.ReactNode, runtime: BlockRuntime) {
  m = mount();
  await m.render(
    <BlockRuntimeContext.Provider value={runtime}>{node}</BlockRuntimeContext.Provider>,
  );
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
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });
}
async function edit(value: string | null, runtime = withPeople()) {
  const onChange = vi.fn();
  const host = await show(<FieldInput field={field} value={value} onChange={onChange} />, runtime);
  const box = host.querySelector('input') as HTMLInputElement;
  return { host, onChange, box };
}
const options = (h: HTMLElement) => [...h.querySelectorAll('[role=option]')];

describe('UserPicker', () => {
  it('is a combobox that asks the people lookup while typing', async () => {
    const { host, box } = await edit(null);
    expect(box.getAttribute('role')).toBe('combobox');
    expect(box.getAttribute('aria-expanded')).toBe('false');
    act(() => box.focus());
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('[role=listbox]')?.id).toBe(box.getAttribute('aria-controls'));
    type(box, 'sil');
    expect(searches.at(-1)).toBe('sil');
    expect(options(host).map((o) => o.textContent)).toEqual(['Ana Silva']);
  });

  it('picks with the keyboard: arrows, Enter, Escape', async () => {
    const { host, onChange, box } = await edit(null);
    act(() => box.focus());
    type(box, 'a');
    expect(options(host).map((o) => o.textContent)).toEqual(['Ana Silva', 'Ben Okafor']);
    expect(box.getAttribute('aria-activedescendant')).toBe(options(host)[0]?.id);
    key(box, 'ArrowDown');
    expect(box.getAttribute('aria-activedescendant')).toBe(options(host)[1]?.id);
    key(box, 'ArrowDown');
    expect(box.getAttribute('aria-activedescendant')).toBe(options(host)[0]?.id);
    key(box, 'ArrowUp');
    expect(box.getAttribute('aria-activedescendant')).toBe(options(host)[1]?.id);
    key(box, 'Enter');
    expect(onChange).toHaveBeenLastCalledWith(BEN);
    expect(box.getAttribute('aria-expanded')).toBe('false');

    act(() => box.focus());
    type(box, 'ana');
    key(box, 'Escape');
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('picks with a click', async () => {
    const { host, onChange, box } = await edit(null);
    act(() => box.focus());
    type(box, 'ben');
    act(() => (options(host)[0] as HTMLElement).click());
    expect(onChange).toHaveBeenLastCalledWith(BEN);
  });

  it('shows the name of the stored id and clears it', async () => {
    const { host, onChange, box } = await edit(ANA);
    expect(host.querySelector('[data-slot=user-selected]')?.textContent).toBe('Ana Silva');
    expect(box.placeholder).toBe('Ana Silva');
    const clear = host.querySelector('button') as HTMLButtonElement;
    expect(clear.textContent).toBe('Clear person');
    act(() => clear.click());
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('says so when nobody matches and while loading', async () => {
    const none = await edit(null);
    act(() => none.box.focus());
    type(none.box, 'zzz');
    expect(none.host.querySelector('[role=listbox]')?.textContent).toBe('No people match');
    m?.unmount();
    const loading = await edit(null, withPeople('pending'));
    act(() => loading.box.focus());
    type(loading.box, 'zzz');
    expect(loading.host.querySelector('[role=listbox]')?.textContent).toBe('Loading…');
  });

  it('shows a former member as such', async () => {
    const { host } = await edit(GONE);
    expect(host.querySelector('[data-slot=user-selected]')?.textContent).toBe('Former member');
  });
});

describe('FieldValue of a user field', () => {
  it('shows the name, and the catalog text for an id the lookup does not return', async () => {
    const host = await show(
      <>
        <FieldValue field={field} value={ANA} />
        <FieldValue field={field} value={GONE} />
      </>,
      withPeople(),
    );
    expect([...host.querySelectorAll('[data-slot=field-value]')].map((e) => e.textContent)).toEqual(
      ['Ana Silva', 'Former member'],
    );
  });

  it('says that a member has no name, neither the id nor the former-member text', async () => {
    const host = await show(<FieldValue field={field} value={NONAME} />, withPeople());
    expect(host.textContent).toBe('A member without a name');
    m?.unmount();
    const { host: input } = await edit(NONAME);
    expect(input.querySelector('[data-slot=user-selected]')?.textContent).toBe(
      'A member without a name',
    );
  });
});

describe('without a people lookup', () => {
  it('FieldValue shows a dash, never the id', async () => {
    const host = await show(<FieldValue field={field} value={ANA} />, fakeRuntime([]));
    expect(host.textContent).toBe('—');
    expect(host.innerHTML).not.toContain(ANA);
  });
  it('FieldInput stays a plain text input', async () => {
    const onChange = vi.fn();
    const host = await show(
      <FieldInput field={field} value={null} onChange={onChange} />,
      fakeRuntime([]),
    );
    const box = host.querySelector('input') as HTMLInputElement;
    expect(box.getAttribute('role')).toBeNull();
    type(box, ANA);
    expect(onChange).toHaveBeenLastCalledWith(ANA);
  });
});
