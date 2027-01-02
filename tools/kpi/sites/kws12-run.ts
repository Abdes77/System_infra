// The run of KWS12 (./kws12.mjs): `node --import tsx tools/kpi/sites/kws12-run.ts <json>` with
// `{ small, plant, database }`; the database is there and empty. Prints what it does and, as its last
// line, `KWS12 <json>` with everything measured. It ends with an error when a page view was lost or
// counted twice, or when the run was not what it has to be.
//
//  1. Companies, visitors and page views by SQL (./kws12-rows.ts), each with the wave it arrives in.
//  2. The storm: the first wave is there, the worker processes start, the schedule finds the companies
//     and queues their jobs, further waves arrive, and processes are killed with SIGKILL at random
//     moments until enough running jobs died. Then it goes on until no page view is left.
//  3. The steady part: a minute of page views a minute; beside the later half the flood at the route.
//  4. The same automation jobs as before, without the folding; then the question which companies have
//     page views, by itself.
//  5. The second way of counting (./kws12-truth.ts) over the saved input.
//  6. The hourly pass over the same rows: as it is, and for some companies as two days later.
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import {
  SITES_VISITS_CLEAN_JOB,
  SITES_VISITS_JOB,
} from '../../../packages/server/src/sites/visits/jobs.ts';
import { psqlAsync } from '../../db/lib.mjs';
import { sleep } from '../../rehearse/lib.mjs';
import { repoRoot } from '../lib.mjs';
import {
  type FoldRun,
  lastWave,
  type Plan,
  SMALL,
  type Tick,
  timesOf,
  turnsOf,
  WHOLE,
} from './kws12-plan.ts';
import { floodSql, releaseSql, rowsSql, seedSql } from './kws12-rows.ts';
import { type Judged, judgeSql, mustBeExact, PAGE_KEYS, together } from './kws12-truth.ts';
import { running } from './lib.mjs';
import { startNode } from './server-base.mjs';

const { small, plant, database } = JSON.parse(process.argv[2] ?? '{}') as {
  small: boolean;
  plant: string | null;
  database: string;
};
const plan: Plan = small ? SMALL : WHOLE;
const startedAt = Date.now();
const say = (line: string): void =>
  console.log(`kws12: ${line} (${((Date.now() - startedAt) / 1000).toFixed(0)} s)`);
const sql = (text: string | string[]): Promise<string> => psqlAsync(text, { db: database });
const json = async <T>(text: string | string[]): Promise<T> => JSON.parse(await sql(text)) as T;
/** How long the folding may take to get through everything that is there. */
const DRAIN_MS = small ? 90_000 : 3 * 3_600_000;
const AT_ONCE = 4;
/** The processes of the parts behind the folding. */
const AFTER = small ? 1 : plan.workers;
/** In the storm of a trial a transaction stays open so much longer. */
const HOLD_MS = small ? 150 : 0;

type Defer = (end: () => unknown) => void;
type Line = Record<string, unknown> & { on: string; at: number };

/** Runs `work` for each of `items`, `AT_ONCE` at a time. */
async function each<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  const waiting = [...items.entries()].values();
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const [i, item] of waiting) out[i] = await work(item);
    }),
  );
  return out;
}

/** Ranges of companies with about the same number of page views. */
function ranges(rows: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let from = 1;
  let sum = 0;
  for (const share of plan.shares) {
    for (let n = share.from; n <= share.to; n += 1) {
      sum += share.each;
      if (sum < rows && n < plan.companies) continue;
      out.push({ from, to: n });
      from = n + 1;
      sum = 0;
    }
  }
  return out;
}

// ---------- the worker processes ----------

interface Open extends FoldRun {
  job: string;
  /** Inside a transaction now. */
  inside: boolean;
}
/** What the processes told, all of them together. */
const told = {
  runs: [] as Open[],
  changes: [] as { at: number; ms: number; job: string }[],
  asked: [] as { at: number; ms: number; tenants: number; named: number; schedule: string }[],
  probes: [] as { at: number; waited: number }[],
};
/** Called when a transaction began. */
const onChange = new Set<() => void>();

