// What `mount` draws, given everything it needs and nothing of the page's globals.
import type { WidgetClient } from '@erp/inbox-widget-client';
import { afterEach, describe, expect, it } from 'vitest';
import texts from '../locales/en.json' with { type: 'json' };
import { HOST, type MountOptions, mount } from '../src/mount.ts';
import { COLORS } from './colors.ts';

/** What was used of the conversation, in order; anything not named here is an error. */
let used: string[] = [];
const quiet: Partial<WidgetClient> = {
  hasStoredSession: () => false,
  setVisible: (visible) => void used.push(`setVisible ${visible}`),
  onMessages(listener) {
    used.push('onMessages');
    listener([], 'idle', false);
    return () => {};
  },
  stop: () => void used.push('stop'),
};
const client = new Proxy(quiet as WidgetClient, {
  get(target, name) {
    if (name in target) return Reflect.get(target, name);
    throw new Error(`the client's ${String(name)} was used`);
  },
});

function draw(config: MountOptions['config'] = { title: 'Acme' }) {
  mount({
    document,
    window,
    client,
    css: '.bubble{color:var(--card)}',
    colors: COLORS,
    texts,
    config,
  });
  const host = document.querySelector(HOST) as HTMLElement;
  const root = host.shadowRoot as ShadowRoot;
  const get = <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T;
  return { host, root, bubble: get<HTMLButtonElement>('.bubble'), panel: get('.panel') };
}

afterEach(async () => {
  document.body.replaceChildren();
  // The chat sees that it was taken away.
  await Promise.resolve();
  used = [];
});

describe('a chat taken out of the page', () => {
  it('stops the client and leaves no listener on the page', async () => {
    const { host } = draw();
    host.remove();
    await Promise.resolve();
    expect(used).toEqual(['setVisible false', 'onMessages', 'stop']);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    expect(used).toHaveLength(3);
  });
});

describe('mount', () => {
  it('draws a named button and a closed panel, and tells the client only that nobody looks', () => {
    const { host, bubble, panel } = draw();
    expect(document.body.lastElementChild).toBe(host);
    expect(bubble.type).toBe('button');
    expect(bubble.getAttribute('aria-label')).toBe(texts.bubble);
    expect(texts.bubble).not.toBe('');
    expect(bubble.getAttribute('aria-expanded')).toBe('false');
    expect(bubble.textContent).toBe('');
    expect(panel.hidden).toBe(true);
    expect(used).toEqual(['setVisible false', 'onMessages']);
  });

  it('opens and closes the panel with the bubble, again and again', () => {
    const { bubble, panel } = draw();
    for (const open of [true, false, true, false]) {
      bubble.click();
      expect(panel.hidden).toBe(!open);
      expect(bubble.getAttribute('aria-expanded')).toBe(String(open));
    }
  });

  it('closes with the button in the panel, which has a name', () => {
    const { root, bubble, panel } = draw();
    bubble.click();
    const close = root.querySelector('.close') as HTMLButtonElement;
    expect(close.getAttribute('aria-label')).toBe(texts.close);
    close.click();
    expect(panel.hidden).toBe(true);
    expect(bubble.getAttribute('aria-expanded')).toBe('false');
    expect(used.slice(2)).toEqual(['setVisible true', 'setVisible false']);
  });

  it('names the panel by its title, and the bubble says what it opens', () => {
    const { root, bubble, panel } = draw();
    const title = root.getElementById(panel.getAttribute('aria-labelledby') ?? '');
    expect(title?.textContent).toBe('Acme');
    expect(root.getElementById(bubble.getAttribute('aria-controls') ?? '')).toBe(panel);
  });

  it('brings its styles as one constructed sheet: no style element, no style attribute', () => {
    const { host, root } = draw({ title: 'Acme', color: '#0a7f5c' });
    expect(root.mode).toBe('open');
    expect(root.adoptedStyleSheets).toHaveLength(1);
    const rules = [...(root.adoptedStyleSheets[0]?.cssRules ?? [])].map((rule) => rule.cssText);
    // The chat's own, then `.chat` and the hover shade, then both again for a dark screen.
    expect(rules).toHaveLength(4);
    expect(rules[1]).toMatch(/^\.chat .*--card:\s*#FFFFFF;.*--primary:\s*#0a7f5c;/s);
    expect(rules[2]).toMatch(/^\.bubble:hover, ?\.main:hover:enabled /);
    expect(rules[3]).toMatch(/^@media \(prefers-color-scheme:dark\).*--primary:\s*#0a7f5c;/s);
    expect(root.querySelectorAll('style, link, [style]')).toHaveLength(0);
    // The direction alone: nothing the page's styles could hang on to.
    expect(host.getAttributeNames()).toEqual(['dir']);
    expect(host.getAttribute('dir')).toBe('ltr');
    expect(document.adoptedStyleSheets ?? []).toHaveLength(0);
  });

  it('touches nothing of the page where the browser is too old for it', () => {
    const old = new Proxy(window, {
      get: (target, name) => (name === 'CSSStyleSheet' ? undefined : Reflect.get(target, name)),
    });
    const before = document.documentElement.outerHTML;
    const options = { document, client, css: '', colors: COLORS, texts };
    expect(() => mount({ ...options, window: old, config: { title: 'Acme' } })).toThrow(TypeError);
    expect(document.documentElement.outerHTML).toBe(before);
  });
});
