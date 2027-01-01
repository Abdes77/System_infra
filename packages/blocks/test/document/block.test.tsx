// The document block: the record of the page or a chosen one, every state, what the frames are
// given, the size of the sheet, the download, the builder's preview and the builder's canvas.
import { readFileSync } from 'node:fs';
import { AppShell, InlineActions, PageHeader } from '@erp/ui';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { printDocumentBlock } from '../../src/blocks/print.document/definition.ts';
import { FRAME_POLICY } from '../../src/document/allow.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import { INVOICE, RECORD, refusal } from '../print-button/helpers.tsx';
import { answered, doc, documentRuntime, failed, node, PENDING } from './helpers.tsx';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  print: { error: Record<string, string>; preview: Record<string, string> };
};
const say = en.print.preview;

let view: Mounted;
let registry: BlockRegistry;

beforeAll(async () => {
  await printDocumentBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
});
afterEach(async () => {
  view.unmount();
  document.body.innerHTML = '';
  await i18n.changeLanguage('en');
});

type Runtime = ReturnType<typeof documentRuntime>;
async function show(rt: Runtime, slots?: Record<string, React.ReactNode>) {
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node()} {...(slots ? { slots } : {})} />
    </BlockRuntimeContext.Provider>,
  );
}
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });
const frames = () => [...view.host.querySelectorAll('iframe')];
const button = (name: string, within: ParentNode = view.host) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === name);
const alert = () => view.host.querySelector('[role="alert"]')?.textContent;
const status = () => view.host.querySelector('[role="status"]')?.textContent;
const search = () => view.host.querySelector('[role="combobox"]');
const dialog = () => document.querySelector('[role="dialog"]');
async function press(el: Element | null | undefined) {
  if (!el) throw new Error('press: no element');
  await act(async () => {
    (el as HTMLElement).focus();
    (el as HTMLElement).click();
  });
  await settle();
}

describe('which record', () => {
  it('is the one of the page, without a search', async () => {
    const rt = documentRuntime();
    await show(rt);
    expect(rt.usePreview).toHaveBeenCalledWith({ pageId: INVOICE, recordId: RECORD });
    expect(search()).toBeNull();
    expect(frames()).toHaveLength(3);
  });

  it('is asked for when the page has none, and is then the chosen one', async () => {
    const rt = documentRuntime({ page: {}, rows: [{ id: RECORD, label: 'Item 7' }] });
    await show(rt);
    expect(rt.usePreview).not.toHaveBeenCalled();
    expect(view.host.textContent).toContain(say.choose);
    expect(button('Download PDF')).toBeUndefined();
    await press(search());
    await press(view.host.querySelector('[role="option"]'));
    expect(rt.usePreview).toHaveBeenCalledWith({ pageId: INVOICE, recordId: RECORD });
    expect(frames()).toHaveLength(3);
    // Another can be chosen, or none.
    expect((search() as HTMLInputElement).value).toBe('Item 7');
    await press(button('Clear'));
    expect(frames()).toHaveLength(0);
    expect(view.host.textContent).toContain(say.choose);
    expect(document.activeElement).toBe(search());
  });

  it('is none when the page was given something that is no record id', async () => {
    const rt = documentRuntime({ page: { id: 'javascript:alert(1)' } });
    await show(rt);
    expect(rt.usePreview).not.toHaveBeenCalled();
    expect(search()).not.toBeNull();
  });
});

