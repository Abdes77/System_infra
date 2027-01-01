// The form of a website, sent and stored (track TWS8, step S01b; packages/server/src/sites/entries/
// form.ts, place.ts, answer-page.ts): over the real app of `createSiteApp`, as a browser without
// script and as the page's script send it. Once for one ticket, whatever is pressed and lost; words
// corrected with a used ticket are asked about and kept; the same 404 for every wrong place; nothing
// stored where nothing may be; and what a person wrote stands in the entry and on the page that
// answers that person, nowhere else. The door counts in memory here: its tables are the business of
// ../door/ (the driver of this form in drivers.ts). Tenants of this file only.
import { getTenantDb, registerPreCommitCheck, sweepCommands, TENANT_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import { createRecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { FORM_LIMITS, type SiteDoc, type SiteSection } from '@erp/site';
import { DomUtils, parseDocument } from 'htmlparser2';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSiteApp } from '../../../src/sites/app.ts';
import { type DoorDeps, DoorUnavailable, type TicketPlace } from '../../../src/sites/door/index.ts';
import { formRoutes } from '../../../src/sites/entries/form.ts';
import { PREVIEW_PATH } from '../../../src/sites/preview.ts';
import { registerSites } from '../../../src/sites/register.ts';
import { siteRoutes, TICKET_LIMIT } from '../../../src/sites/routes.ts';
import { FAKE_VISITOR_HEADER, fakeVisitors } from '../../../src/sites/testing.ts';
import { inboxTenant } from '../../inbox/support.ts';
import { countStatements } from '../../support/statements.ts';
import { env, ticketOf } from '../door/support.ts';
import { tracesOf } from '../seams-support.ts';
import {
  ask,
  example,
  headersOf,
  linkTo,
  type Online,
  onlineSite,
  putVersion,
} from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import {
  chooseUnpaid,
  decisionStatement,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
  tenantSql,
} from '../support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** How far the door's clock is ahead: a ticket of a confirm page waits two seconds. */
const clock = { ahead: 0 };
/** The counters that are full, by a piece of their key; `down`: none can be counted. */
const counters = { full: '', down: false };
const door: DoorDeps = {
  env,
  now: () => Date.now() + clock.ahead,
  count: async (key, rule) => {
    if (counters.down) throw new DoorUnavailable('a test');
    const allowed = counters.full === '' || !key.includes(counters.full);
    return { allowed, count: allowed ? 1 : rule.max + 1, retryAfter: allowed ? null : 60 };
  },
};
const reported: string[] = [];
const newApp = () =>
  createSiteApp({
    routes: [...siteRoutes({ door }), ...formRoutes({ door })],
    reportError: (error) => void reported.push(String(error)),
  });
let app: ReturnType<typeof newApp>;

const CONTACT = { pageKey: 'contact', sectionId: 'contact-form' };
const tenants = new Set<string>();
/** An example online in a tenant that has forms; `change` edits its document first. */
async function site(
  change: (doc: SiteDoc) => void = () => {},
  opts: Parameters<typeof onlineSite>[1] = {},
): Promise<Online> {
  const doc = example('consultancy');
  change(doc);
  const made = await onlineSite(doc, opts);
  tenants.add(made.t.tenantId);
  await setFeatures(made.t.tenantId, { 'sites.core': true, 'sites.forms': true });
  return made;
}
/** The section of the contact page with the form, to be edited. */
const formIn = (doc: SiteDoc): { section: SiteSection; content: Record<string, unknown> } => {
  const section = doc.pages
    .find(({ key }) => key === CONTACT.pageKey)
    ?.sections.find(({ id }) => id === CONTACT.sectionId);
  if (!section) throw new Error('the example has no form');
  return { section, content: section.content as Record<string, unknown> };
};

let here: Online;
beforeAll(async () => {
  registerSites();
  here = await site();
  app = newApp();
});
beforeEach(() => {
  clock.ahead = 0;
  Object.assign(counters, { full: '', down: false });
  reported.length = 0;
});
afterAll(async () => {
  await removeSiteNames();
  await removeUnpaidChoices();
  for (const tenantId of tenants) await purgeTenant(tenantId);
});

const ALVA = {
  name: 'Alva Exempel',
  email: 'alva@home.example.test',
  phone: '',
  message: 'Good morning,\n\nthe hall is cold.',
};
type Typed = Record<string, string>;

const BROWSER = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
const SCRIPT = 'application/json';
interface Way {
  accept?: string;
  referer?: string | null;
  query?: string;
  headers?: Record<string, string>;
}
let addresses = 0;
/** Sends a form as a browser does: a line of a text ends with CRLF. */
function post(at: Online, fields: Typed, way: Way = {}): Promise<Response> {
  const { accept = BROWSER, referer = `https://${at.host}/contact`, query = '', headers } = way;
  addresses += 1;
  const body = new URLSearchParams(
    Object.entries(fields).map(([name, value]) => [name, value.replace(/\r?\n/g, '\r\n')]),
  );
  return ask(app, `https://${at.host}/_s/form${query}`, {
    method: 'POST',
    headers: {
      accept,
      origin: `https://${at.host}`,
      'content-type': 'application/x-www-form-urlencoded',
      'x-forwarded-for': `10.1.${addresses >> 8}.${addresses & 255}`,
      ...(referer === null ? {} : { referer }),
      ...headers,
    },
    body: body.toString(),
  });
}

const placeOf = (at: Online, over: Partial<TicketPlace> = {}): TicketPlace => ({
  versionId: at.versionId,
  ...CONTACT,
  ...over,
});
/** The hidden fields of a place, as the page has them. */
const placed = ({ versionId, pageKey, sectionId }: TicketPlace): Typed => ({
  _version: versionId,
  _page: pageKey,
  _section: sectionId,
  _more: '',
});
/** A ticket the page's script fetched a while ago. */
const ticket = (at: Online, place = placeOf(at)): string =>
  ticketOf(
    { tenantId: at.t.tenantId, siteId: at.siteId, host: at.host },
    { name: 'form' },
    { env },
    5_000,
    place,
  );

interface Page {
  html: string;
  /** What a person reads in `<main>`. */
  text: string;
  h1: string[];
  links: string[];
  /** Where the form sends to, and its fields as the browser would send them; null without a form. */
  form: { action: string | undefined; fields: Typed } | null;
  wrong: Typed;
}
/** Reads a page as a browser does. */
function read(html: string): Page {
  const root = parseDocument(html);
  const all = (name: string, from = root.children) => DomUtils.getElementsByTagName(name, from);
  const main = all('main');
  const [form] = all('form');
  const inputs = form ? [...all('input', [form]), ...all('textarea', [form])] : [];
  const typedIn = (e: (typeof inputs)[number]) =>
    e.name === 'textarea' ? DomUtils.textContent(e).replace(/^\n/, '') : (e.attribs.value ?? '');
  const byId = (id = '') => all('p').find((e) => e.attribs.id === id);
  return {
    html,
    text: main.map((e) => DomUtils.textContent(e)).join(' '),
    h1: all('h1').map((e) => DomUtils.textContent(e)),
    links: all('a').map((e) => e.attribs.href ?? ''),
    form: form
      ? {
          action: form.attribs.action,
          fields: Object.fromEntries(inputs.map((e) => [e.attribs.name ?? '', typedIn(e)])),
        }
      : null,
    wrong: Object.fromEntries(
      inputs
        .filter((e) => e.attribs['aria-invalid'] === 'true')
        .map((e) => [
          e.attribs.name ?? '',
          DomUtils.textContent(byId(e.attribs['aria-describedby']) ?? []),
        ]),
    ),
  };
}
const pageOf = async (answer: Response): Promise<Page> => read(await answer.text());
/** Presses the button of a page that answered, as its browser does. */
function press(at: Online, page: Page, over: Typed = {}, way: Way = {}): Promise<Response> {
  if (!page.form) throw new Error(`no form to press in: ${page.text}`);
  const { action = '', fields } = page.form;
  const address = new URL(action, `https://${at.host}`);
  return post(
    at,
    { ...fields, ...over },
    { referer: `https://${at.host}/_s/form${address.search}`, query: address.search, ...way },
  );
}

type Entry = Record<string, unknown> & { id: string; answers: { person: Typed; items: unknown[] } };
const entriesOf = (at: Online): Promise<Entry[]> =>
  rowsOf<Entry>(
    at.t,
    `select e.* from tenant.site_entries e
      where e.tenant_id = $1::uuid and e.site_id = $2::uuid order by e.id`,
    [at.t.tenantId, at.siteId],
  );

/** What every page made here says of itself. */
const PAGE_HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'content-type': 'text/html; charset=utf-8',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': expect.stringContaining('max-age='),
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
};
const SENT_TO = '/_s/form/sent?p=contact&l=en';
/** The answer to a person whose words were stored: these headers, and no other. */
async function isSent(answer: Response, to = SENT_TO): Promise<void> {
  expect([answer.status, await answer.text()]).toEqual([303, '']);
  const { 'content-type': _type, ...own } = PAGE_HEADERS;
  const { 'x-robots-tag': _robots, ...rest } = own;
  expect(headersOf(answer)).toEqual({ ...rest, location: to });
}

