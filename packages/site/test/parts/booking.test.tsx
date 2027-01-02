// @vitest-environment node
// The part `booking` (track TWS2, step S01): the button that asks for times, the ways to reach the
// company where nothing is booked, and what it says on a page that answers a person without script.
import { describe, expect, it } from 'vitest';
import ar from '../../locales/ar.json' with { type: 'json' };
import en from '../../locales/en.json' with { type: 'json' };
import sv from '../../locales/sv.json' with { type: 'json' };
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { DATA_SAMPLES } from '../../src/examples/samples.ts';
import {
  BOOKING_ANSWER,
  BOOKING_OPEN,
  type BookingAnswer,
  type BookingContent,
  renderPage,
  type SiteBase,
  type SiteDoc,
} from '../../src/index.ts';
import { booking } from '../../src/parts/booking/index.tsx';
import {
  all,
  byClass,
  type Element,
  hrefs,
  ORIGIN,
  one,
  read,
  testBase,
  words,
} from '../render/read.ts';
import { FULL_LEGAL } from './page-with.ts';

const CATALOGS = { en, sv, ar };
type Language = keyof typeof CATALOGS;
const LANGUAGES = Object.keys(CATALOGS) as Language[];

const content: BookingContent = {
  title: { en: 'Meet us', sv: 'Träffa oss', ar: 'قابلونا' },
  intro: { en: 'Half an hour.', sv: 'En halvtimme.', ar: 'نصف ساعة.' },
  meeting: { en: 'First meeting', sv: 'Första mötet', ar: 'اللقاء الأول' },
  button: { en: 'See times', sv: 'Se tider', ar: 'عرض المواعيد' },
};

interface Given {
  content?: BookingContent;
  language?: Language;
  answer?: unknown;
  /** The value of the loader. */
  open?: unknown;
  mode?: unknown;
  current?: unknown;
  base?: Partial<SiteBase>;
}
function page(given: Given = {}): { html: string; section: Element } {
  const [example] = EXAMPLE_SITES;
  if (example === undefined) throw new Error('no example');
  const title = { en: 'A page', sv: 'En sida', ar: 'صفحة' };
  const shown = given.content ?? content;
  const doc: SiteDoc = {
    ...example.doc,
    languages: LANGUAGES,
    legal: FULL_LEGAL,
    nav: [],
    footer: [],
    pages: [
      {
        ...{ key: 'home', path: '/', title, description: title, noindex: false },
        sections: [{ id: 's1', part: 'booking', variant: 'simple', content: shown, facts: [] }],
      },
    ],
  };
  const data: Record<string, unknown> = {};
  if ('answer' in given) data[BOOKING_ANSWER] = given.answer;
  if ('open' in given) data[BOOKING_OPEN] = given.open;
  if ('mode' in given) data['site.mode'] = given.mode;
  if ('current' in given) data['profile.current'] = given.current;
  const language = given.language ?? 'en';
  const base = testBase(given.base);
  const html = renderPage({ doc, pageKey: 'home', language, data: { s1: data }, base });
  const [section] = byClass('part-booking', one('main', read(html)));
  if (section === undefined) throw new Error('the section is not in the page');
  return { html, section };
}
const hidden = (root: Element): Record<string, string | undefined> =>
  Object.fromEntries(
    all('input', root)
      .filter(({ attribs }) => attribs.type === 'hidden')
      .map(({ attribs }) => [attribs.name ?? '', attribs.value]),
  );
const OPEN = { mode: 'open', open: { open: true } };
const PLACE = { _version: 'v1', _page: 'home', _section: 's1' };
const WAYS = ['tel:+46313900612', 'mailto:hello@timber.example.com'];
const place = { versionId: 'version-7', pageKey: 'other', sectionId: 'elsewhere' };
const PLACED = { _version: 'version-7', _page: 'other', _section: 'elsewhere' };
const TIMES: BookingAnswer = {
  state: 'times',
  timeZone: 'America/New_York',
  slots: [
    { id: 'a', startsAt: '2031-03-03T14:00:00.000Z', endsAt: '2031-03-03T14:30:00.000Z' },
    { id: 'b', startsAt: '2031-03-10T14:00:00.000Z', endsAt: '2031-03-10T14:30:00.000Z' },
  ],
};

