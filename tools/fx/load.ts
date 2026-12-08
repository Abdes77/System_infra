// pnpm fx:load: loads reference rates older than the 90 days the hourly job takes, and repairs a
// wrong stored day (design part 14, 4.1 "Loader"). It runs as the migrator role, with the
// connection settings `pnpm db:migrate` uses; `platform_api.fx_rates_put` never updates or
// deletes, so this is the one way to correct a stored day. It is never run by the build against a
// hosted database.
//
//   pnpm fx:load --history [--target <dev|test|split|e2e|perf|rehearsal>]
//   pnpm fx:load --replace <YYYY-MM-DD> [--allow-empty] [--target <...>]

import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type postgres from 'postgres';
import { commandEnv, type Env, loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { type FxAdapter, type FxDay, fxAdapter } from '../../packages/server/src/adapters/fx.ts';

export const USAGE = `usage: pnpm fx:load (--history | --replace <YYYY-MM-DD> [--allow-empty]) [--target <dev|test|split|e2e|perf|rehearsal>]
  --history          insert every day of the full history that is missing (never changes a stored row)
  --replace <day>    delete the rows of that day and insert the feed's rates of that day
  --allow-empty      with --replace: a day the feed does not hold is deleted and nothing inserted
  --target <set>     the local database set, as pnpm db:migrate --target; without it the URLs come
                     from the environment, else the local dev set`;

export interface LoadOptions {
  argv: string[];
  /** Variables FX_SOURCE, APP_ENV and the database URLs are read from; default: process.env. */
  env?: Env;
  /** The feed; default `fxAdapter(env)`. `null` stands for FX_SOURCE=off. */
  adapter?: FxAdapter | null;
  /** The connection to use and leave open; default: one opened (and closed) from the environment. */
  sql?: postgres.Sql;
  /** Opens the default connection; a seam for tests. */
  open?: (url: string) => postgres.Sql;
  log?: (line: string) => void;
  error?: (line: string) => void;
}

const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_ENVS = new Set(['development', 'test']);
const CHUNK_ROWS = 5000;
/**
 * The download limit of the loader: the full history file is several megabytes, more than the
 * hourly job's 10 s allow on a slow link; the owner runs the loader by hand, so it waits longer.
 */
export const FX_LOAD_TIMEOUT_MS = 120_000;

function isRealDay(day: string): boolean {
  if (!DAY_TEXT.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/** True when the environment makes the adapter the fixture one (as `fxAdapter` decides). */
function fixtureSource(env: Env): boolean {
  const raw = (env.FX_SOURCE ?? '').trim();
  if (raw === '') return LOCAL_ENVS.has((env.APP_ENV ?? '').trim().toLowerCase());
  return raw === 'fixture';
}

interface Parsed {
  mode: { history: true } | { replace: string };
  allowEmpty: boolean;
  target: string | undefined;
}

const OPTIONS = {
  history: { type: 'boolean' },
  replace: { type: 'string' },
  'allow-empty': { type: 'boolean' },
  target: { type: 'string' },
} as const;

function parse(argv: string[]): Parsed | null {
  let values: ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>['values'];
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: OPTIONS,
    }));
  } catch {
    return null;
  }
  const history = values.history === true;
  const replace = values.replace;
  const allowEmpty = values['allow-empty'] === true;
  if (history === (replace !== undefined)) return null; // both or neither
  if (allowEmpty && replace === undefined) return null;
  return {
    mode: replace !== undefined ? { replace } : { history: true },
    allowEmpty,
    target: values.target,
  };
}

async function insertRows(sql: postgres.Sql, days: FxDay[]): Promise<number> {
  const rows: { day: string; currency: string; rate: string }[] = [];
  for (const d of days) for (const r of d.rates) rows.push({ day: d.day, ...r });
  let inserted = 0;
  for (let i = 0; i < rows.length; i += CHUNK_ROWS) {
    const chunk = rows.slice(i, i + CHUNK_ROWS);
    const result = await sql`
      insert into platform.fx_rates (provider, day, base, currency, rate)
      select 'ecb', t.day, 'EUR', t.currency, t.rate::numeric
      from unnest(
        ${chunk.map((r) => r.day)}::date[],
        ${chunk.map((r) => r.currency)}::text[],
        ${chunk.map((r) => r.rate)}::text[]
      ) as t(day, currency, rate)
      on conflict do nothing`;
    inserted += result.count;
  }
  return inserted;
}

/** Runs the loader; returns the exit code (0 done, 1 refused or failed, 2 usage). */
export async function loadRates(options: LoadOptions): Promise<number> {
  const log = options.log ?? ((line: string) => console.log(line));
  const error = options.error ?? ((line: string) => console.error(line));
  const env = options.env ?? process.env;
  const parsed = parse(options.argv);
  if (!parsed) {
    error(USAGE);
    return 2;
  }
  const { mode, allowEmpty, target } = parsed;
  if ('replace' in mode && !isRealDay(mode.replace)) {
    error(`fx:load: "${mode.replace}" is not a day (YYYY-MM-DD)`);
    return 1;
  }

  let adapter: FxAdapter | null;
  try {
    if (options.adapter === undefined && target === undefined && fixtureSource(env)) {
      error(
        'fx:load: FX_SOURCE is fixture (made-up rates); they are written only to a local set: ' +
          'give --target <dev|test|split|e2e|perf|rehearsal>',
      );
      return 1;
    }
    adapter =
      options.adapter === undefined
        ? fxAdapter(env, { timeoutMs: FX_LOAD_TIMEOUT_MS })
        : options.adapter;
  } catch (e) {
    error(`fx:load: ${(e as Error).message}`);
    return 1;
  }
  if (!adapter) {
    error('fx:load: FX_SOURCE is off; there is no feed to load from');
    return 1;
  }

  let days: FxDay[];
  try {
    days = await adapter.history();
  } catch (e) {
    error(`fx:load: the feed could not be read: ${(e as Error).message}`);
    return 1;
  }
  let wanted = days;
  if ('replace' in mode) {
    wanted = days.filter((d) => d.day === mode.replace);
    if (wanted.length === 0 && !allowEmpty) {
      error(
        `fx:load: the feed holds no rates for ${mode.replace}; nothing changed ` +
          '(--allow-empty deletes the stored day instead)',
      );
      return 1;
    }
  }

  let own = false;
  let sql = options.sql;
  try {
    if (!sql) {
      const { platformUrl } = loadDbEnv('migrator', commandEnv(target, env));
      sql = (options.open ?? connect)(platformUrl);
      own = true;
    }
    const db = sql;
    if ('history' in mode) {
      const inserted = await insertRows(db, wanted);
      log(`fx:load: the feed has ${days.length} day(s); inserted ${inserted} row(s)`);
    } else {
      const day = mode.replace;
      const counts = await db.begin(async (tx) => {
        const removed = await tx`
          delete from platform.fx_rates where provider = 'ecb' and day = ${day}::date`;
        const inserted = await insertRows(tx as unknown as postgres.Sql, wanted);
        return { removed: removed.count, inserted };
      });
      log(`fx:load: ${day}: deleted ${counts.removed} row(s), inserted ${counts.inserted} row(s)`);
    }
    return 0;
  } catch (e) {
    error(`fx:load: ${(e as Error).message}`);
    return 1;
  } finally {
    if (own && sql) await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  // targetFromArgs validates `--target` has a value; its error is a usage error.
  let code: number;
  try {
    targetFromArgs(argv);
    code = await loadRates({ argv });
  } catch (e) {
    console.error(`fx:load: ${(e as Error).message}`);
    console.error(USAGE);
    code = 2;
  }
  process.exit(code);
}