describe('states', () => {
  it('says that it loads', async () => {
    await show(documentRuntime({ preview: PENDING }));
    expect(status()).toBe(say.loading);
    expect(frames()).toHaveLength(0);
  });

  it('says what failed by the code and asks again', async () => {
    const rt = documentRuntime({ preview: failed(refusal('VALIDATION', 'print_timeout')) });
    await show(rt);
    expect(alert()).toBe(en.print.error.print_timeout);
    rt.prepare(answered());
    await press(button(say.tryAgain as string));
    expect(alert()).toBeUndefined();
    expect(frames()).toHaveLength(3);
    // The pressed button is gone: the focus is at the document, not at the top of the page.
    expect(document.activeElement?.getAttribute('data-slot')).toBe('document-preview');
  });

  it('never shows the words of the server', async () => {
    await show(documentRuntime({ preview: failed(refusal('INTERNAL_SERVER_ERROR')) }));
    expect(alert()).toBe(say.failed);
    expect(view.host.textContent).not.toContain('server words');
  });

  it('keeps the sheet when a later question fails', async () => {
    const rt = documentRuntime();
    await show(rt);
    await rt.answerPreview(failed(refusal('INTERNAL_SERVER_ERROR'), doc()));
    expect(frames()).toHaveLength(3);
    expect(alert()).toBeUndefined();
  });

  it('reads the same for a record and for a template that are not theirs', async () => {
    const texts = new Set<string>();
    for (const error of [
      { code: 'NOT_FOUND', message: 'unknown template' },
      { code: 'NOT_FOUND', message: 'unknown template or record' },
      { code: 'FORBIDDEN', message: 'no right' },
    ]) {
      await show(documentRuntime({ preview: failed(error) }));
      texts.add(view.host.textContent ?? '');
    }
    expect([...texts]).toEqual([say.unavailable]);
  });

  it('takes the sheet away when the record is no longer theirs', async () => {
    const rt = documentRuntime();
    await show(rt);
    await rt.answerPreview(failed({ code: 'NOT_FOUND', message: '' }, doc()));
    expect(frames()).toHaveLength(0);
    expect(view.host.textContent).toBe(say.unavailable);
  });

  it('says what was left out, with its number, and never which fields are hidden', async () => {
    await show(
      documentRuntime({
        preview: answered({
          notices: [
            { key: 'print:notice.empty', count: 2 },
            { key: 'print:notice.truncated', count: 1 },
          ],
          strictProblems: ['0190a2c4-0000-7000-8000-00000000abcd'],
        }),
      }),
    );
    const list = view.host.querySelector('ul');
    expect(list?.getAttribute('aria-label')).toBe(say.notices);
    expect([...(list?.querySelectorAll('li') ?? [])].map((li) => li.textContent)).toEqual([
      '2 blocks had nothing to print and were left out.',
      '1 list was cut at its row limit.',
    ]);
    expect(view.host.innerHTML).not.toContain('abcd');
  });

  it('is absent for a member without the feature', async () => {
    const rt = documentRuntime();
    rt.runtime.features = ['core'];
    await show(rt);
    expect(view.host.textContent).toBe('');
    expect(rt.usePreview).not.toHaveBeenCalled();
  });
});

