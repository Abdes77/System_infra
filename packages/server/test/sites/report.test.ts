// "Report this site" (step TWS12S07a, packages/server/src/sites/report.ts and report-page.tsx;
// autobuild/SPEC.md Q45.1205) through the site app, as a visitor without script: the link on every
// page, each state of the page with its status, which site and which version answers, what is stored
// and where nothing of it may stand. The door and the counters are the real ones, on a clock the
// test moves. Tenants of this file only.
import { randomInt } from 'node:crypto';
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { EXAMPLE_SITES } from '@erp/site/examples';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSiteApp } from '../../src/sites/app.ts';
import { countDoor, DoorUnavailable } from '../../src/sites/door/index.ts';
import { passEveryLook, setRiskCheck } from '../../src/sites/index.ts';
import { MEASURES_EVERY_MS, measured, siteMeasures } from '../../src/sites/measures.ts';
import { PREVIEW_PATH } from '../../src/sites/preview.ts';
import { REPORTS_PER_HOUR, reportRoutes } from '../../src/sites/report.ts';
import { NOTHING, renderReportPage } from '../../src/sites/report-page.tsx';
import { siteRoutes } from '../../src/sites/routes.ts';
import { KEY } from './door/support.ts';
import {
  readPage,
  removeReports,
  reportsOf,
  type SeenPage,
  type Visitor,
  visitor,
} from './report-support.ts';
import {
  ask,
  example,
  freeName,
  linkTo,
  madeAssets,
  type Online,
  onlineSite,
  putVersion,
  SITES,
  stillClock,
} from './serve-support.ts';
import {
  nameSite,
  removeSiteNames,
  setFeatures,
  setStatus,
  siteStatement,
  tenantSql,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const db = vi.hoisted(() => ({ put: null as null | (() => Promise<never>) }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  return {
    ...original,
    platformApi: (...args: Parameters<typeof original.platformApi>) => {
      const api = original.platformApi(...args);
      return {
        ...api,
        site_report_put: (...given: Parameters<typeof api.site_report_put>) =>
          db.put ? db.put() : api.site_report_put(...given),
      };
    },
  };
});

const tenants: TestTenant[] = [];
async function newTenant(): Promise<TestTenant> {
  const t = await createTestTenant();
  tenants.push(t);
  await setFeatures(t.tenantId, { 'sites.core': true, 'sites.domains': true });
  return t;
}
/** A site that is online, in a tenant of its own. */
const newSite = async (key: Parameters<typeof example>[0] = 'craftsman'): Promise<Online> =>
  onlineSite(example(key), { t: await newTenant() });

// A private link is made after the look.
beforeAll(passEveryLook);
afterAll(() => setRiskCheck(null));
beforeAll(() => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
});
afterEach(() => {
  db.put = null;
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
});
afterAll(async () => {
  await removeSiteNames();
  for (const { tenantId } of tenants) {
    await removeReports(tenantId);
    await purgeTenant(tenantId);
  }
});

/** Each ticket waits two seconds: every look at the clock of the door is three later. */
let ahead = 0;
const later = (): number => {
  ahead += 3_000;
  return Date.now() + ahead;
};
const newApp = (door: Parameters<typeof reportRoutes>[0] = {}, clock?: () => number) =>
  createSiteApp({
    routes: [
      ...siteRoutes({ assets: () => madeAssets() }),
      ...reportRoutes({ now: later, ...door }, clock),
    ],
    assets: madeAssets(),
    now: stillClock().now,
  });
const newIp = (): string => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
const at = (site: { host: string }, app = newApp(), ip = newIp()): Visitor =>
  visitor(app, site.host, ip);

const WORDS = { reason: 'fraud', text: 'They took my money.', email: '' };
/** From the form to the last page. */
async function send(
  who: Visitor,
  address = '/_s/report?lang=sv',
  typed: Record<string, string> = WORDS,
): Promise<SeenPage> {
  const question = await who.press(await who.open(address), typed);
  expect(question.status, question.text).toBe(200);
  return who.press(question);
}
const THANKS = 'Tack, vi har tagit emot din anmälan';
const isPlain404 = (page: SeenPage): void => {
  expect([page.status, page.html]).toEqual([404, '404']);
};

