// `pnpm kpi:meter [--gate] [--seed <n>] [--fault design-order|late-limits|no-notes]`: KM1 of track T06D (autobuild/SPEC.md
// "KPIs of this track"), recorded as KM1-T06D: what Stripe adds up for each tenant is its use beyond
// the allowance, although the processes that report it are killed. Measured against the product's
// report job on its own database, with real processes and the stand-in for Stripe. Built on the
// pattern of `pnpm kpi:billing`.
//
//  1. Database `erp_meter_kpi` is dropped, created and migrated; the stand-in runs in this process
//     on a free port. Every child is `node --import tsx tools/kpi/meter-worker.ts <mode>`.
//  2. Tenants (`KINDS`), all paying at the stand-in: 80 over their allowance, 10 more that also have
//     open use of the previous month, and 10 whose overage is switched on just before the first run:
//     their use until then is free. The others' previous month was billable to its end. The controls, whose use is beyond an
//     allowance as well: 10 without `ai.overage`, 5 `restricted`.
//  3. 20 runs, an hour of the job's clock apart. A run is one child that calls the job as cron does
//     until no pass is open (`billing.meter.after` empty). Before each of the first `GROWTH_RUNS` the
//     use of every tenant grows by a random amount; the last three runs follow the last growth and
//     are clean. In 5 runs the child kills itself with SIGKILL at a point and tenant of `CRASHES`,
//     which is checked from outside (its signal, the database, the stand-in's events). After two of
//     them the pending totals are made 25 hours old and the stand-in forgets the identifiers. 3
//     runs are two processes at once (`DOUBLES`), two of them directly after a crash. Before the runs
//     of `CHANGES` some tenants get a raised and some a lowered allowance, some raised ones a lower
//     one again, and some lowered ones the allowance back they began with: a job that kept use exempt
//     after that would give it away. One of these runs goes on with the pass of a killed one 10 minutes
//     later: the changed tenants are those that pass had not reached, so use inside a raised allowance
//     would be billed by a job that reckons by the old one. Before the runs of `BETWEEN` the limits of
//     some tenants change twice with use before, between and after the changes and no run between: raised
//     and lowered again, or overage switched off and on; others are without overage for that one run.
//     Only a job that notes the use at the moment of each change can tell which use was which.
//  4. The reading `{ off, twice, stray }` from the stand-in's events:
//       off    tenants over their allowance with another sum, or another `reported`, than their use
//              beyond the allowance, in either month; also a control whose `reported` is not what
//              Stripe holds, or any tenant with a total still pending
//       twice  units counted twice: a sum above the use after any run, or two events of one range
//       stray  units at a control, or at another customer than that of the tenant in the identifier
//     What is expected is reckoned here, from the use and the changes this tool chose and their order
//     (`setAllowance`): the most that was owed at any run that reached the tenant (`reaches`),
//     because what was reported before a raise stays. The job's rows are read only for `reported`,
//     which is compared, and to check where a kill landed.
//
// The random numbers come from one seed, which is printed; `--seed` runs with a given one (the ids
// differ all the same). `--fault design-order` gives the job a platform that stores after sending, as
// docs/design/part-06.md 4.4 has it; `--fault late-limits` stores each changed allowance only after the
// run it belongs to, as if the job judged by the one before; `--fault no-notes` switches off the triggers
// that note the use when the limits change, so that only the job's hourly look does. All show that the
// measurement can fail and record nothing.
// Writes KM1-T06D into autobuild/kpi.json and a row into docs/KPI_LOG.md (step from KM_STEP, default
// T06DS03). Exits 0 once measured; with `--gate`, or a fault, 1 on a miss. Exits 1 without a reading
// when the run was too small (tenants, runs, growth, landed kills) or broke. Removes its database
// and processes at the end, also on SIGINT and SIGTERM.
import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { literal, psql } from '../db/lib.mjs';
import { startStripeMock } from '../stripe-mock/server.mjs';
import { DATABASE as BILLING_DATABASE, billingDbEnv } from './billing.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const DATABASE = 'erp_meter_kpi';
export const ID = 'KM1-T06D';
/** How many tenants of each kind. */
export const KINDS = { over: 80, previous: 10, first: 10, plain: 10, restricted: 5 };
/** The tenants that are billed beyond their allowance. */
export const OVER = KINDS.over + KINDS.previous + KINDS.first;
export const RUNS = 20;
/** The use grows before each of these; the runs after the last growth, itself included, are clean. */
export const GROWTH_RUNS = 18;
export const CLEAN_RUNS = 3;
export const PAGE = 30;
/** The runs that crash: where, and whether a day passes before the next run. */
export const CRASHES = {
  1: { point: 'send', aged: true },
  4: { point: 'claim', aged: true },
  7: { point: 'store', aged: false },
  10: { point: 'middle', aged: false },
  13: { point: 'between', aged: false },
};
/** The runs of two processes at once. */
export const DOUBLES = [5, 8, 16];
export const AGED = 2;
/**
 * The runs before which `raised` and `lowered` tenants get another allowance, `again`
 * of those raised before a lower one, and `back` of those lowered before the one they began with.
 * With `midPass` the run
 * before was killed, this one goes on with its pass within the hour, and the tenants are taken from
 * those that pass had not reached.
 */
