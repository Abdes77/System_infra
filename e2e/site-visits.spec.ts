// The question on visits, and what is kept after it, with real visitors of a real website (track
// TWS3, step S14; docs/design/part-45.md 7, autobuild/SPEC.md Q45.302 to Q45.318): asked, not asked,
// refusing by a signal, without script, tracked and forgotten.
//
// A visitor is a browser context whose every request goes through a tap of its own (`tap`), as a
// forward proxy: it writes down what leaves the browser, also what a page sends while it is left,
// which Playwright does not report. The database is read beside it. The visitors are there side by
// side and share one website and one wait, that for the worker's fold; only the one from Sweden is
// counted on the pages `services` and `contact`, so those sums are known to the last one. What must
// not leave is looked for twice: at once, and when everybody has ended.
import { createHash } from 'node:crypto';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  type Browser,
  type BrowserContext,
  chromium,
  expect,
  type LaunchOptions,
  type Page,
  test,
} from '@playwright/test';
import { EXAMPLE_SITES } from '../packages/site/src/examples/index.ts';
import { LOCAL_COUNTRY_HEADER } from '../tools/dev/lib.mjs';
import { browserUse } from '../tools/e2e/browser.mjs';
import { askerOf, sideBySide } from './a11y/walk';
import { removeSite, seedOutcome, setFeatureOverride, type VisitRow, visitRows } from './db';
import { siteHost, tenantHost, unique, watchSite } from './helpers';
import { adminOfGallery, scanState } from './journey';

/**
 * Chromium asks a server of Google's what the fields of a form are for, on any page that has one.
 * Switched off, so that what leaves the browser is what the pages ask for. Of several
 * `--disable-features` Chromium obeys the last alone, and Playwright passes one: its names are read
 * from a browser it starts, and stay.
 */
async function withoutFormHelp(options: LaunchOptions): Promise<string> {
  const flag = '--disable-features=';
  const started = await chromium.launchServer(options);
  const passed = started.process().spawnargs.findLast((arg) => arg.startsWith(flag));
  await started.close();
  const names = passed?.slice(flag.length).split(',') ?? [];
  return `${flag}${[...names, 'AutofillServerCommunication'].join(',')}`;
}

test.use({
  launchOptions: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads what a fixture needs from it.
    async ({}, use) => {
      const { launchOptions, channel } = browserUse();
      await use({
        ...launchOptions,
        args: [await withoutFormHelp({ ...launchOptions, channel })],
        // Playwright switches off the browser's memory of the pages behind "Back"; people have it.
        ignoreDefaultArgs: ['--disable-back-forward-cache'],
      });
    },
    { scope: 'worker' },
  ],
});

// The one workspace whose administrator signs in once for the whole suite: a person gets five codes an
// hour. No other file of the suite has a website there.
const TENANT = 'gallery';
const FEATURES = ['sites.core', 'sites.edit', 'sites.tracking'] as const;
const API_FEATURE_MS = 35_000;
/** The worker reads a company's features anew after 30 s and folds once a minute. */
const FOLD_MS = 100_000;
/** An answer waits two seconds for its ticket, and for the answer before it. */
const ANSWER_MS = 15_000;
/** How long a part is seen before it counts is 1 s; the other second is for a slow machine. */
const READ_MS = 2_000;

const ANSWER = '__Host-vs_c';
const VISITOR = '__Host-vs_v';
const DAY_S = 86_400;

const name = unique('Visits');
let siteId = '';
let versionId = '';
let host = '';
let front = '';

