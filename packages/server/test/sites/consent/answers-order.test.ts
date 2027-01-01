// The orders in which answers can arrive (step TWS3S05; autobuild/SPEC.md Q45.304): twice, at once,
// late, from two tabs, with Back. Whatever comes, one ticket makes one visitor and one token, a yes
// never comes back after a no took it away, and other words with a used ticket are asked again.
// "Taken back" is the row of the visitor deleted, which is how a withdrawal ends.
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { ANSWER_COOKIE, VISITOR_COOKIE } from '@erp/site';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFUSALS } from '../../../src/sites/consent/answers.ts';
import { tokenHash } from '../../../src/sites/consent/visitors.ts';
import { registerSites } from '../../../src/sites/index.ts';
import { type Online, SITES } from '../serve-support.ts';
import { removeSiteNames } from '../support.ts';
import {
  Browser,
  consentsAt,
  countsInMemory,
  KEY,
  keepingSite,
  newStand,
  type Stand,
  ticketIn,
  told,
  tracesAt,
  visitorsAt,
} from './answers-support.ts';
import { dropVisitor } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let site: Online;
let stand: Stand;
beforeAll(() => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  registerSites();
});
const sites: Online[] = [];
beforeEach(async () => {
  site = await keepingSite();
  sites.push(site);
  stand = newStand();
});
afterAll(async () => {
  await removeSiteNames();
  for (const { t } of sites) await purgeTenant(t.tenantId);
});

const YES = { what: 'all', language: 'en' };
const NO = { what: 'none', language: 'en' };
const counts = async () => [(await visitorsAt(site)).length, (await consentsAt(site)).length];
const names = (response: Response) =>
  response.headers.getSetCookie().map((line) => line.split(';')[0]?.split('=')[0]);
const yesCookie = (response: Response) =>
  response.headers.getSetCookie().some((line) => /\.(yes|over|unasked);/.test(line));
/** The ticket the door gives for a used one. */
const repeatOf = async (response: Response): Promise<string> => {
  const said = (await response.json()) as { code: string; repeat: boolean; ticket: string };
  expect(said).toMatchObject({ code: 'confirm', repeat: true });
  return said.ticket;
};

describe('the same words once more', () => {
  it('twice, at once and later: one visitor, one proof, one token', async () => {
    const browser = new Browser(stand, site);
    const ticket = browser.ticket('consent');
    const request = browser.request(YES, { ticket });
    const answers = await Promise.all(Array.from({ length: 6 }, () => browser.deliver(request)));
    const done = answers.filter((answer) => !answer.headers.has('x-door'));
    expect(done).toHaveLength(1);
    const [first] = done as [Response];
    const cookies = first.headers.getSetCookie();
    expect(await told(first)).toEqual([200, { do: 'track' }]);
    const again = await Promise.all(
      answers
        .filter((answer) => answer !== first)
        .map(async (answer) =>
          browser.deliver(browser.request(YES, { ticket: await repeatOf(answer) })),
        ),
    );
    expect(again).toHaveLength(5);
    for (const answer of again) {
      expect(await told(answer)).toEqual([200, { do: 'track' }]);
      expect(answer.headers.getSetCookie()).toEqual(cookies);
    }
    // An hour later, its first reply still not seen.
    stand.clock.ahead += 3_600_000;
    const late = await repeatOf(await browser.deliver(browser.request(YES, { ticket })));
    const last = await browser.deliver(browser.request(YES, { ticket: late }));
    const value = (lines: string[]) => lines.at(1)?.split(';')[0];
    expect(value(last.headers.getSetCookie())).toBe(value(cookies));
    expect(await counts()).toEqual([1, 1]);
    const [row] = await visitorsAt(site);
    expect(value(cookies)).toBe(`${VISITOR_COOKIE}=${browser.see(first) && browser.token}`);
    expect(row?.token_hash).toBe(tokenHash(browser.token ?? ''));
  });

  it('a reply that was lost: sent again word for word, the browser gets the same visitor', async () => {
    const browser = new Browser(stand, site, { script: false });
    const asked = await browser.deliver(browser.request(YES));
    const ticket = ticketIn(await asked.text()) ?? '';
    stand.clock.ahead += 2_100;
    const lost = await browser.deliver(browser.request(YES, { ticket }));
    expect([lost.status, names(lost)]).toEqual([303, [ANSWER_COOKIE, VISITOR_COOKIE]]);
    // Nothing seen: the button is pressed again, and the page asks with the same words.
    const question = await browser.deliver(browser.request(YES, { ticket }));
    expect([question.status, names(question)]).toEqual([200, []]);
    const html = await question.text();
    expect(html).toContain('name="what" value="all"');
    const next = await browser.deliver(browser.request(YES, { ticket: ticketIn(html) ?? '' }));
    expect(next.headers.getSetCookie()).toEqual(lost.headers.getSetCookie());
    expect(await counts()).toEqual([1, 1]);
  });

  it('a refusal twice is one proof, and never a token', async () => {
    const browser = new Browser(stand, site);
    const ticket = browser.ticket('consent');
    const first = await browser.deliver(browser.request(NO, { ticket }));
    const repeat = await repeatOf(await browser.deliver(browser.request(NO, { ticket })));
    const second = await browser.deliver(browser.request(NO, { ticket: repeat }));
    expect(second.headers.getSetCookie()).toEqual(first.headers.getSetCookie());
    expect(await told(second)).toEqual([200, { do: 'quiet' }]);
    expect(await counts()).toEqual([0, 1]);
  });

  it('“not asked” lost, then the same with a refusal signal: no yes, no token', async () => {
    const browser = new Browser(stand, site, { country: 'US' });
    const ticket = browser.ticket('unasked', 0);
    const words = { what: 'unasked', language: 'en' };
    await browser.deliver(browser.request(words, { ticket }));
    browser.nature.signal = true;
    const repeat = await repeatOf(await browser.deliver(browser.request(words, { ticket })));
    const answer = browser.see(await browser.deliver(browser.request(words, { ticket: repeat })));
    expect(await told(answer)).toEqual([200, { do: 'quiet' }]);
    expect([browser.token, browser.answer]).toEqual([
      undefined,
      expect.stringMatching(/none\.no$/),
    ]);
    // The visitor of the lost reply is taken back, with a proof of its own.
    expect(await visitorsAt(site)).toEqual([]);
    const [unasked, signal, ...more] = await consentsAt(site);
    expect([unasked?.basis, signal?.basis, more]).toEqual(['not_asked', 'signal', []]);
    expect(signal?.visitor_id).toBe(unasked?.visitor_id);
  });
});

