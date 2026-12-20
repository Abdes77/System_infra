// The KF2 timing harness (docs/design/part-11.md section 9): the health pass of the fleet tick on
// database `erp_perf`, in process, at the stand-in's pace. It deletes the fleet tenants' health
// snapshots, then calls `runFleetTick` with `defaultFleetParts()` again and again: `now` one minute
// later each time (one admin cron call a minute), a budget of 8,000 ms per tick (the 20-second cron
// budget less a drain that used its full 12 seconds, the worst case the admin cron route gives),
// cursor prefix `kf2`, no `ALERT_EMAILS` and the real clock, until every active fleet tenant has a
// snapshot refreshed during the pass or MAX_TICKS ticks have run. The first tick falls on the start
// of an hour that `kf2` has not checked, so it runs the hourly isolation check with that same
// budget. Prints one line `KF2_RESULT {json}`; tools/kpi/fleet.mjs judges it. At the end it removes
// the alerts and isolation checks it caused and the `kf2.*` cursors. Run by `pnpm kpi:fleet` after
// `pnpm perf:fleet-seed --tenants 5000`.
import { performance } from 'node:perf_hooks';
import { connect } from '../../packages/db/src/migrate.ts';
import {
  defaultFleetParts,
  type FleetPart,
  runFleetTick,
} from '../../packages/server-admin/src/fleet/tick.ts';
import { migratorUrl, usePerfEnv } from './model.ts';

/** The 20-second cron budget less a drain that used its full 12 seconds. */
export const KF2_TICK_BUDGET_MS = 8_000;
export const KF2_MAX_TICKS = 15;
const MINUTE_MS = 60_000;
const PREFIX = 'kf2';
/** The cursor that marks a run, so an interrupted run's rows can be found (fleet.mjs). */
const RUN_CURSOR = `${PREFIX}.run`;

const round = (n: number): number => Math.round(n * 10) / 10;

interface TickRow {
  tick: number;
  now: string;
  wallMs: number;
  elapsedMs: number;
  budgetMs: number;
  pages: number;
  rows: number;
  /** Rows of the tick whose tenant reads threw (`watch`, reason `unreadable`). */
  unreadable: number;
  /** The parts that did work in this tick, in their order. */
  parts: string[];
  /** Wall time of each part that was called, in milliseconds. */
  partMs: Record<string, number>;
  stoppedEarly: boolean;
  errors: string[];
  refreshedSoFar: number;
}

/** Wraps each part so its wall time in the tick is known; the parts themselves are unchanged. */
function timed(parts: FleetPart[], into: Record<string, number>): FleetPart[] {
  return parts.map((part) => ({
    name: part.name,
    async run(ctx) {
      const start = performance.now();
      try {
        return await part.run(ctx);
      } finally {
        into[part.name] = round(performance.now() - start);
      }
    },
  }));
}

