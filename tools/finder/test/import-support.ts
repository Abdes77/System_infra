// What the tests of the import share: a release of about 600 invented places behind the interface of
// `openRelease`, a store over a folder that can be "killed" with the connection of the lock, and the
// pictures of rows and files that are compared.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type postgres from 'postgres';
import type { CataloguePlace } from '../../../packages/server/src/finder/catalogue/format.ts';
import { packCountry } from '../country-index.mjs';
import datasets from '../datasets.json';
import type { runImport } from '../import.mjs';
import { INVENTED_COUNTRIES, inventedRows } from '../invented/rows.mjs';
import { toPlace } from '../place.mjs';
import type { Removals } from '../removals.mjs';
import { openFinderStore } from '../store.mjs';

export type Sql = postgres.Sql;
type Options = Parameters<typeof runImport>[0];
export type Open = NonNullable<Options['open']>;
type Opened = Awaited<ReturnType<Open>>;
type Store = Options['store'];
type File = { key: string; bytes: Buffer; sha256: string };
type Report = Awaited<ReturnType<Opened['report']>>;

export const COUNTRIES: string[] = [...INVENTED_COUNTRIES];
/** The release of the cases, and the one that is in use all the while. */
export const RELEASE = '2000-02-01.0';
export const IN_USE = '2000-01-01.0';
export const ROWS = 600;

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

// ---------- a release ----------

/** The rows of `toPlace`, by country, with the count a release gives of them. */
function sift(rows: Iterable<unknown>, removed?: Removals) {
  const rules = { countries: COUNTRIES, datasets, removed };
  const sifted = new Map(
    COUNTRIES.map((country) => [
      country,
      { places: [] as CataloguePlace[], report: emptyReport() },
    ]),
  );
  for (const row of rows) {
    const ruled = toPlace(row, rules);
    // biome-ignore lint/suspicious/noExplicitAny: a row of the release, as inventedRows gives it
    const own = sifted.get((row as any).addresses?.[0]?.country);
    if (!own) continue;
    own.report.rows += 1;
    if ('dropped' in ruled) {
      own.report.dropped[ruled.dropped] += 1;
      continue;
    }
    const { place } = ruled;
    own.places.push(place);
    own.report.kept += 1;
    if (place.site !== null) own.report.withSite += 1;
    if (place.phone !== null) own.report.withPhone += 1;
  }
  return sifted;
}

const emptyReport = (): Report => ({
  rows: 0,
  kept: 0,
  dropped: {
    country: 0,
    closed: 0,
    confidence: 0,
    removed: 0,
    dataset: 0,
    licence: 0,
    name: 0,
    position: 0,
    id: 0,
    twice: 0,
  },
  unknownDatasets: {},
  otherLicences: {},
  unmapped: {},
  withSite: 0,
  withPhone: 0,
});

/**
 * Opens releases made of these rows, without DuckDB: the same rows under every name. The files are
 * packed once for all runs of a test file and each list of removed businesses. `change` replaces the
 * files of a country.
 */
export function openInvented(
  rows: Iterable<unknown> = inventedRows({ places: ROWS }),
  change: (files: File[], country: string) => File[] = (files) => files,
): Open {
  const all = [...rows];
  const byList = new Map<string, ReturnType<typeof sift>>();
  const packed = new Map<string, File[]>();
  return async ({ release, removed }) => {
    const list = removed?.digest ?? '';
    const sifted = byList.get(list) ?? sift(all, removed);
    byList.set(list, sifted);
    const known = (country: string) => {
      const own = sifted.get(country);
      if (!own) throw new Error(`${country} is not an invented country`);
      return own;
    };
    const filesOf = (country: string) => {
      const at = `${list} ${release} ${country}`;
      const files =
        packed.get(at) ?? packCountry({ release, country, places: known(country).places });
      packed.set(at, files);
      return files;
    };
    return {
      async *files(country) {
        yield* change(filesOf(country), country);
      },
      report: async (country) => structuredClone(known(country as string).report),
      close: () => {},
    };
  };
}

// ---------- a store that dies ----------

export class Killed extends Error {}

export interface Process {
  store: Store;
  /** The keys it wrote, in order; one that was cut short is not among them. */
  uploads: string[];
  /** How often it was asked about a file. */
  heads: number;
  /** From now on every call of the store fails and the connection of the lock is closed. */
  kill(): Promise<void>;
}

/**
 * The store of the import as one process holds it. A file is written in two halves under its own
 * name, so that a kill between them leaves it cut short, which is worse than the real store does.
 */
export function processOn(dir: string, sql: Sql): Process {
  const real = openFinderStore({ FILES_DIR: dir });
  let dead = false;
  const alive = () => {
    if (dead) throw new Killed('the store is out of reach');
  };
  const through = async <T>(work: Promise<T>): Promise<T> => {
    const answer = await work;
    alive();
    return answer;
  };
  const self: Process = {
    uploads: [],
    heads: 0,
    store: {
      ...real,
      async head(key: string) {
        alive();
        self.heads += 1;
        return through(real.head(key));
      },
      async get(key: string) {
        alive();
        return through(real.get(key));
      },
      async put(key: string, bytes: Uint8Array, hash: string) {
        alive();
        const path = join(dir, key);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, bytes.subarray(0, bytes.length >> 1));
        await new Promise((resolve) => setImmediate(resolve));
        alive();
        await through(real.put(key, bytes, hash));
        self.uploads.push(key);
      },
    },
    async kill() {
      dead = true;
      await sql.end({ timeout: 0 });
    },
  };
  return self;
}

// ---------- pictures ----------

/** Every file under the release's folder with its hash, by key. */
export function filesIn(dir: string, release: string): Record<string, string> {
  const root = `p/finder/places/${release}`;
  let names: string[] = [];
  try {
    names = readdirSync(join(dir, root), { recursive: true }) as string[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return Object.fromEntries(
    names
      .filter((name) => name.includes('.'))
      .sort()
      .map((name) => [`${root}/${name}`, sha256(readFileSync(join(dir, root, name)))]),
  );
}

export interface Row {
  release: string;
  state: string;
  places: number;
  countries: Record<string, { places: number; files: number; index: string; removals: string }>;
  measured: Record<string, Report>;
}

/** The whole row as it is stored, or null. */
export async function rowOf(sql: Sql, release: string): Promise<Row | null> {
  const [row] = await sql.unsafe<{ row: Row }[]>(
    'select to_jsonb(t) as row from platform.finder_catalogues t where release = $1',
    [release],
  );
  return row?.row ?? null;
}

export const activate = (sql: Sql, release: string, expected: string | null) =>
  sql.unsafe('select platform_api.finder_catalogue_activate($1::text, $2::text)', [
    release,
    expected,
  ]);

/** Waits until the server has noticed that the connection of a killed run is gone. */
export async function lockIsFree(sql: Sql): Promise<void> {
  for (;;) {
    const [row] = await sql.unsafe<{ held: number }[]>(
      `select count(*)::int as held from pg_locks
        where locktype = 'advisory'
          and database = (select oid from pg_database where datname = current_database())`,
    );
    if (row?.held === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** Ends the connection that holds the lock from the side of the server. */
export const cutLock = (sql: Sql) =>
  sql.unsafe(
    `select pg_terminate_backend(pid) from pg_locks
      where locktype = 'advisory'
        and database = (select oid from pg_database where datname = current_database())`,
  );
