// The scan's own test (P00S04): it finds the search-box markup that axe rejects, and it finds
// nothing on the same page without it. The pages are made with `page.setContent`.
import { expect, type Page, test } from '@playwright/test';
import { atRest, findings, scan } from './scan';

const pageWith = (input: string): string => `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Scan test</title></head>
  <body>
    <main>
      <h1>Scan test</h1>
      ${input}
    </main>
  </body>
</html>`;

test('a search input with aria-expanded gives an aria-allowed-attr finding', async ({ page }) => {
  await page.setContent(
    pageWith('<input type="search" aria-label="Search records" aria-expanded="false">'),
  );
  const found = await findings(page);
  expect(found.join('\n')).toContain('aria-allowed-attr');
});

test('the same page without aria-expanded gives no finding', async ({ page }) => {
  await page.setContent(pageWith('<input type="search" aria-label="Search records">'));
  expect(await findings(page)).toEqual([]);
  await scan(page, 'clean search input');
});

test('a scan waits for the end of an animation, however long, but not for one without an end', async ({
  page,
}) => {
  await page.setContent(
    pageWith(`<style>
      @keyframes fade { from { opacity: 0.1 } }
      @keyframes turn { to { rotate: 1turn } }
      #late { animation: fade 3s }
      #sign { animation: turn 1s infinite }
    </style><p id="late">Slowly there</p><div id="sign"></div>`),
  );
  // In the middle of the fade the text has too little contrast.
  expect((await findings(page)).join('\n')).toContain('color-contrast');
  // It begins anew.
  await page.locator('#late').evaluate((el) => el.replaceWith(el.cloneNode(true)));
  await atRest(page);
  expect(await page.locator('#late').evaluate((el) => el.getAnimations().length)).toBe(0);
  await scan(page, 'after the fade');
});

test('a scan sees what the page adds a moment later, also when it never stops changing', async ({
  page,
}) => {
  await page.setContent(
    pageWith(`<p id="clock">0</p><div id="parts"></div><script>
      const parts = document.getElementById('parts');
      const add = (n) => {
        const last = n === 4;
        parts.insertAdjacentHTML('beforeend', last ? '<input type="search">' : '<p>' + n + '</p>');
        if (!last) setTimeout(add, 60, n + 1);
      };
      window.build = () => { parts.replaceChildren(); add(0); };
      window.clock = () => setInterval(() => { document.getElementById('clock').textContent++; }, 20);
    </script>`),
  );
  const built = () => page.locator('#parts input').count();
  await page.evaluate('build()');
  await atRest(page);
  expect(await built()).toBe(1);
  expect((await findings(page)).join('\n')).toContain('label');
  await page.evaluate('build(); void clock()');
  await atRest(page);
  expect(await built()).toBe(1);
});

for (const [name, sign] of [
  ['a mark', '<div aria-busy="true"></div>'],
  ['a text', '<p>Loading members…</p>'],
  ['a text in the test language', '<p>⟦Ļöáðíñĝ ɱéɱƀéŕš…⟧</p>'],
] as const) {
  test(`a page that loads, shown by ${name}, is scanned when it is there, or never`, async ({
    page,
  }) => {
    await page.setContent(pageWith(`<div id="parts">${sign}</div>`));
    // Longer than a page is given at least, and than changes alone hold a scan back.
    await page.evaluate(() => {
      setTimeout(() => {
        const parts = document.getElementById('parts');
        if (parts) parts.innerHTML = '<input type="search">';
      }, 2_000);
    });
    await atRest(page);
    expect((await findings(page)).join('\n')).toContain('label');

    await page.setContent(pageWith(sign));
    await expect(atRest(page, { withinMs: 1_000 })).rejects.toThrow(
      'did not come to rest in 1000 ms',
    );
  });
}

/** Puts a field without a name on the page `ms` from now: by a timer, or as the answer of a request. */
const fieldComes = {
  timer: (page: Page, ms: number) =>
    page.evaluate((ms) => {
      setTimeout(() => {
        const parts = document.getElementById('parts');
        if (parts) parts.innerHTML = '<input type="search">';
      }, ms);
    }, ms),
  request: async (page: Page, ms: number) => {
    await page.route('http://parts.test/', async (route) => {
      await new Promise((done) => setTimeout(done, ms));
      const headers = { 'access-control-allow-origin': '*' };
      await route.fulfill({ headers, body: '<input type="search">' });
    });
    await page.evaluate(() => {
      void fetch('http://parts.test/').then(async (answer) => {
        const parts = document.getElementById('parts');
        if (parts) parts.innerHTML = await answer.text();
      });
    });
  },
};

for (const by of ['timer', 'request'] as const) {
  for (const scanned of [false, true]) {
    test(`what comes without any sign within half a second is seen too: by a ${by}, ${scanned ? 'on a page scanned before' : 'on a new page'}`, async ({
      page,
    }) => {
      await page.setContent(pageWith('<div id="parts"></div><p hidden>Loading…</p>'));
      if (scanned) await atRest(page);
      await fieldComes[by](page, 400);
      await atRest(page);
      expect((await findings(page)).join('\n')).toContain('label');
    });
  }
}
