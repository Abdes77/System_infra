// The e-mail block: with a record type or none, every state, the two tabs and what stands in them,
// a long subject, and the builder's canvas without an e-mail runtime.
import { readFileSync } from 'node:fs';
import type { BlockNode } from '@erp/config';
import { buildEmail } from '@erp/print/email';
import { act, useSyncExternalStore } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type EmailPreviewDoc,
  type EmailTemplatesRuntime,
  registerStandardBlocks,
} from '../../src';
import { emailDocumentBlock } from '../../src/blocks/email.document/definition.ts';
import { FRAME_POLICY } from '../../src/document/allow.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import { documentRuntime, type Row } from '../document/helpers.tsx';
import { INVOICE, RECORD, refusal, TYPE } from '../print-button/helpers.tsx';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  print: Record<'preview' | 'email' | 'error', Record<string, string>>;
};
const { preview: say, email: words } = en.print;

const built = buildEmail({
  body: { kind: 'stack', children: [{ kind: 'text', text: 'Dear customer' }] },
  lang: 'en',
});
const MAIL: EmailPreviewDoc = { subject: 'Your invoice', ...built };

type Answer = ReturnType<EmailTemplatesRuntime['useEmailPreview']>;
const answered = (more: Partial<EmailPreviewDoc> = {}): Answer => ({
  status: 'success',
  email: { ...MAIL, ...more },
  error: null,
});
const failed = (code: string, issue?: string, kept: EmailPreviewDoc | null = null): Answer => ({
  status: 'error',
  email: kept,
  error: refusal(code, issue),
});

function emailRuntime(
  options: { answer?: Answer; page?: { id?: string }; rows?: Row[]; emails?: false } = {},
) {
  const rt = documentRuntime({
    ...(options.page ? { page: options.page } : {}),
    ...(options.rows ? { rows: options.rows } : {}),
  });
  rt.runtime.features = [...rt.runtime.features, 'print.emails'];
  const listeners = new Set<() => void>();
  let current = options.answer ?? answered();
  const useEmailPreview = vi.fn<EmailTemplatesRuntime['useEmailPreview']>((input) =>
    useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      () =>
        input.recordId === null && !input.withoutRecord
          ? ({ status: 'success', email: null, error: null } as const)
          : current,
    ),
  );
  if (options.emails !== false) rt.runtime.emails = { useEmailPreview };
  const answer = async (next: Answer) => {
    await act(async () => {
      current = next;
      for (const listener of [...listeners]) listener();
    });
  };
  const prepare = (next: Answer) => {
    current = next;
  };
  return { ...rt, useEmailPreview, answer, prepare };
}

const node = (settings: Record<string, unknown>): BlockNode =>
  ({
    id: '0190a2c4-0000-7000-8000-0000000000d2',
    type: 'email.document',
    v: 1,
    settings: { subject: { en: 'x' }, ...settings },
  }) as BlockNode;

let view: Mounted;
let registry: BlockRegistry;
beforeAll(async () => {
  await emailDocumentBlock.component();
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

async function show(
  rt: ReturnType<typeof emailRuntime>,
  settings: Record<string, unknown> = { typeId: TYPE },
  slots?: Record<string, React.ReactNode>,
) {
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node(settings)} {...(slots ? { slots } : {})} />
    </BlockRuntimeContext.Provider>,
  );
}
const frame = () => view.host.querySelector('iframe');
const search = () => view.host.querySelector('[role="combobox"]');
const alert = () => view.host.querySelector('[role="alert"]')?.textContent;
const tab = (name: string) =>
  [...view.host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name);
const button = (name: string) =>
  [...view.host.querySelectorAll('button')].find((b) => b.textContent === name);
async function press(el: Element | null | undefined) {
  if (!el) throw new Error('press: no element');
  await act(async () => {
    (el as HTMLElement).focus();
    // Radix tabs are chosen on the press of the mouse button.
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    (el as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 5));
  });
}