test.beforeAll(async ({ browser }) => {
  test.setTimeout(90_000);
  for (const key of FEATURES) await setFeatureOverride(TENANT, key, true);
  const admin = await adminOfGallery(browser);
  const ask = await askerOf(admin, tenantHost(TENANT));
  await expect
    .poll(async () => (await ask('me.get')).features, {
      message: 'the API knows the features',
      timeout: API_FEATURE_MS,
      intervals: [250],
    })
    .toEqual(expect.arrayContaining([...FEATURES]));
  const example = EXAMPLE_SITES.find(({ key }) => key === 'consultancy');
  const site = await ask('sites.create', { name });
  siteId = site.id;
  const saved = await ask('sites.saveVersion', { siteId, doc: example?.doc, basedOn: null });
  versionId = saved.versionId;
  const { rev } = await ask('sites.get', { siteId });
  const yes = { siteId, versionId, sha256: saved.sha256, purpose: 'go_live', expectedRev: rev };
  expect((await ask('sites.approve', yes)).status).toBe('live');
  host = siteHost(site.freeAddress);
  front = `http://${host}`;
  await admin.context().close();
});

// From Node, also when the test failed or ran out of time.
test.afterAll(async () => {
  for (const key of FEATURES) await setFeatureOverride(TENANT, key, false);
  await removeSite(TENANT, name, '');
});

/** What left the browser, in order. */
interface Sent {
  /** `page`, `file`, `elsewhere`, or the address below `/_s/` without `/_s/`. */
  to: string;
  path: string;
  fields: URLSearchParams;
}

/** The server every request of a visitor goes through. */
async function tap() {
  const sent: Sent[] = [];
  /** Keeps a request back until the promise is done. */
  const held: { by?: (one: Sent) => Promise<void> | undefined } = {};
  const server = createServer((incoming, outgoing) => {
    const url = new URL(incoming.url ?? '', `http://${incoming.headers.host}`);
    const { method, headers } = incoming;
    const own = url.pathname.startsWith('/_s/') ? url.pathname.slice('/_s/'.length) : null;
    let to = own ?? 'page';
    if (own === 'c' && method === 'GET') to = 'page';
    if (/^(?:style|script|font)\//.test(own ?? '') || url.pathname === '/favicon.ico') to = 'file';
    if (url.host !== host) to = 'elsewhere';
    const one: Sent = { to, path: url.pathname, fields: url.searchParams };
    sent.push(one);
    const chunks: Buffer[] = [];
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
    incoming.on('end', async () => {
      const body = Buffer.concat(chunks);
      if (method === 'POST') one.fields = new URLSearchParams(body.toString());
      await held.by?.(one);
      if (to === 'elsewhere') return outgoing.writeHead(502).end();
      const port = url.port || '80';
      const path = `${url.pathname}${url.search}`;
      request({ host: '127.0.0.1', port, path, method, headers }, (answer) => {
        outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(outgoing);
      })
        .on('error', () => outgoing.destroy())
        .end(body);
    });
  });
  // Another website, over TLS: nothing asks for one.
  server.on('connect', ({ url }, socket) => {
    sent.push({ to: 'elsewhere', path: url ?? '', fields: new URLSearchParams() });
    socket.destroy();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return { sent, held, server, address: `http://127.0.0.1:${port}` };
}

interface Nature {
  /** What the hosting network says of the address; none: unknown. */
  country?: string;
  /** `navigator.globalPrivacyControl`, and whether the header `Sec-GPC` comes with it. */
  signal?: 'with the header' | 'for scripts alone';
  script?: boolean;
}

class Visitor {
  readonly wrong: string[][] = [];
  private constructor(
    readonly context: BrowserContext,
    readonly wire: Awaited<ReturnType<typeof tap>>,
    readonly nature: Nature,
  ) {}

  static async arrives(browser: Browser, nature: Nature): Promise<Visitor> {
    const wire = await tap();
    const context = await browser.newContext({
      proxy: { server: wire.address },
      javaScriptEnabled: nature.script ?? true,
    });
    const visitor = new Visitor(context, wire, nature);
    await visitor.isNowIn(nature.country);
    if (nature.signal) {
      await context.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true });
      });
    }
    return visitor;
  }
  isNowIn(country: string | undefined): Promise<void> {
    return this.context.setExtraHTTPHeaders({
      ...(country && { [LOCAL_COUNTRY_HEADER]: country }),
      ...(this.nature.signal === 'with the header' && { 'sec-gpc': '1' }),
    });
  }
  async opens(path: string, options: Parameters<Page['goto']>[1] = {}): Promise<Page> {
    const page = await this.context.newPage();
    this.wrong.push(watchSite(page).wrong);
    await page.goto(`${front}${path}`, options);
    return page;
  }
  async leaves(): Promise<void> {
    await this.context.close();
    this.wire.server.closeAllConnections();
    this.wire.server.close();
  }

  /** What was asked of the site or told to it, without pages and files, in order. */
  get calls(): string[] {
    return this.wire.sent.flatMap(({ to, path, fields }) => {
      if (to === 'page' || to === 'file') return [];
      if (to === 'ticket') return [`ticket ${fields.get('for')}`];
      if (to === 'c') return [`answer ${fields.get('what')}`];
      if (to === 'v') return [`told ${fields.get('p')} ${fields.getAll('e').join(' ')}`];
      return [to === 'where' ? to : `${to} ${path}`];
    });
  }
  /** What was told of a page, message by message. */
  told(page: string): string[] {
    const start = `told ${page} `;
    return this.calls.filter((c) => c.startsWith(start)).map((c) => c.slice(start.length));
  }
  /** How often a page was told of as looked at. */
  views(page: string): number {
    return this.told(page).filter((events) => events === 'view').length;
  }
  async cookies(): Promise<Record<string, string>> {
    const kept = await this.context.cookies();
    return Object.fromEntries(kept.map(({ name, value }) => [name, value]));
  }
  /** The answer in the cookie, without its day, and whether there is a visitor's cookie. */
  async holds(): Promise<[answer: string | undefined, visitor: boolean]> {
    const { [ANSWER]: answer, [VISITOR]: token, ...others } = await this.cookies();
    expect(others).toEqual({});
    return [answer?.replace(/^1\.\d{8}\./, ''), token !== undefined];
  }
  /** The row of this browser; undefined: the site knows nobody by its cookie. */
  async row(): Promise<VisitRow | undefined> {
    const token = (await this.cookies())[VISITOR] ?? '';
    const hash = createHash('sha256').update(token).digest('hex');
    return (await rows()).site_visitors.find((row) => row.token_hash === hash);
  }
}

