// The three addresses of the question on visits (step TWS3S05,
// packages/server/src/sites/consent/routes.ts and page.ts; autobuild/SPEC.md Q45.302, Q45.304,
// Q45.314, Q45.318), through the site app: what each answer gives from each country, with and
// without the refusal signal and our script, its cookies letter for letter; what is refused and
// leaves nothing; the door's three rules beside each other; floods; and that no other address of the
// app sets a cookie.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { ANSWER_COOKIE, VISITOR_COOKIE } from '@erp/site';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { routes as appRoutes } from '../../../../../apps/site/server/routes/index.ts';
import { createSiteApp } from '../../../src/sites/app.ts';
import { NEW_VISITORS, REFUSALS, roomForVisitor } from '../../../src/sites/consent/answers.ts';
import { consentRoutes } from '../../../src/sites/consent/routes.ts';
import { tokenHash } from '../../../src/sites/consent/visitors.ts';
import { doorCounters } from '../../../src/sites/door/counters.ts';
import {
  DOOR_RULES,
  type DoorDeps,
  type DoorRule,
  DoorUnavailable,
} from '../../../src/sites/door/index.ts';
import { type DoorKeys, doorKeys } from '../../../src/sites/door/keys.ts';
import { senderOf } from '../../../src/sites/door/sender.ts';
import { registerSites, stopSite } from '../../../src/sites/index.ts';
import { TICKET_LIMIT } from '../../../src/sites/routes.ts';
import { visitRoutes } from '../../../src/sites/visits/route.ts';
import {
  ask,
  example,
  headersOf,
  linkTo,
  madeAssets,
  type Online,
  ownName,
  putVersion,
  SITES,
  ticketFor,
} from '../serve-support.ts';
import { rowsOf, staff } from '../store-support.ts';
import {
  chooseUnpaid,
  nameSite,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
  setStatus,
  tenantSql,
} from '../support.ts';
import {
  Browser,
  consentsAt,
  countsInMemory,
  KEY,
  keepingSite,
  newStand,
  solved,
  ticketIn,
  told,
  tracesAt,
  visitorsAt,
} from './answers-support.ts';
import { addVisitor, chooseDirect, newToken, removeDirectChoices } from './support.ts';

/** `silent`: the databases of the companies give no answer from now on, as `@erp/db` tells it. */
const counted = vi.hoisted(() => ({ tenant: 0, silent: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  return {
    ...original,
    getTenantDb: (...args: Parameters<typeof original.getTenantDb>) => {
      counted.tenant += 1;
      if (counted.silent) throw Object.assign(new Error('silent'), { code: 'NO_ANSWER' });
      return original.getTenantDb(...args);
    },
  };
});

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let site: Online;
/** An own domain of the site. */
let own: string;
const sites: Online[] = [];
const newSite = async (): Promise<Online> => {
  const made = await keepingSite();
  sites.push(made);
  return made;
};
beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  registerSites();
  site = await newSite();
  own = await nameSite(site.t.tenantId, site.siteId, ownName(), 'custom');
});
afterAll(async () => {
  await removeUnpaidChoices();
  await removeDirectChoices();
  await removeSiteNames();
  for (const { t } of sites) await purgeTenant(t.tenantId);
});

const today = () => new Date().toISOString().slice(0, 10).replaceAll('-', '');
const YES = { what: 'all', language: 'en' };
const NO = { what: 'none', language: 'en' };
const UNASKED = { what: 'unasked', language: 'en' };
const END = `${VISITOR_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`;
/** The cookies of an answer, letter for letter. */
const cookiesOf = (what: string, basis: string, token: string | undefined): string[] => {
  const age = what === 'none' ? 34_560_000 : 31_536_000;
  return [
    `${ANSWER_COOKIE}=1.${today()}.${what}.${basis}; Max-Age=${age}; Path=/; Secure; SameSite=Lax`,
    what === 'none'
      ? END
      : `${VISITOR_COOKIE}=${token}; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax`,
  ];
};
/** Everything an answer could leave. */
const all = async (at = site) =>
  [await visitorsAt(at), await consentsAt(at), await tracesAt(at)] as const;

describe('GET /_s/where', () => {
  const where = async (browser: Browser, headers: Record<string, string> = {}) => {
    const response = await browser.get('/_s/where', headers);
    expect(headersOf(response)).toMatchObject({ 'cache-control': 'no-store' });
    expect(response.headers.has('set-cookie')).toBe(false);
    return told(response);
  };

  it('asks, tracks or says nothing, by country, address and signal', async () => {
    const cases: [ConstructorParameters<typeof Browser>[2], string][] = [
      [{ country: 'SE' }, 'ask'],
      [{ country: 'US' }, 'track'],
      [{ country: null }, 'ask'],
      [{ country: 'XX' }, 'ask'],
      [{ country: 'US', host: own }, 'ask'],
      [{ country: 'US', signal: true }, 'nothing'],
      [{ country: 'SE', signal: true }, 'nothing'],
    ];
    const stand = newStand();
    for (const [nature, answer] of cases) {
      const browser = new Browser(stand, site, nature);
      expect(await where(browser), JSON.stringify(nature)).toEqual([200, { do: answer }]);
    }
    // A header of a proxy, and a cookie, which is not read.
    const browser = new Browser(stand, site, { country: 'US' });
    expect(await where(browser, { 'cf-ray': '1' })).toEqual([200, { do: 'ask' }]);
    const cookie = `${ANSWER_COOKIE}=1.${today()}.none.no; ${VISITOR_COOKIE}=${newToken()}`;
    expect(await where(browser, { cookie })).toEqual([200, { do: 'track' }]);
  });

  it('asks no database of the company, and an address has a limit', async () => {
    const browser = new Browser(newStand(), site, { country: 'US' });
    await browser.get('/_s/where');
    const before = counted.tenant;
    for (let n = 1; n < TICKET_LIMIT.max; n += 1) {
      expect((await browser.get('/_s/where')).status).toBe(200);
    }
    expect((await browser.get('/_s/where')).status).toBe(429);
    expect(counted.tenant).toBe(before);
  });
});

