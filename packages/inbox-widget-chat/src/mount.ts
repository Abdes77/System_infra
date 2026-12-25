// Draws the chat: one element at the end of `body` with everything else in its shadow root, out of
// reach of the page's styles. Its own styles are a constructed sheet, which a page with a strict
// style policy allows; there is no `style` element and no `style` attribute. Text enters only as
// `textContent`, `placeholder` or an ARIA attribute, never as markup.

import type { WidgetClient } from '@erp/inbox-widget-client';

/** The name of the chat's element. It is registered nowhere, so nothing is added to the page. */
export const HOST = 'vanyre-chat';
const SVG = 'http://www.w3.org/2000/svg';

export interface ChatTexts {
  title: string;
  bubble: string;
}

export interface ChatConfig {
  title: string;
  /** `#rrggbb`: takes the place of the design's main colour. */
  color?: string | undefined;
}

export interface MountOptions {
  document: Document;
  window: Window & typeof globalThis;
  /** The conversation. Drawing the chat calls nothing of it. */
  client: WidgetClient;
  css: string;
  /** The design's values as declarations: `--card:…;--primary:…`. */
  colors: string;
  texts: ChatTexts;
  config: ChatConfig;
}

export function mount({ document, window, css, colors, texts, config }: MountOptions): void {
  // First, and before the page is touched: a browser too old for it throws here.
  const sheet = new window.CSSStyleSheet();
  const own = config.color ? `;--primary:${config.color}` : '';
  sheet.replaceSync(`${css}.chat{${colors}${own}}`);

  const add = <K extends keyof HTMLElementTagNameMap>(
    parent: Node,
    tag: K,
    name: string,
  ): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag);
    element.className = name;
    parent.appendChild(element);
    return element;
  };

  const host = document.createElement(HOST);
  const root = host.attachShadow({ mode: 'open' });
  root.adoptedStyleSheets = [sheet];
  const chat = add(root, 'div', 'chat');

  const bubble = add(chat, 'button', 'bubble');
  bubble.type = 'button';
  bubble.setAttribute('aria-label', texts.bubble);
  const icon = document.createElementNS(SVG, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  const line = document.createElementNS(SVG, 'path');
  line.setAttribute('d', 'M4 5h16v11h-9l-4 4v-4H4z');
  icon.appendChild(line);
  bubble.appendChild(icon);

  const panel = add(chat, 'section', 'panel');
  panel.id = 'panel';
  const title = add(panel, 'h2', 'title');
  title.id = 'title';
  title.textContent = config.title;
  panel.setAttribute('aria-labelledby', title.id);
  bubble.setAttribute('aria-controls', panel.id);

  let open = false;
  const draw = () => {
    panel.hidden = !open;
    bubble.setAttribute('aria-expanded', String(open));
  };
  bubble.addEventListener('click', () => {
    open = !open;
    draw();
  });
  draw();

  document.body.appendChild(host);
}