const rows = () => visitRows(TENANT, siteId);
/** What is kept of a visitor by the id; the proofs of the answers stay. */
async function keptOf(visitorId: unknown): Promise<VisitRow[]> {
  const { site_consents: _proofs, ...others } = await rows();
  return Object.values(others)
    .flat()
    .filter((row) => JSON.stringify(row).includes(String(visitorId)));
}

const question = (page: Page) =>
  page.getByRole('region', { name: 'May we see how this website is used?' });
const footerLink = (page: Page) => page.getByRole('link', { name: 'Cookie choices' });
const button = (page: Page, label: string) =>
  question(page).getByRole('button', { name: label, exact: true });
/** Answers in the question that is open; the page says "saving" until the answer is there. */
async function answers(page: Page, label: 'Accept' | 'Refuse'): Promise<void> {
  await button(page, label).click();
  await expect(question(page)).toBeHidden({ timeout: ANSWER_MS });
}
/** To the end of the page by the keyboard, so that nothing of the question is touched. */
async function toTheEnd(page: Page): Promise<void> {
  await page.keyboard.press('End');
  await page.waitForFunction(
    () => scrollY + innerHeight >= document.documentElement.scrollHeight - 2,
  );
}
/** Until the page has been there, or stayed as it is, for so long by its own clock. */
async function forSoLong(page: Page, ms: number, since?: number): Promise<void> {
  const from = since ?? (await page.evaluate(() => performance.now()));
  await page.waitForFunction(({ from, ms }) => performance.now() - from >= ms, { from, ms });
}
/** The browser's "Back", to a page it still has in its memory. */
async function back(page: Page, path: string): Promise<void> {
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(`${front}${path}`);
  const remembered = () => page.evaluate(() => (window as { remembered?: true }).remembered);
  await expect.poll(remembered, 'the page is the one that was left').toBe(true);
}
const remember = (page: Page) =>
  page.evaluate(() => {
    (window as { remembered?: true }).remembered = true;
  });