describe('POST /_s/c', () => {
  type Want = { what: string; basis: string; stored: string } | 'ask';
  const answers: [string, Record<string, string>][] = [
    ['all', { what: 'all' }],
    ['none', { what: 'none' }],
    ['chosen, both', { what: 'chosen', stats: '1', ads: '1' }],
    ['chosen, statistics', { what: 'chosen', stats: '1' }],
    ['chosen, advertising alone', { what: 'chosen', ads: '1' }],
    ['chosen, nothing', { what: 'chosen' }],
    ['unasked', { what: 'unasked' }],
  ];
  const wanted = (name: string, free: boolean, signal: boolean): Want => {
    if (name === 'unasked') {
      if (signal) return { what: 'none', basis: 'no', stored: 'signal' };
      return free ? { what: 'all', basis: 'unasked', stored: 'not_asked' } : 'ask';
    }
    if (['none', 'chosen, advertising alone', 'chosen, nothing'].includes(name)) {
      return { what: 'none', basis: 'no', stored: signal ? 'signal' : 'no' };
    }
    const what = name === 'chosen, statistics' ? 'stats' : 'all';
    return signal
      ? { what, basis: 'over', stored: 'yes_over_signal' }
      : { what, basis: 'yes', stored: 'yes' };
  };
  const places = [
    ['a country that asks', { country: 'SE' }, 'SE'],
    ['one that does not', { country: 'US' }, 'US'],
    ['an unknown one', { country: null }, null],
    ['an own domain', { country: 'US', own: true }, null],
  ] as const;

  describe.each(places)('from %s', (_name, { country, ...rest }, stored) => {
    const free = country === 'US' && !('own' in rest);
    it.each(answers)('%s, with and without signal and script', async (name, fields) => {
      for (const signal of [false, true]) {
        for (const script of name === 'unasked' ? [true] : [true, false]) {
          const host = 'own' in rest ? own : site.host;
          const browser = new Browser(newStand(), site, { country, signal, script, host });
          const before = await all();
          const words = { ...fields, language: 'sv', from: '/?gclid=1' };
          const response = await (script ? browser.send(words) : browser.press(words));
          const want = wanted(name, free, signal);
          const label = `${name} signal=${signal} script=${script}`;
          expect(response.headers.get('cache-control'), label).toBe('no-store');
          if (want === 'ask') {
            expect(await told(response), label).toEqual([409, { do: 'ask' }]);
            expect(response.headers.has('set-cookie'), label).toBe(false);
            expect(await all(), label).toEqual(before);
            continue;
          }
          const yes = want.what !== 'none';
          if (script) {
            expect(await told(response), label).toEqual([200, { do: yes ? 'track' : 'quiet' }]);
          } else {
            expect([response.status, response.headers.get('location')], label).toEqual([
              303,
              '/_s/c?language=sv&said=saved',
            ]);
          }
          expect(response.headers.getSetCookie(), label).toEqual(
            cookiesOf(want.what, want.basis, browser.token),
          );
          const visitors = await visitorsAt(site);
          const consent = (await consentsAt(site)).at(-1);
          expect(visitors.length, label).toBe(before[0].length + (yes ? 1 : 0));
          const row = visitors.find((one) => one.token_hash === tokenHash(browser.token ?? ''));
          if (yes) {
            expect(row, label).toMatchObject({
              basis: want.stored,
              scripted: script,
              marketing: want.what === 'all',
              landing: want.what === 'all' ? '/?gclid=1' : '/',
              country: stored,
            });
          }
          expect(consent, label).toMatchObject({
            visitor_id: row?.id ?? null,
            basis: want.stored,
            statistics: yes,
            marketing: want.what === 'all',
            language: 'sv',
            country: stored,
          });
        }
      }
    });
  });

  it('a signal only the script saw marks a yes by hand, and changes nothing else', async () => {
    const cases: [Record<string, string>, [string, string, string]][] = [
      [{ what: 'all' }, ['all', 'over', 'yes_over_signal']],
      [{ what: 'chosen', stats: '1' }, ['stats', 'over', 'yes_over_signal']],
      // No refusal becomes anything else, nor does it say what the browser did not.
      [{ what: 'none' }, ['none', 'no', 'no']],
      [{ what: 'chosen', ads: '1' }, ['none', 'no', 'no']],
      [{ what: 'chosen' }, ['none', 'no', 'no']],
      [{ what: 'unasked' }, ['all', 'unasked', 'not_asked']],
    ];
    for (const [fields, [what, basis, stored]] of cases) {
      const label = JSON.stringify(fields);
      const browser = new Browser(newStand(), site, { country: 'US' });
      const before = await all();
      const response = await browser.send({ ...fields, signal: '1' });
      const yes = what !== 'none';
      expect(await told(response), label).toEqual([200, { do: yes ? 'track' : 'quiet' }]);
      expect(response.headers.getSetCookie(), label).toEqual(cookiesOf(what, basis, browser.token));
      expect((await visitorsAt(site)).length, label).toBe(before[0].length + (yes ? 1 : 0));
      expect((await consentsAt(site)).at(-1), label).toMatchObject({
        basis: stored,
        statistics: yes,
      });
    }
    // Any other value says nothing.
    for (const signal of ['', '0', 'true']) {
      const browser = new Browser(newStand(), site);
      await browser.send({ what: 'all', signal });
      expect((await consentsAt(site)).at(-1)?.basis, signal).toBe('yes');
    }
  });

  it('on an own domain that reaches us directly nobody is asked either', async () => {
    const other = await newSite();
    const host = await nameSite(other.t.tenantId, other.siteId, ownName(), 'custom');
    await chooseDirect(other.t.tenantId, true);
    const browser = new Browser(newStand(), other, { country: 'US', host });
    expect(await told(await browser.send(UNASKED))).toEqual([200, { do: 'track' }]);
    expect(await visitorsAt(other)).toMatchObject([{ basis: 'not_asked', country: 'US' }]);
  });

  it('a language the document does not list is its first one, everywhere', async () => {
    const browser = new Browser(newStand(), site, { script: false });
    const response = await browser.press({ ...YES, language: 'xx"><script>' });
    expect(response.headers.get('location')).toBe('/_s/c?said=saved');
    expect((await consentsAt(site)).at(-1)?.language).toBe('en');
  });

  it('a wrong answer, or one of another rule, is 400 and leaves nothing', async () => {
    const before = await all();
    const bad: [Record<string, string>, string][] = [
      [{}, 'consent'],
      [{ what: '' }, 'consent'],
      [{ what: 'ALL' }, 'consent'],
      [{ what: 'yes' }, 'consent'],
      [{ what: 'track' }, 'consent'],
    ];
    for (const script of [true, false]) {
      const browser = new Browser(newStand(), site, { script, country: 'US' });
      for (const [fields, rule] of bad) {
        const response = await browser.deliver(
          browser.request(fields, { ticket: browser.ticket(rule) }),
        );
        expect(response.status, JSON.stringify(fields)).toBe(400);
        if (script) expect(await response.json()).toEqual({ code: 'bad_request' });
        else expect(await response.text()).toContain('Your answer could not be saved');
        expect(response.headers.has('set-cookie')).toBe(false);
      }
    }
    // `unasked` at the address of a person, and a person's answers at the address of `unasked`.
    const browser = new Browser(newStand(), site, { country: 'US' });
    const send = (path: string, what: string, rule: string) => {
      const sent = browser.request({ what: 'all' }, { ticket: browser.ticket(rule) });
      return sent.text().then((body) =>
        browser.app.fetch(
          new Request(`https://${site.host}${path}`, {
            method: 'POST',
            headers: sent.headers,
            body: body.replace('what=all', `what=${what}`),
          }),
        ),
      );
    };
    expect((await send('/_s/c', 'unasked', 'consent')).status).toBe(400);
    for (const what of ['all', 'none', 'chosen']) {
      expect((await send('/_s/c?for=unasked', what, 'unasked')).status, what).toBe(400);
    }
    // Two values are none.
    expect((await send('/_s/c', 'all&what=none', 'consent')).status).toBe(400);
    expect(await all()).toEqual(before);
    expect((await send('/_s/c', 'all', 'consent')).status).toBe(200);
  });

  it('a yes belongs to a page of a version visitors may see; a refusal is not asked', async () => {
    const at = await newSite();
    /** A page the site has in another version alone. */
    const PAGE = 'about';
    const doc = example('craftsman');
    const agreed = await putVersion(at.t, at.siteId, doc, { number: 2, live: false });
    const draft = await putVersion(
      at.t,
      at.siteId,
      { ...doc, name: 'Draft' },
      {
        number: 3,
        yes: false,
      },
    );
    const elsewhere = { versionId: site.versionId };
    const wrong = [
      { versionId: draft.versionId },
      elsewhere,
      { pageKey: PAGE },
      { pageKey: 'nowhere' },
      { sectionId: 'form' },
    ];
    for (const country of ['US', 'SE']) {
      const before = await all(at);
      for (const place of wrong) {
        for (const fields of country === 'US' ? [YES, UNASKED] : [YES]) {
          const browser = new Browser(newStand(), at, { country });
          const response = await browser.send(fields, { place });
          expect(await told(response), JSON.stringify(place)).toEqual([
            400,
            { code: 'bad_request' },
          ]);
          expect(response.headers.has('set-cookie')).toBe(false);
        }
      }
      expect(await all(at)).toEqual(before);
    }
    // That page stands in the other version, to which a person said yes.
    const place = { versionId: agreed.versionId, pageKey: PAGE };
    const browser = new Browser(newStand(), at);
    expect(await told(await browser.send(YES, { place }))).toEqual([200, { do: 'track' }]);
    for (const place of wrong) {
      const refuser = new Browser(newStand(), at);
      expect(await told(await refuser.send(NO, { place }))).toEqual([200, { do: 'quiet' }]);
    }
  });

  it('a refusal in this browser is not overturned by “not asked”', async () => {
    const browser = new Browser(newStand(), site, { country: 'US' });
    await browser.send(NO);
    const before = await all();
    const response = await browser.send(UNASKED);
    expect(await told(response)).toEqual([200, { do: 'quiet' }]);
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(await all()).toEqual(before);
    expect(browser.answer).toMatch(/none\.no$/);
  });
});

