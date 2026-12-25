import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as format from '../../../src/finder/catalogue/format';

const {
  cityPartKey,
  compareText,
  foldPostal,
  foldText,
  indexFileKey,
  postalPartKey,
  regionPartKey,
  squareFileKey,
} = format;

const R = '2026-12-16.0';

/** The contract of autobuild/steps/TLFCS03a.md: design 9.1 and 9.2, and the files of the catalogue. */
const CONTRACT = `
export interface CataloguePlace {
  id: string;
  name: string; category: string; otherCategories: string[];
  country: string; region: string | null; city: string | null; postalCode: string | null; street: string | null;
  lat: number; lng: number;
  site: string | null; phone: string | null;
  confidence: number;
  source: 'overture';
}
export interface CatalogueReader {
  release(): Promise<string | null>;
  count(search: { categories: string[]; places: FinderPlace[] }): Promise<number>;
  page(search: { categories: string[]; places: FinderPlace[] }, salt: string, cursor: string | null):
    Promise<{ places: CataloguePlace[]; next: string | null }>;
}
export interface FinderPlace {
  country: string; region: string | null; city: string | null; postalPrefix: string | null;
  radiusKm: number | null;
}
export interface SquareFile { v: 1; square: string; places: CataloguePlace[] }
export type Counts = number[];
export interface IndexSquare { key: string; places: number; bytes: number; sha256: string }
export interface IndexRegion { name: string; fold: string; places: number; counts: Counts; squares: number[] }
export interface IndexFile {
  v: 1; release: string; country: string; places: number;
  categories: string[];
  counts: Counts;
  squares: IndexSquare[];
  regionParts: IndexPart[]; postalParts: IndexPart[]; cityParts: IndexPart[];
}
export interface IndexPart { from: string; to: string; bytes: number; sha256: string }
export interface RegionPart { v: 1; release: string; country: string; part: number; regions: IndexRegion[] }
export interface IndexPostal { fold: string; places: number; counts: Counts; squares: number[] }
export interface PostalPart { v: 1; release: string; country: string; part: number; postal: IndexPostal[] }
export interface IndexCity {
  name: string; fold: string; region: string;
  lat: number; lng: number;
  box: [number, number, number, number];
  places: number; counts: Counts; postal: [string, number][];
  squares: number[];
}
export interface CityPart { v: 1; release: string; country: string; part: number; cities: IndexCity[] }
`;

/** The types of a source: per name its members in order, without comments and layout. */
function typesOf(source: string): Record<string, string[]> {
  const plain = source
    .replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')
    .replaceAll(/\s+/g, ' ')
    .replaceAll(/ ?([{}()[\]:;,|<>=]) ?/g, '$1')
    .replaceAll(/[,;]([)\]}])/g, '$1');
  const found: Record<string, string[]> = {};
  // A body holds braces one level deep at most.
  for (const [, name, body] of plain.matchAll(/export interface (\w+)\{((?:[^{}]|\{[^{}]*\})*)\}/g))
    found[name as string] = (body as string).split(';');
  for (const [, name, type] of plain.matchAll(/export type (\w+)=([^;]+);/g))
    found[name as string] = [type as string];
  // Nothing is left out: not exported, extended, or of a form the patterns above do not know.
  expect(Object.keys(found)).toHaveLength(plain.match(/\b(?:interface|type) \w+/g)?.length ?? 0);
  return found;
}

describe('the types and constants', () => {
  it('are those of the contract, member for member', () => {
    const source = readFileSync(
      new URL('../../../src/finder/catalogue/format.ts', import.meta.url),
      'utf8',
    );
    const contract = typesOf(CONTRACT);
    expect(Object.keys(contract)).toHaveLength(14);
    expect(contract.IndexFile).toHaveLength(10);
    expect(typesOf(source)).toEqual(contract);
  });

  it('have the agreed limits', () => {
    expect(format.MAX_SQUARE_PLACES).toBe(5000);
    expect(format.MIN_ZOOM).toBe(8);
    expect(format.MAX_ZOOM).toBe(14);
    expect(format.MAX_FILE_BYTES).toBe(4_194_304);
  });
});