describe('the link', () => {
  it('stands in the footer of every page of the examples, in each of their languages', async () => {
    const words = {
      sv: 'Anmäl den här webbplatsen',
      en: 'Report this site',
      ar: 'الإبلاغ عن هذا الموقع',
    };
    const seen = new Set<string>();
    for (const { key, doc } of EXAMPLE_SITES) {
      const site = await newSite(key as 'craftsman');
      const who = at(site);
      for (const [i, language] of doc.languages.entries()) {
        for (const { path } of doc.pages) {
          const prefix = i === 0 ? '' : `/${language}`;
          const page = await who.open(`${prefix}${path}`.replace(/(.)\/$/, '$1'));
          expect(page.status, path).toBe(200);
          const word = words[language as 'sv'];
          const link = `href="/_s/report?lang=${language}" rel="nofollow">${word}</a>`;
          expect(page.html.split('<footer')[1], `${key} ${language} ${path}`).toContain(link);
          seen.add(language);
        }
      }
    }
    expect([...seen].sort()).toEqual(['ar', 'en', 'sv']);
  });

  it('is in English, and says so, in a language without a catalog', async () => {
    const doc = JSON.parse(JSON.stringify(example('consultancy')).replaceAll('"en"', '"de"'));
    const site = await onlineSite(doc, { t: await newTenant() });
    const who = at(site);
    expect((await who.open('/')).html).toContain(
      '<a href="/_s/report?lang=de" rel="nofollow" lang="en" dir="ltr">Report this site</a>',
    );
    const page = await who.open('/_s/report?lang=de');
    expect([page.status, page.lang, page.dir]).toEqual([200, 'en', 'ltr']);
  });

  it('names the version in a private link, and nothing of the token', async () => {
    const site = await newSite();
    const token = await linkTo(site.t, site.versionId);
    const page = await at(site).open(`${PREVIEW_PATH}${token}/kontakt`);
    const links = page.links.filter((href) => href.startsWith('/_s/report'));
    expect(links).toEqual([`/_s/report?lang=sv&version=${site.versionId}`]);
  });
});

describe('the way from the page to the thanks', () => {
  it('needs no script, asks once, and stores what was typed', async () => {
    const site = await newSite();
    const who = at(site);
    const form = await who.open('/_s/report?lang=sv', { referer: `https://${site.host}/kontakt` });
    expect(form.status).toBe(200);
    expect(form.html).not.toContain('<script');
    expect(form.html).not.toContain('_ticket');
    expect(Object.fromEntries(form.headers)).toMatchObject({
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
      'referrer-policy': 'strict-origin-when-cross-origin',
    });
    expect(form.headers.has('vercel-cdn-cache-control')).toBe(false);
    expect(form.title).toMatch(/^Anmäl den här webbplatsen – /);
    // Who gets it, and what becomes of the address.
    expect(form.text).toContain('inte till företaget bakom webbplatsen');
    expect(form.text).toContain('vi raderar den efter 90 dagar');
    expect(form.forms[0]?.fields).toEqual({
      _version: site.versionId,
      _page: 'contact',
      _section: 'report',
      _more: '',
      text: '',
      email: '',
    });
    expect(form.links).toContain('/kontakt');

    const typed = {
      reason: 'asks_for_secrets',
      text: '  Hej!\r\nDe frågar efter min kod.  ',
      email: ' alva@visitor.example.test ',
    };
    const question = await who.press(form, typed);
    expect([question.status, question.title]).toEqual([
      200,
      expect.stringMatching(/^Stämmer det här\?/),
    ]);
    expect(question.headers.get('cache-control')).toBe('no-store');
    expect(question.text).toContain('Inget har skickats än.');
    expect(question.text).toContain('Den ber om lösenord, koder eller kortuppgifter');
    expect(question.text).toContain('De frågar efter min kod.');
    expect(question.forms[0]?.fields).toMatchObject({ _ticket: expect.stringMatching(/^v2\./) });
    expect(await reportsOf(site.t.tenantId)).toEqual([]);

    const thanks = await who.press(question);
    expect([thanks.status, thanks.text.includes(THANKS), thanks.forms]).toEqual([200, true, []]);
    expect(thanks.links).toContain('/kontakt');
    expect(await reportsOf(site.t.tenantId)).toMatchObject([
      {
        tenant_id: site.t.tenantId,
        site_id: site.siteId,
        version_id: site.versionId,
        private: false,
        page: 'contact',
        reason: 'asks_for_secrets',
        text: 'Hej!\nDe frågar efter min kod.',
        email: 'alva@visitor.example.test',
        suspect: false,
        new_sender: true,
        state: 'open',
      },
    ]);
  });

  it('takes the page from a `Referer` of the same host only', async () => {
    const site = await newSite();
    const who = at(site);
    const pageFor = async (referer?: string) =>
      (await who.open('/_s/report?lang=sv', referer === undefined ? {} : { referer })).forms[0]
        ?.fields._page;
    expect(await pageFor(`https://${site.host}/en/kontakt`)).toBe('contact');
    for (const referer of [
      undefined,
      'https://elsewhere.example.test/kontakt',
      `https://${site.host}.example.test/kontakt`,
      `https://${site.host}/nothing`,
      'no address',
    ]) {
      expect(await pageFor(referer), referer).toBe('home');
    }
  });

  it('a second press stores nothing more and gets the same answer in the end', async () => {
    const site = await newSite();
    const who = at(site);
    const question = await who.press(await who.open('/_s/report?lang=sv'), WORDS);
    expect((await who.press(question)).text).toContain(THANKS);
    const repeat = await who.press(question);
    expect(repeat.status).toBe(200);
    expect(repeat.text).toContain('den räknas bara en gång');
    expect((await who.press(repeat)).text).toContain(THANKS);
    expect(await reportsOf(site.t.tenantId)).toHaveLength(1);
  });

  it('a press that is too quick is asked for once more, and says that nothing was sent', async () => {
    const site = await newSite();
    const now = Date.now();
    const who = at(site, newApp({ now: () => now }));
    const question = await who.press(await who.open('/_s/report?lang=sv'), WORDS);
    const again = await who.press(question);
    expect(again.text).toContain('Tryck på ”Skicka anmälan” en gång till.');
    expect(again.forms[0]?.fields.text).toBe(WORDS.text);
    expect(await reportsOf(site.t.tenantId)).toEqual([]);
  });

  it('"change" leads back to the filled form, without a ticket', async () => {
    const site = await newSite();
    const who = at(site);
    const typed = { ...WORDS, email: 'alva@visitor.example.test' };
    const question = await who.press(await who.open('/_s/report?lang=sv'), typed);
    const form = await who.press(question, {}, { form: 1 });
    expect(form.status).toBe(200);
    expect(form.html).not.toContain('_ticket');
    expect(form.forms[0]?.fields).toMatchObject(typed);
    expect((await who.press(await who.press(form, { text: 'Other words' }))).text).toContain(
      THANKS,
    );
    expect(await reportsOf(site.t.tenantId)).toMatchObject([{ text: 'Other words' }]);
  });

  it('a page opened before the company published anew can still be sent', async () => {
    const site = await newSite();
    const who = at(site);
    const form = await who.open('/_s/report?lang=sv');
    const doc = example('craftsman');
    doc.name = 'Another name';
    await putVersion(site.t, site.siteId, doc, { number: 2 });
    expect((await who.press(await who.press(form, WORDS))).text).toContain(THANKS);
    expect(await reportsOf(site.t.tenantId)).toMatchObject([{ version_id: site.versionId }]);
  });

  it('is right to left and in Arabic on an Arabic page', async () => {
    const site = await newSite('restaurant');
    const page = await at(site).open('/_s/report?lang=ar');
    expect([page.lang, page.dir]).toEqual(['ar', 'rtl']);
    expect(page.text).toContain('ما المشكلة؟');
    // A language the site does not have: its first one.
    expect((await at(site).open('/_s/report?lang=xx"><b>')).lang).toBe('ar');
  });
});

