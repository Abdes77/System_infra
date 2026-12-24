// The child processes of `node tools/kpi/finder-catalogue.mjs`: `node --import tsx <this file> <mode>
// <JSON>`. An answer is one line, `ANSWER <JSON>`. Modes:
//
//   search   makes the catalogues in a folder and times searches with the reader of the server
//   prepare  writes the invented release as Parquet and makes a database; the parent drops it
//   import   one `runImport`; a line `point <name> <country>` for each step every run comes by
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { gunzipSync } from 'node:zlib';
import { connect } from '../../packages/db/src/migrate.ts';
import { createLocalObjectStore } from '../../packages/server/src/adapters/object-store.ts';
import { boxOfSquare } from '../../packages/server/src/finder/catalogue/area.ts';
import {
  type CataloguePlace,
  cityPartKey,
  type FinderPlace,
  type IndexCity,
  type IndexFile,
  indexFileKey,
  postalPartKey,
  squareFileKey,
} from '../../packages/server/src/finder/catalogue/format.ts';
import {
  CATALOGUE_CATEGORIES,
  type CatalogueReader,
  createCatalogueReader,
} from '../../packages/server/src/finder/catalogue/index.ts';
import { indexBuilder, packCountry } from '../finder/country-index.mjs';
import { runImport } from '../finder/import.mjs';
import { INVENTED_RELEASE, writeInventedCatalogue } from '../finder/invented/catalogue.mjs';
import { INVENTED_COUNTRIES, inventedRows } from '../finder/invented/rows.mjs';
import { packSquare, squareEntry, tileOf } from '../finder/squares.mjs';
import { openFinderStore } from '../finder/store.mjs';
import { ownDatabase } from '../finder/test/database.ts';
import { writeParquet } from '../finder/test/parquet.ts';
import { type SETTINGS, seeded } from './finder-catalogue.mjs';

type SearchConfig = typeof SETTINGS & { dir: string };

const say = (line: string) => writeSync(1, `${line}\n`);

const below = (random: () => number, n: number) => Math.floor(random() * n);
const pick = <T>(random: () => number, list: readonly T[]): T =>
  list[below(random, list.length)] as T;
/** From a list with the most frequent first: item n as often as 1 / (n + 5). */
const pickEarly = <T>(random: () => number, list: readonly T[]): T =>
  list[Math.floor(5 * (list.length / 5 + 1) ** random() - 5)] as T;

// ---------- invented countries ----------

const SYLLABLES = 'bar vel ni tor ka lum sa ri den mo fe ga hul pi ro ta vi zen qua or'.split(' ');
/** Another name for each number. */
const nameOf = (n: number): string => {
  const at = [n % 20, Math.floor(n / 20) % 20, Math.floor(n / 400) % 20, Math.floor(n / 8000)];
  const name = at.map((k) => SYLLABLES[k] ?? '').join('');
  return name.charAt(0).toUpperCase() + name.slice(1);
};
const LEAVES = CATALOGUE_CATEGORIES.filter(({ parent }) => parent !== null).slice(0, 80);

interface Town {
  lat: number;
  lng: number;
  /** Its places lie at most this far from its middle, in degrees, denser towards it. */
  wide: number;
  region: string;
  places: number;
}