describe('the sheet', () => {
  const sheet = () => view.host.querySelector('[data-slot="document-sheet"]') as HTMLElement;

  it('has the size of the paper with the body between the margins, a named region', async () => {
    await show(documentRuntime());
    expect([sheet().style.width, sheet().style.height]).toEqual(['794px', '1123px']);
    const [header, body, footer] = frames();
    expect([header, body, footer].map((f) => f?.title)).toEqual(['Header', 'Document', 'Footer']);
    const region = body?.closest('section') as HTMLElement;
    expect(region.getAttribute('aria-label')).toBe('Invoice');
    const { marginsMm: m } = doc().paper;
    const px = (mm: number) => Math.round((mm * 96) / 25.4);
    expect(region.style.top).toBe(`${px(m.top)}px`);
    expect(body?.getAttribute('height')).toBe(String(1123 - px(m.top) - px(m.bottom)));
    expect(body?.getAttribute('width')).toBe(String(794 - px(m.start) - px(m.end) + 16));
    expect(header?.getAttribute('height')).toBe(String(px(m.top)));
    expect(view.host.textContent).toContain(say.pages);
  });

  it('is turned for a landscape page and has no header or footer frame without them', async () => {
    const paper = { ...doc().paper, landscape: true };
    await show(
      documentRuntime({ preview: answered({ paper, headerHtml: null, footerHtml: null }) }),
    );
    expect([sheet().style.width, sheet().style.height]).toEqual(['1123px', '794px']);
    expect(frames().map((f) => f.title)).toEqual(['Document']);
  });

  it('gives each frame every restriction, the policy first and the page numbers', async () => {
    await show(documentRuntime());
    for (const frame of frames()) {
      expect(frame.getAttribute('sandbox')).toBe('');
      expect(frame.hasAttribute('allow')).toBe(false);
      expect(frame.hasAttribute('src')).toBe(false);
      expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
      const text = frame.getAttribute('srcdoc') ?? '';
      expect(text.startsWith(`<!doctype html><meta http-equiv="Content-Security-Policy"`)).toBe(
        true,
      );
      expect(text.indexOf(FRAME_POLICY)).toBeLessThan(text.indexOf('<html'));
    }
    const footer = frames()[2]?.getAttribute('srcdoc') ?? '';
    expect(footer).toContain('<span class="pageNumber">1</span>');
    expect(footer).toContain('<span class="totalPages">…</span>');
    // Only the body scrolls, so only the body is a stop of the Tab key.
    expect(frames().map((f) => (f.getAttribute('srcdoc') ?? '').includes('tabindex'))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('is not drawn at all when one part holds what no builder writes', async () => {
    const bad =
      '<!doctype html><html><head></head><body><a href="http://evil.example">x</a></body></html>';
    for (const part of [{ html: bad }, { headerHtml: bad }, { footerHtml: bad }]) {
      await show(documentRuntime({ preview: answered(part) }));
      expect(frames()).toHaveLength(0);
      expect(alert()).toBe(say.refused);
      expect(button('Download PDF')).toBeUndefined();
      expect(view.host.innerHTML).not.toContain('evil.example');
    }
  });

  it('fits the room, and at 100 % scrolls in a named region of its own', async () => {
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 397 });
    try {
      // A refused document has no sheet; the one that comes after it is measured all the same.
      const rt = documentRuntime({ preview: answered({ html: '<!doctype html><a>x</a>' }) });
      await show(rt);
      expect(alert()).toBe(say.refused);
      await rt.answerPreview(answered());
      const region = () => view.host.querySelector('[role="region"]');
      expect(button('Fit')?.getAttribute('aria-pressed')).toBe('true');
      expect(sheet().style.transform).toBe('scale(0.5)');
      expect(sheet().parentElement?.style.width).toBe('397px');
      expect(region()).toBeNull();
      await press(button('100 %'));
      expect(button('100 %')?.getAttribute('aria-pressed')).toBe('true');
      expect(sheet().style.transform).toBe('');
      expect(region()?.getAttribute('aria-label')).toBe(say.scroll);
      expect(region()?.getAttribute('tabindex')).toBe('0');
    } finally {
      if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width);
      else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
    }
  });

  it('runs in the direction of the document', async () => {
    await show(documentRuntime({ preview: answered({ dir: 'rtl' }) }));
    expect(sheet().getAttribute('dir')).toBe('rtl');
    const body = frames()[1]?.closest('section') as HTMLElement;
    expect(body.style.insetInlineStart).not.toBe('');
  });
});