describe('what is wrong stands at its field', () => {
  const press = async (typed: Record<string, string>) => {
    const site = await newSite();
    const who = at(site);
    return { site, page: await who.press(await who.open('/_s/report?lang=en'), typed) };
  };

  it('nothing filled in: 422, both errors, and the focus on the first', async () => {
    const { page } = await press({});
    expect([page.status, page.focus]).toEqual([422, 'reason-0']);
    expect(page.title).toMatch(/^Something is missing or wrong: /);
    expect(page.links).toEqual(expect.arrayContaining(['#reason-0', '#text']));
    expect(page.links).not.toContain('#email');
    expect(page.html).toContain('<fieldset class="field" aria-describedby="reason-wrong">');
    expect(page.byId('text')?.attribs).toMatchObject({
      'aria-invalid': 'true',
      'aria-describedby': 'text-wrong text-hint',
    });
    expect(page.byId('text-wrong')).toBeDefined();
    for (const link of page.links.filter((href) => href.startsWith('#'))) {
      expect(page.byId(link.slice(1)), link).toBeDefined();
    }
  });

  it('a text too long is kept whole, with its number; as many characters as fit pass', async () => {
    const long = '😀'.repeat(2_001);
    const { site, page } = await press({ ...WORDS, text: long });
    expect([page.status, page.focus]).toEqual([422, 'text']);
    expect(page.text).toContain('The text has 2001 characters.');
    expect(page.forms[0]?.fields).toMatchObject({ reason: 'fraud', text: long });
    const who = at(site);
    const sent = await send(who, undefined, { ...WORDS, text: '😀'.repeat(2_000) });
    expect(sent.text).toContain(THANKS);
  });

  it('an e-mail address that is none is kept and named; the field may stay empty', async () => {
    for (const email of ['alva', 'alva@host', 'a b@host.test', `${'x'.repeat(250)}@host.test`]) {
      const { page } = await press({ ...WORDS, email });
      expect([page.status, page.focus], email).toEqual([422, 'email']);
      expect(page.forms[0]?.fields).toMatchObject({ ...WORDS, email });
      expect(page.byId('email')?.attribs['aria-describedby']).toBe('email-wrong email-hint');
    }
  });

  it('a made-up reason is none, and is not repeated', async () => {
    const { page } = await press({ ...WORDS, reason: '<b>dull</b>' });
    expect([page.status, page.focus]).toEqual([422, 'reason-0']);
    expect(page.html).not.toContain('dull');
  });

  it('wrong words sent with a good ticket store nothing', async () => {
    const site = await newSite();
    const who = at(site);
    const question = await who.press(await who.open('/_s/report?lang=sv'), WORDS);
    expect((await who.press(question, { text: '' })).status).toBe(422);
    expect(await reportsOf(site.t.tenantId)).toEqual([]);
  });
});

