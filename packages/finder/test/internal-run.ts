// Registers the tests of the shared helpers in `src/internal` and of `random.ts`.
// `internal.test.ts` (happy-dom) and `internal.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import shared from '../src/data/shared-hosts.json' with { type: 'json' };
import { canonicalJson } from '../src/internal/canonical.ts';
import { dayNumber } from '../src/internal/dates.ts';
import { registeredDomainOf, sameOwnDomain } from '../src/internal/domain.ts';
import { fnv1a64, fnv1a128Hex, hash53 } from '../src/internal/hash.ts';
import { LANGUAGES, languagesOf, toFinderLanguage } from '../src/internal/languages.ts';
import { findPhrases, foldText, phraseList, wordsOf } from '../src/internal/words.ts';
import { mulberry32, picker } from './random.ts';

export function registerInternalTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('hash', () => {
    it.each([
      ['', 'cbf29ce484222325', '6c62272e07bb014262b821756295c58d'],
      ['a', 'af63dc4c8601ec8c', 'd228cb696f1a8caf78912b704e4a8964'],
      ['foobar', '85944171f73967e8', '343e1662793c64bf6f0d3597ba446f18'],
    ])('has the FNV-1a vectors of %j', (text, short, long) => {
      expect(fnv1a64(text)).toBe(BigInt(`0x${short}`));
      expect(fnv1a128Hex(text)).toBe(long);
    });

    it('hashes the UTF-8 bytes and keeps the low 53 bits', () => {
      expect(hash53('foobar')).toBe(5701457269057512);
      // `å` is the bytes c3 a5.
      let expected = 0xcbf29ce484222325n;
      for (const byte of [0xc3n, 0xa5n]) {
        expected = BigInt.asUintN(64, (expected ^ byte) * 0x100000001b3n);
      }
      expect(fnv1a64('å')).toBe(expected);
      expect(Number.isSafeInteger(hash53('å'))).toBe(true);
    });

    it('gives 32 hex digits also with leading zeros', () => {
      for (let i = 0; i < 200; i++) expect(fnv1a128Hex(`${i}`)).toMatch(/^[0-9a-f]{32}$/);
    });
  });

  describe('canonicalJson', () => {
    it('sorts keys by code unit, leaves undefined members out and writes no spaces', () => {
      const value = { b: 1, a: [true, null, 'x y', { d: undefined, c: -0 }], B: {}, ä: 2 };
      expect(canonicalJson(value)).toBe('{"B":{},"a":[true,null,"x y",{"c":0}],"b":1,"ä":2}');
      expect(canonicalJson({ 10: 1, 9: 2 })).toBe('{"10":1,"9":2}');
      expect(canonicalJson(Object.assign(Object.create(null), { a: 1 }))).toBe('{"a":1}');
      expect(canonicalJson('"\n')).toBe('"\\"\\n"');
    });

    it('writes a value that stands twice', () => {
      const twice = { a: 1 };
      expect(canonicalJson([twice, twice])).toBe('[{"a":1},{"a":1}]');
    });

    const itself: unknown[] = [];
    itself.push(itself);
    it.each([
      Number.NaN,
      Number.POSITIVE_INFINITY,
      undefined,
      () => 1,
      1n,
      Symbol('s'),
      new Date(0),
      new Map(),
      [undefined],
      new Array(1),
      { a: Number.NaN },
      itself,
    ])('throws a TypeError for case %#', (value) => {
      expect(() => canonicalJson(value)).toThrow(TypeError);
    });
  });

  describe('words', () => {
    it('folds a text', () => {
      expect(foldText('  Ｈej\u00a0\t\n DÄR ﬁn ')).toBe('hej där fin');
      expect(foldText('L’été ‘a’ d´b `c ‹d›')).toBe("l'été 'a' d'b 'c 'd'");
      expect(foldText('“A” „B” «C» ″')).toBe('"a" "b" "c" "');
      expect(foldText('A\u030a')).toBe('å');
      // Quotes that only NFKC brings out.
      expect(foldText('d｀b ŉ ‴ ＇ ＂')).toBe("d'b 'n ''' ' \"");
      const once = foldText('İ ǅ Å');
      expect(foldText(once)).toBe(once);
    });

    it('finds runs of letters, marks and digits with an inner apostrophe', () => {
      expect(wordsOf("L’été, c'est 24/7: 'ok' rock'n'roll e-post!")).toEqual([
        "l'été",
        "c'est",
        '24',
        '7',
        'ok',
        "rock'n'roll",
        'e',
        'post',
      ]);
      expect(wordsOf('हिन्दी')).toEqual(['हिन्दी']);
      expect(wordsOf(' … ')).toEqual([]);
    });

    it('turns a joined text into word lists', () => {
      expect(phraseList('Act now| last  chance ||!|free')).toEqual([
        ['act', 'now'],
        ['last', 'chance'],
        ['free'],
      ]);
      expect(phraseList('')).toEqual([]);
    });

    it('takes the longest phrase at each place and goes on behind it', () => {
      const lists = { a: phraseList('now|act'), b: phraseList('act now|now or never') };
      expect(findPhrases(wordsOf('Act now or never, now'), lists)).toEqual([
        { list: 'b', start: 0, length: 2 },
        { list: 'a', start: 4, length: 1 },
      ]);
    });

    it('matches whole words only, and the first named list wins a tie', () => {
      const lists = { first: phraseList('free'), second: phraseList('free') };
      expect(findPhrases(wordsOf('freedom carefree free'), lists)).toEqual([
        { list: 'first', start: 2, length: 1 },
      ]);
      expect(findPhrases(['act'], { a: phraseList('act now') })).toEqual([]);
      expect(findPhrases([], lists)).toEqual([]);
      expect(findPhrases(['x'], { a: [[]] })).toEqual([]);
    });
  });

  describe('domain', () => {
    it.each([
      ['https://WWW.Example.SE/a?b#c', 'example.se'],
      ['shop.example.co.uk', 'example.co.uk'],
      ['http://user:pw@a.example.com:8080/', 'example.com'],
      ['example.com.', 'example.com'],
      ['firm.wordpress.com', 'wordpress.com'],
      ['a.github.io', 'github.io'],
      ['www.räksmörgås.se', 'xn--rksmrgs-5wao1o.se'],
    ])('reads the registered domain of %s', (input, domain) => {
      expect(registeredDomainOf(input)).toBe(domain);
    });

    it.each([
      '127.0.0.1',
      'http://[::1]:3000/',
      'localhost',
      'http://localhost:3000',
      'app.localhost',
      'host.unknownzz',
      'co.uk',
      'com',
      'x..se',
      'not a host',
      'javascript:alert(1)',
      '',
    ])('has no registered domain for %j', (input) => {
      expect(registeredDomainOf(input)).toBeNull();
      expect(sameOwnDomain(input, input)).toBe(false);
    });

    it.each([
      ['https://www.firm.se/x', 'mail.firm.se'],
      ['räksmörgås.se', 'https://xn--rksmrgs-5wao1o.se'],
      ['firm.wordpress.com', 'https://www.Firm.WordPress.com/about'],
      ['a.myshopify.com', 'a.myshopify.com'],
    ])('%s and %s have one owner', (a, b) => {
      expect(sameOwnDomain(a, b)).toBe(true);
      expect(sameOwnDomain(b, a)).toBe(true);
    });

    it.each([
      ['firm.se', 'other.se'],
      ['firm.se', 'firm.fi'],
      ['firm.wordpress.com', 'wordpress.com'],
      ['a.myshopify.com', 'b.myshopify.com'],
      ['facebook.com', 'facebook.com'],
      ['https://www.facebook.com/a', 'https://facebook.com/b'],
      ['m.facebook.com/a', 'm.facebook.com/b'],
      ['sites.google.com/view/a', 'sites.google.com/view/b'],
      ['docs.google.com/a', 'docs.google.com/b'],
      ['maps.app.goo.gl/a', 'maps.app.goo.gl/b'],
      ['se.linkedin.com/company/a', 'se.linkedin.com/company/b'],
      ['sv-se.facebook.com/a', 'https://sv-se.facebook.com/b'],
      ['a.mystrikingly.com', 'b.mystrikingly.com'],
      ['amazon.fr/a', 'amazon.fr/b'],
      ['gmail.com', 'gmail.com'],
    ])('%s and %s do not', (a, b) => {
      expect(sameOwnDomain(a, b)).toBe(false);
      expect(sameOwnDomain(b, a)).toBe(false);
    });

    it('has about 80 or more shared hosts, each once, each with a registered domain', () => {
      const hosts = Object.values(shared).flatMap((list) => list.split('|'));
      expect(hosts.length).toBeGreaterThanOrEqual(80);
      expect(new Set(hosts).size).toBe(hosts.length);
      for (const host of hosts) {
        const domain = registeredDomainOf(host);
        expect(domain, host).not.toBeNull();
        // An entry under a domain only works when the domain is listed too.
        expect(hosts).toContain(domain);
        expect(sameOwnDomain(host, host), host).toBe(false);
      }
    });
  });

  describe('languages', () => {
    it('lists the five', () => {
      expect(LANGUAGES).toEqual(['sv', 'fi', 'nb', 'fr', 'en']);
    });

    it.each([
      ['SE', ['sv']],
      ['FI', ['fi', 'sv']],
      ['NO', ['nb']],
      ['FR', ['fr']],
      ['IE', ['en']],
      ['GB', ['en']],
      ['US', ['en']],
      ['CA', ['en', 'fr']],
      ['DE', []],
      ['se', []],
      ['constructor', []],
    ])('gives the languages of %s', (country, languages) => {
      expect(languagesOf(country)).toEqual(languages);
    });

    it.each([
      ['sv-SE', 'sv'],
      ['FI', 'fi'],
      ['no', 'nb'],
      ['nn-NO', 'nb'],
      ['nb-NO', 'nb'],
      ['fr-CA', 'fr'],
      ['en-Latn-GB', 'en'],
      ['de-DE', null],
      ['', null],
      ['svx', null],
    ])('reads the tag %j', (tag, language) => {
      expect(toFinderLanguage(tag)).toBe(language);
    });
  });

  describe('dayNumber', () => {
    it('counts days from 1970-01-01', () => {
      expect(dayNumber('1970-01-01')).toBe(0);
      expect(dayNumber('1969-12-31')).toBe(-1);
      expect(dayNumber('2026-03-01')).toBe((dayNumber('2026-02-28') as number) + 1);
      expect(dayNumber('2028-02-29')).toBe((dayNumber('2028-03-01') as number) - 1);
      expect(dayNumber('0099-01-01')).toBeLessThan(dayNumber('1900-01-01') as number);
    });

    it.each([
      '2026-02-30',
      '2026-02-29',
      '2100-02-29',
      '2026-13-01',
      '2026-00-10',
      '2026-01-00',
      '2026-04-31',
      '2026-1-01',
      '2026-01-01T00:00:00Z',
      ' 2026-01-01',
      '',
    ])('refuses %j', (day) => {
      expect(dayNumber(day)).toBeNull();
    });
  });

  describe('random', () => {
    it('gives the same numbers for the same seed, all in [0, 1)', () => {
      const run = (seed: number) => Array.from({ length: 100 }, mulberry32(seed));
      expect(run(1)).toEqual(run(1));
      expect(run(1)).not.toEqual(run(2));
      expect(run(1).every((n) => n >= 0 && n < 1)).toBe(true);
    });

    it('picks within its bounds', () => {
      const { below, pick, chance } = picker(mulberry32(7));
      const seen = new Set(Array.from({ length: 200 }, () => below(3)));
      expect([...seen].sort()).toEqual([0, 1, 2]);
      expect(['a', 'b']).toContain(pick(['a', 'b']));
      expect(chance(0)).toBe(false);
      expect(chance(1)).toBe(true);
    });
  });
}
