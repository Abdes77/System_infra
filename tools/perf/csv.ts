// KR2 (TS9AS06): the cost of a CSV export of 50,000 rows through the reporting handle compared with
// the same export on the database itself, on the local stand-in (the test database under a second
// pool: the reading is what the option adds, not the relief of a real replica). On the test
// databases only (`useTestDatabases` of writes.ts). Makes a CRM workspace with `records.csv` on,
// inserts 50,000 deals by one set-based INSERT ... SELECT (the way seed.ts does), exports as the
// viewer through the in-process API: one warm-up of each variant, then five timed exports of each,
// alternating (without the copy, with the copy). Each "with the copy" export must be proven to have
// run there: a backend with the stand-in's application name changed state after the export began.
// Prints `KR2_RESULT {json}` and appends one row to docs/KPI_LOG.md. Purges the tenant at the end.
// Exit 0 when measured and at most 20 % slower, 1 when over 20 % (row written) or not measured.
import { performance } from 'node:perf_hooks';
import postgres from 'postgres';
import { newId } from '../../packages/db/src/id.ts';
import {
  endReportingPools,
  LOCAL_SUPERUSER,
  purgeTenant,
  reportingStandInEnv,
  withConn,
} from '../../packages/db/src/testing.ts';
import { recordTablesOf } from '../../packages/records/src/testing.ts';
import { testApp } from '../../packages/server/src/testing.ts';
import { grantFeatures } from '../../packages/server/test/print/support.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  NAME,
  PROBABILITY,
  STAGE,
} from '../../packages/server/test/procedures/support.ts';
import { logRow, stepTag } from '../kpi/k3.mjs';
import { isMain, repoRoot } from '../kpi/lib.mjs';
import { type Reading, readingOf, useTestDatabases } from './writes.ts';

export const ROWS = 50_000;
export const WARMUP = 1;
export const RUNS = 5;
export const LIMIT_PERCENT = 20;

export interface Exported {
  csv: string;
  rows: number;
  truncated: boolean;
}

/** The change of the copy against the database itself, in whole percent (positive: slower). */
export function ratioPercent(main: number, reporting: number): number {
  if (!(main > 0)) throw new Error('the export on the database itself took no time');
  return Math.round(((reporting - main) / main) * 100);
}

/** The KPI_LOG.md row of the reading. */
export function kr2Row(date: string, tag: string, main: Reading, reporting: Reading): string {
  const pct = ratioPercent(main.p50, reporting.p50);
  const signed = `${pct > 0 ? '+' : ''}${pct}`;
  const verdict = pct <= LIMIT_PERCENT ? 'met' : 'over 20 %';
  return `| ${date} | ${tag} | KR2 | main p50 ${main.p50} ms; reporting p50 ${reporting.p50} ms; ${signed} % | recorded; target at most 20 % slower: ${verdict} |`;
}

/** The reason an export is not measured, or null when it is the full set. */
export function notMeasured(e: Exported | undefined, rows = ROWS): string | null {
  if (!e) return 'the export gave no answer';
  if (e.rows !== rows) return `the export holds ${e.rows} rows, not ${rows}`;
  if (e.truncated) return 'the export is truncated';
  return null;
}

/** The reason two variants differ (not measured), or null when their files are the same. */
export function differs(main: Exported, reporting: Exported): string | null {
  return main.csv === reporting.csv ? null : 'the two variants exported different files';
}

/**
 * The reason a run is not proven: the stand-in's backend must have changed state after the export
 * began (`copy`), and no such backend may have changed during an export without the copy.
 */
export function copyProof(copy: boolean, changedAt: number | null, began: number): string | null {
  const ran = changedAt !== null && changedAt > began;
  if (copy && !ran) return 'an export with the copy did not run on the copy';
  if (!copy && ran) return 'an export without the copy ran on the copy';
  return null;
}

/**
 * When the newest backend named `app` last changed state, in ms since the epoch (null when there is
 * none). Other roles' states are visible to a superuser only, so this reads as the local one.
 */
async function changedAtOf(app: string): Promise<number | null> {
  const url = new URL(process.env.MIGRATOR_PLATFORM_DATABASE_URL ?? '');
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    const rows = await sql.unsafe(
      `select (extract(epoch from max(state_change)) * 1000)::float8 as at
         from pg_stat_activity where application_name = $1`,
      [app],
    );
    const at = rows[0]?.at;
    return at === null || at === undefined ? null : Number(at);
  } finally {
    await sql.end();
  }
}

