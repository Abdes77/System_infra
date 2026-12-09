// The role picker (T04S19): chips with a remove button, a search by name in the current language
// and by key, a list used from the keyboard, the limit `max`, and 500 roles drawn as 8 options.
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RolePicker, type RolePickerRole } from '../../src/index.tsx';
import { chooseRole, click, type Mounted, mount, setValue } from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const roles = (n: number): RolePickerRole[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `role-${String(i).padStart(3, '0')}`,
    key: `role_${i}`,
    name: { en: `Team ${i}`, de: `Gruppe ${i}` },
  }));
const FEW: RolePickerRole[] = [
  { id: 'a', key: 'sales', name: { en: 'Sales', de: 'Vertrieb' } },
  { id: 'b', key: 'support', name: { en: 'Support Desk' } },
  { id: 'c', key: 'viewer', name: { en: 'Viewer' } },
];

function Harness({
  list,
  max = 5,
  initial = [],
  spy,
}: {
  list: RolePickerRole[];
  max?: number;
  initial?: string[];
  spy?: (v: string[]) => void;
}) {
  const [value, setValue_] = useState<string[]>(initial);
  return (
    <>
      <RolePicker
        roles={list}
        value={value}
        max={max}
        label="Only for these roles"
        onChange={(v) => {
          spy?.(v);
          setValue_(v);
        }}
      />
      <button type="button" data-after="">
        after
      </button>
    </>
  );
}

