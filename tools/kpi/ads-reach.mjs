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
//
// KAD21, the events of 5,000 tenants and what a page pays for them (Q41.2033, Q41.2034):
//
//   node tools/kpi/ads-reach.mjs --only KAD21 --part events [--minutes <n>] [--seed <n>] [--gate]
//   node tools/kpi/ads-reach.mjs --only KAD21 --part cron [--minutes <n>] [--seed <n>]
//
//  events: 5,000 tenants on the CRM template, 1,500 of them with a workflow on an event, send 20
//     events each, spread evenly over `--minutes` (`MINUTES`; fewer is a harder load); every event of
//     a tenant with a workflow is one it waits for, so 30,000 runs. One worker takes them. The
//     tenants take turns, so an event finds its tenant fallen out of the index of 1,000. Hard
//     numbers: the five counts of KAD20 are 0 (a run is waited for at most 30 minutes after the last
//     event), the index has at most 1,000 tenants after every job, and no event makes the job read a
//     configuration twice. Time targets: the largest time from an event to its run, and the p95 of
//     `records.list` of a workspace with 1,000 records through the app, without the load and during
//     it. Those calls are made in `ROUNDS` rounds, without and during in turn: all but the last
//     during a short stretch of the same load, which comes on top of the 100,000 events; the last in
//     the middle of these, which nothing interrupts. The medians of the rounds are compared.
//  cron: no worker; `drainOnce` once a minute with the 12 seconds the cron route gives it, for 10
//     minutes of the same load: how many events a minute it carries. No target, no `--gate`.
//
// Both write their part of KAD21 into autobuild/kpi.json and keep the other parts. `--gate` exits 1
// when a hard number of the part is broken, never for a time target: that is written `met` or
// `MISSED` with its cause. KAD21 is a pass only with both halves there and no target missed.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { literal, psql } from '../db/lib.mjs';
import { DATABASE, jobsDbEnv, p95 } from './jobs.mjs';
import { logRow, stepTag } from './k3.mjs';
import { AUDIT_ALL, isMain, OUTBOX_ALL, readKpi, record, repoRoot, writeReading } from './lib.mjs';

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

// ---------------------------------------------------------------------------------------------
// KAD21: its load and its reading, pure functions.

export const LOAD_TENANTS = 5000;
/** Tenants with an event workflow: three in ten, so 1,500. */
const waits = (tenant) => tenant % 10 < 3;
export const LOAD_EVENTS_EACH = 20;
export const LOAD_EVENTS = LOAD_TENANTS * LOAD_EVENTS_EACH;
/**
 * What the spec asks for, and what is measured when `--minutes` says nothing else. 20 minutes were
 * tried first and missed both time targets (docs/KPI_LOG.md, 24 December 2026), so 60 it is.
 */
export const SPEC_MINUTES = 60;
export const MINUTES = SPEC_MINUTES;
/** The most tenants the trigger index may hold (Q41.2033): the tool's own copy of the number. */
export const INDEX_ENTRIES_MAX = 1000;
export const WAIT_MAX_MS = 5 * 60_000;
export const LIST_RATIO_MAX = 1.05;
export const ROUNDS = 5;
export const ROUNDS_MIN = 3;
export const CALLS = 300;
/** The writer may be this far behind its times; more, and the load was not the one asked for. */
export const LATE_MAX_MS = 10_000;
/** The cron alone: this many passes, one a minute, each with the time the cron route gives it. */
export const CRON_MINUTES = 10;
export const CRON_BUDGET_MS = 12_000;
export const NOT_MEASURED = 'not measured yet';
export const KAD21_TARGET =
  '5000 tenants, 1500 with an event workflow, 100000 events: no run missing or double, the index at ' +
  'most 1000 tenants, at most 1 configuration read per event; every run within 5 minutes; p95 of ' +
  'records.list at most 1.05 times; and the second half (the report, the meters)';

/**
 * The load of a seed, as `planOf`: tenants with one workflow or none, and `events` events. The
 * tenants take turns, each turn in an order of its own; a tenant with a workflow gets only events it
 * waits for.
 */
