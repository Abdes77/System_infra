// Migrations reach the standby first (tools/standby/migrate.mjs, docs/design/part-31.md 2.4) on two
// private clusters set up by `standbyInit`: while a writer keeps inserting rows on the primary, an
// extra migration (`--extra`) that adds a table and a column to a published table is applied by
// `standbyMigrate` with the real `migrate()` of @erp/db, the standby before its primary. The
// subscription stays enabled and streaming the whole time (a primary with a column the standby
// lacked would stop it); after the writer stops and the standby caught up, the new table is
// published and its rows copied, the column exists on both sides and the digests are equal. Only
// the private clusters are migrated: the shared `erp_test` never records the extra file.
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDbEnv, localDbEnv } from '../../../packages/db/src/env.ts';
import { migrate } from '../../../packages/db/src/migrate.ts';
import { loadStandbyConfig } from '../config.mjs';
import { standbyMigrate } from '../migrate.mjs';
import { waitFor } from '../pg-local.mjs';
import { standbyInit } from '../setup.mjs';
import { publishedTables, subscriptionName } from '../sync.mjs';
import { tableDigests } from '../tables.mjs';
import { usePair } from './support.ts';

const CASE_MS = 240_000;
const INIT_MS = 180_000;
const COPY_MS = 120_000;
const EXTRA_NAME = '9999_ts7as04_standby_first.sql';
const TABLES = ['synth.notes', 'synth.extra'];
const pair = usePair();
const dir = mkdtempSync(join(tmpdir(), 'standby-migrate-'));
const extraPath = join(dir, EXTRA_NAME);

function env(): Record<string, string> {
  const p = pair();
  return { ...p.primaryEnv, ...p.standbyVars };
}

async function withSql<T>(url: string, run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { max: 1, connect_timeout: 5, prepare: false, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end({ timeout: 1 });
  }
}

/** Runs `text` as erp_migrator (as a migration does) on `side`. */
async function asMigrator(side: 'a' | 'b', text: string) {
  return pair()[side].query('erp', `set role erp_migrator; ${text}; reset role`);
}

async function digests(side: 'a' | 'b') {
  return withSql(pair()[side].url('erp', 'replicator'), (sql) => tableDigests(sql, TABLES));
}

/** The standby's subscription: enabled, and its apply worker running (a pid: it streams). */
async function subscription() {
  const sub = subscriptionName('main');
  const [row] = await pair().b.query(
    'erp',
    `select s.subenabled as enabled,
            (select count(*)::int from pg_stat_subscription w
              where w.subname = s.subname and w.relid is null and w.pid is not null) as workers
       from pg_subscription s where s.subname = '${sub}'`,
  );
  return { enabled: row?.enabled === true, streaming: (row?.workers ?? 0) > 0 };
}

async function hasColumn(side: 'a' | 'b'): Promise<boolean> {
  const rows = await pair()[side].query(
    'erp',
    `select 1 from information_schema.columns
      where table_schema = 'synth' and table_name = 'notes' and column_name = 'tag'`,
  );
  return rows.length === 1;
}

/**
 * Inserts a row into synth.notes on the primary every few milliseconds, and one into synth.extra
 * as soon as that table exists, until `stop()`; any other error fails the test at `stop()`.
 */