describe('somebody who has a visitor', () => {
  it('answers anew as the same visitor, also where the signal or the place hides him or her', async () => {
    const cases = [
      [{ country: 'SE' }, 'yes', 'yes'],
      // `standingOf` says "ask" and "none" here: no second visitor may come of it.
      [{ country: 'SE' }, 'not_asked', 'yes'],
      [{ country: 'US', signal: true }, 'yes', 'yes_over_signal'],
    ] as const;
    for (const [nature, basis, after] of cases) {
      const { id, token } = await addVisitor(site.t, site.siteId, { basis, marketing: false });
      const before = (await visitorsAt(site)).length;
      const browser = new Browser(newStand(), site, nature);
      browser.cookies.set(VISITOR_COOKIE, token);
      const response = await browser.send(YES);
      expect(await told(response)).toEqual([200, { do: 'track' }]);
      // The visitor's cookie stays as it is: it is not prolonged.
      const [first] = cookiesOf('all', after === 'yes' ? 'yes' : 'over', token);
      expect(response.headers.getSetCookie()).toEqual([first]);
      const rows = await visitorsAt(site);
      expect(rows.length).toBe(before);
      expect(rows.find((row) => row.id === id)).toMatchObject({ basis: after, marketing: true });
      expect((await consentsAt(site)).at(-1)?.visitor_id).toBe(id);
    }
  });

  it('and refuses is taken back, with the same cookies as any refusal', async () => {
    for (const script of [true, false]) {
      for (const [fields, signal] of [
        [NO, false],
        [{ what: 'chosen' }, false],
        [NO, true],
        [UNASKED, true],
      ] as const) {
        if (!script && fields === UNASKED) continue;
        const { id, token } = await addVisitor(site.t, site.siteId);
        const browser = new Browser(newStand(), site, { script, signal });
        browser.cookies.set(VISITOR_COOKIE, token);
        const response = await (script ? browser.send(fields) : browser.press(fields));
        expect(response.status).toBe(script ? 200 : 303);
        expect(response.headers.getSetCookie()).toEqual(cookiesOf('none', 'no', undefined));
        expect((await visitorsAt(site)).map((row) => row.id)).not.toContain(id);
        expect((await consentsAt(site)).at(-1)).toMatchObject({
          visitor_id: id,
          basis: signal ? 'signal' : 'no',
          statistics: false,
          marketing: false,
        });
      }
    }
  });

  it('whose row is gone gets the refusal, whatever is sent, and the cookie ends', async () => {
    for (const fields of [YES, NO, UNASKED]) {
      const browser = new Browser(newStand(), site, { country: 'US' });
      browser.cookies.set(VISITOR_COOKIE, newToken());
      const before = await visitorsAt(site);
      const response = await browser.send(fields);
      expect(await told(response)).toEqual([200, { do: 'quiet' }]);
      expect(response.headers.getSetCookie()).toEqual(cookiesOf('none', 'no', undefined));
      expect(await visitorsAt(site)).toEqual(before);
    }
    // A cookie that is none of ours is no visitor: the yes counts.
    const browser = new Browser(newStand(), site);
    browser.cookies.set(VISITOR_COOKIE, 'forged');
    const ticket = browser.ticket('consent');
    const response = await browser.deliver(browser.request(YES, { ticket }));
    expect(await told(response)).toEqual([200, { do: 'track' }]);
  });
});