class Process {
  readonly open = new Map<number, Open>();
  ready: Promise<void>;
  #ended: Promise<unknown>;
  #pid: number;
  gone = false;
  constructor(defer: Defer, schedules: string[], holdMs = 0) {
    let up: () => void = () => {};
    const isUp = new Promise<void>((resolve) => {
      up = resolve;
    });
    const { child, output, ended } = startNode(defer, {
      root: repoRoot,
      env: process.env,
      args: [
        'tools/kpi/sites/kws12-worker.ts',
        JSON.stringify({ schedules, hurried: plan.hurried, holdMs }),
      ],
      line: (text = '') => {
        if (text.startsWith('KWS12 ')) this.#take(JSON.parse(text.slice(6)) as Line, up);
        else if (/error|failed|refuses/i.test(text))
          console.log(`  [worker] ${text.slice(0, 300)}`);
      },
    });
    this.#pid = child.pid as number;
    this.#ended = ended;
    this.ready = Promise.race([
      isUp,
      ended.then((how: unknown) => {
        if (!this.gone)
          throw new Error(`a worker ended with ${how}: ${output.slice(-5).join(' / ')}`);
      }),
    ]);
  }
  #take(line: Line, up: () => void): void {
    const { on, at } = line;
    const run = this.open.get(line.run as number);
    if (on === 'ready') up();
    else if (on === 'run') {
      const made: Open = {
        job: line.job as string,
        tenant: line.tenant as string,
        queued: line.queued as number,
        start: at,
        end: null,
        again: false,
        inside: false,
      };
      this.open.set(line.run as number, made);
      told.runs.push(made);
    } else if (on === 'change' && run) {
      run.inside = true;
      for (const wake of onChange) wake();
    } else if (on === 'changed' && run) {
      run.inside = false;
      told.changes.push({ at, ms: line.ms as number, job: run.job });
    } else if (on === 'ran' && run) {
      run.end = at;
      run.again = line.again as boolean;
      this.open.delete(line.run as number);
    } else if (on === 'asked') told.asked.push(line as never);
    else if (on === 'probe') told.probes.push({ at, waited: line.waited as number });
  }
  /** Ends it as a lost machine does; what it was doing stays in `open`. */
  async kill(): Promise<void> {
    this.gone = true;
    process.kill(-this.#pid, 'SIGKILL');
    await this.#ended;
  }
  async stop(): Promise<void> {
    this.gone = true;
    process.kill(this.#pid, 'SIGTERM');
    await this.#ended;
  }
}

/** A mode of ./kws12-child.ts; `value` is what it found. */
function child(defer: Defer, mode: string, given: object, env = process.env) {
  let found: unknown;
  const {
    child: proc,
    output,
    ended,
  } = startNode(defer, {
    root: repoRoot,
    env,
    args: ['tools/kpi/sites/kws12-child.ts', mode, JSON.stringify(given)],
    line: (text = '') => {
      if (text.startsWith('KWS12 ')) found = JSON.parse(text.slice(6));
    },
  });
  const value = ended.then((how: unknown) => {
    if (how !== 0 || found === undefined) {
      throw new Error(`${mode} ended with ${how}: ${output.slice(-8).join(' / ')}`);
    }
    return found;
  });
  // Waited for later; until then a failure is not unhandled.
  value.catch(() => {});
  return { end: () => void proc.stdin.end(), value };
}

const until = async (what: string, ms: number, done: () => Promise<boolean>): Promise<void> => {
  const end = Date.now() + ms;
  while (!(await done())) {
    if (Date.now() > end) throw new Error(`${what}: not within ${Math.round(ms / 1000)} s`);
    await sleep(small ? 200 : 2_000);
  }
};
const waitingJobs = (job: string): string =>
  `select count(*) from pgboss.job where name = 'bulk' and state in ('created', 'retry', 'active')
      and data ->> 'job' = '${job}'`;
/** No page view is left, and nobody is at one. */
const folded = async (): Promise<boolean> =>
  (await sql(
    `select not exists (select from tenant.site_beacons) and (${waitingJobs(SITES_VISITS_JOB)}) = 0`,
  )) === 't';

/** The share of the processors that was busy since `before`, in percent. */
function busy(before: [number, number] | null): { now: [number, number]; percent: number } {
  let [all, idle] = [0, 0];
  for (const { times } of cpus()) {
    idle += times.idle;
    all += Object.values(times).reduce((sum, ms) => sum + ms, 0);
  }
  const [allThen, idleThen] = before ?? [0, 0];
  return { now: [all, idle], percent: Math.round(100 * (1 - (idle - idleThen) / (all - allThen))) };
}

async function judge(): Promise<Judged> {
  const parts = await each(ranges(small ? plan.least : 400_000), async ({ from, to }) =>
    json<Judged>(judgeSql(from, to)),
  );
  return together(parts);
}

await running(async (defer: Defer) => {
  // ---------- 1. the rows ----------
  await sql(seedSql(plan));
  await each(ranges(small ? plan.least : 200_000), ({ from, to }) => sql(rowsSql(plan, from, to)));
  await sql(floodSql(plan));
  const made = await json<{ rows: number; waves: number[]; visitors: number }>(
    `select json_build_object('rows', (select count(*) from kws12.input),
       'visitors', (select count(*) from tenant.site_visitors),
       'waves', (select json_agg(n order by wave) from
          (select wave, count(*) as n from kws12.input group by wave) w))`,
  );
  if (made.rows < plan.least) throw new Error(`only ${made.rows} page views were made`);
  await sql(releaseSql(0));
  // Without statistics the product's joins read whole tables (step TWS3S02).
  await sql('vacuum analyze');
  await sql('checkpoint');
  const companies = await json<
    { n: number; id: string; site: string; b: string; flooded: boolean }[]
  >(
    `select json_agg(json_build_object('n', n, 'id', tenant_id, 'site', site_id, 'b', b,
       'flooded', flooded) order by n) from kws12.company`,
  );
  const size = () => sql('select pg_size_pretty(pg_database_size(current_database()))');
  say(
    `${made.rows} page views of ${companies.length} companies, ${made.visitors} visitors; ${await size()}`,
  );

  // ---------- 2. the storm ----------
  const kills = { processes: 0, jobs: 0, inside: 0, idle: 0 };
  // A word every two minutes: what is left, and how fast the queue goes.
  const words = setInterval(() => {
    const since = Date.now() - 120_000;
    const ended = told.runs.filter(({ end }) => end !== null && end >= since).length;
    void sql('select count(*) from tenant.site_beacons').then(
      (left) =>
        say(`${left} page views left, ${ended} jobs ended in two minutes, ${kills.jobs} killed`),
      () => {},
    );
  }, 120_000);
  defer(() => clearInterval(words));
  const processes: Process[] = [];
  const startAll = async (schedules: string[], count = plan.workers, holdMs = 0): Promise<void> => {
    for (let i = 0; i < count; i += 1) processes[i] = new Process(defer, schedules, holdMs);
    await Promise.all(processes.map((one) => one.ready));
  };
  const stopAll = (): Promise<unknown> => Promise.all(processes.splice(0).map((one) => one.stop()));
  /** What the database is doing, looked at now and then: the statement and what it waits for. */
  const seen = new Map<string, number>();
  let looking = true;
  const look = (async () => {
    while (looking) {
      const rows = await sql(
        `select coalesce(wait_event_type || ':' || wait_event, 'cpu') || ' | '
            || left(regexp_replace(query, '\\s+', ' ', 'g'), 110)
           from pg_stat_activity where datname = current_database() and state = 'active'
            and usename <> 'postgres' and wait_event_type is distinct from 'Client'`,
      ).catch(() => '');
      for (const row of rows.split('\n')) if (row) seen.set(row, (seen.get(row) ?? 0) + 1);
      await sleep(small ? 500 : 1_000);
    }
  })();
  // A trial does not wait for the minutes the queue gives: they are over at once.
  let hurrying = plan.hurried;
  const hurry = (async () => {
    while (hurrying) {
      await sql([
        `update jobs.schedules set next_run_at = now() where next_run_at > now()`,
        `update pgboss.job set started_on = started_on - interval '60 seconds'
          where state = 'active' and started_on < now() - interval '4 seconds'`,
        `update pgboss.job set start_after = now()
          where state = 'retry' and start_after > now()`,
        // An event a killed process had taken and not yet handed to the queue: taken 4 s ago or more.
        `update jobs.due set run_at = now()
          where tries > 0 and run_at > now() and run_at < now() + interval '56 seconds'`,
      ]);
      await sleep(1_000);
    }
  })();

  await startAll([SITES_VISITS_JOB], plan.workers, HOLD_MS);
  const stormAt = Date.now();
  let load = busy(null);
  const probes = child(defer, 'probes', { tenants: 'all', perSecond: plan.probes });
  const waves = (async () => {
    for (let wave = 1; wave <= plan.storm; wave += 1) {
      const left = stormAt + wave * plan.waveMs - Date.now();
      if (left > 0) await sleep(left);
      await sql(releaseSql(wave));
    }
  })();
  let arrived = false;
  waves.then(
    () => {
      arrived = true;
    },
    () => {},
  );

  // So many, and at least a tenth of them inside a transaction.
  while (kills.jobs < plan.kills || kills.inside < plan.kills / 10) {
    if (small) {
      // There is little to do here: a moment from the beginning of a transaction until well after its end,
      // so that a job with a second change, or work after its first, can die there too.
      let wake = () => {};
      const begun = new Promise<void>((resolve) => {
        wake = resolve;
        onChange.add(wake);
      });
      await Promise.race([begun, sleep(2_000)]);
      onChange.delete(wake);
      await sleep(Math.random() * 2 * HOLD_MS);
    } else await sleep(Math.random() * 1_500);
    // At that moment one of those at work: the others, which wait for their queue, lose nothing.
    const atWork = processes.flatMap((one, i) =>
      [...one.open.values()].some(({ job }) => job === SITES_VISITS_JOB) ? [i] : [],
    );
    const at = atWork[Math.floor(Math.random() * atWork.length)];
    if (at === undefined) {
      kills.idle += 1;
      if (arrived && (await folded()))
        throw new Error(`the work ended after ${kills.jobs} killed jobs`);
      continue;
    }
    const one = processes[at] as Process;
    await one.kill();
    // Counted once it is gone: what it told until then is what it was doing.
    const died = [...one.open.values()].filter(({ job }) => job === SITES_VISITS_JOB);
    kills.processes += 1;
    kills.jobs += died.length;
    kills.inside += died.filter(({ inside }) => inside).length;
    // The next one may fall before this one is back: most of the work is done early in a minute.
    const back = new Process(defer, [SITES_VISITS_JOB], HOLD_MS);
    processes[at] = back;
    back.ready.catch(() => {});
  }
  await Promise.all(processes.map((process) => process.ready));
  const killsEnd = Date.now();
  say(
    `${kills.jobs} running jobs killed with ${kills.processes} processes, ${kills.inside} inside their transaction`,
  );
  await waves;
  await until('the storm is folded', DRAIN_MS, folded);
  const stormEnd = Date.now();
  const stormLoad = busy(load.now);
  load = stormLoad;
  say(`the storm is folded; ${await size()}`);

  // ---------- 3. the steady part ----------
  const first = companies.find(({ n }) => n === plan.flooded[0]) as (typeof companies)[number];
  let floodAt = Number.POSITIVE_INFINITY;
  let flood: ReturnType<typeof child> | null = null;
  const steadyAt = Date.now();
  for (let i = 0; i < plan.steady; i += 1) {
    if (i === plan.steady / 2) {
      floodAt = Date.now();
      flood = child(
        defer,
        'route',
        {
          tenantId: first.id,
          siteId: first.site,
          versionId: first.b,
          pages: PAGE_KEYS,
          ...plan.route,
        },
        {
          ...process.env,
          SITES_DOMAIN: 'sites.example.test',
          VERCEL: '1',
          CLIENT_COUNTRY_HEADER: '',
        },
      );
    }
    await sql(releaseSql(plan.storm + 1 + i));
    const left = steadyAt + (i + 1) * plan.steadyMs - Date.now();
    if (left > 0) await sleep(left);
  }
  const route = (await flood?.value) as {
    errors: number;
    done: { who: string; other: number; visitors: { id: string; sent: number }[] }[];
  };
  await until('the steady part is folded', DRAIN_MS, folded);
  const steadyEnd = Date.now();
  const steadyLoad = busy(load.now);
  probes.end();
  const { sent } = (await probes.value) as { sent: number };
  await until(
    'the last automation job',
    small ? 60_000 : 120_000,
    async () =>
      (await sql(
        `select (select count(*) from jobs.due where topic = 'kws12.probe') +
           (select count(*) from pgboss.job where name = 'automation' and state in ('created', 'retry', 'active'))`,
      )) === '0',
  );
  await stopAll();
  hurrying = false;
  await hurry;
  looking = false;
  await look;
  say('the steady part is folded');

  // ---------- 4. the automation jobs without the folding, and the question ----------
  await startAll([], AFTER);
  const quietAt = Date.now();
  const alone = child(defer, 'probes', { tenants: 'all', perSecond: plan.probes });
  await sleep(plan.quietMs);
  alone.end();
  await alone.value;
  await sleep(2_000);
  await stopAll();
  const asked = (await child(defer, 'ask', { tenants: 'all' }).value) as {
    tenants: number;
    named: number;
    took: number[];
  };
  say('the automation jobs without the folding');

  // ---------- 5. the second way of counting ----------
  await sql(['create index on kws12.input (company)', 'vacuum analyze']);
  const judged = await judge();
  mustBeExact(judged);
  const [written] = await json<[Record<string, number>]>(
    `select json_build_array((select json_object_agg(visitor_id, n) from
       (select visitor_id, count(*) as n from kws12.input where wave = -1 group by 1) w))`,
  );
  const of = (who: string) => {
    const group = route.done.find((one) => one.who === who);
    if (!group) throw new Error(`nothing of ${who}`);
    const count = (by: (one: { id: string; sent: number }) => number) =>
      group.visitors.reduce((sum, one) => sum + by(one), 0);
    return {
      sent: count((one) => one.sent),
      written: count(({ id }) => written[id] ?? 0),
      other: group.other,
    };
  };
  const door = {
    line: of('line'),
    block: of('block'),
    strangers: of('strangers'),
    errors: route.errors,
  };
  if (door.strangers.written !== door.strangers.sent) {
    throw new Error(
      `of ${door.strangers.sent} messages of strangers ${door.strangers.written} were written beside the flood`,
    );
  }
  if (door.line.written >= door.line.sent || door.block.written >= door.block.sent) {
    throw new Error(`the networks were never held back: ${JSON.stringify(door)}`);
  }
  if (judged.input !== made.rows + Object.values(written).reduce((a, b) => a + b, 0)) {
    throw new Error(`${judged.input} page views were judged, others were made`);
  }
  if (judged.full === 0) throw new Error('the flood never filled a page with links');
  say(`${judged.input} page views, ${judged.visits} visits and ${judged.sums} sums are right`);

  if (plant) {
    // Does this measurement see it? One page view again, or one that never arrives, past the saved input.
    const one = `select * from kws12.input where company = ${plan.companies} and wave = 0 and version_id in
      (select b from kws12.company union all select a from kws12.company) and page_key <> 'nowhere'
      and events @> '["view"]' and exists (select from tenant.site_visitors v where v.id = visitor_id)
      and at > (select t0 from kws12.clock) order by id limit 1`;
    await sql(
      plant === 'twice'
        ? [
            'set session_replication_role = replica',
            `insert into tenant.site_beacons (tenant_id, id, site_id, visitor_id, version_id, page_key, at, events, source)
             select tenant_id, gen_random_uuid(), site_id, visitor_id, version_id, page_key, at, events, source
               from (${one}) o`,
          ]
        : [
            'set session_replication_role = replica',
            `insert into kws12.input select company, gen_random_uuid(), tenant_id, site_id, visitor_id, version_id,
               page_key, at, events, source, -1 from (${one}) o`,
          ],
    );
    if (plant === 'twice') {
      await sql('update jobs.schedules set next_run_at = now()');
      await startAll([SITES_VISITS_JOB], AFTER);
      await until('the planted one is folded', 60_000, folded);
      await stopAll();
    }
    mustBeExact(await judge());
    throw new Error(`a page view was planted (${plant}) and nobody saw it`);
  }

  // ---------- 6. the hourly pass ----------
  const cleanAt = Date.now();
  await startAll([SITES_VISITS_CLEAN_JOB], AFTER);
  await until(
    'the hourly pass',
    DRAIN_MS,
    async () =>
      told.asked.some(({ schedule }) => schedule === SITES_VISITS_CLEAN_JOB) &&
      told.runs.some(({ job }) => job === SITES_VISITS_CLEAN_JOB) &&
      (await sql(waitingJobs(SITES_VISITS_CLEAN_JOB))) === '0',
  );
  const cleanMs = Date.now() - cleanAt;
  await stopAll();
  const cleaned = told.runs.filter(({ job }) => job === SITES_VISITS_CLEAN_JOB);
  const some = companies.filter(({ n }) => n === 1 || n % Math.ceil(plan.companies / 100) === 0);
  const later = await child(defer, 'clean', { tenants: some.map(({ id }) => id), days: 2 }).value;
  say('the hourly pass');

  // ---------- what was measured ----------
  const visitsAsked = told.asked.filter(({ schedule }) => schedule === SITES_VISITS_JOB);
  const flooded = new Set(companies.filter((one) => one.flooded).map(({ id }) => id));
  const ticks = await json<Tick[]>(
    `select coalesce(json_agg(json_build_object('due', extract(epoch from due) * 1000,
       'claimed', extract(epoch from date_trunc('milliseconds', claimed)) * 1000)), '[]')
       from kws12.tick where name = '${SITES_VISITS_JOB}'`,
  );
  const { turns, open } = turnsOf(
    told.runs.filter(({ job }) => job === SITES_VISITS_JOB),
    ticks,
  );
  if (open.length > 0) throw new Error(`${open.length} companies never came to an end`);
  const waited = (of: typeof turns) => timesOf(of.map(({ tick, end }) => end - tick));
  const worked = (of: typeof turns) => timesOf(of.map((turn) => turn.worked));
  /** Where a turn waited before its first run: until its job was there, and then in the queue. */
  const queueing = (of: typeof turns) => timesOf(of.map((turn) => turn.queued - turn.tick));
  const began = (of: typeof turns) => timesOf(of.map((turn) => turn.start - turn.queued));
  const perSecond = (from: number, to: number) =>
    told.runs.filter(({ job, start }) => job === SITES_VISITS_JOB && start >= from && start < to)
      .length /
    ((to - from) / 1000);
  const between = (from: number, to: number) => turns.filter((t) => t.tick >= from && t.tick < to);
  const storm = between(0, stormEnd);
  const calm = between(stormEnd, floodAt);
  const beside = between(floodAt, Number.POSITIVE_INFINITY);
  const others = (of: typeof turns) => of.filter(({ tenant }) => !flooded.has(tenant));
  const probed = (from: number, to: number) =>
    timesOf(
      told.probes
        .filter((p) => p.at - p.waited >= from && p.at - p.waited < to)
        .map((p) => p.waited),
    );
  const result = {
    made,
    judged,
    kills,
    door,
    seconds: {
      storm: Math.round((stormEnd - stormAt) / 1000),
      kills: Math.round((killsEnd - stormAt) / 1000),
      steady: Math.round((steadyEnd - steadyAt) / 1000),
      hourly: Math.round(cleanMs / 1000),
      all: Math.round((Date.now() - startedAt) / 1000),
    },
    busy: { storm: stormLoad.percent, steady: steadyLoad.percent },
    turns: {
      all: {
        waited: waited(turns),
        worked: worked(turns),
        queueing: queueing(turns),
        began: began(turns),
      },
      storm: { waited: waited(storm), worked: worked(storm) },
      killed: { waited: waited(turns.filter((t) => t.killed)) },
      steady: {
        waited: waited(calm),
        worked: worked(calm),
        queueing: queueing(calm),
        began: began(calm),
      },
      besideFlood: { waited: waited(beside), worked: worked(beside) },
      othersSteady: worked(others(calm)),
      othersBesideFlood: worked(others(beside)),
    },
    ticks: {
      n: ticks.length,
      questions: visitsAsked.length,
      /** From the time it was due until the question was answered and a worker claimed it. */
      claimed: timesOf(ticks.map(({ due, claimed }) => claimed - due)),
    },
    jobsPerSecond: { storm: perSecond(stormAt, stormEnd), steady: perSecond(steadyAt, steadyEnd) },
    longestTurn: Math.max(...turns.map((t) => t.worked)),
    changes: timesOf(
      told.changes.filter(({ job }) => job === SITES_VISITS_JOB).map(({ ms }) => ms),
    ),
    probes: {
      sent,
      killing: probed(stormAt, killsEnd),
      storm: probed(killsEnd, stormEnd),
      steady: probed(steadyAt, floodAt),
      besideFlood: probed(floodAt, steadyEnd),
      without: probed(quietAt, Number.POSITIVE_INFINITY),
    },
    asked: {
      beside: timesOf(visitsAsked.map(({ ms }) => ms)),
      steady: timesOf(visitsAsked.filter(({ at }) => at >= stormEnd).map(({ ms }) => ms)),
      alone: asked,
    },
    hourly: {
      runs: timesOf(cleaned.map(({ start, end }) => (end ?? start) - start)),
      asked: timesOf(
        told.asked
          .filter(({ schedule }) => schedule === SITES_VISITS_CLEAN_JOB)
          .map(({ ms }) => ms),
      ),
      twoDaysOn: later,
    },
    fsync: await sql('show fsync'),
    statements: [...seen].sort(([, a], [, b]) => b - a).slice(0, 25),
    size: await size(),
    lastWave: lastWave(plan),
  };
  writeFileSync(
    // A trial's database has a name of its own each time; its readings do not pile up.
    join(repoRoot, '.tmp', small ? 'erp_kws12_trial.json' : `${database}.json`),
    JSON.stringify({ result, turns, asked: told.asked, ticks }, null, 1),
  );
  console.log(`KWS12 ${JSON.stringify(result)}`);
});
process.exit(0);
