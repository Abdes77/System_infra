// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createSiteCheck } from '../../src/check/index.ts';
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { PARTS } from '../../src/index.ts';
import { type Days, runsOf } from '../../src/parts/hours/days.ts';
import type { HoursContent } from '../../src/parts/hours/index.tsx';
import { hours } from '../../src/parts/hours/index.tsx';
import { all, byClass, type Element, one, words } from '../render/read.ts';
import { both, empties, longest, show } from '../support/part-page.ts';
import { pageWith } from './page-with.ts';

/** `'08:00-12:00 13:00-17:00'` as the periods of a day; `''` is a closed one. */
const day = (said: string): Days[number] =>
  said === ''
    ? []
    : said.split(' ').map((period) => {
        const [from = '', to = ''] = period.split('-');
        return { from, to };
      });
const week = (...days: string[]): Days => days.map(day);
const same = (said: string): Days => week(...Array<string>(7).fill(said));

const content = (days: Days, note: HoursContent['note'] = null): HoursContent => ({
  title: both('Opening hours', 'أوقات العمل'),
  days,
  note,
});
const WEEK = week(
  '',
  '08:00-17:00',
  '08:00-17:00',
  '08:00-10:00 11:00-13:00 15:00-24:00',
  '00:00-24:00',
  '',
  '',
);

/** The rows of the table: its heading, then each period or the one word. */
const rows = (section: Element): string[][] =>
  all('tr', section).map((row) => {
    const cell = one('td', row);
    const periods = all('div', cell);
    return [words(one('th', row)), ...(periods.length > 0 ? periods : [cell]).map(words)];
  });

const accepts = (days: unknown) => hours.schema.safeParse(content(days as Days)).success;

describe('the schema', () => {
  it('takes seven days with up to three periods', () => {
    expect(accepts(WEEK)).toBe(true);
    expect(accepts(same(''))).toBe(true);
    expect(accepts(WEEK.slice(1))).toBe(false);
    expect(accepts([...WEEK, []])).toBe(false);
    const four = '01:00-02:00 03:00-04:00 05:00-06:00 07:00-08:00';
    expect(accepts(week(four, '', '', '', '', '', ''))).toBe(false);
  });

  it.each([
    ['08:00-12:00 12:00-17:00', true],
    ['23:59-24:00', true],
    ['17:00-08:00', false],
    ['08:00-08:00', false],
    ['24:00-24:00', false],
    ['24:00-08:00', false],
    ['08:00-12:00 11:59-17:00', false],
    ['08:00-17:00 09:00-10:00', false],
    ['13:00-17:00 08:00-12:00', false],
    ['08:00-09:00 10:00-12:00 11:00-13:00', false],
    ['08:00-24:01', false],
    ['8:00-17:00', false],
  ])('a day %s: %s', (said, right) => {
    expect(accepts(week('', '', '', '', '', '', said))).toBe(right);
  });

  it('makes the check name the day', () => {
    const [example] = EXAMPLE_SITES;
    const doc = structuredClone(example?.doc) as unknown as { pages: { sections: unknown[] }[] };
    const days = week('', '', '17:00-08:00', '', '', '08:00-12:00 09:00-10:00', '');
    const section = { id: 'x', part: 'hours', variant: 'table', facts: [], content: content(days) };
    doc.pages[0]?.sections.splice(0, Number.POSITIVE_INFINITY, section);
    const result = createSiteCheck(PARTS)(doc, {
      features: [],
      entitlements: [],
      imageIds: new Set(example?.imageIds),
    });
    expect(result.ok ? [] : result.problems.filter((p) => p.path.includes('days'))).toEqual([
      { path: 'pages.0.sections.0.content.days.2', code: 'bad_value' },
      { path: 'pages.0.sections.0.content.days.5', code: 'bad_value' },
    ]);
  });
});

describe('table', () => {
  it('has a row for each day, Monday first, with row headings', () => {
    const { section } = show('hours', 'table', content(WEEK));
    expect(rows(section)).toEqual([
      ['Monday', 'Closed'],
      ['Tuesday', '08:00–17:00'],
      ['Wednesday', '08:00–17:00'],
      ['Thursday', '08:00–10:00', '11:00–13:00', '15:00–24:00'],
      ['Friday', '00:00–24:00'],
      ['Saturday', 'Closed'],
      ['Sunday', 'Closed'],
    ]);
    expect(all('th', section).every((th) => th.attribs.scope === 'row')).toBe(true);
  });

  it('is in the words of the language of the page', () => {
    const { section, dir } = show('hours', 'table', content(WEEK), 'ar');
    expect(dir).toBe('rtl');
    expect(rows(section).slice(0, 2)).toEqual([
      ['الاثنين', 'مغلق'],
      ['الثلاثاء', 'من 08:00 إلى 17:00'],
    ]);
  });
});

