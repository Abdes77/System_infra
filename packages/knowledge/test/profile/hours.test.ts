// @vitest-environment node
// Each case is one made-up page and its whole expected answer. A week is written as seven fields,
// Monday first: "" is closed, two spans of one day stand with a comma.
import { describe, expect, it } from 'vitest';

import type { Found, FoundHours, ProfilePage } from '../../src/profile/found.ts';
import { hoursFrom } from '../../src/profile/hours.ts';

const URL_OF_PAGE = 'https://www.shop.example.com/about';

const page = (part: Partial<ProfilePage>): ProfilePage => ({
  url: URL_OF_PAGE,
  lang: 'sv',
  title: null,
  siteName: null,
  text: '',
  links: [],
  structured: [],
  contacts: [],
  ...part,
});

const DAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

function week(...days: string[]): FoundHours {
  expect(days).toHaveLength(7);
  const value = {} as FoundHours;
  DAYS.forEach((day, index) => {
    value[day] = (days[index] ?? '')
      .split(',')
      .filter((span) => span.length > 0)
      .map((span) => {
        const [open, close] = span.split('-') as [string, string];
        return { open, close };
      });
  });
  return value;
}

const found = (value: FoundHours, sure: 1 | 2 | 3): Found<FoundHours>[] => [
  { value, url: URL_OF_PAGE, sure },
];

const workdays = (spans: string, sat = '', sun = '') =>
  week(spans, spans, spans, spans, spans, sat, sun);

const OFFICE = workdays('08:00-17:00');

const spec = (dayOfWeek: unknown, opens: string, closes: string) => ({
  '@type': 'OpeningHoursSpecification',
  dayOfWeek,
  opens,
  closes,
});
const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