export function loadPlanOf({ seed, tenants = LOAD_TENANTS, events = LOAD_EVENTS }) {
  const list = Array.from({ length: tenants }, (_, tenant) => ({
    workflows: waits(tenant) ? [{ topic: TOPICS[Math.floor(tenant / 10) % TOPICS.length] }] : [],
  }));
  const d = draws(seed, 5);
  const out = [];
  while (out.length < events) {
    for (const tenant of d.shuffle(list.keys())) {
      if (out.length === events) break;
      const n = out.length;
      const topic = list[tenant].workflows[0]?.topic ?? d.pick(TOPICS);
      const payload = { n };
      for (const [, member] of INPUTS[topic]) {
        const values = valuesOf(member, tenant);
        payload[member] = values ? d.pick(values) : `t${tenant}-${member}-${n}`;
      }
      out.push({ tenant, topic, payload });
    }
  }
  return { tenants: list, events: out };
}

/**
 * How long each run was waited for, in ms, for the events `counted` takes: from the start of the
 * change that wrote the event (a little before its commit) to the start of the change that wrote the
 * run; and the same to the start of the run's first step. A run that is not there has no time here:
 * `countsOf` counts it.
 */
export function waitsOf({ events, runs }, counted = () => true) {
  const at = new Map(events.filter(counted).map((e) => [`evt:${e.id}`, e.at]));
  const mine = runs.filter((run) => at.has(run.key));
  return {
    runs: mine.map((run) => run.at - at.get(run.key)),
    steps: mine.filter((run) => run.stepAt).map((run) => run.stepAt - at.get(run.key)),
  };
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(half)] : (sorted[half - 1] + sorted[half]) / 2;
};
const round = (n, digits = 2) => Number(n.toFixed(digits));
const secondsOf = (ms) => round(ms / 1000);
const largest = (values) => values.reduce((a, b) => Math.max(a, b), 0);

/** A time target: `met`, or `MISSED` with its cause. */
const verdictOf = (met, target, value, cause) => ({
  target,
  ...value,
  verdict: met ? 'met' : 'MISSED',
  ...(met ? {} : { cause }),
});

/**
 * The first half of KAD21. `facts.counts` as `countsOf` gives them; `waits` as `waitsOf`; `rounds`: `{
 * before, during, busyBefore, busyDuring }` (the times of `records.list` in ms and the share of the
 * machine that was busy, in per cent); `worker`: `{ eventJobs, indexMax, reads, readsMax, rssMb }`,
 * the jobs that ended per second while the events came, of queue `automation` (`perSecond`) and of all
 * queues (`allPerSecond`), and the share of one core it used (`core`).
 * `correct` is what `--gate` asks; a time target never changes it. Throws when the measurement is
 * too small to judge or its load was not the one asked for.
 */
