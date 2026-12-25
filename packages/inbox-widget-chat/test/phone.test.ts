// @vitest-environment node
// Below 480 px the panel is the screen: the page behind keeps still, and all of it is undone.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Chat, createWorld, openChat, texts, type World } from './world.ts';

let world: World;
beforeEach(() => {
  world = createWorld();
});

/** Everything of the page that could change: its markup, its styles and where it is scrolled to. */
function page(chat: Chat) {
  const { document } = chat;
  return {
    html: document.documentElement.outerHTML,
    sheets: (document.adoptedStyleSheets ?? []).flatMap((sheet) =>
      sheet.cssRules.map((rule) => rule.cssText),
    ),
    scroll: [document.documentElement.scrollTop, document.body.scrollTop],
  };
}

const panel = (chat: Chat) => chat.get('.panel');
const full = (chat: Chat) => chat.get('.chat').classList.contains('full');
const place = (chat: Chat) => [panel(chat).style.insetBlockStart, panel(chat).style.height];

describe('on a phone', () => {
  it('asks for a screen narrower than 480 px', () => {
    const chat = openChat(world, { phone: true });
    expect(chat.asked).toEqual(['(max-width:479.9px)']);
  });

  it.each([
    ['Escape', (chat: Chat) => void chat.pressKey('Escape')],
    ['the close button', (chat: Chat) => chat.button(texts.close).click()],
  ])('the page’s scroll and attributes are the same after closing with %s', (_what, close) => {
    const chat = openChat(world, { phone: true });
    chat.document.body.scrollTop = 120;
    const before = page(chat);
    expect(full(chat)).toBe(false);

    chat.bubble().click();
    expect(full(chat)).toBe(true);
    expect(page(chat).html).toBe(before.html);
    expect(page(chat).sheets.join()).toMatch(/^html, ?body \{ overflow: hidden !important; \}$/);
    expect(panel(chat).getAttribute('aria-modal')).toBe('true');

    close(chat);
    expect(full(chat)).toBe(false);
    expect(page(chat)).toEqual(before);
    expect(panel(chat).getAttribute('aria-modal')).toBeNull();
    expect(place(chat)).toEqual(['', '']);
  });

  it('keeps the page’s own style sheets', () => {
    const chat = openChat(world, { phone: true });
    const own = new chat.window.CSSStyleSheet();
    own.replaceSync('p { color: red; }');
    chat.document.adoptedStyleSheets = [own];
    chat.bubble().click();
    expect(chat.document.adoptedStyleSheets).toHaveLength(2);
    chat.viewport.dispatchEvent(new chat.window.Event('resize'));
    expect(chat.document.adoptedStyleSheets).toHaveLength(2);
    chat.bubble().click();
    expect(chat.document.adoptedStyleSheets).toEqual([own]);
  });

  it('the panel stays above the on-screen keyboard', () => {
    const chat = openChat(world, { phone: true });
    const change = (values: object, type = 'resize') => {
      Object.assign(chat.viewport, values);
      chat.viewport.dispatchEvent(new chat.window.Event(type));
    };
    chat.bubble().click();
    expect(place(chat)).toEqual(['0px', '700px']);
    change({ height: 380 });
    expect(place(chat)).toEqual(['0px', '380px']);
    change({ offsetTop: 40 }, 'scroll');
    expect(place(chat)).toEqual(['40px', '380px']);
    // Zoomed in, what is seen is a part of the screen: the panel is left to the styles.
    change({ scale: 2 });
    expect(place(chat)).toEqual(['', '']);
    change({ scale: 1 });
    expect(place(chat)).toEqual(['40px', '380px']);
    chat.bubble().click();
    change({ height: 300 });
    expect(place(chat)).toEqual(['', '']);
    expect(page(chat).sheets).toEqual([]);
  });

  it('works without a visual viewport', () => {
    const chat = openChat(world, { phone: true, viewport: false });
    chat.bubble().click();
    expect(full(chat)).toBe(true);
    expect(place(chat)).toEqual(['', '']);
  });

  it('turned wide and back while open: all of it follows', () => {
    const chat = openChat(world, { phone: true });
    const before = page(chat);
    chat.bubble().click();
    chat.narrow(false);
    expect(full(chat)).toBe(false);
    expect(panel(chat).getAttribute('aria-modal')).toBeNull();
    expect(page(chat)).toEqual(before);
    expect(place(chat)).toEqual(['', '']);
    chat.narrow(true);
    expect(full(chat)).toBe(true);
    expect(page(chat).sheets).toHaveLength(1);
  });

  it('a wide page is left as it is', () => {
    const chat = openChat(world);
    const before = page(chat);
    chat.bubble().click();
    chat.viewport.dispatchEvent(new chat.window.Event('resize'));
    expect(full(chat)).toBe(false);
    expect(page(chat)).toEqual(before);
    expect(panel(chat).getAttribute('style')).toBeNull();
  });
});

describe('the styles', () => {
  const css = readFileSync(new URL('../src/chat.css', import.meta.url), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  /** The declarations of the rule with exactly this selector. */
  const rule = (selector: string): string => {
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const found = rules.filter(([, s]) => s?.trim().replace(/\s+/g, ' ') === selector);
    expect(found).toHaveLength(1);
    return found[0]?.[2]?.replace(/\s+/g, ' ') ?? '';
  };

  it('full screen: the dynamic viewport and the safe areas', () => {
    const declared = rule('.full .panel');
    for (const line of [
      'position: fixed;',
      'block-size: 100dvh;',
      'max-inline-size: none;',
      'max-block-size: none;',
    ]) {
      expect(declared).toContain(line);
    }
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(declared).toContain(`env(safe-area-inset-${side})`);
    }
  });

  it('fields of 16 px and targets of 44 px', () => {
    const declared = rule('.full button, .full .input');
    for (const line of ['font-size: 16px;', 'min-inline-size: 44px;', 'min-block-size: 44px;']) {
      expect(declared).toContain(line);
    }
  });

  it('nothing moves, with or without a wish for less motion', () => {
    expect(css).not.toMatch(/transition|animation|@keyframes|(?<!over)scroll-behavior/);
  });

  it('a panel of 320 px: nothing is wider than it, long words break', () => {
    expect(rule('.panel')).toContain('max-inline-size: calc(100vw - 40px);');
    expect(rule('.panel')).toContain('overflow-wrap: anywhere;');
    expect(rule('.panel')).toContain('overflow-y: auto;');
  });
});
