// Invented rows as the Parquet files of a release, written by DuckDB's own `copy`. Nothing in them is
// from the open data.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';
import { text } from '../measure.mjs';

/** The columns of a release that the import reads, and two that it does not: `emails` and `bbox`. */
const COLUMNS: Record<string, string> = {
  id: 'VARCHAR',
  names: 'STRUCT("primary" VARCHAR)',
  addresses:
    'STRUCT(freeform VARCHAR, locality VARCHAR, postcode VARCHAR, region VARCHAR, country VARCHAR)[]',
  websites: 'VARCHAR[]',
  phones: 'VARCHAR[]',
  emails: 'VARCHAR[]',
  taxonomy: 'STRUCT("primary" VARCHAR, hierarchy VARCHAR[], alternates VARCHAR[])',
  basic_category: 'VARCHAR',
  sources:
    'STRUCT(property VARCHAR, dataset VARCHAR, license VARCHAR, record_id VARCHAR, provider VARCHAR)[]',
  confidence: 'DOUBLE',
  operating_status: 'VARCHAR',
  bbox: 'STRUCT(xmin DOUBLE, ymin DOUBLE, xmax DOUBLE, ymax DOUBLE)',
  geometry: 'VARCHAR',
};

/** Outwards in the fifth decimal, as in a release: not the position. */
const down = (n: number) => Math.floor(n * 1e5) / 1e5;
const up = (n: number) => Math.ceil(n * 1e5) / 1e5;

// biome-ignore lint/suspicious/noExplicitAny: a row of the release, as inventedRows gives it
type Row = any;

function released({ longitude: lng, latitude: lat, ...row }: Row): Row {
  const known = lng !== null && lat !== null;
  return {
    ...row,
    geometry: known ? `POINT (${Number.isNaN(lng) ? 'nan' : lng} ${lat})` : null,
    bbox: known ? { xmin: down(lng), ymin: down(lat), xmax: up(lng), ymax: up(lat) } : null,
  };
}

async function withDuckDb(work: (run: (sql: string) => Promise<unknown>) => Promise<void>) {
  const db = await DuckDBInstance.create(':memory:', { autoinstall_known_extensions: 'false' });
  const connection = await db.connect();
  try {
    await work((sql) => connection.run(sql));
  } finally {
    connection.closeSync();
    db.closeSync();
  }
}

/**
 * Writes the rows, in their order, into a new folder `dir` as one file or two; `without` names columns
 * that the release is to lack, `sources` another type for that column.
 */
export async function writeParquet(
  dir: string,
  rows: Row[],
  {
    files = 1,
    without = [],
    sources = COLUMNS.sources as string,
  }: { files?: 1 | 2; without?: string[]; sources?: string } = {},
): Promise<string> {
  mkdirSync(dir, { recursive: true });
  const lines = join(dir, 'rows.ndjson');
  const types = Object.entries({ ...COLUMNS, sources }).map(
    ([name, type]) => `${text(name)}: ${text(type)}`,
  );
  const left = ['geometry', ...without.filter((name) => name !== 'geometry')].join(', ');
  const position = without.includes('geometry') ? '' : ', geometry::GEOMETRY as geometry';
  await withDuckDb(async (run) => {
    for (let n = 0; n < files; n += 1) {
      const part = rows.slice(
        Math.floor((n * rows.length) / files),
        Math.floor(((n + 1) * rows.length) / files),
      );
      writeFileSync(lines, part.map((row) => JSON.stringify(released(row))).join('\n'));
      await run(`copy (
        select * exclude (${left})${position} from read_json(${text(lines)},
          format = 'newline_delimited', columns = {${types.join(', ')}})
      ) to ${text(join(dir, `part-${n}.parquet`))} (format parquet)`);
    }
  });
  rmSync(lines);
  return dir;
}

/**
 * Writes `rows` generated places of SE, made by DuckDB and never held here: a fifth of them within one
 * small city, the rest over about 6 by 8 degrees.
 */
export async function writeGenerated(dir: string, rows: number): Promise<string> {
  mkdirSync(dir, { recursive: true });
  await withDuckDb(async (run) => {
    await run(`copy (
      with numbers as (
        select i, md5(i::VARCHAR) as code, i % 5 = 0 as dense,
          hash(i) % 1000000 / 1000000.0 as east, hash(i, 1) % 1000000 / 1000000.0 as north
        from range(${rows}) r(i)
      )
      select code as id,
        {'primary': 'Place ' || i} as names,
        [{'freeform': case when i % 4 = 0 then i % 200 || ' Street' end,
          'locality': 'Town ' || i % 400, 'postcode': lpad((i % 90000)::VARCHAR, 5, '0'),
          'region': 'SE-' || i % 400 % 21, 'country': 'SE'}] as addresses,
        case when i % 4 = 1 then ['https://place-' || i || '.example/start'] end as websites,
        case when i % 4 = 2 then ['+46 70 174 06 ' || lpad((i % 100)::VARCHAR, 2, '0')] end as phones,
        {'primary': 'cafe', 'hierarchy': ['cafe'], 'alternates': []::VARCHAR[]} as taxonomy,
        null::VARCHAR as basic_category,
        [{'property': '', 'dataset': 'meta', 'license': 'CDLA-Permissive-2.0', 'record_id': code},
          {'property': '/properties/confidence', 'dataset': 'Overture',
            'license': 'CDLA-Permissive-2.0', 'record_id': null}] as sources,
        0.6 + (i % 400) / 1000.0::DOUBLE as confidence,
        'open' as operating_status,
        ('POINT (' || case when dense then 18 + east / 20 else 12 + east * 6 end || ' '
          || case when dense then 59.3 + north / 40 else 57 + north * 8 end || ')')::GEOMETRY as geometry
      from numbers
    ) to ${text(join(dir, 'part-0.parquet'))} (format parquet)`);
  });
  return dir;
}