describe('hostile text', () => {
  const MARKUP = `</textarea></style><script>alert(1)</script><img src=x onerror=alert(1)>" 'x`;

  it('is text on every page, and is stored as it was typed', async () => {
    const site = await newSite();
    const who = at(site);
    const form = await who.open('/_s/report?lang=sv');
    const wrong = await who.press(form, { reason: 'other', text: MARKUP, email: MARKUP });
    const question = await who.press(wrong, { email: '' });
    const pages = [wrong, question, await who.press(question, {}, { form: 1 })];
    for (const page of pages) {
      expect(page.html).not.toMatch(/<script|<img/);
      expect(page.forms[0]?.fields.text).toBe(MARKUP);
      // No part of the policy lets a script of the page run.
      expect(page.headers.get('content-security-policy')).toContain("script-src 'self';");
    }
    expect((await who.press(question)).text).toContain(THANKS);
    expect(await reportsOf(site.t.tenantId)).toMatchObject([{ text: MARKUP }]);
  });

  it('keeps marks that order Arabic and Latin, and loses those that turn a text around', async () => {
    const site = await newSite();
    const text = 'a\u200fb\u202ec\u2066d\u0007e\tf\u009bg';
    await send(at(site), undefined, { ...WORDS, text });
    expect(await reportsOf(site.t.tenantId)).toMatchObject([{ text: 'a\u200fbcde\tfg' }]);
  });

  it('100 kB in every field: 413 as a page, and nothing is stored', async () => {
    const site = await newSite();
    const who = at(site);
    const form = await who.open('/_s/report?lang=sv');
    const huge = 'x'.repeat(100_000);
    for (const name of Object.keys({ ...form.forms[0]?.fields, reason: '' })) {
      const page = await who.press(form, { ...WORDS, [name]: huge });
      expect([page.status, page.forms.length], name).toEqual([413, 1]);
      expect(page.html.length, name).toBeLessThan(40_000);
      expect(page.text, name).toContain('alldeles för lång');
    }
    expect(await reportsOf(site.t.tenantId)).toEqual([]);
  });

  it('a version that is none adds no field to the address a page sends to', async () => {
    // The page of a site that could not be read: the address still holds what was asked for.
    const { html } = renderReportPage({
      language: 'sv&step=send',
      host: 'made-up.example.test',
      doc: null,
      linked: 'x&lang=ar&step=send#"><b>',
      place: null,
      back: null,
      state: { kind: 'form', typed: NOTHING, notice: 'unavailable' },
    });
    const [form] = (await readPage(new Response(html))).forms;
    const sentTo = new URL(form?.action ?? '', 'https://made-up.example.test');
    expect(sentTo.pathname).toBe('/_s/report');
    expect([...sentTo.searchParams]).toEqual([
      ['lang', 'sv&step=send'],
      ['version', 'x&lang=ar&step=send#"><b>'],
    ]);
    expect(sentTo.hash).toBe('');
  });

  it('the style is the one thing inside the page, allowed by its hash', async () => {
    const site = await newSite();
    const page = await at(site).open('/_s/report?lang=sv');
    const [, css = ''] = /<style>([\s\S]*?)<\/style>/.exec(page.html) ?? [];
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256').update(css, 'utf8').digest('base64');
    expect(page.headers.get('content-security-policy')).toContain(
      `style-src 'self' 'sha256-${hash}';`,
    );
    expect(page.html).not.toMatch(/ style=|<link/);
  });
});

