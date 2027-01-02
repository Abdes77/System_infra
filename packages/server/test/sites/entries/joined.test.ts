// A form on a page and a lead in the CRM, both halves together (track TWS8, step S02m): a person
// fills in a form with questions, sends it over the real app and the door's own counters, and the
// queue's own runner makes the lead. Each half has its own files (form.test.ts, lead.test.ts,
// erase.test.ts); here stands what only both together can show. Tenants of this file only; everybody
// is made up.
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, setLogFlagClock } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import ar from '../../../../site/locales/ar.json' with { type: 'json' };
import en from '../../../../site/locales/en.json' with { type: 'json' };
import sv from '../../../../site/locales/sv.json' with { type: 'json' };
import { registerServerJobs } from '../../../src/index.ts';
import { createSiteApp } from '../../../src/sites/app.ts';
import type { DoorDeps } from '../../../src/sites/door/index.ts';
import { DOOR_RULES, lineOf } from '../../../src/sites/door/rules.ts';
import { ENTRY_KEPT_MONTHS, SUSPECT_KEPT_DAYS } from '../../../src/sites/entries/clean-job.ts';
import { forgetDays } from '../../../src/sites/entries/day.ts';
import { formRoutes } from '../../../src/sites/entries/form.ts';
import { PREVIEW_PATH } from '../../../src/sites/preview.ts';
import { FAKE_VISITOR_HEADER, fakeVisitors } from '../../../src/sites/testing.ts';
import { countStatements } from '../../support/statements.ts';
import { env } from '../door/support.ts';
import { outcomesOf } from '../seams-support.ts';
import { ask, example, linkTo, type Online, onlineSite } from '../serve-support.ts';
import {
  chooseUnpaid,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
} from '../support.ts';
import { emptyRecord, erase, expectErased } from './erase-support.ts';
import {
  BROWSER,
  type Entry,
  formSender,
  pageOf,
  placed,
  SCRIPT,
  siteEntriesOf,
  type Typed,
  ticket,
  type Way,
} from './form-support.ts';
import {
  type LeadSide,
  leadSide,
  leadsOf,
  leadsWith,
  type Someone,
  someone,
  spaced,
  staffLead,
  work,
} from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** A workspace whose website has a page with a form and a company's own questions. */
interface Joined extends LeadSide {
  at: Online;
}
const tenants: string[] = [];
async function joined(): Promise<Joined> {
  const side = await leadSide();
  tenants.push(side.t.tenantId);
  await setFeatures(side.t.tenantId, { 'sites.core': true, 'sites.forms': true });
  const at = await onlineSite(example('craftsman'), { t: side.t });
  return { ...side, at, site: { ...side.site, siteId: at.siteId, versionId: at.versionId } };
}
/** The app as the site process makes it; `count` stands for the door's tables where it is given. */
const newApp = (door: DoorDeps = {}, now = () => Date.now()) =>
  createSiteApp({ routes: formRoutes({ door: { env, ...door } }), now });
let app: ReturnType<typeof newApp>;
let usual: typeof app;
// The counters of an address outlive a run of this file: each run has addresses of its own.
const run = [0, 1].map((n) =>
  Number.parseInt(
    newId()
      .slice(-4 + 2 * n)
      .slice(0, 2),
    16,
  ),
);
const { post, press } = formSender(() => app, `10.${run[0]}`);

let a: Joined;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  a = await joined();
  usual = newApp();
}, 60_000);
beforeEach(() => {
  app = usual;
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await removeSiteNames();
  await removeUnpaidChoices();
  for (const tenantId of tenants) await purgeTenant(tenantId);
});

const PLACE = { pageKey: 'contact', sectionId: 'contact-form' };
const SENT = '/_s/form/sent?p=contact&l=sv';
/** What somebody fills in: the company's questions, and a message. */
const filled = (who: Someone): Typed => ({
  ...who,
  q1: '2',
  q2: 'Uppsala zq-town',
  q3: '2027-03-15',
  message: 'The stairs creak, zq-words.',
});
/** One sending of the page's script or of a browser that fetched a ticket before. */
const sending = ({ at }: Joined, who: Someone, over: Typed = {}): Typed => {
  const place = { versionId: at.versionId, ...PLACE };
  return { ...placed(place), ...filled(who), _ticket: ticket(at, place), ...over };
};
const send = (side: Joined, fields: Typed, way: Way = {}) =>
  post(side.at, fields, { referer: `https://${side.at.host}/kontakt?utm_source=paper`, ...way });
async function isSent(answer: Response): Promise<void> {
  expect([answer.status, answer.headers.get('location')]).toEqual([303, SENT]);
}
const entriesFor = async (side: Joined, who: Someone): Promise<Entry[]> =>
  (await siteEntriesOf(side.at)).filter((entry) => entry.answers?.person.email === who.email);
