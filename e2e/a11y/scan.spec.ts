// The scan's own test (P00S04): it finds the search-box markup that axe rejects, and it finds
// nothing on the same page without it. The pages are made with `page.setContent`.
import { expect, type Page, test } from '@playwright/test';
import { atRest, findings, scan } from './scan';
import { type Watched, watch } from './watch';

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

/**
 * Puts a field without a name on the page `ms` from now: by a timer, a few frames after one, as the
 * answer of a request, or as the answer of a request that a timer sends.
 */
const fieldComes = {
  timer: (page: Page, ms: number) =>
    page.evaluate((ms) => {
      setTimeout(() => {
        const parts = document.getElementById('parts');
        if (parts) parts.innerHTML = '<input type="search">';
      }, ms);
    }, ms),
  'timer and three frames': (page: Page, ms: number) =>
    page.evaluate((ms) => {
      const show = (frames: number): void => {
        if (frames > 0) return void requestAnimationFrame(() => show(frames - 1));
        const parts = document.getElementById('parts');
        if (parts) parts.innerHTML = '<input type="search">';
      };
      setTimeout(() => show(3), ms - 50);
    }, ms),
  request: (page: Page, ms: number) => fieldIsAsked(page, 0, ms),
  'request that a timer sends': (page: Page, ms: number) => fieldIsAsked(page, 150, ms - 150),
};

/** Asks for the field, `after` ms from now or at once; the answer takes `ms`. */
async function fieldIsAsked(page: Page, after: number, ms: number): Promise<void> {
  await page.route('http://parts.test/', async (route) => {
    await new Promise((done) => setTimeout(done, ms));
    const headers = { 'access-control-allow-origin': '*' };
    await route.fulfill({ headers, body: '<input type="search">' });
  });
  await page.evaluate((after) => {
    const ask = async (): Promise<void> => {
      const answer = await fetch('http://parts.test/');
      const parts = document.getElementById('parts');
      if (parts) parts.innerHTML = await answer.text();
    };
    if (after === 0) void ask();
    else setTimeout(() => void ask(), after);
  }, after);
}

const WAYS = ['timer', 'timer and three frames', 'request', 'request that a timer sends'] as const;
for (const by of WAYS) {
  for (const watched of [false, true]) {
    test(`what comes without any sign within half a second is seen too: by a ${by}, ${watched ? 'on a page watched from its start' : 'on a new page'}`, async ({
      page,
    }) => {
      if (watched) {
        await watch(page);
        await page.goto('about:blank');
      }
      await page.setContent(pageWith('<div id="parts"></div><p hidden>Loading…</p>'));
      if (watched)
        await expect(page.evaluate(() => (window as Watched).__whole)).resolves.toBe(true);
      // The first reading puts axe on the page, which takes time of its own.
      await findings(page);
      await fieldComes[by](page, 400);
      await atRest(page);
      expect((await findings(page)).join('\n')).toContain('label');
    });
  }
}

test('a page is not known by a second look alone, and waits its half second again', async ({
  page,
}) => {
  await page.setContent(pageWith('<div id="parts"></div>'));
  expect(await restMs(page)).toBeGreaterThanOrEqual(500);
  expect(await restMs(page)).toBeGreaterThanOrEqual(500);
});

test('a clock the test takes after the notes of the page began is asked the time once', async ({
  page,
}) => {
  await watch(page);
  await page.clock.install();
  // In a new document the notes come before the clock, which then sets its own timer through them.
  await page.goto('about:blank');
  await page.setContent(pageWith('<div id="parts"></div>'));
  await expect(page.evaluate(() => (window as Watched).__whole)).resolves.toBe(true);
  const ran = page.evaluate(() => new Promise((done) => setTimeout(() => done('ran'), 10)));
  await expect(ran).resolves.toBe('ran');
  // Its timer comes round every tenth of a second: such a page is given its half second.
  expect(await restMs(page)).toBeGreaterThanOrEqual(500);
});

/** How long the page took to come to rest. */
async function restMs(page: Page): Promise<number> {
  const began = performance.now();
  await atRest(page);
  return performance.now() - began;
}