async function draw(props: Parameters<typeof Harness>[0]) {
  view = mount();
  await view.render(<Harness {...props} />);
  const host = view.host;
  const box = () => host.querySelector('[role="combobox"]') as HTMLInputElement;
  const options = () => [...host.querySelectorAll('[role="option"]')] as HTMLElement[];
  const chips = () =>
    [...host.querySelectorAll('[data-slot="role-picker-chips"] li')].map((c) => c.textContent);
  const press = (key: string) =>
    act(async () => {
      box().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
  return { host, box, options, chips, press };
}

describe('role picker', () => {
  it('names the group, the box and the list, and counts the chosen roles', async () => {
    const { host, box, options } = await draw({ list: FEW, initial: ['a'] });
    expect(host.querySelector('fieldset > legend')?.textContent).toBe('Only for these roles');
    expect(box().getAttribute('aria-label')).toBe('Only for these roles: search roles');
    expect(host.querySelector('[data-slot="role-picker-count"]')?.textContent).toBe(
      '1 of 5 roles chosen',
    );
    expect(host.querySelector('[role="listbox"]')).toBeNull();
    expect(box().getAttribute('aria-expanded')).toBe('false');
    await act(async () => box().focus());
    const list = host.querySelector('[role="listbox"]') as HTMLElement;
    expect(list.getAttribute('aria-label')).toBe('Only for these roles');
    expect(list.getAttribute('aria-multiselectable')).toBe('true');
    expect(box().getAttribute('aria-controls')).toBe(list.id);
    expect(options().map((o) => o.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(box().getAttribute('aria-activedescendant')).toBe(options()[0]?.id);
  });

  it('finds a role by part of its name in the current language and by key', async () => {
    const { box, options } = await draw({ list: FEW });
    await act(async () => box().focus());
    await setValue(box(), 'desk');
    expect(options().map((o) => o.getAttribute('data-role-key'))).toEqual(['support']);
    await setValue(box(), 'VIE');
    expect(options().map((o) => o.getAttribute('data-role-key'))).toEqual(['viewer']);
    // The key finds a role whose name does not hold the text; the German name is not searched.
    await setValue(box(), 'sup');
    expect(options().map((o) => o.getAttribute('data-role-key'))).toEqual(['support']);
    await setValue(box(), 'vertrieb');
    expect(options()).toHaveLength(0);
    await setValue(box(), 'nothing');
    expect(options()).toHaveLength(0);
    expect(box().getAttribute('aria-expanded')).toBe('false');
  });

  it('chooses with the mouse, shows a chip and removes it with its button', async () => {
    const spy = vi.fn();
    const { host, box, chips } = await draw({ list: FEW, spy });
    await chooseRole(host as HTMLElement, 'sup', 'support');
    expect(spy).toHaveBeenLastCalledWith(['b']);
    expect(chips()).toEqual(['Support Desk×']);
    expect(document.activeElement).toBe(box());
    const remove = host.querySelector('button[aria-label="Remove Support Desk"]');
    await click(remove);
    expect(spy).toHaveBeenLastCalledWith([]);
    expect(chips()).toEqual([]);
    // No chip is left: the focus goes back to the box, not to the removed button.
    expect(document.activeElement).toBe(box());
  });

  it('keeps the focus on a chip when another chip is removed', async () => {
    const { host, chips } = await draw({ list: FEW, initial: ['a', 'b', 'c'] });
    const remove = (name: string) =>
      host.querySelector(`button[aria-label="Remove ${name}"]`) as HTMLElement;
    await act(async () => remove('Support Desk').focus());
    await click(remove('Support Desk'));
    expect(chips()).toEqual(['Sales×', 'Viewer×']);
    expect(document.activeElement).toBe(remove('Viewer'));
    await click(remove('Viewer'));
    expect(document.activeElement).toBe(remove('Sales'));
  });

  it('is used from the keyboard: arrows move, Enter and Space toggle, Escape closes', async () => {
    const spy = vi.fn();
    const { host, box, options, press } = await draw({ list: FEW, spy });
    await act(async () => box().focus());
    expect(box().getAttribute('aria-activedescendant')).toBe(options()[0]?.id);
    await press('ArrowDown');
    expect(box().getAttribute('aria-activedescendant')).toBe(options()[1]?.id);
    await press('ArrowDown');
    await press('ArrowDown');
    expect(box().getAttribute('aria-activedescendant')).toBe(options()[2]?.id);
    await press('ArrowUp');
    await press('Enter');
    expect(spy).toHaveBeenLastCalledWith(['b']);
    // The list stays open for the next choice; Space toggles while nothing is typed.
    expect(options()).toHaveLength(3);
    await press(' ');
    expect(spy).toHaveBeenLastCalledWith([]);
    expect(box().value).toBe('');
    // A space typed into the name is text, not a choice.
    await setValue(box(), 'support ');
    const calls = spy.mock.calls.length;
    await press(' ');
    expect(spy).toHaveBeenCalledTimes(calls);
    await press('Escape');
    expect(host.querySelector('[role="listbox"]')).toBeNull();
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(box());
    // The arrow key opens it again.
    await press('ArrowDown');
    expect(host.querySelector('[role="listbox"]')).not.toBeNull();
  });

  it('closes when the focus leaves, and an Escape with the list closed is left to the page', async () => {
    const { host, box } = await draw({ list: FEW });
    await act(async () => box().focus());
    expect(host.querySelector('[role="listbox"]')).not.toBeNull();
    await act(async () => (host.querySelector('[data-after]') as HTMLElement).focus());
    expect(host.querySelector('[role="listbox"]')).toBeNull();
    const seen = vi.fn();
    host.addEventListener('keydown', seen);
    await act(async () => {
      box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(seen).toHaveBeenCalled();
  });

  it('refuses a choice beyond `max` and says so', async () => {
    const spy = vi.fn();
    const { host, box, options, press } = await draw({
      list: FEW,
      max: 2,
      initial: ['a', 'b'],
      spy,
    });
    await act(async () => box().focus());
    expect(options()[2]?.getAttribute('aria-disabled')).toBe('true');
    await press('ArrowDown');
    await press('ArrowDown');
    await press('Enter');
    expect(spy).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      'At most 2 roles can be chosen.',
    );
    // Taking one away makes room and clears the message.
    await click(host.querySelector('button[aria-label="Remove Sales"]'));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(spy).toHaveBeenLastCalledWith(['b']);
  });

  it('draws at most one window of options with 500 roles, and still reaches the last one', async () => {
    const list = roles(500);
    const { host, box, options, press } = await draw({ list, max: 50 });
    await act(async () => box().focus());
    expect(options()).toHaveLength(8);
    expect(host.textContent).toContain('Showing 8 of 500. Type to narrow the list.');
    expect(options()[0]?.getAttribute('aria-setsize')).toBe('500');
    for (let i = 0; i < 499; i++) await press('ArrowDown');
    expect(options()).toHaveLength(8);
    const active = host.querySelector('[data-active="true"]') as HTMLElement;
    expect(active.getAttribute('aria-posinset')).toBe('500');
    expect(box().getAttribute('aria-activedescendant')).toBe(active.id);
    await press('Enter');
    expect(host.querySelector('[data-slot="role-picker-chips"]')?.textContent).toContain(
      'Team 499',
    );
    // Typing narrows the 500 to the matches.
    await setValue(box(), 'team 42');
    expect(options().map((o) => o.getAttribute('data-role-key'))).toEqual([
      'role_42',
      'role_420',
      'role_421',
      'role_422',
      'role_423',
      'role_424',
      'role_425',
      'role_426',
    ]);
  });

  it('shows a chosen role that is not in the list by its id', async () => {
    const { chips } = await draw({ list: FEW, initial: ['gone'] });
    expect(chips()).toEqual(['gone×']);
  });
});
