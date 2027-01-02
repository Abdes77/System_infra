// How many bookings a website takes from strangers (track TWS2, step S02; packages/server/src/sites/
// booking/ceilings.ts, stored.ts), over the real app: each number at it and one above it, with the entry
// that is stored for either; that no address, network or person uses up the day of a website; the
// company's own number, and that it is told once; what is stored of an attempt that takes no time; and the
// sum a script is asked for once a part of the day is taken. The door counts in memory, on a clock the
// test moves. Companies of this file only.
import { OUTBOX_SOURCE } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import sv from '../../../../site/locales/sv.json' with { type: 'json' };
import { createSiteApp } from '../../../src/sites/app.ts';
import {
  ATTEMPTS_A_DAY,
  BOOKINGS_A_DAY,
  BOOKINGS_AN_HOUR,
  forgetBookingDays,
  TIMES_A_DAY,
} from '../../../src/sites/booking/ceilings.ts';
import { bookingRoutes } from '../../../src/sites/booking/routes.ts';
import { newBookingCookie } from '../../../src/sites/booking/token.ts';
import { type DoorDeps, DoorUnavailable } from '../../../src/sites/door/index.ts';
import { registerSites } from '../../../src/sites/register.ts';
import { asMigrator, type ScheduleTenant } from '../../schedule/support.ts';
import { env, fakeCounts, proofOf } from '../door/support.ts';
import { read, siteEntriesOf } from '../entries/form-support.ts';
import { outcomesOf } from '../seams-support.ts';
import { chooseForPlan, removeSiteNames, removeUnpaidChoices, setFeatures } from '../support.ts';
import {
  type BookingSite,
  bookingCompany,
  bookingSite,
  keyOf,
  offeredTo,
  placed,
  placeOf,
  type Sent,
  sendTo,
  setPerDay,
  somebody,
  ticketFor,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const fails = vi.hoisted(() => ({ telling: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  return {
    ...original,
    commitChange: async (...args: Parameters<typeof original.commitChange>) => {
      if (fails.telling && args[1].action === 'site.bookings.full') throw new Error('no change');
      return original.commitChange(...args);
    },
  };
});

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const PAGE = 'text/html,application/xhtml+xml';
const clock = { at: Date.parse('2031-03-03T12:00:00Z') };
const now = () => clock.at;
let counts = fakeCounts(now);
/** What the door is made to say: that nobody is trusted, or that the day cannot be counted. */
const table = { distrust: false, dayDown: false };
const door: DoorDeps = {
  env,
  now,
  count: async (key, rule) => {
    if (table.distrust && key.startsWith('door:booking:trust')) {
      return { allowed: false, count: rule.max + 1, retryAfter: 1 };
    }
    if (table.dayDown && key.startsWith('booking-')) throw new DoorUnavailable('a test');
    return counts.count(key, rule);
  },
};
const newApp = () => createSiteApp({ routes: bookingRoutes({ door }), now });
let app: ReturnType<typeof newApp>;

let company: ScheduleTenant;
let at: BookingSite;
beforeAll(async () => {
  registerSites();
  company = await bookingCompany({ open: '00:00', close: '23:30' });
  await setFeatures(company.tenantId, { 'sites.forms': true });
}, 60_000);
// A website and a day of its own for each case.
beforeEach(async () => {
  forgetBookingDays();
  Object.assign(table, { distrust: false, dayDown: false });
  fails.telling = false;
  clock.at = Math.floor(clock.at / DAY + 1) * DAY + DAY / 2;
  counts = fakeCounts(now);
  app = newApp();
  at = await bookingSite(company);
});
afterAll(async () => {
  await removeSiteNames();
  await removeUnpaidChoices();
  await purgeTenant(company.tenantId);
});

let addresses = 0;
const newAddress = (): string => {
  addresses += 1;
  return `10.79.${addresses >> 8}.${addresses & 255}`;
};
type Fields = Record<string, string>;
let times = 0;
/** What a new visitor sends to book a time that nobody else has. */
async function visitor(over: Fields = {}, site = at) {
  times += 1;
  const cookie = newBookingCookie();
  const from = new Date(Date.parse('2031-04-14T04:00:00Z') + times * 30 * MINUTE);
  const [slot = ''] = await offeredTo(site, cookie, from, new Date(clock.at));
  const _ticket = ticketFor(site, 'booking', door);
  return {
    cookie,
    slot,
    fields: { ...placed(placeOf(site)), _ticket, ...somebody(), slot, ...over },
  };
}
const book = (fields: Fields, sent: Sent, site = at) =>
  sendTo(app, site, '/_s/book', fields, { ip: newAddress(), ...sent });
interface Said {
  state: string;
  code?: string;
  challenge?: never;
}
const json = async (answer: Promise<Response>) => (await (await answer).json()) as Said;
/** What a script does: it solves the sum it is asked for and sends again. */
async function asScript(path: string, fields: Fields, sent: Sent, site = at) {
  const from = { ip: newAddress(), ...sent };
  const send = (more: Fields = {}) => json(sendTo(app, site, path, { ...fields, ...more }, from));
  const first = await send();
  if (first.code !== 'proof_needed') return { asked: false, state: first.state ?? first.code };
  const { state } = await send({ _proof: await proofOf(first.challenge as never) });
  return { asked: true, state };
}
/** Books as a new visitor; the state of the answer. */
async function books(sent: Sent = {}, over: Fields = {}, site = at): Promise<string> {
  const { cookie, fields } = await visitor(over, site);
  return (await asScript('/_s/book', fields, { ...sent, cookie }, site)).state;
}
async function several(n: number, sent: () => Sent = () => ({}), over?: () => Fields) {
  const states: string[] = [];
  for (let i = 0; i < n; i += 1) states.push(await books(sent(), over?.()));
  return states;
}
const all = (n: number, state: string): string[] => Array.from({ length: n }, () => state);
/** Uses up a number without asking the website so often. */
const fill = async (piece: string, left: number, max: number) => {
  const key = counts.writes.findLast((one) => one.startsWith(piece));
  if (key === undefined) throw new Error(`nothing was counted for ${piece}`);
  for (let i = 0; i < left; i += 1) await counts.count(key, { window: 86_400, max });
};
/** How the last entry of the website was stored. */
const last = async () => (await siteEntriesOf(at)).at(-1);
const HELD = { kind: 'booking', state: 'received', suspect: false };
const TRIED = { kind: 'booking', state: 'received', suspect: true, outcome_id: null };
const topics = (topic: string): Promise<{ payload: { siteId?: string; over?: string } }[]> =>
  asMigrator(
    company.tenantId,
    `select payload from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid and topic = $2`,
    [company.tenantId, topic],
  );
const told = async () =>
  (await topics('job.sites.bookings.full')).filter(({ payload }) => payload.siteId === at.siteId);

const plain = { accept: PAGE };
/** A person without script whose ticket the page before gave. */
const press = async (fields: Fields, cookie: string, site = at) => {
  const asked = await book({ ...fields, _ticket: '' }, { ...plain, cookie }, site);
  const { form } = read(await asked.text());
  clock.at += 3_000;
  return { ...fields, _ticket: form?.fields._ticket ?? '' };
};

describe('one sender', () => {
  it('an address books 5 an hour, and 5 a day; above it the attempt is stored and nothing is booked', async () => {
    const ip = newAddress();
    expect(await several(BOOKINGS_A_DAY.address, () => ({ ip }))).toEqual(all(5, 'booked'));
    expect(await last()).toMatchObject(HELD);
    const site = counts.writes.filter((key) => key.startsWith('booking-made:site:')).length;
    const outcomes = (await outcomesOf(at.t)).length;
    const one = await visitor();
    const answer = await book(one.fields, { ip, cookie: one.cookie });
    expect([answer.status, await answer.text()]).toEqual([200, '{"state":"call_us"}']);
    expect(answer.headers.get('set-cookie')).toBeNull();
    const entry = await last();
    expect(entry).toMatchObject({ ...TRIED, reference: one.slot });
    expect(entry?.answers.person.email).toBe(one.fields.email);
    expect(JSON.stringify(entry)).not.toContain(keyOf(at, one.cookie));
    expect((await outcomesOf(at.t)).length).toBe(outcomes);
    // The time is still free, and the number of the website is not touched.
    expect(counts.writes.filter((key) => key.startsWith('booking-made:site:'))).toHaveLength(site);
    const [free] = await offeredTo(
      at,
      newBookingCookie(),
      new Date(Date.parse(one.slot)),
      new Date(clock.at),
    );
    expect(free).toBe(one.slot);
    // The hour is over, and the day is not.
    clock.at += 61 * MINUTE;
    expect(await books({ ip })).toBe('call_us');
    expect(await books()).toBe('booked');
    clock.at += DAY;
    expect(await books({ ip })).toBe('booked');
    expect([BOOKINGS_AN_HOUR, BOOKINGS_A_DAY]).toEqual([
      5,
      { address: 5, line: 10, block: 20, person: 3 },
    ]);
  }, 30_000);

  it('the hour is counted beside the day', async () => {
    const ip = newAddress();
    expect(await books({ ip })).toBe('booked');
    await fill('booking-made:hour:', BOOKINGS_AN_HOUR - 2, BOOKINGS_AN_HOUR);
    expect(await books({ ip })).toBe('booked');
    expect(await books({ ip })).toBe('call_us');
    clock.at += 61 * MINUTE;
    expect(await books({ ip })).toBe('booked');
  });

  it('the networks of IPv6 come after the address and before the person and the website', async () => {
    const from = counts.writes.length;
    expect(await books({ ip: '2001:db8:7:100::1' })).toBe('booked');
    const keys = counts.writes.slice(from).filter((key) => key.startsWith('booking-made:'));
    expect(keys.map((key) => key.split(':')[1])).toEqual([
      ...['hour', 'address', 'line', 'block', 'person', 'person', 'site'],
    ]);
    // No key holds an address, a network or a person as text.
    for (const key of keys.slice(0, 6)) expect(key).toMatch(/^booking-made:[a-z]+:[0-9a-f]{32}$/);
    for (const [what, max, full, free] of [
      ['line', BOOKINGS_A_DAY.line, '2001:db8:7:101::1', '2001:db8:7:200::1'],
      ['block', BOOKINGS_A_DAY.block, '2001:db8:7:300::1', '2001:db8:8::1'],
    ] as const) {
      const used = await usedOf(what);
      await fill(`booking-made:${what}:`, max - used - 1, max);
      expect(await books({ ip: full }), what).toBe('booked');
      expect(await books({ ip: full }), what).toBe('call_us');
      expect(await last(), what).toMatchObject(TRIED);
      expect(await books({ ip: free }), what).toBe('booked');
    }
  }, 30_000);
  /** How often the key that was counted last for `what` was counted. */
  const usedOf = async (what: string): Promise<number> => {
    const key = counts.writes.findLast((one) => one.startsWith(`booking-made:${what}:`));
    return counts.writes.filter((one) => one === key).length;
  };
});

describe('one person', () => {
  it.each([
    ['the mailbox', ['a.b@gmail.com', 'ab+1@gmail.com', 'A.B+x@googlemail.com', 'ab@gmail.com']],
    ['the number', ['+46701112233', '0046 70 111 22 33', '070-111 22 33', '+46 (0)70 111 22 33']],
  ])('books 3 a day by %s, from whatever address and however it is written', async (what, ways) => {
    const typed = (value: string): Fields =>
      what === 'the number' ? { phone: value, email: '' } : { email: value, phone: '' };
    const states: string[] = [];
    for (const value of ways) states.push(await books({}, typed(value)));
    expect(states).toEqual([...all(3, 'booked'), 'call_us']);
    expect(await last()).toMatchObject(TRIED);
    // Another person from the same address as before still books, and so does this one tomorrow.
    expect(await books()).toBe('booked');
    clock.at += DAY;
    expect(await books({}, typed(ways[0] ?? ''))).toBe('booked');
  });

  it('with many addresses does not use up the day of the website, nor does one address', async () => {
    await setPerDay(company.tenantId, 4);
    const { email } = somebody();
    expect(await several(8, undefined, () => ({ email }))).toEqual([
      ...all(3, 'booked'),
      ...all(5, 'call_us'),
    ]);
    expect(await books()).toBe('booked');
    // The website's own number.
    expect(await books()).toBe('call_us');
    expect(await last()).toMatchObject(TRIED);
  });
});

describe('the day of a website', () => {
  it('has the number the company sets, else 30, and the company is told once that it is reached', async () => {
    await setPerDay(company.tenantId, 2);
    expect(await several(2)).toEqual(all(2, 'booked'));
    expect(await told()).toEqual([]);
    expect(await several(3)).toEqual(all(3, 'call_us'));
    expect((await siteEntriesOf(at)).map(({ suspect }) => suspect)).toEqual([
      ...[false, false, true, true, true],
    ]);
    const day = new Date(clock.at).toISOString().slice(0, 10);
    expect(await told()).toEqual([{ payload: { siteId: at.siteId, over: day } }]);
    // At another website of the company the day is its own.
    const second = await bookingSite(company);
    expect(await books({}, {}, second)).toBe('booked');
    // Set higher it holds at once.
    await setPerDay(company.tenantId, 6);
    expect(await books()).toBe('booked');
    clock.at += DAY;
    expect(await books()).toBe('booked');
  }, 30_000);

  it('without a number of its own has that of its plan, and without that 30', async () => {
    const bare = await bookingCompany({ open: '00:00', close: '23:30' });
    try {
      const site = await bookingSite(bare);
      expect(await books({}, {}, site)).toBe('booked');
      await fill('booking-made:site:', 28, 30);
      expect(await books({}, {}, site)).toBe('booked');
      expect(await books({}, {}, site)).toBe('call_us');
      // Staff choose for the plan (`chooseForPlan` gives the company a preset of its own).
      await chooseForPlan(bare.tenantId, 'booking.per_day', 40);
      expect(await books({}, {}, site)).toBe('booked');
    } finally {
      await chooseForPlan(bare.tenantId, 'booking.per_day', undefined);
      await purgeTenant(bare.tenantId);
    }
  }, 30_000);

  it('set to 0 takes no booking at all', async () => {
    await setPerDay(company.tenantId, 0);
    expect(await several(2)).toEqual(all(2, 'call_us'));
    expect(await last()).toMatchObject(TRIED);
    expect(await told()).toHaveLength(1);
  });

  it('is told by the next one when the first could not, and the answer is the same', async () => {
    await setPerDay(company.tenantId, 1);
    expect(await books()).toBe('booked');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    fails.telling = true;
    try {
      expect(await books()).toBe('call_us');
      expect(log).toHaveBeenCalledWith('sites.booking.day', {
        ...{ tenantId: company.tenantId, siteId: at.siteId, step: 'tell', kind: 'Error' },
      });
    } finally {
      fails.telling = false;
      log.mockRestore();
    }
    expect(await told()).toEqual([]);
    expect(await several(2)).toEqual(all(2, 'call_us'));
    expect(await told()).toHaveLength(1);
  });

  it('that cannot be counted books nothing and stores nothing; the same once more does', async () => {
    await setPerDay(company.tenantId, 30);
    const one = await visitor();
    table.dayDown = true;
    const answer = await book(one.fields, { cookie: one.cookie });
    expect([answer.status, answer.headers.has('x-door')]).toEqual([503, false]);
    expect(await siteEntriesOf(at)).toEqual([]);
    table.dayDown = false;
    expect((await json(book(one.fields, { cookie: one.cookie }))).state).toBe('booked');
  });
});

describe('an attempt that takes no time', () => {
  it('of a sender the door does not trust is stored as a doubtful form is, and told to the company', async () => {
    await setPerDay(company.tenantId, 30);
    const one = await visitor();
    table.distrust = true;
    const fields = await press(one.fields, one.cookie);
    const waiting = (await topics('job.sites.entries.tell')).length;
    const made = counts.writes.filter((key) => key.startsWith('booking-made:')).length;
    const answer = await book(fields, { ...plain, cookie: one.cookie });
    expect(answer.status).toBe(200);
    expect(read(await answer.text()).text).toContain(sv['booking.callUs']);
    expect(await last()).toMatchObject({ ...TRIED, reference: one.slot });
    expect(await topics('job.sites.entries.tell')).toHaveLength(waiting + 1);
    // He uses up nobody's number.
    expect(counts.writes.filter((key) => key.startsWith('booking-made:'))).toHaveLength(made);
    // The same again, trusted by now: the first answer, and no time.
    table.distrust = false;
    for (const cookie of [one.cookie, newBookingCookie()]) {
      const again = await json(book(fields, { cookie }));
      expect(again).toEqual({ state: 'call_us' });
    }
    expect(await siteEntriesOf(at)).toHaveLength(1);
  });

  it('is stored 50 times a day for a website and no more, with the same answer', async () => {
    await setPerDay(company.tenantId, 0);
    expect(await books()).toBe('call_us');
    await fill('booking-tried:site:', ATTEMPTS_A_DAY - 2, ATTEMPTS_A_DAY);
    expect(await books()).toBe('call_us');
    expect(await siteEntriesOf(at)).toHaveLength(2);
    expect(await several(2)).toEqual(all(2, 'call_us'));
    expect(await siteEntriesOf(at)).toHaveLength(2);
    expect(ATTEMPTS_A_DAY).toBe(50);
    clock.at += DAY;
    expect(await books()).toBe('call_us');
    expect(await siteEntriesOf(at)).toHaveLength(3);
  });

  it('is not stored for a company that cannot open what is sent to its websites', async () => {
    await setPerDay(company.tenantId, 0);
    await setFeatures(company.tenantId, { 'sites.forms': false });
    try {
      app = newApp();
      expect(await books()).toBe('call_us');
      expect(await siteEntriesOf(at)).toEqual([]);
      await setPerDay(company.tenantId, 30);
      expect(await books()).toBe('booked');
    } finally {
      await setFeatures(company.tenantId, { 'sites.forms': true });
    }
  });
});

describe('once a part of the day is taken', () => {
  const script = async (site = at) => {
    const { fields, cookie } = await visitor({}, site);
    return asScript('/_s/book', fields, { cookie }, site);
  };
  /** A person without script: the page asks once, and the button is pressed. */
  const person = async (site = at) => {
    const { fields, cookie, slot } = await visitor({}, site);
    const answer = await book(await press(fields, cookie, site), { ...plain, cookie }, site);
    return { status: answer.status, html: await answer.text(), slot };
  };
  const FREE = { asked: false, state: 'booked' };
  const SOLVED = { asked: true, state: 'booked' };
  const holds = async () =>
    (await asMigrator(company.tenantId, 'select 1 from tenant.schedule_holds')).length;
  /** Takes a part of the day of the website without a question to its door. */
  const taken = async (n: number) => {
    for (let i = 0; i < n; i += 1) {
      const key = `booking-made:site:${at.t.tenantId}:${at.siteId}:${new Date(clock.at).toISOString().slice(0, 10)}`;
      await counts.count(key, { window: 86_400, max: 500 });
    }
  };

  it('below half of the bookings nobody is asked for a sum; from the half on a script solves one for each', async () => {
    await setPerDay(company.tenantId, 6);
    expect(await script()).toEqual(FREE);
    expect((await person()).status).toBe(303);
    // The one that takes the last of the half, and the first after it.
    expect(await script()).toEqual(FREE);
    expect(await script()).toEqual(SOLVED);
    expect(await script(await bookingSite(company))).toEqual(FREE);
    clock.at += DAY;
    expect(await script()).toEqual(FREE);
  }, 30_000);

  it('from the half on a page sending without a sum is kept for the company and told how to reach it', async () => {
    await setPerDay(company.tenantId, 6);
    expect(await several(2)).toEqual(all(2, 'booked'));
    // Just below the half.
    expect((await person()).status).toBe(303);
    expect(await last()).toMatchObject(HELD);

    const before = { holds: await holds(), outcomes: (await outcomesOf(at.t)).length };
    const made = counts.writes.filter((key) => key.startsWith('booking-made:')).length;
    const { status, html, slot } = await person();
    expect(status).toBe(200);
    expect(read(html).text).toContain(sv['booking.callUs']);
    expect(html).toMatch(/href="tel:/);
    expect(html).toMatch(/href="mailto:/);
    expect(await last()).toMatchObject({ ...TRIED, reference: slot });
    expect({ holds: await holds(), outcomes: (await outcomesOf(at.t)).length }).toEqual(before);
    expect(counts.writes.filter((key) => key.startsWith('booking-made:'))).toHaveLength(made);
    // A script that does not solve the sum books nothing either, and nothing is stored.
    const stored = (await siteEntriesOf(at)).length;
    const one = await visitor();
    expect(await json(book(one.fields, { cookie: one.cookie }))).toMatchObject({
      code: 'proof_needed',
    });
    expect((await book(one.fields, { ...plain, cookie: one.cookie })).status).toBe(429);
    expect(await siteEntriesOf(at)).toHaveLength(stored);
    expect(await holds()).toBe(before.holds);

    // Another website of the company, and this one tomorrow.
    expect((await person(await bookingSite(company))).status).toBe(303);
    clock.at += DAY;
    expect((await person()).status).toBe(303);
  }, 30_000);

  it('the same sending of a page again has the first answer, whatever part is taken since', async () => {
    await setPerDay(company.tenantId, 4);
    const { fields, cookie } = await visitor();
    const sent = await press(fields, cookie);
    expect((await book(sent, { ...plain, cookie })).status).toBe(303);
    expect(await several(2)).toEqual(all(2, 'booked'));
    const entries = (await siteEntriesOf(at)).length;
    expect((await book(sent, { ...plain, cookie })).status).toBe(303);
    expect(await siteEntriesOf(at)).toHaveLength(entries);
  });

  it('a company that cannot open what is sent to its websites: the same answer, and nothing stored', async () => {
    await setPerDay(company.tenantId, 2);
    expect(await script()).toEqual(FREE);
    const open = await person();
    await setFeatures(company.tenantId, { 'sites.forms': false });
    try {
      app = newApp();
      const entries = (await siteEntriesOf(at)).length;
      const before = await holds();
      const shut = await person();
      const text = ({ status, html }: typeof shut) => [status, read(html).text];
      expect(text(shut)).toEqual(text(open));
      expect(read(shut.html).text).toContain(sv['booking.callUs']);
      expect(await siteEntriesOf(at)).toHaveLength(entries);
      expect(await holds()).toBe(before);
      expect(await script()).toEqual(SOLVED);
    } finally {
      await setFeatures(company.tenantId, { 'sites.forms': true });
    }
  }, 30_000);

  it('bookings without a sum take the half and no more, also at once and in processes that did not count', async () => {
    await setPerDay(company.tenantId, 6);
    const eight = await Promise.all(Array.from({ length: 8 }, () => visitor()));
    const before = await holds();
    const said = await Promise.all(
      eight.map(({ fields, cookie }) => json(book(fields, { cookie }))),
    );
    const states = said.map(({ state, code }) => state ?? code);
    expect(states.toSorted()).toEqual([...all(3, 'booked'), ...all(5, 'proof_needed')]);
    expect((await holds()) - before).toBe(3);
    expect(await siteEntriesOf(at)).toHaveLength(3);

    // A process that knows nothing of this day asks a script for the sum, and then books.
    forgetBookingDays();
    expect(await script()).toEqual(SOLVED);
    forgetBookingDays();
    const { status, html } = await person();
    expect([status, read(html).text.includes(sv['booking.callUs'])]).toEqual([200, true]);
    expect(await last()).toMatchObject(TRIED);
    // With a solved one it asks nothing more.
    const { fields, cookie } = await visitor();
    const ip = newAddress();
    const { challenge } = await json(book(fields, { cookie, ip }));
    forgetBookingDays();
    const _proof = await proofOf(challenge as never);
    expect((await json(book({ ...fields, _proof }, { cookie, ip }))).state).toBe('booked');
    // The day itself is not over: none of those asked for a sum used it up.
    expect(await script()).toEqual(SOLVED);
    expect(await script()).toEqual({ asked: true, state: 'call_us' });
  }, 30_000);

  it('a higher number of the company holds at once: below its half nobody is asked', async () => {
    await setPerDay(company.tenantId, 2);
    expect(await script()).toEqual(FREE);
    await setPerDay(company.tenantId, 20);
    expect(await script()).toEqual(SOLVED);
    expect(await script()).toEqual(FREE);
    expect((await person()).status).toBe(303);
    // Five more elsewhere, then the one that takes the last of the half.
    await taken(5);
    expect((await person()).status).toBe(303);
    expect((await person()).status).toBe(200);
  }, 30_000);

  it('a quarter of the answers with times: the same', async () => {
    const typed = (site: BookingSite, _ticket: string) => ({ ...placed(placeOf(site)), _ticket });
    const ask = (site = at) => {
      const fields = typed(site, ticketFor(site, 'booking-times', door));
      return asScript('/_s/book/times', fields, { cookie: newBookingCookie() }, site);
    };
    expect(await ask()).toEqual({ asked: false, state: 'times' });
    await fill('booking-day:site:', TIMES_A_DAY.site / 4 - 2, TIMES_A_DAY.site);
    // The one that takes the last of the quarter, and the first after it.
    expect(await ask()).toEqual({ asked: false, state: 'times' });
    expect(await ask()).toEqual({ asked: true, state: 'times' });
    // From the page, and once more with the ticket of the answer.
    const person = { ip: newAddress(), accept: PAGE };
    const asked = await sendTo(app, at, '/_s/book/times', typed(at, ''), person);
    const { form } = read(await asked.text());
    clock.at += 3_000;
    const page = await sendTo(app, at, '/_s/book/times', form?.fields ?? {}, person);
    expect([page.status, (await page.text()).match(/<time /g)?.length]).toEqual([200, 12]);
    expect(await ask(await bookingSite(company))).toEqual({ asked: false, state: 'times' });
    clock.at += DAY;
    expect(await ask()).toEqual({ asked: false, state: 'times' });
  }, 30_000);
});