export function eventsReading(facts) {
  const { seed, minutes, events, sent, undone, counts, waits: times, rounds, worker } = facts;
  const refuse = (why) => {
    throw new Error(`KAD21 events is no measurement: ${why}`);
  };
  if (events < LOAD_EVENTS) refuse(`${events} events, fewer than ${LOAD_EVENTS}`);
  if (facts.tenants < LOAD_TENANTS) refuse(`events of ${facts.tenants} tenants`);
  if (facts.lateMs > LATE_MAX_MS) refuse(`the events were up to ${facts.lateMs} ms late`);
  if (rounds.length < ROUNDS_MIN) refuse(`${rounds.length} rounds, fewer than ${ROUNDS_MIN}`);
  for (const r of rounds) {
    const calls = Math.min(r.before.length, r.during.length);
    if (calls < CALLS) refuse(`a round with ${calls} calls, fewer than ${CALLS}`);
  }
  const seen = COUNTS.some((name) => counts[name] > 0);
  // An event that is not done and misses no run is one of a tenant without a workflow.
  if (undone > 0 && !seen) refuse(`${undone} events were never done`);
  if (worker.eventJobs < sent - undone) {
    refuse(`the worker says ${worker.eventJobs} event jobs for ${sent - undone} events`);
  }
  if (worker.indexMax < INDEX_ENTRIES_MAX) refuse(`the index held ${worker.indexMax} at most`);
  if (worker.reads < facts.tenants) refuse(`only ${worker.reads} configuration reads were seen`);
  if (!(counts.expected > 0) || (times.runs.length === 0 && counts.missing === 0)) {
    refuse('no event was to start a run');
  }

  const five = Object.fromEntries(COUNTS.map((name) => [name, counts[name]]));
  const correct = !seen && worker.indexMax <= INDEX_ENTRIES_MAX && worker.readsMax <= 1;
  const jobsNeeded = round(facts.needPerSecond, 1);
  const largestWait = largest(times.runs);
  const wait = verdictOf(
    largestWait <= WAIT_MAX_MS && counts.missing === 0,
    'every run within 300 s of its event',
    { p95S: secondsOf(p95(times.runs) ?? 0), largestS: secondsOf(largestWait) },
    counts.missing > 0
      ? `${counts.missing} runs never came`
      : `one worker ended ${worker.perSecond} jobs of queue automation a second while the events ` +
          `came, and they ask for ${jobsNeeded}; it used ${worker.core} of one core, the machine was ` +
          `${rounds.at(-1).busyDuring} % busy`,
  );
  const p95s = (side) => rounds.map((r) => p95(r[side]));
  const before = median(p95s('before'));
  const during = median(p95s('during'));
  const ratio = round(during / before, 3);
  const mean = (side) => Math.round(rounds.reduce((n, r) => n + r[side], 0) / rounds.length);
  const list = verdictOf(
    during <= LIST_RATIO_MAX * before,
    'p95 of records.list at most 1.05 times the p95 without the load',
    {
      ratio,
      beforeMs: round(before),
      duringMs: round(during),
      p95sBefore: p95s('before'),
      p95sDuring: p95s('during'),
    },
    `the list, the worker, the writer of the events and the database share one machine of ` +
      `${facts.cores} cores, ${mean('busyDuring')} % busy during the load and ` +
      `${mean('busyBefore')} % without it; the call itself sends no statement more with the ` +
      `workflows on (packages/server/test/advertising/reach/statements.test.ts)`,
  );
  return {
    correct,
    value: {
      seed,
      tenants: facts.tenants,
      withWorkflow: facts.waiting,
      events,
      minutes,
      runs: counts.expected,
      ...five,
      indexEntries: worker.indexMax,
      configReadsPerEvent: worker.readsMax,
      automationJobsPerSecond: worker.perSecond,
      allJobsPerSecond: worker.allPerSecond,
      workerRssMb: worker.rssMb,
      correct,
      targets: { wait, list },
    },
    detail:
      `${events} events of ${facts.tenants} tenants, ${facts.waiting} with an event workflow, in ` +
      `${minutes} minutes${minutes === SPEC_MINUTES ? '' : ` instead of ${SPEC_MINUTES}`} and ` +
      `${sent - events} more in the rounds before (seed ${seed}); ${counts.expected} runs expected: ` +
      `${COUNTS.map((name) => `${name} ${counts[name]}`).join(', ')}; the index held at most ` +
      `${worker.indexMax} tenants, an event read a configuration at most ${worker.readsMax} times ` +
      `(${worker.reads} reads in all); from an event to its run p95 ${wait.p95S} s, largest ` +
      `${wait.largestS} s (${wait.verdict}), to its first step largest ` +
      `${secondsOf(largest(times.steps))} s; p95 of records.list ${list.beforeMs} ms without and ` +
      `${list.duringMs} ms during the load, medians of ${rounds.length} rounds of ${CALLS} calls ` +
      `each, ${ratio} times (${list.verdict}); everything on one machine of ${facts.cores} cores, ` +
      `one worker, which takes 4 jobs of queue automation at once and ended ${worker.perSecond} of ` +
      `them a second while the events came (${jobsNeeded} asked for; ${worker.allPerSecond} jobs a ` +
      `second with the other queues), at most ${worker.rssMb} MB of memory`,
  };
}