describe('without script', () => {
  it('the page, the question, the thanks: stored once the button was pressed a second time', async () => {
    const at = await site();
    const from = `https://${at.host}/sv/contact?utm_source=letter&gclid=Click987`;
    const ordinary = await pageOf(await ask(app, `https://${at.host}/sv/contact`));
    expect(ordinary.form?.action).toBe('/_s/form');
    expect(ordinary.html).not.toContain('_ticket');

    const asked = await press(at, ordinary, ALVA, { referer: from, query: '' });
    expect(asked.status).toBe(200);
    expect(headersOf(asked)).toEqual(PAGE_HEADERS);
    const question = await pageOf(asked);
    expect(question.html).toContain('<html lang="sv"');
    expect(question.h1).toHaveLength(1);
    expect(question.text).toContain(
      'Kontrollera det du skrev och tryck på knappen för att skicka det.',
    );
    expect(question.form?.fields).toEqual({
      ...placed(placeOf(at)),
      ...ALVA,
      _ticket: expect.stringMatching(/^v2\./),
      from,
    });
    // The privacy text: beside the button and in the footer.
    const privacy = question.links.filter((to) => to === `https://${at.host}/sv/legal`);
    expect(privacy).toHaveLength(2);
    expect(await entriesOf(at)).toEqual([]);

    // Pressed in the same second: a double click is asked once more, with the same ticket inside.
    const again = await pageOf(await press(at, question));
    expect(again.form?.fields).toMatchObject(ALVA);
    expect(await entriesOf(at)).toEqual([]);

    clock.ahead += 3_000;
    const to = '/_s/form/sent?p=contact&l=sv';
    await isSent(await press(at, question), to);
    const [entry, ...more] = await entriesOf(at);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      version_id: at.versionId,
      page_key: 'contact',
      section_id: 'contact-form',
      kind: 'form',
      reference: null,
      state: 'received',
      suspect: false,
      visitor_id: null,
      // Nobody is known: the address of the page it was first sent from, without the click.
      landing: '/sv/contact?utm_source=letter',
      consent: 'unknown',
      answers: {
        person: { name: ALVA.name, email: ALVA.email, phone: null },
        items: [{ label: 'message', kind: 'message', value: ALVA.message }],
      },
    });

    const thanked = await ask(app, `https://${at.host}${to}`);
    expect(thanked.status).toBe(200);
    expect(headersOf(thanked)).toEqual(PAGE_HEADERS);
    const thanks = await pageOf(thanked);
    expect(thanks.text).toContain('Ditt meddelande har kommit fram till kontoret');
    // The part says its thanks without a title; the frame writes that of the page.
    expect(thanks.h1).toEqual(['Prata med oss']);
    expect(thanks.form).toBeNull();
    expect(thanks.links).toContain(`https://${at.host}/sv/contact`);
  });

  it('an old ticket, a stranger’s and one of another door are asked about, not refused', async () => {
    const at = await site();
    const old = ticket(at);
    clock.ahead = 25 * 60 * 60 * 1000;
    for (const _ticket of [old, `${old}x`, 'none', '']) {
      const answer = await post(at, { ...placed(placeOf(at)), ...ALVA, _ticket });
      expect(answer.status).toBe(200);
      expect((await pageOf(answer)).form?.fields).toMatchObject(ALVA);
    }
    expect(await entriesOf(at)).toEqual([]);
  });

  it('what the door refuses, as a page: too many, and the way back to the filled form', async () => {
    const at = await site();
    counters.full = 'plain-here';
    const asked = await pageOf(await post(at, { ...placed(placeOf(at)), ...ALVA }));
    clock.ahead += 3_000;
    const refused = await press(at, asked);
    expect(refused.status).toBe(429);
    expect(headersOf(refused)).toEqual(PAGE_HEADERS);
    const page = await pageOf(refused);
    expect(page.text).toContain('Go back in your browser');
    expect([page.form, page.h1]).toEqual([null, ['Talk to us']]);
    expect(page.html).not.toContain(ALVA.name);
    expect(await entriesOf(at)).toEqual([]);
  });

  it('every other refusal is its status alone, and to the script the door’s own answer', async () => {
    const good = { ...placed(placeOf(here)), ...ALVA, _ticket: ticket(here) };
    const before = (await entriesOf(here)).length;
    const wrong: [string, number, Typed, Way][] = [
      ['a page elsewhere', 403, good, { headers: { origin: 'https://evil.example.test' } }],
      ['the trap', 403, { ...good, _more: 'x' }, {}],
      ['no place', 403, ALVA, {}],
      ['too large', 413, { ...good, message: 'x'.repeat(70_000) }, {}],
      ['no form', 400, good, { headers: { 'content-type': 'text/plain' } }],
    ];
    for (const [what, status, fields, way] of wrong) {
      const person = await post(here, fields, way);
      expect([person.status, await person.text()], what).toEqual([status, String(status)]);
      expect(person.headers.get('cache-control'), what).toBe('no-store');
      const script = await post(here, fields, { ...way, accept: SCRIPT });
      const { code } = (await script.json()) as { code: string };
      expect([script.status, script.headers.get('x-door')], what).toEqual([status, code]);
    }
    expect(await entriesOf(here)).toHaveLength(before);
  });
});