describe('the keys', () => {
  it('are where the design puts them', () => {
    const at = `p/finder/places/${R}/SE`;
    expect(squareFileKey(R, 'SE', '8-140-75')).toBe(`${at}/8-140-75.json.gz`);
    expect(squareFileKey(R, 'SE', '14-0-16383-12')).toBe(`${at}/14-0-16383-12.json.gz`);
    expect(indexFileKey(R, 'SE')).toBe(`${at}/index.json.gz`);
    expect(regionPartKey(R, 'SE', 1)).toBe(`${at}/regions-1.json.gz`);
    expect(postalPartKey(R, 'SE', 2)).toBe(`${at}/postal-2.json.gz`);
    expect(cityPartKey(R, 'SE', 10)).toBe(`${at}/index-10.json.gz`);
  });

  const every: [string, (release: string, country: string) => string][] = [
    ['squareFileKey', (r, c) => squareFileKey(r, c, '8-1-1')],
    ['indexFileKey', indexFileKey],
    ['regionPartKey', (r, c) => regionPartKey(r, c, 1)],
    ['postalPartKey', (r, c) => postalPartKey(r, c, 1)],
    ['cityPartKey', (r, c) => cityPartKey(r, c, 1)],
  ];

  it.each(every)('%s refuses a wrong release or country', (_name, key) => {
    for (const release of [
      ...['', '..', '../x', '2026-12-16', '2026-12-16.', '2026-12-16.0000', '1999-12-16.0'],
      ...['2026-12-16.0/..', '2026-12-16.0/', '/2026-12-16.0', ' 2026-12-16.0', '2026-12-16.0\n'],
      ...['2026-12-16.0%2f', '2026-1-16.0', '２026-12-16.0', 'latest'],
    ])
      expect(() => key(release, 'SE'), release).toThrow('not a release');
    for (const country of ['', '..', 'se', 'Se', 'S', 'SWE', 'S/', '/S', 'SE/', 'SE\n', 'ÅÄ', '.S'])
      expect(() => key(R, country), country).toThrow('not a country');
    // What untyped callers (the .mjs tools) could pass: a list reads as its only member.
    for (const wrong of [undefined, null, [R], ['SE'], {}]) {
      expect(() => key(wrong as string, 'SE')).toThrow('not a release');
      expect(() => key(R, wrong as string)).toThrow('not a country');
    }
  });

  it('refuse a square of another form, or one that is no tile', () => {
    for (const square of [
      ...['', '..', '8', '8-1', '8-1-', '8/1/1', '../8-1-1', '8-1-1/..', '8-1-1\n', ' 8-1-1'],
      ...['index', '8-1-1-', '8-1-1-0', '8-1-1-01', '8-1-1-1-1', '8-01-1', '08-1-1', '8--1-1'],
      ...[
        '7-1-1',
        '15-1-1',
        '8-256-1',
        '8-1-256',
        '14-16384-0',
        '14-0-16384',
        '8-1.5-1',
        '8-1e1-1',
      ],
    ])
      expect(() => squareFileKey(R, 'SE', square), square).toThrow('not a square');
    expect(() => squareFileKey(R, 'SE', ['8-1-1'] as unknown as string)).toThrow('not a square');
  });

  it.each([
    ['regionPartKey', regionPartKey],
    ['postalPartKey', postalPartKey],
    ['cityPartKey', cityPartKey],
  ])('%s refuses a part that is not a whole number from 1', (_name, key) => {
    for (const part of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1e21])
      expect(() => key(R, 'SE', part), String(part)).toThrow('not a part');
    for (const part of ['1', '../1', null, undefined, [1]])
      expect(() => key(R, 'SE', part as number)).toThrow('not a part');
  });
});

