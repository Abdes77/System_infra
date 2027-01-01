import type { FieldValue as Stored } from '@erp/records/model';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WidgetField } from '../../src';
import { type BlockRuntime, BlockRuntimeContext, FieldInput, FieldValue } from '../../src';
import { fakeRuntime, type Mounted, mount } from '../contract/helpers';

const TARGET = '11111111-1111-4111-8111-111111111111';
const LABEL_FIELD = '22222222-2222-4222-8222-222222222222';
const ROW = '33333333-3333-4333-8333-333333333333';
const ROW_2 = '55555555-5555-4555-8555-555555555555';
const f = (type: WidgetField['type'], extra: Partial<WidgetField> = {}): WidgetField => ({
  id: '44444444-4444-4444-8444-444444444444',
  key: 'f',
  type,
  ...extra,
});
const options = [
  { id: 'a', label: { en: 'Alpha' } },
  { id: 'b', label: { en: 'Beta' } },
];

const queries: unknown[] = [];
let found = [ROW];
function runtime(): BlockRuntime {
  return {
    ...fakeRuntime([]),
    useRecords: (q) => {
      queries.push(q);
      return {
        status: 'success',
        rows: found.map((id) => ({ id, typeId: TARGET }) as never),
        error: null,
        hasMore: false,
        loadMore() {},
        refetch() {},
      };
    },
    useLabels: (_t, ids) => ({
      status: 'success',
      labels: Object.fromEntries(
        ids.map((i) => [i, i === ROW ? 'Acme Ltd' : i === ROW_2 ? 'Bolt Ltd' : i]),
      ),
    }),
    usePageScope: () => ({
      pageId: 'p',
      scope: { user: { id: null }, now: '2026-01-01T00:00:00.000Z' },
      recordTypes: [{ id: TARGET, labelFieldId: LABEL_FIELD } as never],
      setVariable() {},
    }),
  };
}

let m: Mounted | undefined;
afterEach(() => {
  m?.unmount();
  m = undefined;
  found = [ROW];
});
async function show(node: React.ReactNode) {
  m = mount();
  await m.render(
    <BlockRuntimeContext.Provider value={runtime()}>{node}</BlockRuntimeContext.Provider>,
  );
  return m.host;
}
function type(el: Element, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set;
  act(() => {
    set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function edit(field: WidgetField, value: Stored | null, currency?: string) {
  const onChange = vi.fn();
  const host = await show(
    <FieldInput field={field} value={value} onChange={onChange} currency={currency} />,
  );
  return { host, onChange };
}
const text = (h: HTMLElement) => h.textContent;

describe('FieldValue: display of a stored value', () => {
  const cases: [WidgetField, Stored | null, string][] = [
    [f('text'), 'hello', 'hello'],
    [f('longText'), 'a\nb', 'a\nb'],
    [f('number'), 1234.5, '1,234.5'],
    [f('money'), { amount: 1234, currency: 'EUR' }, '€12.34'],
    [f('date'), '2026-03-05', 'Mar 5, 2026'],
    [f('boolean'), true, 'Yes'],
    [f('boolean'), false, 'No'],
    [f('choice', { options }), 'b', 'Beta'],
    [f('multiChoice', { options }), ['a', 'b'], 'AlphaBeta'],
    [f('reference', { targetTypeId: TARGET }), ROW, 'Acme Ltd'],
    [f('user'), TARGET, '—'],
    [f('email'), 'a@b.co', 'a@b.co'],
    [f('phone'), '+4912345', '+4912345'],
    [f('url'), 'https://x.test/p', 'https://x.test/p'],
    [f('attachment'), [ROW], '1 file'],
    [f('attachment'), [ROW, TARGET], '2 files'],
    [f('text'), null, '—'],
  ];
  it.each(cases)('%j shows %j as %s', async (field, value, shown) => {
    const host = await show(<FieldValue field={field} value={value} />);
    expect(text(host)).toBe(shown);
  });
  it('shows a date-time in the browser zone', async () => {
    const iso = '2026-03-05T10:30:00.000Z';
    const host = await show(<FieldValue field={f('dateTime')} value={iso} />);
    const want = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(iso),
    );
    expect(text(host)).toBe(want);
  });
  it('shows a choice as plain text unless a badge is asked for', async () => {
    const host = await show(<FieldValue field={f('choice', { options })} value="b" />);
    expect(host.querySelector('[data-slot="badge"], [data-variant]')).toBeNull();
    expect(host.querySelector('span[data-slot="field-value"]')?.textContent).toBe('Beta');
  });
  it('shows a choice as a secondary badge with the attributes of the text', async () => {
    const field = f('choice', { options });
    const host = await show(<FieldValue field={field} value="b" choiceAs="badge" />);
    const badge = host.querySelector('[data-variant="secondary"]');
    expect(badge?.getAttribute('data-slot')).toBe('field-value');
    expect(badge?.getAttribute('data-type')).toBe('choice');
    expect(badge?.textContent).toBe('Beta');
  });
  it('shows an empty choice as empty, never as a badge', async () => {
    const field = f('choice', { options });
    const host = await show(<FieldValue field={field} value={null} choiceAs="badge" />);
    expect(host.querySelector('[data-variant]')).toBeNull();
    expect(host.querySelector('[data-empty]')?.textContent).toBe('—');
  });
  it('leaves the markup of a money value as it was', async () => {
    const money = { amount: 1234, currency: 'EUR' };
    const host = await show(<FieldValue field={f('money')} value={money} choiceAs="badge" />);
    expect(host.innerHTML).toBe('<span data-slot="field-value" data-type="money">€12.34</span>');
  });
  it('links email, phone and url', async () => {
    const host = await show(
      <>
        <FieldValue field={f('email')} value="a@b.co" />
        <FieldValue field={f('phone')} value="+49" />
        <FieldValue field={f('url')} value="https://x.test" />
      </>,
    );
    expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      'mailto:a@b.co',
      'tel:+49',
      'https://x.test',
    ]);
  });
});