describe('the script', () => {
  it('gets JSON for the same: sent, wrong fields, a question', async () => {
    const at = await site();
    const fields = { ...placed(placeOf(at)), ...ALVA, _ticket: ticket(at) };
    const sent = await post(at, fields, { accept: SCRIPT });
    expect([sent.status, await sent.json()]).toEqual([200, { state: 'sent' }]);
    expect(sent.headers.get('cache-control')).toBe('no-store');
    expect(sent.headers.has('x-door')).toBe(false);

    const wrong = await post(
      at,
      { ...fields, name: '', email: 'alva', _ticket: ticket(at) },
      { accept: SCRIPT },
    );
    expect([wrong.status, await wrong.json()]).toEqual([
      422,
      {
        state: 'errors',
        errors: [
          { field: 'name', code: 'required' },
          { field: 'email', code: 'bad_email' },
        ],
      },
    ]);
    expect(wrong.headers.has('x-door')).toBe(false);

    const other = await post(at, { ...fields, message: 'Other words' }, { accept: SCRIPT });
    expect(other.headers.get('x-door')).toBe('confirm');
    expect(await other.json()).toEqual({
      code: 'confirm',
      repeat: false,
      ticket: expect.stringMatching(/^v2\./),
    });
    expect(await entriesOf(at)).toHaveLength(1);
  });

  it('a door that cannot count: 503 without `x-door`, and nothing stored', async () => {
    counters.down = true;
    const before = (await entriesOf(here)).length;
    for (const accept of [SCRIPT, BROWSER]) {
      const fields = { ...placed(placeOf(here)), ...ALVA, _ticket: ticket(here) };
      const answer = await post(here, fields, { accept });
      expect([answer.status, answer.headers.has('x-door')]).toEqual([503, false]);
      expect(await answer.text()).toBe('503');
    }
    expect(await entriesOf(here)).toHaveLength(before);
  });
});