describe('what the site takes', () => {
  /** Each way a site takes no new visits; what the gate kept of before is gone after 21 s. */
  const closed: [string, (at: Online) => Promise<unknown>][] = [
    ['the feature off', (at) => setFeatures(at.t.tenantId, { 'sites.tracking': false })],
    [
      'the mode `pages`',
      async (at) => {
        await chooseUnpaid(at.t.tenantId, 'keep');
        await setOverdue(at.t.tenantId, 31);
      },
    ],
  ];
  it.each(closed)('%s: a refusal alone, and `where` says nothing', async (_name, close) => {
    const at = await newSite();
    await close(at);
    const stand = newStand();
    stand.clock.ahead = 60_000;
    const free = new Browser(stand, at, { country: 'US' });
    expect(await told(await free.get('/_s/where'))).toEqual([200, { do: 'nothing' }]);
    const before = await all(at);
    for (const fields of [YES, { what: 'chosen', stats: '1' }, UNASKED]) {
      const response = await free.send(fields);
      expect(await told(response)).toEqual([403, { code: 'site_presentation_only' }]);
      expect(response.headers.has('set-cookie')).toBe(false);
    }
    const person = new Browser(stand, at, { script: false });
    const page = await person.press(YES);
    expect([page.status, page.headers.has('set-cookie')]).toEqual([403, false]);
    expect(await page.text()).toContain('takes nothing new at the moment');
    expect(await all(at)).toEqual(before);
    const refused = await person.press(NO);
    expect([refused.status, person.answer]).toEqual([303, `1.${today()}.none.no`]);
    const html = await (await person.get('/_s/c')).text();
    expect(html).toContain('You have refused');
    expect(html).not.toContain('value="all"');
  });

  it('a presentation as an open site; where it cannot be seen all three are the plain 404', async () => {
    const at = await newSite();
    await setOverdue(at.t.tenantId, 15);
    const stand = newStand();
    const browser = new Browser(stand, at);
    expect(await told(await browser.send(YES))).toEqual([200, { do: 'track' }]);
    await setStatus(at.t, at.siteId, 'paused');
    stand.clock.ahead = 60_000;
    for (const answer of [
      await browser.get('/_s/c'),
      await browser.get('/_s/where'),
      await browser.send(NO),
    ]) {
      expect([answer.status, await answer.text()]).toEqual([404, '404']);
    }
  });

  it('held for staff while it is online, as before; stopped by staff, the plain 404 and nothing new', async () => {
    const at = await newSite();
    const { tenantId } = at.t;
    const { clock, deps } = newStand();
    const assets = madeAssets();
    const app = createSiteApp({
      routes: [
        ...consentRoutes({ assets: () => assets, door: deps }),
        ...visitRoutes({ now: deps.now }),
      ],
      assets,
      now: deps.now,
    });
    const known = async () => {
      const { token } = await addVisitor(at.t, at.siteId);
      const browser = new Browser({ app, clock, deps }, at);
      browser.cookies.set(VISITOR_COOKIE, token);
      return browser;
    };
    const view = (browser: Browser) =>
      ask(app, `https://${at.host}/_s/v`, {
        method: 'POST',
        headers: {
          ...browser.headers(),
          'content-type': 'application/x-www-form-urlencoded',
          origin: `https://${at.host}`,
        },
        body: String(new URLSearchParams({ v: at.versionId, p: 'home', e: 'view' })),
      });
    const views = () =>
      rowsOf(at.t, 'select id from tenant.site_beacons where tenant_id = $1::uuid', [tenantId]);

    await tenantSql(at.t, 'client', [
      [
        `insert into tenant.site_flags (tenant_id, id, site_id, version_id, codes, source)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, array['fake_bank_0000000a'], 'nightly')`,
        [tenantId, newId(), at.siteId, at.versionId],
      ],
    ]);
    const first = await known();
    expect((await view(first)).status).toBe(204);
    expect(await views()).toHaveLength(1);
    expect(await told(await new Browser(first.stand, at).send(YES))).toEqual([
      200,
      { do: 'track' },
    ]);
    expect(await told(await first.send(NO))).toEqual([200, { do: 'quiet' }]);
    expect(first.token).toBeUndefined();
    expect(await views()).toEqual([]);

    const second = await known();
    await stopSite(getTenantDb(tenantId, 'admin'), staff(), { siteId: at.siteId, code: 'fraud' });
    clock.ahead = 60_000;
    const before = await all(at);
    for (const answer of [
      await second.get('/_s/c'),
      await second.get('/_s/where'),
      await second.send(YES),
      await second.send(NO),
      await view(second),
    ]) {
      expect([answer.status, await answer.text()]).toEqual([404, '404']);
      expect(answer.headers.has('set-cookie')).toBe(false);
    }
    expect(await views()).toEqual([]);
    expect(await all(at)).toEqual(before);
  });
});