describe('what the door refuses', () => {
  it('a filled trap, another origin, a broken place: 403 as a page, no word of the sender', async () => {
    const site = await newSite();
    const who = at(site);
    const form = await who.open('/_s/report?lang=sv');
    const typed = { ...WORDS, text: 'Marked words' };
    const refused = [
      await who.press(form, { ...typed, _more: 'x' }),
      await who.press(form, typed, { headers: { origin: 'https://elsewhere.example.test' } }),
      await who.press(form, { ...typed, _page: 'no page key' }),
    ];
    for (const page of refused) {
      expect([page.status, page.forms.length]).toEqual([403, 1]);
      // What counts it among the refused (measures.ts): a program sends forms and runs no script.
      expect(page.headers.get('x-door')).toBe('refused');
      expect(page.text).toContain('skickades inte');
      expect(page.html).not.toContain('Marked words');
    }
    expect(await reportsOf(site.t.tenantId)).toEqual([]);
  });

  it('is counted among the refused of this website; a question and a wrong field are not', async () => {
    const site = await newSite();
    const counted: Record<string, number> = {};
    let time = Date.now();
    const measures = siteMeasures({
      now: () => time,
      send: async (rows) => {
        for (const { siteId, kind, count } of rows) {
          expect(siteId).toBe(site.siteId);
          counted[kind] = (counted[kind] ?? 0) + count;
        }
      },
    });
    // As apps/site/server/index.ts puts it around the app.
    const app = measured(newApp(), {
      measures,
      siteOf: () => ({ tenantId: site.t.tenantId, siteId: site.siteId, host: site.host }),
      clock: () => 0,
    });
    const who = visitor(app, site.host, newIp());
    const form = await who.open('/_s/report?lang=sv');
    expect((await who.press(form, { ...WORDS, text: '' })).status).toBe(422);
    expect((await who.press(form, WORDS)).status).toBe(200);
    expect((await who.press(form, { ...WORDS, _more: 'x' })).status).toBe(403);
    time += MEASURES_EVERY_MS;
    await measures.write();
    time += MEASURES_EVERY_MS;
    await measures.write();
    expect(counted).toEqual({ requests: 4, refused: 1 });
  });

  it('a place of another site, of a page or a section that is not there: the plain 404', async () => {
    const [site, other] = [await newSite(), await newSite()];
    const who = at(site);
    const form = await who.open('/_s/report?lang=sv');
    for (const place of [
      { _version: other.versionId },
      { _version: newId() },
      { _page: 'nothing' },
      { _section: 'form' },
    ] as Record<string, string>[]) {
      isPlain404(await who.press(form, { ...WORDS, ...place }));
    }
    // A ticket for it, which anybody can ask for.
    const asked = `/_s/ticket?for=report&version=${other.versionId}&page=home&section=report`;
    const { ticket } = JSON.parse((await who.open(asked)).html) as { ticket: string };
    expect(ticket).toMatch(/^v2\./);
    isPlain404(await who.press(form, { ...WORDS, _ticket: ticket }));
    expect(await reportsOf(site.t.tenantId)).toEqual([]);
    expect(await reportsOf(other.t.tenantId)).toEqual([]);
  });

  it('the eleventh of an address in an hour: 429, when to try again, and every word kept', async () => {
    const site = await newSite();
    const who = at(site, newApp(), newIp());
    for (let i = 0; i < 10; i++) expect((await send(who)).text).toContain(THANKS);
    const typed = { ...WORDS, email: 'alva@visitor.example.test' };
    const page = await send(who, undefined, typed);
    expect([page.status, page.headers.get('retry-after')]).toEqual([429, '3600']);
    expect(page.headers.get('x-door')).toBe('too_many');
    expect(page.text).toContain('Försök igen om en timme.');
    expect(page.forms[0]?.fields).toMatchObject(typed);
    const stored = await reportsOf(site.t.tenantId);
    expect(stored).toHaveLength(10);
    // Somebody else gets through, and only the first report of an address is a new sender's.
    expect((await send(at(site))).text).toContain(THANKS);
    const all = await reportsOf(site.t.tenantId);
    expect(all.map(({ new_sender }) => new_sender)).toEqual([
      ...[true, ...Array(9).fill(false)],
      true,
    ]);
  });

  it('the door is closed: 503, nothing is stored, and the words are still there', async () => {
    const site = await newSite();
    const who = at(site);
    const form = await who.open('/_s/report?lang=sv');
    vi.stubEnv('SITES_SIGNING_KEY', '');
    const page = await who.press(form, WORDS);
    expect([page.status, page.headers.get('retry-after')]).toEqual([503, '300']);
    expect(page.headers.has('x-door')).toBe(false);
    expect(page.text).toContain('kunde inte tas emot just nu');
    expect(page.forms[0]?.fields).toMatchObject(WORDS);
  });
});

describe('when something is away', () => {
  it('the counters do not answer: 503 with the words, and the same ticket sends it later', async () => {
    const site = await newSite();
    const down = { now: false };
    const count = async (...given: Parameters<NonNullable<Counting>>) => {
      if (down.now) throw new DoorUnavailable('a test');
      const { allowed, count: n, retryAfter } = await countDoor(given[0], given[1]);
      return { allowed, count: n, retryAfter, left: 60, ends: Date.now() + 60_000 };
    };
    type Counting = Parameters<typeof reportRoutes>[0] extends { count?: infer C } | undefined
      ? C
      : never;
    const who = at(site, newApp({ count }));
    const question = await who.press(await who.open('/_s/report?lang=sv'), WORDS);
    down.now = true;
    const page = await who.press(question);
    expect(page.status).toBe(503);
    expect(page.forms[0]?.fields).toMatchObject({
      ...WORDS,
      _ticket: question.forms[0]?.fields._ticket,
    });
    expect(await reportsOf(site.t.tenantId)).toEqual([]);
    down.now = false;
    expect((await who.press(page)).text).toContain(THANKS);
    expect(await reportsOf(site.t.tenantId)).toHaveLength(1);
  });

  it('the answer of the table is lost after it stored: pressed again it is one report', async () => {
    const site = await newSite();
    const who = at(site);
    const question = await who.press(await who.open('/_s/report?lang=sv'), WORDS);
    db.put = async () => {
      db.put = null;
      const { platformApi } = await import('@erp/db');
      // What was asked for is done, and then the line breaks.
      await platformApi().site_report_put(site.t.tenantId, site.siteId, {
        id: newId(),
        commandId: commandOf(question),
        versionId: site.versionId,
        private: false,
        page: 'home',
        reason: 'fraud',
        text: WORDS.text,
        email: null,
        suspect: false,
        newSender: true,
      });
      throw Object.assign(new Error('terminating connection'), { code: '57P01' });
    };
    const page = await who.press(question);
    expect(page.status).toBe(503);
    const repeat = await who.press(page);
    expect(repeat.text).toContain('den räknas bara en gång');
    expect((await who.press(repeat)).text).toContain(THANKS);
    expect(await reportsOf(site.t.tenantId)).toHaveLength(1);
  });

  it('any other error is a 500 that names no word of the report', async () => {
    const site = await newSite();
    const reported: unknown[] = [];
    const app = createSiteApp({
      routes: reportRoutes({ now: later }),
      assets: madeAssets(),
      now: stillClock().now,
      reportError: (error) => void reported.push(error),
    });
    db.put = async () => {
      throw Object.assign(new Error(`Failing row contains (${WORDS.text})`), {
        code: '23514',
        detail: WORDS.text,
      });
    };
    const page = await send(at(site, app));
    expect([page.status, page.html]).toEqual([500, '500']);
    expect(String(reported[0])).toBe('Error: sites: a report was not stored (23514)');
    expect(reported).toHaveLength(1);
  });
});