export const CHANGES = {
  3: { raised: 15, lowered: 10, again: 0, back: 0, midPass: false },
  9: { raised: 0, lowered: 0, again: 0, back: 5, midPass: false },
  14: { raised: 10, lowered: 10, again: 5, back: 0, midPass: true },
};
/**
 * The runs before which the limits of that many tenants change without a run between the changes:
 * `lifted` get a larger allowance, use it and get the one before again; `paused` have their overage
 * switched off, use on and get it back; `off` have it switched off and get it back after that run.
 * They come after the last of `CRASHES`, so that the kills land with `--fault no-notes` too.
 */
export const BETWEEN = {
  15: { lifted: 5, paused: 5, off: 5 },
  17: { lifted: 5, paused: 5, off: 5 },
};
/** How long after a killed run its pass is gone on with, at a change in the middle of it. */
const MID_PASS_MS = 600_000;
export const FAULTS = ['design-order', 'late-limits', 'no-notes'];
export const TARGET =
  '100 tenants over their allowance, 45 of them with a changed one, 10 newly billed, 30 changes and back around use between two runs or over one, 20 runs, 5 kills: 0 tenants with another sum, 0 units twice, 0 units at a control or a foreign customer';

const WORKER_FILE = join(repoRoot, 'tools', 'kpi', 'meter-worker.ts');
/** The tables whose triggers note the use when the limits change (migration 0670). */
const METER_TRIGGERS = [
  'platform.tenants',
  'platform.plans',
  'platform.tenant_overrides',
  'platform.tenant_billing',
  'auth.subscription',
];
const HOUR = 3_600_000;
const POINTS = Object.values(CRASHES).map((c) => c.point);
/** A child that takes longer hangs. */
const CHILD_MS = 120_000;

// ---------------------------------------------------------------------------------------------
// The judge (pure).

const isOver = (tenant) =>
  tenant.kind === 'over' || tenant.kind === 'previous' || tenant.kind === 'first';

/**
 * What a tenant owes for the running month at `use`: what it owed when its allowance was last lowered
 * (`owed`), and every unit from `from` on, which is where its allowance is used up.
 */
export function owedAt(t, use) {
  return (t.owed ?? 0) + Math.max(0, Math.min(use, t.offAt ?? use) - (t.from ?? t.allowance));
}

/** Overage is switched off at `use`: what is used from now on is free. */
export function switchOff(t, use) {
  t.offAt = use;
}

/** It is on again at `use`: what was used meanwhile takes nothing of the allowance. */
export function switchOn(t, use) {
  const meanwhile = use - t.offAt;
  t.free = (t.free ?? 0) + meanwhile;
  t.from = (t.from ?? t.allowance) + meanwhile;
  t.offAt = undefined;
}

/** The overage of a tenant is noted first at `use`: that use is free, the allowance begins with it. */
export function beginsAt(t, use) {
  t.free = use;
  t.from = use + t.allowance;
}

/**
 * The tenant gets the allowance `next` at `use`. Every unit used so far stays what it was when it was
 * used: free (before the overage was first noted), inside the allowance of its time, or owed. A lower
 * allowance never makes use owed that was inside the old one; a higher one takes of what is owed
 * while it has room, and the use inside the old one fills it first, so lowering and raising again
 * gives nothing away.
 */
export function setAllowance(t, use, next) {
  const owed = owedAt(t, use);
  const inside = use - (t.free ?? 0) - owed;
  const taken = Math.max(0, Math.min(owed, next - inside));
  t.owed = owed - taken;
  t.from = use + Math.max(0, next - inside - taken);
  t.current = next;
}

/**
 * What Stripe should hold for the tenant and month: the most it owed at a run that reached it
 * (`tenant.seen`); without one, the use beyond the allowance it began with.
 */
export function expectedOf(tenant, month) {
  if (!isOver(tenant)) return 0;
  const seen = tenant.seen?.[month] ?? [(tenant.use[month] ?? 0) - tenant.allowance];
  return Math.max(0, ...seen);
}

/**
 * Whether a run reaches the running month of a tenant: `kill` is where it is killed, `before` where
 * the run before was, whose pass this one goes on with (both optional). The tenant whose previous
 * month's event is under way ("send") is not at its running month yet.
 */
export function reaches(tenantId, kill, before) {
  if (before && tenantId <= before.tenantId) {
    const done = before.point === 'middle' || before.point === 'between';
    if (done || tenantId < before.tenantId) return false;
  }
  if (!kill || tenantId < kill.tenantId) return true;
  return tenantId === kill.tenantId && kill.point !== 'send';
}

/** Notes what these tenants owe as a run reaches them. */
export function seenBy(tenants, month) {
  for (const t of tenants) {
    t.seen ??= {};
    t.seen[month] ??= [];
    t.seen[month].push(owedAt(t, t.use[month]));
  }
}

/** The ids of the tenants a new pass has something to report for, in its order. */
export function dueIds(tenants, month) {
  return tenants
    .filter((t) => isOver(t) && owedAt(t, t.use[month]) > Math.max(0, ...(t.seen?.[month] ?? [])))
    .map((t) => t.tenantId)
    .sort();
}

/**
 * Gives `raised` of the tenants over their allowance one that holds all their use, `lowered` ones a
 * smaller one, `again` of those raised before one that is smaller than the first, and `back` of those
 * lowered before the one they began with; only tenants above `after`. `t.changes` lists what a tenant
 * got.
 */
