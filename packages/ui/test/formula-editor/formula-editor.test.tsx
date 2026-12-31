import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactNode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import catalog from '../../../i18n/locales/en.json';
import { Dialog, DialogContent, DialogTitle } from '../../src';
import {
  type FormulaCheckResult,
  FormulaEditor,
  type FormulaEditorProps,
} from '../../src/formula-editor/index.ts';
import { functions, names } from './names.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let i18n: Awaited<ReturnType<typeof initI18n>>;
let host: HTMLElement;
let root: Root;

beforeAll(async () => {
  i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => catalog }) });
});

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

type Given = Partial<FormulaEditorProps>;
let setValue: (value: string) => void;

function Held({ initial, ...given }: Given & { initial: string }) {
  const [value, set] = useState(initial);
  setValue = set;
  return (
    <FormulaEditor
      label="Formula"
      names={names}
      functions={functions}
      {...given}
      value={value}
      onChange={set}
    />
  );
}

function render(node: ReactNode) {
  act(() => root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>));
}
const mount = (given: Given = {}, initial = '') => render(<Held initial={initial} {...given} />);

const area = () => document.querySelector('textarea') as HTMLTextAreaElement;
const options = () =>
  [...document.querySelectorAll('[role="listbox"]:not([hidden]) [role="option"]')] as HTMLElement[];
const labels = () => options().map((o) => o.firstElementChild?.textContent);
const selected = () => options().find((o) => o.getAttribute('aria-selected') === 'true');
const status = () => document.querySelector('[role="status"]')?.textContent;
const stateLine = () => document.querySelector('[aria-live="polite"]') as HTMLElement;
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === name);

/** As a person typing: the browser's own value setter, the cursor, then the input event. */
function type(text: string, caret = text.length, inputType = 'insertText') {
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    set?.call(area(), text);
    area().setSelectionRange(caret, caret);
    area().dispatchEvent(new InputEvent('input', { bubbles: true, inputType }));
  });
}

function press(key: string, more: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
  act(() => {
    area().dispatchEvent(event);
  });
  return event;
}

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const ok = (resultType: unknown = 'number'): FormulaCheckResult => ({
  ok: true,
  issues: [],
  resultType,
});

describe('suggestions', () => {
  it('QU05.16 offers fields, relations and functions by name or label and replaces the word', () => {
    mount();
    type('gro');
    expect(labels()).toEqual(['Gross total']);
    type('1 + s');
    expect(labels()).toEqual(['Status', 'SUM', 'SWITCH', 'Gross total', 'Customer', 'Tasks']);
    // A press keeps the focus in the text area (by touch too).
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    act(() => {
      options()[1]?.dispatchEvent(down);
    });
    expect(down.defaultPrevented).toBe(true);
    act(() => options()[1]?.click());
    expect(area().value).toBe('1 + SUM(');
    expect(area().selectionStart).toBe(8);
    expect(options()).toHaveLength(0);
  });

  it('QU05.16 draws at most 8 and pages through the rest', () => {
    mount();
    press(' ', { ctrlKey: true });
    const all = names.length + functions.length;
    expect(options()).toHaveLength(8);
    expect(selected()?.getAttribute('aria-posinset')).toBe('1');
    expect(selected()?.getAttribute('aria-setsize')).toBe(String(all));
    // More than drawn: the number is there for the eye too.
    const count = document.querySelector('[role="status"]');
    expect(count?.textContent).toBe(`${all} suggestions`);
    expect(count?.classList.contains('sr-only')).toBe(false);
    type('gro');
    expect(count?.classList.contains('sr-only')).toBe(true);
    type('', 0, 'deleteContentBackward');
    press(' ', { ctrlKey: true });
    press('PageDown');
    expect(selected()?.getAttribute('aria-posinset')).toBe('9');
    expect(options()).toHaveLength(8);
    press('PageDown');
    expect(selected()?.getAttribute('aria-posinset')).toBe(String(all));
    press('PageUp');
    expect(selected()?.getAttribute('aria-posinset')).toBe(String(all - 8));
  });

  it('QU05.17 follows a relation, and inserts an option id in a text literal', () => {
    mount();
    type('custom');
    press('Enter');
    expect(area().value).toBe('customer.');
    // The list opens again on the related type's fields.
    expect(labels()).toEqual(['Name', 'Rank', 'Region']);
    type('status = "');
    expect(labels()).toEqual(['Open', 'Done']);
    type('status = "Do');
    press('Tab');
    expect(area().value).toBe('status = "o2"');
    expect(options()).toHaveLength(0);
  });

  it('QU05.18 shows the signature of the call, the current parameter marked, and its help', () => {
    mount();
    type('IF(total > 0, ROUND(total, ');
    const signature = () => document.querySelector('[data-slot="formula-signature"]');
    expect(signature()?.querySelector('code')?.textContent).toBe('ROUND(number, places)');
    expect(signature()?.querySelector('[aria-current="true"]')?.textContent).toBe('places');
    expect(signature()?.textContent).toContain(catalog.formula.fn.ROUND);
    type('1 + 2');
    expect(signature()).toBeNull();
  });
});