/** Ends with what has to be true when everybody has ended. */
type Visit = (visitor: Visitor) => Promise<() => Promise<void> | void>;

/** Asked, refusing, asked again by the link, tracked. */
const fromSweden: Visit = async (visitor) => {
  const page = await visitor.opens('/');
  await expect(question(page)).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
  await toTheEnd(page);
  await forSoLong(page, READ_MS);
  // Read to the end, and nothing but the question of where: no cookie and no storage of any kind.
  expect(visitor.calls).toEqual(['where']);
  expect(await visitor.context.cookies()).toEqual([]);
  const stored = () =>
    page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
      (await caches.keys()).length,
      (await navigator.serviceWorker.getRegistrations()).length,
    ]);
  expect(await stored()).toEqual([0, 0, 0, 0, 0]);

  await button(page, 'Refuse').hover();
  await expect.poll(() => visitor.calls).toEqual(['where', 'ticket consent']);
  await answers(page, 'Refuse');
  expect(await visitor.holds()).toEqual(['none.no', false]);

  const landing = '/services?utm_source=paper&gclid=Made-up-1';
  const refused = ['where', 'ticket consent', 'answer none'];
  await page.goto(`${front}${landing}`, { referer: 'https://news.example.test/list?q=secret' });
  await expect(question(page)).toBeHidden();
  await toTheEnd(page);
  expect(visitor.calls).toEqual(refused);

  await footerLink(page).click();
  await expect(page.getByRole('heading', { name: /^May we see/ })).toBeFocused();
  expect(visitor.told('services')).toEqual([]);
  await answers(page, 'Accept');
  const yesAt = Date.now() / 1_000;
  const cookies = await visitor.context.cookies();
  const common = {
    domain: host.replace(/:\d+$/, ''),
    path: '/',
    secure: true,
    sameSite: 'Lax',
    expires: expect.any(Number),
  };
  expect(cookies.sort((a, b) => (a.name < b.name ? -1 : 1))).toMatchObject([
    {
      ...common,
      name: ANSWER,
      value: expect.stringMatching(/^1\.\d{8}\.all\.yes$/),
      httpOnly: false,
    },
    { ...common, name: VISITOR, value: expect.stringMatching(/^[\w-]{43}$/), httpOnly: true },
  ]);
  for (const { expires } of cookies)
    expect(Math.abs(expires - yesAt - 365 * DAY_S)).toBeLessThan(60);
  expect(await stored()).toEqual([0, 0, 0, 0, 0]);
  await expect.poll(() => visitor.told('services')).toEqual(['view']);

  // The end of the page is in the window: both of its parts are read, and a link of one followed.
  await forSoLong(page, READ_MS);
  await page.getByRole('main').getByRole('link', { name: 'Arrange a call' }).click();
  await expect(page).toHaveURL(`${front}/contact`);
  await expect.poll(() => visitor.told('contact')).toEqual(['view']);
  const services = visitor.told('services').join(' ').split(' ');
  expect(services).toEqual(
    expect.arrayContaining(['view', 'depth:100', 'seen:services-cta', 'click:services-cta.1.page']),
  );
  await page.goto('about:blank');

  // The sums of these two pages are exactly what left this browser, each thing once.
  const wanted = () => {
    const sums: Record<string, number> = { 'services visit ': 1, 'services arrival ads': 1 };
    for (const key of ['services', 'contact']) {
      for (const event of visitor.told(key).join(' ').split(' ')) {
        const [kind = '', ref = ''] = event.split(':');
        const sum = `${key} ${kind} ${ref}`;
        sums[sum] = kind === 'view' || kind === 'click' ? (sums[sum] ?? 0) + 1 : 1;
      }
    }
    return sums;
  };
  await expect(async () => {
    const { site_days: days } = await rows();
    const ours = days.filter(({ page_key: key }) => key === 'services' || key === 'contact');
    const sums: Record<string, number> = {};
    for (const { page_key: key, kind, ref, n } of ours) {
      const sum = `${key} ${kind} ${ref}`;
      // The same on two days, when it is midnight meanwhile.
      sums[sum] = (sums[sum] ?? 0) + Number(n);
    }
    expect(sums).toEqual(wanted());
    expect(ours.every((d) => d.version_id === versionId)).toBe(true);
  }, 'the fold made the sums').toPass({ timeout: FOLD_MS, intervals: [500] });

  const row = await visitor.row();
  expect(row).toMatchObject({
    basis: 'yes',
    scripted: true,
    marketing: true,
    country: 'SE',
    landing,
    referrer_host: 'news.example.test',
  });
  const { site_visits: visits, site_beacons: waiting } = await rows();
  expect(waiting.filter((one) => one.visitor_id === row?.id)).toEqual([]);
  expect(visits.filter((one) => one.visitor_id === row?.id)).toMatchObject([
    {
      pages: 2,
      first_page: 'services',
      version_id: versionId,
      landing_page: '/services',
      landing,
      utm: { source: 'paper' },
      platform: 'google',
      channel: 'ads',
      referrer_host: 'news.example.test',
      outcome: null,
    },
  ]);
  return () => {
    expect(visitor.calls.slice(0, 5)).toEqual([...refused, 'ticket consent', 'answer all']);
  };
};