export function changeAllowances(
  tenants,
  month,
  { raised, lowered, again, back = 0 },
  random,
  after = '',
) {
  const take = (n, change, fits, allowanceOf) => {
    let left = tenants.filter((t) => isOver(t) && t.tenantId > after && fits(t));
    for (let i = 0; i < n; i++) {
      if (left.length === 0) throw new Error(`no tenant left whose allowance can be ${change}`);
      const t = left[random(0, left.length - 1)];
      setAllowance(t, t.use[month], allowanceOf(t));
      t.changes = [...(t.changes ?? []), change];
      left = left.filter((other) => other !== t);
    }
  };
  const smaller = (t) => random(1, t.allowance - 1);
  // First those raised in an earlier run.
  take(again, 'lowered', (t) => t.changes?.join() === 'raised' && t.allowance > 1, smaller);
  // Before this run's lowered ones: a lowering no run has noted is not what is measured.
  take(
    back,
    'raised',
    (t) => t.changes?.join() === 'lowered',
    (t) => t.allowance,
  );
  take(
    raised,
    'raised',
    (t) => !t.changes && t.kind !== 'first',
    (t) => t.use[month] + random(1, 100_000),
  );
  take(lowered, 'lowered', (t) => !t.changes && t.allowance > 1, smaller);
}

/**
 * Changes the limits of tenants twice around use of theirs, before the run they belong to (see
 * `BETWEEN`). `store(what, tenants)` makes each step true in the database: the `use`, or the
 * `limits`. `t.between` lists what a tenant went through.
 */
export function changeBetween(tenants, month, wanted, random, store) {
  let left = tenants.filter((t) => isOver(t) && t.offAt === undefined && !t.between);
  const taken = {};
  for (const [way, n] of Object.entries(wanted)) {
    if (left.length < n) throw new Error(`no tenant left to be ${way}`);
    taken[way] = Array.from({ length: n }, () => {
      const t = left[random(0, left.length - 1)];
      left = left.filter((other) => other !== t);
      t.between = way;
      return t;
    });
  }
  const { lifted = [], paused = [], off = [] } = taken;
  const all = [...lifted, ...paused, ...off];
  const usesOn = (some) => {
    for (const t of some) t.use[month] += random(1, 5_000);
    store('use', some);
  };
  const before = new Map(lifted.map((t) => [t, t.current ?? t.allowance]));
  usesOn(all);
  // Room for everything `usesOn` can add.
  for (const t of lifted) setAllowance(t, t.use[month], t.use[month] + random(5_001, 50_000));
  for (const t of [...paused, ...off]) switchOff(t, t.use[month]);
  store('limits', all);
  usesOn(all);
  for (const t of lifted) setAllowance(t, t.use[month], before.get(t));
  for (const t of paused) switchOn(t, t.use[month]);
  store('limits', [...lifted, ...paused]);
  usesOn(all);
  return all.length;
}

/** An event of the stand-in as the judge reads it; its month is that of its timestamp, as Stripe's. */
export function eventOf(raw) {
  return {
    identifier: String(raw.identifier),
    customerId: String(raw.payload?.stripe_customer_id),
    value: Number(raw.payload?.value),
    month: new Date(raw.timestamp * 1000).toISOString().slice(0, 7),
  };
}

/** The tenant, month and start an identifier names, or null. */
function namedBy(identifier) {
  const m = /^(.+):(\d{4}-\d{2}):(\d+)$/.exec(identifier);
  return m ? { tenantId: m[1], month: m[2], from: Number(m[3]) } : null;
}

/** Units of ranges `[from, from + value)` that an earlier range already covered. */
function overlapOf(ranges) {
  let twice = 0;
  let end = 0;
  for (const { from, value } of [...ranges].sort((a, b) => a.from - b.from)) {
    twice += Math.max(Math.min(end, from + value) - from, 0);
    end = Math.max(end, from + value);
  }
  return twice;
}

/**
 * What the events say, per tenant over its allowance and month: `{ tenantId, month, expected, sum,
 * twice }`; and `stray`, the units at a control or at a customer that is not that of the tenant
 * in the event's identifier.
 */
export function countUnits(tenants, events) {
  const byId = new Map(tenants.map((t) => [t.tenantId, t]));
  let stray = 0;
  const own = new Map();
  for (const e of events) {
    const name = namedBy(e.identifier);
    const tenant = name ? byId.get(name.tenantId) : undefined;
    if (!tenant || tenant.customerId !== e.customerId || !isOver(tenant)) {
      stray += e.value;
      continue;
    }
    const key = `${tenant.tenantId}|${name.month}`;
    own.set(key, [...(own.get(key) ?? []), { from: name.from, value: e.value }]);
  }
  const rows = [];
  for (const t of tenants.filter(isOver)) {
    const at = events.filter((e) => e.customerId === t.customerId);
    const months = new Set([...Object.keys(t.use), ...at.map((e) => e.month)]);
    for (const month of [...months].sort()) {
      const expected = expectedOf(t, month);
      const sum = at.filter((e) => e.month === month).reduce((n, e) => n + e.value, 0);
      const ranges = own.get(`${t.tenantId}|${month}`) ?? [];
      const ownSum = ranges.reduce((n, r) => n + r.value, 0);
      const twice = Math.max(ownSum - expected, overlapOf(ranges), 0);
      rows.push({ tenantId: t.tenantId, month, expected, sum, twice });
    }
  }
  return { rows, stray };
}

/**
 * Whether a kill landed at its point, from what the harness saw outside the child: `signal`, `gone`,
 * the child's last line `said`, the tenant's row (`pending`, `kept`: an event with the identifier of
 * what is pending is at the stand-in), the cursor and whether tenants follow it. With a fault nothing
 * is ever pending in the database, so only the event counts there. Answers null, or what is wrong.
 */