describe('once', () => {
  it('the same ticket and words again, after the first and when its answer was lost', async () => {
    const at = await site();
    const fields = { ...placed(placeOf(at)), ...ALVA, _ticket: ticket(at) };
    await post(at, fields); // its answer is lost
    const first = await entriesOf(at);
    expect(first).toHaveLength(1);
    await isSent(await post(at, fields));
    const script = await post(at, fields, { accept: SCRIPT });
    expect([script.status, await script.json()]).toEqual([200, { state: 'sent' }]);
    expect(await entriesOf(at)).toEqual(first);
    const stored = JSON.parse(await tracesOf(at.t)) as { topic?: string; action?: string }[][];
    const named = stored.flat().filter((row) => (row.topic ?? row.action)?.startsWith('site.form'));
    expect(named).toHaveLength(2); // one audit row, one event
  });

  it('20 at once: one entry, and 20 times the same answer', async () => {
    const at = await site();
    const fields = { ...placed(placeOf(at)), ...ALVA, _ticket: ticket(at) };
    const answers = await Promise.all(Array.from({ length: 20 }, () => post(at, fields)));
    for (const answer of answers) await isSent(answer);
    expect(await entriesOf(at)).toHaveLength(1);
  });

  it('corrected words with the used ticket: asked about, then a second entry', async () => {
    const at = await site();
    const fields = { ...placed(placeOf(at)), ...ALVA, _ticket: ticket(at) };
    await isSent(await post(at, fields));
    const corrected = 'The cellar is cold, not the hall.';
    const asked = await post(at, { ...fields, message: corrected });
    expect(asked.status).toBe(200);
    const question = await pageOf(asked);
    expect(question.text).toContain('Check what you wrote and press the button to send it.');
    expect(question.form?.fields).toMatchObject({ ...ALVA, message: corrected });
    expect(await entriesOf(at)).toHaveLength(1);
    clock.ahead += 3_000;
    await isSent(await press(at, question));
    await isSent(await press(at, question));
    const items = (await entriesOf(at)).map(({ answers }) => answers.items);
    expect(items).toEqual([
      [{ label: 'message', kind: 'message', value: ALVA.message }],
      [{ label: 'message', kind: 'message', value: corrected }],
    ]);
  });

  it('corrected words with a ticket the log of commands forgot: asked about, never lost', async () => {
    const at = await site();
    const fields = { ...placed(placeOf(at)), ...ALVA, _ticket: ticket(at) };
    await isSent(await post(at, fields));
    // The sweep of the log, which comes long after a page was left open.
    await sweepCommands(getTenantDb(at.t.tenantId), 0);
    const message = 'Weeks later: the cellar too.';
    clock.ahead = 25 * 60 * 60 * 1000;
    const late = await pageOf(await post(at, { ...fields, message }));
    const pressed = await press(at, late);
    expect(pressed.status).toBe(200);
    const question = await pageOf(pressed);
    expect(question.text).toContain('Check what you wrote and press the button to send it.');
    expect(question.form?.fields).toMatchObject({ ...ALVA, message });
    expect(await entriesOf(at)).toHaveLength(1);
    clock.ahead += 3_000;
    await isSent(await press(at, question));
    expect((await entriesOf(at)).map(({ answers }) => answers.items)).toMatchObject([
      [{ value: ALVA.message }],
      [{ value: message }],
    ]);
  });

  it('a change that fails stores nothing and is a 5xx; the same ticket then gets through', async () => {
    const at = await site();
    const fields = { ...placed(placeOf(at)), ...ALVA, _ticket: ticket(at) };
    const remove = registerPreCommitCheck(async (_change, tx) => {
      if (tx.tenantId === at.t.tenantId) throw new Error('the database went away');
    });
    try {
      const answer = await post(at, fields);
      expect([answer.status, answer.headers.has('x-door')]).toEqual([500, false]);
    } finally {
      remove();
    }
    expect(reported).toEqual(['Error: the database went away']);
    expect(await entriesOf(at)).toEqual([]);
    await isSent(await post(at, fields));
    expect(await entriesOf(at)).toHaveLength(1);
  });
});

describe('the place', () => {
  it('another site, tenant or version, a page or section without a form: one 404, nothing stored', async () => {
    const at = await site();
    const sibling = await site(undefined, { t: at.t });
    const foreign = await site();
    // A version nobody agreed to, one whose yes was taken back, and one that waits for its turn.
    const doc = example('consultancy');
    const never = await putVersion(at.t, at.siteId, doc, { number: 2, yes: false });
    const taken = await putVersion(at.t, at.siteId, doc, { number: 3, live: false });
    await tenantSql(at.t, 'migrator', [
      decisionStatement(at.t.tenantId, at.siteId, taken.versionId, newId(), 'withdrawn'),
    ]);
    const broken = example('consultancy');
    formIn(broken).content.title = 7;
    const unreadable = await putVersion(at.t, at.siteId, broken, { number: 4, live: false });
    const places: Record<string, TicketPlace> = {
      'another site': placeOf(sibling),
      'another tenant': placeOf(foreign),
      'nobody agreed': placeOf(at, { versionId: never.versionId }),
      'taken back': placeOf(at, { versionId: taken.versionId }),
      'no such version': placeOf(at, { versionId: newId() }),
      'no such page': placeOf(at, { pageKey: 'nowhere' }),
      'a page without a form': placeOf(at, { pageKey: 'services' }),
      'no such section': placeOf(at, { sectionId: 'nothing' }),
      'another part': placeOf(at, { sectionId: 'contact-ways' }),
      'a form nobody is shown': placeOf(at, { versionId: unreadable.versionId }),
    };
    const answers: unknown[] = [];
    for (const [what, place] of Object.entries(places)) {
      const fields = { ...placed(place), ...ALVA };
      const ways: [Typed, Way][] = [
        [{ ...fields, _ticket: ticket(at, place) }, {}],
        [{ ...fields, _ticket: ticket(at, place) }, { accept: SCRIPT }],
        // Without a ticket a person is asked nothing there either.
        [fields, {}],
      ];
      for (const [sent, way] of ways) {
        const answer = await post(at, sent, way);
        expect(answer.status, what).toBe(404);
        answers.push([await answer.text(), headersOf(answer)]);
      }
    }
    expect(new Set(answers.map((one) => JSON.stringify(one))).size).toBe(1);
    expect(answers[0]).toMatchObject(['404', { 'cache-control': 'no-store' }]);
    for (const one of [at, sibling, foreign]) expect(await entriesOf(one)).toEqual([]);

    // The control: an older version visitors may still see takes what its page sends.
    const older = await putVersion(at.t, at.siteId, doc, { number: 5, live: false });
    const place = placeOf(at, { versionId: older.versionId });
    await isSent(await post(at, { ...placed(place), ...ALVA, _ticket: ticket(at, place) }));
    expect(await entriesOf(at)).toMatchObject([{ version_id: older.versionId }]);
  });

  it('a ticket of another site opens nothing here', async () => {
    const sibling = await site(undefined, { t: here.t });
    const before = (await entriesOf(here)).length;
    const fields = { ...placed(placeOf(here)), ...ALVA, _ticket: ticket(sibling, placeOf(here)) };
    const answer = await post(here, fields);
    expect((await pageOf(answer)).text).toContain(
      'Check what you wrote and press the button to send it.',
    );
    expect(await entriesOf(here)).toHaveLength(before);
  });
});

