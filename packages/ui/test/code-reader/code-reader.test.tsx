import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type KeyboardEvent, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import catalog from '../../../i18n/locales/en.json';
import { CodeReader } from '../../src/components/code-reader/index.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const texts = catalog.common.codeReader;
const CONSOLE = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;
let i18n: Awaited<ReturnType<typeof initI18n>>;
let host: HTMLElement;
let root: Root;
let onCode: ReturnType<typeof vi.fn<(text: string, format: string) => void>>;
let written: ReturnType<typeof vi.fn<() => void>>;

beforeAll(async () => {
  i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => catalog }) });
});

beforeEach(() => {
  written = vi.fn<() => void>();
  for (const method of CONSOLE) vi.spyOn(console, method).mockImplementation(written);
  onCode = vi.fn();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  // In every case of this file: neither the reader nor React wrote anything.
  expect(written).not.toHaveBeenCalled();
});

function render(node: ReactNode) {
  act(() => root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>));
}
const mount = () => render(<CodeReader label="Serial number" onCode={onCode} />);

const field = () => host.querySelector('input') as HTMLInputElement;
const useButton = () => host.querySelector('button') as HTMLButtonElement;
const status = () => host.querySelector('[role="status"]') as HTMLElement;
const alert = () => host.querySelector('[role="alert"]');
const shown = () => status().querySelector('bdi') as HTMLElement;

/** The browser's own change of a field: its value setter, then the input event. */
function put(value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field(), value);
  field().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
}

function key(name: string, more: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key: name,
    bubbles: true,
    cancelable: true,
    ...more,
  });
  field().dispatchEvent(event);
  return event;
}

/** A hand scanner: every key and the Enter with no drawing in between. */
function scan(text: string) {
  for (const sign of text) if (!key(sign).defaultPrevented) put(field().value + sign);
  return key('Enter');
}

/** A text put in at once and given on with Enter. */
const enter = (text: string) =>
  act(() => {
    put(text);
    key('Enter');
  });

describe('CodeReader, the field to type in', () => {
  it('ties the label and the hint to the field and shows its buttons', () => {
    mount();
    expect(host.querySelector('label')?.htmlFor).toBe(field().id);
    expect(host.querySelector('label')?.textContent).toBe('Serial number');
    expect(
      document.getElementById(field().getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe(texts.typeHint);
    expect(field().getAttribute('aria-invalid')).toBe('false');
    expect(field().hasAttribute('maxlength')).toBe(false);
    expect([...host.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      texts.use,
      texts.scan,
      texts.choosePicture,
    ]);
    expect(host.querySelector('form')).toBeNull();
  });

  it('draws the typed code from left to right in a page that runs the other way', () => {
    render(
      <div dir="rtl">
        <CodeReader label="Serial number" onCode={onCode} />
      </div>,
    );
    expect(field().dir).toBe('ltr');
  });

  it('reads two whole codes of 40 keys sent without a pause', () => {
    mount();
    const first = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ01234567890123';
    const second = [...first].reverse().join('');
    expect(first).toHaveLength(40);
    act(() => {
      field().focus();
      scan(first);
      scan(second);
    });
    expect(onCode.mock.calls).toEqual([
      [first, 'typed'],
      [second, 'typed'],
    ]);
    expect(field().value).toBe('');
    expect(document.activeElement).toBe(field());
  });

  it('stops the Enter, so a form around the reader is not sent', () => {
    const onSubmit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    const onKeyDown = vi.fn((event: KeyboardEvent) => event.key);
    render(
      <form onSubmit={onSubmit} onKeyDown={onKeyDown}>
        <CodeReader label="Serial number" onCode={onCode} />
      </form>,
    );
    let last: globalThis.KeyboardEvent | undefined;
    act(() => {
      last = scan('A1');
    });
    expect(last?.defaultPrevented).toBe(true);
    // An empty field stops it too: a second Enter of the scanner must not send the form.
    act(() => {
      last = key('Enter');
    });
    expect(last?.defaultPrevented).toBe(true);
    expect(onKeyDown.mock.results.map((r) => r.value)).toEqual(['A', '1']);
    act(() => put('B2'));
    act(() => useButton().click());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onCode.mock.calls).toEqual([
      ['A1', 'typed'],
      ['B2', 'typed'],
    ]);
  });

  it('gives a code on with the button, and the field has the focus again', () => {
    mount();
    act(() => put('SN-1'));
    act(() => {
      useButton().focus();
      useButton().click();
    });
    expect(onCode.mock.calls).toEqual([['SN-1', 'typed']]);
    expect(field().value).toBe('');
    expect(document.activeElement).toBe(field());
  });

  it('listens in its own field only', () => {
    render(
      <>
        <input data-other="" type="password" />
        <CodeReader label="Serial number" onCode={onCode} />
      </>,
    );
    const other = host.querySelector('[data-other]') as HTMLInputElement;
    act(() => {
      for (const name of ['s', 'e', 'c', 'Enter']) {
        other.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
      }
    });
    expect(onCode).not.toHaveBeenCalled();
    expect(status().textContent).toBe('');
  });

  it('leaves the Enter alone that ends a composed word', () => {
    mount();
    act(() => put('にほん'));
    let event: globalThis.KeyboardEvent | undefined;
    act(() => {
      event = key('Enter', { isComposing: true });
    });
    expect(event?.defaultPrevented).toBe(false);
    // Safari: the composition has ended already, only the key code tells.
    act(() => {
      key('Enter', { keyCode: 229 });
    });
    expect(onCode).not.toHaveBeenCalled();
    expect(field().value).toBe('にほん');
  });

  it('trims what is typed and does nothing for an empty field', () => {
    mount();
    enter('  SN 1 \t');
    expect(onCode.mock.calls).toEqual([['SN 1', 'typed']]);
    enter('   ');
    act(() => useButton().click());
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(alert()).toBeNull();
  });

  it('gives U+001D to the caller unchanged', () => {
    mount();
    enter('0109506000134352\u001D10ABC');
    expect(onCode.mock.calls).toEqual([['0109506000134352\u001D10ABC', 'typed']]);
    expect(shown().textContent).toBe('0109506000134352\uFFFD10ABC');
  });
});

describe('CodeReader, a text it refuses', () => {
  const refusal = () => {
    const ids = (field().getAttribute('aria-describedby') ?? '').split(' ');
    return ids.map((id) => document.getElementById(id)?.textContent);
  };

  it('takes 2,000 characters; 2,001 stay whole in the field with the sentence', () => {
    mount();
    enter('7'.repeat(2000));
    expect(onCode.mock.calls).toEqual([['7'.repeat(2000), 'typed']]);
    enter('7'.repeat(2001));
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(field().value).toBe('7'.repeat(2001));
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(refusal()).toEqual([texts.typeHint, texts.tooLong]);
    expect(alert()?.textContent).toBe(texts.tooLong);
    expect(status().textContent).toBe('');
    // Marked whole: the keys of the next scan replace it.
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 2001]);
  });

  it('refuses NUL and a half surrogate, until the text is changed', () => {
    mount();
    for (const bad of ['a\0b', 'a\uD83Db']) {
      enter(bad);
      expect(field().value).toBe(bad);
      expect(refusal()).toEqual([texts.typeHint, texts.unusable]);
      act(() => put('ab'));
      expect(alert()).toBeNull();
      expect(field().getAttribute('aria-invalid')).toBe('false');
    }
    expect(onCode).not.toHaveBeenCalled();
    act(() => {
      key('Enter');
    });
    expect(onCode.mock.calls).toEqual([['ab', 'typed']]);
  });
});

