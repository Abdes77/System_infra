// KAD20: every event starts its workflows once, with killed workers (docs/design/part-41.md,
// Q41.2032), measured with real worker processes and the real queue.
//
//   node tools/kpi/ads-reach.mjs --only KAD20 [--events <n>] [--seed <n>] [--plant <name>|all] [--gate]
//
//  1. Database `erp_jobs_kpi` (target `jobs` of @erp/db, as `pnpm kpi:jobs`) is dropped, created and
//     migrated. `planOf(seed)` draws 100 tenants, 80 with one or two workflows on an event (some with
//     `where`) and 20 without one, 10,000 events with their payloads, and which are delivered twice.
//  2. A writer process commits the events through `commitChange`, a share before each kill, so there
//     is work open whenever a kill comes. 5 % of the events are run by two runs at the same moment,
//     by the writer, besides what the workers do with them; another 5 % get a second pointer once
//     they were done.
//  3. Two workers run the product's jobs. `killsOf(seed)` draws which of them is killed with SIGKILL
//     and how long after it took up new work; it is started again after each kill. A kill counts
//     when the process is gone, had written the start of a run, was inside the event job when it died
//     and events were left; otherwise it is done again, until 100 count.
//  4. Once every event is done, `countsOf` compares what is in the database with what `expectedOf`
//     says should be there. That oracle reads the event and the list of workflows and has its own
//     table of the inputs: it shares no code with the job. Five counts, each must be 0:
//       missing      no run for an event and a workflow that waits for it;
//       double       a run more than expected: a second one, or one nothing asked for;
//       otherTenant  a run in another tenant than its event, or of another tenant's workflow;
//       wrongInput   a run whose `input` is not what the event says;
//       unnamed      a run its event's own audit rows do not name exactly once. A run started outside
//                    the job's transaction is found again after a kill (its trigger key is unique),
//                    so there is never a second one: only this count shows that fault.
//
// Every process is `node --import tsx tools/kpi/ads-reach-worker.ts <mode> <json>`, so a SIGKILL
// reaches the worker itself. `--seed` gives the same events, workflows and kill times (the ids of
// the rows are new each time); without it a seed is drawn, and the reading holds it.
//
// `--plant <name>` runs the same measurement, smaller, with a faulty job in place of the product's
// (in the worker file only) and must find the fault (`PLANTS`). It records no reading.
//
// Writes KAD20 into autobuild/kpi.json and a row into docs/KPI_LOG.md. Exit code 1 without a reading
// when the measurement broke or was too small to judge (`--events` below 10,000 is for trying things
// out: it prints its counts and is refused); with `--gate` also when a count is not 0 or a planted
// fault was not found.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { literal, psql } from '../db/lib.mjs';
import { DATABASE, jobsDbEnv } from './jobs.mjs';
import { logRow, stepTag } from './k3.mjs';
import { AUDIT_ALL, isMain, OUTBOX_ALL, record, repoRoot } from './lib.mjs';

export const EVENTS = 10_000;
export const TENANTS = 100;
export const TENANTS_WAITING = 80;
export const KILLS = 100;
/** The share of the events delivered again once done, and the share run twice at one moment. */
export const TWICE_SHARE = 0.05;
export const TARGET =
  'runs missing 0, double 0, in another tenant 0, with a wrong input 0, not named once by their ' +
  "event's audit rows 0: 10000 events of 100 tenants, 2 workers, 100 kills";

/** A planted run: at most this many events, and at least this many kills that hit. */
export const PLANT_EVENTS = 1000;
export const PLANT_KILLS = 5;
/**
 * The planted faults: the count that must find each, and whether its kills must land between the
 * two commits of the planted job (`window`) or only inside the event job.
 */
export const PLANTS = {
  key_without_event: { count: 'missing', window: false },
  commit_after_start: { count: 'unnamed', window: true },
};

export const COUNTS = ['missing', 'double', 'otherTenant', 'wrongInput', 'unnamed'];

// ---------------------------------------------------------------------------------------------
// The plan: everything that is drawn from the seed.