describe('foldText', () => {
  it.each([
    // Swedish
    ['Göteborg', 'goteborg'],
    ['ÅRE', 'are'],
    ['Örnsköldsvik', 'ornskoldsvik'],
    ['Malmö  Östra-Förstaden', 'malmo ostra forstaden'],
    // Norwegian
    ['Tromsø', 'tromso'],
    ['ÆRØY', 'aeroy'],
    ['Bærum', 'baerum'],
    ['Mo i Rana', 'mo i rana'],
    ['Kárášjohka/Karasjok', 'karasjohka karasjok'],
    // Finnish
    ['Jyväskylä', 'jyvaskyla'],
    ['Hämeenlinna (Tavastehus)', 'hameenlinna tavastehus'],
    ['Åbo', 'abo'],
    // French
    ["L'Haÿ-les-Roses", 'l hay les roses'],
    ['L’Haÿ–les–Roses', 'l hay les roses'],
    ['Saint-Étienne', 'saint etienne'],
    ['Besançon', 'besancon'],
    ["Provence-Alpes-Côte d'Azur", 'provence alpes cote d azur'],
    ['Trois-Rivières', 'trois rivieres'],
    // The others
    ['St. John’s', 'st john s'],
    ['Baile Átha Cliath', 'baile atha cliath'],
    ['Winston-Salem, N.C.', 'winston salem n c'],
  ])('%s is %s', (name, fold) => {
    expect(foldText(name)).toBe(fold);
  });

  it('is one for every spelling of the same letters', () => {
    for (const name of ['Ångström', 'Tromsø', 'Haÿ', 'Ǿ', 'ǽ', 'Đà Nẵng', '한국'])
      for (const form of ['NFC', 'NFD', 'NFKC', 'NFKD'])
        expect(foldText(name.normalize(form)), `${name} ${form}`).toBe(foldText(name));
    // The Ångström sign, full-width letters, a ligature, spaces of other widths.
    expect(foldText('\u212bre')).toBe('are');
    expect(foldText('Ｏｓｌｏ')).toBe('oslo');
    expect(foldText('Ru\ufb01ac')).toBe('rufiac');
    expect(foldText('\u00a0Le\u202fMans\u3000\t')).toBe('le mans');
  });

  it.each([
    ['Œuilly', 'oeuilly'],
    ['Sacré-Cœur', 'sacre coeur'],
    ['Đà Nẵng', 'da nang'],
    ['đakovo', 'dakovo'],
    ['Seyðisfjörður', 'seydisfjordur'],
    ['ÐÓRSHÖFN', 'dorshofn'],
    ['Łódź', 'lodz'],
    ['Wałbrzych', 'walbrzych'],
  ])('writes the letters that have no mark of their own as others do: %s is %s', (name, fold) => {
    expect(foldText(name)).toBe(fold);
  });

  it('is one for the okina and every apostrophe that stands for it', () => {
    // The okina, the letters beside it, quotation marks, the prime, the full-width one, two accents.
    for (const sign of [
      ...['\u02bb', '\u02bc', '\u02bd', '\u02be', '\u02bf'],
      ...["'", '\u2018', '\u2019', '\u201b', '\u2032', '\uff07', '`', '\u00b4'],
    ]) {
      expect(foldText(`Kapa${sign}a`), sign).toBe('kapa a');
      expect(foldText(`${sign}Ewa Beach`), sign).toBe('ewa beach');
    }
  });

  it('leaves out what is not seen', () => {
    // Soft hyphen, zero-width space and joiners, marks of direction, word joiner, byte order mark.
    for (const sign of [
      ...['\u00ad', '\u200b', '\u200c', '\u200d', '\u200e', '\u200f', '\u061c'],
      ...['\u202a', '\u202e', '\u2060', '\u2066', '\u2069', '\ufeff'],
    ]) {
      const point = sign.codePointAt(0)?.toString(16);
      expect(foldText(`${sign}Upp${sign}sala${sign}`), point).toBe('uppsala');
      expect(foldText(`Malmo${sign}\u0308 Syd`), point).toBe('malmo syd');
      expect(foldText(`San ${sign} Jose`), point).toBe('san jose');
      expect(foldText(sign), point).toBe('');
    }
    expect(foldPostal('111\u200b22')).toBe('11122');
  });

  it('does not depend on the locale', () => {
    // With the rules of Turkish the first would begin with a dotless i.
    expect(foldText('ISTANBUL')).toBe('istanbul');
    expect(foldText('İstanbul')).toBe('istanbul');
  });

  it('leaves nothing of space and punctuation', () => {
    expect(foldText('')).toBe('');
    expect(foldText(' .-/ ')).toBe('');
    expect(foldText('a`b´c|d+e_f&g')).toBe('a b c d e f g');
  });

  it('changes nothing in a name that is folded, for every character below U+20000', () => {
    const changed: string[] = [];
    for (let point = 0; point < 0x20000; point += 1) {
      const once = foldText(`a${String.fromCodePoint(point)}b`);
      if (foldText(once) !== once) changed.push(point.toString(16));
    }
    expect(changed).toEqual([]);
  });
});