describe('text: what is read', () => {
  const read: [string, string, FoundHours, 1 | 2, string?][] = [
    ['one line under a heading', 'Öppettider\nMån–fre: 08.00–17.00', OFFICE, 2],
    ['beside the heading', 'Öppettider: mån-fre 8-17', OFFICE, 2],
    [
      'day and time on two lines',
      'Öppettider\nMåndag – fredag\n08:00 – 17:00\nLördag\n10-14\nSöndag\nStängt',
      workdays('08:00-17:00', '10:00-14:00'),
      2,
    ],
    [
      'each day on its own line without a heading',
      'Måndag 9-18\nTisdag 9-18\nOnsdag 9-18\nTorsdag 9-19\nFredag 9-17',
      week('09:00-18:00', '09:00-18:00', '09:00-18:00', '09:00-19:00', '09:00-17:00', '', ''),
      1,
    ],
    [
      'weekdays and a list of days',
      'Öppettider\nVardagar 7.30-16\nLör & sön stängt',
      workdays('07:30-16:00'),
      2,
    ],
    [
      'helger',
      'Öppet\nVardagar 10-19\nHelger 11-16',
      workdays('10:00-19:00', '11:00-16:00', '11:00-16:00'),
      2,
    ],
    [
      'all days',
      'Öppet alla dagar 10-20',
      workdays('10:00-20:00', '10:00-20:00', '10:00-20:00'),
      2,
    ],
    [
      'around the clock under a heading',
      'Öppettider\nDygnet runt, alla dagar\nAlla dagar dygnet runt',
      workdays('00:00-23:59', '00:00-23:59', '00:00-23:59'),
      2,
    ],
    [
      'a lunch break on one line',
      'Öppettider\nMån-fre 08-12, 13-17',
      workdays('08:00-12:00,13:00-17:00'),
      2,
    ],
    [
      'a lunch break in two cells',
      'Öppettider\nMån-fre\n08-12\n13-17',
      workdays('08:00-12:00,13:00-17:00'),
      2,
    ],
    [
      'two entries on one line',
      'Öppettider\nMån-tor 8-17, fre 8-15; lör 10-13',
      week(
        '08:00-17:00',
        '08:00-17:00',
        '08:00-17:00',
        '08:00-17:00',
        '08:00-15:00',
        '10:00-13:00',
        '',
      ),
      2,
    ],
    [
      'english am and pm',
      'Opening hours\nMon - Fri 9am–5:30pm\nSaturday 10 a.m. to 12 noon\nSunday closed',
      workdays('09:00-17:30', '10:00-12:00'),
      2,
      'en',
    ],
    [
      'english words and times first',
      'We are open\n8am-6pm Monday to Friday',
      workdays('08:00-18:00'),
      2,
      'en-US',
    ],
    [
      'by appointment is closed',
      'Business hours\nWeekdays 09:00-17:00\nSat by appointment\nSunday: Closed',
      workdays('09:00-17:00'),
      2,
      'en-GB',
    ],
    [
      'other times by appointment',
      'Öppettider\nMån-fre 8-17. Övriga tider enligt överenskommelse.',
      OFFICE,
      2,
    ],
    [
      'a range over the end of the week',
      'Öppettider\nFre-mån 12-18\nTis-tor stängt',
      week('12:00-18:00', '', '', '', '12:00-18:00', '12:00-18:00', '12:00-18:00'),
      2,
    ],
    [
      'a night after an evening opening',
      'Öppettider\nAlla dagar 17-01',
      workdays('17:00-23:59', '17:00-23:59', '17:00-23:59'),
      2,
    ],
    [
      'holidays listed with the weekend',
      'Öppettider\nMån-fre 8-17\nLör, sön och helgdagar: Stängt',
      OFFICE,
      2,
    ],
    [
      'lör- och söndagar',
      'Öppettider\nLör- och söndagar 10-15',
      week('', '', '', '', '', '10:00-15:00', '10:00-15:00'),
      2,
    ],
    [
      'holiday lines beside the week',
      'Öppettider\nMån-fre 8-17\nJulafton stängt\nMidsommarafton\nStängt\n24 dec 10-12\nClosed on public holidays',
      OFFICE,
      2,
    ],
    [
      'a kitchen section beside the house',
      'Öppettider\nMån-fre 8-17\nKök\nMån-fre 11-14\nLör 12-15',
      OFFICE,
      2,
    ],
    [
      'telephone hours before the opening hours',
      'Telefontider\nMån-fre 9-11\nÖppettider\nMån-fre 8-17',
      OFFICE,
      2,
    ],
    ['a year in the heading', 'Öppettider 2026\nMån-fre 8-17', OFFICE, 2],
    [
      'the same hours twice',
      'Öppettider\nMån-fre 8-17\nVälkommen till oss\nÖppettider\nVardagar 08:00-17:00',
      OFFICE,
      2,
    ],
    ['a phone number under the hours', 'Öppettider\nMån-fre 8-17\n08-465 004 00', OFFICE, 2],
    ['a phone between heading and hours', 'Öppettider\nTel 08-465 004 00\nMån-fre 8-17', OFFICE, 2],
    [
      'a call to ring between the days',
      'Öppettider\nMån-fre 8-17\nRing oss\nSön stängt',
      OFFICE,
      2,
    ],
    ['free shipping is no Friday', 'Öppettider\nMån-fre 8-17\nFri frakt', OFFICE, 2],
    ['a holiday with its time below', 'Öppettider\nMån-fre 8-17\n24 dec\nStängt', OFFICE, 2],
    ['Good Friday', 'Hours\nMon-Fri 8-17\nGood Friday closed', OFFICE, 2, 'en'],
    [
      'phone hours under the hours',
      'Öppettider\nMån-fre 8-17\nTelefon\n08-465 004 00\nMån-fre 9-11',
      OFFICE,
      2,
    ],
    [
      'the shop after the service desk',
      'Öppettider\nKundtjänst\nMån-fre 9-11\nButik\nMån-fre 8-17',
      OFFICE,
      2,
    ],
    [
      'a morning on a page that counts to 24',
      'Hours\nMon-Fri 08:00-17:00\nSat 10:00-12:00',
      workdays('08:00-17:00', '10:00-12:00'),
      2,
      'en-GB',
    ],
    ['the date of an update', 'Öppettider\nUppdaterad 1 dec 2026\nMån-fre 8-17', OFFICE, 2],
  ];
  it.each(read)('%s', (_name, text, expected, sure, lang) => {
    expect(hoursFrom(page({ text, lang: lang ?? 'sv' }))).toEqual(found(expected, sure));
  });
});