describe('the door', () => {
  it('closed, slow or full: nothing is stored, no cookie, and each is told what it needs', async () => {
    const at = await newSite();
    const before = await all(at);
    const away: DoorDeps = {
      count: () => Promise.reject(new DoorUnavailable('no answer in time')),
    };
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const closed = { env: {} as NodeJS.ProcessEnv };
      const cases: [string, DoorDeps, number, string | null][] = [
        ['closed', closed, 403, 'door_closed'],
        ['slow', away, 503, null],
      ];
      for (const [name, deps, status, code] of cases) {
        for (const fields of [YES, NO]) {
          for (const script of [true, false]) {
            // The ticket is a good one, of a door that was open.
            const open = new Browser(newStand(), at);
            const browser = new Browser(newStand(deps), at, { script });
            const response = await browser.deliver(
              browser.request(fields, { ticket: open.ticket('consent') }),
            );
            expect([name, response.status]).toEqual([name, status]);
            expect(response.headers.get('x-door')).toBe(code);
            expect(response.headers.has('set-cookie')).toBe(false);
            if (!script) expect(await response.text()).toContain('could not be saved');
          }
        }
      }
      expect(error.mock.calls.length).toBe(4);
      expect(JSON.stringify(error.mock.calls)).not.toContain(at.t.tenantId);
    } finally {
      error.mockRestore();
    }
    // Too many of one address.
    const counts = countsInMemory();
    counts.weight = 301;
    const browser = new Browser(newStand({ count: counts.count }), at, { script: false });
    const response = await browser.press(YES);
    expect([response.status, response.headers.has('set-cookie')]).toEqual([429, false]);
    // By it `measured` counts what was turned away, of a page too.
    expect(response.headers.get('x-door')).toBe('too_many');
    const html = await response.text();
    expect(html).toContain('could not be saved');
    expect(html).toContain('value="all"');
    expect(await all(at)).toEqual(before);
  });

  it('a database that stays silent: 503, no cookie, and the page says so from the cookies alone', async () => {
    const at = await newSite();
    const { token } = await addVisitor(at.t, at.siteId);
    const before = await all(at);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const cases: [string | null, string | null, string | null][] = [
        ['all.yes', token, 'You allow statistics and advertising'],
        [null, null, 'You have not answered yet'],
        // Nobody can say what holds: no page, rather than a wrong one.
        [null, token, null],
      ];
      for (const script of [true, false]) {
        for (const [answer, held, present] of cases) {
          const browser = new Browser(newStand(), at, { script });
          if (answer !== null) browser.cookies.set(ANSWER_COOKIE, `1.${today()}.${answer}`);
          if (held !== null) browser.cookies.set(VISITOR_COOKIE, held);
          const ticket = browser.ticket(held === null ? 'consent' : 'consent-back');
          expect((await browser.get('/_s/c')).status).toBe(200);
          counted.silent = true;
          const response = await browser.deliver(browser.request(NO, { ticket }));
          counted.silent = false;
          expect([response.status, response.headers.has('set-cookie')]).toEqual([503, false]);
          const html = await response.text();
          if (script || present === null) expect(html).toBe('503');
          else for (const text of ['could not be saved', present]) expect(html).toContain(text);
        }
      }
      expect(error.mock.calls.map(([what]) => what)).toEqual(Array(6).fill('sites.consent_undone'));
    } finally {
      counted.silent = false;
      error.mockRestore();
    }
    expect(await all(at)).toEqual(before);
  });

  it('a page of another site cannot answer for a visitor', async () => {
    const before = await all();
    const browser = new Browser(newStand(), site, { country: 'US' });
    for (const origin of ['https://evil.example.test', 'null']) {
      const response = await browser.send(YES, { headers: { origin } });
      expect([response.status, response.headers.get('x-door')]).toEqual([403, 'refused']);
    }
    expect(await all()).toEqual(before);
  });

  it('a ticket of 0 s is good for `unasked` alone', async () => {
    const free = new Browser(newStand(), site, { country: 'US' });
    expect(await told(await free.send(UNASKED, { age: 0 }))).toEqual([200, { do: 'track' }]);
    const before = await all();
    const first = new Browser(newStand(), site);
    const back = new Browser(newStand(), site);
    back.cookies.set(VISITOR_COOKIE, newToken());
    for (const browser of [first, back]) {
      const response = await browser.send(YES, { age: 0 });
      expect(await response.json()).toMatchObject({ code: 'confirm', repeat: false });
    }
    // And a ticket of `unasked` opens nothing else.
    const ticket = first.ticket('unasked', 5_000);
    const response = await first.deliver(first.request(YES, { ticket }));
    expect(response.headers.get('x-door')).toBe('confirm');
    expect(await all()).toEqual(before);
  });

  it('a `suspect` yes, by script and without: nothing stored, no cookie, and a refusal passes', async () => {
    const at = await newSite();
    const counts = countsInMemory();
    const stand = newStand({ count: counts.count });
    const before = await all(at);
    const person = new Browser(stand, at, { script: false });
    const script = new Browser(stand, at);
    // Above the trust of the site a form without script is suspect; above `perSite` everybody is.
    await person.deliver(person.request(NO, { ticket: person.ticket('consent') }));
    await script.deliver(script.request(NO));
    const trust = [...counts.rows.keys()].filter((key) => /:(trust|passed)-site:/.test(key));
    expect(trust).toHaveLength(2);
    for (const key of trust) counts.rows.set(key, 24_000);
    const clean = await all(at);
    expect(clean).not.toEqual(before);
    const page = await person.press(YES);
    expect([page.status, page.headers.has('set-cookie')]).toEqual([503, false]);
    expect(await page.text()).toContain('could not be saved');
    const quiet = await script.send(YES);
    expect(await told(quiet)).toEqual([200, { do: 'quiet' }]);
    expect(quiet.headers.has('set-cookie')).toBe(false);
    expect(await all(at)).toEqual(clean);
    // It counted for no number of ours.
    expect([...counts.rows.keys()].some((key) => key.startsWith('consent-new:'))).toBe(false);
    expect(await told(await script.send(NO))).toEqual([200, { do: 'quiet' }]);
    expect(script.answer).toMatch(/none\.no$/);
    // Somebody known needs no trust either.
    const { token } = await addVisitor(at.t, at.siteId, { marketing: false });
    const known = new Browser(stand, at);
    known.cookies.set(VISITOR_COOKIE, token);
    expect(await told(await known.send(YES))).toEqual([200, { do: 'track' }]);
  });

  it('the last new visitor of a number is made, the one above it is not; refusals likewise', async () => {
    const at = await newSite();
    const { tenantId } = at.t;
    for (const [fields, key] of [
      [YES, `consent-new:yes:site:${tenantId}:${at.siteId}`],
      [UNASKED, `consent-new:unasked:tenant:${tenantId}`],
    ] as const) {
      const counts = countsInMemory();
      const stand = newStand({ count: counts.count });
      const max = (
        key.includes('tenant:') && !key.includes('site:') ? NEW_VISITORS.tenant : NEW_VISITORS.site
      ).max;
      counts.rows.set(key, max - 1);
      const send = () => new Browser(stand, at, { country: 'US' }).send(fields);
      const before = (await visitorsAt(at)).length;
      expect(await told(await send())).toEqual([200, { do: 'track' }]);
      const above = await send();
      expect(await told(above)).toEqual([200, { do: 'quiet' }]);
      expect(above.headers.has('set-cookie')).toBe(false);
      expect((await visitorsAt(at)).length).toBe(before + 1);
    }
    const counts = countsInMemory();
    counts.rows.set(`consent-no:${tenantId}:${at.siteId}`, REFUSALS.max - 1);
    const stand = newStand({ count: counts.count });
    const before = (await consentsAt(at)).length;
    for (let n = 0; n < 2; n += 1) {
      const response = await new Browser(stand, at).send(NO);
      expect(response.headers.getSetCookie()).toEqual(cookiesOf('none', 'no', undefined));
    }
    expect((await consentsAt(at)).length).toBe(before + 1);
  });

  it('a flood of `unasked` that fills its rule leaves the yes and the withdrawal theirs', async () => {
    const at = await newSite();
    const counts = countsInMemory();
    const stand = newStand({ count: counts.count });
    const free = { country: 'US' };
    await new Browser(stand, at, free).send(UNASKED);
    for (const key of counts.rows.keys()) {
      if (/^door:unasked:.*-site:|^consent-new:unasked:/.test(key)) counts.rows.set(key, 90_000);
    }
    const before = await visitorsAt(at);
    expect(await told(await new Browser(stand, at, free).send(UNASKED))).toEqual([
      200,
      { do: 'quiet' },
    ]);
    expect(await visitorsAt(at)).toEqual(before);
    const person = new Browser(stand, at, free);
    expect(await told(await person.send(YES))).toEqual([200, { do: 'track' }]);
    expect(await told(await person.send(NO))).toEqual([200, { do: 'quiet' }]);
    expect(await visitorsAt(at)).toEqual(before);
  });

  describe('a network that floods with solved sums', () => {
    /**
     * Each sending stands for 300: one address has one, as it has 300 in an hour. `sums`: from which
     * sending on they are sent and solved, the four that bring the mark among them.
     */
    const WEIGHT = 300;
    const lines = [
      {
        name: 'a /56',
        address: (n: number) => `2001:db8:1:${(0x4200 + n).toString(16)}::1`,
        part: 'passed-line',
        most: 1_500,
        sums: 40,
      },
      {
        name: 'a /48',
        address: (n: number) => `2001:db8:2:${(n * 256).toString(16)}::1`,
        part: 'passed-block',
        most: 7_500,
        sums: 64,
      },
    ];
    async function flooded() {
      const at = await newSite();
      const counts = countsInMemory();
      const stand = newStand({ count: counts.count });
      const ref = { tenantId: at.t.tenantId, siteId: at.siteId, host: at.host };
      const rule = DOOR_RULES.find(({ name }) => name === 'consent') as DoorRule;
      const site = `consent-new:yes:site:${ref.tenantId}:${ref.siteId}`;
      return {
        at,
        counts,
        /** Asked last, by the case itself: a count only grows, so it held after each sending before. */
        notFull: () => expect(counts.rows.get(site)).toBeLessThan(NEW_VISITORS.site.max),
        /**
         * Four earlier sendings of the flood, at once: what the door and the numbers of ours count for
         * them, by their own code, without the time of the sums they solved and the visitors they made.
         */
        async before(address: (n: number) => string, from: number) {
          counts.weight = WEIGHT;
          const sending = async (ip: string) => {
            const { now } = stand.deps;
            const dayKey = (doorKeys() as DoorKeys).address(now());
            const passing = { rule, site: ref, sender: senderOf(ip), dayKey, count: counts.count };
            const counters = doorCounters({ ...passing, now });
            await counters.trusted();
            const { entered, inside } = await counters.enter('script');
            expect(entered).toBe(true);
            if (inside) await roomForVisitor(ref, 'yes', ip, stand.deps);
          };
          await Promise.all([0, 1, 2, 3].map((n) => sending(address(from + n))));
        },
        /** Four lines of the network at once. All of them solve a sum, and so does everybody after. */
        async send(address: (n: number) => string, from: number) {
          counts.weight = WEIGHT;
          for (const key of counts.rows.keys()) {
            if (key.includes(':trust-site:')) counts.rows.set(key, 24_000);
          }
          solved.length = 0;
          const all = Array.from({ length: 4 }, (_, n) =>
            new Browser(stand, at, { ip: address(from + n) }).send(YES),
          );
          for (const response of await Promise.all(all)) expect(response.status).toBe(200);
          expect(solved).toHaveLength(4);
        },
        async stranger(nature = {}) {
          counts.weight = 1;
          const browser = new Browser(stand, at, nature);
          expect(await told(await browser.send(YES))).toEqual([200, { do: 'track' }]);
          const rows = await visitorsAt(at);
          expect(rows.map((row) => row.token_hash)).toContain(tokenHash(browser.token ?? ''));
        },
      };
    }

    /** By the name of the line: a flood up to the sending at which the door marks its network. */
    const marked = new Map<string, Awaited<ReturnType<typeof flooded>>>();
    beforeAll(async () => {
      for (const { name, address, part, most, sums } of lines) {
        const flood = await flooded();
        const isMarked = () =>
          [...flood.counts.rows].some(([key, n]) => key.includes(`:${part}:`) && n > most);
        for (let sent = 0; !isMarked(); sent += 4) {
          expect(sent).toBeLessThan(120);
          await (sent < sums ? flood.before : flood.send)(address, sent);
        }
        marked.set(name, flood);
      }
    });

    it.each(lines)(
      '$name, until the door marks it: a stranger still becomes a visitor',
      async ({ name, address }) => {
        const flood = marked.get(name) as Awaited<ReturnType<typeof flooded>>;
        const { notFull, send, stranger } = flood;
        // What comes after the mark, with sums too, changes nothing any more.
        await send(address, 200);
        notFull();
        await Promise.all([stranger(), stranger({ ip: '2001:db8:99::1' })]);
      },
    );

    it('across the end of a window of the door: the numbers of ours hold all the same', async () => {
      const { counts, before, notFull, send, stranger } = await flooded();
      const { address } = lines[1] as (typeof lines)[1];
      // As after a flood in the first one; each of the door's begins anew, ours go on.
      await before(address, 0);
      for (const [key, count] of counts.rows) {
        if (key.startsWith('consent-new:')) counts.rows.set(key, count + 27 * WEIGHT);
        else counts.rows.delete(key);
      }
      for (let sent = 0; sent < 40; sent += 4) {
        await (sent < 36 ? before : send)(address, 100 + sent);
      }
      notFull();
      await stranger();
    });
  });
});

