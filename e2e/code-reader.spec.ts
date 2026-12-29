// The built code reader in Chromium, under the headers the hosted client sends (TIP10S07). No screen
// has the reader yet, and the stack of `pnpm test:e2e` sends no content policy, so this file builds
// and serves a page of its own (`e2e/code-reader-page.ts`). The first and the last test use the
// device Chromium pretends, which goes through the real `getUserMedia`, the permission and the
// header; the others use `e2e/camera.ts`.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Frame, type Page, type Route, test } from '@playwright/test';
import type { CodeFormat } from '../packages/ui/src/components/code-reader/types.ts';
import { headersFor } from '../tools/build/app-headers.mjs';
import { holdsReader } from '../tools/bundle/report.mjs';
import { browserUse } from '../tools/e2e/browser.mjs';
import { scan } from './a11y/scan.ts';
import { codePicture, codePixels, emptyPicture, emptyPixels, pretendCamera } from './camera.ts';
import {
  buildPage,
  FOLDER,
  filmOf,
  policyWithCamera,
  type Served,
  type Site,
  servePage,
} from './code-reader-page.ts';

const FILM = join(FOLDER, 'camera.y4m');
const FILMED = 'TIP10-CAMERA';

test.use({
  launchOptions: {
    ...browserUse().launchOptions,
    args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${FILM}`],
  },
});

const catalog = (lang: string) =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, `../packages/i18n/locales/${lang}.json`), 'utf8'),
  );
const said = catalog('en').common.codeReader as Record<string, string>;
const found = (code: string) => (said.found as string).replace('{{code}}', code);

let site: Site;
let served: Served;

test.beforeAll(async () => {
  site = await buildPage();
  // A second without a code: time to look at the dialog while the camera is on.
  const [nothing, code] = [emptyPixels(), codePixels(FILMED, 'qr')];
  writeFileSync(FILM, filmOf([...Array(10).fill(nothing), ...Array(10).fill(code)]));
  served = await servePage(site);
});

test.afterAll(async () => {
  await served?.close();
});

const button = (page: Page, name: string | undefined) =>
  page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.getByRole('dialog');

type Code = [text: string, format: CodeFormat | 'typed'];

/** Every code the page was given, in their order, and no other. */
async function expectCodes(page: Page, codes: Code[]) {
  const list = codes.map(([text, format]) => ({ text, format }));
  await expect(page.locator('[data-codes]')).toHaveText(JSON.stringify(list));
}

/** What `watch` keeps in the page. */
interface Seen {
  /** The stream tracks of the camera, one for each time it was opened. */
  tracks: MediaStreamTrack[];
  /** How often the camera was asked for. */
  asked: number;
  /** What the content policy refused: the directive and the address. */
  refused: string[];
  /** Each new sentence of a status or an alert that a screen reader could hear. */
  heard: string[];
}
type Watched = Window & { __seen: Seen };

/** Before the page loads: changes nothing in it, only writes down what happens. */
async function watch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: Seen = { tracks: [], asked: 0, refused: [], heard: [] };
    (window as unknown as Watched).__seen = seen;
    document.addEventListener('securitypolicyviolation', (event) => {
      seen.refused.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
    new MutationObserver((changes) => {
      for (const { target, addedNodes, type } of changes) {
        const element = target instanceof Element ? target : target.parentElement;
        const place = element?.closest('[role="status"], [role="alert"]');
        // Behind an open dialog the rest of the page is hidden from a screen reader.
        if (!place || place.closest('[aria-hidden="true"]')) continue;
        if (type === 'characterData' || addedNodes.length > 0) {
          seen.heard.push(place.textContent ?? '');
        }
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
    const devices = navigator.mediaDevices;
    if (!devices) return;
    const real = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (wanted) => {
      seen.asked += 1;
      const stream = await real(wanted);
      seen.tracks.push(...stream.getTracks());
      return stream;
    };
  });
}

const seenOn = (page: Page) =>
  page.evaluate(() => {
    const { tracks, ...rest } = (window as unknown as Watched).__seen;
    return { ...rest, tracks: tracks.map((track) => track.readyState) };
  });

/**
 * Hides the page in the moment in which the camera is on and the reader looks at its pictures; says
 * how the track was before and right after. A headless browser hides no page, so the page is told so.
 */
const hideWhileLooking = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((done) => {
        const look = () => {
          const open = document.querySelector('[role="dialog"]');
          const isOn = open?.querySelector('[data-slot="code-reader-frame"]');
          // Without a sentence: the reader is there too.
          if (!isOn || open?.querySelector('[role="status"]')?.textContent !== '') {
            requestAnimationFrame(look);
            return;
          }
          const track = (window as unknown as Watched).__seen.tracks.at(-1);
          const before = track?.readyState ?? 'none';
          Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            value: 'hidden',
          });
          document.dispatchEvent(new Event('visibilitychange'));
          done([before, track?.readyState ?? 'none']);
        };
        look();
      }),
  );

const showAgain = (page: Page) =>
  page.evaluate(() => {
    // The browser's own answer is there again.
    Reflect.deleteProperty(document, 'visibilityState');
    document.dispatchEvent(new Event('visibilitychange'));
  });

test('reads a code from the camera under the hosted headers', async ({ page, context }) => {
  await context.grantPermissions(['camera'], { origin: served.origin });
  await watch(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const answer = await page.goto(served.origin);
  const { 'Strict-Transport-Security': https, ...hosted } = headersFor('client', '/');
  expect(https).toBeTruthy();
  expect(await answer?.allHeaders()).toMatchObject(
    Object.fromEntries(Object.entries(hosted).map(([name, value]) => [name.toLowerCase(), value])),
  );

  // The package is in the file of the worker and in no other.
  const holders = [...site].filter(([, bytes]) => holdsReader(bytes)).map(([path]) => path);
  expect(holders).toEqual([expect.stringMatching(/^\/assets\/worker-[\w-]+\.js$/)]);
  const [worker = ''] = holders;
  /** What the list must hold; it grows with the steps. */
  const codes: Code[] = [];

  await test.step('nothing before the press', async () => {
    await expect(button(page, said.scan)).toBeVisible();
    expect(served.asked).not.toContain(worker);
    expect(await seenOn(page)).toMatchObject({ asked: 0, tracks: [] });
  });

  await test.step('a code, by keyboard', async () => {
    for (let stop = 0; stop < 3; stop += 1) await page.keyboard.press('Tab');
    await expect(button(page, said.scan)).toBeFocused();
    await page.keyboard.press('Enter');
    codes.push([FILMED, 'qr']);
    await expectCodes(page, codes);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveText(found(FILMED));
    expect(await seenOn(page)).toMatchObject({ asked: 1, tracks: ['ended'] });
    expect(served.asked.filter((path) => path === worker)).toHaveLength(1);
  });

  await test.step('the page is hidden while the camera looks', async () => {
    await expect(button(page, said.scan)).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await hideWhileLooking(page)).toEqual(['live', 'ended']);
    await expect(dialog(page).getByRole('status')).toHaveText(said.hidden as string);
    await expectCodes(page, codes);
    await showAgain(page);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
  });

  await test.step('a hand scanner: a separator, then two codes without a pause', async () => {
    await expect(button(page, said.scan)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('A');
    await page.keyboard.press('Control+]');
    await page.keyboard.press('B');
    await page.keyboard.press('Enter');
    codes.push(['A\u001DB', 'typed']);
    await expectCodes(page, codes);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.type('SN-1');
    await page.keyboard.press('Enter');
    // Nothing is waited for here: the scanner's next code comes while the dialog closes.
    await page.keyboard.type('4006381333931');
    await page.keyboard.press('Enter');
    codes.push(['SN-1', 'typed'], ['4006381333931', 'typed']);
    await expectCodes(page, codes);
    await expect(dialog(page)).toHaveCount(0);
    // The scanner can be faster than the camera: a stream that comes after the dialog is let go too.
    await expect
      .poll(() => seenOn(page))
      .toMatchObject({ asked: 3, tracks: ['ended', 'ended', 'ended'] });
  });

  await test.step('a picture from the files', async () => {
    const choosing = page.waitForEvent('filechooser');
    await button(page, said.choosePicture).click();
    const buffer = codePicture('96385074', 'ean_8');
    await (await choosing).setFiles({ name: 'code.png', mimeType: 'image/png', buffer });
    // The whole list, once more: nothing came late and nothing twice.
    codes.push(['96385074', 'ean_8']);
    // The whole list, once more: nothing came late and nothing twice.
    await expectCodes(page, codes);
  });

  const { asked, heard, refused } = await seenOn(page);
  expect(asked).toBe(3);
  expect(heard.filter((sentence) => sentence.includes(FILMED))).toEqual([found(FILMED)]);
  await expect(page.locator('form')).toHaveAttribute('data-sent', '0');
  expect(errors).toEqual([]);
  expect(refused).toEqual([]);
  // The listener does hear: a worker that is no file is refused.
  await page.evaluate(() => {
    new Worker(URL.createObjectURL(new Blob([''], { type: 'text/javascript' })));
  });
  await expect.poll(async () => (await seenOn(page)).refused).toEqual(['worker-src blob']);
});

test('the pretended camera shows a picture, and is refused where the header closes it', async ({
  page,
}) => {
  expect(() => codePicture('1234', 'itf' as CodeFormat)).toThrow('does not read "itf"');
  expect(() => codePicture('SN-0001'.repeat(12), 'code_128')).toThrow('too large');
  const camera = await pretendCamera(page, emptyPicture());
  await page.goto(served.origin);
  expect(await camera.isOn()).toBe(false);
  await button(page, said.scan).click();
  await expect.poll(() => camera.isOn()).toBe(true);
  await camera.show(codePicture('SN-0001', 'code_128'));
  await expectCodes(page, [['SN-0001', 'code_128']]);
  expect(await camera.isOn()).toBe(false);

  await page.route(`${served.origin}/`, async (route) => {
    const response = await route.fetch();
    const headers = { ...response.headers(), 'permissions-policy': policyWithCamera('()') };
    await route.fulfill({ response, headers });
  });
  await page.goto(served.origin);
  expect(await askForCamera(page.mainFrame())).toBe('NotAllowedError');
  await button(page, said.scan).click();
  await expect(dialog(page).getByRole('status')).toHaveText(said.notAllowed as string);
  expect(await camera.isOn()).toBe(false);
});

/** What is wider than its place: the page or the open dialog, and a dialog beyond the page's edge. */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const open = document.querySelector('[role="dialog"]');
    if (!open) return ['no dialog'];
    const { left, right } = open.getBoundingClientRect();
    const page = document.documentElement;
    return [
      ...[page, open].filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.tagName),
      ...(left < 0 || right > page.clientWidth ? [`from ${left} to ${right}`] : []),
    ];
  });

/** Each scan here follows an `expect` of what it scans, so it needs no time for a request on its way. */
const AT_ONCE = { leastMs: 0 };

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('says what is wrong, takes a typed code, and fits in both directions', async ({ page }) => {
    const camera = await pretendCamera(page, emptyPicture());
    await page.goto(served.origin);

    await test.step('refused, then typed', async () => {
      await camera.refuse();
      await button(page, said.scan).click();
      await expect(dialog(page).getByRole('status')).toHaveText(said.notAllowed as string);
      expect(await sideways(page)).toEqual([]);
      await scan(page, 'code reader, refused (en)', AT_ONCE);
      await dialog(page).getByRole('textbox').fill('SN-7');
      await page.keyboard.press('Enter');
      await expectCodes(page, [['SN-7', 'typed']]);
      await expect(dialog(page)).toHaveCount(0);
    });

    await test.step('taken away while the camera looks', async () => {
      await camera.show(emptyPicture());
      await button(page, said.scan).click();
      await expect(dialog(page).locator('[data-slot="code-reader-frame"]')).toBeVisible();
      await expect(dialog(page).getByRole('status')).toHaveText('');
      expect(await camera.isOn()).toBe(true);
      expect(await sideways(page)).toEqual([]);
      await scan(page, 'code reader, looking (en)', AT_ONCE);
      await camera.takeAway();
      await expect(dialog(page).getByRole('status')).toHaveText(said.stopped as string);
      expect(await camera.isOn()).toBe(false);
      expect(await sideways(page)).toEqual([]);
      await expectCodes(page, [['SN-7', 'typed']]);
    });

    await test.step('right to left', async () => {
      const mirrored = catalog('ar-XB').common.codeReader as Record<string, string>;
      await page.goto(`${served.origin}/?lang=ar-XB`);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await button(page, mirrored.scan).click();
      await expect(dialog(page).locator('[data-slot="code-reader-frame"]')).toBeVisible();
      await expect(dialog(page).getByRole('status')).toHaveText('');
      expect(await sideways(page)).toEqual([]);
      await scan(page, 'code reader, looking (ar-XB)', AT_ONCE);
      await camera.takeAway();
      await expect(dialog(page).getByRole('status')).toHaveText(mirrored.stopped as string);
      expect(await sideways(page)).toEqual([]);
    });

    await test.step('a long name on the button beside the field', async () => {
      const german = 'Eingegebenen Code übernehmen';
      await page.route('**/locales/en.json', async (route) => {
        const json = catalog('en');
        json.common.codeReader.use = german;
        await route.fulfill({ json });
      });
      await page.goto(served.origin);
      await button(page, said.scan).click();
      await expect(dialog(page).getByRole('button', { name: german })).toBeVisible();
      expect(await sideways(page)).toEqual([]);
      const field = await dialog(page).getByRole('textbox').boundingBox();
      expect(field?.width).toBeGreaterThanOrEqual(128);
    });
  });
});

/** Asks for the camera as a script of the page would: 'camera', or the name of the error. */
const askForCamera = (frame: Frame) =>
  frame.evaluate(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      const isLive = stream.getVideoTracks()[0]?.readyState === 'live';
      for (const track of stream.getTracks()) track.stop();
      return isLive ? 'camera' : 'nothing';
    } catch (error) {
      return (error as Error).name;
    }
  });

test('only a page of our own origin gets the camera', async ({ page, context }) => {
  // Two origins of this machine, both secure for the browser. Every answer comes from the test.
  const own = served.origin;
  const other = own.replace('localhost', 'other.localhost');
  // Else a refusal could only mean that nobody was asked.
  for (const origin of [own, other]) await context.grantPermissions(['camera'], { origin });
  await watch(page);
  const frames = `
    <iframe name="other" src="${other}/"></iframe>
    <iframe name="other-allowed" src="${other}/" allow="camera"></iframe>
    <iframe name="sandbox" src="${own}/inside" sandbox="allow-scripts"></iframe>
    <iframe name="sandbox-allowed" src="${own}/inside" sandbox="allow-scripts" allow="camera"></iframe>`;
  let headers: Record<string, string> = {};
  let loadedOther = 0;
  await context.route('**/*', async (route: Route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin === other) loadedOther += 1;
    const isPage = origin === own && pathname === '/';
    await route.fulfill({
      contentType: 'text/html',
      headers: isPage ? headers : {},
      body: `<!doctype html><title>page</title>${isPage ? frames : ''}`,
    });
  });
  /** Loads the page with these headers and asks in it and in each frame, one after the other. */
  const whoGetsIt = async (policy: string) => {
    headers = { 'Permissions-Policy': policy };
    await page.goto(own);
    const got: Record<string, string> = { page: await askForCamera(page.mainFrame()) };
    for (const frame of page.mainFrame().childFrames())
      got[frame.name()] = await askForCamera(frame);
    return got;
  };

  const hosted = headersFor('client', '/');
  expect(await whoGetsIt(hosted['Permissions-Policy'] as string)).toEqual({
    page: 'camera',
    other: 'NotAllowedError',
    'other-allowed': 'NotAllowedError',
    // Not the header's work: see the next one.
    sandbox: 'SecurityError',
    'sandbox-allowed': 'SecurityError',
  });
  // The same with an open header: the frame of another origin has it now, so the "no" above was the
  // header's. A page without an origin gets none from Chromium, whatever the header says.
  expect(await whoGetsIt(policyWithCamera('*'))).toEqual({
    page: 'camera',
    other: 'NotAllowedError',
    'other-allowed': 'camera',
    sandbox: 'SecurityError',
    'sandbox-allowed': 'SecurityError',
  });
  expect(await whoGetsIt(policyWithCamera('()'))).toEqual({
    page: 'NotAllowedError',
    other: 'NotAllowedError',
    'other-allowed': 'NotAllowedError',
    sandbox: 'SecurityError',
    'sandbox-allowed': 'SecurityError',
  });

  // With all the headers the content policy does not even let the frame load.
  expect(loadedOther).toBe(6);
  headers = hosted;
  await page.goto(own);
  await expect
    .poll(async () => (await seenOn(page)).refused)
    .toEqual([`frame-src ${other}`, `frame-src ${other}`]);
  expect(loadedOther).toBe(6);
});