/** The one entry of this person is done, with one lead and one outcome; the ids. */
async function expectOneLead(side: Joined, who: Someone): Promise<Entry> {
  const entries = await entriesFor(side, who);
  expect(entries).toMatchObject([{ state: 'done', error_code: null, suspect: false }]);
  const [entry] = entries as [Entry];
  const leads = await leadsWith(side, who.email);
  expect(leads).toMatchObject([
    {
      id: entry.record_id,
      version: 1,
      values: { [side.ids.name]: who.name, [side.ids.email]: who.email },
    },
  ]);
  const outcomes = (await outcomesOf(side.t)).filter((o) => o.source_id === entry.id);
  expect(outcomes).toMatchObject([
    { via: 'form', kind: 'lead', lead_type_id: side.ids.typeId, lead_record_id: entry.record_id },
  ]);
  return entry;
}

describe('a form on a page becomes a lead', { timeout: 30_000 }, () => {
  it('filled in without script, as the page has it: the questions, the button, one lead, one outcome', async () => {
    const who = someone();
    const own = `https://${a.at.host}`;
    const contact = await pageOf(await ask(app, `${own}/kontakt`));
    expect(contact.form?.action).toMatch(/^\/_s\/form/);
    expect(Object.keys(contact.form?.fields ?? {})).toEqual(
      expect.arrayContaining(['name', 'email', 'phone', 'q1', 'q2', 'q3', 'message']),
    );
    // Without script there is no ticket yet: the door asks once more, with the words as they were.
    const way = { referer: `${own}/kontakt?utm_source=paper` };
    let clock = 0;
    const real = app;
    app = newApp({ now: () => Date.now() + clock });
    try {
      const again = await pageOf(await press(a.at, contact, filled(who), way));
      expect(again.form?.fields).toMatchObject(filled(who));
      expect(await entriesFor(a, who)).toEqual([]);
      clock = 3_000;
      await isSent(await press(a.at, again));
    } finally {
      app = real;
    }
    expect(await leadsWith(a, who.email)).toEqual([]);
    expect((await work(a)).map((run) => run.outcome)).toEqual(['done']);
    const entry = await expectOneLead(a, who);
    expect(entry.answers.items).toEqual([
      { label: 'Vad gäller det?', kind: 'choice', value: 'Trappa' },
      { label: 'Vilken ort?', kind: 'text', value: 'Uppsala zq-town' },
      { label: 'När vill du ha det klart?', kind: 'date', value: '2027-03-15' },
      { label: 'message', kind: 'message', value: 'The stairs creak, zq-words.' },
    ]);
    expect(await work(a)).toEqual([]);
  });

  it.each([
    ['one after the other', BROWSER],
    ['at once', SCRIPT],
  ])('the same sending twice, %s: one entry, one lead, one outcome', async (how, accept) => {
    const who = someone();
    const fields = sending(a, who);
    const once = () => send(a, fields, { accept });
    const answers =
      how === 'at once' ? await Promise.all([once(), once()]) : [await once(), await once()];
    for (const answer of answers) expect(answer.status).toBe(accept === SCRIPT ? 200 : 303);
    await work(a);
    // Once more after the lead is there: a page loaded again the next morning.
    expect((await send(a, fields, { accept })).status).toBe(accept === SCRIPT ? 200 : 303);
    await work(a);
    await expectOneLead(a, who);
  });

  it('corrected words with a used ticket are asked about, and are then a second entry of one lead', async () => {
    const who = someone();
    const fields = sending(a, who);
    await isSent(await send(a, fields));
    await work(a);
    const entry = await expectOneLead(a, who);
    const corrected = { ...fields, q2: 'Västerås' };
    const answer = await send(a, corrected);
    expect(answer.status).toBe(200);
    const page = await pageOf(answer);
    expect(page.form?.fields).toMatchObject({ q2: 'Västerås', name: who.name });
    expect(page.form?.fields._ticket).not.toBe(fields._ticket);
    expect(await entriesFor(a, who)).toHaveLength(1);
    const real = app;
    app = newApp({ now: () => Date.now() + 3_000 });
    try {
      await isSent(await press(a.at, page));
    } finally {
      app = real;
    }
    await work(a);
    const both = await entriesFor(a, who);
    expect(both).toMatchObject([
      { id: entry.id, state: 'done', record_id: entry.record_id },
      { state: 'done', record_id: entry.record_id },
    ]);
    expect(await leadsWith(a, who.email)).toHaveLength(1);
  });

  it('a suspect one is stored, answered as any other, and makes no lead and no outcome', async () => {
    // The site's trust is used up: who has no script cannot solve a sum and is let through.
    const side = await joined();
    const who = someone();
    const real = app;
    let clock = 0;
    app = newApp({
      now: () => Date.now() + clock,
      count: async (key, rule) => {
        const allowed = !key.includes('trust-site');
        return { allowed, count: allowed ? 1 : rule.max + 1, retryAfter: allowed ? null : 60 };
      },
    });
    try {
      const { _ticket, ...fields } = sending(side, who);
      const question = await pageOf(await send(side, fields));
      clock = 3_000;
      await isSent(await press(side.at, question));
    } finally {
      app = real;
    }
    await work(side);
    expect(await entriesFor(side, who)).toMatchObject([
      { suspect: true, state: 'received', record_id: null, lead_command_id: null },
    ]);
    expect(await leadsOf(side)).toEqual([]);
    expect(await outcomesOf(side.t)).toEqual([]);
  });
});