describe('GET /_s/c', () => {
  const show = async (browser: Browser, query = '') => {
    const response = await browser.get(`/_s/c${query}`);
    expect(response.status).toBe(200);
    const headers = headersOf(response);
    expect(headers['cache-control']).toBe('no-store');
    expect(headers['set-cookie']).toBeUndefined();
    expect(headers['vercel-cdn-cache-control']).toBeUndefined();
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    return response.text();
  };
  const browserWith = (answer: string | null, token: string | null, nature = {}) => {
    const browser = new Browser(newStand(), site, { script: false, ...nature });
    if (answer !== null) browser.cookies.set(ANSWER_COOKIE, `1.${today()}.${answer}`);
    if (token !== null) browser.cookies.set(VISITOR_COOKIE, token);
    return browser;
  };

  it('shows what the two cookies and the row say', async () => {
    const all = await addVisitor(site.t, site.siteId);
    const stats = await addVisitor(site.t, site.siteId, { marketing: false });
    const over = await addVisitor(site.t, site.siteId, { basis: 'yes_over_signal' });
    const unasked = await addVisitor(site.t, site.siteId, { basis: 'not_asked' });
    const cases: [string, Browser, string][] = [
      ['nothing', browserWith(null, null), 'You have not answered yet'],
      ['a refusal', browserWith('none.no', null), 'You have refused'],
      ['a yes', browserWith('all.yes', all.token), 'You allow statistics and advertising'],
      ['the row wins', browserWith('all.yes', stats.token), 'You allow statistics, but not'],
      ['a yes without a visitor', browserWith('all.yes', null), 'You have not answered yet'],
      ['a visitor who is gone', browserWith('all.yes', newToken()), 'You have refused'],
      [
        'not asked',
        browserWith('all.unasked', unasked.token, { country: 'US' }),
        'You were not asked',
      ],
      [
        // What was kept elsewhere is still there, so "your visits are not kept" was untrue (TWS3S17).
        'not asked, where the law asks',
        browserWith('all.unasked', unasked.token),
        'You were not asked',
      ],
      ['the signal', browserWith('all.yes', all.token, { signal: true }), 'asks websites not to'],
      [
        'over the signal',
        browserWith('all.over', over.token, { signal: true }),
        'although your browser asks not to be tracked',
      ],
    ];
    for (const [name, browser, text] of cases) expect(await show(browser), name).toContain(text);
  });

  it('speaks the language of the link, and no other than the document’s', async () => {
    const browser = browserWith(null, null);
    expect(await show(browser)).toContain('<html lang="en"');
    const swedish = await show(browser, '?language=sv');
    expect(swedish).toContain('<html lang="sv"');
    expect(swedish).toContain('name="language" value="sv"');
    for (const other of ['xx', 'SV', '"><script>alert(1)</script>', '']) {
      const html = await show(browser, `?language=${encodeURIComponent(other)}`);
      expect(html, other).toContain('<html lang="en"');
      expect(html).not.toContain('alert(1)');
    }
  });

  it('says “saved” only beside an answer of today', async () => {
    const saved = 'Your answer is saved';
    expect(await show(browserWith('none.no', null), '?said=saved')).toContain(saved);
    expect(await show(browserWith(null, null), '?said=saved')).not.toContain(saved);
    expect(await show(browserWith(null, null), '?said=later')).toContain('could not be saved');
    expect(await show(browserWith(null, null), '?said=else')).not.toContain('could not be saved');
  });

  it('has the look of the site, without the sections that are switched off', async () => {
    const html = await show(browserWith(null, null));
    expect(html).toContain(`/_s/style/${site.versionId}-`);
    expect(html).toContain('name="_page" value="home"');
    expect(html).toContain(`name="_version" value="${site.versionId}"`);
    // The link to report the site, as in the footer of its other pages.
    expect(html).toContain('href="/_s/report?lang=en"');
    expect(ticketIn(html)).toBeNull();
  });

  it('without script: the form, the question of the door with the same words, the page', async () => {
    const browser = browserWith(null, null);
    const words = { what: 'chosen', stats: '1', language: 'sv' };
    const asked = await browser.deliver(browser.request(words));
    expect([asked.status, asked.headers.get('cache-control')]).toEqual([200, 'no-store']);
    const html = await asked.text();
    expect(html).toContain('<html lang="sv"');
    for (const field of ['name="what" value="chosen"', 'name="stats" value="1"']) {
      expect(html).toContain(field);
    }
    const response = await browser.press(words);
    const page = await (await browser.get(response.headers.get('location') ?? '')).text();
    expect(page).toContain('Ditt svar är sparat');
    expect(page).toContain('Du tillåter statistik, men inte annonsering');
  });
});

