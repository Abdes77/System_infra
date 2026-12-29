// The invented catalogue (tools/finder/invented): the same rows for one seed, what toPlace keeps and
// drops of them, the files of a release, no e-mail address in any of them, and the dense city cut.
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type CityPart,
  foldPostal,
  type IndexFile,
  MAX_SQUARE_PLACES,
  type SquareFile,
} from '../../../packages/server/src/finder/catalogue/format';
import { categoryOf } from '../categories.mjs';
import datasets from '../datasets.json';
import { writeInventedCatalogue } from '../invented/catalogue.mjs';
import { INVENTED_COUNTRIES, inventedRows } from '../invented/rows.mjs';
import { toPlace } from '../place.mjs';

const RELEASE = '2000-01-01.0';
const rules = { countries: INVENTED_COUNTRIES, datasets };

const root = mkdtempSync(join(tmpdir(), 'finder-invented-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Every file under `dir`, by its key, unpacked. */
function filesOf(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
    const path = join(dir, name);
    if (statSync(path).isFile())
      files.set(relative(dir, path), gunzipSync(readFileSync(path)).toString('utf8'));
  }
  return files;
}

const jsonOf = <T>(files: Map<string, string>, country: string, file: string): T => {
  const text = files.get(`p/finder/places/${RELEASE}/${country}/${file}.json.gz`);
  if (text === undefined) throw new Error(`no file ${country}/${file}`);
  return JSON.parse(text) as T;
};

function stringsOf(value: unknown, into: string[] = []): string[] {
  if (typeof value === 'string') into.push(value);
  else if (value && typeof value === 'object')
    for (const [key, member] of Object.entries(value)) {
      into.push(key);
      stringsOf(member, into);
    }
  return into;
}

const hashOf = (options: { seed?: number; places?: number }) => {
  const hash = createHash('sha256');
  for (const row of inventedRows(options)) hash.update(JSON.stringify(row));
  return hash.digest('hex');
};

describe('the invented rows', () => {
  it('are the same for the same seed', () => {
    expect(hashOf({ places: 2000 })).toBe(
      'd3f6b592ecb85e7d6112520c5f41fc373ec51eb72bc2daae9e385a609535f6f1',
    );
    expect(hashOf({ seed: 3900, places: 2000 })).toBe(
      'd3f6b592ecb85e7d6112520c5f41fc373ec51eb72bc2daae9e385a609535f6f1',
    );
    expect(hashOf({ seed: 1, places: 2000 })).not.toBe(
      'd3f6b592ecb85e7d6112520c5f41fc373ec51eb72bc2daae9e385a609535f6f1',
    );
  });

  it('give exactly 20,000 kept places, and drop what expected says, for its reason', () => {
    const rows = inventedRows();
    const ids = new Set<string>();
    const reasons: Record<string, number> = {};
    const wrong: string[] = [];
    const badPositions = new Set<string>();
    let places = 0;
    for (const row of rows) {
      ids.add(row.id);
      const answer = toPlace(row, rules);
      const expected = rows.expected.get(row.id);
      if ('place' in answer) {
        places += 1;
        if (expected) wrong.push(`${row.id} was kept`);
        continue;
      }
      reasons[answer.dropped] = (reasons[answer.dropped] ?? 0) + 1;
      if (answer.dropped === 'position') {
        if (Math.abs(row.latitude) > 90) badPositions.add('latitude beyond 90');
        if (Math.abs(row.longitude) > 180) badPositions.add('longitude beyond 180');
        if (row.latitude === null) badPositions.add('null');
      }
      if (answer.dropped !== expected?.dropped || answer.dataset !== expected?.dataset)
        wrong.push(`${row.id}: ${answer.dropped}`);
    }
    expect(wrong).toEqual([]);
    expect([...badPositions].sort()).toEqual([
      'latitude beyond 90',
      'longitude beyond 180',
      'null',
    ]);
    expect(places).toBe(20000);
    expect(ids.size).toBe(21000);
    expect(rows.expected.size).toBe(1000);
    expect(reasons).toEqual({
      country: 200,
      closed: 200,
      confidence: 200,
      dataset: 200,
      name: 100,
      position: 100,
    });
  });

  it('hold what places by name need, and nothing that could belong to somebody', () => {
    const rows = inventedRows();
    const cities = new Map<string, Set<string>>();
    const codes = new Set<string>();
    const missing = { locality: 0, postcode: 0, region: 0, taxonomy: 0, operating_status: 0 };
    const fiction =
      /^\+(46 70 174 06(0[5-9]|[1-9]\d)|47 00 \d\d \d\d \d\d|33 (1 99 00|2 61 91|3 53 01|4 65 71|5 36 49|6 39 98) \d\d \d\d|44 20 7946 0\d{3}|44 1632 960\d{3}|1 \d{3}-555-01\d\d)$/;
    const bad: string[] = [];
    for (const row of rows) {
      for (const phone of row.phones ?? []) if (!fiction.test(phone)) bad.push(phone);
      for (const site of row.websites ?? [])
        if (!/^(mailto:|https?:\/\/)[a-z0-9.@-]+\.example(\/|$)/.test(site)) bad.push(site);
      for (const email of row.emails ?? []) if (!email.endsWith('.example')) bad.push(email);
      if (rows.expected.has(row.id)) continue;
      const [address] = row.addresses;
      if (address.locality) {
        const own = cities.get(address.country) ?? new Set();
        cities.set(address.country, own.add(`${address.locality}/${address.region ?? ''}`));
      } else missing.locality += 1;
      if (address.postcode) codes.add(`${address.country} ${address.postcode}`);
      else missing.postcode += 1;
      if (!address.region) missing.region += 1;
      if (!row.taxonomy) missing.taxonomy += 1;
      if (!row.operating_status) missing.operating_status += 1;
    }
    expect(bad).toEqual([]);
    for (const [name, count] of Object.entries(missing)) expect(count, name).toBeGreaterThan(0);

    for (const country of INVENTED_COUNTRIES) {
      const names = new Set([...(cities.get(country) ?? [])].map((c) => c.replace(/\/.*/, '')));
      expect(names.size, country).toBeGreaterThanOrEqual(8);
      expect(names.size, country).toBeLessThanOrEqual(15);
    }
    expect(cities.get('US')).toContain('Springfield/US-MA');
    expect(cities.get('US')).toContain('Springfield/US-IL');
    expect(codes).toContain('GB E1 6AN');
    expect(codes).toContain('GB E16 4AA');
    expect([...codes].some((code) => /^SE \d{5}$/.test(code))).toBe(true);
    expect([...codes].some((code) => /^SE \d{3} \d\d$/.test(code))).toBe(true);
    expect(foldPostal('E1 6AN').slice(0, 3)).not.toBe(foldPostal('E16 4AA').slice(0, 3));
  });

  it('use only taxonomy values that have a category', () => {
    const unmapped = [...inventedRows({ places: 2000 })].filter(
      (row) => row.taxonomy && !categoryOf({ primary: row.taxonomy.primary }).mapped,
    );
    expect(unmapped).toEqual([]);
  });

  it('are as many as asked for, with every reason of dropping from 200 on', () => {
    const few = inventedRows({ places: 10 });
    expect([...few].length - few.expected.size).toBe(10);
    const rows = inventedRows({ places: 200 });
    expect([...rows].length - rows.expected.size).toBe(200);
    expect(new Set([...rows.expected.values()].map((answer) => answer.dropped))).toEqual(
      new Set(['country', 'closed', 'confidence', 'dataset', 'name', 'position']),
    );
  });
});

describe('the invented catalogue', () => {
  it('writes the same files twice, also over a larger one', () => {
    const once = join(root, 'once');
    const twice = join(root, 'twice');
    const answer = writeInventedCatalogue(once, { places: 2000 });
    expect(answer).toEqual({ release: RELEASE, countries: INVENTED_COUNTRIES, places: 2000 });
    writeInventedCatalogue(twice, { seed: 7, places: 3000 });
    writeInventedCatalogue(twice, { places: 2000 });
    const files = filesOf(once);
    expect(filesOf(twice)).toEqual(files);
    for (const name of files.keys())
      expect(readFileSync(join(twice, name))).toEqual(readFileSync(join(once, name)));
    const counts = INVENTED_COUNTRIES.map((c) => jsonOf<IndexFile>(files, c, 'index').places);
    expect(counts).toEqual([300, 200, 400, 800, 300]);
  });

  it('holds no @ in any string, though names, websites and streets of rows do', () => {
    const rows = [...inventedRows({ places: 2000 })];
    expect(rows.some((r) => r.names?.primary?.includes('@'))).toBe(true);
    expect(rows.some((r) => r.websites?.some((w: string) => w.includes('@')))).toBe(true);
    expect(rows.some((r) => r.addresses?.[0]?.freeform.includes('@'))).toBe(true);

    const dir = join(root, 'mail');
    writeInventedCatalogue(dir, { places: 2000 });
    const strings = [...filesOf(dir).values()].flatMap((text) => stringsOf(JSON.parse(text)));
    expect(strings.length).toBeGreaterThan(10_000);
    expect(strings.filter((s) => /[@＠﹫]/.test(s))).toEqual([]);
  });

  it('cuts the dense city with all 20,000 places', () => {
    const dir = join(root, 'all');
    expect(writeInventedCatalogue(dir).places).toBe(20000);
    const files = filesOf(dir);
    const index = jsonOf<IndexFile>(files, 'GB', 'index');
    const cities = jsonOf<CityPart>(files, 'GB', 'index-1').cities;
    // Two entries: the places of a city without a region stand apart.
    const [london] = cities
      .filter((city) => city.name === 'London')
      .sort((a, b) => b.places - a.places);
    expect(london?.places).toBeGreaterThan(MAX_SQUARE_PLACES);
    const squares = london?.squares.map((n) => index.squares[n]?.key ?? '') ?? [];
    expect(squares.some((key) => Number(key.split('-')[0]) >= 9)).toBe(true);
    for (const { key, places } of index.squares) {
      expect(places).toBeLessThanOrEqual(MAX_SQUARE_PLACES);
      expect(jsonOf<SquareFile>(files, 'GB', key).places).toHaveLength(places);
    }
  });
});