describe('the chosen suggestion in sight (TUI05-F5)', () => {
  /** What was brought into sight, by its place in the list, and how. */
  const scrolled: [string | null, unknown][] = [];
  const proto = Element.prototype as { scrollIntoView?: unknown };
  const own = proto.scrollIntoView;
  beforeEach(() => {
    scrolled.length = 0;
    proto.scrollIntoView = function (this: Element, how: unknown) {
      scrolled.push([this.getAttribute('aria-posinset'), how]);
    };
  });
  afterEach(() => {
    proto.scrollIntoView = own;
  });
  // `nearest`: nothing moves when the option is visible already.
  const nearest = (n: number) => [String(n), { block: 'nearest' }];

  it('brings it into sight when the list opens, after a key and after typing', () => {
    mount();
    expect(scrolled).toEqual([]);
    press(' ', { ctrlKey: true });
    expect(scrolled).toEqual([nearest(1)]);
    press('ArrowDown');
    press('PageDown');
    // Fewer than a page are left, so this is the last one.
    const last = names.length + functions.length;
    expect(scrolled.slice(1)).toEqual([nearest(2), nearest(last)]);
    expect(selected()?.getAttribute('aria-posinset')).toBe(String(last));
    scrolled.length = 0;
    type('gro');
    expect(scrolled.at(-1)).toEqual(nearest(1));
  });

  // Measured in Chromium with the real shell; here only that the room is asked for.
  it('stops above the navigation the shell has at the bottom', () => {
    mount();
    press(' ', { ctrlKey: true });
    expect(options()).toHaveLength(8);
    for (const option of options())
      expect(option.className).toMatch(/in-\[\[data-navigation\]\S+:scroll-mb-/);
  });

  it('moves nothing for the pointer, a drawing without a change or a closed list', () => {
    mount();
    press(' ', { ctrlKey: true });
    scrolled.length = 0;
    act(() => {
      for (const kind of ['mouseover', 'mousemove', 'pointermove', 'mousedown'])
        options()[3]?.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true }));
    });
    mount();
    expect(options()).toHaveLength(8);
    press('Escape');
    type('1 + 2');
    expect(options()).toHaveLength(0);
    expect(scrolled).toEqual([]);
  });
});