describe('the fields', () => {
  it('a wrong one: the page with the error beside it, and the corrected words are stored', async () => {
    const at = await site();
    const wrong = { ...ALVA, name: ' ', email: 'alva@home', phone: 'call me' };
    const referer = `https://${at.host}/sv/contact`;
    const answer = await post(
      at,
      { ...placed(placeOf(at)), ...wrong, _ticket: ticket(at) },
      { referer },
    );
    expect(answer.status).toBe(422);
    expect(headersOf(answer)).toEqual(PAGE_HEADERS);
    const page = await pageOf(answer);
    expect(Object.keys(page.wrong)).toEqual(['name', 'email', 'phone']);
    for (const text of Object.values(page.wrong)) expect(text).not.toBe('');
    // The first line above the form leads to the first wrong field.
    expect(page.links.filter((to) => to.startsWith('#f-'))).toEqual([
      '#f-contact-form-name',
      '#f-contact-form-email',
      '#f-contact-form-phone',
    ]);
    expect(page.form?.fields).toMatchObject({ ...wrong, from: referer });
    expect(await entriesOf(at)).toEqual([]);
    clock.ahead += 3_000;
    await isSent(await press(at, page, ALVA), '/_s/form/sent?p=contact&l=sv');
    expect(await entriesOf(at)).toMatchObject([
      { landing: '/sv/contact', answers: { person: { name: ALVA.name } } },
    ]);
  });

  it('that the form does not have are dropped: not stored, not shown, no matter how long', async () => {
    const at = await site((doc) => {
      formIn(doc).content.message = false;
    });
    const more = { message: 'zq-message', admin: 'zq-admin', 'name[]': 'zq-list', NAME: 'zq-big' };
    const fields = { ...placed(placeOf(at)), ...ALVA, ...more };
    const question = await pageOf(await post(at, fields));
    expect(question.html).not.toContain('zq-');
    await isSent(await post(at, { ...fields, _ticket: ticket(at) }));
    const [entry] = await entriesOf(at);
    expect(entry?.answers.items).toEqual([]);
    expect(JSON.stringify(entry)).not.toContain('zq-');
  });

  it('hold what the limit allows, with a line counted as one character', async () => {
    const message = `${'x'.repeat(FORM_LIMITS.message - 2)}\ny`;
    const at = await site();
    await isSent(await post(at, { ...placed(placeOf(at)), ...ALVA, message, _ticket: ticket(at) }));
    expect((await entriesOf(at))[0]?.answers.items).toEqual([
      { label: 'message', kind: 'message', value: message },
    ]);
    const over = { ...ALVA, message: `${message}z` };
    const answer = await post(at, { ...placed(placeOf(at)), ...over, _ticket: ticket(at) });
    expect([answer.status, Object.keys((await pageOf(answer)).wrong)]).toEqual([422, ['message']]);
  });
});

