// The print button in the page: when it shows, the button and the menu, and the dialog that
// follows one file: every state, notices, each error, retry, close, double press and focus.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { printButtonBlock } from '../../src/blocks/print.button/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  INVOICE,
  node,
  printRuntime,
  QUOTE,
  RECORD,
  refusal,
  SLIP,
  settings,
  TEMPLATES,
  TYPE,
} from './helpers.tsx';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  print: { error: Record<string, string>; state: Record<string, string> };
};

let view: Mounted;
let registry: BlockRegistry;

beforeAll(async () => {
  await printButtonBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
});
afterEach(() => {
  view.unmount();
  document.body.innerHTML = '';
});

async function show(rt: ReturnType<typeof printRuntime>, s: Record<string, unknown> = settings) {
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node(s)} />
    </BlockRuntimeContext.Provider>,
  );
}

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });
const block = () => view.host.querySelector('[data-slot="print-button-block"]');
const trigger = () => block()?.querySelector('button') as HTMLButtonElement;
const dialog = () => document.querySelector('[role="dialog"]');
const status = () => dialog()?.querySelector('[role="status"]')?.textContent;
const alert = () => dialog()?.querySelector('[role="alert"]')?.textContent;
const names = () => [...(dialog()?.querySelectorAll('button') ?? [])].map((b) => b.textContent);
const button = (name: string) =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);

async function press(el: Element | null | undefined = trigger()) {
  if (!el) throw new Error('press: no element');
  await act(async () => {
    (el as HTMLElement).focus();
    (el as HTMLElement).click();
  });
  await settle();
}
async function key(el: Element, name: string) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
  });
  await settle();
}

describe('when it shows', () => {
  it('is absent without printing in the runtime', async () => {
    await show(printRuntime({ printing: false }));
    expect(view.host.textContent).toBe('');
  });

  it('is absent without the feature', async () => {
    const rt = printRuntime();
    rt.runtime.features = ['core'];
    await show(rt);
    expect(view.host.textContent).toBe('');
  });

  it('is absent while the templates load, when they fail and without one', async () => {
    for (const rt of [
      printRuntime({ status: 'pending', templates: [] }),
      printRuntime({ status: 'error', templates: [] }),
      printRuntime({ templates: [] }),
    ]) {
      await show(rt);
      expect(block()).toBeNull();
    }
  });

  it('is absent without a record', async () => {
    await show(printRuntime({ page: {} }));
    expect(block()).toBeNull();
  });

  it('asks for the templates of its record type', async () => {
    const rt = printRuntime();
    await show(rt);
    expect(rt.useTemplates).toHaveBeenCalledWith(TYPE);
  });

  it('is one button for one template, with "Download PDF" or the label', async () => {
    const rt = printRuntime();
    await show(rt);
    expect(block()?.querySelectorAll('button')).toHaveLength(1);
    expect(trigger().textContent).toBe('Download PDF');
    expect(trigger().getAttribute('aria-haspopup')).toBeNull();
    await show(rt, { ...settings, label: { en: 'Invoice as PDF' } });
    expect(trigger().textContent).toBe('Invoice as PDF');
  });

  it('is a menu of the titles for three, by keyboard too', async () => {
    const rt = printRuntime({ templates: TEMPLATES });
    await show(rt);
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    trigger().focus();
    await key(trigger(), 'Enter');
    const items = [...document.querySelectorAll('[role="menuitem"]')];
    expect(items.map((i) => i.textContent)).toEqual(['Invoice', 'Quote', 'Delivery slip']);
    await press(items[1]);
    expect(rt.render).toHaveBeenCalledExactlyOnceWith({ pageId: QUOTE, recordId: RECORD });
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    expect(trigger().disabled).toBe(true);
    await press(button('Close'));
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(document.body.style.pointerEvents).not.toBe('none');
  });

  it('is one button for the named template', async () => {
    const rt = printRuntime({ templates: TEMPLATES });
    await show(rt, { ...settings, templatePageId: SLIP });
    expect(trigger().getAttribute('aria-haspopup')).toBeNull();
    await press();
    expect(rt.render).toHaveBeenCalledExactlyOnceWith({ pageId: SLIP, recordId: RECORD });
  });

  it('is absent when the named template is not listed, without a word', async () => {
    await show(printRuntime({ templates: [TEMPLATES[1] as (typeof TEMPLATES)[number]] }), {
      ...settings,
      templatePageId: INVOICE,
    });
    expect(view.host.textContent).toBe('');
  });
});

