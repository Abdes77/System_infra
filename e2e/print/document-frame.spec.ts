// The wall of the document frame, read by Chromium itself (KU10b; packages/blocks/src/document/
// allow.ts): every hostile form is refused, and everything our builders write is drawn in the
// frame of the app without one request and without one script. The DOM of the unit tests parses
// some of these forms differently, so this is the proof. One page, one call, the content policy of
// the deployed app (apps/client/vercel.json); no server of the stack is asked.
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { transformSync } from 'esbuild';
import { built, EVIL, harmless, hostile } from '../../packages/blocks/test/document/corpus';
import { seeded, traces } from '../../packages/blocks/test/document/grammar';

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

/** The page of the app with `allow.ts` in it, and what it asked for and said since. */
async function wall(page: Page): Promise<{ asked: string[]; spoken: string[] }> {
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
  // By an init script: the policy of the app lets nothing else run in the page.
  await page.addInitScript({
    content: `${code}\nwindow.documentAllow = documentAllow;\nwindow.tracesOf = ${traces};`,
  });
  await page.goto(APP);
  return { asked, spoken };
}

test('Chromium refuses every hostile document and draws ours without a request', async ({
  page,
}) => {
  const { asked, spoken } = await wall(page);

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

// The documents of packages/blocks/test/security/documents-reports.test.tsx, made by a grammar of
// tags, attributes and faults with a fixed seed: what is let through holds no trace of what is not
// ours, as Chromium parses it, and drawn it asks nothing and runs nothing. A text of 300,000
// characters is read to its end, within the 2,000 ms a preview has (KU10c).
test('Chromium finds no trace in what is let through of 2,000 made and broken documents', async ({
  page,
}) => {
  const { asked, spoken } = await wall(page);
  const seen = await page.evaluate(
    async ({ documents, evil }) => {
      const { documentAllow, tracesOf } = window as unknown as {
        documentAllow: { drawable(html: string, scrolls: boolean): string | null };
        tracesOf(document: Document): string[];
      };
      const { drawable } = documentAllow;
      const found: string[] = [];
      const passed: string[] = [];
      for (const [i, html] of documents.entries()) {
        const text = drawable(html, true);
        if (text === null) continue;
        passed.push(text);
        const left = tracesOf(new DOMParser().parseFromString(text, 'text/html'));
        if (left.length > 0) found.push(`${i}: ${left.join(', ')}`);
      }
      // Drawn: those that say the address, which stands in their text alone.
      const drawn = passed.filter((text) => text.includes('evil.example')).slice(0, 12);
      await Promise.all(
        drawn.map((text) => {
          const frame = document.createElement('iframe');
          frame.setAttribute('sandbox', '');
          frame.referrerPolicy = 'no-referrer';
          frame.width = '100';
          frame.height = '60';
          frame.srcdoc = text;
          const loaded = new Promise((resolve) => frame.addEventListener('load', resolve));
          document.body.append(frame);
          return loaded;
        }),
      );
      const long = (end: string) =>
        `<!doctype html><html><head></head><body><p>${'&lt;long&gt; ('.repeat(30_000)}</p>${end}</body></html>`;
      const from = performance.now();
      const ends = [drawable(long(''), true) !== null, drawable(long(`<img src="${evil}">`), true)];
      const ms = performance.now() - from;
      return { found, passed: passed.length, drawn: drawn.length, ends, ms };
    },
    { documents: await seeded(2_000), evil: EVIL },
  );
  expect(seen.found).toEqual([]);
  // Both happen often, else the run says nothing.
  expect(seen.passed).toBeGreaterThan(400);
  expect(seen.passed).toBeLessThan(1_600);
  expect(seen.drawn).toBe(12);
  expect(seen.ends).toEqual([true, null]);
  expect(seen.ms).toBeLessThan(2_000);
  expect(asked).toEqual([]);
  expect(spoken).toEqual([]);
});
