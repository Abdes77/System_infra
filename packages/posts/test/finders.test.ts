// @vitest-environment node
// Rules 1, 2, 4 and 5 of autobuild/archive/TPO9/steps/TPO9-DEFINITIONS.md, each clause with a text that fits and one
// that does not.
import { describe, expect, it } from 'vitest';
import { addressesIn, hashtagsIn, mentionsIn } from '../src/finders.ts';

type Range = { from: number; to: number };
const parts = (text: string, found: readonly Range[]) =>
  found.map(({ from, to }) => text.slice(from, to));
const certain = (text: string) =>
  parts(
    text,
    addressesIn(text).filter((a) => a.certain),
  );
const doubtful = (text: string) =>
  parts(
    text,
    addressesIn(text).filter((a) => !a.certain),
  );
const tags = (text: string) => parts(text, hashtagsIn(text));
const names = (text: string) => parts(text, mentionsIn(text));

describe('rule 1: an address with http(s)', () => {
  it.each([
    ['any case of the scheme', 'HtTpS://example.com', ['HtTpS://example.com']],
    ['http', 'see http://example.com now', ['http://example.com']],
    ['after a letter with an accent', 'éhttps://example.com', ['https://example.com']],
    ['letters with accents in the host', 'https://exämple.com/ö', ['https://exämple.com/ö']],
    ['digits and hyphens', 'https://a-1.example.com', ['https://a-1.example.com']],
    ['a port', 'https://example.com:8080/a', ['https://example.com:8080/a']],
    ['path, query, fragment', "https://example.com/a?b=1&c=%20#d!$'*+,;", null],
    ['@ and : in a path', 'https://example.com/@a:b', ['https://example.com/@a:b']],
    ['a last /', 'https://example.com/a/', ['https://example.com/a/']],
    ['a last #', 'https://example.com/a#', ['https://example.com/a#']],
    ['a full stop after it', 'https://example.com/a.', ['https://example.com/a']],
    ['a question mark after it', 'https://example.com?', ['https://example.com']],
    ['a bracket ends it', 'https://example.com/a(b)', ['https://example.com/a']],
    ['a last label that is none', 'https://example.com.nosuch/a', ['https://example.com']],
    ['CJK ends it', 'https://example.com/a日', ['https://example.com/a']],
  ])('finds %s', (_name, text, want) => {
    expect(certain(text)).toEqual(want ?? ['https://example.com/a?b=1&c=%20#d']);
  });

  it.each([
    ['after an ASCII letter', 'xhttps://example.com'],
    ['after a digit', '1https://example.com'],
    ['after @', '@https://example.com'],
    ['after #', '#https://example.com'],
    ['after $', '$https://example.com'],
    ['after _', '_https://example.com'],
    ['after .', '.https://example.com'],
    ['after /', '/https://example.com'],
    ['after -', '-https://example.com'],
    ['a last label that is none', 'https://example.notatld'],
    ['a host with no dot', 'https://localhost/a'],
    ['a number for a host', 'https://192.168.0.1'],
    ['user info', 'https://user@example.com'],
    ['user info with a dot', 'https://john.smith@example.com'],
    ['user info with a password', 'https://john.smith:pw@example.com'],
    ['_ in the host', 'https://my_host.com/a'],
    ['_ after the host', 'https://example.com_a'],
    ['another scheme', 'ftp://example.com'],
  ])('finds none: %s', (_name, text) => {
    expect(certain(text)).toEqual([]);
    expect(doubtful(text)).toEqual([]);
  });

  it('reads several addresses joined by a colon, up to the one with user info', () => {
    expect(doubtful('a.com:b.com:c.com')).toEqual(['a.com', 'b.com', 'c.com']);
    expect(doubtful('a.com:b.com:c@d.com')).toEqual([]);
    expect(doubtful('a.com:b.com c.com:d.com')).toEqual(['a.com', 'b.com', 'c.com', 'd.com']);
  });

  it('keeps the order of the text and both kinds', () => {
    const text = 'a.example.com then https://b.example.com';
    expect(addressesIn(text)).toEqual([
      { from: 0, to: 13, certain: false },
      { from: 19, to: text.length, certain: true },
    ]);
  });
});