describe('the dialog', () => {
  it('says waiting, being made and ready, downloads once and again on request', async () => {
    const rt = printRuntime();
    let answered: (value: { outputId: string }) => void = () => {};
    rt.render.mockImplementationOnce(() => new Promise((done) => (answered = done)));
    await show(rt);
    await press();
    expect(status()).toBe(en.print.state.queued);
    expect(names()).toEqual(['Close']);
    await act(async () => answered({ outputId: 'o1' }));
    expect(status()).toBe('Waiting');
    await rt.answer('o1', { state: 'queued' });
    expect(status()).toBe('Waiting');
    await rt.answer('o1', { state: 'running' });
    expect(status()).toBe('Being made');
    expect(rt.download).not.toHaveBeenCalled();
    await rt.answer('o1', { state: 'done' });
    expect(status()).toBe('Ready');
    await rt.answer('o1', { state: 'done' });
    expect(rt.download).toHaveBeenCalledExactlyOnceWith('o1');
    expect(names()).toEqual(['Close', 'Download again']);
    await press(button('Download again'));
    expect(rt.download).toHaveBeenCalledTimes(2);
    expect(alert()).toBe('');
  });

  it('gives the notices as text', async () => {
    const rt = printRuntime();
    await show(rt);
    await press();
    await rt.answer('o1', {
      state: 'done',
      notices: [
        { key: 'print:notice.truncated', count: 1 },
        { key: 'print:notice.empty', count: 3 },
      ],
    });
    expect([...(dialog()?.querySelectorAll('li') ?? [])].map((li) => li.textContent)).toEqual([
      '1 list was cut at its row limit.',
      '3 blocks had nothing to print and were left out.',
    ]);
  });

  const codes = [...Object.keys(en.print.error).filter((c) => c !== 'forbidden'), 'not_a_code'];
  const textOf = (code: string) => en.print.error[code] ?? en.print.error.renderer_failed;

  it('shows the catalog text of each failure of a file, with "Try again"', async () => {
    const rt = printRuntime();
    await show(rt);
    await press();
    for (const code of codes) {
      await rt.answer('o1', { state: 'failed', error: code });
      expect(alert(), code).toBe(textOf(code));
      expect(status()).toBe('');
      expect(names()).toEqual(['Close', 'Try again']);
    }
    await rt.answer('o1', { state: 'expired' });
    expect(alert()).toBe(en.print.error.renderer_failed);
    expect(names()).toEqual(['Close', 'Try again']);
    expect(rt.download).not.toHaveBeenCalled();
  });

  it('shows a wait over two minutes and a failed question', async () => {
    const rt = printRuntime();
    await show(rt);
    await press();
    await rt.answer('o1', {
      state: 'running',
      status: 'error',
      queryError: refusal('print_timeout'),
    });
    expect(alert()).toBe(en.print.error.print_timeout);
    await rt.answer('o1', { state: 'running', status: 'error', queryError: refusal('NOT_FOUND') });
    expect(alert()).toBe(en.print.error.renderer_failed);
    expect(document.body.textContent).not.toContain('server words');
  });

  it('shows a refused request by its code and starts a new file on "Try again"', async () => {
    const rt = printRuntime();
    rt.render.mockRejectedValueOnce(refusal('VALIDATION', 'too_many'));
    await show(rt);
    await press();
    expect(alert()).toBe(en.print.error.too_many);
    await press(button('Try again'));
    expect(rt.render).toHaveBeenCalledTimes(2);
    expect(alert()).toBe('');
    expect(rt.asked.current).toBe('o1');
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await rt.answer('o1', { state: 'failed', error: 'renderer_timeout' });
    await press(button('Try again'));
    expect(rt.asked.current).toBe('o2');
    await rt.answer('o2', { state: 'done' });
    expect(rt.download).toHaveBeenCalledExactlyOnceWith('o2');
  });

  it('shows an unknown refusal as a file that could not be made', async () => {
    const rt = printRuntime();
    rt.render.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await show(rt);
    await press();
    expect(alert()).toBe(en.print.error.renderer_failed);
  });

  it('says that the record may not be exported, without "Try again"', async () => {
    const rt = printRuntime();
    rt.render.mockRejectedValueOnce(refusal('FORBIDDEN'));
    await show(rt);
    await press();
    expect(alert()).toBe('You may not export this record.');
    expect(names()).toEqual(['Close']);
  });

  it('shows a refused download and makes a new file on "Try again"', async () => {
    const rt = printRuntime();
    rt.download.mockRejectedValueOnce(refusal('VALIDATION', 'print_stale'));
    await show(rt);
    await press();
    await rt.answer('o1', { state: 'done' });
    expect(alert()).toBe(en.print.error.print_stale);
    expect(names()).toEqual(['Close', 'Try again']);
    await press(button('Try again'));
    await rt.answer('o2', { state: 'done' });
    expect(status()).toBe('Ready');
    expect(rt.download.mock.calls).toEqual([['o1'], ['o2']]);
  });
});