export function killProblem({ kill, signal, gone, said, row, cursor, more, fault }) {
  if (signal !== 'SIGKILL' || !gone) return `the process ended with ${signal ?? 'an exit'}`;
  if (!said || said.point !== kill.point || said.tenantId !== kill.tenantId) {
    return 'the process did not say that it was at the point';
  }
  if (['claim', 'send', 'store'].includes(kill.point)) {
    const last = { claim: 'claimed', send: 'sent', store: 'sent, store called' }[kill.point];
    if (said.last !== last) return `it was at "${said.last}", not "${last}"`;
    if (!fault && row?.pending == null) return 'nothing is pending';
    if (row?.kept !== (kill.point !== 'claim')) {
      return row?.kept ? 'the event was already sent' : 'the event was not sent';
    }
    return null;
  }
  if (cursor !== kill.tenantId) return 'the cursor does not stand at the tenant';
  if (!more) return 'no tenant was left';
  if (kill.point === 'between') {
    return said.page === PAGE && said.position === PAGE - 1 ? null : 'it was not between two pages';
  }
  return said.position > 0 && said.position < said.page - 1 ? null : 'it was not within a page';
}

/** Why the run is too small to judge, or null. */
export function refusal({ tenants, runs, kills }) {
  const count = (kind) => tenants.filter((t) => t.kind === kind).length;
  for (const [kind, least] of Object.entries(KINDS)) {
    if (count(kind) < least) return `${count(kind)} tenants "${kind}", fewer than ${least}`;
  }
  const short = tenants.find((t) => !Object.values(t.use).some((use) => use > t.allowance));
  if (short) return `tenant ${short.tenantId} has no use beyond an allowance`;
  const idle = tenants.find((t) => isOver(t) && Object.keys(t.use).every((m) => !expectedOf(t, m)));
  if (idle) return `tenant ${idle.tenantId} owes nothing`;
  const ended = runs.filter((r) => r.ended || r.killed);
  if (ended.length < RUNS) return `${ended.length} runs, fewer than ${RUNS}`;
  const grown = runs.filter((r) => r.grew === tenants.length).length;
  if (grown < GROWTH_RUNS) {
    return `the use of every tenant grew before ${grown} runs, fewer than ${GROWTH_RUNS}`;
  }
  const lastGrowth = runs.findLastIndex((r) => r.grew > 0);
  const tail = runs.slice(lastGrowth);
  if (tail.length < CLEAN_RUNS || tail.some((r) => !r.ended || r.killed || r.processes !== 1)) {
    return `fewer than ${CLEAN_RUNS} clean runs after the last growth`;
  }
  for (const point of POINTS) {
    const of = kills.filter((k) => k.point === point);
    if (!of.some((k) => k.problem === null)) {
      return `no kill landed at "${point}"${of[0] ? `: ${of[0].problem}` : ''}`;
    }
  }
  const aged = kills.filter((k) => k.problem === null && k.aged).length;
  if (aged < AGED) return `a day passed after ${aged} kills, fewer than ${AGED}`;
  for (const [change, of] of [
    ['raised', (c) => c.raised],
    ['lowered', (c) => c.lowered],
    ['raised,lowered', (c) => c.again],
    ['lowered,raised', (c) => c.back],
  ]) {
    // A tenant raised and then lowered counts as raised too, and one lowered and raised back as lowered.
    const least = Object.values(CHANGES).reduce((n, c) => n + of(c), 0);
    const got = tenants.map((t) => t.changes?.join() ?? '');
    const changed = got.filter(
      (c) => c === change || (!change.includes(',') && c.startsWith(change)),
    );
    if (changed.length < least) {
      return `${changed.length} tenants with a ${change} allowance, fewer than ${least}`;
    }
  }
  for (const way of ['lifted', 'paused', 'off']) {
    const least = Object.values(BETWEEN).reduce((n, b) => n + b[way], 0);
    const got = tenants.filter((t) => t.between === way && t.offAt === undefined).length;
    if (got < least) return `${got} tenants "${way}" between two runs, fewer than ${least}`;
  }
  if (!runs.some((r, i) => r.changed && r.midPass && runs[i - 1]?.killed)) {
    return 'no allowance changed in the middle of a pass';
  }
  const doubles = runs.filter((r) => r.processes === 2 && r.atOnce).length;
  if (doubles < DOUBLES.length) {
    return `${doubles} runs of two processes that both worked, fewer than ${DOUBLES.length}`;
  }
  return null;
}

/**
 * The reading. `tenants`: `{ tenantId, customerId, kind, allowance, use: {month: units} }`, all chosen
 * by the tool, with `seen` and, where the allowance changed, `changes`; `runs`: `{ grew, changed, midPass,
 * processes, ended, killed, atOnce, twice }`, `twice` being the rows of
 * `countUnits` with units twice after that run; `kills`: `{ point, aged, problem }`; `events`: of the
 * stand-in (`eventOf`); `reported`: `{ tenantId, month, reported, pending }`, the job's rows; `errors`: the
 * events the stand-in could not count. Throws when the run is too small to judge.
 */