/** The `command` of the ticket in a page. */
function commandOf(page: SeenPage): string {
  const [, payload = ''] = (page.forms[0]?.fields._ticket ?? '').split('.');
  return (JSON.parse(Buffer.from(payload, 'base64url').toString()) as string[])[2] ?? '';
}

describe('the cap of a site', () => {
  it('the 201st report of an hour is never "sent", from any address; another site takes its own', async () => {
    const [site, other] = [await newSite(), await newSite()];
    const key = (one: Online) => `report-stored:${one.t.tenantId}:${one.siteId}`;
    for (let i = 0; i < REPORTS_PER_HOUR.max - 1; i += 50) {
      const batch = Math.min(50, REPORTS_PER_HOUR.max - 1 - i);
      await Promise.all(
        Array.from({ length: batch }, () => countDoor(key(site), REPORTS_PER_HOUR)),
      );
    }
    expect((await send(at(site))).text).toContain(THANKS);
    const page = await send(at(site));
    expect(page.status).toBe(429);
    expect(page.text).not.toContain(THANKS);
    expect(page.text).toContain('togs inte emot');
    expect(page.forms[0]?.fields).toMatchObject(WORDS);
    expect(await reportsOf(site.t.tenantId)).toHaveLength(1);
    expect((await send(at(other))).text).toContain(THANKS);
  });
});

describe('a sending of a script', () => {
  it('gets the answers of the door, and plain ones of ours', async () => {
    const site = await newSite();
    const app = newApp();
    const json = { headers: { accept: 'application/json' } };
    const who = at(site, app);
    const form = await who.open('/_s/report?lang=sv');
    const question = await who.press(form, WORDS, json);
    expect(question.headers.get('x-door')).toBe('confirm');
    const { ticket } = JSON.parse(question.html) as { ticket: string };
    const wrong = await who.press(form, { ...WORDS, text: '' }, json);
    expect([wrong.status, JSON.parse(wrong.html)]).toEqual([
      422,
      { code: 'invalid', fields: ['text'] },
    ]);
    const sent = await who.press(form, { ...WORDS, _ticket: ticket }, json);
    expect([sent.status, JSON.parse(sent.html)]).toEqual([200, { sent: true }]);
    vi.stubEnv('SITES_SIGNING_KEY', '');
    expect((await who.press(form, WORDS, json)).headers.get('x-door')).toBe('door_closed');
  });
});