/** Two tabs, and "Back" before and after the answers. */
const inTwoTabs: Visit = async (visitor) => {
  const page = await visitor.opens('/team');
  await expect(question(page)).toBeVisible();
  await remember(page);
  // The question stays open, a link is followed, and the yes is given there.
  await page.getByRole('navigation').getByRole('link', { name: 'How we work' }).first().click();
  await expect(page).toHaveURL(`${front}/approach`);
  await answers(page, 'Accept');
  await expect.poll(() => visitor.told('approach')).toEqual(['view']);
  await back(page, '/team');
  await expect(question(page)).toBeHidden();
  await expect.poll(() => visitor.views('team')).toBe(1);

  // Left with something to tell, it tells. Below the same is done after a no in the other tab.
  const readsAndLeaves = async () => {
    await toTheEnd(page);
    await remember(page);
    await page.goto(`${front}/legal`);
  };
  await readsAndLeaves();
  await expect.poll(() => visitor.told('team').join(' ')).toContain('depth:100');
  expect(visitor.views('team'), 'one view for one return').toBe(1);
  await expect.poll(() => visitor.views('legal')).toBe(1);

  // A yes while the no before it is on its way: another visitor, and so another view.
  const first = await visitor.row();
  let arrived = (): void => {};
  const passes = new Promise<void>((done) => {
    arrived = done;
  });
  visitor.wire.held.by = ({ to, fields }) =>
    to === 'c' && fields.get('what') === 'none' ? passes : undefined;
  await footerLink(page).click();
  await button(page, 'Refuse').click();
  await expect.poll(() => visitor.calls.at(-1)).toBe('answer none');
  await button(page, 'Accept').click();
  arrived();
  await expect(question(page)).toBeHidden({ timeout: ANSWER_MS });
  await expect.poll(() => visitor.views('legal')).toBe(2);
  const second = await visitor.row();
  expect(await visitor.holds()).toEqual(['all.yes', true]);
  expect([second?.id === first?.id, await keptOf(first?.id)]).toEqual([false, []]);

  // The other tab says no while this one has something to tell.
  await page.goto(`${front}/team`);
  await expect.poll(() => visitor.views('team')).toBe(2);
  const other = await visitor.opens('/approach');
  await expect.poll(() => visitor.views('approach')).toBe(2);
  await footerLink(other).click();
  await answers(other, 'Refuse');
  const calls = visitor.calls;
  expect(calls.at(-1)).toBe('answer none');
  const silent = async (): Promise<void> => {
    expect(visitor.calls).toEqual(calls);
    expect(await visitor.holds()).toEqual(['none.no', false]);
    expect(await keptOf(second?.id)).toEqual([]);
  };
  await readsAndLeaves();
  await silent();
  await back(page, '/team');
  await expect(question(page)).toBeHidden();
  await silent();
  return silent;
};