describe('FieldInput: the stored value an edit produces', () => {
  it.each([
    ['text', '  hi ', 'hi'],
    ['email', 'A@B.co', 'a@b.co'],
    ['phone', '+4912', '+4912'],
    ['url', 'https://x.test', 'https://x.test'],
    ['number', '12.5', 12.5],
    ['date', '2026-03-05', '2026-03-05'],
  ] as const)('%s', async (type_, typed, stored) => {
    const { host, onChange } = await edit(f(type_), null);
    type(host.querySelector('input') as Element, typed);
    expect(onChange).toHaveBeenLastCalledWith(stored);
  });
  it('long text', async () => {
    const { host, onChange } = await edit(f('longText'), null);
    type(host.querySelector('textarea') as Element, 'a\nb');
    expect(onChange).toHaveBeenLastCalledWith('a\nb');
  });
  it('money 12.34 becomes 1234 with the currency', async () => {
    const { host, onChange } = await edit(f('money'), null, 'EUR');
    type(host.querySelector('input') as Element, '12.34');
    expect(onChange).toHaveBeenLastCalledWith({ amount: 1234, currency: 'EUR' });
  });
  it('money respects the minor unit of the currency', async () => {
    const jpy = await edit(f('money'), null, 'JPY');
    type(jpy.host.querySelector('input') as Element, '500');
    expect(jpy.onChange).toHaveBeenLastCalledWith({ amount: 500, currency: 'JPY' });
  });
  it('money shows the stored amount in major units', async () => {
    const { host } = await edit(f('money'), { amount: 1050, currency: 'EUR' });
    expect((host.querySelector('input') as HTMLInputElement).value).toBe('10.50');
  });
  it('a date stays a date', async () => {
    const { host, onChange } = await edit(f('date'), null);
    type(host.querySelector('input') as Element, '2026-12-31');
    expect(onChange).toHaveBeenLastCalledWith('2026-12-31');
    expect(onChange.mock.lastCall?.[0]).not.toContain('T');
  });
  it('a date-time is typed in the browser zone and stored in UTC', async () => {
    const { host, onChange } = await edit(f('dateTime'), null);
    type(host.querySelector('input') as Element, '2026-03-05T10:30');
    expect(onChange).toHaveBeenLastCalledWith(new Date('2026-03-05T10:30').toISOString());
  });
  it('a date-time shows in local form', async () => {
    const iso = '2026-03-05T10:30:00.000Z';
    const { host } = await edit(f('dateTime'), iso);
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, '0');
    expect((host.querySelector('input') as HTMLInputElement).value).toBe(
      `2026-03-05T${p(d.getHours())}:${p(d.getMinutes())}`.replace(
        '2026-03-05',
        `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
      ),
    );
  });
  it('boolean', async () => {
    const { host, onChange } = await edit(f('boolean'), false);
    act(() => (host.querySelector('input') as HTMLInputElement).click());
    expect(onChange).toHaveBeenLastCalledWith(true);
  });
  it('choice', async () => {
    const { host, onChange } = await edit(f('choice', { options }), null);
    const select = host.querySelector('select') as HTMLSelectElement;
    act(() => {
      select.value = 'b';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith('b');
  });
  it('multi choice', async () => {
    const { host, onChange } = await edit(f('multiChoice', { options }), ['b']);
    const boxes = host.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    act(() => boxes[0]?.click());
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b']);
  });
  it('user', async () => {
    const { host, onChange } = await edit(f('user'), null);
    type(host.querySelector('input') as Element, TARGET.toUpperCase());
    expect(onChange).toHaveBeenLastCalledWith(TARGET);
  });
  it('reference picks a record through useRecords and labels', async () => {
    const field = f('reference', { targetTypeId: TARGET });
    const { host, onChange } = await edit(field, null);
    const box = host.querySelector('input') as HTMLInputElement;
    act(() => box.focus());
    type(box, 'acme');
    const last = queries.at(-1) as { typeId: string; filter?: unknown };
    expect(last.typeId).toBe(TARGET);
    expect(JSON.stringify(last.filter)).toContain(LABEL_FIELD);
    const option = host.querySelector('[role=option]') as HTMLElement;
    expect(option.textContent).toBe('Acme Ltd');
    act(() => option.click());
    expect(onChange).toHaveBeenLastCalledWith(ROW);
  });
  it('reference is chosen by keyboard alone', async () => {
    found = [ROW, ROW_2];
    const { host, onChange } = await edit(f('reference', { targetTypeId: TARGET }), ROW);
    const box = host.querySelector('input') as HTMLInputElement;
    /** Presses a key; false when the field kept it for itself. */
    const press = (key: string): boolean => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      act(() => void box.dispatchEvent(event));
      return !event.defaultPrevented;
    };
    const at = () =>
      host.querySelector(`[id="${box.getAttribute('aria-activedescendant')}"]`)?.textContent;
    act(() => box.focus());
    // Only reached: Enter is the form's, and what stands in the field stays.
    expect(at()).toBeUndefined();
    expect(press('Enter')).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    press('ArrowDown');
    expect(at()).toBe('Acme Ltd');
    press('ArrowDown');
    expect(at()).toBe('Bolt Ltd');
    expect(host.querySelector('[data-active]')?.textContent).toBe('Bolt Ltd');
    press('ArrowDown');
    expect(at()).toBe('Acme Ltd');
    press('ArrowUp');
    expect(at()).toBe('Bolt Ltd');
    expect(press('Enter')).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith(ROW_2);
    expect(box.getAttribute('aria-expanded')).toBe('false');

    // Typing starts at the first one; Escape and Tab close the list and choose nothing.
    type(box, 'a');
    expect(at()).toBe('Acme Ltd');
    expect(press('Escape')).toBe(false);
    expect(host.querySelector('[role=listbox]')).toBeNull();
    press('ArrowUp');
    expect(at()).toBe('Bolt Ltd');
    expect(press('Tab')).toBe(true);
    expect(host.querySelector('[role=listbox]')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  it('reference: the option the arrow keys are at is scrolled into the list', async () => {
    found = [ROW, ROW_2];
    const into = vi.spyOn(Element.prototype, 'scrollIntoView');
    const { host } = await edit(f('reference', { targetTypeId: TARGET }), null);
    const box = host.querySelector('input') as HTMLInputElement;
    act(() => box.focus());
    expect(into).not.toHaveBeenCalled();
    const press = () =>
      act(() => {
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
    press();
    press();
    expect(into.mock.contexts.map((el) => (el as Element).textContent)).toEqual([
      'Acme Ltd',
      'Bolt Ltd',
    ]);
    expect(into).toHaveBeenLastCalledWith({ block: 'nearest' });
    into.mockRestore();
  });
  it('reference: Enter that ends a word of an input method chooses nothing', async () => {
    const { host, onChange } = await edit(f('reference', { targetTypeId: TARGET }), null);
    const box = host.querySelector('input') as HTMLInputElement;
    act(() => box.focus());
    type(box, 'a');
    const enter = (keyCode: number) =>
      act(() => {
        const init = { key: 'Enter', keyCode, bubbles: true, cancelable: true };
        box.dispatchEvent(new KeyboardEvent('keydown', init));
      });
    enter(229);
    expect(onChange).not.toHaveBeenCalled();
    expect(box.getAttribute('aria-expanded')).toBe('true');
    enter(13);
    expect(onChange).toHaveBeenLastCalledWith(ROW);
  });
  it('reference: a search without an answer does not send the form', async () => {
    found = [];
    const { host, onChange } = await edit(f('reference', { targetTypeId: TARGET }), null);
    const box = host.querySelector('input') as HTMLInputElement;
    act(() => box.focus());
    type(box, 'zzz');
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    act(() => void box.dispatchEvent(enter));
    expect(enter.defaultPrevented).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });
  it('clears with null', async () => {
    const { host, onChange } = await edit(f('text'), 'x');
    type(host.querySelector('input') as Element, '');
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe('FieldInput: validation and read-only', () => {
  it('shows the catalog message and reports no value for a refused edit', async () => {
    const { host, onChange } = await edit(f('url'), null);
    type(host.querySelector('input') as Element, 'ftp://x');
    expect(onChange).not.toHaveBeenCalled();
    expect(host.querySelector('[role=alert]')?.textContent).toBe(
      'This value is not in the right format.',
    );
  });
  it('refuses money with too many decimals', async () => {
    const { host, onChange } = await edit(f('money'), null, 'EUR');
    type(host.querySelector('input') as Element, '1.234');
    expect(onChange).not.toHaveBeenCalled();
    expect(host.querySelector('[role=alert]')).not.toBeNull();
  });
  it('says why an amount with two readings is refused', async () => {
    const { host, onChange } = await edit(f('money'), null, 'KWD');
    type(host.querySelector('input') as Element, '2,500');
    expect(onChange).not.toHaveBeenCalled();
    expect(host.querySelector('[role=alert]')?.textContent).toBe(
      'This amount can be read in two ways. Write “.” before the decimals, or leave out the sign between the thousands.',
    );
    type(host.querySelector('input') as Element, '2.500');
    expect(onChange).toHaveBeenLastCalledWith({ amount: 2500, currency: 'KWD' });
    expect(host.querySelector('[role=alert]')).toBeNull();
  });
  it('refuses a number that is not one', async () => {
    const { host, onChange } = await edit(f('number'), null);
    type(host.querySelector('input') as Element, 'abc');
    expect(onChange).not.toHaveBeenCalled();
  });
  it('renders a read-only field as FieldValue', async () => {
    const { host } = await edit(f('text', { readonly: true }), 'fixed');
    expect(host.querySelector('input')).toBeNull();
    expect(text(host)).toBe('fixed');
  });
});