describe('text: what is refused', () => {
  const refused: [string, string, string?][] = [
    ['an empty page', ''],
    ['prose', 'Vi har funnits sedan 1990.\nVälkommen på måndag!'],
    ['four days without a heading', 'Måndag 9-17\nTisdag 9-17\nOnsdag 9-17\nTorsdag 9-17'],
    ['a heading without a day', 'Öppettider\n8-17'],
    ['other days by phone', 'Öppettider\nMån 8-17\nOther days by phone', 'en'],
    ['a day with no time', 'Öppettider\nMån-fre 8-17\nLör\nRing oss'],
    ['kitchen only', 'Kökets öppettider\nMån-sön 11-22'],
    ['phone hours only', 'Phone support\nMon-Fri 9-5pm\nSat 10-14', 'en'],
    ['delivery hours', 'Leverans mån-fre 10-20'],
    ['holiday hours only', 'Öppettider i jul\nMån-fre 10-14'],
    ['easter', 'Easter\nMonday 10-14\nTuesday 10-14\nWed-Sun closed', 'en'],
    ['dated days', 'Öppettider\nMån 23/12 10-14\nTis 24/12 stängt'],
    [
      'a second place with other hours',
      'Stockholm\nÖppettider\nMån-fre 8-17\nUppsala\nÖppettider\nMån-fre 9-18',
    ],
    [
      'a second place named on the line',
      'Öppettider\nStockholm mån-fre 8-17\nUppsala mån-fre 9-18',
    ],
    ['the same day twice with other times', 'Öppettider\nMån-fre 8-17\nFredag 8-15'],
    [
      'a Saturday apart that the week does not hold',
      'Öppettider\nMån-fre 8-17\nVälkommen\nLör 10-14',
    ],
    ['american times without am or pm', 'Hours\nMon-Fri 9-5', 'en-US'],
    ['noon to five without pm', 'Hours\nSat 12-5', 'en'],
    ['an afternoon without pm', 'Hours\nSun 1-5', 'en'],
    ['one side with pm', 'Hours\nMon-Fri 9-5pm', 'en'],
    ['an american morning that may be an evening', 'Hours\nMon-Sun 7-11', 'en-US'],
    ['days as columns', 'Öppettider\nMån\nTis\nOns\nTor\nFre\n8-17\n8-17\n8-17\n8-17\n8-15'],
    ['ranges as columns', 'Öppettider\nMån-fre\nLör\nSön\n8-17\n10-14\nStängt'],
    ['times before the days', 'Öppettider\n8-17\nMån-fre\n10-14\nLör'],
    ['a lunch closing', 'Öppettider\nMån-fre 8-17\nLunchstängt 12-13'],
    ['the kitchen on the line of a day', 'Öppettider\nMån-fre 11-23\nLör 12-23 (köket stänger 21)'],
    ['an event', 'Öppettider\nMån-fre 8-17\nFredag 19-23 Jazzkväll'],
    [
      'a longer evening in a sentence',
      'Öppettider\nMån-fre 8-17\nPå torsdagar har vi öppet till 20',
    ],
    ['a summer week only', 'Sommaröppettider\nMån-fre 9-15'],
    ['months above the week', 'Öppettider\nJuni–augusti\nMån-fre 9-15'],
    ['dates in the heading', 'Öppettider 1 juni - 31 aug\nMån-fre 9-15'],
    ['the days of Christmas', 'Julhelgen\nMån-fre 10-14'],
    ['a badge', 'Varför oss?\n24/7\nSnabbt'],
    ['weekends by phone', 'Öppettider\nMån-fre 8-17\nHelger: ring oss'],
    ['weekends on request', 'Hours\nMon-Fri 8am-5pm\nWeekends on request', 'en'],
    ['a short day name without a time', 'Hours\nMon-Fri 8am-5pm\nSat call for times', 'en'],
    ['the rest of the week', 'Öppettider\nMån-fre 8-17\nResten av veckan: se Facebook'],
    ['days not understood before a day', 'Hours\nM-F 8am-5pm\nSat 10am-2pm', 'en'],
    ['the same with a line between', 'Hours\nM-F 8am-5pm\nWelcome\nSat 10am-2pm', 'en'],
    ['seven to ten in English', 'Hours\nMon-Sat 7-10', 'en'],
    ['seven to ten in no language', 'Hours\nMon-Sat 7-10', ''],
    ['eleven to twelve with minutes', 'Hours\nMon-Sat 11:00-12:00', 'en-US'],
    ['a phone number between phone and hours', 'Telefon\n08-465 004 00\nMån-fre 9-11'],
    ['a phone number on the line above', 'Tel: 08-465 004 00\nMån-fre 9-11'],
    ['customer service', 'Customer service\nMon-Fri 9-17', 'en'],
    ['call us', 'Call us\n020 7946 0000\nMon-Fri 9-17', 'en'],
    ['a kitchen with a heading of its own', 'Kök\nÖppettider\nMån-fre 11-22'],
    ['a service with hours beside a heading', 'Kundtjänst\nÖppettider: mån-fre 9-16'],
    ['Christmas with hours beside a heading', 'Julen 2026\nVi har öppet mån-fre 10-14'],
    ['an open house', 'Öppet hus\nLör 10-14'],
    ['weeks of the year', 'Öppettider\nVecka 26-30\nMån-fre 9-15'],
    ['dates under the heading', 'Öppettider\n1 juni - 31 augusti\nMån-fre 9-15'],
    ['dates in figures', 'Öppettider\n24/12 - 6/1\nMån-fre 9-15'],
    ['dates as ISO', 'Öppettider\n2026-06-01 - 2026-08-31\nMån-fre 9-15'],
    ['english dates', 'Opening hours\nJune 1 - August 31\nMon-Fri 9-15', 'en'],
    ['a summer with its year', 'Öppettider\nSommaren 2026\nMån-fre 9-15'],
    ['special hours', 'Special hours\nMon-Fri 10-14', 'en'],
    ['a school holiday', 'Höstlov\nMån-fre 10-14'],
    [
      'Saturdays without a time beside a heading',
      'Öppettider\nMån-fre 8-17\nVi har öppet lördagar',
    ],
    ['Saturdays too', 'Öppettider\nMån-fre 8-17\nÖppet även lördagar'],
    ['a lunch break', 'Öppettider\nMån-fre 8-17\nLunchrast 12-13'],
    ['two spans of a holiday', 'Öppettider\nMån-fre 8-12\nJulafton\n8-10\n13-15'],
    ['a new day under a date', 'Öppettider\nMån-fre 8-17\nPublicerad 24 dec 2026\nLör 10-14'],
    ['an Arabic page', 'Opening hours\nMon-Fri 8-17', 'ar'],
  ];
  it.each(refused)('%s', (_name, text, lang) => {
    expect(hoursFrom(page({ text, lang: lang ?? 'sv' }))).toEqual([]);
  });
});