describe('the ordinary page', () => {
  it.each(LANGUAGES)(
    'says what is booked and asks for times with one button, in %s',
    (language) => {
      for (const given of [{}, OPEN]) {
        const { section } = page({ language, ...given });
        expect(words(one('h2', section))).toBe(content.title[language]);
        expect(words(byClass('lead', section)[0])).toBe(content.intro?.[language]);
        expect(words(byClass('meeting', section)[0])).toBe(content.meeting[language]);
        const form = one('form', section);
        expect(form.attribs).toEqual({ method: 'post', action: '/_s/book/times' });
        expect(hidden(form)).toEqual(PLACE);
        expect(words(one('button', form))).toBe(content.button[language]);
        expect(all('dl', section)).toEqual([]);
      }
    },
  );

  it('has the trap of the door with a name, which nobody sees', () => {
    const { section } = page(OPEN);
    const [more] = byClass('more', section);
    const trap = one('input', more as Element);
    expect(trap.attribs).toMatchObject({ name: '_more', type: 'text', tabindex: '-1' });
    expect(one('label', more as Element).attribs.for).toBe(trap.attribs.id);
    expect(booking.css).toContain('.part-booking .more{display:none}');
  });

  it('has our words on a button without any, and no line for what has no words', () => {
    const bare = { ...content, intro: null, meeting: {}, button: {} };
    const { section } = page({ ...OPEN, content: bare, language: 'sv' });
    expect(words(one('button', section))).toBe(sv['booking.show']);
    expect(byClass('meeting', section)).toEqual([]);
    expect(byClass('lead', section)).toEqual([]);
  });

  it('can be read in a preview, and nothing of it can be sent', () => {
    for (const base of [{ preview: true }, { version: null }]) {
      const { section } = page({ ...OPEN, base });
      expect(one('form', section).attribs).toEqual({ method: 'post' });
      expect('disabled' in one('button', section).attribs).toBe(true);
      expect(words(byClass('notice', section)[0])).toBe(en['form.preview']);
    }
  });
});

describe('where nothing is booked', () => {
  it.each(LANGUAGES)(
    'there is nothing to press and the other ways are named, in %s',
    (language) => {
      const { section } = page({ mode: 'presentation', open: { open: false }, language });
      for (const name of ['form', 'input', 'button']) expect(all(name, section)).toEqual([]);
      const catalog = CATALOGS[language];
      expect(words(byClass('notice', section)[0])).toBe(catalog['booking.closed']);
      expect(hrefs(section)).toEqual(WAYS);
    },
  );

  it('the server says so; a page of the server without a word of it does not guess', () => {
    const closed = page({ mode: 'open', open: { open: false } }).html;
    for (const open of [undefined, null, 'open', { open: 'yes' }, [true], {}]) {
      expect(page({ mode: 'open', open }).html, JSON.stringify(open)).toBe(closed);
    }
  });

  it('newer ways stand in place of those of the site', () => {
    const current = { phone: '+46 31 390 06 45', email: 'new@timber.example.com' };
    const { section } = page({ ...OPEN, open: { open: false }, current });
    expect(hrefs(section)).toEqual(['tel:+46313900645', 'mailto:new@timber.example.com']);
  });
});