function startWriter(url: string) {
  const sql = postgres(url, { max: 1, connect_timeout: 5, prepare: false, onnotice: () => {} });
  const tenantId = randomUUID();
  const counts = { notes: 0, extra: 0 };
  let running = true;
  let ended = false;
  let failure: unknown;
  const loop = (async () => {
    while (running) {
      try {
        await sql`insert into synth.notes (tenant_id, note) values (${tenantId}, ${`n${counts.notes}`})`;
        counts.notes++;
        await sql`insert into synth.extra (tenant_id, note) values (${tenantId}, ${`e${counts.extra}`})`;
        counts.extra++;
      } catch (e) {
        // synth.extra does not exist before the primary's migration.
        if ((e as { code?: string }).code !== '42P01') {
          failure = e;
          running = false;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  })();
  return {
    counts,
    /** Stops the writer (again is harmless); throws the writer's failure. */
    async stop() {
      running = false;
      await loop;
      if (!ended) {
        ended = true;
        await sql.end({ timeout: 1 });
      }
      if (failure) throw failure;
      return { ...counts };
    },
  };
}

/** Polls the subscription until `stop()`; records every observation that was not enabled. */
function startWatch() {
  let running = true;
  const seen = { polls: 0, disabled: 0, failures: 0 };
  const loop = (async () => {
    while (running) {
      try {
        const s = await subscription();
        seen.polls++;
        if (!s.enabled) seen.disabled++;
      } catch {
        // A poll that cannot read the standby counts against the test, and ends the watch.
        seen.failures++;
        running = false;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  })();
  return {
    async stop() {
      running = false;
      await loop;
      return seen;
    },
  };
}

beforeAll(async () => {
  // The existing table, made on both sides as a migration would, then published by init.
  const table = `create schema synth;
    create table synth.notes (
      tenant_id uuid not null,
      id bigint generated always as identity,
      note text not null,
      primary key (tenant_id, id)
    )`;
  await Promise.all([asMigrator('a', table), asMigrator('b', table)]);
  const config = loadStandbyConfig(env());
  await standbyInit(config, { log: () => {}, timeoutMs: COPY_MS });
  writeFileSync(
    extraPath,
    `create table synth.extra (
       tenant_id uuid not null,
       id bigint generated always as identity,
       note text not null,
       primary key (tenant_id, id)
     );
     alter table synth.notes add column tag text not null default 'none';\n`,
  );
}, INIT_MS);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('standby:migrate on a streaming pair', () => {
  it(
    'migrates the standby first while rows stream, publishes and copies the new table',
    async () => {
      const p = pair();
      expect(await subscription()).toEqual({ enabled: true, streaming: true });
      const watch = startWatch();
      const writer = startWriter(p.a.url('erp', 'migrator'));
      try {
        await waitFor(() => writer.counts.notes >= 20, {
          timeoutMs: COPY_MS,
          label: 'the writer to insert rows before the migration',
        });

        const lines: string[] = [];
        const order: string[] = [];
        const primaryUrl = p.primaryEnv.MIGRATOR_TENANT_DATABASE_URL;
        // The real migrator; after the primaries it waits until the writer has put rows into the new
        // table, so the sync's refresh copies rows the table already holds (copy_data).
        const migrateFn = async (options: Parameters<typeof migrate>[0]) => {
          const primaries = options?.env?.MIGRATOR_TENANT_DATABASE_URL === primaryUrl;
          order.push(primaries ? 'primaries' : 'standbys');
          expect(await hasColumn('a')).toBe(false);
          const result = await migrate(options);
          if (primaries) {
            await waitFor(() => writer.counts.extra >= 20, {
              timeoutMs: COPY_MS,
              label: 'the writer to insert rows into the new table',
            });
          } else {
            // The standby has the column while the primary does not, and still applies rows.
            expect(await hasColumn('b')).toBe(true);
          }
          return result;
        };
        const code = await standbyMigrate({
          env: env(),
          argv: ['--extra', `tenant=${extraPath}`],
          migrateFn,
          log: (l: string) => lines.push(l),
        });
        expect(code, lines.join('\n')).toBe(0);
        expect(order).toEqual(['standbys', 'primaries']);
        expect(lines.filter((l) => l.includes(`applied tenant/${EXTRA_NAME}`))).toHaveLength(2);
        expect(lines.some((l) => /^standby sync main: .*1 table\(s\) added/.test(l))).toBe(true);
        expect(lines.at(-1)).toBe(
          'standby:migrate: ok, standbys and primaries migrated and in step (main)',
        );

        // Rows keep coming after the migration and stream to the standby.
        const after = writer.counts.notes;
        await waitFor(() => writer.counts.notes >= after + 20, {
          timeoutMs: COPY_MS,
          label: 'the writer after the migration',
        });
        const written = await writer.stop();
        expect(written.extra).toBeGreaterThan(0);

        const want = await digests('a');
        expect(want['synth.notes']?.rows).toBe(written.notes);
        expect(want['synth.extra']?.rows).toBe(written.extra);
        await waitFor(async () => JSON.stringify(await digests('b')) === JSON.stringify(want), {
          timeoutMs: COPY_MS,
          label: 'the standby to catch up with the primary',
        });
        const seen = await watch.stop();
        expect(seen.polls).toBeGreaterThan(0);
        expect(seen.disabled).toBe(0);
        expect(seen.failures).toBe(0);
        expect(await subscription()).toEqual({ enabled: true, streaming: true });

        expect(await withSql(p.a.url('erp', 'migrator'), (sql) => publishedTables(sql))).toEqual(
          expect.arrayContaining(TABLES),
        );
        expect(await hasColumn('a')).toBe(true);
        expect(await hasColumn('b')).toBe(true);
        for (const side of ['a', 'b'] as const) {
          const rows = await pair()[side].query(
            'erp',
            `select count(*)::int as n from meta.schema_migrations where name = '${EXTRA_NAME}'`,
          );
          expect(rows[0]?.n, side).toBe(1);
        }
      } finally {
        // On a failure half-way, nothing keeps polling a cluster that afterAll stops.
        await Promise.allSettled([writer.stop(), watch.stop()]);
      }
    },
    CASE_MS,
  );

  it(
    'leaves the shared erp_test without the extra file',
    async () => {
      const { platformUrl, tenantUrls } = loadDbEnv('migrator', localDbEnv('test'));
      for (const url of new Set([platformUrl, ...Object.values(tenantUrls)])) {
        const n = await withSql(url, async (sql) => {
          const [row] = await sql`select count(*)::int as n from meta.schema_migrations
                                   where name = ${EXTRA_NAME}`;
          return row?.n;
        });
        expect(n).toBe(0);
      }
    },
    CASE_MS,
  );
});
