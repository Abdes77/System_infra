// `RecordPicker` with no page open (step TUI23S11): the runtime's `usePageScope` throws, as it does
// in the settings, and the record types come as an argument.
import type { ResolvedRecordType } from '@erp/config';
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type LoadStatus,
  RecordPicker,
  type RecordPickerProps,
} from '../../src';
import { fakeRuntime, type Mounted, mount } from '../contract/helpers';

const TYPE = '11111111-1111-4111-8111-111111111111';
const NAME = '22222222-2222-4222-8222-222222222222';
const ACME = '33333333-3333-4333-8333-333333333333';
const BOLT = '55555555-5555-4555-8555-555555555555';
const GONE = '66666666-6666-4666-8666-666666666666';
const NAMES: Record<string, string> = { [ACME]: 'Acme Ltd', [BOLT]: 'Bolt Ltd' };

const named = [{ id: TYPE, labelFieldId: NAME }] as unknown as ResolvedRecordType[];
const nameless = [{ id: TYPE }] as unknown as ResolvedRecordType[];

/** Answers by the searched term, as the runtime's cache is keyed by the query. */
let answers: Record<string, { status: LoadStatus; ids: string[] }>;
let asked: { typeId: string; filter?: unknown }[];
/** An answer that came late: the picker is told to draw again. */
let arrive: () => void;

const termOf = (filter: unknown) =>
  (filter as { root: { right: { value: string } } } | undefined)?.root.right.value ?? '';

const runtime: BlockRuntime = {
  ...fakeRuntime([]),
  useRecords: (query) => {
    const q = query as { typeId: string; filter?: unknown };
    asked.push(q);
    const { status, ids } = answers[termOf(q.filter)] ?? { status: 'pending', ids: [] };
    return {
      status,
      rows: ids.map((id) => ({ id, typeId: TYPE }) as never),
      error: status === 'error' ? { code: 'FORBIDDEN', message: 'no' } : null,
      hasMore: false,
      loadMore() {},
      refetch() {},
    };
  },
  useLabels: (_type, ids) => ({
    status: 'success',
    labels: Object.fromEntries(ids.filter((i) => NAMES[i]).map((i) => [i, NAMES[i] as string])),
  }),
};

let m: Mounted | undefined;
afterEach(() => {
  m?.unmount();
  m = undefined;
});

type Over = Partial<RecordPickerProps>;

async function show(over: Over = {}) {
  asked = [];
  answers ??= {};
  const onChange = vi.fn();
  function Held() {
    const [value, setValue] = useState<string | null>(over.value ?? null);
    const [, draw] = useState(0);
    arrive = () => act(() => draw((n) => n + 1));
    return (
      <RecordPicker
        typeId={TYPE}
        recordTypes={named}
        id="who"
        {...over}
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
      />
    );
  }
  m = mount();
  await m.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <Held />
    </BlockRuntimeContext.Provider>,
  );
  const host = m.host;
  const box = host.querySelector('input') as HTMLInputElement;
  return { host, box, onChange };
}

const full = () => {
  answers = {
    '': { status: 'success', ids: [ACME, BOLT] },
    bo: { status: 'success', ids: [BOLT] },
  };
};
const options = (host: Element) => [...host.querySelectorAll('[role=option]')] as HTMLElement[];
const texts = (host: Element) => options(host).map((o) => o.textContent);
function type(box: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    set?.call(box, value);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
/** Presses a key; false when the picker kept it for itself. */
function press(box: HTMLInputElement, key: string, keyCode = 0): boolean {
  const event = new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true });
  act(() => void box.dispatchEvent(event));
  return !event.defaultPrevented;
}
const focus = (box: HTMLInputElement) => act(() => box.focus());