describe('checking', () => {
  it('QU05.19 calls check once per pause of 300 ms and not for an empty text', async () => {
    const check = vi.fn(async () => ok());
    mount({ check });
    await wait(1000);
    expect(check).not.toHaveBeenCalled();
    type('1');
    await wait(299);
    type('1 +');
    await wait(299);
    type('1 + 2');
    await wait(299);
    expect(check).not.toHaveBeenCalled();
    await wait(1);
    expect(check.mock.calls).toEqual([['1 + 2']]);
    await wait(1000);
    expect(check).toHaveBeenCalledTimes(1);
    type('');
    await wait(1000);
    expect(check).toHaveBeenCalledTimes(1);
    expect(stateLine().textContent).toBe('');
  });

  it('QU05.19 drops an answer for an older text and checks again for another checkKey', async () => {
    const answers: ((r: FormulaCheckResult) => void)[] = [];
    const check = vi.fn(() => new Promise<FormulaCheckResult>((done) => answers.push(done)));
    const onResult = vi.fn();
    render(<Held initial="1" check={check} onResult={onResult} checkKey="number" />);
    await wait(300);
    expect(stateLine().textContent).toBe('Checking…');
    type('"a"');
    await wait(300);
    await act(async () => answers[1]?.(ok('text')));
    await act(async () => answers[0]?.(ok('number')));
    expect(stateLine().textContent).toBe('Correct. Result: Text');
    expect(onResult.mock.calls.filter(([r]) => r !== null)).toEqual([[ok('text')]]);
    render(<Held initial="1" check={check} onResult={onResult} checkKey="text" />);
    expect(stateLine().textContent).toBe('');
    expect(onResult.mock.lastCall).toEqual([null]);
    await wait(300);
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('QU05.20 shows the first error, its place over several lines and after an emoji', async () => {
    const text = 'CONCAT("😀",\n  "😀😀" & nope)';
    const from = text.indexOf('nope');
    mount({
      check: async () => ({
        ok: false,
        issues: [
          { code: 'unknown_name', from, to: from + 4, name: 'nope' },
          { code: 'syntax', from: 0, to: 1 },
        ],
      }),
    });
    type(text);
    await wait(300);
    expect(stateLine().textContent).toContain(
      '"nope" is not a field, relation or variable you can use here.',
    );
    expect(stateLine().textContent).not.toContain(catalog.formula.issue.syntax);
    // Two emoji are two characters, though four UTF-16 units.
    expect(stateLine().textContent).toContain('Line 2, character 10');
    expect(stateLine().querySelector('mark')?.textContent).toBe('nope');
    act(() => button('Go to the error')?.click());
    expect(document.activeElement).toBe(area());
    expect([area().selectionStart, area().selectionEnd]).toEqual([from, from + 4]);
  });

  it('QU05.20 names the covered text, shows the result type, and knows unknown codes', async () => {
    let answer: FormulaCheckResult = {
      ok: false,
      issues: [{ code: 'unknown_option', from: 9, to: 13 }],
    };
    mount({ check: async () => answer });
    type('status = "zz"');
    await wait(300);
    expect(stateLine().textContent).toContain('"zz" is not one of the options');
    answer = { ok: false, issues: [{ code: 'something_new' }] };
    type('1');
    await wait(300);
    expect(stateLine().textContent).toBe('The formula is not accepted here.');
    expect(button('Go to the error')).toBeUndefined();
    answer = ok({ choice: 'x' });
    type('status');
    await wait(300);
    expect(stateLine().textContent).toBe('Correct. Result: Option');
  });

  it('QU05.20 says when the check failed and checks again on request', async () => {
    const check = vi.fn<(f: string) => Promise<FormulaCheckResult>>();
    check.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(ok());
    const onResult = vi.fn();
    mount({ check, onResult }, '1');
    await wait(300);
    expect(stateLine().textContent).toBe('The formula could not be checked.');
    expect(area().getAttribute('aria-invalid')).toBe('false');
    expect(onResult.mock.calls.every(([r]) => r === null)).toBe(true);
    // The button goes away; the focus goes to the text area, not to the page.
    act(() => {
      button('Check again')?.focus();
      button('Check again')?.click();
    });
    expect(button('Check again')).toBeUndefined();
    expect(document.activeElement).toBe(area());
    await wait(300);
    expect(stateLine().textContent).toBe('Correct. Result: Number');
  });

  it('QU05.20 shows the issues the caller hands in, without checking', () => {
    mount({ issues: [{ code: 'syntax', from: 3, to: 3 }] }, '1 +');
    expect(stateLine().textContent).toContain(catalog.formula.issue.syntax);
    expect(stateLine().textContent).toContain('Line 1, character 4');
    expect(area().getAttribute('aria-invalid')).toBe('true');
  });
});

describe('keyboard and screen reader', () => {
  it('QU05.21 opens, moves, accepts and closes by keyboard alone', () => {
    mount();
    // Closed: Enter and Tab are the browser's.
    expect(press('Enter').defaultPrevented).toBe(false);
    expect(press('Tab').defaultPrevented).toBe(false);
    type('s');
    expect(selected()?.textContent).toContain('Status');
    expect(press('ArrowDown').defaultPrevented).toBe(true);
    expect(selected()?.textContent).toContain('SUM');
    press('ArrowUp');
    press('ArrowUp');
    expect(selected()?.textContent).toContain('Tasks');
    press('ArrowDown');
    expect(press('Enter').defaultPrevented).toBe(true);
    expect(area().value).toBe('status');
    type('');
    press(' ', { ctrlKey: true });
    expect(options().length).toBeGreaterThan(0);
    press('ArrowLeft');
    expect(options()).toHaveLength(0);
    type('s');
    expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(options()).toHaveLength(0);
  });

  it('QU05.21 opens on a letter, a dot and a quote only', () => {
    mount();
    for (const text of ['1', '1 ', 'total(', '1.', '"a"']) {
      type(text);
      expect(options(), text).toHaveLength(0);
    }
    type('total', 5, 'insertFromPaste');
    expect(options()).toHaveLength(0);
    type('tot');
    type('to', 2, 'deleteContentBackward');
    expect(labels()).toEqual(['Gross total', 'Customer']);
    type('', 0, 'deleteContentBackward');
    expect(options()).toHaveLength(0);
  });

  it('QU05.21 suggests during a composition, as phone keyboards type, and leaves it its keys', () => {
    mount();
    const compose = (name: string) =>
      act(() => {
        area().dispatchEvent(new CompositionEvent(name, { bubbles: true }));
      });
    compose('compositionstart');
    type('s', 1, 'insertCompositionText');
    expect(labels()?.[0]).toBe('Status');
    for (const key of ['Enter', 'Tab', 'ArrowDown', 'ArrowLeft'])
      expect(press(key).defaultPrevented, key).toBe(false);
    expect(press('Escape', { isComposing: true }).defaultPrevented).toBe(false);
    expect(selected()?.textContent).toContain('Status');
    expect(area().value).toBe('s');
    compose('compositionend');
    // Safari sends the key that ended the composition after its end, as 229.
    expect(press('Enter', { keyCode: 229 }).defaultPrevented).toBe(false);
    expect(area().value).toBe('s');

    // A touch on a suggestion ends the composition; the list does not open again.
    compose('compositionstart');
    type('st', 2, 'insertCompositionText');
    act(() => options()[0]?.click());
    compose('compositionend');
    expect(area().value).toBe('status');
    expect(options()).toHaveLength(0);
  });

  it('QU05.21 Escape closes the list only, so a dialog around it stays open', () => {
    const onOpenChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent aria-describedby={undefined} closeLabel="Close">
          <DialogTitle>Field</DialogTitle>
          <Held initial="" />
        </DialogContent>
      </Dialog>,
    );
    type('s');
    expect(options().length).toBeGreaterThan(0);
    press('Escape');
    expect(options()).toHaveLength(0);
    expect(onOpenChange).not.toHaveBeenCalled();
    press('Escape');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('QU05.21 stays until a press beside it is over, so that press is not lost', async () => {
    render(
      <>
        <Held initial="" />
        <button type="button">Save</button>
      </>,
    );
    const save = button('Save') as HTMLButtonElement;
    const point = (name: string) =>
      act(() => {
        save.dispatchEvent(new Event(name, { bubbles: true }));
      });
    act(() => area().focus());
    type('s');
    // A mouse: the text loses the focus while the button is held down.
    point('pointerdown');
    act(() => save.focus());
    await wait(400);
    expect(options().length).toBeGreaterThan(0);
    point('pointerup');
    expect(options().length).toBeGreaterThan(0);
    await wait(0);
    expect(options()).toHaveLength(0);
    // A finger: it is up again before the text loses the focus, and the click follows at once.
    act(() => area().focus());
    type('st');
    point('pointerdown');
    point('pointerup');
    await wait(0);
    expect(options().length).toBeGreaterThan(0);
    act(() => save.focus());
    expect(options().length).toBeGreaterThan(0);
    await wait(0);
    expect(options()).toHaveLength(0);
    // Nobody presses: the focus alone goes on.
    act(() => area().focus());
    type('s');
    act(() => save.focus());
    await wait(0);
    expect(options()).toHaveLength(0);
  });

  it('QU05.21 is a labelled text area with dir ltr, described by its error, politely', async () => {
    document.documentElement.dir = 'rtl';
    mount({ check: async () => ({ ok: false, issues: [{ code: 'syntax', from: 0, to: 1 }] }) });
    const text = area();
    expect(document.querySelector(`label[for="${text.id}"]`)?.textContent).toBe('Formula');
    expect(text.getAttribute('dir')).toBe('ltr');
    expect(text.maxLength).toBe(4000);
    expect(text.getAttribute('role')).toBeNull();
    expect(text.getAttribute('aria-expanded')).toBeNull();
    expect(text.getAttribute('aria-autocomplete')).toBe('list');
    expect(text.getAttribute('aria-haspopup')).toBe('listbox');
    const list = document.getElementById(text.getAttribute('aria-controls') ?? '');
    expect(list?.getAttribute('role')).toBe('listbox');
    expect(text.getAttribute('aria-activedescendant')).toBeNull();
    expect(text.getAttribute('aria-invalid')).toBe('false');
    const described = () =>
      (text.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent)
        .join(' ');
    expect(described()).toContain(catalog.formula.editor.hint);

    type('s');
    expect(text.getAttribute('aria-activedescendant')).toBe(selected()?.id);
    expect(status()).toBe('6 suggestions');
    type('gro');
    expect(status()).toBe('1 suggestion');
    press('Escape');
    expect(status()).toBe('');

    await wait(300);
    expect(text.getAttribute('aria-invalid')).toBe('true');
    expect(described()).toContain(catalog.formula.issue.syntax);
    expect(stateLine().id).not.toBe('');
    expect(text.getAttribute('aria-describedby')).toContain(stateLine().id);
    expect(stateLine().querySelector('code')?.getAttribute('dir')).toBe('ltr');
    document.documentElement.removeAttribute('dir');
  });

  it('QU05.21 takes a new value from the caller', () => {
    mount({}, 'total');
    act(() => setValue('status'));
    expect(area().value).toBe('status');
    expect(options()).toHaveLength(0);
  });
});

describe('a caller with names and problems of its own', () => {
  // As a workflow step has them: variables only, no record type, the check is the caller's.
  const workflow: FormulaEditorProps['names'] = [
    {
      name: 'trigger',
      label: 'Trigger',
      kind: 'variable',
      children: () => [
        {
          name: 'record',
          label: 'Started by',
          kind: 'variable',
          children: () => [{ name: 'amount', label: 'Amount', kind: 'field' }],
        },
      ],
    },
    {
      name: 'steps',
      label: 'Earlier steps',
      kind: 'variable',
      children: () => [
        {
          name: 'lookup',
          label: 'Look up',
          kind: 'variable',
          children: () => [{ name: 'total', label: 'Total', kind: 'field' }],
        },
      ],
    },
  ];

  it('QU05.17 suggests and inserts dotted names of variables', () => {
    mount({ names: workflow });
    type('trig');
    press('Enter');
    expect(area().value).toBe('trigger.');
    expect(labels()).toEqual(['Started by']);
    press('Enter');
    expect(area().value).toBe('trigger.record.');
    expect(labels()).toEqual(['Amount']);
    press('Enter');
    expect(area().value).toBe('trigger.record.amount');
    type('trigger.record.amount + steps.lookup.to');
    press('Tab');
    expect(area().value).toBe('trigger.record.amount + steps.lookup.total');
  });

  it('QU05.20 shows the first problem handed in, at its place', () => {
    const text = 'trigger.record.amount +\n  steps.lookup.totl';
    const from = text.indexOf('steps');
    mount({ names: workflow, issues: [{ code: 'unknown_name', from, to: text.length }] }, text);
    expect(stateLine().textContent).toContain('"steps.lookup.totl" is not a field');
    expect(stateLine().textContent).toContain('Line 2, character 3');
    act(() => button('Go to the error')?.click());
    expect([area().selectionStart, area().selectionEnd]).toEqual([from, text.length]);
  });
});