describe('the page that answers', () => {
  const answered = (answer: unknown, given: Given = {}) =>
    page({ ...OPEN, answer, ...given }).section;

  it('asks for one more press, with the ticket and the place of the first', () => {
    const times = one('form', answered({ state: 'confirm', ask: 'times', ticket: 't1', place }));
    expect(times.attribs.action).toBe('/_s/book/times');
    expect(hidden(times)).toEqual({ ...PLACED, _ticket: 't1' });
    const cancel = { state: 'confirm', ask: 'cancel', bookingId: 'b1', ticket: 't2', place };
    const section = answered(cancel);
    const form = one('form', section);
    expect(form.attribs.action).toBe('/_s/book/cancel');
    expect(hidden(form)).toEqual({ ...PLACED, _ticket: 't2', booking: 'b1' });
    expect(words(one('button', form))).toBe(en['booking.cancel']);
    expect(words(byClass('notice', section)[0])).toBe(en['booking.cancelAgain']);
    // Without the id that was sent it still leads to the cancelling, which then ends nothing.
    const without = one('form', answered({ ...cancel, bookingId: undefined }));
    expect(without.attribs.action).toBe('/_s/book/cancel');
    expect(hidden(without)).toEqual({ ...PLACED, _ticket: 't2' });
  });

  it('shows the times in the time zone of the business, and names it', () => {
    const section = answered(TIMES);
    expect(all('time', section).map((e) => e.attribs.datetime)).toEqual(
      TIMES.slots?.map(({ startsAt }) => startsAt),
    );
    // The clocks there go forward on 9 March 2031.
    const [first, second] = all('time', section).map(words);
    expect(first).toMatch(/Monday, March 3, 2031.* 9:00\sAM$/);
    expect(second).toMatch(/Monday, March 10, 2031.* 10:00\sAM$/);
    expect(words(section)).toContain('time zone America/New_York');
    expect(words(all('time', answered(TIMES, { language: 'sv' }))[0])).toMatch(/måndag.*09:00$/);
    const odd = answered({ ...TIMES, timeZone: 'No/Zone' });
    expect(words(all('time', odd)[0])).toBe(TIMES.slots?.[0]?.startsAt);
  });

  it('shows the booking there is, with a button that ends that one', () => {
    const startsAt = '2031-03-03T14:00:00.000Z';
    const has = { bookingId: 'b1', startsAt, endsAt: '2031-03-03T14:30:00.000Z' };
    const given = {
      state: 'booked',
      timeZone: 'America/New_York',
      booking: has,
      ticket: 't',
      place,
    };
    const section = answered(given);
    expect(words(byClass('notice', section)[0])).toBe(en['booking.have']);
    expect(words(one('time', section))).toMatch(/March 3, 2031/);
    expect(one('form', section).attribs.action).toBe('/_s/book/cancel');
    expect(hidden(section)).toEqual({ ...PLACED, _ticket: 't', booking: 'b1' });
    const unknown = answered({ ...given, booking: { ...has, startsAt: null, endsAt: null } });
    expect(all('time', unknown)).toEqual([]);
    expect(all('form', unknown)).toHaveLength(1);
  });

  it.each(LANGUAGES)('says every other state in %s, and the way back', (language) => {
    const catalog = CATALOGS[language];
    for (const [state, key, ways] of [
      ['none', 'booking.none', WAYS],
      ['closed', 'booking.closed', WAYS],
      ['call_us', 'booking.callUs', WAYS],
      ['cancelled', 'booking.cancelled', []],
      ['nothing', 'booking.nothing', []],
    ] as const) {
      // Also where the site takes nothing new: a booking can be ended there.
      for (const given of [{}, { mode: 'pages', open: { open: false } }]) {
        const section = answered({ state }, { language, ...given });
        expect(words(byClass('notice', section)[0])).toBe(catalog[key]);
        expect(all('form', section)).toEqual([]);
        expect(hrefs(section)).toEqual([...ways, `${ORIGIN}/${language}/home`]);
      }
    }
  });

  it('is the ordinary page when the answer is none of these', () => {
    const plain = page(OPEN).html;
    for (const answer of [null, 'times', {}, { state: 'sent' }, { ...TIMES, slots: [{ id: 1 }] }]) {
      expect(page({ ...OPEN, answer }).html).toBe(plain);
    }
  });

  it('has a sample of each state, for the hostile pages', () => {
    const states = (DATA_SAMPLES[BOOKING_ANSWER] ?? []).map((a) => (a as BookingAnswer).state);
    expect([...new Set(states)].sort()).toEqual([
      'booked',
      'call_us',
      'cancelled',
      'closed',
      'confirm',
      'none',
      'nothing',
      'times',
    ]);
  });
});