describe('two tabs', () => {
  it('a yes and a no that both began without a cookie: the last to arrive holds, both ways', async () => {
    for (const order of [
      [YES, NO],
      [NO, YES],
    ]) {
      const browser = new Browser(stand, site);
      const before = await counts();
      const requests = order.map((fields) => browser.request(fields));
      for (const request of requests) browser.see(await browser.deliver(request));
      const yesLast = order[1] === YES;
      expect(browser.answer).toMatch(yesLast ? /all\.yes$/ : /none\.no$/);
      expect(browser.token !== undefined).toBe(yesLast);
      // One visitor at most, and after the no the browser holds none.
      expect((await visitorsAt(site)).length).toBe((before[0] ?? 0) + 1);
    }
  });

  it('the yes sent again after the no took it back ends as the no', async () => {
    const browser = new Browser(stand, site);
    const ticket = browser.ticket('consent');
    const request = browser.request(YES, { ticket });
    browser.see(await browser.deliver(request));
    const [made] = await visitorsAt(site);
    await dropVisitor(site.t, made?.id ?? '');
    const repeat = await repeatOf(await browser.deliver(request));
    const without = new Browser(stand, site);
    const late = await without.deliver(without.request(YES, { ticket: repeat }));
    expect(yesCookie(late)).toBe(false);
    expect(names(late)).toEqual([ANSWER_COOKIE, VISITOR_COOKIE]);
    expect(late.headers.getSetCookie()[1]).toBe(
      `${VISITOR_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
    expect(await told(late)).toEqual([200, { do: 'quiet' }]);
    expect(await counts()).toEqual([0, 1]);
  });

  it('a change that left before the no and arrives after it ends as the no, and adds nobody', async () => {
    for (const script of [true, false]) {
      const browser = new Browser(stand, site, { script });
      await (script ? browser.send(YES) : browser.press(YES));
      const row = (await visitorsAt(site)).at(-1);
      const ticket = browser.ticket('consent-back');
      const slow = browser.request({ what: 'chosen', stats: '1', language: 'en' }, { ticket });
      await dropVisitor(site.t, row?.id ?? '');
      const before = [await counts(), await tracesAt(site)];
      const answer = browser.see(await browser.deliver(slow));
      if (script) expect(await told(answer)).toEqual([200, { do: 'quiet' }]);
      // A person reads that it was not saved.
      else expect(answer.headers.get('location')).toBe('/_s/c?said=later');
      expect([browser.token, yesCookie(answer)]).toEqual([undefined, false]);
      expect([await counts(), await tracesAt(site)]).toEqual(before);
    }
  });

  it('two yeses at the same moment: two visitors, the browser holds one that is there', async () => {
    const browser = new Browser(stand, site);
    const requests = [browser.request(YES), browser.request(YES)];
    const answers = await Promise.all(requests.map((request) => browser.deliver(request)));
    for (const answer of answers) browser.see(answer);
    const rows = await visitorsAt(site);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.token_hash)).toContain(tokenHash(browser.token ?? ''));
    // From here on every answer is that one's.
    await browser.send({ what: 'chosen', stats: '1' });
    expect(await visitorsAt(site)).toHaveLength(2);
  });
});

describe('Back, and another answer with the same form', () => {
  /** The form of the page that asks “again” has the whole question and a ticket that waits. */
  const asksAgain = async (response: Response): Promise<string> => {
    expect([response.status, names(response)]).toEqual([200, []]);
    const html = await response.text();
    expect(html).toContain('Another answer was already sent with this form');
    expect(html).toContain('value="chosen"');
    return ticketIn(html) ?? '';
  };
  /** Sends with a used ticket, and confirms the same words when the door asks. */
  const sendUsed = async (browser: Browser, fields: typeof YES, ticket: string) => {
    const asked = await browser.deliver(browser.request(fields, { ticket }));
    expect(names(asked)).toEqual([]);
    const next = ticketIn(await asked.text()) ?? '';
    return browser.deliver(browser.request(fields, { ticket: next }));
  };
  const firstTicket = async (browser: Browser, fields: typeof YES) => {
    const ticket = ticketIn(await (await browser.deliver(browser.request(fields))).text()) ?? '';
    stand.clock.ahead += 2_100;
    return ticket;
  };

  it('refuse, Back, accept: asked again, then the yes', async () => {
    const browser = new Browser(stand, site, { script: false });
    const ticket = await firstTicket(browser, NO);
    browser.see(await browser.deliver(browser.request(NO, { ticket })));
    expect(browser.answer).toMatch(/none\.no$/);
    const fresh = await asksAgain(await sendUsed(browser, YES, ticket));
    expect(await counts()).toEqual([0, 1]);
    stand.clock.ahead += 2_100;
    const answer = browser.see(await browser.deliver(browser.request(YES, { ticket: fresh })));
    expect(answer.headers.get('location')).toBe('/_s/c?said=saved');
    expect(browser.answer).toMatch(/all\.yes$/);
    expect(await counts()).toEqual([1, 2]);
  });

  it('accept, its reply lost, Back, refuse: asked again, no yes cookie ever, then the no', async () => {
    const browser = new Browser(stand, site, { script: false });
    const ticket = await firstTicket(browser, YES);
    await browser.deliver(browser.request(YES, { ticket }));
    const [lost] = await visitorsAt(site);
    const fresh = await asksAgain(await sendUsed(browser, NO, ticket));
    // Gone already, though the person has not pressed again yet.
    expect(await counts()).toEqual([0, 2]);
    stand.clock.ahead += 2_100;
    const answer = await browser.deliver(browser.request(NO, { ticket: fresh }));
    expect(yesCookie(answer)).toBe(false);
    browser.see(answer);
    expect([browser.token, browser.answer]).toEqual([
      undefined,
      expect.stringMatching(/none\.no$/),
    ]);
    expect((await consentsAt(site)).map((row) => [row.basis, row.visitor_id])).toEqual([
      ['yes', lost?.id],
      ['no', lost?.id],
      ['no', null],
    ]);
  });

  it('accept, its reply lost, Back, refuse, above the number of refusals: asked again all the same', async () => {
    const memory = countsInMemory();
    memory.rows.set(`consent-no:${site.t.tenantId}:${site.siteId}`, REFUSALS.max);
    stand = newStand({ count: memory.count });
    const browser = new Browser(stand, site, { script: false });
    const ticket = await firstTicket(browser, YES);
    await browser.deliver(browser.request(YES, { ticket }));
    const fresh = await asksAgain(await sendUsed(browser, NO, ticket));
    stand.clock.ahead += 2_100;
    const answer = browser.see(await browser.deliver(browser.request(NO, { ticket: fresh })));
    expect(answer.headers.get('location')).toBe('/_s/c?said=saved');
    expect([browser.token, browser.answer]).toEqual([
      undefined,
      expect.stringMatching(/none\.no$/),
    ]);
    // What was taken back has its proof; above the number the refusal after it leaves none.
    expect(await counts()).toEqual([0, 2]);
  });

  it('the script with other words and a used ticket is asked by the door', async () => {
    const browser = new Browser(stand, site);
    const ticket = browser.ticket('consent');
    await browser.deliver(browser.request(NO, { ticket }));
    const repeat = await repeatOf(await browser.deliver(browser.request(YES, { ticket })));
    const answer = await browser.deliver(browser.request(YES, { ticket: repeat }));
    expect([answer.headers.get('x-door'), names(answer)]).toEqual(['confirm', []]);
    expect(await answer.json()).toMatchObject({ code: 'confirm', repeat: false });
    expect(await counts()).toEqual([0, 1]);
  });
});