async function main(): Promise<void> {
  usePerfEnv();
  delete process.env.ALERT_EMAILS;
  const sql = connect(migratorUrl());
  // The start of the current hour: every tick of the run stays in this hour, so exactly one
  // isolation check is due, on the first tick.
  const start = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000);
  const fleet = `select t.id from platform.tenants t
                  where t.subdomain ~ '^fleet-[0-9]+$' and t.status = 'active'`;
  try {
    const [level] = await sql.unsafe<{ total: number; active: number }[]>(
      `select count(*)::int as total, count(*) filter (where status = 'active')::int as active
         from platform.tenants`,
    );
    const [counts] = await sql.unsafe<{ n: number }[]>(
      `select count(*)::int as n from (${fleet}) f`,
    );
    const tenants = counts?.n ?? 0;
    if (tenants === 0) throw new Error('no active fleet tenant: run pnpm perf:fleet-seed first');

    // A clean start: no `kf2` cursor, no fleet snapshot; what exists now is not this run's.
    await sql.unsafe(`delete from platform.job_cursors where name like 'kf2.%'`);
    const alertsBefore = (
      await sql.unsafe<{ id: string }[]>('select id::text as id from platform.alerts')
    ).map((r) => r.id);
    const checksBefore = (
      await sql.unsafe<{ id: string }[]>('select id::text as id from platform.isolation_checks')
    ).map((r) => r.id);
    await sql.unsafe(`insert into platform.job_cursors (name, cursor) values ($1, $2)`, [
      RUN_CURSOR,
      JSON.stringify({ from: start.toISOString() }),
    ]);
    await sql.unsafe(
      `delete from platform.tenant_health
        where tenant_id in (select t.id from platform.tenants t where t.subdomain like 'fleet-%')`,
    );

    const ticks: TickRow[] = [];
    let ticksNeeded: number | null = null;
    let refreshed = 0;
    try {
      for (let i = 0; i < KF2_MAX_TICKS; i++) {
        const now = new Date(start.getTime() + i * MINUTE_MS);
        const partMs: Record<string, number> = {};
        const began = performance.now();
        const summary = await runFleetTick({
          budgetMs: KF2_TICK_BUDGET_MS,
          now,
          cursorPrefix: PREFIX,
          parts: timed(defaultFleetParts(), partMs),
        });
        const wallMs = round(performance.now() - began);
        const [done] = await sql.unsafe<{ n: number }[]>(
          `select count(*)::int as n from (${fleet}) f
             join platform.tenant_health h on h.tenant_id = f.id
            where h.refreshed_at >= $1::timestamptz`,
          [start.toISOString()],
        );
        refreshed = done?.n ?? 0;
        const health = summary.parts.health;
        ticks.push({
          tick: i + 1,
          now: now.toISOString(),
          wallMs,
          elapsedMs: round(summary.elapsedMs),
          budgetMs: KF2_TICK_BUDGET_MS,
          pages: health?.units ?? 0,
          rows: Number(health?.detail?.refreshed ?? 0),
          unreadable: Number(health?.detail?.unreadable ?? 0),
          parts: Object.entries(summary.parts)
            .filter(([, r]) => r.ran)
            .map(([name]) => name),
          partMs,
          stoppedEarly: summary.stoppedEarly,
          errors: summary.errors,
          refreshedSoFar: refreshed,
        });
        if (refreshed >= tenants) {
          ticksNeeded = i + 1;
          break;
        }
      }

      // The snapshots that hold a configuration version: `getPublished` loaded a document for them.
      const [configured] = await sql.unsafe<{ n: number }[]>(
        `select count(*)::int as n from (${fleet}) f
           join platform.tenant_health h on h.tenant_id = f.id
          where h.refreshed_at >= $1::timestamptz and h.config_version is not null`,
        [start.toISOString()],
      );
      const isolationTick = ticks.find((t) => t.parts.includes('isolation'));
      const [check] = await sql.unsafe<{ duration_ms: number; ok: boolean; databases: number }[]>(
        `select duration_ms, ok, jsonb_array_length(databases)::int as databases
           from platform.isolation_checks
          where checked_at >= $1::timestamptz and not (id::text = any($2::text[]))
          order by checked_at limit 1`,
        [start.toISOString(), checksBefore],
      );
      const result = {
        level: level?.total ?? 0,
        activeTenants: level?.active ?? 0,
        tenants,
        refreshed,
        withConfig: configured?.n ?? 0,
        ticksNeeded,
        ticksRun: ticks.length,
        simulatedMinutes: ticksNeeded ?? ticks.length,
        budgetMs: KF2_TICK_BUDGET_MS,
        maxTicks: KF2_MAX_TICKS,
        ticks,
        isolation: isolationTick
          ? {
              tick: isolationTick.tick,
              probeMs: check?.duration_ms ?? null,
              partMs: isolationTick.partMs.isolation ?? null,
              ok: check?.ok ?? null,
              databases: check?.databases ?? 0,
            }
          : null,
      };
      console.log(`KF2_RESULT ${JSON.stringify(result)}`);
    } finally {
      // What this run caused: the alerts and isolation checks that were not there before it, and
      // the `kf2` cursors.
      await sql.unsafe(`delete from platform.alerts where not (id::text = any($1::text[]))`, [
        alertsBefore,
      ]);
      await sql.unsafe(
        `delete from platform.isolation_checks where not (id::text = any($1::text[]))`,
        [checksBefore],
      );
      await sql.unsafe(`delete from platform.job_cursors where name like 'kf2.%'`);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

try {
  await main();
  process.exit(0);
} catch (e) {
  console.error(`fleet-tick-run: ${(e as Error).message}`);
  process.exit(1);
}