/** Not asked, tracked at once, and then seen from a country that asks. */
const fromTheUnitedStates: Visit = async (visitor) => {
  // Left before the answer is there, the page tells nothing and the browser calls it aborted.
  const answered = visitor.context.waitForEvent('requestfinished', {
    predicate: (request) => request.url() === `${front}/_s/c?for=unasked`,
    timeout: ANSWER_MS,
  });
  const [page] = await Promise.all([visitor.opens('/'), answered]);
  await forSoLong(page, 1_000, 0);
  await page.goto('about:blank');
  const begun = ['where', 'ticket unasked', 'answer unasked', 'told home view'];
  expect(visitor.calls.slice(0, 4)).toEqual(begun);
  expect(await visitor.holds()).toEqual(['all.unasked', true]);
  const row = await visitor.row();
  expect(row).toMatchObject({ basis: 'not_asked', marketing: true, country: 'US' });
  await expect(async () => {
    const { site_visits: visits, site_days: days } = await rows();
    const mine = visits.filter((visit) => visit.visitor_id === row?.id);
    expect(mine).toMatchObject([{ pages: 1, first_page: 'home', channel: 'direct' }]);
    expect(days).toContainEqual(expect.objectContaining({ page_key: 'home', kind: 'view' }));
  }, 'the fold made the visit').toPass({ timeout: FOLD_MS, intervals: [500] });

  await visitor.isNowIn('SE');
  const before = visitor.calls.length;
  await page.goto(`${front}/approach`);
  await expect(question(page)).toBeVisible();
  await toTheEnd(page);
  expect(visitor.calls.slice(before)).toEqual(['where']);
  expect((await keptOf(row?.id)).length).toBeGreaterThan(0);
  await footerLink(page).click();
  await answers(page, 'Refuse');
  const refused = ['where', 'ticket consent-back', 'answer none'];
  const silent = async (): Promise<void> => {
    expect(visitor.calls.slice(before)).toEqual(refused);
    expect(await visitor.holds()).toEqual(['none.no', false]);
    expect(await keptOf(row?.id)).toEqual([]);
  };
  await silent();
  for (const country of ['SE', 'US']) {
    await visitor.isNowIn(country);
    await page.goto(`${front}/team`);
    await expect(question(page)).toBeHidden();
    await silent();
  }
  return silent;
};

/** Nobody knows where this one is, so he or she is asked; and does not answer. */
const fromNowhere: Visit = async (visitor) => {
  const page = await visitor.opens('/');
  await expect(question(page)).toBeVisible();
  await page.goto(`${front}/team`);
  await expect(question(page)).toBeVisible();
  return async () => {
    expect(visitor.calls).toEqual(['where', 'where']);
    expect(await visitor.context.cookies()).toEqual([]);
  };
};

/** The browser says no for its owner, wherever that is, who then says yes by hand. */
const withASignal: Visit = async (visitor) => {
  const page = await visitor.opens('/');
  await expect(question(page)).toBeHidden();
  await toTheEnd(page);
  await visitor.isNowIn('US');
  await page.goto(`${front}/approach`);
  await expect(question(page)).toBeHidden();
  await toTheEnd(page);
  expect(visitor.calls).toEqual([]);
  expect(await visitor.context.cookies()).toEqual([]);

  await footerLink(page).click();
  await expect(question(page).getByText(/^Your browser asks websites not to track/)).toBeVisible();
  await answers(page, 'Accept');
  expect(await visitor.holds()).toEqual(['all.over', true]);
  await expect.poll(() => visitor.views('approach')).toBe(1);
  await page.goto(`${front}/team`);
  await expect.poll(() => visitor.views('team')).toBe(1);
  const row = await visitor.row();
  expect(row).toMatchObject({ basis: 'yes_over_signal', marketing: true });
  return async () => {
    expect(visitor.calls.filter((call) => !call.startsWith('told '))).toEqual([
      'ticket consent',
      'answer all',
    ]);
    expect(await visitor.holds()).toEqual(['all.over', true]);
    expect((await visitor.row())?.id).toBe(row?.id);
  };
};