describe('a template with a record type', () => {
  it('shows the e-mail of the record of the page, without a search', async () => {
    const rt = emailRuntime();
    await show(rt);
    expect(search()).toBeNull();
    expect(rt.useEmailPreview).toHaveBeenCalledWith({
      pageId: INVOICE,
      recordId: RECORD,
      withoutRecord: false,
    });
    expect(view.host.textContent).toContain('Your invoice');
    expect(frame()?.getAttribute('sandbox')).toBe('');
    expect(frame()?.getAttribute('title')).toBe(words.frame);
    expect(frame()?.getAttribute('srcdoc')).toContain(FRAME_POLICY);
    expect(frame()?.getAttribute('srcdoc')).toContain('Dear customer');
    // A long e-mail scrolls in the frame, so it is a stop of the Tab key.
    expect(frame()?.getAttribute('srcdoc')).toContain('tabindex="0"');
  });

  it('asks for a record when the page has none, and then shows the chosen one', async () => {
    const rt = emailRuntime({ page: {}, rows: [{ id: RECORD, label: 'Item 7' }] });
    await show(rt);
    expect(view.host.textContent).toContain(say.choose);
    expect(rt.useEmailPreview).not.toHaveBeenCalled();
    await press(search());
    await press(view.host.querySelector('[role="option"]'));
    expect(rt.useEmailPreview).toHaveBeenCalledWith({
      pageId: INVOICE,
      recordId: RECORD,
      withoutRecord: false,
    });
    expect(frame()).not.toBeNull();
  });

  it('has the plain text under its own tab, as text and never as markup', async () => {
    await show(emailRuntime({ answer: answered({ text: 'Total: <b>5</b>' }) }));
    expect([tab(words.html as string), tab(words.text as string)].map(Boolean)).toEqual([
      true,
      true,
    ]);
    expect(view.host.querySelector('pre')).toBeNull();
    await press(tab(words.text as string));
    expect(view.host.querySelector('pre')?.textContent).toBe('Total: <b>5</b>');
    expect(view.host.querySelector('b')).toBeNull();
    expect(frame()).toBeNull();
    expect(view.host.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe(
      words.parts,
    );
  });

  it('lets a long subject wrap inside the card, and says when there is none', async () => {
    const long = `${'Item'.repeat(50)} end`;
    await show(emailRuntime({ answer: answered({ subject: long }) }));
    const subject = [...view.host.querySelectorAll('p')].find((p) => p.textContent === long);
    expect(subject?.className).toContain('wrap-anywhere');
    expect(subject?.getAttribute('dir')).toBe('auto');
    view.unmount();
    view = mount();
    await show(emailRuntime({ answer: answered({ subject: '' }) }));
    expect(view.host.textContent).toContain(words.noSubject);
  });

  it('does not draw HTML that no builder writes', async () => {
    const html =
      '<!doctype html><html><head></head><body><a href="http://evil.example">x</a></body></html>';
    await show(emailRuntime({ answer: answered({ html }) }));
    expect(frame()).toBeNull();
    expect(alert()).toBe(say.refused);
    expect(view.host.innerHTML).not.toContain('evil.example');
    // In the page's colours, not on the light sheet; the plain text can still be read.
    expect(view.host.querySelector('[role="alert"]')?.closest('.scheme-light')).toBeNull();
    await press(tab(words.text as string));
    expect(view.host.querySelector('pre')?.textContent).toContain('Dear customer');
  });

  it('makes the card of the made e-mail as wide as the room, and nothing else of it', async () => {
    await show(emailRuntime());
    const drawn = new DOMParser().parseFromString(
      frame()?.getAttribute('srcdoc') ?? '',
      'text/html',
    );
    const rule = [...drawn.querySelectorAll('style')]
      .map((style) => /@media screen \{ (\S+) \{ width: 100% !important;/.exec(style.textContent))
      .find((found) => found !== null);
    const cards = [...drawn.querySelectorAll(rule?.[1] ?? 'none')];
    expect(cards).toHaveLength(1);
    expect((cards[0] as HTMLElement).style.width).toBe('600px');
    expect(cards[0]?.textContent).toContain('Dear customer');
  });

  it('keeps a label apart from its value, in the drawing alone', async () => {
    const made = buildEmail({
      body: { kind: 'field', label: 'Quantity', value: '7' },
      lang: 'en',
    });
    await show(emailRuntime({ answer: answered(made) }));
    const drawn = new DOMParser().parseFromString(
      frame()?.getAttribute('srcdoc') ?? '',
      'text/html',
    );
    const rule = [...drawn.querySelectorAll('style')]
      .map((style) => /(td\S*) \{ padding-inline-end: 8px !important; \}/.exec(style.textContent))
      .find((found) => found !== null);
    const cells = [...drawn.querySelectorAll(rule?.[1] ?? 'none')];
    expect(cells.map((cell) => cell.textContent)).toEqual(['Quantity']);
    expect(made.html).not.toContain('padding-inline-end');
  });
});

describe('a template without a record type', () => {
  it('shows its e-mail at once, with no search, also on a page that was given an id', async () => {
    const rt = emailRuntime();
    await show(rt, {});
    expect(search()).toBeNull();
    expect(rt.useEmailPreview).toHaveBeenCalledWith({
      pageId: INVOICE,
      recordId: null,
      withoutRecord: true,
    });
    expect(frame()).not.toBeNull();
  });
});

describe('states', () => {
  it('says that it loads', async () => {
    await show(emailRuntime({ answer: { status: 'pending', email: null, error: null } }));
    expect(view.host.querySelector('[role="status"]')?.textContent).toBe(words.loading);
    expect(frame()).toBeNull();
  });

  it('says what failed by the code and asks again', async () => {
    const rt = emailRuntime({ answer: failed('VALIDATION', 'too_many') });
    await show(rt);
    expect(alert()).toBe(en.print.error.too_many);
    rt.prepare(answered());
    await press(button(say.tryAgain as string));
    expect(alert()).toBeUndefined();
    expect(frame()).not.toBeNull();
    expect(document.activeElement?.getAttribute('data-slot')).toBe('email-preview');
  });

  it('never shows the words of the server', async () => {
    await show(emailRuntime({ answer: failed('INTERNAL_SERVER_ERROR') }));
    expect(alert()).toBe(words.failed);
    expect(view.host.textContent).not.toContain('server words');
  });

  it('keeps the e-mail when a later question fails, not when it is no longer theirs', async () => {
    const rt = emailRuntime();
    await show(rt);
    await rt.answer(failed('INTERNAL_SERVER_ERROR', undefined, MAIL));
    expect(frame()).not.toBeNull();
    await rt.answer(failed('NOT_FOUND', undefined, MAIL));
    expect(frame()).toBeNull();
    expect(view.host.textContent).toBe(say.unavailable);
  });

  it('reads the same for a template and a record that are not theirs', async () => {
    for (const code of ['NOT_FOUND', 'FORBIDDEN']) {
      await show(emailRuntime({ answer: failed(code) }), {});
      expect(view.host.textContent).toBe(say.unavailable);
    }
  });

  it('is absent for a member without the feature', async () => {
    const rt = emailRuntime();
    rt.runtime.features = ['core'];
    await show(rt);
    expect(view.host.textContent).toBe('');
    expect(rt.useEmailPreview).not.toHaveBeenCalled();
  });
});

describe('without an e-mail runtime', () => {
  it('shows the body slot under its name, as the canvas of the builder draws it', async () => {
    await show(emailRuntime({ emails: false }), { typeId: TYPE }, { body: <i>the body</i> });
    const section = view.host.querySelector('section');
    expect(section?.getAttribute('aria-label')).toBe(say.body);
    expect(section?.textContent).toBe(`${say.body}the body`);
    expect(frame()).toBeNull();
    expect(search()).toBeNull();
  });
});