describe('compact', () => {
  const compact = (days: Days, language: 'en' | 'ar' = 'en') =>
    rows(show('hours', 'compact', content(days), language).section);

  it('joins days in a row with the same hours, over the end of the week too', () => {
    expect(compact(WEEK)).toEqual([
      ['Tuesday and Wednesday', '08:00–17:00'],
      ['Thursday', '08:00–10:00', '11:00–13:00', '15:00–24:00'],
      ['Friday', '00:00–24:00'],
      ['Saturday to Monday', 'Closed'],
    ]);
    const nights = week('', '', '', '', '', '', '');
    nights[6] = day('18:00-24:00');
    nights[0] = day('18:00-24:00');
    expect(compact(nights)).toEqual([
      ['Tuesday to Saturday', 'Closed'],
      ['Sunday and Monday', '18:00–24:00'],
    ]);
    const five = Array<string>(5).fill('09:00-17:00');
    expect(compact(week(...five, '', ''))).toEqual([
      ['Monday to Friday', '09:00–17:00'],
      ['Saturday and Sunday', 'Closed'],
    ]);
    expect(compact(week(...five, '', ''), 'ar').map(([name]) => name)).toEqual([
      'من الاثنين إلى الجمعة',
      'السبت والأحد',
    ]);
  });

  it('joins neither days apart nor days that only begin alike', () => {
    const days = week('08:00-12:00', '', '08:00-12:00', '08:00-12:00 13:00-17:00', '', '', '');
    expect(compact(days).map(([name]) => name)).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday to Sunday',
    ]);
  });

  it('says `every day` for one and the same', () => {
    expect(compact(same('10:00-20:00'))).toEqual([['Every day', '10:00–20:00']]);
    expect(compact(same(''))).toEqual([['Every day', 'Closed']]);
  });

  it('has each day in exactly one run, whatever the week', () => {
    for (let bits = 0; bits < 2 ** 7; bits++) {
      const days = Array.from({ length: 7 }, (_, i) => day((bits >> i) & 1 ? '08:00-17:00' : ''));
      const seen = runsOf(days).flatMap(({ first, last, count }) => {
        expect((first + count - 1) % 7).toBe(last);
        const run = Array.from({ length: count }, (_, i) => (first + i) % 7);
        for (const i of run) expect(days[i]).toEqual(days[first]);
        return run;
      });
      expect(seen.sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    }
  });
});

describe.each(hours.variants)('%s', (variant) => {
  it('has every time in a `time` that HTML can read', () => {
    const { section } = show('hours', variant, content(WEEK));
    for (const time of all('time', section)) {
      const machine = time.attribs.datetime ?? words(time);
      expect(machine).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      if (words(time) === '24:00') expect(machine).toBe('00:00');
      else expect(machine).toBe(words(time));
    }
    expect(all('time', section).length).toBeGreaterThan(8);
  });

  it('says nothing of the present moment, and nothing for a null note', () => {
    const { section } = show('hours', variant, content(WEEK));
    expect(words(section)).not.toMatch(/\bnow\b|\btoday\b/i);
    expect(all('p', section)).toEqual([]);
    expect(empties(section)).toEqual([]);
  });

  it('holds the longest texts whole', () => {
    const [title, note] = [longest(120), longest(300)];
    for (const language of ['en', 'ar'] as const) {
      const long = { ...content(WEEK, note), title };
      const { section } = show('hours', variant, long, language);
      expect(words(one('h2', section))).toBe(title[language]);
      expect(words(one('p', section))).toBe(note[language]);
    }
  });

  it('marks its words as English in a language the catalog lacks', () => {
    const { section } = pageWith('hours', variant, content(same('08:00-17:00')), {
      language: 'fa',
    });
    const [span] = all('span', one('th', all('tr', section)[0] as Element));
    expect([span?.attribs.lang, span?.attribs.dir]).toEqual(['en', 'ltr']);
  });

  it('shows newer hours, and those of the document without any that fit', () => {
    const shown = (current?: unknown) =>
      rows(pageWith('hours', variant, content(WEEK), { current }).section);
    const old = rows(show('hours', variant, content(WEEK)).section);
    const newer = same('09:00-15:00');
    const fresh = shown({ hours: newer });
    expect(fresh.every((row) => row[1] === '09:00–15:00')).toBe(true);
    expect(shown({ hours: newer, phone: '+46 31 390 06 45', more: 1 })).toEqual(fresh);
    for (const other of [
      ...[undefined, null, 7, 'closed', [], {}, { phone: '+46 31 390 06 45' }],
      ...[{ hours: null }, { hours: [] }, { hours: newer.slice(1) }, { hours: 'always' }],
      { hours: week('17:00-08:00', '', '', '', '', '', '') },
      { hours: week('08:00-12:00 11:00-13:00', '', '', '', '', '', '') },
      { hours: week('<b>-</b>', '', '', '', '', '', '') },
      // One member that does not fit makes the whole value foreign.
      { hours: newer, email: 'no e-mail' },
    ]) {
      expect(shown(other)).toEqual(old);
    }
  });
});

it('stands in an area of its own in `compact` alone', () => {
  const areas = hours.variants.map(
    (v) => byClass('on-surface', show('hours', v, content(WEEK)).section).length,
  );
  expect(areas).toEqual([0, 1]);
});