describe('which site and which version answers', () => {
  /** A site in this state with one version, never online. */
  async function notOnline(status: 'new' | 'paused') {
    const t = await newTenant();
    const siteId = newId();
    await tenantSql(t, 'client', [siteStatement(t.tenantId, siteId)]);
    const { versionId } = await putVersion(t, siteId, example('craftsman'), { yes: false });
    await setStatus(t, siteId, status);
    const host = await nameSite(t.tenantId, siteId, freeName());
    return { t, siteId, versionId, host };
  }
  const by = (versionId: string) => `/_s/report?lang=sv&version=${versionId}`;

  it.each(['new', 'paused'] as const)(
    'a %s one only for a version with a private link, which is never named',
    async (status) => {
      const site = await notOnline(status);
      const who = at(site);
      isPlain404(await who.open('/_s/report?lang=sv'));
      isPlain404(await who.open(by(site.versionId)));
      const token = await linkTo(site.t, site.versionId);
      const shown = await who.open(`${PREVIEW_PATH}${token}`);
      const [address = ''] = shown.links.filter((href) => href.startsWith('/_s/report'));
      const form = await who.open(address);
      expect([form.status, form.forms[0]?.fields._page]).toEqual([200, 'home']);
      const question = await who.press(form, WORDS);
      const thanks = await who.press(question);
      expect(thanks.text).toContain(THANKS);
      for (const page of [form, question, thanks]) {
        expect(page.html).not.toContain(token);
        // Nothing leads to a page that is not there.
        expect(page.links).toEqual([]);
        expect(page.html).not.toContain('/_s/style/');
      }
      const stored = await reportsOf(site.t.tenantId);
      expect(stored).toMatchObject([{ private: true, version_id: site.versionId, page: 'home' }]);
      expect(JSON.stringify(stored)).not.toContain(token);
      // Without the version nothing answers still, also to a whole sending.
      const bare = {
        ...question,
        forms: [{ fields: form.forms[0]?.fields ?? {}, action: '/_s/report?lang=sv' }],
      };
      isPlain404(await who.press(bare, WORDS));
    },
  );

  it('a live one from its private link too, and `private` says so', async () => {
    const site = await newSite();
    const draft = example('craftsman');
    draft.name = 'A draft';
    const { versionId } = await putVersion(site.t, site.siteId, draft, { number: 2, yes: false });
    const who = at(site);
    isPlain404(await who.open(by(versionId)));
    await linkTo(site.t, versionId);
    expect((await send(who, by(versionId))).text).toContain(THANKS);
    expect((await send(who)).text).toContain(THANKS);
    expect(await reportsOf(site.t.tenantId)).toMatchObject([
      { private: true, version_id: versionId },
      { private: false, version_id: site.versionId },
    ]);
    // The draft is no place of the public form.
    const form = await who.open('/_s/report?lang=sv');
    isPlain404(await who.press(form, { ...WORDS, _version: versionId }));
  });

  it('a link that has run out, before the page or between page and sending: the plain 404', async () => {
    const site = await notOnline('paused');
    await linkTo(site.t, site.versionId);
    const who = at(site);
    const form = await who.open(by(site.versionId));
    const question = await who.press(form, WORDS);
    await tenantSql(site.t, 'migrator', [
      [
        `update tenant.site_previews set expires_at = now() - interval '1 second' where tenant_id = $1::uuid`,
        [site.t.tenantId],
      ],
    ]);
    isPlain404(await who.press(question));
    isPlain404(await who.press(form, WORDS));
    isPlain404(await who.open(by(site.versionId)));
    expect(await reportsOf(site.t.tenantId)).toEqual([]);
  });

  it('a version of another site, of another company, or none: the plain 404', async () => {
    const [site, other] = [await newSite(), await newSite()];
    await linkTo(other.t, other.versionId);
    const sibling = await onlineSite(example('consultancy'), { t: site.t });
    await linkTo(site.t, sibling.versionId);
    const who = at(site);
    for (const version of [other.versionId, sibling.versionId, newId(), 'x', '']) {
      isPlain404(await who.open(by(version)));
    }
  });

  it('a stopped one never, with and without a version, also stopped between page and sending', async () => {
    const site = await newSite();
    await linkTo(site.t, site.versionId);
    // One app, whose gate still remembers that the site was live.
    const who = at(site);
    const open = [await who.open('/_s/report?lang=sv'), await who.open(by(site.versionId))];
    const asked = [
      await who.press(open[0] as SeenPage, WORDS),
      await who.press(open[1] as SeenPage, WORDS),
    ];
    await setStatus(site.t, site.siteId, 'stopped');
    for (const page of [...open, ...asked]) isPlain404(await who.press(page, WORDS));
    for (const fresh of [who, at(site)]) {
      isPlain404(await fresh.open('/_s/report?lang=sv'));
      isPlain404(await fresh.open(by(site.versionId)));
    }
    expect(await reportsOf(site.t.tenantId)).toEqual([]);
  });

  it('a flood of requests does not tell a site that is not online from none', async () => {
    const [paused, live] = [await notOnline('paused'), await newSite()];
    // A clock that stands still: the minute of the limit does not end within the case.
    const app = newApp({}, stillClock().now);
    const ip = newIp();
    const said = async (host: string, address: string, init: RequestInit = {}) => {
      const answer = await ask(app, `https://${host}${address}`, {
        ...init,
        headers: { 'x-forwarded-for': ip, ...init.headers },
      });
      return [answer.status, await answer.text(), Object.fromEntries(answer.headers)];
    };
    const form = (): RequestInit => ({
      method: 'POST',
      headers: { origin: `https://${paused.host}` },
      body: new URLSearchParams(WORDS),
    });
    const unknown = await said(freeName(), '/_s/report?lang=sv');
    expect(unknown.slice(0, 2)).toEqual([404, '404']);
    // More than the 60 a minute of the route: the answer never becomes another one.
    for (let n = 0; n < 62; n += 1) {
      expect(await said(paused.host, '/_s/report?lang=sv'), `GET ${n}`).toEqual(unknown);
      expect(await said(paused.host, by(newId())), `GET ${n} of a version`).toEqual(unknown);
      expect(await said(paused.host, '/_s/report?lang=sv', form()), `POST ${n}`).toEqual(unknown);
    }
    // A site that answers still counts: the limit itself is not gone.
    const statuses: number[] = [];
    for (let n = 0; n < 61; n += 1) {
      statuses.push((await said(live.host, '/_s/report?lang=sv'))[0] as number);
    }
    expect([statuses.slice(0, 60).every((status) => status === 200), statuses[60]]).toEqual([
      true,
      429,
    ]);
    const posted: number[] = [];
    for (let n = 0; n < 61; n += 1) {
      const init = { ...form(), headers: { origin: 'https://elsewhere.example.test' } };
      posted.push((await said(live.host, '/_s/report?lang=sv', init))[0] as number);
    }
    expect([posted.slice(0, 60).every((status) => status === 403), posted[60]]).toEqual([
      true,
      429,
    ]);
  });

  it('a body that never ends is not waited for where no site answers', async () => {
    const paused = await notOnline('paused');
    await linkTo(paused.t, paused.versionId);
    const sending = (address: string) => {
      let stop = (): void => {};
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('reason=fraud&text=slow'));
          stop = () => {
            try {
              controller.close();
            } catch {
              // Cancelled by the reader already.
            }
          };
        },
      });
      const began = performance.now();
      const answer = ask(newApp({ bodyMs: 1_500 }), `https://${paused.host}${address}`, {
        method: 'POST',
        headers: {
          origin: `https://${paused.host}`,
          'content-type': 'application/x-www-form-urlencoded',
          'x-forwarded-for': newIp(),
        },
        body,
        duplex: 'half',
      } as RequestInit).then(async (got) => ({
        status: got.status,
        text: await got.text(),
        ms: performance.now() - began,
      }));
      return { answer, stop };
    };
    // Without a version that has a link: the plain 404 at once, as a host without a site gives it.
    for (const address of ['/_s/report?lang=sv', by(newId())]) {
      const { answer, stop } = sending(address);
      const got = await answer;
      stop();
      expect([got.status, got.text], address).toEqual([404, '404']);
      expect(got.ms, address).toBeLessThan(1_000);
    }
    // With one, the door waits as long as it waits for anybody, and then refuses.
    const { answer, stop } = sending(by(paused.versionId));
    const got = await answer;
    stop();
    expect(got.status).toBe(400);
    expect(got.ms).toBeGreaterThanOrEqual(1_400);
  });

  it('every refusal is byte for byte the same, whatever the reason', async () => {
    const [live, paused] = [await newSite(), await notOnline('paused')];
    const said = async (host: string, address: string) => {
      const answer = await ask(newApp(), `https://${host}${address}`);
      return [answer.status, await answer.text(), Object.fromEntries(answer.headers)];
    };
    const unknown = await said(live.host, '/_s/nothing');
    for (const [host, address] of [
      [paused.host, '/_s/report'],
      [paused.host, by(paused.versionId)],
      [live.host, by(newId())],
      [freeName(), '/_s/report'],
    ] as const) {
      expect(await said(host, address), address).toEqual(unknown);
    }
  });
});