describe('where nothing may be sent', () => {
  it('a preview: a form without an address, and below the link nothing takes a sending', async () => {
    const at = await site();
    const token = await linkTo(at.t, at.versionId);
    const link = `https://${at.host}${PREVIEW_PATH}${token}`;
    const page = await pageOf(await ask(app, `${link}/contact`));
    expect(page.form?.action).toBeUndefined();
    expect(page.text).toContain('This is a preview: nothing can be sent from here.');
    const fields = { ...placed(placeOf(at)), ...ALVA, _ticket: ticket(at) };
    const body = new URLSearchParams(fields).toString();
    for (const to of [`${link}/_s/form`, `${link}/contact`]) {
      const headers = { origin: 'null', 'content-type': 'application/x-www-form-urlencoded' };
      expect((await ask(app, to, { method: 'POST', headers, body })).status).toBe(404);
    }
    // The address itself has `no-referrer`: what a browser sends from there names no page.
    const sent = await post(at, fields, { referer: null, headers: { origin: 'null' } });
    expect(sent.status).toBe(403);
    expect(await entriesOf(at)).toEqual([]);
  });

  it('the mode `pages` stores nothing; `presentation` takes what is sent', async () => {
    const at = await site();
    const fields = () => ({ ...placed(placeOf(at)), ...ALVA, _ticket: ticket(at) });
    await chooseUnpaid(at.t.tenantId, 'keep');
    await setOverdue(at.t.tenantId, 31);
    app = newApp();
    try {
      const now = createSiteApp({ routes: formRoutes({ door }), now: () => Date.now() });
      const ordinary = await pageOf(await ask(now, `https://${at.host}/contact`));
      expect(ordinary.form).toBeNull();
      expect(ordinary.text).toContain('This form takes no messages at the moment.');
      const body = new URLSearchParams(fields()).toString();
      for (const accept of [BROWSER, SCRIPT]) {
        const answer = await ask(now, `https://${at.host}/_s/form`, {
          method: 'POST',
          headers: {
            accept,
            origin: `https://${at.host}`,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body,
        });
        expect(answer.status).toBe(403);
      }
      expect(await entriesOf(at)).toEqual([]);

      await setOverdue(at.t.tenantId, 15);
      const later = createSiteApp({ routes: formRoutes({ door }), now: () => Date.now() });
      const answer = await ask(later, `https://${at.host}/_s/form`, {
        method: 'POST',
        headers: {
          accept: BROWSER,
          origin: `https://${at.host}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body,
      });
      await isSent(answer);
      expect(await entriesOf(at)).toHaveLength(1);
    } finally {
      await setOverdue(at.t.tenantId, null);
      await chooseUnpaid(at.t.tenantId, undefined);
    }
  });

  it('without the feature both addresses are the plain 404', async () => {
    const at = await site();
    await setFeatures(at.t.tenantId, { 'sites.forms': false });
    const off = createSiteApp({ routes: formRoutes({ door }), now: () => Date.now() });
    const body = new URLSearchParams({ ...placed(placeOf(at)), ...ALVA }).toString();
    const sent = await ask(off, `https://${at.host}/_s/form`, { method: 'POST', body });
    const thanks = await ask(off, `https://${at.host}${SENT_TO}`);
    expect([sent.status, thanks.status]).toEqual([404, 404]);
  });
});

describe('what the answer tells', () => {
  it('a suspect sending gets the very same answer; only the entry knows', async () => {
    const at = await site();
    const fields = () => ({ ...placed(placeOf(at)), ...ALVA });
    await isSent(await post(at, { ...fields(), _ticket: ticket(at) }));
    // The trust of the site is used up: who has no script cannot solve a sum and is let through.
    counters.full = 'trust-site';
    const question = await pageOf(await post(at, fields()));
    clock.ahead += 3_000;
    await isSent(await press(at, question));
    expect((await entriesOf(at)).map(({ suspect }) => suspect)).toEqual([false, true]);
  });

  it('a lead with this address changes neither the answer nor the number of statements', async () => {
    const { tenantId, db, schema, bindings } = await inboxTenant('siteform');
    tenants.add(tenantId);
    const { typeId, fields } = bindings.lead;
    const email = 'known@home.example.test';
    const records = createRecordStore({
      db,
      schema,
      policy: systemPolicy(),
      actor: { userId: null, staffId: null, requestId: 'site-form-test' },
    });
    const lead = await records.create(typeId, {
      values: { [fields.name]: 'Known Exempel', [fields.email]: email },
    });
    const at = await site(undefined, {
      t: { ...here.t, tenantId } as Online['t'],
    });
    const sent = async (address: string): Promise<[number, unknown]> => {
      const form = { ...placed(placeOf(at)), ...ALVA, email: address, _ticket: ticket(at) };
      let answer: unknown;
      const statements = await countStatements(async () => {
        const got = await post(at, form);
        answer = [got.status, await got.text(), headersOf(got)];
      });
      return [statements, answer];
    };
    await sent('first@home.example.test'); // what the process keeps is kept now
    const [known, unknown] = [await sent(email), await sent('nobody@home.example.test')];
    expect(known).toEqual(unknown);
    expect(known[0]).toBeGreaterThan(5);
    expect(known[1]).toEqual([303, '', expect.anything()]);
    expect(await entriesOf(at)).toHaveLength(3);
    expect(await records.get(typeId, lead.id)).toMatchObject({ version: lead.version });
  });

  it('what was typed, the `Referer` and the query stand in the entry alone, and in no header', async () => {
    const at = await site();
    const said: string[] = [];
    const listen = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...words) => void said.push(words.join(' '))),
    );
    const typed = {
      name: 'Zqname',
      email: 'zqmail@home.example.test',
      phone: '+46701234567',
      message: 'zqmessage',
      extra: 'zqextra',
    };
    const marks = ['zqname', 'zqmail', '701234567', 'zqmessage', 'zqextra', 'zqcampaign', 'zqask'];
    const query = '?p=zqask&l=zqask&zqask=1';
    const referer = `https://${at.host}/contact?utm_source=zqcampaign&gclid=zqask`;
    const fields = { ...placed(placeOf(at)), ...typed };
    const answers: Response[] = [];
    try {
      const question = await post(at, fields, { query, referer });
      answers.push(question.clone());
      clock.ahead += 3_000;
      const wrong = { ...fields, email: 'zqmail', _ticket: ticket(at) };
      answers.push(await post(at, wrong, { query, referer }));
      answers.push(await post(at, wrong, { query, referer, accept: SCRIPT }));
      answers.push(await press(at, await pageOf(question)));
      const used = { ...fields, _ticket: ticket(at) };
      for (const message of ['zqmessage', 'zqmessage', 'zqmessage other']) {
        answers.push(await post(at, { ...used, message }, { query, referer }));
      }
      answers.push(await ask(app, `https://${at.host}/_s/form/sent${query}`));
    } finally {
      for (const spy of listen) spy.mockRestore();
    }
    expect(answers.map(({ status }) => status)).toEqual([200, 422, 422, 303, 303, 303, 200, 200]);
    const has = (text: string) => marks.filter((mark) => text.toLowerCase().includes(mark));
    for (const answer of answers) expect(has(JSON.stringify(headersOf(answer)))).toEqual([]);
    expect(has(await (answers.at(-1) as Response).text())).toEqual([]);
    expect(has(JSON.stringify([said, reported]))).toEqual([]);

    const found: string[] = [];
    await withConn('migrator', at.t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [at.t.tenantId]);
      for (const table of Object.keys(TENANT_TABLES)) {
        const [row] = await c.query<{ n: number }>(
          `select count(*)::int as n from tenant."${table}" x
            where x.tenant_id = $1::uuid and lower(to_jsonb(x)::text) like any($2::text[])`,
          [at.t.tenantId, marks.map((mark) => `%${mark}%`)],
        );
        if (row?.n) found.push(table);
      }
      await c.query('rollback');
    });
    expect(found).toEqual(['site_entries']);
    const entries = JSON.stringify(await entriesOf(at));
    // Of the address only the page and its campaign; of an unknown field nothing.
    expect(has(entries)).toEqual(marks.filter((mark) => !['zqextra', 'zqask'].includes(mark)));
  });
});

