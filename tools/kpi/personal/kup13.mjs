// KUP13: every tenant, every day (docs/design/part-47.md section 12): the daily sweep of 500
// tenants by one worker, started by the worker's own schedule, and how long the queue's other jobs
// wait meanwhile. 50 of the tenants have 40 users, for each of whom the part of sweep-child.ts reads
// their rows and deletes one.
import { DELAY_P95_MAX_MS, FAIR_P95_MAX_MS, p95 } from '../jobs.mjs';
import { onDatabase, sleep, tenth, until } from './shared.mjs';

export const id = 'KUP13';
export const target =
  "5,000 tenants, one in ten with 40 users of the part: the 5,000 daily jobs of one worker take ≤ 15 min in all, measured on 500 and said so; the queue's other jobs keep the waiting time of `pnpm kpi:jobs`";

export const TENANTS = 500;
export const FULL = 50;
export const USERS = 40;
const PROMISED = 5_000;
const MAX_S = 900;
const LEAST_PROBES = 100;
/**
 * By place the longest p95, that of KJ2 and of KJ3 (tools/kpi/jobs.mjs), and whether it decides.
 * `bulk` runs its jobs in order, two at a time, so a probe there waits behind the sweep: the
 * reading is written down and not judged (the brief of TUP5S08a).
 */
export const PLACES = {
  interactive: { most: DELAY_P95_MAX_MS, decides: true },
  automation: { most: FAIR_P95_MAX_MS, decides: true },
  bulk: { most: FAIR_P95_MAX_MS, decides: false },
};
const PROBE_TENANTS = 5;
const PROBE_GAP_MS = 50;

/** What the measured seconds are for the promised number of tenants. */
export const scaled = (seconds, tenants) => (seconds * PROMISED) / tenants;

/**
 * The reading. `runs`: the sweeps, `[{ tenantId, outcome }]`; `tookMs`: from the claim of the
 * schedule to the end of the last; `swept`: users stamped; `waits`: by place the milliseconds of
 * each probe committed meanwhile. Throws when the work was not all there or a place saw too few.
 */
export function kup13Reading({ runs, tookMs, swept, waits }) {
  const tenants = new Set(runs.map((run) => run.tenantId)).size;
  if (tenants !== TENANTS) throw new Error(`${tenants} tenants swept, not ${TENANTS}`);
  const open = runs.filter((run) => run.outcome !== 'done').length;
  if (open > 0) throw new Error(`${open} runs did not come to their end`);
  if (swept !== FULL * USERS) throw new Error(`${swept} users swept, not ${FULL * USERS}`);
  if (!(tookMs > 0)) throw new Error('the sweep took no time');
  const all = scaled(tookMs / 1000, TENANTS);
  let pass = all <= MAX_S;
  const said = [];
  for (const [place, { most, decides }] of Object.entries(PLACES)) {
    const samples = waits[place] ?? [];
    if (samples.length < LEAST_PROBES) {
      throw new Error(`${place}: ${samples.length} probes, fewer than ${LEAST_PROBES}`);
    }
    const wait = p95(samples);
    if (decides && wait > most) pass = false;
    said.push(
      `${place} p95 ${tenth(wait / 1000)} s of ${samples.length} (at most ${most / 1000}: ` +
        `${wait <= most ? 'met' : 'missed'}${decides ? '' : ', not in the verdict'})`,
    );
  }
  const detail =
    `measured on ${TENANTS} tenants, ${FULL} of them with ${USERS} users: their ${runs.length} jobs ` +
    `took one worker ${tenth(tookMs / 1000)} s from the claim of the schedule to the last end, ` +
    `times ${PROMISED / TENANTS} is ${Math.round(all)} s for ${PROMISED} tenants (at most ${MAX_S}); ` +
    `other jobs meanwhile, from commit to start: ${said.join(', ')}`;
  return { value: Math.round(all), pass, detail };
}

export const measure = () =>
  onDatabase(id, async ({ say, child, sql }) => {
    say(`${TENANTS} tenants, ${FULL} of them with ${USERS} users`);
    const seeder = child('sweep-child.ts');
    const fleet = { tenants: TENANTS, full: FULL, users: USERS, probes: PROBE_TENANTS };
    const tenantIds = await seeder.ask('fleet', fleet);
    // The schedule is due when the measure says so, not when the worker starts.
    sql(`insert into jobs.schedules (name, job, every_seconds, next_run_at)
         values ('personal.sweep', 'personal.sweep', 86400, now() + interval '1 day')`);
    const worker = child('sweep-child.ts');
    await worker.ask('work', { of: ['interactive', 'automation', 'bulk'], schedule: true });
    const due = `select count(*) from jobs.due where run_at <= now()`;
    await until('the events of the seeding dispatched', () => Number(sql(due)) === 0, 120_000);
    say(`probe jobs every ${PROBE_GAP_MS} ms on three queues, then the schedule falls due`);
    const probing = seeder.ask('probe', { tenantIds, gapMs: PROBE_GAP_MS });
    await sleep(3_000);
    sql(`update jobs.schedules set next_run_at = now() where name = 'personal.sweep'`);
    const runs = () => worker.notes.filter((n) => n.kind === 'run');
    await until('the sweep of every tenant', () => runs().length >= TENANTS, 240_000);
    const claimedAt = Number(
      sql(`select extract(epoch from updated_at) * 1000 from jobs.schedules
            where name = 'personal.sweep' and last_run_at is not null`),
    );
    const endedAt = Math.max(...runs().map((run) => run.endedAt));
    await seeder.ask('quiet');
    const sent = (await probing).filter(({ at }) => at >= claimedAt && at <= endedAt);
    say(`${TENANTS} jobs done; the last probes`);
    const started = () => worker.notes.filter((n) => n.kind === 'probe');
    const answered = () => {
      const seen = new Set(started().map((n) => n.id));
      return sent.every((probe) => seen.has(probe.id));
    };
    // A probe that never starts counts as waiting until now.
    await until('the last probes', answered, 60_000).catch(() => {});
    const waited = new Map(started().map((n) => [n.id, n.waitedMs]));
    const waits = {};
    for (const { place, id: probe, at } of sent) {
      waits[place] ??= [];
      waits[place].push(waited.get(probe) ?? Date.now() - at);
    }
    await worker.ask('stop');
    const swept = Number(
      sql(`select count(*) from tenant.personal_users u
            where u.swept_at is not null and not exists (
              select 1 from tenant.ai_conversations c
               where c.tenant_id = u.tenant_id and c.user_id = u.user_id and c.title = 'lost')`),
    );
    return kup13Reading({ runs: runs(), tookMs: endedAt - claimedAt, swept, waits });
  });
