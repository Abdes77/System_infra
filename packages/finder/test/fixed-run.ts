// Registers the tests of the fixed texts: the letter's lines, the stop page and the caller's text.
// `fixed.test.ts` (happy-dom) and `fixed.node.test.ts` (node) both call it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import texts from '../src/data/fixed-texts.json' with { type: 'json' };
import type { Duty, FinderLanguage, FixedPart, FoundWhere, StopFacts } from '../src/index.ts';
import {
  callerText,
  finishLetter,
  fixedLanguageOf,
  fixedTexts,
  openCountries,
  stopPage,
} from '../src/index.ts';

const LANGUAGES: FinderLanguage[] = ['sv', 'fi', 'nb', 'fr', 'en'];
const OF: Record<string, FinderLanguage[]> = {
  SE: ['sv'],
  FI: ['fi', 'sv'],
  NO: ['nb'],
  FR: ['fr'],
  IE: ['en'],
  GB: ['en'],
  US: ['en'],
  CA: ['en', 'fr'],
};
const COUNTRY_OF: Record<FinderLanguage, string> = {
  sv: 'SE',
  fi: 'FI',
  nb: 'NO',
  fr: 'FR',
  en: 'US',
};
const DUTIES: Duty[] = ['who', 'postal_address', 'where_found', 'stop_link', 'is_advertising'];
/** The words that say in `who` that the letter is marketing. */
const MARKETING: Record<FinderLanguage, RegExp> = {
  sv: /kommersiellt brev \(marknadsföring\)/,
  fi: /kaupallinen viesti \(markkinointia\)/,
  nb: /kommersielt brev \(markedsføring\)/,
  fr: /message commercial \(publicité/,
  en: /commercial letter \(marketing\)/,
};
const PAGE_KEYS = (
  'title who reach data data_name data_address data_phone data_email data_website source_page ' +
  'source_open_data purpose basis recipients transfer kept scored right_see right_correct ' +
  'right_erase right_restrict right_object complain_general button done gone'
).split(' ');

const fixedFor = (language: FinderLanguage, over: Partial<FixedPart> = {}): FixedPart => ({
  country: COUNTRY_OF[language],
  language,
  sender: { legalName: 'Nord Ab', postalAddress: 'Kajen 1, 111 11 Stockholm' },
  found: { url: 'https://bygg.example/kontakt', on: '2026-12-01' },
  stopUrl: 'https://erp.example/stop/abc',
  ...over,
});
const draft = { subject: 'Hello', paragraphs: ['One.', 'Two.'], usedFacts: [], usedQuote: null };
const PAGE: FoundWhere = { kind: 'page', url: 'https://bygg.example/kontakt', on: '2026-12-01' };
const OPEN: FoundWhere = { kind: 'open_data', name: 'Bolagsregistret', on: '2026-11-30' };
const factsFor = (found: FoundWhere): StopFacts => ({
  sender: { legalName: 'Nord Ab', postalAddress: 'Kajen 1' },
  data: [
    { kind: 'name', value: 'Bygg Ab' },
    { kind: 'address', value: 'Gatan 2' },
    { kind: 'phone', value: '+46 8 1' },
    { kind: 'email', value: 'info@bygg.example' },
    { kind: 'website', value: 'https://bygg.example' },
  ],
  found,
});
const keysAndPlaces = (group: Record<string, string>) =>
  Object.entries(group).map(([key, text]) => [key, (text.match(/\{\w+\}/g) ?? []).sort()]);

export function registerFixedTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('the texts', () => {
    it.each(LANGUAGES)('%s has the keys and places of English, none blank', (language) => {
      const mine = fixedTexts(language);
      const en = fixedTexts('en');
      for (const group of ['letter', 'stopPage', 'caller'] as const) {
        expect(keysAndPlaces(mine[group])).toEqual(keysAndPlaces(en[group]));
        expect(Object.values(mine[group]).filter((text) => text.trim() === '')).toEqual([]);
      }
      expect(Object.keys(mine.letter)).toEqual(DUTIES);
      expect(Object.keys(mine.stopPage)).toEqual(PAGE_KEYS);
      expect(mine.letter.who).toMatch(MARKETING[language]);
      // As long as the guard's `recent` keeps the same sender away.
      expect(mine.stopPage.purpose).toMatch(/ 12 /);
    });

    it('gives a copy', () => {
      fixedTexts('en').letter.who = 'other';
      expect(fixedTexts('en').letter.who).not.toBe('other');
    });

    it('has a complaint line for exactly each open country in each of its languages', () => {
      const lines: Record<string, object> = texts.complaint;
      expect(Object.keys(lines).sort()).toEqual(openCountries(['email', 'call']));
      for (const [country, languages] of Object.entries(OF)) {
        expect(Object.keys(lines[country] ?? {})).toEqual(languages);
        for (const line of Object.values(lines[country] ?? {})) {
          expect(line).toMatch(/: .+, https:\/\/\S+$/);
        }
      }
    });
  });

  describe('fixedLanguageOf', () => {
    it.each([
      ['FI', 'sv', 'sv'],
      ['FI', 'en', 'fi'],
      // The language of a plan is a tag.
      ['FI', 'sv-SE', 'sv'],
      ['CA', 'fr-CA', 'fr'],
      ['CA', 'fr', 'fr'],
      ['SE', 'nb', 'sv'],
      ['DE', 'sv', 'en'],
      ['toString', 'fi', 'en'],
    ])('%s wanting %s: %s', (country, wanted, got) => {
      expect(fixedLanguageOf(country, wanted)).toBe(got);
    });

    it.each([null, undefined, 1, Object.create(null)])(
      'does not throw for a language that is no text (%#)',
      (wanted) => {
        expect(fixedLanguageOf('FI', wanted as string)).toBe('fi');
      },
    );
  });

  describe('finishLetter', () => {
    it.each(LANGUAGES)('%s writes one line per duty, in the order of the type', (language) => {
      const { subject, text } = finishLetter(draft, [...DUTIES].reverse(), fixedFor(language));
      expect(subject).toBe('Hello');
      expect(text.startsWith('One.\n\nTwo.\n\n')).toBe(true);
      expect(text).not.toContain('-- ');
      const lines = text.split('\n\n')[2]?.split('\n') ?? [];
      expect(lines).toHaveLength(5);
      const letter = fixedTexts(language).letter;
      expect(lines[0]).toBe(letter.who.replace('{legalName}', 'Nord Ab'));
      expect(lines[1]).toContain('Kajen 1, 111 11 Stockholm');
      expect(lines[2]).toContain('2026-12-01');
      expect(lines[2]).toMatch(/https:\/\/bygg\.example\/kontakt$/);
      expect(lines[3]).toMatch(/https:\/\/erp\.example\/stop\/abc$/);
      expect(lines[4]).toBe(letter.is_advertising);
    });

    it('leaves is_advertising out when it is no duty, and takes a draft without paragraphs', () => {
      const { text } = finishLetter(
        { ...draft, paragraphs: [] },
        DUTIES.slice(0, 4),
        fixedFor('sv'),
      );
      expect(text.split('\n')).toHaveLength(4);
      expect(text).not.toContain(fixedTexts('sv').letter.is_advertising);
    });

    it('puts values in as they are, once', () => {
      const legalName = 'A {legalName} {stopUrl} $& $1 <b>';
      const { text } = finishLetter(draft, DUTIES, {
        ...fixedFor('en'),
        sender: { legalName, postalAddress: '{on} $$ <' },
      });
      expect(text).toContain(`from ${legalName}\n`);
      expect(text).toContain('Postal address: {on} $$ <');
    });

    it.each(LANGUAGES)('%s sets no second full stop after a name like Acme Inc.', (language) => {
      const sender = { legalName: 'Acme Inc.', postalAddress: 'Main Street 1' };
      const shown = [
        finishLetter(draft, DUTIES, fixedFor(language, { sender })).text,
        ...stopPage({ ...factsFor(PAGE), sender }, language, null).paragraphs,
        ...callerText(language, { sender, found: PAGE }),
      ].join('\n');
      expect(shown.split('Acme Inc.')).toHaveLength(4);
      expect(shown).not.toContain('Acme Inc..');
    });

    describe('with a text that is blank', () => {
      afterEach(() => {
        vi.doUnmock('../src/data/fixed-texts.json');
        vi.resetModules();
      });

      it.each(DUTIES)('throws for the duty %s', async (duty) => {
        vi.resetModules();
        const sv = { ...texts.sv, letter: { ...texts.sv.letter, [duty]: ' ' } };
        vi.doMock('../src/data/fixed-texts.json', () => ({ default: { ...texts, sv } }));
        const changed = await import('../src/fixed.ts');
        const run = () => changed.finishLetter(draft, DUTIES, fixedFor('sv'));
        expect(run).toThrow(TypeError);
        expect(run).toThrow(`${duty} has no text`);
        expect(() => changed.finishLetter(draft, DUTIES, fixedFor('nb'))).not.toThrow();
      });
    });

    const good = fixedFor('sv');
    const sender = (over: object) => ({ sender: { ...good.sender, ...over } });
    const found = (over: object) => ({ found: { ...good.found, ...over } });
    it.each<[string, Partial<FixedPart>, RegExp]>([
      ['a blank name', sender({ legalName: ' ' }), /legalName is blank/],
      ['a name with a line break', sender({ legalName: 'A\nB' }), /line break/],
      ['a blank address', sender({ postalAddress: '' }), /postalAddress is blank/],
      ['an address with a line break', sender({ postalAddress: 'A\u2028B' }), /line break/],
      ['a blank day', found({ on: '' }), /found\.on is blank/],
      ['no real day', found({ on: '2026-02-30' }), /no day/],
      ['a blank page', found({ url: '' }), /found\.url is blank/],
      ['a page that is no address', found({ url: 'bygg.example' }), /found\.url is no web/],
      ['a stop link that is no address', { stopUrl: 'mailto:a@b.example' }, /stopUrl is no web/],
      ['a stop link with a space', { stopUrl: 'https://a.example/ x' }, /stopUrl is no web/],
      ['a stop link without a host', { stopUrl: 'https://' }, /stopUrl is no web/],
      ['a language of another country', { language: 'fi' }, /does not write/],
      ['a country without languages', { country: 'DE' }, /does not write/],
    ])('throws for %s', (_, over, message) => {
      const run = () => finishLetter(draft, DUTIES, { ...good, ...over });
      expect(run).toThrow(TypeError);
      expect(run).toThrow(message);
    });

    it('takes a stop link with an umlaut in its host, call after call', () => {
      const fixed = fixedFor('sv', { stopUrl: 'https://müller.example/stop' });
      let refused = 0;
      for (let call = 0; call < 6000; call += 1) {
        try {
          finishLetter(draft, DUTIES, fixed);
        } catch {
          refused += 1;
        }
      }
      expect(refused).toBe(0);
    });

    it.each(DUTIES.slice(0, 4))('throws when the duty %s is missing', (duty) => {
      const others = DUTIES.filter((one) => one !== duty);
      expect(() => finishLetter(draft, others, good)).toThrow(TypeError);
    });

    it.each(['other', 'toString'])('throws for the unknown duty %s', (duty) => {
      expect(() => finishLetter(draft, [...DUTIES, duty as Duty], good)).toThrow(/unknown duty/);
    });
  });

  describe('stopPage', () => {
    const places = Object.entries(OF).flatMap(([country, languages]) =>
      languages.map((language) => [country, language] as const),
    );

    it.each(places)('%s in %s shows every text, with and without facts', (country, language) => {
      const t = fixedTexts(language).stopPage;
      const line = (texts.complaint as Record<string, Record<string, string>>)[country]?.[language];
      const shown: string[] = [];
      for (const found of [PAGE, OPEN]) {
        const page = stopPage(factsFor(found), language, country);
        expect(page.complaint).toBe(line);
        expect(page.data).toEqual([
          `${t.data_name}: Bygg Ab`,
          `${t.data_address}: Gatan 2`,
          `${t.data_phone}: +46 8 1`,
          `${t.data_email}: info@bygg.example`,
          `${t.data_website}: https://bygg.example`,
        ]);
        expect(page.paragraphs).toHaveLength(10);
        expect(page.paragraphs.join()).not.toMatch(/\{\w+\}/);
        expect(page.paragraphs[0]).toContain('Nord Ab');
        expect(page.paragraphs[1]).toContain('Kajen 1');
        expect(page.paragraphs[3]).toContain(found.on);
        expect(page.paragraphs[3]).toContain(found.kind === 'page' ? found.url : found.name);
        expect(page.rights).toEqual([
          t.right_see,
          t.right_correct,
          t.right_erase,
          t.right_restrict,
          t.right_object,
        ]);
        expect([page.title, page.button, page.done]).toEqual([t.title, t.button, t.done]);
        shown.push(...page.paragraphs);
      }
      for (const key of ['data', 'purpose', 'basis', 'recipients', 'transfer', 'kept', 'scored']) {
        expect(shown).toContain(t[key as keyof typeof t]);
      }
      const gone = stopPage(null, language, country);
      expect(gone.paragraphs).toEqual([t.gone]);
      expect(gone.data).toEqual([]);
      expect([gone.complaint, gone.title, gone.button, gone.done]).toEqual([
        line,
        t.title,
        t.button,
        t.done,
      ]);
    });

    it('puts values in as they are, once', () => {
      const legalName = 'A {postalAddress} $& <b>';
      const found: FoundWhere = { kind: 'open_data', name: '{on} $1 <', on: '2026-11-30' };
      const facts = { ...factsFor(found), sender: { legalName, postalAddress: '{legalName}' } };
      const { paragraphs } = stopPage(facts, 'en', 'IE');
      expect(paragraphs[0]).toContain(legalName);
      expect(paragraphs[1]).toContain('its postal address, {legalName},');
      expect(paragraphs[3]).toContain('{on} $1 <, read on 2026-11-30');
      expect(callerText('en', { sender: { legalName }, found }).join()).toContain(legalName);
    });

    it('names another authority for another country of one language', () => {
      expect(stopPage(null, 'sv', 'SE').complaint).not.toBe(stopPage(null, 'sv', 'FI').complaint);
      expect(stopPage(null, 'en', 'IE').complaint).not.toBe(stopPage(null, 'en', 'US').complaint);
    });

    it('takes a language of the country', () => {
      expect(stopPage(null, 'en', 'FI')).toEqual(stopPage(null, 'fi', 'FI'));
    });

    it('never throws for its language: a tag is read, anything else is English', () => {
      const page = (language: unknown, country: string | null) =>
        stopPage(null, language as FinderLanguage, country);
      expect(page('sv-SE', null)).toEqual(page('sv', null));
      // `complaint` is a group of the file of texts and no language.
      for (const language of ['complaint', 'toString', '', null, undefined, Object.create(null)]) {
        expect(page(language, null)).toEqual(page('en', null));
        expect(page(language, 'DE')).toEqual(page('en', 'DE'));
        expect(page(language, 'FI')).toEqual(page('fi', 'FI'));
      }
    });

    it.each([null, 'DE', 'toString'])(
      'without a country line (%s): language as asked',
      (country) => {
        for (const language of LANGUAGES) {
          const page = stopPage(factsFor(PAGE), language, country);
          expect(page.title).toBe(fixedTexts(language).stopPage.title);
          expect(page.complaint).toBe(fixedTexts(language).stopPage.complain_general);
        }
      },
    );
  });

  describe('callerText', () => {
    it.each(LANGUAGES)('%s says who, from where and what to do with a no', (language) => {
      const t = fixedTexts(language).caller;
      for (const found of [PAGE, OPEN]) {
        const lines = callerText(language, { sender: { legalName: 'Nord Ab' }, found });
        expect(lines).toHaveLength(3);
        expect(lines[0]).toContain('Nord Ab');
        expect(lines[1]).toContain(found.on);
        expect(lines[1]).toContain(found.kind === 'page' ? found.url : found.name);
        expect(lines[2]).toBe(t.no);
      }
    });
  });
}
