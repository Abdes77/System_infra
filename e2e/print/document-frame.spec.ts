// The wall of the document frame, read by Chromium itself (KU10b; packages/blocks/src/document/
// allow.ts): every hostile form is refused, and everything our builders write is drawn in the
// frame of the app without one request and without one script. The DOM of the unit tests parses
// some of these forms differently, so this is the proof. One page, one call, the content policy of
// the deployed app (apps/client/vercel.json); no server of the stack is asked.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { transformSync } from 'esbuild';
import { built, harmless, hostile } from '../../packages/blocks/test/document/corpus';

const ALLOW = 'packages/blocks/src/document/allow.ts';
const APP = 'http://document-frame.test/';

/** The content policy the client is served with. */
function appPolicy(): string {
  const { headers } = JSON.parse(readFileSync('apps/client/vercel.json', 'utf8')) as {
    headers: { headers: { key: string; value: string }[] }[];
  };
  const policy = headers
    .flatMap((rule) => rule.headers)
    .find((header) => header.key === 'Content-Security-Policy');
  if (!policy) throw new Error('apps/client/vercel.json names no content policy');
  return policy.value;
}

test('Chromium refuses every hostile document and draws ours without a request', async ({
  page,
}) => {
  const asked: string[] = [];
  const spoken: string[] = [];
  page.on('console', (message) => spoken.push(message.text()));
  page.on('dialog', (dialog) => {
    spoken.push(`dialog ${dialog.message()}`);
    void dialog.dismiss();
  });
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url === APP) {
      await route.fulfill({
        contentType: 'text/html',
        headers: { 'content-security-policy': appPolicy() },
        body: '<!doctype html><title>frame</title>',
      });
      return;
    }
    asked.push(url);
    await route.abort();
  });
  const { code } = transformSync(readFileSync(ALLOW, 'utf8'), {
    loader: 'ts',
    format: 'iife',
    globalName: 'documentAllow',
  });
  await page.addInitScript({ content: `${code}\nwindow.documentAllow = documentAllow;` });
  await page.goto(APP);

  const ours = [...built(), ...harmless()];
  // Every document is read; these are also drawn, each in a process of its own.
  const shown = /^(everyKind: (body|e-mail|as a header)|a tag never closed|an escaped script)$/;
  const shownNames = ours.map(([name]) => name).filter((name) => shown.test(name));
  const bad = hostile({ tricks: true });
  const seen = await page.evaluate(
    async ({ good, evil, show }) => {
      const { drawable } = (
        window as unknown as {
          documentAllow: { drawable(html: string, scrolls: boolean): string | null };
        }
      ).documentAllow;
      const refused = good
        .filter(([, html]) => drawable(html, true) === null)
        .map(([name]) => name);
      const drawn = evil.filter(([, html]) => drawable(html, true) !== null).map(([name]) => name);
      const loads = good
        .filter(([name]) => show.includes(name))
        .map(([name, html]) => {
          const frame = document.createElement('iframe');
          frame.setAttribute('sandbox', '');
          frame.referrerPolicy = 'no-referrer';
          frame.title = name;
          // Small, so that all stand in the window.
          frame.width = '240';
          frame.height = '120';
          frame.srcdoc = drawable(html, true) ?? '';
          const loaded = new Promise((resolve) => frame.addEventListener('load', resolve));
          document.body.append(frame);
          return loaded;
        });
      await Promise.all(loads);
      return { refused, drawn, frames: loads.length };
    },
    { good: ours, evil: bad, show: shownNames },
  );

  expect(bad.length).toBeGreaterThan(80);
  expect(seen).toEqual({ refused: [], drawn: [], frames: 5 });
  // The frame shows the document under both policies, as text and without a script.
  const drawn = (name: string) => page.frameLocator(`iframe[title="${name}"]`);
  await expect(
    drawn('everyKind: body').getByRole('heading', { name: 'Quote Q-1042' }),
  ).toBeVisible();
  await expect(drawn('an escaped script').getByText('<script>alert(1)</script>')).toBeVisible();
  expect(asked).toEqual([]);
  expect(spoken).toEqual([]);

  // The reading of the tree refuses them alone too, without the look at the tags before it. An end
  // tag without its start leaves nothing in the tree.
  const alone = await page.evaluate((evil) => {
    const { frameText, treeAllowed } = (
      window as unknown as {
        documentAllow: {
          frameText(html: string, scrolls: boolean): string;
          treeAllowed(text: string): boolean;
        };
      }
    ).documentAllow;
    return evil.filter(([, html]) => treeAllowed(frameText(html, true))).map(([name]) => name);
  }, bad);
  expect(alone).toEqual(['the end of a frame']);
  expect(asked).toEqual([]);
});