export function meterReading({ tenants, runs, kills, events, reported, repeats = 0, errors = 0 }) {
  const why = refusal({ tenants, runs, kills });
  if (why) throw new Error(why);
  const { rows, stray } = countUnits(tenants, events);
  const of = new Map(reported.map((r) => [`${r.tenantId}|${r.month}`, r]));
  const worst = new Map();
  for (const r of [...runs.flatMap((run) => run.twice), ...rows]) {
    const key = `${r.tenantId}|${r.month}`;
    worst.set(key, Math.max(worst.get(key) ?? 0, r.twice));
  }
  const wrong = rows
    .map((r) => {
      const row = of.get(`${r.tenantId}|${r.month}`);
      return { ...r, reported: row?.reported ?? 0, pending: row?.pending ?? null };
    })
    .filter((r) => r.sum !== r.expected || r.reported !== r.sum || r.pending !== null);
  // The job's other rows: of a control, or of a month without use and events. Units at a control are
  // `stray`; here only a `reported` that is not what Stripe holds, or a total still pending.
  const judged = new Set(rows.map((r) => `${r.tenantId}|${r.month}`));
  const customerOf = new Map(tenants.map((t) => [t.tenantId, t.customerId]));
  for (const r of reported) {
    if (judged.has(`${r.tenantId}|${r.month}`)) continue;
    const sum = events
      .filter((e) => e.customerId === customerOf.get(r.tenantId) && e.month === r.month)
      .reduce((n, e) => n + e.value, 0);
    if (r.reported !== sum || r.pending !== null) wrong.push({ ...r, expected: 0, sum, twice: 0 });
  }
  const value = {
    off: new Set(wrong.map((r) => r.tenantId)).size,
    twice: [...worst.values()].reduce((n, units) => n + units, 0),
    stray,
  };
  const pass = value.off === 0 && value.twice === 0 && value.stray === 0 && errors === 0;
  const over = tenants.filter(isOver).length;
  const units = rows.reduce((n, r) => n + r.sum, 0);
  const detail =
    `${over} tenants over their allowance (${KINDS.previous} also with use of the previous month, ${KINDS.first} newly billed) and ` +
    `${tenants.length - over} controls, ${tenants.filter((t) => t.changes?.[0] === 'raised').length} allowances raised and ` +
    `${tenants.filter((t) => t.changes?.includes('lowered')).length} lowered between runs ` +
    `(${tenants.filter((t) => t.changes?.join() === 'lowered,raised').length} of these raised back), ` +
    `${tenants.filter((t) => t.between === 'lifted').length} raised and lowered, ` +
    `${tenants.filter((t) => t.between === 'paused').length} without overage for a while, with use before, between and after and no run between, ` +
    `${tenants.filter((t) => t.between === 'off').length} without overage for one run, ${runs.length} runs, use grown before ${runs.filter((r) => r.grew > 0).length}; ` +
    `${kills.length} kills with SIGKILL (${kills.map((k) => `${k.point}${k.aged ? ', then a day later' : ''}`).join('; ')}); ` +
    `${runs.filter((r) => r.processes === 2).length} runs of two processes; ${events.length} events kept, ${repeats} ` +
    `repeats dropped, ${errors} not countable; ${units} units at Stripe, ` +
    `${rows.reduce((n, r) => n + r.expected, 0)} beyond the allowances; ${value.off} tenants with another sum, ` +
    `${value.twice} units twice, ${value.stray} units at a control or a foreign customer`;
  return { value, pass, detail, wrong };
}

/** Numbers of one seed: `next(min, max)`, both ends included (mulberry32). */
export function randomOf(seed) {
  let a = seed >>> 0;
  return (min, max) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return min + Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * (max - min + 1));
  };
}

/** The environment of the children, pointed at this tool's database. */
export function meterDbEnv(base = {}) {
  return Object.fromEntries(
    Object.entries(billingDbEnv(base)).map(([name, value]) => [
      name,
      name.endsWith('_DATABASE_URL') ? value.replace(BILLING_DATABASE, DATABASE) : value,
    ]),
  );
}

/** The options of a command line; throws for an unknown fault or a seed that is no number. */
export function optionsOf(argv) {
  const optionOf = (name) => {
    const at = argv.indexOf(name);
    return at < 0 ? undefined : (argv[at + 1] ?? '');
  };
  const fault = optionOf('--fault');
  if (fault !== undefined && !FAULTS.includes(fault)) {
    throw new Error(`unknown fault "${fault}" (${FAULTS.join(', ')})`);
  }
  const seed = optionOf('--seed');
  if (seed !== undefined && !/^\d{1,10}$/.test(seed)) throw new Error(`unusable seed "${seed}"`);
  return {
    gate: argv.includes('--gate'),
    fault,
    seed: seed === undefined ? randomInt(2 ** 31) : Number(seed),
  };
}

// ---------------------------------------------------------------------------------------------
// The run.

const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
const log = (line) => console.log(`kpi:meter: ${line} (${since()})`);
const children = new Set();

const sql = (text) => psql(text, { db: DATABASE });
const json = (text) => JSON.parse(sql(text));

function childEnv() {
  const env = meterDbEnv({
    ...process.env,
    ...parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8')),
  });
  delete env.STRIPE_SECRET_KEY;
  delete env.RESEND_API_KEY;
  env.TSX_TSCONFIG_PATH = join(repoRoot, 'tools/dev/tsconfig.json');
  return env;
}

function runCommand(command, args, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: repoRoot, stdio: 'inherit', env });
    children.add(child);
    child.once('exit', (code) => {
      children.delete(child);
      resolve(code ?? 1);
    });
  });
}