/** The reading of the cron alone: what `passes` passes of `drainOnce` carried, without a target. */
export function cronReading({ seed, minutes, sent, done, passes }) {
  if (passes.length < CRON_MINUTES) {
    throw new Error(`KAD21 cron is no measurement: ${passes.length} passes`);
  }
  // A pass a live worker kept away carried nothing and says nothing of the cron.
  if (passes.some((p) => !p.ran))
    throw new Error('KAD21 cron is no measurement: a pass did not run');
  const perMinute = Math.round(done / passes.length);
  const jobs = passes.map((p) => p.jobs);
  const value = {
    seed,
    passes: passes.length,
    sentPerMinute: Math.round(sent / passes.length),
    eventsPerMinute: perMinute,
    jobsPerPass: jobs,
    failed: passes.reduce((n, p) => n + p.failed, 0),
  };
  const detail =
    `the cron alone, without a worker: ${passes.length} passes of drainOnce, one a minute with 12 s, ` +
    `carried ${done} of ${sent} events, ${perMinute} a minute of the ${value.sentPerMinute} that ` +
    `came (the load of ${minutes} minutes); ${Math.min(...jobs)} to ${Math.max(...jobs)} jobs a pass`;
  return { value, detail };
}

/**
 * KAD21 as autobuild/kpi.json holds it: `value.events`, `value.rest` (the second half) and
 * `value.cron`, each `NOT_MEASURED` until it is there. `parts` are the new ones, `{ value, detail }`;
 * the others are kept from `old`, the entry so far. A pass needs both halves, both correct, and no
 * target missed; the cron has no target.
 */
export function kad21Entry(old, parts) {
  const value = { events: NOT_MEASURED, rest: NOT_MEASURED, cron: NOT_MEASURED, ...old?.value };
  for (const [name, part] of Object.entries(parts)) {
    value[name] = { ...part.value, detail: part.detail };
  }
  const halves = [value.events, value.rest];
  const targets = halves.flatMap((half) => Object.entries(half?.targets ?? {}));
  const missed = targets.filter(([, t]) => t.verdict !== 'met').map(([name]) => name);
  const pass = halves.every((half) => half?.correct === true) && missed.length === 0;
  const say = (name) => value[name]?.detail ?? NOT_MEASURED;
  const detail =
    `targets missed: ${missed.join(', ') || 'none'}; events: ${say('events')}; ` +
    `rest: ${say('rest')}; cron: ${say('cron')}`;
  return { value, target: KAD21_TARGET, pass, detail };
}