describe('Download PDF', () => {
  const status = () => dialog()?.querySelector('[role="status"]')?.textContent;

  it('follows the file to the download and gives the focus back', async () => {
    const rt = documentRuntime();
    await show(rt);
    await press(button('Download PDF'));
    expect(rt.render).toHaveBeenCalledExactlyOnceWith({ pageId: INVOICE, recordId: RECORD });
    expect(status()).toBe('Waiting');
    await rt.answer('o1', { state: 'running' });
    expect(status()).toBe('Being made');
    await rt.answer('o1', { state: 'done' });
    expect(status()).toBe('Ready');
    expect(rt.download).toHaveBeenCalledExactlyOnceWith('o1');
    await press(button('Close', document));
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button('Download PDF'));
  });

  it.each([
    ['a desktop', 1200, 'main'],
    ['a phone', 390, 'bar'],
  ])(
    'is the main button of the page on %s, with its dialog and the focus',
    async (_, width, place) => {
      const wide = window.innerWidth;
      const setWidth = (value: number) =>
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });
      setWidth(width);
      try {
        const rt = documentRuntime();
        const page = (over: boolean) => {
          const block = <BlockBoundary registry={registry} node={node()} />;
          return (
            <BlockRuntimeContext.Provider value={rt.runtime}>
              <AppShell
                nav={[]}
                user={{ name: 'Sam Lee' }}
                toggleLabel="Toggle"
                sidebarTitle="Sidebar"
                sidebarDescription="Sidebar"
                closeLabel="Close"
              >
                <PageHeader title="Invoice" />
                {/* A drawer, a window and the builder keep the buttons of what they show. */}
                {over ? <InlineActions>{block}</InlineActions> : block}
              </AppShell>
            </BlockRuntimeContext.Provider>
          );
        };
        const at = () =>
          button('Download PDF')?.closest('[data-action-place]')?.getAttribute('data-action-place');
        await view.render(page(false));
        expect(at()).toBe(place);
        await press(button('Download PDF'));
        expect(rt.render).toHaveBeenCalledExactlyOnceWith({ pageId: INVOICE, recordId: RECORD });
        expect(dialog()).not.toBeNull();
        await press(button('Close', document));
        expect(document.activeElement).toBe(button('Download PDF'));
        expect(at()).toBe(place);

        await view.render(page(true));
        expect(at()).toBeUndefined();
        expect(
          button('Download PDF')?.closest('[data-slot="print-document-block"]'),
        ).not.toBeNull();
      } finally {
        setWidth(wide);
      }
    },
  );

  it('says why there is no file, and tries again', async () => {
    const rt = documentRuntime();
    rt.render.mockRejectedValueOnce(refusal('VALIDATION', 'too_many'));
    await show(rt);
    await press(button('Download PDF'));
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(en.print.error.too_many);
    await press(button('Try again', document));
    await rt.answer('o1', { state: 'failed', error: 'renderer_timeout' });
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
      en.print.error.renderer_timeout,
    );
  });

  it('says that the record may not be exported', async () => {
    const rt = documentRuntime();
    rt.render.mockRejectedValueOnce(refusal('FORBIDDEN'));
    await show(rt);
    await press(button('Download PDF'));
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(en.print.error.forbidden);
    expect(button('Try again', document)).toBeUndefined();
  });

  it('is a text while building, and after the refusal of a preview', async () => {
    await show(documentRuntime({ building: true }));
    expect(button('Download PDF')).toBeUndefined();
    expect(view.host.textContent).toContain(en.print.error.print_preview);

    const rt = documentRuntime();
    rt.render.mockRejectedValueOnce(refusal('VALIDATION', 'print_preview'));
    await show(rt);
    await press(button('Download PDF'));
    expect(dialog()).toBeNull();
    expect(button('Download PDF')).toBeUndefined();
    expect(document.activeElement?.textContent).toBe(en.print.error.print_preview);
    expect(frames()).toHaveLength(3);
  });
});

describe('without a print runtime', () => {
  it('shows its slots under their names, as the canvas of the builder draws it', async () => {
    const rt = documentRuntime({ printing: false });
    await show(rt, {
      header: <i>the header</i>,
      body: <i>the body</i>,
      footer: <i>the footer</i>,
    });
    const parts = [...view.host.querySelectorAll('section')];
    expect(parts.map((s) => s.getAttribute('aria-label'))).toEqual(['Header', 'Body', 'Footer']);
    expect(parts.map((s) => s.textContent)).toEqual([
      'Headerthe header',
      'Bodythe body',
      'Footerthe footer',
    ]);
    expect(frames()).toHaveLength(0);
  });
});