export async function main(): Promise<void> {
  useTestDatabases();
  const ws = await crmWorkspace();
  try {
    await grantFeatures(ws.tenantId, ['records.csv']);
    const app = testApp();
    const viewer = app.as(ws.members.viewer.session, ws.host);
    const admin = app.as(ws.members.admin.session, ws.host);
    // One deal made through the API gives the shape of `data`; the rest copy it set-based.
    const made = await answer<{ id: string }>(
      admin.call('records.create', {
        typeId: DEAL,
        values: {
          [NAME]: 'Deal 0',
          [STAGE]: 'lead',
          [AMOUNT]: { amount: 100000, currency: 'EUR' },
          [PROBABILITY]: 50,
        },
      }),
    );
    if (made.status !== 200)
      throw new Error(
        `creating the first deal failed: ${made.status} ${JSON.stringify(made.data)}`,
      );
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const table = (await recordTablesOf(ws.db)).records;
      await c.query(
        `insert into ${table}
           (tenant_id, id, type_id, owner_id, created_at, created_by, updated_at, updated_by, version, data)
         select s.tenant_id, gen_random_uuid(), s.type_id, s.owner_id, now(), s.created_by, now(),
                s.updated_by, 1, jsonb_set(s.data, array[$3::text], to_jsonb('Deal ' || g.i))
           from ${table} s, generate_series(1, $4::int) as g(i)
          where s.tenant_id = $1::uuid and s.id = $2::uuid`,
        [ws.tenantId, made.data.id, NAME, ROWS - 1],
      );
      await c.query('commit');
    });

    const standIn = `perf_csv_${newId().slice(0, 8)}`;
    const reportingEnv = reportingStandInEnv('main', standIn);
    const run = async (copy: boolean): Promise<{ ms: number; out: Exported; began: number }> => {
      const saved = Object.fromEntries(Object.keys(reportingEnv).map((k) => [k, process.env[k]]));
      if (copy) Object.assign(process.env, reportingEnv);
      const began = Date.now();
      const start = performance.now();
      try {
        const res = await answer<Exported>(viewer.call('records.exportCsv', { typeId: DEAL }));
        const ms = performance.now() - start;
        if (res.status !== 200) throw new Error(`the export answered ${res.status}`);
        return { ms, out: res.data, began };
      } finally {
        for (const [k, v] of Object.entries(saved)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
      }
    };
    const checked = async (copy: boolean): Promise<{ ms: number; out: Exported }> => {
      const r = await run(copy);
      const why = notMeasured(r.out) ?? copyProof(copy, await changedAtOf(standIn), r.began);
      if (why) throw new Error(why);
      return r;
    };

    let reference: Exported | undefined;
    const same = (out: Exported): void => {
      if (!reference) reference = out;
      const why = differs(reference, out);
      if (why) throw new Error(why);
    };
    for (const copy of [false, true]) same((await checked(copy)).out);
    const without: number[] = [];
    const withCopy: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      for (const copy of [false, true]) {
        const r = await checked(copy);
        same(r.out);
        (copy ? withCopy : without).push(r.ms);
      }
    }
    const main = readingOf(without);
    const reporting = readingOf(withCopy);
    const ratio = ratioPercent(main.p50, reporting.p50);
    console.log(`KR2_RESULT ${JSON.stringify({ rows: ROWS, main, reporting, percent: ratio })}`);
    const date = new Date().toISOString().slice(0, 10);
    logRow(
      repoRoot,
      kr2Row(
        date,
        stepTag(repoRoot, { ...process.env, K3_STEP: process.env.KR2_STEP }),
        main,
        reporting,
      ),
    );
    if (ratio > LIMIT_PERCENT) {
      console.error(`kr2: the copy is ${ratio} % slower, over ${LIMIT_PERCENT} %`);
      process.exitCode = 1;
    }
  } finally {
    await endReportingPools();
    await purgeTenant(ws.tenantId);
  }
}

if (isMain(import.meta.url)) {
  try {
    await main();
    process.exit(process.exitCode ?? 0);
  } catch (e) {
    console.error(`kr2: not measured: ${(e as Error).message}`);
    process.exit(1);
  }
}