/** By links and buttons alone. */
const withoutScript: Visit = async (visitor) => {
  const page = await visitor.opens('/');
  await expect(question(page)).toBeHidden();
  await footerLink(page).click();
  await expect(page).toHaveURL(`${front}/_s/c`);
  const main = page.getByRole('main');
  await expect(main).toContainText('You have not answered yet');
  const says = async (label: 'Accept' | 'Refuse', then: string): Promise<void> => {
    await main.getByRole('button', { name: label, exact: true }).click();
    const confirm = main.getByRole('button', { name: 'Yes, send my answer' });
    await expect(confirm).toBeVisible();
    await expect(main).toContainText(`Your answer is: ${label}.`);
    // Pressed sooner than two seconds after it was asked, it is asked once more.
    await expect(async () => {
      if (await confirm.isVisible()) await confirm.click();
      await expect(main).toContainText('Your answer is saved.', { timeout: 250 });
    }).toPass({ timeout: 15_000, intervals: [400] });
    await expect(main).toContainText(then);
  };
  const allowed = 'You allow statistics and advertising.';
  const refused = 'You have refused, so your visits are not kept.';

  await says('Accept', allowed);
  expect(await visitor.holds()).toEqual(['all.yes', true]);
  const first = await visitor.row();
  expect(first).toMatchObject({ basis: 'yes', scripted: false, country: 'SE' });
  await says('Refuse', refused);
  expect(await visitor.holds()).toEqual(['none.no', false]);
  expect(await keptOf(first?.id)).toEqual([]);

  // Back to a page with the form, past each that asked: a browser does not send a form again by
  // itself, and says so.
  const wrong = visitor.wrong[0] ?? [];
  expect(wrong).toEqual([]);
  await expect(async () => {
    await page.goBack().catch(() => {});
    await expect(main.getByRole('button', { name: 'Accept' })).toBeVisible({ timeout: 250 });
  }).toPass({ timeout: 15_000 });
  for (const line of wrong.splice(0)) expect(line).toContain('net::ERR_CACHE_MISS');
  await says('Accept', allowed);
  const second = await visitor.row();
  expect(second).toMatchObject({ basis: 'yes', scripted: false });
  await page.goto(`${front}/team`);
  return async () => {
    // Without script nobody tells anything.
    expect(visitor.calls.filter((call) => !call.startsWith('answer '))).toEqual([]);
    expect(await visitor.holds()).toEqual(['all.yes', true]);
    expect((await visitor.row())?.id).toBe(second?.id);
  };
};

