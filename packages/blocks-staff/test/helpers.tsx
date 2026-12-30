// Draws a part in English and in the test language `ar-XB`, whose every catalog text stands in
// ⟦ ⟧: a word outside the marks that no prop brought is text written into the code.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export type Lang = 'en' | 'ar-XB';

const instance = (lang: Lang) =>
  initI18n({
    lang,
    fetcher: async (url) => ({
      ok: true,
      json: async () => JSON.parse(readFileSync(`packages/i18n${url}`, 'utf8')) as unknown,
    }),
  });
const I18N = { en: await instance('en'), 'ar-XB': await instance('ar-XB') };

export interface Mounted {
  host: HTMLElement;
  render(node: ReactNode, lang?: Lang): void;
  unmount(): void;
}

export function mount(): Mounted {
  const host = document.createElement('div');
  document.body.append(host);
  const root: Root = createRoot(host);
  return {
    host,
    render(node, lang = 'en') {
      act(() => root.render(<I18nextProvider i18n={I18N[lang]}>{node}</I18nextProvider>));
    },
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

/** A click as a person makes it; answers whether something kept the browser from following it. */
export function click(el: Element | null | undefined, init: MouseEventInit = {}): boolean {
  if (!el) throw new Error('nothing to click');
  let prevented = false;
  // Asked after React's own listener at the root; then stopped, so that no test leaves its page.
  const last = (event: Event) => {
    prevented = event.defaultPrevented;
    event.preventDefault();
  };
  window.addEventListener('click', last, { once: true });
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
  });
  window.removeEventListener('click', last);
  return prevented;
}

const TEXT_ATTRIBUTES = ['aria-label', 'aria-description', 'aria-valuetext', 'title', 'alt'];

/** The words of a drawn part, text and spoken attributes, outside ⟦ ⟧ and not among `props`. */
export function foreignWords(host: HTMLElement, props: readonly string[]): string[] {
  const texts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) texts.push(node.textContent ?? '');
    if (node instanceof Element) {
      for (const name of TEXT_ATTRIBUTES) texts.push(node.getAttribute(name) ?? '');
    }
    for (const child of node.childNodes) walk(child);
  };
  walk(host);
  const longestFirst = [...props].sort((a, b) => b.length - a.length);
  return texts
    .map((text) =>
      longestFirst.reduce((rest, p) => rest.replaceAll(p, ' '), text.replace(/⟦[^⟧]*⟧/g, ' ')),
    )
    .flatMap((rest) => rest.match(/\p{L}+/gu) ?? []);
}