/** Places of about 400 bytes, as in the open data. */
function* inventedPlaces(
  random: () => number,
  country: string,
  towns: Town[],
  withoutRegion: number,
): Generator<CataloguePlace> {
  let next = 0;
  for (const [n, { lat, lng, wide, region, places }] of towns.entries())
    for (let k = 0; k < places; k += 1) {
      next += 1;
      const own = nameOf(below(random, 160_000));
      const [north, east] = [random() + random() - 1, random() + random() - 1];
      // The codes of the largest town go by quarter; every other town has one beginning.
      const quarter = Math.floor((north + 1) * 4) * 8 + Math.floor((east + 1) * 4);
      const hash = below(random, 2 ** 32)
        .toString(16)
        .padStart(8, '0');
      const { key } = pickEarly(random, LEAVES);
      yield {
        id: `${hash}-0000-4000-8000-${String(next).padStart(12, '0')}`,
        name: `${own} ${key.replaceAll('_', ' ')}`,
        category: key,
        otherCategories: random() < 0.2 ? [pickEarly(random, LEAVES).key] : [],
        country,
        region: random() < withoutRegion ? null : region,
        city: nameOf(n),
        postalCode: `${n === 0 ? 100 + quarter : 164 + (n % 836)}${10 + below(random, 90)}`,
        street: `${nameOf(below(random, 8000))} ${1 + below(random, 200)}`,
        lat: lat + north * wide,
        lng: lng + east * wide,
        site: random() < 0.6 ? `https://www.${own.toLowerCase()}-${next}.example/` : null,
        phone: random() < 0.8 ? '+46701740605' : null,
        confidence: 600 + below(random, 400),
        source: 'overture',
      };
    }
}