describe('JSON-LD', () => {
  const business = (extra: Record<string, unknown>) => ({ '@type': 'LocalBusiness', ...extra });
  const office = [spec(WEEKDAY_NAMES, '08:00', '17:00')];
  const late = [spec(WEEKDAY_NAMES, '09:00', '19:00')];

  const read: [string, unknown[], FoundHours][] = [
    ['a list of days', [business({ openingHoursSpecification: office })], OFFICE],
    [
      'addresses of schema.org in a graph, with a lunch break',
      [
        {
          '@graph': [
            business({
              openingHoursSpecification: [
                spec('https://schema.org/Monday', '08:00:00', '12:00:00'),
                spec('http://schema.org/Monday', '13:00', '17:00'),
                spec('Saturday', '00:00', '00:00'),
              ],
            }),
          ],
        },
      ],
      week('08:00-12:00,13:00-17:00', '', '', '', '', '', ''),
    ],
    ['the text form', [business({ openingHours: 'Mo-Fr 08:00-17:00' })], OFFICE],
    [
      'public holidays in the text form',
      [business({ openingHours: 'Mo-Fr 08:00-17:00; PH closed' })],
      OFFICE,
    ],
    [
      'the text form as a list',
      [business({ openingHours: ['Mo,Tu 09:00-12:00, 13:00-17:00', 'Sa 10:00-24:00'] })],
      week('09:00-12:00,13:00-17:00', '09:00-12:00,13:00-17:00', '', '', '', '10:00-23:59', ''),
    ],
    [
      'special days are not taken',
      [
        business({
          openingHoursSpecification: [
            ...office,
            { ...spec('Monday', '10:00', '12:00'), validFrom: '2026-12-24' },
          ],
        }),
      ],
      OFFICE,
    ],
    [
      'a department, an event and an offer are not the business',
      [
        business({
          openingHoursSpecification: office,
          department: business({ openingHoursSpecification: late }),
          event: { openingHours: 'Sa 10:00-12:00' },
          makesOffer: { openingHours: 'Su 10:00-12:00' },
        }),
      ],
      OFFICE,
    ],
    [
      'a seller and a review that name the business by its @id',
      [
        business({ '@id': '#us', openingHoursSpecification: office }),
        { '@type': 'Product', offers: { '@type': 'Offer', seller: { '@id': '#us' } } },
        { '@type': 'Review', itemReviewed: { '@id': '#us' } },
      ],
      OFFICE,
    ],
    [
      'a department named by its @id',
      [
        business({ openingHoursSpecification: office, department: [{ '@id': '#kitchen' }] }),
        business({ '@id': '#kitchen', openingHoursSpecification: late }),
      ],
      OFFICE,
    ],
    [
      'of two places the one of this host',
      [
        business({ url: 'https://other.example.org/', openingHoursSpecification: late }),
        business({ '@id': 'https://shop.example.com/#us', openingHoursSpecification: office }),
      ],
      OFFICE,
    ],
  ];
  it.each(read)('%s', (_name, structured, expected) => {
    expect(hoursFrom(page({ structured }))).toEqual(found(expected, 3));
  });

  const refused: [string, Partial<ProfilePage>][] = [
    [
      'two places and neither of this host',
      {
        structured: [
          business({ openingHoursSpecification: office }),
          business({ openingHoursSpecification: late }),
        ],
      },
    ],
    [
      'a branch and the business it belongs to',
      {
        structured: [
          business({ '@id': '#us', openingHoursSpecification: office }),
          business({ openingHoursSpecification: late, parentOrganization: { '@id': '#us' } }),
        ],
      },
    ],
    [
      'the hours of the centre the shop is in',
      {
        structured: [
          business({ containedInPlace: business({ openingHours: 'Mo-Su 10:00-20:00' }) }),
        ],
      },
    ],
    [
      'the hours of a restaurant in the house',
      {
        structured: [business({ containsPlace: business({ openingHours: 'Mo-Su 10:00-20:00' }) })],
      },
    ],
    [
      'a day both open and closed',
      { structured: [business({ openingHours: ['Mo-Fr 08:00-17:00', 'Mo closed'] })] },
    ],
    [
      'two places of this host',
      {
        structured: [
          business({ url: 'https://shop.example.com/a', openingHoursSpecification: office }),
          business({ url: 'https://shop.example.com/b', openingHoursSpecification: late }),
        ],
      },
    ],
    [
      'special days only',
      {
        structured: [
          business({ openingHoursSpecification: [{ ...office[0], validThrough: '2027-01-01' }] }),
        ],
      },
    ],
    [
      'a time without am or pm that runs backwards',
      { structured: [business({ openingHours: 'Mo-Fr 09:00-05:00' })] },
    ],
    [
      'an unreadable day',
      {
        structured: [business({ openingHoursSpecification: [spec('Holiday', '08:00', '17:00')] })],
      },
    ],
    [
      'overlapping spans',
      { structured: [business({ openingHours: ['Mo 08:00-17:00', 'Mo 10:00-12:00'] })] },
    ],
    [
      'data against the text',
      {
        structured: [business({ openingHoursSpecification: office })],
        text: 'Öppettider\nMån-fre 9-18',
      },
    ],
    [
      'the two forms of one node differ',
      {
        structured: [
          business({ openingHoursSpecification: office, openingHours: 'Mo-Fr 09:00-19:00' }),
        ],
      },
    ],
  ];
  it.each(refused)('%s', (_name, part) => {
    expect(hoursFrom(page(part))).toEqual([]);
  });

  it('gives one entry when data and text agree', () => {
    const structured = [business({ openingHoursSpecification: office })];
    expect(hoursFrom(page({ structured, text: 'Öppettider\nMån-fre 8-17' }))).toEqual(
      found(OFFICE, 3),
    );
  });

  it('reads an Arabic page by its data', () => {
    const structured = [business({ openingHoursSpecification: office })];
    expect(hoursFrom(page({ structured, lang: 'ar', text: 'Opening hours\nDaily 1-2' }))).toEqual(
      found(OFFICE, 3),
    );
  });
});