describe('nothing of it stands anywhere else', () => {
  /** The tables with a row that holds `mark`, as `schema.table`; those of a tenant with its own rows. */
  async function tablesWith(marks: readonly string[], tenantId: string): Promise<string[]> {
    const found: string[] = [];
    for (const target of ['platform', 'tenant'] as const) {
      await withConn('admin', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        const tables = await c.query<{ name: string }>(
          `select format('%I.%I', n.nspname, c.relname) as name
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where c.relkind = 'r' and not c.relispartition
              and n.nspname in ('platform', 'auth', 'staff', 'tenant', 'jobs', 'feed', 'hosting')
              and has_table_privilege(c.oid, 'select')
           union all
           select format('%I.%I', n.nspname, c.relname)
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where c.relkind = 'p' and has_table_privilege(c.oid, 'select')`,
        );
        for (const { name } of tables) {
          const [row] = await c.query<{ holds: boolean }>(
            `select exists (select from ${name} x where x::text like any ($1::text[])) as holds`,
            [marks.map((mark) => `%${mark}%`)],
          );
          if (row?.holds) found.push(name);
        }
        await c.query('rollback');
      });
    }
    return [...new Set(found)].sort();
  }

  it('no table but the one, no log line, no error report; the address nowhere', async () => {
    const mark = `mark${newId().replaceAll('-', '')}`;
    const ip = '203.0.113.201';
    const agent = `agent-${mark}`;
    const site = await newSite();
    const token = await linkTo(site.t, site.versionId);
    const lines: unknown[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation((...given) => void lines.push(given)),
    );
    const reported: unknown[] = [];
    const app = createSiteApp({
      routes: [...siteRoutes({ assets: () => madeAssets() }), ...reportRoutes({ now: later })],
      assets: madeAssets(),
      now: stillClock().now,
      reportError: (error) => void reported.push(error),
    });
    const text = `They asked for my code ${mark}`;
    const email = `${mark}@visitor.example.test`;
    const answers: string[] = [];
    try {
      const who = visitor(app, site.host, ip);
      const headers = { 'user-agent': agent };
      await who.open(`${PREVIEW_PATH}${token}`, headers);
      const form = await who.open(`/_s/report?lang=sv&version=${site.versionId}`, headers);
      const question = await who.press(form, { ...WORDS, text, email }, { headers });
      const thanks = await who.press(question, {}, { headers });
      expect(thanks.text).toContain(THANKS);
      for (const page of [form, question, thanks]) {
        answers.push(page.html, JSON.stringify(Object.fromEntries(page.headers)));
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    expect(JSON.stringify([lines, reported.map(String)])).not.toMatch(
      new RegExp(`${mark}|${ip.replaceAll('.', '\\.')}|${token}`),
    );
    expect(answers.join()).not.toContain(token);

    const { tenantId } = site.t;
    expect(await tablesWith([mark], tenantId)).toEqual(['platform.site_reports']);
    expect(await tablesWith([ip, token], tenantId)).toEqual([]);
    const [stored] = await reportsOf(tenantId);
    expect(JSON.stringify(stored)).not.toContain(agent);
    // The company's own log and events know of no report.
    const own = await getTenantDb(tenantId).read((tx) =>
      tx.query<{ topic: string }>('select topic from tenant.outbox where tenant_id = $1::uuid', [
        tenantId,
      ]),
    );
    expect(own.filter(({ topic }) => topic.includes('report'))).toEqual([]);
  });
});

it('reads a page as a browser does', async () => {
  const page = await readPage(
    new Response(
      '<form action="/x"><input type="radio" name="r" value="1" checked><input type="radio" name="r" value="2"><textarea name="t">\n&lt;b&gt;</textarea></form>',
    ),
  );
  expect(page.forms).toEqual([{ action: '/x', fields: { r: '1', t: '\n<b>' } }]);
});
