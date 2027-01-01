// @vitest-environment node
import { gzipSync as gzipByNode } from 'node:zlib';
import { gzipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { PLACES_NOTES, placesFile, placesFileUrl } from '../src/places-file.ts';
import { MAX_UNPACKED_BYTES } from '../src/unpack.ts';
import countries from '../src/vendor/countries.json' with { type: 'json' };
import { BASE_CONTEXT as CTX, refusalProblems, runFixtures } from './fixtures.ts';

runFixtures('placesFileUrl', placesFileUrl, accountOf);
runFixtures('placesFile', placesFile, accountOf);

const INPUT = {
  url: 'https://example0001.blob.core.windows.net/geo/en.csv.gz?sig=example',
  country: null,
  text: null,
};
const HEAD = 'Location Id,Bing Display Name,Location Type,Replaces,Status,AdWords Location Id\n';
const reply = (body: Uint8Array) => ({ status: 200, headers: {}, body });
const read = (rows: string, change: { country?: string; text?: string } = {}) =>
  placesFile.parse(CTX, { ...INPUT, ...change }, reply(gzipSync(strToU8(HEAD + rows))));
const unreadable = (field: string | null) => ({
  ok: false,
  error: { class: 'unknown', code: 'places_unreadable', field, outcome: 'unknown' },
});

describe('the address', () => {
  const parse = (modified: unknown) =>
    placesFileUrl.parse(
      CTX,
      { language: 'en' },
      reply(strToU8(JSON.stringify({ FileUrl: INPUT.url, LastModifiedTimeUtc: modified }))),
    );

  it.each([
    ['2026-12-01T00:00:00', '2026-12-01T00:00:00Z'],
    ['2026-12-01T08:30:00.123Z', '2026-12-01T08:30:00.123Z'],
    ['2026-12-01T08:30:00+00:00', '2026-12-01T08:30:00Z'],
  ])('the time %s is UTC and says so', (vendor, modified) => {
    expect(parse(vendor)).toEqual({ ok: true, value: { url: INPUT.url, modified } });
  });

  it.each([null, '', 'yesterday', '2026-02-30T00:00:00Z', '2026-12-01T25:00:00Z', 1796083200])(
    'the time %j cannot be read',
    (vendor) => {
      expect(parse(vendor)).toMatchObject({ ok: false, error: { field: 'LastModifiedTimeUtc' } });
    },
  );

  it('is asked for in English only', () => {
    const run = () => placesFileUrl.build(CTX, { language: 'de' as 'en' });
    expect(refusalProblems({ code: 'unknown_language', field: 'language' }, run)).toEqual([]);
  });
});

describe('the country', () => {
  it('comes from the 227 names of the page, each with a code of its own', () => {
    const codes = Object.values(countries);
    expect(codes).toHaveLength(227);
    expect(new Set(codes).size).toBe(227);
    expect(codes.every((code) => /^[A-Z]{2}$/.test(code))).toBe(true);
    expect(countries).toMatchObject({ 'Hong Kong SAR': 'HK', Türkiye: 'TR', Korea: 'KR' });
  });

  it.each(['us', 'USA', '', 'United States'])('is refused as "%s"', (country) => {
    const run = () => placesFile.build(CTX, { ...INPUT, country });
    expect(refusalProblems({ code: 'unknown_country', field: 'country' }, run)).toEqual([]);
  });

  it('is empty for a name that only a program knows, and for none', () => {
    const rows = '1,constructor,City,,Active,\n2,__proto__,City,,Active,\n3,,City,,Active,\n';
    expect(read(rows, { country: 'US' })).toEqual({
      ok: true,
      value: [
        { id: '1', label: 'constructor', kind: 'City', country: '' },
        { id: '2', label: '__proto__', kind: 'City', country: '' },
        { id: '3', label: '', kind: 'City', country: '' },
      ],
    });
  });
});

describe('the file', () => {
  it('passes on a kind of place that is new, and only what is Active', () => {
    const rows =
      '1,Canada,Moon Base,,Active,\n2,Canada,City,,PendingDeprecation,\n3,Canada,City,,,\n';
    expect(read(rows)).toEqual({
      ok: true,
      value: [{ id: '1', label: 'Canada', kind: 'Moon Base', country: 'CA' }],
    });
  });

  it.each(['0', 'x', '1.5', '12345678901234567890'])('refuses a row with the id "%s"', (id) => {
    expect(read(`1,Canada,Country,,Active,\n${id},Canada,City,,Deprecated,\n`)).toMatchObject(
      unreadable('Location Id'),
    );
  });

  it('packed and cut at every tenth byte never throws and is never taken', () => {
    const rows = Array.from({ length: 300 }, (_, i) => `${i + 1},Town ${i}|Canada,City,,Active,\n`);
    const packed = gzipSync(strToU8(HEAD + rows.join('')));
    expect(placesFile.parse(CTX, INPUT, reply(packed))).toMatchObject({ ok: true });
    for (let length = 0; length < packed.length; length += 10) {
      const answer = placesFile.parse(CTX, INPUT, reply(packed.slice(0, length)));
      expect(answer, `${length}`).toMatchObject(unreadable(null));
    }
  });

  it('not packed and cut within a row is refused', () => {
    const body = strToU8(`${HEAD}1,Canada,Country,,Active,\n2,Laval|Quebec|Can`);
    expect(placesFile.parse(CTX, INPUT, reply(body))).toMatchObject(unreadable(null));
  });

  const large = new Uint8Array(MAX_UNPACKED_BYTES + 1);
  // Packed by Node, before the case: fflate takes several times as long, about as long as the reading.
  const largePacked = gzipByNode(large);

  it('that is too large says so, packed or not', () => {
    for (const body of [large, largePacked]) {
      expect(placesFile.parse(CTX, INPUT, reply(body))).toMatchObject({
        ok: false,
        error: { class: 'unknown', code: 'places_too_large', field: null, outcome: 'unknown' },
      });
    }
  });
});

it('the notes name what is not confirmed', () => {
  expect(Object.keys(PLACES_NOTES)).toEqual(['placesFileUrl', 'placesFile']);
  for (const word of ['unexpected_host', 'places_too_large', 'advises against']) {
    expect(PLACES_NOTES.placesFile?.note).toContain(word);
  }
});