describe('rule 2: an address without http(s)', () => {
  it.each([
    ['a path', 'at ours.example.com/a.', 'ours.example.com/a'],
    ['any case of the last label', 'Example.COM', 'Example.COM'],
    ['after CJK', '日本example.com', 'example.com'],
    ['a short word that is a last label', 'is.it', 'is.it'],
    ['more digits than a port has', 'example.com:0812345678', 'example.com'],
    ['another in its path', 'a.se/?to=https://b.se', 'a.se/?to=https://b.se'],
    ['a sentence without a blank', 'ours.example.com.Then we', 'ours.example.com'],
    ['the longest known host', 'example.com.se.nosuch.x1', 'example.com.se'],
    // X counts 23 for it; no blank stands between it and the `@` in the path before.
    ['behind a certain one', 'https://a.example.com/a@Ⅷb.example.com', 'b.example.com'],
    ['before a mail host like path', 'example.com/@ours', 'example.com/@ours'],
  ])('finds %s', (_name, text, want) => {
    expect(doubtful(text)).toEqual([want]);
  });

  it.each([
    ['a word that is no last label', 'today.Come on'],
    ['a file name', 'file.txt'],
    ['a number', 'v2.0.1 and 1.5 m'],
    ['a mail address', 'a@example.com'],
    ['the name before the @ of a mail address', 'john.smith@example.com'],
    ['a mail address with + in it', 'bob.info+a@example.com'],
    ['after @', '@example.com'],
    ['_ before it', 'my_host.com'],
  ])('finds none in %s', (_name, text) => {
    expect(addressesIn(text)).toEqual([]);
  });
});

describe('rule 4: a hashtag', () => {
  it.each([
    ['the sign #', '#boats', ['#boats']],
    ['the wide sign', '＃boats', ['＃boats']],
    ['letters, marks, digits, _', '#båt_2e\u0301', ['#båt_2e\u0301']],
    ['another script', '#日本', ['#日本']],
    ['after a bracket or a dot', '(#a).#b', ['#a', '#b']],
    ['after another #', '##boats', ['#boats']],
    ['digits with one letter', '#1st', ['#1st']],
    ['after a number that is no digit', '½#boats Ⅷ＃sea', ['#boats', '＃sea']],
    ['up to a number that is no digit', '#m²', ['#m']],
    ['a full stop after it', '#boats.', ['#boats']],
  ])('finds %s', (_name, text, want) => {
    expect(tags(text)).toEqual(want);
  });

  it.each([
    ['digits alone', '#1'],
    ['_ alone', '#_'],
    ['after a letter', 'a#b'],
    ['after a letter outside the first plane', '𝒜#b'],
    ['after a digit', '1#b'],
    ['after a mark', 'e\u0301#b'],
    ['after _', '_#b'],
    ['after &', '&#b'],
    ['after /', '/#b'],
    ['inside an address', 'https://example.com/?a=#c'],
    ['the sign alone', '# boats'],
  ])('finds none: %s', (_name, text) => {
    expect(tags(text)).toEqual([]);
  });
});

describe('rule 5: a mention', () => {
  it.each([
    ['the sign @', 'hi @ours', ['@ours']],
    ['the wide sign', '＠ours', ['＠ours']],
    ['letters, digits, _', '@Our_2', ['@Our_2']],
    ['inner dots', '@our.boats', ['@our.boats']],
    ['without the dot at the end', 'hi @two.', ['@two']],
    ['ASCII only', '@josé', ['@jos']],
    ['after a bracket', '(@ours)', ['@ours']],
  ])('finds %s', (_name, text, want) => {
    expect(names(text)).toEqual(want);
  });

  it.each([
    ['after a letter', 'a@ours'],
    ['after a digit', '1@ours'],
    ['after a mark', 'e\u0301@ours'],
    ['after _', '_@ours'],
    ['after @', '@@ours'],
    ['after .', '.@ours'],
    ['after -', '-@ours'],
    ['after +', '+@ours'],
    ['inside an address', 'https://example.com/?a=@ours'],
    ['inside a mail address', 'a!@example.com'],
    ['the sign alone', '@ ours'],
    ['no ASCII', '@日本'],
  ])('finds none: %s', (_name, text) => {
    expect(names(text)).toEqual([]);
  });
});