/** The admin's page on all of this: its numbers, and the visitor behind a lead forgotten. */
async function asTheAdmin(browser: Browser): Promise<void> {
  const admin = await adminOfGallery(browser);
  const ask = await askerOf(admin, tenantHost(TENANT));
  const { config } = await ask('config.resolved');
  type Keyed = { id: string; key: string; fields: Keyed[]; labelFieldId: string };
  const lead = config.recordTypes.find(({ key }: Keyed) => key === 'lead') as Keyed;
  const values = { [lead.labelFieldId]: name };
  const made = await ask('records.create', { typeId: lead.id, values });
  try {
    const [visitor] = (await rows()).site_visitors;
    const visitorId = String(visitor?.id);
    await seedOutcome(TENANT, { siteId, versionId, visitorId, typeId: lead.id, recordId: made.id });
    await expect(async () => {
      // The worker may still count the last of them.
      await admin.goto(`http://${tenantHost(TENANT)}/websites/visitors`);
      const numbers = admin.locator('[data-slot="visitors-totals"] dd');
      await expect(numbers).toHaveCount(2);
      const shown = await numbers.allTextContents();
      const { site_days: days } = await rows();
      const sum = (wanted: string) =>
        days.reduce((all, { kind, n }) => all + (kind === wanted ? Number(n) : 0), 0);
      expect(shown.map(Number)).toEqual([sum('visit'), sum('view')]);
      expect(sum('visit')).toBeGreaterThan(0);
    }).toPass({ timeout: FOLD_MS });
    await scanState(admin, 'the visitors of a website');

    await admin.getByRole('button', { name: 'Forget a visitor' }).click();
    const drawer = admin.getByRole('dialog', { name: 'Forget a visitor' });
    await drawer.getByLabel('Kind of record').selectOption(lead.id);
    await drawer.getByRole('combobox', { name: 'Record', exact: true }).fill(name);
    await drawer.getByRole('option', { name }).click();
    await scanState(admin, 'forgetting a visitor');
    await drawer.getByRole('button', { name: 'Forget visitor' }).click();
    const question = admin.getByRole('dialog', { name: `Forget the visits of ${name}?` });
    await expect(question).toContainText('No e-mail address and no phone number can be shown');
    await expect(question).toContainText(
      'There is no page with this record that could be linked here',
    );
    await question.getByRole('button', { name: 'Yes, forget' }).click();
    await expect(admin.getByText('1 visitor was forgotten, with all visits.')).toBeVisible();
    expect(await keptOf(visitorId)).toEqual([]);
    expect((await rows()).site_visitors).toHaveLength(3);
  } finally {
    await ask('records.remove', { typeId: lead.id, id: made.id, expectedVersion: made.version });
    await admin.context().close();
  }
}

test('visitors who are asked, are not, refuse, are tracked and are forgotten', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const signal = (how: Nature['signal']) => [withASignal, { country: 'SE', signal: how }] as const;
  const visits: [string, Visit, Nature][] = [
    ['from Sweden', fromSweden, { country: 'SE' }],
    ['in two tabs', inTwoTabs, { country: 'SE' }],
    ['from the United States', fromTheUnitedStates, { country: 'US' }],
    ['from nowhere', fromNowhere, {}],
    ['with a signal', ...signal('with the header')],
    ['with a signal no header tells', ...signal('for scripts alone')],
    ['without script', withoutScript, { country: 'SE', script: false }],
  ];
  const visitors: Visitor[] = [];
  const ends: (() => Promise<void>)[] = [];
  try {
    await sideBySide(
      ...visits.map(([title, visit, nature]) =>
        test.step(`a visitor ${title}`, async () => {
          const visitor = await Visitor.arrives(browser, nature);
          visitors.push(visitor);
          const atTheEnd = await visit(visitor);
          ends.push(async () => test.step(`${title}, at the end`, atTheEnd));
        }),
      ),
    );
    for (const end of ends) await end();
    for (const { wrong, wire } of visitors) {
      // No style, script, font or picture was refused, and nobody else was asked for anything. A page
      // left while it tells does not hear the answer, which the browser calls an aborted request.
      const unheard = `${front}/_s/v: net::ERR_ABORTED`;
      expect(wrong.flat().filter((line) => line !== unheard)).toEqual([]);
      expect(wire.sent.filter(({ to }) => to === 'elsewhere')).toEqual([]);
    }
    // Those who said yes and did not take it back, and nobody else.
    expect((await rows()).site_visitors.map(({ basis }) => basis).sort()).toEqual([
      'yes',
      'yes',
      'yes_over_signal',
      'yes_over_signal',
    ]);
    await test.step('the admin sees them and forgets one', () => asTheAdmin(browser));
  } finally {
    await Promise.all(visitors.map((visitor) => visitor.leaves()));
  }
});
