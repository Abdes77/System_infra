// KSI 3, part units, the parent's side.
//
// 500 units over 20 tenants, 125 for each point. Every unit is run twice: once in a process that is
// killed at the unit's point, once to the end. In half of them the killed run is the second one, so
// that nothing but `automations.results` can put its totals right.
//
// One killed process carries eight runs, two at each point, each of another tenant: 63 processes for
// 500 runs. Each loads the server's code first, about 3 s of a processor, so this part takes 60 to
// 75 seconds on four processors; fewer processes would be fewer real kills. A process is killed when
// all its runs have said that they are at their points. The runs to the end are made by one process
// that lives on, as the worker beside a killed one does.
import { randomUUID } from 'node:crypto';
import { rows, startChild } from './host.mjs';
import { compare, POINTS, UNITS, unitsReading } from './verdicts.mjs';

const RUNS_AT_ONCE = 8;
/** Processes that are killed side by side. */
const LANES = 3;
/** A kill that missed its point is made again, with another run of the unit. */
const MOST_TRIES = 3;
/** The longest a process may take to bring its runs to their points. */
const AT_POINT_MS = 30_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The units, two of each point side by side; `at`: the tenant's place in the list. */
export function planUnits() {
  const perPoint = UNITS.kills / POINTS.length;
  const units = [];
  let old = 0;
  for (let j = 0; j < perPoint; j++) {
    for (const [p, point] of POINTS.entries()) {
      const isOld = j % 10 === Math.floor(j / 10) % 2;
      units.push({
        // The last term gives every tenant old units, and those of a killed process stay apart.
        at: (p * 5 + j + Math.floor(j / UNITS.tenants)) % UNITS.tenants,
        unit: `unit ${units.length + 1}`,
        point,
        killedFirst: j % 2 === 0,
        old: isOld,
        // 20 to 170 days, spread.
        daysAgo: isOld ? 20 + ((old++ * 37) % 151) : 0,
      });
    }
  }
  return units;
}

let made = 0;
/** One run of a unit; every few of them fail, touch a limit, or use another number of tokens. */
const runOf = ({ tenant, unit, point }, isKilled) => {
  made += 1;
  return {
    tenant,
    unit,
    run: randomUUID(),
    failed: made % 7 === 3,
    touched: made % 11 === 5,
    tokens: (made % 5) * 100,
    ...(isKilled ? { point } : {}),
  };
};

/** Brings `units` to their points in a process of their own and kills it. Answers the kills. */
async function killRuns(units) {
  const runs = units.map((unit) => runOf(unit, true));
  let reached = () => {};
  const all = new Promise((resolve) => {
    reached = resolve;
  });
  let count = 0;
  const child = await startChild('unit-runs.ts', (line) => {
    if (line.startsWith('at ')) count += 1;
    if (count === runs.length) reached();
  });
  // Never answered when all goes well; an error ends the wait at once.
  const over = child.ask({ runs }).then(reached, reached);
  await Promise.race([all, sleep(AT_POINT_MS)]);
  child.kill();
  const { signal } = await child.gone;
  await over;
  return runs.map(({ tenant, unit, run, point }) => ({
    tenant,
    unit,
    run,
    point,
    pid: child.pid,
    signal,
    reached: child.lines.includes(`at ${run}`),
    passed: child.lines.includes(`passed ${run}`),
  }));
}

const DAY = `to_char(%s at time zone 'UTC', 'YYYY-MM-DD') as day`;
const readActs = () =>
  rows(`select tenant_id as tenant, run, unit, number, failed, touched, tokens,
               (extract(epoch from at) * 1000)::float8 as at, ${DAY.replace('%s', 'at')}
          from tenant.kpi_acts`);
const readUnits = (key) =>
  rows(`select tenant_id as tenant, unit, number, runs, failures, touches, mosts, tokens,
               ${DAY.replace('%s', 'began_at')},
               (select coalesce(string_agg(f, ',' order by f), '') from jsonb_object_keys(figures) f)
                 as figures
          from tenant.automation_units where key = '${key}'`);
/** `kept` and `opened`: units with a value, which is 1, so that `n` and the sum have to agree. */
const readTotals = (key) =>
  rows(`select tenant_id as tenant, number, day::text as day, seq, units, runs, failures, touches,
               mosts, ${['kept', 'opened']
                 .map(
                   (
                     f,
                   ) => `case when figures ? '${f}' and figures #> '{${f},all,n}' <> figures #> '{${f},all,sum}'
                    then -1 else coalesce((figures #>> '{${f},all,n}')::int, 0) end as ${f}`,
                 )
                 .join(', ')}
          from platform.automation_totals where key = '${key}'`);
const readAll = async (key) => {
  const [acts, units, totals] = await Promise.all([readActs(), readUnits(key), readTotals(key)]);
  return { acts, units, totals, now: Date.now() };
};

/** Queues the job for every tenant and waits until the worker has ended every event. */
async function runResults(tenants) {
  const child = await startChild('unit-results.ts');
  try {
    await child.ask({ tenants });
    const end = Date.now() + 60_000;
    for (;;) {
      const [{ open }] = await rows(`
        select count(*)::int as open
          from (select topic, processed_at from tenant.outbox
                union all select topic, processed_at from tenant.outbox_v2) o
         where topic = 'job.automations.results' and processed_at is null`);
      if (open === 0) break;
      if (Date.now() > end) throw new Error(`automations.results: ${open} events open after 60 s`);
      await sleep(250);
    }
  } finally {
    await child.stop();
  }
  // Every tenant has old units, so every run of the job writes figures, with an audit row each time.
  const ran = await rows(`
    select tenant_id as tenant, count(*)::int as n
      from (select tenant_id, action from tenant.audit_log
            union all select tenant_id, action from tenant.audit_log_v2) a
     where action = 'automations.results' group by tenant_id`);
  return { tenants: tenants.length, ran: ran.filter((row) => row.n === 1).length };
}

export async function measureUnits({ tenants, key }, units) {
  const planned = units.map((unit) => ({ ...unit, tenant: tenants[unit.at], number: 2 }));
  const worker = await startChild('unit-runs.ts');
  const kills = [];
  const whole = [];
  let again = 0;
  const toTheEnd = async (some) => {
    if (some.length === 0) return;
    const runs = some.map((unit) => runOf(unit, false));
    again += (await worker.ask({ runs })).again;
    whole.push(...runs);
  };
  const queue = [];
  for (let i = 0; i < planned.length; i += RUNS_AT_ONCE) {
    queue.push(planned.slice(i, i + RUNS_AT_ONCE));
  }
  const lane = async () => {
    for (let some = queue.shift(); some; some = queue.shift()) {
      await toTheEnd(some.filter((unit) => !unit.killedFirst));
      let left = some;
      for (let tries = 0; left.length > 0 && tries < MOST_TRIES; tries++) {
        const made = await killRuns(left);
        kills.push(...made);
        left = left.filter(
          (_, i) => made[i].signal !== 'SIGKILL' || !made[i].reached || made[i].passed,
        );
      }
      await toTheEnd(some.filter((unit) => unit.killedFirst));
    }
  };
  try {
    await Promise.all(Array.from({ length: LANES }, lane));
  } finally {
    await worker.stop();
  }
  const before = await readAll(key);
  // Without the figures, which only the job writes: here it is about runs that are missing.
  const stale = compare({ ...before, now: 0 }).totals.size;
  const jobs = await runResults(tenants);
  const reading = unitsReading({ planned, kills, whole, stale, jobs, ...(await readAll(key)) });
  if (again > 0)
    reading.detail += `; ${again} runs begun again because they got the text of the code`;
  return reading;
}