describe('RecordPicker with no page open', () => {
  it('searches by the name field and chooses', async () => {
    full();
    const { host, box, onChange } = await show();
    focus(box);
    expect(texts(host)).toEqual(['Acme Ltd', 'Bolt Ltd']);
    type(box, ' bo ');
    expect(asked.at(-1)?.typeId).toBe(TYPE);
    expect(JSON.stringify(asked.at(-1)?.filter)).toContain(NAME);
    expect(texts(host)).toEqual(['Bolt Ltd']);
    act(() => options(host)[0]?.click());
    expect(onChange).toHaveBeenLastCalledWith(BOLT);
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('[data-slot=reference-selected]')?.textContent).toBe('Bolt Ltd');
    expect(box.value).toBe('');
  });

  it('takes the choice away', async () => {
    full();
    const { host, onChange } = await show({ value: ACME });
    act(() => host.querySelector('button')?.click());
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(host.querySelector('button')).toBeNull();
    expect(host.querySelector('[data-slot=reference-selected]')).toBeNull();
  });

  it('keeps the list open when the caller refuses the choice', async () => {
    full();
    asked = [];
    m = mount();
    await m.render(
      <BlockRuntimeContext.Provider value={runtime}>
        <RecordPicker
          typeId={TYPE}
          recordTypes={named}
          id="who"
          value={null}
          onChange={() => false}
        />
      </BlockRuntimeContext.Provider>,
    );
    const box = m.host.querySelector('input') as HTMLInputElement;
    focus(box);
    act(() => options(m?.host as Element)[0]?.click());
    expect(box.getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the answer of the newest question, not of a slower older one', async () => {
    answers = { '': { status: 'success', ids: [] } };
    const { host, box } = await show();
    focus(box);
    type(box, 'ac');
    expect(host.querySelector('[role=listbox]')?.textContent).toBe('Loading…');
    type(box, 'bo');
    answers.bo = { status: 'success', ids: [BOLT] };
    arrive();
    expect(texts(host)).toEqual(['Bolt Ltd']);
    // The older question is answered last: the list stays that of what stands in the box.
    answers.ac = { status: 'success', ids: [ACME] };
    arrive();
    expect(texts(host)).toEqual(['Bolt Ltd']);
  });

  it('says that a type without a name field is found by scrolling only', async () => {
    full();
    const { host, box } = await show({ recordTypes: nameless, describedBy: 'hint' });
    const note = host.querySelector('#who-scroll');
    expect(note?.textContent).toMatch(/by scrolling the list only/);
    expect(box.getAttribute('aria-describedby')).toBe('hint who-scroll');
    focus(box);
    type(box, 'bo');
    expect(asked.at(-1)?.filter).toBeUndefined();
    expect(texts(host)).toEqual(['Acme Ltd', 'Bolt Ltd']);
  });

  it('says nothing about scrolling for a named type', async () => {
    full();
    const { host, box } = await show({ describedBy: 'hint' });
    expect(host.querySelector('#who-scroll')).toBeNull();
    expect(box.getAttribute('aria-describedby')).toBe('hint');
  });

  it('never writes an id for a chosen record whose name does not come', async () => {
    full();
    const { host } = await show({ value: GONE });
    const chosen = host.querySelector('[data-slot=reference-selected]');
    expect(chosen?.textContent).toBe('A record you cannot see');
    expect(host.innerHTML).not.toContain(GONE);
  });

  it('is shut when disabled', async () => {
    full();
    const { host, box } = await show({ value: ACME, disabled: true });
    expect(box.disabled).toBe(true);
    expect(host.querySelector('button')?.disabled).toBe(true);
  });

  it('is used by keyboard alone', async () => {
    full();
    const { host, box, onChange } = await show({ value: ACME });
    focus(box);
    expect(press(box, 'Enter')).toBe(true);
    press(box, 'ArrowDown');
    press(box, 'ArrowDown');
    expect(host.querySelector('[data-active]')?.textContent).toBe('Bolt Ltd');
    expect(box.getAttribute('aria-activedescendant')).toBe('who-option-1');
    expect(press(box, 'Enter')).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith(BOLT);
    expect(host.querySelector('[role=listbox]')).toBeNull();
  });

  it('Escape closes the list alone, keeps the value, and is handled before a drawer', async () => {
    full();
    const { host, box, onChange } = await show({ value: ACME });
    focus(box);
    press(box, 'ArrowDown');
    // A drawer around the picker listens on the document in the capture phase.
    const seen: boolean[] = [];
    const drawer = (e: KeyboardEvent) => void seen.push(e.defaultPrevented);
    document.addEventListener('keydown', drawer, true);
    press(box, 'Escape', 229);
    expect(host.querySelector('[role=listbox]')).not.toBeNull();
    press(box, 'Escape');
    expect(host.querySelector('[role=listbox]')).toBeNull();
    // With the list closed the next Escape is the drawer's.
    press(box, 'Escape');
    document.removeEventListener('keydown', drawer, true);
    expect(seen).toEqual([false, true, false]);
    expect(onChange).not.toHaveBeenCalled();
    expect(host.querySelector('[data-slot=reference-selected]')?.textContent).toBe('Acme Ltd');
  });

  it('says that a refused search did not work, and keeps what was typed', async () => {
    answers = {
      '': { status: 'success', ids: [ACME] },
      bo: { status: 'error', ids: [] },
    };
    const { host, box, onChange } = await show();
    focus(box);
    type(box, 'bo');
    expect(host.querySelector('[role=alert]')?.textContent).toBe(
      'The search did not work. Try again.',
    );
    expect(host.querySelector('[role=listbox]')).toBeNull();
    expect(box.getAttribute('aria-expanded')).toBe('false');
    // Enter does not send the form around the picker.
    expect(press(box, 'Enter')).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    expect(box.value).toBe('bo');
    expect(press(box, 'Escape')).toBe(false);
    expect(host.querySelector('[role=alert]')).toBeNull();
  });
});