describe('where a site takes nothing, and where it still does', { timeout: 30_000 }, () => {
  it('one only looked at, and a preview: no entry, no job, no lead', async () => {
    const side = await joined();
    const { tenantId } = side.t;
    const who = someone();
    const real = app;
    await chooseUnpaid(tenantId, 'keep');
    await setOverdue(tenantId, 31);
    app = newApp();
    try {
      for (const accept of [BROWSER, SCRIPT]) {
        expect((await send(side, sending(side, who), { accept })).status).toBe(403);
      }
    } finally {
      app = real;
      await setOverdue(tenantId, null);
      await chooseUnpaid(tenantId, undefined);
    }
    const token = await linkTo(side.t, side.at.versionId);
    const preview = await ask(app, `https://${side.at.host}${PREVIEW_PATH}${token}/_s/form`, {
      method: 'POST',
      headers: { origin: 'null', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(sending(side, who)).toString(),
    });
    expect(preview.status).toBe(404);
    const fromPreview = await send(side, sending(side, who), {
      referer: null,
      headers: { origin: 'null' },
    });
    expect(fromPreview.status).toBe(403);
    expect(await work(side)).toEqual([]);
    expect(await siteEntriesOf(side.at)).toEqual([]);
    expect(await leadsOf(side)).toEqual([]);
  });

  it('a workspace in the stage `restricted` takes the form and gets its lead', async () => {
    const side = await joined();
    const who = someone();
    const real = app;
    await setOverdue(side.t.tenantId, 15);
    app = newApp();
    try {
      await isSent(await send(side, sending(side, who)));
      await work(side);
      await expectOneLead(side, who);
    } finally {
      app = real;
      await setOverdue(side.t.tenantId, null);
    }
  });
});

describe('between the answer "sent" and the job', { timeout: 30_000 }, () => {
  it('a person erased: no lead comes back, and nothing they wrote stands there', async () => {
    const who = someone();
    await isSent(await send(a, sending(a, who)));
    await work(a);
    const first = await expectOneLead(a, who);
    await isSent(await send(a, sending(a, who)));
    const second = (await entriesFor(a, who)).find((entry) => entry.id !== first.id) as Entry;
    const leadId = first.record_id as string;
    const leads = (await leadsOf(a)).length;
    await erase(a, leadId, { after: emptyRecord(a, leadId) });
    await work(a);
    await expectErased(a, first.id, 'done');
    await expectErased(a, second.id);
    expect(await leadsWith(a, who.email)).toEqual([]);
    expect(await leadsOf(a)).toHaveLength(leads);
  });

  it.each([
    ['taken back', false],
    ['and the visitor deleted', true],
  ])('a consent %s: the lead comes, with nothing the consent had allowed', async (_how, all) => {
    const visitors = fakeVisitors();
    try {
      const who = someone();
      const visitorId = newId();
      await visitors.add(a.at.siteId, visitorId);
      const referer = `https://${a.at.host}/kontakt?utm_source=paper&gclid=Click987`;
      const headers = { [FAKE_VISITOR_HEADER]: visitorId };
      await isSent(await send(a, sending(a, who), { referer, headers }));
      expect(await entriesFor(a, who)).toMatchObject([
        { visitor_id: visitorId, landing: referer, consent: 'granted' },
      ]);
      await visitors.takeBack(a.db, { siteId: a.at.siteId, visitorId, all });
      await work(a);
      const entry = await expectOneLead(a, who);
      const [outcome] = (await outcomesOf(a.t)).filter((o) => o.source_id === entry.id);
      const left = all
        ? { visitor_id: null, landing: null }
        : { visitor_id: visitorId, landing: '/kontakt?utm_source=paper' };
      expect(outcome).toMatchObject({ consent: 'denied', ...left });
      expect(JSON.stringify([entry, outcome])).not.toContain('Click987');
    } finally {
      visitors.restore();
    }
  });
});

describe('the answer to the sender', { timeout: 30_000 }, () => {
  it.each([BROWSER, SCRIPT])(
    'is the same, after the same work, whoever is known here already (%s)',
    async (accept) => {
      // What the process keeps of a site runs out by its clock, the same for everybody: it stands here.
      // So does which outbox is written, which is asked again every 30 seconds by a clock of its own.
      const side = await joined();
      const still = Date.now();
      setLogFlagClock(() => still);
      onTestFinished(() => setLogFlagClock(null));
      app = newApp({}, () => still);
      const known = {
        email: someone(),
        phone: someone(),
        waiting: someone(),
        erased: someone(),
        nobody: someone(),
      };
      await staffLead(side, { email: known.email.email });
      await staffLead(side, { phone: known.phone.phone });
      await isSent(await send(side, sending(side, known.erased)));
      await work(side);
      const gone = (await expectOneLead(side, known.erased)).record_id as string;
      await erase(side, gone, { after: emptyRecord(side, gone) });
      await work(side);
      await isSent(await send(side, sending(side, known.waiting)));

      await send(side, sending(side, someone()), { accept });
      const seen: Record<string, unknown> = {};
      for (const [name, who] of Object.entries(known)) {
        // As people write a number, so the known one is found by another way than its own text.
        const fields = sending(side, { ...who, phone: spaced(who.phone) });
        let answer: Response | undefined;
        // The day's limit is kept for 20 seconds by a clock of its own (`day.ts`): each one reads it anew.
        forgetDays();
        const statements = await countStatements(async () => {
          answer = await send(side, fields, { accept });
        });
        const headers = Object.fromEntries(answer?.headers ?? []);
        seen[name] = [answer?.status, headers, await answer?.text(), statements];
      }
      for (const one of Object.values(seen)) expect(one).toEqual(seen.nobody);
      // The thanks name nobody either: its address is the same for everybody.
      const thanks = await pageOf(await ask(app, `https://${side.at.host}${SENT}`));
      for (const word of [known.nobody.name, 'zq-']) expect(thanks.html).not.toContain(word);
    },
  );

  it('a person two companies know: each gets a lead of its own and nothing of the other', async () => {
    const b = await joined();
    const who = someone();
    await isSent(await send(a, sending(a, who, { q2: 'For a zq-first' })));
    await isSent(await send(b, sending(b, who, { q2: 'For b zq-second' })));
    await work(a);
    await work(b);
    const [inA, inB] = [await expectOneLead(a, who), await expectOneLead(b, who)];
    expect(inA.record_id).not.toBe(inB.record_id);
    expect(JSON.stringify([await siteEntriesOf(a.at), await leadsOf(a)])).not.toContain(
      'zq-second',
    );
    expect(JSON.stringify([await siteEntriesOf(b.at), await leadsOf(b)])).not.toContain('zq-first');
    // A ticket of one site opens nothing on the other, which then asks for its own.
    const before = (await siteEntriesOf(b.at)).length;
    const strange = await send(b, sending(a, who), { accept: SCRIPT });
    expect([strange.status, await strange.text()]).not.toEqual([200, '{"state":"sent"}']);
    expect(await siteEntriesOf(b.at)).toHaveLength(before);
  });
});

describe('the rule of the door and what the page says', { timeout: 30_000 }, () => {
  it('is that of Q45.811, and the eleventh of one address within the hour is a page, stored nowhere', async () => {
    expect(DOOR_RULES.filter((rule) => rule.name === 'form')).toEqual([
      {
        name: 'form',
        perAddress: { window: 3600, max: 10 },
        perSite: { window: 3600, max: 2000 },
        proofAfter: 30,
        usedBy: 'caller',
      },
    ]);
    const side = await joined();
    const { perAddress } = lineOf('form', {}) ?? {};
    const headers = { 'x-forwarded-for': `172.20.${run.join('.')}` };
    for (let sent = 0; sent < (perAddress?.max ?? 0); sent += 1) {
      await isSent(await send(side, sending(side, someone()), { headers }));
    }
    const over = await send(side, sending(side, someone()), { headers });
    expect(over.status).toBe(429);
    expect((await pageOf(over)).text).toContain(sv['form.tooMany']);
    expect(await siteEntriesOf(side.at)).toHaveLength(10);
  });

  it('the privacy text names the months the cleaning job keeps an entry without a lead', () => {
    expect([ENTRY_KEPT_MONTHS, SUSPECT_KEPT_DAYS]).toEqual([12, 30]);
    for (const catalog of [en, sv, ar]) {
      expect(catalog['legal.form.keep'].match(/\d+/g)).toEqual([String(ENTRY_KEPT_MONTHS)]);
    }
  });
});