/** mulberry32 (public domain): numbers in [0, 1) from a 32-bit seed. */
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The draws of one purpose: the kills do not move when the events are drawn differently. */
function draws(seed, purpose) {
  const next = random(Math.imul(seed, 31) + purpose);
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  return {
    int,
    chance: (p) => next() < p,
    pick: (list) => list[int(0, list.length - 1)],
    shuffle(list) {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

/**
 * The inputs of each event, `[name in the workflow, member of the payload]`: the oracle's own copy
 * of the settled list (autobuild/steps/TADV-contract.md, section 4), not the product's.
 */
export const INPUTS = {
  'advertising.started': [['only', 'only']],
  'advertising.stopped': [
    ['level', 'level'],
    ['cause', 'cause'],
  ],
  'advertising.change.applied': [
    ['account_id', 'accountId'],
    ['change_id', 'changeId'],
    ['kind', 'kind'],
  ],
  'advertising.limit.near': [['account_id', 'accountId']],
  'advertising.funds.received': [
    ['charge_id', 'chargeId'],
    ['purpose', 'purpose'],
  ],
  'advertising.funds.failed': [
    ['charge_id', 'chargeId'],
    ['code', 'code'],
  ],
  'advertising.lead.received': [
    ['receipt_id', 'receiptId'],
    ['account_id', 'accountId'],
    ['platform', 'platform'],
    ['type_id', 'typeId'],
    ['record_id', 'recordId'],
  ],
};
const TOPICS = Object.keys(INPUTS);

/** Members with few values, which a `where` can hold; the others are texts of one event. */
const VALUES = {
  only: ['search', 'social', 'all'],
  level: ['tenant', 'account', 'campaign'],
  cause: ['person', 'limit', 'unpaid'],
  kind: ['budget', 'pause', 'bid'],
  purpose: ['first', 'top_up'],
  code: ['expired', 'declined', 'blocked'],
  platform: ['one', 'two', 'three'],
};
// The texts of a tenant name it, so an input that came from another tenant is seen as wrong.
const valuesOf = (member, tenant) =>
  member === 'accountId' ? [1, 2, 3].map((n) => `t${tenant}-account-${n}`) : VALUES[member];

/**
 * What the seed gives: `tenants[i].workflows` (`{ topic, where? }`) and `events` (`{ tenant, topic,
 * payload, delivery }`, `delivery` `once`, `again` or `twice`). A payload holds the event's number
 * (`n`) and a member no workflow may read; some lack a member, or have one that is no text or longer
 * than an input may be.
 */
export function planOf({ seed, events = EVENTS }) {
  const w = draws(seed, 1);
  const tenants = Array.from({ length: TENANTS }, (_, tenant) => {
    if (tenant >= TENANTS_WAITING) return { workflows: [] };
    const first = w.pick(TOPICS);
    // A second workflow often waits for the same event: then one event starts two runs.
    const topics = w.chance(0.5) ? [first, w.chance(0.5) ? first : w.pick(TOPICS)] : [first];
    return {
      workflows: topics.map((topic) => {
        const named = INPUTS[topic].filter(([, member]) => valuesOf(member, tenant));
        if (named.length === 0 || !w.chance(0.4)) return { topic };
        const [name, member] = w.pick(named);
        const values = w.shuffle(valuesOf(member, tenant)).slice(0, w.int(1, 2));
        return { topic, where: { [name]: values } };
      }),
    };
  });

  const e = draws(seed, 2);
  const list = Array.from({ length: events }, (_, n) => {
    const tenant = e.int(0, TENANTS - 1);
    const waited = tenants[tenant].workflows.map((x) => x.topic);
    const topic = waited.length > 0 && e.chance(0.7) ? e.pick(waited) : e.pick(TOPICS);
    const payload = { n, note: `t${tenant}: not an input` };
    for (const [, member] of INPUTS[topic]) {
      const values = valuesOf(member, tenant);
      const odd = e.int(1, 100);
      if (odd <= 2) continue;
      if (odd <= 4) payload[member] = n;
      else if (odd <= 6) payload[member] = `t${tenant} ${'é😀x'.repeat(e.int(65, 90))}`;
      else payload[member] = values ? e.pick(values) : `t${tenant}-${member}-${n}`;
    }
    return { tenant, topic, payload, delivery: 'once' };
  });
  const share = Math.floor(events * TWICE_SHARE);
  const order = e.shuffle(list.keys());
  for (const n of order.slice(0, share)) list[n].delivery = 'again';
  for (const n of order.slice(share, 2 * share)) list[n].delivery = 'twice';
  return { tenants, events: list };
}

/**
 * The kills, one after the other, without end: which of the two workers, how many milliseconds after
 * it took up new work, and (for a kill between two commits) after what part of the time between.
 */
export function* killsOf(seed) {
  const k = draws(seed, 3);
  for (;;) yield { slot: k.int(0, 1), waitMs: k.int(0, 60), within: k.int(10, 70) / 100 };
}

/** How long the planted job of `commit_after_start` sleeps between its commits for event `n`. */
export const plantSleepMs = (seed, n) => draws(seed + n, 4).int(30, 200);

// ---------------------------------------------------------------------------------------------
// The oracle and the verdict: pure functions.

const INPUT_CHARS = 200;

/**
 * The runs an event must start, `[{ workflowId, input }]`, from the event and the workflows of its
 * tenant (`{ id, topic, where? }`): the members listed for its topic that are text, cut at 200
 * characters; a workflow of the same topic whose every `where` name has one of its values.
 */
export function expectedOf(event, workflows) {
  const input = {};
  for (const [name, member] of INPUTS[event.topic]) {
    const value = event.payload[member];
    if (typeof value === 'string') input[name] = [...value].slice(0, INPUT_CHARS).join('');
  }
  return workflows
    .filter(
      (w) =>
        w.topic === event.topic &&
        Object.keys(w.where ?? {}).every((name) => w.where[name].some((v) => v === input[name])),
    )
    .map((w) => ({ workflowId: w.id, input }));
}

const sameInput = (a, b) => {
  const names = Object.keys(a ?? {});
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
};

/**
 * The five counts, with `expected` (runs that must be there) and `unasked` (those of `double` that
 * nothing asked for). `events`: `{ id, tenant, topic, payload, processed }`; `workflows`: a Map of
 * tenant to its workflows; `runs`: every run an event started, `{ id, tenant, workflowId, key, input
 * }`; `audits`: the audit rows `workflow.run.start` of events, `{ tenant, event, started }`. With
 * `settled`, only events already done count as missing their run or its name (a look into a run that
 * is still going on).
 */
export function countsOf({ events, workflows, runs, audits, settled = false }) {
  const counts = { missing: 0, double: 0, otherTenant: 0, wrongInput: 0, unnamed: 0 };
  let unasked = 0;
  const eventOf = new Map(events.map((e) => [e.id, e]));
  const ownerOf = new Map();
  for (const [tenant, list] of workflows) for (const w of list) ownerOf.set(w.id, tenant);

  const expected = new Map();
  for (const event of events) {
    for (const { workflowId, input } of expectedOf(event, workflows.get(event.tenant) ?? [])) {
      expected.set(`${event.id} ${workflowId}`, { event, input, found: 0 });
    }
  }
  const named = new Map();
  for (const audit of audits) {
    for (const s of audit.started ?? []) {
      const key = `${audit.tenant} ${audit.event} ${s.workflowId} ${s.runId}`;
      named.set(key, (named.get(key) ?? 0) + 1);
    }
  }

  for (const run of runs) {
    const event = eventOf.get(/^evt:(.+)$/.exec(run.key)?.[1]);
    if (ownerOf.get(run.workflowId) !== run.tenant || (event && event.tenant !== run.tenant)) {
      counts.otherTenant++;
      continue;
    }
    const wanted = event && expected.get(`${event.id} ${run.workflowId}`);
    if (!wanted) {
      counts.double++;
      unasked++;
    } else {
      wanted.found++;
      if (wanted.found > 1) counts.double++;
      if (!sameInput(run.input, wanted.input)) counts.wrongInput++;
    }
    // A run whose key names no event has no audit row of its own to look in; it is counted above.
    if (!event || (settled && !event.processed)) continue;
    if (named.get(`${run.tenant} ${event.id} ${run.workflowId} ${run.id}`) !== 1) counts.unnamed++;
  }
  for (const { event, found } of expected.values()) {
    if (found === 0 && (event.processed || !settled)) counts.missing++;
  }
  return { ...counts, expected: expected.size, unasked };
}

/**
 * The part of what was read back that belongs to the events of `ids`. The fault `commit_after_start`
 * also shows when two runs meet, without any kill; `countsOf` of the events a kill cut off between
 * the two commits shows that the kills find it.
 */
export function factsOf(facts, ids) {
  return {
    events: facts.events.filter((e) => ids.has(e.id)),
    runs: facts.runs.filter((run) => ids.has(run.key.replace(/^evt:/, ''))),
    audits: facts.audits.filter((a) => ids.has(a.event)),
  };
}

/** A kill that hit work: the process is gone, had written starts and died inside the event job. */
export const hit = (kill) =>
  kill.gone === true && kill.effects > 0 && kill.open > 0 && kill.left > 0;
/** A kill that hit the time between the two commits of `commit_after_start`. */
export const hitWindow = (kill) => kill.gone === true && kill.between > 0;

/**
 * KAD20. `events`: how many were read back; `deliveries`: `{ again, twice, together }`, the events
 * run by the queue a second time once done, those run twice at one moment, and those of them where
 * both runs were inside the job together. Throws when the measurement is too small to judge.
 */
export function kad20Reading({ seed, events, kills, counts, deliveries, extra = '' }) {
  const refuse = (why) => {
    throw new Error(`KAD20 is no measurement: ${why}`);
  };
  if (events < EVENTS) refuse(`${events} events, fewer than ${EVENTS}`);
  const counted = kills.filter(hit);
  if (counted.length < KILLS) {
    refuse(`${counted.length} kills hit a process with work open, fewer than ${KILLS}`);
  }
  const five = Object.fromEntries(COUNTS.map((name) => [name, counts[name]]));
  const pass = COUNTS.every((name) => counts[name] === 0);
  const share = Math.floor(events * TWICE_SHARE);
  for (const kind of ['again', 'twice']) {
    // An event that was lost cannot come again: then the count of what is missing is the reading.
    if (pass && deliveries[kind] < share) {
      refuse(`${deliveries[kind]} events delivered ${kind}, fewer than ${share}`);
    }
  }
  if (!(deliveries.together > 0)) refuse('no event had two runs inside the job together');
  if (!(counts.expected > 0)) refuse('no event was to start a run');
  const sum = (pick) => counted.reduce((n, k) => n + pick(k), 0);
  const detail =
    `${events} events of ${TENANTS} tenants (seed ${seed}), ${counts.expected} runs expected: ` +
    `${counts.missing} missing, ${counts.double} double (${counts.unasked} of them asked for by ` +
    `nothing), ${counts.otherTenant} in another tenant, ${counts.wrongInput} with a wrong input, ` +
    `${counts.unnamed} not named once by the audit rows of their event; ${counted.length} kills ` +
    `with SIGKILL, each of a worker that had written starts and was inside the event job ` +
    `(${sum((k) => k.open)} such jobs cut off), ${kills.length - counted.length} more kills hit no ` +
    `such job; ${deliveries.again} events delivered again once done, ${deliveries.twice} run twice ` +
    `at one moment (${deliveries.together} with both runs inside the job together)${extra}`;
  return { value: { seed, events, kills: counted.length, ...five }, pass, detail };
}

/** The verdict on a planted run: found when the count of its fault is not 0. Throws as above. */
export function plantReading({ plant, kills, counts }) {
  const { count, window } = PLANTS[plant];
  const counted = kills.filter(window ? hitWindow : hit).length;
  if (counted < PLANT_KILLS) {
    const where = window ? 'between the two commits' : 'a process with work open';
    throw new Error(
      `${plant} is no measurement: ${counted} kills hit ${where}, fewer than ${PLANT_KILLS}`,
    );
  }
  return { plant, count, found: counts[count] > 0, n: counts[count], kills: counted };
}

/** The arguments; throws on one it does not know. */
export function parseArgs(argv) {
  const out = { only: null, events: null, seed: null, plant: null, gate: false };
  const number = (name, text, min) => {
    if (!/^\d{1,9}$/.test(text ?? '') || Number(text) < min) {
      throw new Error(`${name} takes a whole number from ${min}`);
    }
    return Number(text);
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--gate') out.gate = true;
    else if (arg === '--only') out.only = argv[++i];
    else if (arg === '--events') out.events = number(arg, argv[++i], 100);
    else if (arg === '--seed') out.seed = number(arg, argv[++i], 0);
    else if (arg === '--plant') out.plant = argv[++i];
    else throw new Error(`unknown argument "${arg}"`);
  }
  if (!Object.hasOwn(MEASUREMENTS, out.only ?? '')) {
    throw new Error(`--only takes one of: ${Object.keys(MEASUREMENTS).join(', ')}`);
  }
  if (out.plant !== null && out.plant !== 'all' && !Object.hasOwn(PLANTS, out.plant)) {
    throw new Error(`--plant takes all or one of: ${Object.keys(PLANTS).join(', ')}`);
  }
  if (out.plant !== null && out.events > PLANT_EVENTS) {
    throw new Error(`a planted run takes at most ${PLANT_EVENTS} events`);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The processes.

const WORKER_FILE = join(repoRoot, 'tools', 'kpi', 'ads-reach-worker.ts');
const EVENT_JOB = 'workflows.event-trigger';
/** How long a drain may go without any event getting done: longer than the queue's retries wait. */
const STUCK_MS = 15 * 60_000;

const started = Date.now();
const log = (line) =>
  console.log(`ads-reach: ${line} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const children = new Set();

/**
 * A child with its output lines. `job` follows what a worker says about its event jobs: how many it
 * took up, the ones it is in (`open`), the ones between two commits of a planted job (`between`) and
 * the queue jobs it ended (`ended`). A worker writes to its pipe synchronously, so what it said
 * before a SIGKILL is all here once `closed` resolves.
 */
function spawnChild(mode, config = {}) {
  const proc = spawn(
    process.execPath,
    ['--import', 'tsx', WORKER_FILE, mode, JSON.stringify(config)],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        ...jobsDbEnv(),
        TSX_TSCONFIG_PATH: join(repoRoot, 'tools/dev/tsconfig.json'),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  children.add(proc);
  // A child that died takes no more input; its exit code says so.
  proc.stdin.on('error', () => {});
  const lines = [];
  const job = { taken: 0, open: new Set(), between: new Map(), ended: [] };
  const follow = (line) => {
    const [word, id, more] = line.split(' ');
    if (word === 'KAD_OPEN') {
      job.taken++;
      job.open.add(id);
    } else if (word === 'KAD_BETWEEN') job.between.set(id, { ms: Number(more), at: Date.now() });
    else if (word === 'KAD_AFTER') job.between.delete(id);
    else if (word === 'KAD_END') {
      job.open.delete(id);
      job.between.delete(id);
      job.ended.push(more);
    } else lines.push(line);
  };
  const take = (stream, each) => {
    let rest = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      const parts = (rest + chunk).split('\n');
      rest = parts.pop() ?? '';
      for (const line of parts) if (line) each(line);
    });
  };
  take(proc.stdout, follow);
  take(proc.stderr, (line) => console.log(`  [${mode} ${proc.pid}] ${line.slice(0, 300)}`));
  const closed = new Promise((resolve) => {
    proc.once('close', (code, signal) => {
      children.delete(proc);
      resolve({ code, signal });
    });
  });
  return { proc, pid: proc.pid, lines, job, closed };
}

const over = (child) => child.proc.exitCode !== null || child.proc.signalCode !== null;
const said = (child, word) => {
  const line = child.lines.find((l) => l.startsWith(`${word} `));
  return line && JSON.parse(line.slice(word.length + 1));
};

/** Runs a child to its end and returns what it said after `word`. */
async function answerOf(mode, config, word) {
  const child = spawnChild(mode, config);
  const { code, signal } = await child.closed;
  if (code !== 0) throw new Error(`ads-reach-worker ${mode} failed (${code ?? signal})`);
  return said(child, word);
}

/** Waits until `probe` gives something; null after `ms`. */
async function until(probe, ms, everyMs = 5) {
  const end = Date.now() + ms;
  for (;;) {
    const value = probe();
    if (value) return value;
    if (Date.now() > end) return null;
    await sleep(everyMs);
  }
}

/** Starts a worker and resolves once it took its queues. */
async function startWorker(config) {
  const child = spawnChild('worker', config);
  const ready = await until(
    () => over(child) || child.lines.includes(`ready ${child.pid}`),
    60_000,
  );
  if (!ready || over(child)) throw new Error(`worker ${child.pid} did not start`);
  return child;
}

/** SIGTERM, then SIGKILL after 40 seconds. */
async function stopProcess(proc) {
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  const gone = new Promise((resolve) => proc.once('exit', resolve));
  proc.kill('SIGTERM');
  const timer = setTimeout(() => proc.kill('SIGKILL'), 40_000);
  await gone;
  clearTimeout(timer);
}
const stopAll = () => Promise.all([...children].map(stopProcess));

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function runCommand(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: repoRoot, stdio: 'inherit' });
    children.add(child);
    child.once('exit', (code) => {
      children.delete(child);
      resolve(code ?? 1);
    });
  });
}

async function buildDatabase() {
  const ensure = await runCommand(process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')]);
  if (ensure !== 0) throw new Error('tools/db/ensure.mjs failed');
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  const migrate = await runCommand('pnpm', ['db:migrate', '--target', 'jobs']);
  if (migrate !== 0) throw new Error('`pnpm db:migrate --target jobs` failed');
}

// ---------------------------------------------------------------------------------------------
// What the database holds.

const sql = (text) => psql(text, { db: DATABASE });
const count = (text) => Number(sql(text));
const listOf = (values) => values.map(literal).join(', ');
const OURS = `topic in (${listOf(TOPICS)})`;

/** Events not yet done, without those the queue gave up on (`failEvent` sets 10 attempts). */
const openEvents = () =>
  count(
    `select count(*) from ${OUTBOX_ALL} o where ${OURS} and processed_at is null and attempts < 10`,
  );
/** Pointers of our events not yet sent, and event jobs that wait or run. */
const openJobs = () =>
  count(
    `select (select count(*) from jobs.due where ${OURS}) + (select count(*) from pgboss.job
      where data->>'job' = '${EVENT_JOB}' and state in ('created', 'retry', 'active'))`,
  );
/** How many of these queue jobs wrote the start of a run: an audit row bears the job's id. */
const effectsOf = (requestIds) =>
  requestIds.length === 0
    ? 0
    : count(
        `select count(*) from ${AUDIT_ALL} a where action = 'workflow.run.start'
            and request_id in (${listOf(requestIds)})`,
      );

/**
 * A second pointer for the events numbered `numbers` that are done; the numbers that got one. Only
 * once the queue job of the first delivery has ended: while one of the same key waits or runs, the
 * queue takes no second.
 */
function deliverAgain(numbers) {
  if (numbers.size === 0) return [];
  const out = sql(
    `with done as (select tenant_id, id, topic, payload->>'n' as n from ${OUTBOX_ALL} o
        where ${OURS} and processed_at is not null
          and (payload->>'n')::int in (${[...numbers].join(', ')})
          and exists (select from pgboss.job j where j.data->>'job' = '${EVENT_JOB}'
                       and j.data->>'ref' = o.id::text and j.state = 'completed')),
      sent as (insert into jobs.due (tenant_id, outbox_id, topic)
        select tenant_id, id, topic from done returning 1)
     select n from done`,
  );
  return out ? out.split('\n').map(Number) : [];
}

/** How many of our events the queue ran the event job for twice or more, each run to its end. */
const ranAgain = (numbers) =>
  count(
    `select count(*) from ${OUTBOX_ALL} o where ${OURS} and payload->>'n' in (${listOf(numbers)})
        and (select count(*) from pgboss.job j where j.data->>'job' = '${EVENT_JOB}'
              and j.data->>'ref' = o.id::text and j.state = 'completed') >= 2`,
  );

/**
 * Events, runs and audit rows of the tenants, a few tenants at a time. All of one tenant comes from
 * one statement, so from one snapshot: while events still arrive, no run is read without its event.
 */
function readBack(tenantIds, n) {
  // `psql` of tools/db/lib.mjs hands over at most 1 MB.
  const size = Math.max(1, Math.min(4, Math.floor((4 * EVENTS) / n)));
  const all = { events: [], runs: [], audits: [] };
  const list = (text) => `(select coalesce(json_agg(x), '[]') from (${text}) x)`;
  for (let i = 0; i < tenantIds.length; i += size) {
    const here = `tenant_id in (${listOf(tenantIds.slice(i, i + size))})`;
    const part = JSON.parse(
      sql(`select json_build_object(
        'events', ${list(`select id, tenant_id as tenant, topic, payload,
              processed_at is not null as processed
            from ${OUTBOX_ALL} o where ${OURS} and ${here}`)},
        'runs', ${list(`select id, tenant_id as tenant, workflow_id as "workflowId",
              trigger_key as key, input
            from tenant.workflow_runs where ${here}`)},
        'audits', ${list(`select tenant_id as tenant, object_id as event,
              detail->'started' as started
            from ${AUDIT_ALL} a
            where action = 'workflow.run.start' and object_kind = 'event' and ${here}`)})`),
    );
    for (const kind of Object.keys(all)) all[kind].push(...part[kind]);
  }
  return all;
}

// ---------------------------------------------------------------------------------------------
// The run.

/** The event jobs a worker ends before it may be killed: one of them has written a start by then. */
const WARM_JOBS = 5;

/** Waits for the moment of a kill: `waitMs` after `worker` took up new work; false when it did not. */
async function atWork(worker, kill) {
  const before = worker.job.taken;
  const busy = () =>
    over(worker) || (worker.job.taken > before && worker.job.ended.length >= WARM_JOBS);
  if (!(await until(busy, 10_000, 1))) return false;
  await sleep(kill.waitMs);
  return true;
}

/** The same for a kill between the two commits of the planted job, `within` the time it sleeps. */
async function inWindow(worker, kill) {
  const due = () =>
    [...worker.job.between.values()]
      .map(({ ms, at }) => at + ms * kill.within - Date.now())
      .find((ms) => ms > 0);
  const ms = await until(due, 10_000, 1);
  if (ms === null) return false;
  await sleep(ms);
  return true;
}

/**
 * One whole run on a new database: seeds, delivers `events` events, kills until enough kills count,
 * lets the rest get done and reads everything back. With `plant`, stops at the first time the fault
 * is seen once the kills are there; one of `window` is looked for only in the events they cut off.
 */
async function deliver({ seed, events, plant = null }) {
  const plan = planOf({ seed, events });
  const config = { seed, events, plant };
  await buildDatabase();
  const seeded = await answerOf('seed', config, 'KAD_SEEDED');
  if (seeded?.length !== TENANTS) throw new Error(`seeded ${seeded?.length} tenants`);
  const tenantIds = seeded.map((t) => t.tenantId);
  const workflows = new Map(seeded.map((t) => [t.tenantId, t.workflows]));
  log(`${TENANTS} tenants, ${[...workflows.values()].flat().length} workflows; seed ${seed}`);

  const writer = spawnChild('events', { ...config, tenantIds });
  const workers = await Promise.all([startWorker(config), startWorker(config)]);
  let sent = 0;
  const send = (upTo) => {
    if (over(writer)) throw new Error('the writer of the events ended early');
    sent = upTo;
    writer.proc.stdin.write(`${upTo}\n`);
  };

  const again = new Set(plan.events.flatMap((e, n) => (e.delivery === 'again' ? [n] : [])));
  const againAll = [...again];
  const repeat = () => {
    for (const n of deliverAgain(again)) again.delete(n);
  };

  const window = plant !== null && PLANTS[plant].window;
  const counts = window ? hitWindow : hit;
  const wanted = plant ? PLANT_KILLS : Math.min(KILLS, Math.ceil((KILLS * events) / EVENTS));
  const spare = plant ? 10 : 5;
  const kills = [];
  const drawn = killsOf(seed);
  while (kills.filter(counts).length < wanted) {
    const kill = drawn.next().value;
    const left = events - sent;
    if (left === 0 && openEvents() === 0) {
      throw new Error(`the work ended after ${kills.filter(counts).length} kills that count`);
    }
    // The events left are shared out over the kills still to come, with some to spare.
    const worker = workers[kill.slot];
    const moment = (window ? inWindow : atWork)(worker, kill);
    send(sent + Math.ceil(left / (wanted - kills.filter(counts).length + spare)));
    if (!(await moment)) continue;
    if (over(worker)) throw new Error(`worker ${worker.pid} ended by itself`);
    worker.proc.kill('SIGKILL');
    await worker.closed;
    const done = {
      pid: worker.pid,
      gone: !alive(worker.pid),
      open: worker.job.open.size,
      between: worker.job.between.size,
      cut: [...worker.job.between.keys()],
      effects: effectsOf(worker.job.ended),
      left: openEvents(),
    };
    kills.push(done);
    log(
      `kill ${kills.filter(counts).length} of ${wanted}${counts(done) ? '' : ' (this one does not count)'}: ` +
        `pid ${done.pid} gone, had written ${done.effects} starts, inside ${done.open} event jobs` +
        `${window ? ` (${done.between} between their commits)` : ''}; ${done.left} events open`,
    );
    repeat();
    workers[kill.slot] = await startWorker(config);
  }

  /** The counts of what was read back; for a fault of `window`, of the events a kill cut off. */
  const countsNow = (all, settled) => {
    if (!window) return countsOf({ ...all, workflows, settled });
    const cut = new Set(kills.flatMap((k) => k.cut));
    for (const e of all.events) {
      // Two runs met on these: not what a kill shows.
      if (plan.events[e.payload.n].delivery === 'twice') cut.delete(e.id);
    }
    return countsOf({ ...factsOf(all, cut), workflows, settled });
  };

  send(events);
  writer.proc.stdin.end();
  let moved = Date.now();
  let before = -1;
  for (;;) {
    if (over(writer) && writer.proc.exitCode !== 0) throw new Error('the writer failed');
    if (workers.some(over)) throw new Error('a worker ended by itself');
    if (plant) {
      const seen = countsNow(readBack(tenantIds, events), true);
      if (seen[PLANTS[plant].count] > 0) {
        log(`${plant}: seen, the run stops here`);
        for (const child of [writer, ...workers]) child.proc.kill('SIGKILL');
        await Promise.all([writer, ...workers].map((child) => child.closed));
        return { kills, counts: seen };
      }
    }
    repeat();
    const open = openEvents();
    if (over(writer) && open === 0 && again.size === 0 && openJobs() === 0) break;
    if (open !== before) {
      moved = Date.now();
      before = open;
    } else if (Date.now() - moved > STUCK_MS) {
      log(`${open} events are not done and nothing moves: they are read as they are`);
      break;
    }
    await sleep(1000);
  }
  log('every event is done or given up');
  await Promise.all(workers.map((w) => stopProcess(w.proc)));

  const back = readBack(tenantIds, events);
  // What was read back is the plan: each event once, in its tenant.
  const numbers = new Set(
    back.events.map((e) =>
      tenantIds[plan.events[e.payload.n]?.tenant] === e.tenant ? e.payload.n : -1,
    ),
  );
  if (back.events.length !== events || numbers.size !== events || numbers.has(-1)) {
    throw new Error(
      `the database holds ${back.events.length} events, not the ${events} of the plan`,
    );
  }
  const twice = said(writer, 'KAD_TWICE');
  return {
    kills,
    events: back.events.length,
    counts: countsNow(back, false),
    deliveries: { again: ranAgain(againAll), twice: twice.events, together: twice.together },
  };
}

/** A planted run each; the result is the exit code. */
async function plantedRuns(names, { seed, events }) {
  const verdicts = [];
  for (const plant of names) {
    log(`planted fault ${plant}`);
    const verdict = plantReading({ plant, ...(await deliver({ seed, events, plant })) });
    verdicts.push(verdict);
    log(
      `${plant}: ${verdict.found ? 'found' : 'NOT found'} (${verdict.count} ${verdict.n}, ` +
        `${verdict.kills} kills that count)`,
    );
  }
  const missed = verdicts.filter((v) => !v.found);
  console.log(
    `planted faults: ${verdicts.length - missed.length} of ${verdicts.length} found; no reading recorded`,
  );
  return missed.length > 0;
}

async function kad20(args) {
  const seed = args.seed ?? Math.floor(Math.random() * 1_000_000);
  if (args.plant) {
    const names = args.plant === 'all' ? Object.keys(PLANTS) : [args.plant];
    return plantedRuns(names, { seed, events: args.events ?? PLANT_EVENTS });
  }
  const result = await deliver({ seed, events: args.events ?? EVENTS });
  const took = Math.round((Date.now() - started) / 1000);
  log(`counts ${JSON.stringify(result.counts)}, deliveries ${JSON.stringify(result.deliveries)}`);
  const reading = kad20Reading({ seed, ...result, extra: `; whole run ${took} s` });
  record('KAD20', { ...reading, target: TARGET });
  const met = reading.pass ? 'target met' : 'target missed';
  const v = reading.value;
  logRow(
    repoRoot,
    `| ${new Date().toISOString().slice(0, 10)} | ${stepTag(repoRoot)} | KAD20 | ` +
      `${COUNTS.map((name) => `${name} ${v[name]}`).join(', ')} of ${result.counts.expected} runs; ` +
      `${v.events} events, ${v.kills} kills, seed ${seed} | ${met}; ` +
      `node tools/kpi/ads-reach.mjs --only KAD20 (whole run ${took} s) |`,
  );
  console.log(`KAD20: ${reading.detail}; ${met}`);
  return !reading.pass;
}

/**
 * What `--only` takes: a function of the parsed arguments that says whether something was missed.
 * KAD21 (TADVS09B) gets its entry here, and its own arguments in `parseArgs`.
 */
const MEASUREMENTS = { KAD20: kad20 };

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`ads-reach: ${error.message}`);
    process.exit(2);
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.once(signal, () => {
      for (const proc of children) proc.kill('SIGKILL');
      process.exit(1);
    });
  }
  let missed;
  try {
    missed = await MEASUREMENTS[args.only](args);
  } catch (error) {
    console.error(
      `ads-reach: ${error instanceof Error ? error.message : error}; no reading recorded`,
    );
    await stopAll();
    process.exit(1);
  }
  await stopAll();
  log('done');
  process.exit(args.gate && missed ? 1 : 0);
}

if (isMain(import.meta.url)) await main();