/** The arguments; throws on one it does not know. */
export function parseArgs(argv) {
  const out = {
    only: null,
    events: null,
    seed: null,
    plant: null,
    part: null,
    minutes: null,
    gate: false,
  };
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
    else if (arg === '--part') out.part = argv[++i];
    else if (arg === '--minutes') out.minutes = number(arg, argv[++i], 1);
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
  if (out.only !== 'KAD21') {
    if (out.part !== null || out.minutes !== null) {
      throw new Error('--part and --minutes belong to KAD21');
    }
    return out;
  }
  if (out.plant !== null) throw new Error('--plant belongs to KAD20');
  if (!Object.hasOwn(PARTS, out.part ?? '')) {
    throw new Error(`KAD21 takes --part with one of: ${Object.keys(PARTS).join(', ')}`);
  }
  if (out.gate && out.part === 'cron') throw new Error('the cron alone has no target and no gate');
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

/** What the API needs besides its databases: the test environment, with an inbox of its own. */
function apiEnv() {
  const test = parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8'));
  // The product's transaction limit, not the one of the tests.
  delete test.TENANT_TX_LIMIT_MS;
  const dir = join('.tmp', 'kpi-ads-reach');
  return { ...test, FAKE_INBOX_DIR: join(dir, 'inbox'), FAKE_EGRESS_DIR: join(dir, 'egress') };
}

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
        ...(mode === 'pages' ? apiEnv() : {}),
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
async function startWorker(config, mode = 'worker') {
  const child = spawnChild(mode, config);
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
  // `psql` of tools/db/lib.mjs hands over at most 1 MB: about 400 events with what they started.
  const size = Math.max(1, Math.floor((400 * tenantIds.length) / n));
  const all = { events: [], runs: [], audits: [] };
  const list = (text) => `(select coalesce(json_agg(x), '[]') from (${text}) x)`;
  const ms = (time) => `round(extract(epoch from ${time}) * 1000)::bigint`;
  for (let i = 0; i < tenantIds.length; i += size) {
    const here = `tenant_id in (${listOf(tenantIds.slice(i, i + size))})`;
    const part = JSON.parse(
      sql(`select json_build_object(
        'events', ${list(`select id, tenant_id as tenant, topic, payload,
              ${ms('created_at')} as at, processed_at is not null as processed
            from ${OUTBOX_ALL} o where ${OURS} and ${here}`)},
        'runs', ${list(`select id, tenant_id as tenant, workflow_id as "workflowId",
              trigger_key as key, input, ${ms('started_at')} as at,
              (select ${ms('min(s.started_at)')} from tenant.workflow_step_runs s
                where s.tenant_id = r.tenant_id and s.run_id = r.id) as "stepAt"
            from tenant.workflow_runs r where ${here}`)},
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
  checkSent(back, plan, tenantIds);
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

// ---------------------------------------------------------------------------------------------
// The run of KAD21.

/** The time between the starts of two list calls, and how long a load runs before the first. */
const CALL_GAP_MS = 100;
const WARM_MS = 10_000;
/** How long after a load the machine is left alone before the calls without one. */
const SETTLE_MS = 5000;
/** How long a run is waited for after the last event. */
const RUNS_WAIT_MS = 30 * 60_000;

/** Work that is due now, of any kind: our events, pointers, and queue jobs that wait or run. */
const dueWork = () =>
  openEvents() +
  count(
    `select (select count(*) from jobs.due where run_at <= now()) + (select count(*) from pgboss.job
      where state in ('created', 'retry', 'active') and start_after <= now())`,
  );

/** Waits until nothing is due; how long that took, or null when it was not over after `ms`. */
async function drained(ms, what) {
  const from = Date.now();
  let said = from;
  for (;;) {
    const left = dueWork();
    if (left === 0) return Date.now() - from;
    if (Date.now() - from > ms) return null;
    if (Date.now() - said > 60_000) {
      said = Date.now();
      log(`${what}: ${left} left`);
    }
    await sleep(2000);
  }
}

/** Runs `work` and says, in per cent, how busy the machine was meanwhile. */
async function withBusy(work) {
  const now = () => {
    const times = cpus().map((c) => c.times);
    const all = times.reduce((n, t) => n + t.user + t.nice + t.sys + t.irq + t.idle, 0);
    return { all, idle: times.reduce((n, t) => n + t.idle, 0) };
  };
  const from = now();
  const result = await work();
  const to = now();
  const busy = 1 - (to.idle - from.idle) / Math.max(1, to.all - from.all);
  return { result, busy: Math.round(100 * busy) };
}

const saidAll = (child, word) =>
  child.lines
    .filter((l) => l.startsWith(`${word} `))
    .map((l) => JSON.parse(l.slice(word.length + 1)));

/** Sends a child a line and waits for its next answer after `word`. */
async function ask(child, line, word, ms) {
  const before = saidAll(child, word).length;
  child.proc.stdin.write(`${JSON.stringify(line)}\n`);
  const answered = () => over(child) || saidAll(child, word).length > before;
  if (!(await until(answered, ms, 20)) || saidAll(child, word).length <= before) {
    throw new Error(`the process that says ${word} gave no answer`);
  }
  return saidAll(child, word)[before];
}

/** A new database with the tenants of the plan and nothing left to do for them. */
async function seedLoad(config) {
  await buildDatabase();
  const seeded = await answerOf('seed21', config, 'KAD_SEEDED');
  if (seeded?.length !== config.tenants) throw new Error(`seeded ${seeded?.length} tenants`);
  log(`${seeded.length} tenants, ${seeded.flatMap((t) => t.workflows).length} workflows`);
  return {
    tenantIds: seeded.map((t) => t.tenantId),
    workflows: new Map(seeded.map((t) => [t.tenantId, t.workflows])),
  };
}

/**
 * What the seeding left to do is done by workers of its own, which then stop: the measured worker
 * starts with an empty index and nothing in memory. The planner gets its figures.
 */
async function settleSeed() {
  const helpers = await Promise.all([1, 2, 3].map(() => startWorker({}, 'meter')));
  const took = await drained(RUNS_WAIT_MS, 'the work the seeding left');
  if (took === null) throw new Error('the work the seeding left was not done');
  await Promise.all(helpers.map((h) => stopProcess(h.proc)));
  sql('vacuum analyze');
  await sleep(SETTLE_MS);
  log('seeded, and nothing left to do');
}

/** What was read back is the plan: each event sent once, in its tenant. */
function checkSent(back, plan, tenantIds) {
  const numbers = new Set(
    back.events.map((e) =>
      tenantIds[plan.events[e.payload.n]?.tenant] === e.tenant ? e.payload.n : -1,
    ),
  );
  const all = plan.events.length;
  if (back.events.length !== all || numbers.size !== all || numbers.has(-1)) {
    throw new Error(`the database holds ${back.events.length} events, not the ${all} of the plan`);
  }
}

async function eventsPart(args) {
  const seed = args.seed ?? Math.floor(Math.random() * 1_000_000);
  const events = args.events ?? LOAD_EVENTS;
  const minutes = args.minutes ?? MINUTES;
  // A trial has fewer tenants and calls; it is refused as a measurement.
  const trial = events < LOAD_EVENTS;
  const tenants = trial ? Math.max(10, Math.ceil(events / LOAD_EVENTS_EACH)) : LOAD_TENANTS;
  const calls = trial ? 60 : CALLS;
  const perMs = events / (minutes * 60_000);
  const blockMs = WARM_MS + calls * CALL_GAP_MS + 5000;
  const block = Math.ceil(perMs * blockMs);
  const config = { seed, tenants, events: events + (ROUNDS - 1) * block };
  const plan = loadPlanOf(config);
  const { tenantIds, workflows } = await seedLoad(config);

  const pages = spawnChild('pages');
  if (!(await until(() => over(pages) || said(pages, 'KAD_PAGES'), 300_000)) || over(pages)) {
    throw new Error('the workspace whose list is timed was not made');
  }
  await settleSeed();
  const worker = await startWorker({}, 'meter');
  const writer = spawnChild('load', config);
  const list = () =>
    withBusy(() =>
      ask(pages, { calls, gapMs: CALL_GAP_MS }, 'KAD_CALLS', calls * CALL_GAP_MS + 120_000),
    );
  /** Sends the events from `from` to before `to`; `during` runs beside it and must end before. */
  const sendWhile = async (from, to, ms, during) => {
    let sent = false;
    const sending = ask(writer, { from, to, seconds: ms / 1000 }, 'KAD_SENT', ms + 600_000).then(
      (answer) => {
        sent = true;
        return answer;
      },
    );
    // A failure is seen where `sending` is awaited, not as a stray one before.
    sending.catch(() => {});
    const result = await during();
    if (sent) throw new Error('the load ended before the list calls beside it');
    return { result, sent: await sending };
  };

  const rounds = [];
  let lateMs = 0;
  let main;
  for (let r = 0; r < ROUNDS; r++) {
    const before = await list();
    const last = r === ROUNDS - 1;
    const from = last ? 0 : events + r * block;
    const ms = last ? minutes * 60_000 : blockMs;
    const meterBefore = last ? await freshMeter(worker) : null;
    const { result: during, sent } = await sendWhile(
      from,
      last ? events : from + block,
      ms,
      async () => {
        const middle = last ? Math.max(WARM_MS, (ms - calls * CALL_GAP_MS) / 2) : WARM_MS;
        await watched(worker, middle);
        return list();
      },
    );
    lateMs = Math.max(lateMs, sent.lateMs);
    if (last) main = { from: meterBefore, to: await freshMeter(worker) };
    rounds.push({
      before: before.result,
      during: during.result,
      busyBefore: before.busy,
      busyDuring: during.busy,
    });
    log(
      `round ${r + 1} of ${ROUNDS}: p95 of records.list ${p95(before.result)} ms without and ` +
        `${p95(during.result)} ms during the load; machine ${before.busy} % and ${during.busy} % busy`,
    );
    const took = await drained(RUNS_WAIT_MS, 'what the load left');
    if (took === null) {
      if (!last) throw new Error('the load of a round was not done after 30 minutes');
      log('some events are not done 30 minutes after the last one: they are read as they are');
    } else if (last) log(`everything done ${Math.round(took / 1000)} s after the last event`);
    await sleep(SETTLE_MS);
  }
  const end = await freshMeter(worker);
  if ([worker, writer, pages].some(over)) throw new Error('a process ended by itself');
  await stopAll();

  const back = readBack(tenantIds, plan.events.length);
  checkSent(back, plan, tenantIds);
  const counts = countsOf({ ...back, workflows });
  const undone = back.events.filter((e) => !e.processed).length;
  const seconds = (main.to.at - main.from.at) / 1000;
  const ended = endedBetween(main.from.at, main.to.at);
  const runsOfMain = plan.events
    .slice(0, events)
    .filter((e) => plan.tenants[e.tenant].workflows.length > 0).length;
  const facts = {
    seed,
    minutes,
    tenants,
    waiting: plan.tenants.filter((t) => t.workflows.length > 0).length,
    events,
    sent: plan.events.length,
    undone,
    lateMs,
    counts,
    waits: waitsOf(back, (e) => e.payload.n < events),
    rounds,
    // An event is one job, a run a second one: its step.
    needPerSecond: (events + runsOfMain) / (minutes * 60),
    cores: cpus().length,
    worker: {
      ...end,
      perSecond: round(ended.automation / seconds, 1),
      allPerSecond: round(ended.all / seconds, 1),
      core: round((main.to.cpuMs - main.from.cpuMs) / 1000 / seconds),
      rssMb: largest(saidAll(worker, 'KAD_METER').map((m) => m.rssMb)),
    },
  };
  log(
    `counts ${JSON.stringify(counts)}, ${undone} events not done; worker ${JSON.stringify(facts.worker)}`,
  );
  log(
    `p95 ${p95(facts.waits.runs)} ms and largest ${largest(facts.waits.runs)} ms from event to run`,
  );
  const reading = eventsReading(facts);
  const { targets } = reading.value;
  recordPart(
    'events',
    reading,
    `${COUNTS.map((name) => `${name} ${counts[name]}`).join(', ')} of ${counts.expected} runs; index ` +
      `${end.indexMax} tenants, ${end.readsMax} configuration read per event; event to run p95 ` +
      `${targets.wait.p95S} s, largest ${targets.wait.largestS} s: ${targets.wait.verdict}; ` +
      `records.list p95 ${targets.list.ratio} times (${targets.list.beforeMs} to ` +
      `${targets.list.duringMs} ms): ${targets.list.verdict}; ${facts.worker.perSecond} automation jobs a second`,
    `${reading.correct ? 'hard numbers met' : 'hard numbers BROKEN'}; ` +
      `${Object.values(targets).some((t) => t.verdict !== 'met') ? 'a time target MISSED' : 'time targets met'}` +
      `; events of ${minutes} minutes, seed ${seed}; second half ${NOT_MEASURED}`,
  );
  return !reading.correct;
}

/** The queue jobs that ended between two times: of queue `automation`, and of every queue. */
function endedBetween(from, to) {
  const [automation, all] = sql(
    `select count(*) filter (where name = 'automation'), count(*) from pgboss.job
      where state = 'completed' and completed_on >= to_timestamp(${from} / 1000.0)
        and completed_on < to_timestamp(${to} / 1000.0)`,
  )
    .split('|')
    .map(Number);
  return { automation, all };
}

/** What the worker says next: a line that begins after now. */
async function freshMeter(worker) {
  const from = Date.now();
  const next = () => over(worker) || saidAll(worker, 'KAD_METER').find((m) => m.at >= from);
  const line = await until(next, 30_000, 100);
  if (!line || line === true) throw new Error('the worker says nothing any more');
  return line;
}

/** Waits `ms`; every minute says what the worker did. */
async function watched(worker, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const left = end - Date.now();
    if (left <= 0) return;
    await sleep(Math.min(left, 60_000));
    if (ms > 60_000) {
      const { eventJobs, stepJobs, jobs, failed, indexMax, readsMax, rssMb } =
        await freshMeter(worker);
      log(
        `${eventJobs} event jobs, ${stepJobs} steps, ${jobs} jobs in all, ${failed} failed; index ` +
          `${indexMax}, reads per event ${readsMax}, ${rssMb} MB`,
      );
    }
  }
}

async function cronPart(args) {
  const seed = args.seed ?? Math.floor(Math.random() * 1_000_000);
  const minutes = args.minutes ?? MINUTES;
  const perMinute = Math.round((args.events ?? LOAD_EVENTS) / minutes);
  const tenants = args.events
    ? Math.max(10, Math.ceil(args.events / LOAD_EVENTS_EACH))
    : LOAD_TENANTS;
  const config = { seed, tenants, events: perMinute * CRON_MINUTES };
  await seedLoad(config);
  await settleSeed();
  // The last heartbeat of a worker keeps the drain away for 30 seconds.
  await sleep(35_000);

  const cron = spawnChild('cron');
  const writer = spawnChild('load', config);
  const from = Date.now();
  const sending = ask(
    writer,
    { from: 0, to: config.events, seconds: CRON_MINUTES * 60 },
    'KAD_SENT',
    CRON_MINUTES * 60_000 + 60_000,
  );
  sending.catch(() => {});
  const passes = [];
  for (let minute = 1; minute <= CRON_MINUTES; minute++) {
    await sleep(from + minute * 60_000 - Date.now());
    passes.push(await ask(cron, { budgetMs: CRON_BUDGET_MS }, 'KAD_DRAIN', 60_000));
    log(`pass ${minute} of ${CRON_MINUTES}: ${JSON.stringify(passes.at(-1))}`);
  }
  await sending;
  const done = config.events - openEvents();
  await stopAll();
  const reading = cronReading({ seed, minutes, sent: config.events, done, passes });
  if (args.events) throw new Error(`a trial: ${reading.detail}`);
  recordPart(
    'cron',
    reading,
    `the cron alone carries ${reading.value.eventsPerMinute} events a minute of the ` +
      `${reading.value.sentPerMinute} that came`,
    `no target; ${CRON_MINUTES} passes, seed ${seed}`,
  );
  return false;
}

/** Writes a part of KAD21 into autobuild/kpi.json and its row into docs/KPI_LOG.md. */
function recordPart(part, reading, text, note) {
  const entry = kad21Entry(readKpi().KAD21, { [part]: reading });
  writeReading('KAD21', entry);
  logRow(
    repoRoot,
    `| ${new Date().toISOString().slice(0, 10)} | ${stepTag(repoRoot)} | KAD21 ${part} | ${text} | ` +
      `${note}; node tools/kpi/ads-reach.mjs --only KAD21 --part ${part} |`,
  );
  console.log(`KAD21 ${part}: ${reading.detail}`);
  console.log(`KAD21 as a whole: ${entry.pass ? 'pass' : 'no pass'}`);
}

/** What `--part` takes, as `MEASUREMENTS`; `rest` is the second half (TADVS09C). */
const PARTS = { events: eventsPart, cron: cronPart };

/** What `--only` takes: a function of the parsed arguments that says whether something was missed. */
const MEASUREMENTS = { KAD20: kad20, KAD21: (args) => PARTS[args.part](args) };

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