describe('foldPostal', () => {
  it.each([
    ['111 22', '11122'],
    ['11122', '11122'],
    ['\u00a0111\u00a022 ', '11122'],
    ['0150', '0150'],
    ['E1 6AN', 'e1 6an'],
    ['E16 4AA', 'e16 4aa'],
    ['M5V 2T6', 'm5v 2t6'],
    ['94105-1234', '941051234'],
    ['SE-111 22', 'se 111 22'],
    ['', ''],
    [' - ', ''],
  ])('%j is %j', (code, fold) => {
    expect(foldPostal(code)).toBe(fold);
  });

  it('keeps E1 and E16 apart in the first 3 characters', () => {
    expect(foldPostal('E1 6AN').slice(0, 3)).toBe('e1 ');
    expect(foldPostal('E16 4AA').slice(0, 3)).toBe('e16');
  });
});

describe('compareText', () => {
  it('orders by code point', () => {
    const ordered = [
      ...['', ' ', '-', '1', '10', '2', 'A', 'Z', 'a', 'a b', 'aa', 'ab', 'z', 'ä', 'ö'],
      // U+FF5E lies before U+1F600 and U+1F601, though its code unit lies after theirs.
      ...['\uff5e', '\u{1f600}', '\u{1f600}a', '\u{1f601}', '\u{10ffff}'],
    ];
    for (const [i, a] of ordered.entries())
      for (const [j, b] of ordered.entries())
        expect(compareText(a, b), `${a} ${b}`).toBe(Math.sign(i - j));
    expect([...ordered].reverse().sort(compareText)).toEqual(ordered);
    expect([...ordered].sort()).not.toEqual(ordered);
  });

  it('agrees with a plain comparison of the code points, halves of pairs included', () => {
    const plain = (a: string, b: string): number => {
      const [x, y] = [a, b].map((s) => [...s].map((c) => c.codePointAt(0) as number));
      for (let i = 0; i < Math.max(x?.length ?? 0, y?.length ?? 0); i += 1) {
        const difference = (x?.[i] ?? -1) - (y?.[i] ?? -1);
        if (difference !== 0) return Math.sign(difference);
      }
      return 0;
    };
    const units = ['a', '\ud83d', '\ud83e', '\ude00', '\ude01', '\uff5e'];
    let texts = [''];
    for (let length = 0; length < 3; length += 1)
      texts = [...new Set([...texts, ...texts.flatMap((t) => units.map((u) => t + u))])];
    const wrong: string[] = [];
    for (const a of texts)
      for (const b of texts)
        if (compareText(a, b) !== plain(a, b)) wrong.push(JSON.stringify([a, b]));
    expect(texts).toHaveLength(259);
    expect(wrong).toEqual([]);
  });
});
