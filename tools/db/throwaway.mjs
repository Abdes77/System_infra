// The settings of the local PostgreSQL, the same on GitHub's machines, and what it says of itself at
// the end of a test run (docs/HOWTO.md, "When every database test stands still").
//
// SAFE ONLY BECAUSE NOTHING IN THIS DATABASE IS WORTH KEEPING: it is made anew by `pnpm db:setup`
// and `pnpm db:migrate`. With these settings a write no longer waits for the disk; if the machine
// itself fails, the whole server's data can be lost, and the server may have to be made anew
// (`pg_dropcluster` and `pg_createcluster`) before `pnpm db:setup`. Never for a database with
// anyone's data.
import { readFileSync } from 'node:fs';
import { psql, whyNotLocal } from './lib.mjs';

export const SETTINGS = {
  // No write waits until the disk has it: on GitHub a disk that stood still held up every write for
  // 5 s, and whichever test wrote at that moment ran out of its time.
  fsync: 'off',
  synchronous_commit: 'off',
  full_page_writes: 'off',
  // The next standstill names its cause: the server's log has each statement of 0.3 s or more and
  // each wait for a lock of 1 s or more. (It was 2 s: a pause of 5 s in `billing-meter.test.ts` left no
  // line, F-KEEPER55-1, so it is many shorter statements or none at all.) Not the values given as parameters; what stands in the
  // text of a statement itself is logged.
  log_min_duration_statement: '300ms',
  log_lock_waits: 'on',
  log_parameter_max_length: '0',
  log_parameter_max_length_on_error: '0',
  // Counts the time spent writing the log of changes (`databaseReport`).
  track_wal_io_timing: 'on',
};

/**
 * Why the settings must not be made on the server `psql` reaches with `env`, or null. They hold
 * for the whole server, so it must be the one of this machine (port 5432) and hold no database
 * named otherwise than those of this repository (`erp_*`); what is in them is not looked at.
 */
export function whyNotThrowaway({ env, databases }) {
  const elsewhere = whyNotLocal(env);
  if (elsewhere !== null) return elsewhere;
  if (env.PGPORT && env.PGPORT !== '5432') return `PGPORT is "${env.PGPORT}", not 5432`;
  const others = databases.filter((name) => name !== 'postgres' && !name.startsWith('erp_'));
  if (others.length > 0) return `it holds other databases (${others.join(', ')})`;
  return null;
}

/** The settings as the server has them now, in the words of `SETTINGS`. */
export function currentSettings() {
  const names = Object.keys(SETTINGS);
  return Object.fromEntries(
    psql(names.map((name) => `select '${name}=' || current_setting('${name}')`))
      .split('\n')
      .map((line) => line.split('=')),
  );
}

/**
 * Makes the settings that differ, for the whole server and without a restart. Returns what it did
 * in words, or null when there was nothing to do.
 */
export function applySettings(env = process.env) {
  const now = currentSettings();
  const differ = Object.entries(SETTINGS).filter(([name, value]) => now[name] !== value);
  if (differ.length === 0) return null;
  const databases = psql('select datname from pg_database where not datistemplate').split('\n');
  const why = whyNotThrowaway({ env, databases });
  if (why !== null) return `PostgreSQL keeps its own settings: ${why}`;
  psql([
    ...differ.map(([name, value]) => `alter system set ${name} = '${value}'`),
    'select pg_reload_conf()',
  ]);
  return `PostgreSQL set as a throw-away server: ${differ.map((s) => s.join('=')).join(', ')}`;
}

/** How many seconds this machine has stood still for its disk since it started; null if unknown. */
export function diskWaits() {
  try {
    const total = /^full .*total=(\d+)/m.exec(readFileSync('/proc/pressure/io', 'utf8'))?.[1];
    return total === undefined ? null : Number(total) / 1e6;
  } catch {
    return null;
  }
}

/**
 * One line for the end of a test run: the settings in force, the checkpoints and the writes of the
 * log of changes since the server began to count, and how long the machine stood still for its
 * disk since `waitsBefore`, the `diskWaits` at the start of the run.
 */
export function databaseReport(waitsBefore = null) {
  const [settings, figures] = psql([
    `select string_agg(name || '=' || setting, ' ' order by name) from pg_settings
      where name in ('fsync', 'synchronous_commit', 'full_page_writes')`,
    `select format('since %s UTC checkpoints %s timed, %s asked for, writing %s s, flushing %s s; '
                   'log of changes %s MB, writing %s s, flushing %s s',
                   to_char(b.stats_reset at time zone 'UTC', 'YYYY-MM-DD HH24:MI'),
                   b.checkpoints_timed, b.checkpoints_req,
                   round((b.checkpoint_write_time / 1000)::numeric, 1),
                   round((b.checkpoint_sync_time / 1000)::numeric, 1),
                   round(w.wal_bytes / 1048576), round((w.wal_write_time / 1000)::numeric, 1),
                   round((w.wal_sync_time / 1000)::numeric, 1))
       from pg_stat_bgwriter b, pg_stat_wal w`,
  ]).split('\n');
  const waits = waitsBefore === null ? null : diskWaits();
  const machine =
    waits === null
      ? ''
      : `; in this run the machine stood still for its disk ${(waits - waitsBefore).toFixed(1)} s`;
  return `PostgreSQL: ${settings}; ${figures}${machine}`;
}