describe('closing, pressing twice and focus', () => {
  it('closes while the file is made: asks no more, keeps the file, returns the focus', async () => {
    const rt = printRuntime();
    await show(rt);
    await press();
    await rt.answer('o1', { state: 'running' });
    expect(rt.listeners.size).toBe(1);
    await press(button('Close'));
    expect(dialog()).toBeNull();
    expect(rt.listeners.size).toBe(0);
    expect(trigger().disabled).toBe(false);
    expect(document.activeElement).toBe(trigger());
    await rt.answer('o1', { state: 'done' });
    expect(rt.download).not.toHaveBeenCalled();
  });

  it('closes with Escape, and a late answer opens nothing', async () => {
    const rt = printRuntime();
    let answered: (value: { outputId: string }) => void = () => {};
    rt.render.mockImplementationOnce(() => new Promise((done) => (answered = done)));
    await show(rt);
    await press();
    await key(document.activeElement as Element, 'Escape');
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    await act(async () => answered({ outputId: 'late' }));
    expect(dialog()).toBeNull();
    expect(rt.download).not.toHaveBeenCalled();
    await press();
    expect(rt.render).toHaveBeenCalledTimes(2);
    expect(rt.asked.current).toBe('o1');
  });

  it('asks for one file on a double press', async () => {
    const rt = printRuntime();
    const answer = vi.fn();
    rt.render.mockImplementation(() => new Promise(answer));
    await show(rt);
    const el = trigger();
    await act(async () => {
      el.click();
      el.click();
    });
    await settle();
    expect(rt.render).toHaveBeenCalledOnce();
    expect(el.disabled).toBe(true);
  });

  it('stays open on the second press of a double press: on the overlay, or with Enter', async () => {
    const rt = printRuntime();
    await show(rt);
    await press();
    // Enter presses what has the focus: the dialog, not its "Close".
    expect(document.activeElement).toBe(dialog());
    const overlay = document.querySelector('[data-slot="dialog-overlay"]') as HTMLElement;
    await act(async () => {
      overlay.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
      overlay.click();
    });
    await settle();
    expect(dialog()).not.toBeNull();
    await rt.answer('o1', { state: 'done' });
    expect(rt.download).toHaveBeenCalledExactlyOnceWith('o1');
  });
});

describe('when the templates are asked again', () => {
  it('keeps the button and the dialog over a failed poll, and downloads once', async () => {
    const rt = printRuntime();
    await show(rt);
    await rt.offerNow({ status: 'error' });
    expect(trigger().textContent).toBe('Download PDF');
    await press();
    await rt.answer('o1', { state: 'done' });
    const open = dialog();
    await rt.offerNow({ status: 'success' });
    await rt.offerNow({ status: 'error' });
    await rt.offerNow({ status: 'success' });
    expect(dialog()).toBe(open);
    expect(rt.download).toHaveBeenCalledExactlyOnceWith('o1');
  });

  it('keeps the open dialog when the template is gone, and shows nothing once it is closed', async () => {
    const rt = printRuntime();
    await show(rt);
    await press();
    await rt.answer('o1', { state: 'running' });
    await rt.offerNow({ templates: [] });
    expect(block()?.querySelector('button')).toBeNull();
    expect(status()).toBe('Being made');
    await rt.answer('o1', { state: 'done' });
    expect(rt.download).toHaveBeenCalledExactlyOnceWith('o1');
    await press(button('Close'));
    expect(dialog()).toBeNull();
    expect(block()).toBeNull();
  });
});
