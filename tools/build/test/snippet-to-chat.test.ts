// @vitest-environment node
// The line the settings give a company, pasted into a page and read by the built chat: what was
// typed is what the chat shows. Each half alone is in snippet.test.ts and in the chat's own tests;
// it stands here because neither the app nor the chat may import the other.
import type { HTMLElement } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { snippetOf } from '../../../apps/client/src/views/settings/inbox-setup/website/snippet.ts';
import {
  APP,
  KEY,
  openPage,
  type Page,
  sheetOf,
} from '../../../packages/inbox-widget-chat/test/page.ts';

let page: Page;
afterEach(() => page.close());

describe('the snippet on the way from the settings to the chat', () => {
  const TITLES = [
    'Acme & Sons',
    '"quoted" and \'single\'',
    '<img src=x onerror=alert(1)>',
    '</script><script>window.hit = 1</script>',
    '&lt;b&gt; &amp;amp; &#39;',
    '\u202Egnp.exe',
    'data-key="wpk_other"',
    '{{title}} $' + '{title} `x`',
    '=cmd|x!A1',
    'مرحبا بكم في المتجر',
    '\u{1F600}'.repeat(30),
    'a>b/>c',
    'zero\u200Bwidth',
    '&quot; data-color=&quot;#000000',
  ];
  it.each(TITLES)(
    '%s arrives as it was typed, with the key, the colour and the address',
    async (title) => {
      const color = '#0A7f5c';
      const snippet = snippetOf({ origin: APP, key: KEY, title, color });
      page = await openPage();
      const holder = page.document.createElement('div');
      holder.innerHTML = snippet;
      expect(holder.children).toHaveLength(1);
      const tag = holder.children[0] as HTMLElement;
      const attributes = Object.fromEntries(
        tag.getAttributeNames().map((name) => [name, tag.getAttribute(name) ?? '']),
      );
      const { src = '', async: _async, ...rest } = attributes;
      await page.load(rest, src);
      expect(page.warnings).toEqual([]);
      expect(page.chat().querySelector('.title')?.textContent).toBe(title);
      expect(sheetOf(page.chat())).toContain(`--primary: ${color}`);
      expect(page.run('typeof hit')).toBe('undefined');
      const find = (selector: string) =>
        page.chat().querySelector(selector) as unknown as HTMLElement & { value: string };
      find('.bubble').click();
      find('#name').value = 'Nia Example';
      find('.form .main').click();
      await page.window.happyDOM.waitUntilComplete();
      expect(page.calls.at(-1)).toBe(`POST ${APP}/api/inbox/widget/session`);
    },
  );
});