describe('made-up pages', () => {
  it('reads nothing from a __proto__ key, and changes no prototype', () => {
    const structured = [
      JSON.parse('{"__proto__": {"openingHours": "Mo-Fr 08:00-17:00"}, "a": {"__proto__": 1}}'),
      Object.create({ openingHours: 'Mo-Fr 08:00-17:00' }) as unknown,
    ];
    expect(hoursFrom(page({ structured: [structured[1]] }))).toEqual([]);
    // A key named __proto__ is an ordinary own property of parsed JSON: its node is read as one.
    expect(hoursFrom(page({ structured: [structured[0]] }))).toEqual(found(OFFICE, 3));
    expect(({} as Record<string, unknown>)['openingHours']).toBeUndefined();
  });

  it('stops at depth 8', () => {
    let node: unknown = { openingHours: 'Mo-Fr 08:00-17:00' };
    for (let depth = 0; depth < 9; depth += 1) node = { a: node };
    expect(hoursFrom(page({ structured: [node] }))).toEqual([]);
  });

  it('does not read a line of more than 2,000 characters or text past 200,000', () => {
    const long = `Öppettider\nMån-fre 8-17${' .'.repeat(1_000)}`;
    expect(hoursFrom(page({ text: long }))).toEqual([]);
    const late = `${'a\n'.repeat(100_000)}Öppettider\nMån-fre 8-17`;
    expect(hoursFrom(page({ text: late }))).toEqual([]);
    const cut = `${'a\n'.repeat(99_989)}Öppettider\nMån-fre 8-17 `;
    expect(cut.length).toBeGreaterThan(200_000);
    expect(hoursFrom(page({ text: cut }))).toEqual([]);
    // The reader of the page cuts at the same length, maybe within the hours.
    const start = 'Öppettider\nMån-fre 8-17\n';
    const full = `${'a\n'.repeat(100_000 - start.length)}${start}`.padStart(200_000, 'a');
    expect(full).toHaveLength(200_000);
    expect(hoursFrom(page({ text: full }))).toEqual([]);
    expect(hoursFrom(page({ text: full.slice(1) }))).toEqual(found(OFFICE, 2));
  });
});