describe('where it was sent from', () => {
  const landing = async (at: Online, over: Way, fields: Typed = {}) => {
    await isSent(
      await post(at, { ...placed(placeOf(at)), ...ALVA, ...fields, _ticket: ticket(at) }, over),
    );
    return (await entriesOf(at)).at(-1)?.landing;
  };

  it('is the `Referer` of the site’s own host, or what its answer page carried', async () => {
    const at = await site();
    const own = `https://${at.host}`;
    const answered = { referer: `${own}/_s/form?p=contact&l=en` };
    expect(await landing(at, { referer: `${own}/contact` })).toBe('/contact');
    expect(await landing(at, { referer: null })).toBeNull();
    expect(await landing(at, { referer: 'https://evil.example.test/contact' })).toBeNull();
    expect(await landing(at, { referer: 'no address' })).toBeNull();
    expect(await landing(at, answered, { from: `${own}/contact?utm_source=a` })).toBe(
      '/contact?utm_source=a',
    );
    for (const from of ['https://evil.example.test/x', `${own}/_s/form`, 'javascript:x', '']) {
      expect(await landing(at, answered, { from }), from).toBeNull();
    }
    // Only an answer page may say it.
    expect(await landing(at, { referer: `${own}/contact` }, { from: `${own}/other` })).toBe(
      '/contact',
    );
  });

  it('with a visitor who agreed: the visitor and the whole address; taken back: cut', async () => {
    const visitors = fakeVisitors();
    try {
      const at = await site();
      const visitorId = newId();
      await visitors.add(at.siteId, visitorId);
      const way = {
        referer: `https://${at.host}/contact?gclid=Click1&utm_source=a`,
        headers: { [FAKE_VISITOR_HEADER]: visitorId },
      };
      expect(await landing(at, way)).toBe(way.referer);
      expect(await entriesOf(at)).toMatchObject([{ visitor_id: visitorId, consent: 'granted' }]);
      const db = getTenantDb(at.t.tenantId);
      await visitors.takeBack(db, { siteId: at.siteId, visitorId, all: false });
      expect(await landing(at, way)).toBe('/contact?utm_source=a');
      expect((await entriesOf(at)).map(({ consent }) => consent)).toEqual(['denied', 'denied']);
    } finally {
      visitors.restore();
    }
  });

  it('a `denied` entry has no address or a cut one, as the table asks, and a later sending changes none', async () => {
    const visitors = fakeVisitors();
    try {
      const at = await site();
      const visitorId = newId();
      await visitors.add(at.siteId, visitorId);
      const db = getTenantDb(at.t.tenantId);
      await visitors.takeBack(db, { siteId: at.siteId, visitorId, all: false });
      const own = `https://${at.host}`;
      const headers = { [FAKE_VISITOR_HEADER]: visitorId };
      const addresses = [
        `${own}/contact?gclid=Click1&utm_source=a%20b%26c&UTM_x1=%23&fbclid=2#part`,
        `${own}//evil.example.test/a%20b/../c?utm_source=%22%3E&utm_source=b`,
        `${own}/?utm_=none&utm_a-b=none&utm_id=`,
        `${own}/${'%C3%A5'.repeat(400)}?utm_source=${'x'.repeat(1_900)}`,
        `https://user:word@${at.host}/contact?q=x`,
      ];
      for (const referer of addresses) {
        expect(await landing(at, { referer, headers })).toMatch(/^\//);
        // The same carried by an answer page.
        const answered = { referer: `${own}/_s/form`, headers };
        expect(await landing(at, answered, { from: referer })).toMatch(/^\//);
      }
      expect(await landing(at, { referer: 'https://evil.example.test/x', headers })).toBeNull();

      // The check `site_entries_denied_landing` of migration 4510.
      const fits = `^/([^/?#[:space:]][^?#[:space:]]*)?([?][Uu][Tt][Mm]_[A-Za-z0-9_]{1,40}=[^&#[:space:]]*(&[Uu][Tt][Mm]_[A-Za-z0-9_]{1,40}=[^&#[:space:]]*)*)?$`;
      const rows = await rowsOf<{ consent: string; fits: boolean | null }>(
        at.t,
        `select consent, landing ~ $2 as fits from tenant.site_entries
          where tenant_id = $1::uuid order by id`,
        [at.t.tenantId, fits],
      );
      expect(rows).toEqual([
        ...Array(addresses.length * 2).fill({ consent: 'denied', fits: true }),
        { consent: 'denied', fits: null },
      ]);

      // The visitor agrees again and the same words come once more: the stored entry stays as it is.
      const words = { ...placed(placeOf(at)), ...ALVA, _ticket: ticket(at) };
      const way = { referer: addresses[0] ?? '', headers };
      await isSent(await post(at, words, way));
      const before = await entriesOf(at);
      await visitors.add(at.siteId, visitorId);
      await isSent(await post(at, words, way));
      expect(await entriesOf(at)).toEqual(before);
      expect(before.at(-1)?.consent).toBe('denied');
    } finally {
      visitors.restore();
    }
  });
});

describe('the page that thanks', () => {
  const thanks = (query: string, at = here) =>
    ask(app, `https://${at.host}/_s/form/sent${query}`).then(async (answer) => {
      expect(answer.status, query).toBe(200);
      expect(headersOf(answer), query).toEqual(PAGE_HEADERS);
      return pageOf(answer);
    });

  it('looks page and language up, else takes the first; it shows nothing of its address', async () => {
    const swedish = await thanks('?p=contact&l=sv');
    expect(swedish.html).toContain('<html lang="sv"');
    for (const query of ['', '?p=nowhere&l=xx', '?p=<b>zq7</b>&l="><script>zq7', '?p=__proto__']) {
      const page = await thanks(query);
      expect(page.html).toContain('<html lang="en"');
      expect(page.html).not.toContain('zq7');
      // The front page has no form, so the words are those of our catalog.
      expect(page.text).toContain('Thank you. What you wrote has been sent.');
      expect(page.h1).toHaveLength(1);
      expect(page.links).toContain(`https://${here.host}/`);
    }
  });

  it('on a page that also holds the legal details the links to them stay', async () => {
    const at = await site((doc) => {
      // A site of one page, as most are.
      const sections = doc.pages.flatMap((page) =>
        page.sections.filter(({ part }) => part === 'form' || part === 'legal'),
      );
      const [front] = doc.pages;
      Object.assign(doc, { pages: [{ ...front, sections }], nav: [], footer: [] });
    });
    const place = placeOf(at, { pageKey: example('consultancy').pages[0]?.key ?? '' });
    const page = await pageOf(await post(at, { ...placed(place), ...ALVA }));
    expect(page.form?.fields).toMatchObject(ALVA);
    const own = `https://${at.host}/`;
    // The name, the link beside the button, the footer.
    expect(page.links.filter((to) => to === own).length).toBeGreaterThanOrEqual(3);
  });
});

describe('hostile words', () => {
  it('stay words on the page that answers', async () => {
    const hostile = '"><script>alert(1)</script><img src=x onerror=alert(1)>';
    const message = `</textarea><form action=https://evil.example.test>${hostile}`;
    const fields = { ...placed(placeOf(here)), ...ALVA, name: hostile, message };
    const page = await pageOf(await post(here, fields));
    expect(page.form).toMatchObject({
      action: '/_s/form?p=contact&l=en',
      fields: { name: hostile, message },
    });
    const root = parseDocument(page.html).children;
    expect(DomUtils.getElementsByTagName('form', root)).toHaveLength(1);
    const scripts = DomUtils.getElementsByTagName('script', root);
    expect(scripts.every((e) => !DomUtils.textContent(e).includes('alert'))).toBe(true);
    expect(page.html).not.toContain('<img src=x');
  });
});

describe('a company’s own questions', () => {
  const words = (en: string, sv: string) => ({ en, sv });
  const asked = () =>
    site((doc) => {
      formIn(doc).content.questions = [
        {
          kind: 'choice',
          label: words('About', 'Gäller'),
          required: true,
          options: [words('A roof', 'Ett tak'), words('A door', 'En dörr')],
        },
        { kind: 'yesNo', label: words('Urgent?', 'Bråttom?'), required: false, options: null },
      ];
    });

  it('the chosen number is stored as the words of the page it was sent from', async () => {
    const at = await asked();
    const fields = { ...placed(placeOf(at)), ...ALVA, q1: '2', q2: 'yes' };
    const answer = await post(
      at,
      { ...fields, _ticket: ticket(at) },
      { accept: SCRIPT, referer: `https://${at.host}/sv/contact` },
    );
    expect([answer.status, await answer.json()]).toEqual([200, { state: 'sent' }]);
    const [entry] = await entriesOf(at);
    expect(entry?.answers.items).toEqual([
      { label: 'Gäller', kind: 'choice', value: 'En dörr' },
      { label: 'Bråttom?', kind: 'yesNo', value: true },
      { label: 'message', kind: 'message', value: ALVA.message },
    ]);
  });

  it('a number the version shown does not have is refused beside the field', async () => {
    const at = await asked();
    for (const q1 of ['3', 'A roof', '']) {
      const fields = { ...placed(placeOf(at)), ...ALVA, q1, _ticket: ticket(at) };
      const answer = await post(at, fields, { accept: SCRIPT });
      expect(answer.status).toBe(422);
      expect(await answer.json()).toEqual({
        state: 'errors',
        errors: [{ field: 'q1', code: q1 === '' ? 'required' : 'bad_choice' }],
      });
    }
    expect(await entriesOf(at)).toEqual([]);
  });

  it('a version that no longer offers it judges what its own page sends', async () => {
    const at = await asked();
    const doc = example('consultancy');
    const later = await putVersion(at.t, at.siteId, doc, { number: 2, live: false });
    // The later version has no question: nothing of `q1` is looked at there.
    const place = placeOf(at, { versionId: later.versionId });
    await isSent(
      await post(at, { ...placed(place), ...ALVA, q1: '1', _ticket: ticket(at, place) }),
    );
    const [entry] = await entriesOf(at);
    expect(entry?.answers.items).toEqual([
      { label: 'message', kind: 'message', value: ALVA.message },
    ]);
  });
});

describe('the limit of the route', () => {
  it('is that of the ticket route: then 429, no statement and no page', async () => {
    const at = await site();
    const own = newApp();
    const send = (address: string) =>
      ask(own, `https://${at.host}/_s/form`, {
        method: 'POST',
        headers: {
          accept: BROWSER,
          origin: `https://${at.host}`,
          'content-type': 'application/x-www-form-urlencoded',
          'x-forwarded-for': address,
        },
        body: new URLSearchParams({ ...placed(placeOf(at)), ...ALVA }).toString(),
      });
    for (let sent = 0; sent < TICKET_LIMIT.max; sent += 1) {
      expect((await send('10.9.9.9')).status).toBe(200);
    }
    let over: Response | undefined;
    const statements = await countStatements(async () => {
      over = await send('10.9.9.9');
    });
    expect(over?.status).toBe(429);
    expect(over?.headers.has('retry-after')).toBe(true);
    expect(await over?.text()).not.toContain('<');
    expect(statements).toEqual(await countStatements(async () => {}));
    // Another address is not held, and neither is the person who sends and corrects a few times.
    expect((await send('10.9.9.10')).status).toBe(200);
  });
});