/** Starts a child; `ready` settles on its line `MK_READY`, `ended` with its lines and its end. */
function startChild(mode, config) {
  const proc = spawn(
    process.execPath,
    ['--import', 'tsx', WORKER_FILE, mode, JSON.stringify(config)],
    { cwd: repoRoot, env: childEnv(), stdio: ['pipe', 'pipe', 'inherit'] },
  );
  children.add(proc);
  // A child that is killed may leave the harness writing to a closed pipe.
  proc.stdin.on('error', () => {});
  let text = '';
  let isReady = () => {};
  const ready = new Promise((resolve) => {
    isReady = resolve;
  });
  proc.stdout.on('data', (chunk) => {
    text += chunk;
    if (text.includes('MK_READY\n')) isReady();
  });
  const timer = setTimeout(() => proc.kill('SIGTERM'), CHILD_MS);
  const ended = new Promise((resolve) => {
    // `close`: everything it wrote was read.
    proc.once('close', (code, signal) => {
      clearTimeout(timer);
      children.delete(proc);
      isReady();
      const said = (prefix) => {
        const line = text.split('\n').find((l) => l.startsWith(`${prefix} `));
        return line === undefined ? null : JSON.parse(line.slice(prefix.length + 1));
      };
      resolve({ pid: proc.pid, code, signal, said });
    });
  });
  return { proc, ready, ended };
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function dropDatabase() {
  try {
    psql(`drop database if exists ${DATABASE} with (force)`);
  } catch (error) {
    console.error(`kpi:meter: could not drop ${DATABASE}: ${error.message}`);
  }
}

async function buildDatabase() {
  const ensure = await runCommand(process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')]);
  if (ensure !== 0) throw new Error('tools/db/ensure.mjs failed');
  dropDatabase();
  psql(`create database ${DATABASE} owner erp_migrator`);
  const migrate = await runCommand('pnpm', ['db:migrate'], meterDbEnv({ ...process.env }));
  if (migrate !== 0) throw new Error(`\`pnpm db:migrate\` on ${DATABASE} failed`);
}

/** The running UTC month and the one before it, `YYYY-MM`. */
function monthsNow() {
  const now = new Date();
  const of = (back) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
  return { month: of(0), previous: of(1) };
}

/** Stores the use of every tenant in `month` as this tool reckons it. */
function writeUse(tenants, month) {
  const rows = tenants
    .filter((t) => t.use[month] !== undefined)
    .map(
      (t) => `(${literal(t.tenantId)}::uuid, '${month}-01'::date, 'ai_tokens', ${t.use[month]})`,
    );
  sql(
    `insert into platform.usage_daily (tenant_id, day, metric, value) values ${rows.join(', ')}
     on conflict (tenant_id, day, metric) do update set value = excluded.value`,
  );
}

/** Stores the allowances the tool changed; the rest of the override stays. */
function writeAllowances(tenants) {
  const rows = tenants
    .filter((t) => t.changes)
    .map((t) => `(${literal(t.tenantId)}::uuid, ${t.current})`);
  sql(
    `update platform.tenant_overrides o set limits = o.limits || jsonb_build_object('ai.tokens_month', v.n)
       from (values ${rows.join(', ')}) v(id, n) where o.tenant_id = v.id`,
  );
}

/** Stores the allowance and the overage of these tenants as the tool has them. */
function writeLimits(tenants) {
  const rows = tenants.map(
    (t) =>
      `(${literal(t.tenantId)}::uuid, ${t.current ?? t.allowance}, ${t.offAt === undefined ? 1 : 0})`,
  );
  sql(
    `update platform.tenant_overrides o
        set limits = o.limits || jsonb_build_object('ai.tokens_month', v.n, 'ai.overage', v.overage)
       from (values ${rows.join(', ')}) v(id, n, overage) where o.tenant_id = v.id`,
  );
}

/** The tenants, with the allowances and the first use of this tool's choice. */
async function seedTenants(mock, random, { month, previous }, fault) {
  const overage = { 'ai.overage': 1 };
  const plans = [
    { key: 'km_small', limits: { ...overage, 'ai.tokens_month': 10_000 } },
    { key: 'km_large', limits: { ...overage, 'ai.tokens_month': 250_000 } },
    { key: 'km_plain', limits: { 'ai.tokens_month': 10_000 } },
  ];
  const wanted = Object.entries(KINDS).flatMap(([kind, n]) =>
    Array.from({ length: n }, () => {
      const plan = kind === 'plain' ? plans[2] : plans[random(0, 1)];
      // One in three has an allowance of its own, laid over the plan's.
      // One newly billed has a small one, so that it uses it up once its use counts.
      const small = kind === 'first' ? random(1, 5_000) : null;
      const own = small ?? (random(1, 3) === 1 ? random(1, 50_000) : null);
      const allowance = own ?? plan.limits['ai.tokens_month'];
      return {
        kind,
        plan: plan.key,
        limits: {
          ...(own === null ? {} : { 'ai.tokens_month': own }),
          // Switched on before the first run.
          ...(kind === 'first' ? { 'ai.overage': 0 } : {}),
        },
        allowance,
        use: {
          [month]: allowance + random(1, 20_000),
          ...(kind === 'previous' ? { [previous]: allowance + random(1, 20_000) } : {}),
        },
      };
    }),
  );
  const child = startChild('seed', {
    mockUrl: mock.url,
    plans,
    tenants: wanted.map(({ kind, plan, limits }) => ({ kind, plan, limits })),
  });
  const { code, said } = await child.ended;
  const made = said('MK_TENANTS');
  if (code !== 0 || made?.length !== wanted.length) throw new Error('the tenants were not made');
  const tenants = wanted.map((t, i) => ({ ...t, ...made[i] }));
  if (fault === 'no-notes') {
    for (const table of METER_TRIGGERS) {
      sql(
        `alter table ${table} disable trigger meter_note_before, disable trigger meter_note_after`,
      );
    }
  }
  writeUse(tenants, month);
  writeUse(tenants, previous);
  // The previous month is billed by the allowance noted in it, whatever changes later.
  for (const t of tenants) {
    if (t.use[previous] !== undefined) t.seen = { [previous]: [t.use[previous] - t.allowance] };
  }
  // The previous month as its last hourly pass left it: open, noted, nothing reported.
  const ended = tenants
    .filter((t) => t.kind !== 'first' && t.kind !== 'plain')
    .map(
      (t) =>
        `(${literal(t.tenantId)}::uuid, 'ai_tokens', '${previous}-01'::date, ${t.allowance}, ` +
        `${literal(t.plan)}, ${Math.max((t.use[previous] ?? 0) - t.allowance, 0)})`,
    );
  sql(
    `insert into platform.meter_reports (tenant_id, metric, month, allowance, plan_key, owed)
     values ${ended.join(', ')}`,
  );
  const states = json(
    `select json_object_agg(t.id, (select b.state from platform_api.billing_state(t.id) b))
       from platform.tenants t`,
  );
  for (const t of tenants) {
    const state = t.kind === 'restricted' ? 'restricted' : 'active';
    if (states[t.tenantId] !== state) {
      throw new Error(`a tenant "${t.kind}" is ${states[t.tenantId]}, not ${state}`);
    }
  }
  return tenants;
}

/** Where and at which tenant the run is killed; `over`: the ids of a new pass, in its order. */
function killOf(point, { random, tenants, over, month, previous }) {
  if (point === 'send') {
    const ids = tenants.filter((t) => t.kind === 'previous').map((t) => t.tenantId);
    return { point, tenantId: ids[random(0, ids.length - 1)], month: previous };
  }
  if (point === 'between') return { point, tenantId: over[PAGE - 1] };
  if (point === 'middle') {
    // Neither first nor last of its page.
    const inside = over.filter(
      (_, i) => i % PAGE > 0 && i % PAGE < PAGE - 1 && i < over.length - 1,
    );
    return { point, tenantId: inside[random(0, inside.length - 1)] };
  }
  return { point, tenantId: over[random(0, over.length - 1)], month };
}

/** Checks from outside where the killed process stood. */
function checkKill(kill, child, { mock, over, fault }) {
  const cursor = sql(`select cursor from platform.job_cursors where name = 'billing.meter.after'`);
  let row = null;
  if (kill.month) {
    row = json(
      `select row_to_json(m) from (select reported, pending from platform.meter_reports
         where tenant_id = ${literal(kill.tenantId)}::uuid and month = '${kill.month}-01'::date) m`,
    );
    const identifier = `${kill.tenantId}:${kill.month}:${row.reported}`;
    row.kept = mock.state.meterEvents.some((e) => e.identifier === identifier);
  }
  return killProblem({
    kill,
    signal: child.signal,
    gone: !alive(child.pid),
    said: child.said('MK_KILL'),
    row,
    cursor,
    more: over.some((id) => id > cursor),
    fault,
  });
}

/** A day passes over what is under way: Stripe may forget the identifiers. */
function aDayPasses(mock, fault) {
  const changed = Number(
    sql(
      `with aged as (update platform.meter_reports set pending_since = pending_since - interval '25 hours'
                      where pending is not null returning 1) select count(*) from aged`,
    ),
  );
  mock.state.meterIdentifiers.clear();
  if (!fault && changed === 0) throw new Error('nothing was pending when a day passed');
}

async function measure({ fault, seed }, mock) {
  const random = randomOf(seed);
  const months = monthsNow();
  const { month } = months;
  const tenants = await seedTenants(mock, random, months, fault);
  const over = tenants
    .filter(isOver)
    .map((t) => t.tenantId)
    .sort();
  log(`${tenants.length} tenants, ${over.length} of them over an allowance that is billed beyond`);

  const runs = [];
  const kills = [];
  /** The kill of the run before, or undefined. */
  let killed;
  const base = Date.now();
  for (let n = 1; n <= RUNS; n++) {
    let grew = 0;
    if (n <= GROWTH_RUNS) {
      for (const t of tenants) {
        const more = random(1, 5_000);
        t.use[month] += more;
        if (more > 0) grew += 1;
      }
      writeUse(tenants, month);
    }
    // Overage switched on during the month: only use after it is first noted counts.
    if (n === 1) {
      const fresh = tenants.filter((t) => t.kind === 'first');
      for (const t of fresh) beginsAt(t, t.use[month]);
      writeLimits(fresh);
    }
    // Those that were without overage for the last run: what they used since is free.
    const back = tenants.filter((t) => t.offAt !== undefined);
    if (back.length > 0) {
      for (const t of back) switchOn(t, t.use[month]);
      writeLimits(back);
    }
    if (BETWEEN[n]) {
      const count = changeBetween(tenants, month, BETWEEN[n], random, (what, some) =>
        what === 'use' ? writeUse(some, month) : writeLimits(some),
      );
      log(
        `run ${n}: the limits of ${count} tenants changed around use of theirs since the last run`,
      );
    }
    const change = CHANGES[n];
    if (change) {
      changeAllowances(tenants, month, change, random, change.midPass ? killed?.tenantId : '');
      if (fault !== 'late-limits') writeAllowances(tenants);
      log(
        `run ${n}: ${change.raised} allowances raised, ${change.lowered + change.again} lowered, ` +
          `${change.back} raised back` +
          `${change.midPass ? ', in the middle of the pass that was killed' : ''}`,
      );
    }
    const crash = CRASHES[n];
    const due = dueIds(tenants, month);
    const kill = crash && killOf(crash.point, { random, tenants, over: due, ...months });
    const processes = DOUBLES.includes(n) ? 2 : 1;
    const config = {
      mockUrl: mock.url,
      now: change?.midPass ? base + (n - 1) * HOUR + MID_PASS_MS : base + n * HOUR,
      pageSize: PAGE,
      tenantId: over[0],
      kill,
      fault,
    };
    const repeats = mock.state.meterRepeats;
    const started = Array.from({ length: processes }, () => startChild('run', config));
    await Promise.all(started.map((c) => c.ready));
    for (const c of started) c.proc.stdin.write('go\n');
    const done = await Promise.all(started.map((c) => c.ended));
    if (change && fault === 'late-limits') writeAllowances(tenants);

    const results = done.map((c) => c.said('MK_RUN'));
    const run = {
      grew,
      changed: change ? change.raised + change.lowered + change.again + change.back : 0,
      midPass: change?.midPass ?? false,
      processes,
      killed: false,
      ended: false,
      atOnce: false,
    };
    seenBy(
      tenants.filter((t) => reaches(t.tenantId, kill, killed)),
      month,
    );
    killed = kill;
    if (kill) {
      const problem = checkKill(kill, done[0], { mock, over: due, fault });
      if (problem === null && crash.aged) aDayPasses(mock, fault);
      kills.push({ point: kill.point, aged: crash.aged, problem });
      run.killed = problem === null;
      log(
        `run ${n}: pid ${done[0].pid} killed itself with SIGKILL at "${kill.point}", tenant ` +
          `${due.indexOf(kill.tenantId) + 1} of ${due.length} due${kill.month ? `, ${kill.month}` : ''}: ` +
          `${problem ?? 'landed'}${crash.aged ? '; a day passes' : ''}`,
      );
    } else {
      if (done.some((c) => c.code !== 0)) throw new Error(`run ${n}: a process failed`);
      run.ended = true;
      const [a, b] = results;
      run.atOnce =
        processes === 2 && a.events > 0 && b.events > 0 && a.from < b.to && b.from < a.to;
      log(
        `run ${n}: ${results.map((r) => `${r.tenants} tenants, ${r.events} events sent, ${r.looks} calls`).join(' and ')}` +
          `${processes === 2 ? ` at once, ${mock.state.meterRepeats - repeats} repeats` : ''}`,
      );
    }
    run.twice = countUnits(tenants, mock.state.meterEvents.map(eventOf)).rows.filter(
      (r) => r.twice > 0,
    );
    runs.push(run);
  }
  if (monthsNow().month !== month) throw new Error('the month ended during the run; run it again');

  const reported = json(
    `select coalesce(json_agg(json_build_object('tenantId', tenant_id, 'month', to_char(month, 'YYYY-MM'),
              'reported', reported, 'pending', pending)), '[]') from platform.meter_reports`,
  );
  return meterReading({
    tenants,
    runs,
    kills,
    events: mock.state.meterEvents.map(eventOf),
    reported,
    repeats: mock.state.meterRepeats,
    errors: mock.state.meterErrors.length,
  });
}

async function main() {
  let options;
  try {
    options = optionsOf(process.argv.slice(2));
  } catch (error) {
    console.error(`kpi:meter: ${error.message}`);
    process.exit(1);
  }
  const { fault, seed } = options;
  let mock;
  const cleanUp = async () => {
    const left = [...children];
    for (const proc of left) proc.kill('SIGKILL');
    await Promise.all(
      left.map((p) => p.exitCode ?? p.signalCode ?? new Promise((done) => p.once('exit', done))),
    );
    dropDatabase();
    await mock?.close();
  };
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => cleanUp().finally(() => process.exit(1)));
  }
  let reading;
  try {
    log(`seed ${seed}; building ${DATABASE}`);
    await buildDatabase();
    mock = await startStripeMock({ port: 0 });
    reading = await measure(options, mock);
  } catch (error) {
    console.error(
      `kpi:meter: ${error instanceof Error ? error.message : error}; seed ${seed}; no reading recorded`,
    );
    await cleanUp();
    process.exit(1);
  }
  await cleanUp();

  const { value, pass, detail, wrong } = reading;
  for (const r of wrong) {
    console.log(
      `  ${r.tenantId} ${r.month}: ${r.expected} beyond the allowance, ${r.sum} at Stripe, ` +
        `${r.reported} reported${r.pending === null ? '' : `, ${r.pending} pending`}`,
    );
  }
  const verdict = pass ? 'met' : 'missed';
  if (fault) {
    console.log(`${JSON.stringify(value)}; ${detail}`);
    console.log(`${ID} fault ${fault}: ${verdict}`);
    log(`nothing recorded; no ${DATABASE} database left`);
    process.exit(pass ? 0 : 1);
  }
  console.log(`${ID}: ${JSON.stringify(value)}; ${detail}; target ${verdict}`);
  const { exitCode } = record(ID, { value, pass, detail, target: TARGET });
  logRow(
    repoRoot,
    `| ${new Date().toISOString().slice(0, 10)} | ${process.env.KM_STEP || 'T06DS03'} | ${ID} | ` +
      `${value.off} tenants with another sum, ${value.twice} units twice, ${value.stray} units astray | ` +
      `target ${verdict}; pnpm kpi:meter, seed ${seed}, whole run ${since()} |`,
  );
  log(`no ${DATABASE} database left`);
  process.exit(exitCode);
}

if (isMain(import.meta.url)) await main();
