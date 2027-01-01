// @vitest-environment node
// The words of consent and of the beacon: the one spelling of an answer, what it allows on each day,
// and the closed forms of an event.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as door from '../../src/client/words.ts';
import {
  type Answer,
  BEACON,
  eventOf,
  readAnswer,
  type Standing,
  standing,
  WORDING,
  writeAnswer,
} from '../../src/client/words.ts';
import * as site from '../../src/index.ts';
import { ID_PATTERN } from '../../src/limits.ts';
import { SECTION_PATTERN } from '../../src/words.ts';

const NAME = '__Host-vs_c';
const cookie = (value: string) => `${NAME}=${value}`;

describe('the file', () => {
  it('has no import, no clock and no DOM', () => {
    const code = readFileSync(new URL('../../src/words.ts', import.meta.url), 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(?:\/\/|\/?\*)/.test(line))
      .join('\n');
    expect(code).not.toMatch(/\bimport\b|\bfrom\s+'|\brequire\b/);
    expect(code).not.toMatch(/Date\.now|new Date\(\)|\bperformance\b|Math\.random/);
    expect(code).not.toMatch(/\bdocument\b|\bwindow\b|\bnavigator\b|\bglobalThis\b|\bfetch\b/);
  });

  it('is one and the same for the script and for the server', () => {
    expect(site).toMatchObject({ ...door });
    expect({ ...door }).toEqual({
      ANSWER_COOKIE: NAME,
      ANSWER_SECTION: 'consent',
      VISITOR_COOKIE: '__Host-vs_v',
      WORDING: 1,
      BEACON,
      readAnswer,
      writeAnswer,
      standing,
      eventOf,
    });
  });

  it('holds the numbers of the beacon, and nobody changes them', () => {
    expect(BEACON).toEqual({
      events: 40,
      perMinute: 60,
      networkPerMinute: { line: 750, block: 1000 },
      sitePerMinute: 3000,
      link: 50,
      clicksPerVisit: 20,
      viewsPerVisit: 200,
      countedPerVisit: 200,
      refsPerPageDay: 200,
    });
    expect(Object.isFrozen(BEACON) && Object.isFrozen(BEACON.networkPerMinute)).toBe(true);
  });
});

describe('readAnswer and writeAnswer', () => {
  const answers: [string, Answer][] = [
    ['1.20261231.all.yes', { wording: 1, day: '20261231', what: 'all', basis: 'yes' }],
    ['1.20261231.stats.yes', { wording: 1, day: '20261231', what: 'stats', basis: 'yes' }],
    ['1.20280229.all.over', { wording: 1, day: '20280229', what: 'all', basis: 'over' }],
    ['12.20270101.stats.over', { wording: 12, day: '20270101', what: 'stats', basis: 'over' }],
    ['1.20261231.all.unasked', { wording: 1, day: '20261231', what: 'all', basis: 'unasked' }],
    ['1.20261231.none.no', { wording: 1, day: '20261231', what: 'none', basis: 'no' }],
    // A day ahead of today is well formed: `standing` judges it.
    ['1.99991231.all.yes', { wording: 1, day: '99991231', what: 'all', basis: 'yes' }],
  ];
  it.each(answers)('%s there and back', (text, answer) => {
    expect(writeAnswer(answer)).toBe(text);
    expect(readAnswer(cookie(text))).toEqual(answer);
  });

  it.each([
    '',
    '1',
    '1.20261231.all',
    '1.20261231.all.yes.',
    '1.20261231.all.yes.x',
    '.1.20261231.all.yes',
    '0.20261231.all.yes',
    '01.20261231.all.yes',
    '-1.20261231.all.yes',
    '1e0.20261231.all.yes',
    '10000.20261231.all.yes',
    '1.2026123.all.yes',
    '1.202612310.all.yes',
    '1.2026-12-31.all.yes',
    '1.20261231.ads.yes',
    '1.20261231.ALL.yes',
    '1.20261231.all.Yes',
    '1.20261231.all.signal',
    '1.20261231..yes',
    '1.20261231.all.',
    '"1.20261231.all.yes"',
    '1.20261231.all.yes\n',
    '1.20261231.all.yes ',
    ' 1.20261231.all.yes',
    '1%2E20261231%2Eall%2Eyes',
    '1.٢٠٢٦١٢٣١.all.yes',
    // What belongs to a yes and what to a refusal never mix.
    '1.20261231.stats.no',
    '1.20261231.all.no',
    '1.20261231.none.yes',
    '1.20261231.none.over',
    '1.20261231.none.unasked',
    // No such day.
    '1.20261301.all.yes',
    '1.20260001.all.yes',
    '1.20260100.all.yes',
    '1.20260132.all.yes',
    '1.20260229.all.yes',
    '1.20260431.all.yes',
    '1.21000229.all.yes',
    '1.00000101.all.yes',
    '1.00990101.all.yes',
  ])('refuses the value %j', (value) => {
    expect(readAnswer(cookie(value))).toBeNull();
  });

  const YES = cookie('1.20261231.all.yes');
  const NO = cookie('1.20261230.none.no');

  it.each([
    [`${YES}; a=1`, 'all'],
    [`a=1; ${YES}`, 'all'],
    [`a=1;${YES};b=2`, 'all'],
    [`a=1;\t  ${YES}`, 'all'],
    // The first of that name counts, also when it is malformed.
    [`${NO}; ${YES}`, 'none'],
    [`${YES}; ${NO}`, 'all'],
    [`${cookie('x')}; ${YES}`, undefined],
    [`${cookie('')}; ${YES}`, undefined],
    // Another name.
    [`x${YES}`, undefined],
    [`x=${YES}`, undefined],
    [YES.toLowerCase(), undefined],
    [`${NAME}2=1.20261231.all.yes`, undefined],
    [`${NAME} =1.20261231.all.yes`, undefined],
    [`${NAME}; ${YES}`, 'all'],
    // A space a browser does not cut off makes another name, which any page may set.
    [`\u00a0${YES}`, undefined],
    [`\u2000${YES}; ${NO}`, 'none'],
    [`\v${YES}`, undefined],
    [`a=1,${YES}`, undefined],
    ['', undefined],
    [null, undefined],
  ])('reads %j', (cookies, what) => {
    expect(readAnswer(cookies)?.what).toBe(what);
  });

  it('reads a long header at once', () => {
    const before = performance.now();
    expect(readAnswer(`${' '.repeat(200_000)}x${';\t '.repeat(100_000)}`)).toBeNull();
    expect(performance.now() - before).toBeLessThan(1_000);
  });
});

describe('standing', () => {
  const TODAY = '20270301';
  /** The day `age` days before `TODAY`. */
  const dayOf = (age: number) =>
    new Date(Date.UTC(2027, 2, 1) - age * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');

  type Row = [age: number, yes: Standing, refusal: Standing];
  const TABLE: Row[] = [
    [-400, 'none', 'stale'],
    [-2, 'none', 'stale'],
    [-1, 'track', 'stale'],
    [0, 'track', 'quiet'],
    [1, 'track', 'quiet'],
    [182, 'track', 'quiet'],
    [183, 'track', 'stale'],
    [364, 'track', 'stale'],
    [365, 'none', 'stale'],
    [399, 'none', 'stale'],
  ];

  describe.each(TABLE)('an answer %i days old', (age, yes, refusal) => {
    const day = dayOf(age);
    const no: Answer = { wording: WORDING, day, what: 'none', basis: 'no' };

    it.each(['stats', 'all'] as const)('%s', (what) => {
      for (const basis of ['yes', 'over', 'unasked'] as const) {
        const answer: Answer = { wording: WORDING, day, what, basis };
        expect([basis, standing(answer, TODAY, false)]).toEqual([basis, yes]);
        const kept = basis === 'over' && yes === 'track' ? 'track' : 'quiet';
        expect([basis, standing(answer, TODAY, true)]).toEqual([basis, kept]);
        // The question has another meaning now, or the script is older than the answer.
        for (const wording of [WORDING - 1, WORDING + 1]) {
          expect(standing({ ...answer, wording }, TODAY, false)).toBe('none');
          expect(standing({ ...answer, wording }, TODAY, true)).toBe('quiet');
        }
      }
    });

    it('a refusal', () => {
      expect(standing(no, TODAY, false)).toBe(refusal);
      expect(standing(no, TODAY, true)).toBe('quiet');
      for (const wording of [WORDING - 1, WORDING + 1]) {
        expect(standing({ ...no, wording }, TODAY, false)).toBe('stale');
        expect(standing({ ...no, wording }, TODAY, true)).toBe('quiet');
      }
    });

    it('half a refusal is one', () => {
      for (const signal of [false, true]) {
        for (const basis of ['yes', 'over', 'unasked'] as const) {
          expect(['quiet', 'stale']).toContain(standing({ ...no, basis }, TODAY, signal));
        }
        expect(['quiet', 'stale']).toContain(standing({ ...no, what: 'all' }, TODAY, signal));
      }
    });
  });

  it('no answer', () => {
    expect(standing(null, TODAY, false)).toBe('none');
    expect(standing(null, TODAY, true)).toBe('quiet');
  });

  it('a day nobody can read holds nothing', () => {
    const yes: Answer = { wording: WORDING, day: TODAY, what: 'all', basis: 'over' };
    const no: Answer = { wording: WORDING, day: TODAY, what: 'none', basis: 'no' };
    for (const bad of ['', '2027-03-01', '20270230', 'today']) {
      expect(standing(yes, bad, false)).toBe('none');
      expect(standing(yes, bad, true)).toBe('quiet');
      expect(standing(no, bad, false)).toBe('stale');
      expect(standing({ ...yes, day: bad }, TODAY, false)).toBe('none');
      expect(standing({ ...no, day: bad }, TODAY, false)).toBe('stale');
    }
  });

  it('counts days over the end of a year and a leap day', () => {
    const on = (day: string): Answer => ({ wording: WORDING, day, what: 'all', basis: 'yes' });
    expect(standing(on('20261231'), '20270101', false)).toBe('track');
    expect(standing(on('20270101'), '20261231', false)).toBe('track');
    expect(standing(on('20280101'), '20281230', false)).toBe('track');
    expect(standing(on('20280101'), '20281231', false)).toBe('none');
    expect(standing(on('20270101'), '20280101', false)).toBe('none');
  });
});

describe('eventOf', () => {
  const longest = `s${'x'.repeat(63)}`;

  it('knows a section by the pattern of the document', () => {
    expect(String(SECTION_PATTERN)).toBe(String(ID_PATTERN));
  });

  it.each([
    ['view', 'view', ''],
    ['seen:hero', 'seen', 'hero'],
    [`seen:${longest}`, 'seen', longest],
    ['depth:25', 'depth', '25'],
    ['depth:50', 'depth', '50'],
    ['depth:75', 'depth', '75'],
    ['depth:100', 'depth', '100'],
    ['click:hero.1.page', 'click', 'hero.1.page'],
    ['click:-.9.mail', 'click', '-.9.mail'],
    ['click:a_b-C.10.phone', 'click', 'a_b-C.10.phone'],
    [`click:${longest}.50.phone`, 'click', `${longest}.50.phone`],
    ['click:0.49.web', 'click', '0.49.web'],
    ['form:contact', 'form', 'contact'],
    ['sent:contact', 'sent', 'contact'],
  ])('%s', (text, kind, ref) => {
    expect(eventOf(text)).toEqual({ kind, ref });
  });

  it.each([
    '',
    ':',
    'view:',
    'view:hero',
    'View',
    ' view',
    'view\n',
    'seen',
    'seen:',
    'seen:-',
    'seen:-a',
    'seen:a.b',
    'seen:a b',
    'seen:a\n',
    'seen:a:b',
    'seen:é',
    `seen:${longest}x`,
    'depth:0',
    'depth:26',
    'depth:025',
    'depth:1000',
    'depth:',
    'click:hero',
    'click:hero.1',
    'click:hero.1.page.x',
    'click:hero.0.page',
    'click:hero.01.page',
    'click:hero.51.page',
    'click:hero.100.page',
    'click:hero.1e1.page',
    'click:hero.-1.page',
    'click:hero..page',
    'click:.1.page',
    'click:--.1.page',
    'click:hero.1.pages',
    'click:hero.1.',
    'form:-',
    'sent:-',
    'sent:a@example.test',
    'typed:hero',
    'other:hero',
    'constructor:hero',
    '__proto__:hero',
    'see:hero',
    `seen:${'x'.repeat(100_000)}`,
  ])('refuses %j', (text) => {
    expect(eventOf(text)).toBeNull();
  });
});