describe('CodeReader, what it shows and says', () => {
  it('draws a foreign text as text only', () => {
    mount();
    for (const foreign of [
      'https://unit.example.test/a?b=c',
      'javascript:alert(1)',
      '<img src=x onerror=alert(1)>',
      '$t(common:save) {{lng}} <b>x</b>',
      '$& $1 {{code}} &amp;',
    ]) {
      enter(foreign);
      expect(onCode).toHaveBeenLastCalledWith(foreign, 'typed');
      expect(status().textContent).toBe(`Code found: ${foreign}`);
      expect(shown().dir).toBe('ltr');
      expect([...shown().childNodes].map((node) => node.nodeType)).toEqual([Node.TEXT_NODE]);
      expect(host.querySelector('a, img, b, script, iframe, [href], [src]')).toBeNull();
    }
  });

  it('shows a sign that turns the line, and at most 80 characters', () => {
    mount();
    enter('SN\u202E1234');
    expect(onCode).toHaveBeenLastCalledWith('SN\u202E1234', 'typed');
    expect(shown().textContent).toBe('SN\uFFFD1234');
    enter('x'.repeat(200));
    expect(shown().textContent).toBe(`${'x'.repeat(79)}…`);
  });

  it('says each code once, the same code twice as well', async () => {
    mount();
    expect(host.querySelectorAll('[role="status"], [aria-live]')).toHaveLength(1);
    const region = status();
    const said: string[] = [];
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        for (const node of change.addedNodes) said.push(node.textContent ?? '');
        if (change.type === 'characterData') said.push(change.target.textContent ?? '');
      }
    });
    observer.observe(region, { childList: true, characterData: true, subtree: true });
    enter('SN-1');
    enter('SN-1');
    enter('SN-2');
    mount();
    await Promise.resolve();
    observer.disconnect();
    expect(said).toEqual(['Code found: SN-1', 'Code found: SN-1', 'Code found: SN-2']);
    expect(onCode).toHaveBeenCalledTimes(3);
    expect(status()).toBe(region);
  });

  it('leaves an exception of the caller to the caller and stays ready', () => {
    const own = new Error('The form is closed');
    onCode.mockImplementationOnce(() => {
      throw own;
    });
    const thrown: unknown[] = [];
    const listen = (event: ErrorEvent) => {
      event.preventDefault();
      thrown.push(event.error);
    };
    window.addEventListener('error', listen);
    mount();
    enter('SECRET-1');
    window.removeEventListener('error', listen);
    expect(thrown).toEqual([own]);
    expect(field().value).toBe('');
    enter('SN-2');
    expect(onCode).toHaveBeenLastCalledWith('SN-2', 'typed');
  });

  it('leaves the focus where the caller puts it', () => {
    onCode.mockImplementation(() => host.querySelector<HTMLElement>('[data-next]')?.focus());
    render(
      <>
        <CodeReader label="Serial number" onCode={onCode} />
        <input data-next="" />
      </>,
    );
    enter('SN-1');
    expect(document.activeElement).toBe(host.querySelector('[data-next]'));
  });
});