function writeFiles(dir: string, files: Iterable<{ key: string; bytes: Uint8Array }>): void {
  for (const { key, bytes } of files) {
    const path = join(dir, key);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
}

/** A country the size of Sweden, `ZZ`: one dense city and 3,000 towns. */
function writeMiddle(dir: string, { seed, middle }: SearchConfig): void {
  const random = seeded(seed);
  const towns = Array.from({ length: 3_000 }, (_, n) => ({
    lat: 56 + random() * 11,
    lng: 12 + random() * 9,
    wide: n === 0 ? 0.2 : 0.06,
    region: `R${n % 21}`,
    places: n === 0 ? middle.city : 1,
  }));
  const others = towns.slice(1);
  for (let left = middle.places - middle.city - others.length; left > 0; left -= 1)
    pickEarly(random, others).places += 1;
  // Half without a region: in Sweden it is two thirds.
  const places = [...inventedPlaces(random, 'ZZ', towns, 0.5)];
  writeFiles(dir, packCountry({ release: INVENTED_RELEASE, country: 'ZZ', places }));
}

/** An index and parts of the size those of the US have, with small squares, all of zoom 10. */
function writeLarge(dir: string, { seed, large }: SearchConfig): void {
  const random = seeded(seed + 1);
  const names = Array.from(
    { length: large.squares },
    (_, n) => `10-${160 + (n % 150)}-${345 + Math.floor(n / 150)}`,
  );
  const towns = Array.from({ length: large.towns }, (_, n) => {
    const square = n % names.length;
    const [south, west, north, east] = boxOfSquare(names[square] as string);
    const [lat, lng] = [(south + north) / 2, (west + east) / 2];
    const places = 1 + Math.floor(5_000 / (n + 5)) + below(random, 5);
    return { lat, lng, wide: 0.08, region: `R${square % 51}`, places };
  });
  const builder = indexBuilder({ release: INVENTED_RELEASE, country: 'US' });
  const inSquare = new Map<string, CataloguePlace[]>(names.map((name) => [name, []]));
  for (const place of inventedPlaces(random, 'US', towns, 0.004)) {
    const { x, y } = tileOf(place.lat, place.lng, 10);
    const name = `10-${x}-${y}`;
    inSquare.get(name)?.push(place);
    builder.add(place, name);
  }
  const packed = [...inSquare].flatMap(([name, own]) => packSquare(name, own));
  const key = (square: string) => squareFileKey(INVENTED_RELEASE, 'US', square);
  writeFiles(
    dir,
    packed.map(({ square, bytes }) => ({ key: key(square), bytes })),
  );
  writeFiles(dir, builder.finish(packed.map(squareEntry)));
}

// ---------- searches ----------

type Search = Parameters<CatalogueReader['count']>[0];
type Kind = 'city' | 'postal' | 'radius';
const NOWHERE = { region: null, city: null, postalPrefix: null, radiusKm: null };
const TURNS: Kind[] = ['city', 'city', 'postal', 'city', 'city', 'radius'];

/** What there is to search for in a country, from the files a tenant's search would use. */
function known(dir: string, country: string) {
  const read = <T>(key: string): T =>
    JSON.parse(gunzipSync(readFileSync(join(dir, key))).toString('utf8'));
  const index = read<IndexFile>(indexFileKey(INVENTED_RELEASE, country));
  const cityParts = index.cityParts.map(
    (_, at) => read<{ cities: IndexCity[] }>(cityPartKey(INVENTED_RELEASE, country, at + 1)).cities,
  );
  const postal = index.postalParts.flatMap(
    (_, at) =>
      read<{ postal: { fold: string; places: number }[] }>(
        postalPartKey(INVENTED_RELEASE, country, at + 1),
      ).postal,
  );
  return { country, index, cityParts, postal };
}
type Known = ReturnType<typeof known>;

/** Draws searches in a country: half of the cities asked for are its largest, the rest by size. */
function asker(random: () => number, { country, index, cityParts, postal }: Known) {
  const bySize = <T extends { places: number }>(list: T[]) =>
    list.sort((a, b) => b.places - a.places);
  const cities = bySize(cityParts.flat().filter(({ fold, region }) => fold && region));
  const codes = bySize([...postal]);
  const parentOf = new Map(CATALOGUE_CATEGORIES.map(({ key, parent }) => [key, parent]));
  return (kind: Kind): Search => {
    const categories = Array.from({ length: 1 + below(random, 3) }, () => {
      const own = pick(random, index.categories);
      return (random() < 0.2 && parentOf.get(own)) || own;
    });
    const place: FinderPlace = { ...NOWHERE, country };
    if (kind === 'postal')
      place.postalPrefix = pickEarly(random, codes).fold.slice(0, 2 + below(random, 2));
    else {
      const meant = random() < 0.5 ? (cities[0] as IndexCity) : pickEarly(random, cities);
      place.city = meant.name;
      if (random() < 0.5) place.region = meant.region;
      if (kind === 'radius') place.radiusKm = pick(random, [5, 10, 25, 50]);
    }
    return { categories: [...new Set(categories)], places: [place] };
  };
}

async function search(config: SearchConfig) {
  const { dir, seed, storeMs, atOnce } = config;
  const random = seeded(seed + 2);
  const [middleDir, largeDir] = [join(dir, 'middle'), join(dir, 'large')];
  writeInventedCatalogue(middleDir, { places: config.invented });
  writeMiddle(middleDir, config);
  writeLarge(largeDir, config);

  /** A read shared by several searches counts for the one that began it. */
  const reads = new AsyncLocalStorage<{ files: number }>();
  const open = (folder: string) => {
    const store = createLocalObjectStore(folder);
    const readShared = async (key: string) => {
      const own = reads.getStore();
      if (own) own.files += 1;
      const bytes = await store.readShared(key);
      await new Promise((resolve) => setTimeout(resolve, storeMs));
      return bytes;
    };
    // What the platform's record answers: the hashes the import noted, and nothing taken out.
    const index: Record<string, string> = {};
    for (const country of readdirSync(join(folder, 'p/finder/places', INVENTED_RELEASE)))
      index[country] = createHash('sha256')
        .update(readFileSync(join(folder, indexFileKey(INVENTED_RELEASE, country))))
        .digest('hex');
    return createCatalogueReader({
      store: { readShared },
      inUse: async () => ({ release: INVENTED_RELEASE, index }),
      removed: async () => [],
    });
  };
  const timed = <A>(work: () => Promise<A>) =>
    reads.run({ files: 0 }, async () => {
      const from = performance.now();
      const answer = await work();
      const ms = performance.now() - from;
      return { ms, files: reads.getStore()?.files ?? 0, answer };
    });
  const first = async (reader: CatalogueReader, wanted: Search, salt: string) => {
    const { ms, files, answer } = await timed(async () => ({
      count: await reader.count(wanted),
      page: await reader.page(wanted, salt, null),
    }));
    const { count, page } = answer;
    return { ms, files, count, places: page.places.length, next: page.next };
  };
  const mixed = async (reader: CatalogueReader, ask: (kind: Kind) => Search, amount: number) => {
    const wanted = Array.from({ length: amount }, (_, n) => {
      const kind = TURNS[n % TURNS.length] as Kind;
      return { kind, search: ask(kind) };
    });
    const { ms: coldMs } = await first(reader, ask('city'), 'warm-up');
    const searches: object[] = [];
    const left = wanted.entries();
    const worker = async () => {
      for (const [n, { kind, search: one }] of left) {
        const { next: _, ...reading } = await first(reader, one, `tenant ${n}`);
        searches.push({ kind, ...reading });
      }
    };
    await Promise.all(Array.from({ length: atOnce }, worker));
    return { coldMs, searches };
  };

  // Half of the searches in the middle-sized country, the rest shared by the five small ones.
  const middle = known(middleDir, 'ZZ');
  const ofMiddle = asker(random, middle);
  const ofInvented = INVENTED_COUNTRIES.map((country) => asker(random, known(middleDir, country)));
  const main = await mixed(
    open(middleDir),
    (kind) => (random() < 0.5 ? ofMiddle : pick(random, ofInvented))(kind),
    config.searches,
  );

  const us = known(largeDir, 'US');
  const largeReader = open(largeDir);
  const large = await mixed(largeReader, asker(random, us), config.largeSearches);

  // One city of each city part: with the index that is 8 files or more before the first square. One
  // search at a time: several at once would share these reads and hide what each page costs.
  const walks: object[] = [];
  for (let n = 0; n < config.walks; n += 1) {
    const cities = us.cityParts.map((part) => pick(random, part));
    const places = cities.map(({ name, region }) => ({
      ...NOWHERE,
      country: 'US',
      region: region || null,
      city: name,
    }));
    const wanted: Search = { categories: [], places };
    const { next, ...start } = await first(largeReader, wanted, `walk ${n}`);
    const pages: object[] = [];
    for (let cursor = next; cursor !== null && pages.length < 3; ) {
      const from: string = cursor;
      const { ms, files, answer } = await timed(() => largeReader.page(wanted, `walk ${n}`, from));
      pages.push({ ms, files });
      cursor = answer.next;
    }
    walks.push({ first: start, pages });
  }

  const facts = ({ index, cityParts }: Known) => ({
    places: index.places,
    squares: index.squares.length,
    cityParts: cityParts.length,
    indexBytes: Buffer.byteLength(JSON.stringify(index)),
  });
  return { main, large, walks, middleFacts: facts(middle), largeFacts: facts(us) };
}

// ---------- the import ----------

async function prepare({ source, places }: { source: string; places: number }) {
  // Killed between making the database and telling its name, it would leave the database behind.
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {});
  await writeParquet(source, [...inventedRows({ places })], { files: 2 });
  const { name, url } = await ownDatabase();
  return { name, url };
}

/** Points only a run that sends the file comes by. */
const OF_SENDING = /^(square|region|postal|city|index)-(middle|after)$/;

async function importOnce({ dir, ...from }: { dir: string; source: string; workDir: string }) {
  const sql = connect(process.env.FINDER_KPI_DATABASE_URL as string);
  try {
    const { state, report } = await runImport({
      release: INVENTED_RELEASE,
      ...from,
      openCountries: [...INVENTED_COUNTRIES],
      store: openFinderStore({ FILES_DIR: dir }),
      sql,
      onPoint: (name: string, country?: string) => {
        if (!OF_SENDING.test(name)) say(`point ${name} ${country ?? ''}`);
      },
    });
    return { state, missing: report.missing, broken: report.broken.length };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const [mode, json = '{}'] = process.argv.slice(2);
const config = JSON.parse(json);
const modes: Record<string, () => Promise<unknown>> = {
  search: () => search(config),
  prepare: () => prepare(config),
  import: () => importOnce(config),
};
const run = modes[mode ?? ''];
if (!run) throw new Error(`finder-catalogue-child: no mode ${mode}`);
say(`ANSWER ${JSON.stringify(await run())}`);