describe('hostile input', () => {
  const lines = (piece: string, chars: number) => {
    const line = piece.repeat(Math.ceil(1_900 / piece.length)).slice(0, 1_900);
    return `${line}\n`.repeat(Math.ceil(chars / 1_901)).slice(0, chars);
  };
  const nodes = (count: number): Partial<ProfilePage> => ({
    structured: Array.from({ length: count }, () => ({ openingHours: 'Mo-Fr 08:00-17:00' })),
  });
  const CASES: [string, (scale: number) => Partial<ProfilePage>][] = [
    ['"mån-" repeated', (s) => ({ text: lines('mån-', 100_000 * s) })],
    ['short lines of "mån-"', (s) => ({ text: 'mån-\n'.repeat(20_000 * s) })],
    ['digits and dots', (s) => ({ text: lines('1.', 100_000 * s) })],
    ['"8-" repeated', (s) => ({ text: lines('8-', 100_000 * s) })],
    ['times after a day', (s) => ({ text: lines('mån 8-9, ', 100_000 * s) })],
    ['dates', (s) => ({ text: lines('24/12 - 6 dec 10-12 ', 100_000 * s) })],
    ['short lines of dates', (s) => ({ text: '1 juni - 31 aug\n'.repeat(6_250 * s) })],
    ['blanks', (s) => ({ text: ' '.repeat(100_000 * s) })],
    ['one line', (s) => ({ text: 'mån-'.repeat(25_000 * s) })],
    [
      'nested nodes',
      (s) => {
        let node: unknown = {};
        for (let i = 0; i < 1_000 * s; i += 1) node = { a: node };
        return { structured: [node] };
      },
    ],
    ['many nodes', (s) => nodes(1_000 * s)],
    [
      'an @graph that is no list',
      (s) => ({
        structured: [
          { '@graph': 'x'.repeat(100_000 * s) },
          { '@graph': { openingHours: 'x,'.repeat(50_000 * s) } },
        ],
      }),
    ],
    [
      'a __proto__ key',
      (s) => ({
        structured: [JSON.parse(`[${'{"__proto__":{"a":1}},'.repeat(1_000 * s)}{}]`)],
      }),
    ],
  ];

  const cost = (part: Partial<ProfilePage>) => {
    const input = page(part);
    let best = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run += 1) {
      const start = process.cpuUsage();
      hoursFrom(input);
      const used = process.cpuUsage(start);
      best = Math.min(best, (used.user + used.system) / 1_000);
    }
    return best;
  };

  it.each(CASES)('%s ends in time', (_name, build) => {
    hoursFrom(page(build(1)));
    const single = cost(build(1));
    const double = cost(build(2));
    expect(double).toBeLessThan(300);
    if (single > 20) expect(double).toBeLessThan(single * 3);
  });
});