describe('the cookies', () => {
  it('are set by the two `POST`s of the visits and by no other address of the site app', async () => {
    const app = createSiteApp({ routes: appRoutes });
    const token = await linkTo(site.t, site.versionId);
    const paths = {
      '/_s/style/:file': `/_s/style/${site.versionId}-0000000000000000.css`,
      '/_s/style/fonts/:file': '/_s/style/fonts/manrope-wght.woff2',
      '/_s/script/:file': '/_s/script/none.js',
      '/_s/i/:id/:file': `/_s/i/${site.versionId}/480.webp`,
      '/_s/ticket': ticketFor(site.versionId, 'consent'),
      '/_s/preview/:token/*': `/_s/preview/${token}/`,
      '/_s/c': '/_s/c',
      '/_s/report': '/_s/report',
      '/_s/where': '/_s/where',
    };
    const gets = appRoutes.filter(({ method }) => method === 'GET').map(({ path }) => path);
    expect(gets.sort()).toEqual(Object.keys(paths).sort());
    const known = await addVisitor(site.t, site.siteId);
    for (const cookie of [
      '',
      `${ANSWER_COOKIE}=1.${today()}.all.yes; ${VISITOR_COOKIE}=${known.token}`,
      `${ANSWER_COOKIE}=1.${today()}.all.yes; ${VISITOR_COOKIE}=${newToken()}`,
    ]) {
      for (const path of [
        ...Object.values(paths),
        '/',
        '/nowhere',
        '/robots.txt',
        '/sitemap.xml',
      ]) {
        const headers = { cookie, 'x-vercel-ip-country': 'US' };
        const response = await ask(app, `https://${site.host}${path}`, { headers });
        expect(response.status, path).toBeLessThan(500);
        expect(response.headers.has('set-cookie'), path).toBe(false);
      }
    }
    const posts = appRoutes.filter(({ method }) => method === 'POST');
    expect(posts.map(({ path, goesOn, feature }) => [path, goesOn, feature])).toEqual([
      ['/_s/c', true, null],
      ['/_s/report', true, null],
      // Sets one only to end the cookie of a visitor whose row is gone (visits/route.test.ts).
      ['/_s/v', undefined, 'sites.tracking'],
    ]);
  });
});
