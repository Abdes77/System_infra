// The switch-over to the standby (docs/design/part-31.md 2.7): `pnpm standby:switch --disaster|--planned
// [--names a,b] [--confirm a,b] [--state <file>] [--resume] [--dry-run] [--driver <name>]
// [--no-workers] [--log] [--registry] [--region <region>]`
// points the platform's data at the standbys of the named pairs (default: every pair). Stages, by
// their id in the state file:
//   preflight   erp_migrator and erp_replicator reach each standby (one database, assertSameDatabase);
//               `standby.state.role` is `standby` of the pair; the subscription exists and its first
//               copy has finished. Planned: the roles of 2.3 (`checkPairRoles`), one `standby.beat()`
//               on each primary (as erp_replicator, `requireSource`) that reaches the standby within
//               the deadline, then a lag of at most 5 s on every pair. `dataUpTo` per pair from
//               `standbyStatus`. A run of `standby:migrate` that has not finished on the standby (its
//               mark, seeds.mjs) refuses a planned switch and is named in a disaster's report; so are
//               tables the subscription does not fill, and a planned switch also refuses missing
//               migrations and a source URL that is not the primary's. Read only, but for the
//               planned beat.
//   fence       on each old primary as erp_migrator: `revoke connect … from public` and from every
//               other holder, `grant connect` to erp_migrator, erp_replicator and erp_backup, a check
//               that no other role can still connect, then `pg_terminate_backend` for every
//               backend of a role but those three on that database until none is left (fence.mjs). Disaster: best effort, 10 s per pair, `fenced`, `unreachable` (no
//               server answered) or `failed` (it is up and may still take writes; the switch goes
//               on). Planned: required.
//   final-beat  planned only: the application connections ended once more, then one beat after the
//               fence, waited for at most 120 s; then nothing
//               written on the primary is missing on the standby.
//   detach      on each standby as erp_replicator: `disable`, `set (slot_name = none)`, `drop
//               subscription`; the slot stays on the old primary for `standby:cleanup` (TS7AS09).
//   sequences   on each standby as erp_replicator (BYPASSRLS, so no row is hidden from the maxima):
//               an owned sequence to the greater of its value and its column's maximum plus
//               STANDBY_SEQUENCE_MARGIN, an unowned one to its value plus 100,000.
//   open        on each standby as erp_migrator, in one transaction: no subscription left (and, when
//               planned, the old primary still fenced; when no server answers there and the state
//               file records it as fenced, the standby opens and `recheck: 'unreachable'` is kept), `grant connect … to public`,
//               `standby.state.role = 'primary'`, and the check of `assertSafeDbRole` for erp_client
//               and erp_admin (`unsafeRoleReason`); an unsafe role rolls the opening back. Planned:
//               then the old primary is cleaned up at once (`cleanOldPrimary`, design 2.9: fenced,
//               publication and slot dropped, role `standby`), recorded as `oldPrimary` in this
//               stage's result; a cleanup that fails is recorded `failed` and named in the report
//               (the switch goes on: the old primary is fenced already), `standby:cleanup` repeats it.
//   report      per pair the mode, `dataUpTo`, the fence, each stage's time and the total; in disaster
//               mode the warning "Lost data" of 2.7. `--log` appends a KSB2 (disaster) or KSB3
//               (planned) row to docs/KPI_LOG.md.
//   hosting     every target of `targets` (the command line reads tools/standby/targets.json) through
//               its driver (tools/standby/hosting.mjs, design 2.8): the new database settings, then a
//               redeploy in STANDBY_HOSTING_REGION. `--driver` replaces every target's driver. The
//               driver `manual` records the stage as waiting and stops; `--resume` goes on. A target
//               with a `hostingRegion` stays there. An `optional` target whose project variable is
//               empty is left out: the stage records it in `notSwitched`, the report repeats it, and a
//               later `--resume` leaves it out too.
//   after       the commands of STANDBY_AFTER_SWITCH that package.json has (after-switch.mjs), then
//               `jobs:rebuild` once more for the region of each target of another region; a failure
//               of that one is a line of the report, not a stop.
//   health      each target's healthUrl answers 200 within 10 minutes.
// With `--registry` (every region) or `--region <region>` (one serving region) the pairs of the registry
// are switched too, and one more stage stands between `open` and `hosting`:
//   registry    on the platform's primary of now, the credentials, `host` and `provider_ref` of every
//               registered pair change places with its standby's, proven before (swap.mjs); the row of
//               an environment pair only says `switched`.
// Then one bad database never stops a disaster switch: the read-only preflight runs before the plan, and a
// database that does not load, fails it or has no standby is left out and named with its reason in the
// plan, the state file (`lost`) and the report; only the platform's pair is fatal. `--confirm` names the
// pairs that are switched. A planned switch refuses any of these. The plan also says what the swap costs
// (`notes`): the sealed `dispatch` credentials a disaster deletes because their ring is not in the shell,
// the databases that run no jobs afterwards, and the gate that has to pass again, with its command. Only the targets of the region are
// used, and with the platform's pair in the run the projects of other regions, which hold its address;
// without one `hosting` and `health` are skipped and `after` runs all the same, `jobs:rebuild` for every
// region whose databases moved. The after-commands
// get the lost databases in STANDBY_LOST_DATABASES and leave their tenants out.
// With no target (the default of `runSwitch`) the three are recorded `skipped`. Every value a target
// needs (its SWITCH_ variables, APP_DOMAIN, the Vercel secrets and region) is checked before stage 1,
// and the run is refused naming every missing variable, never a value. A group of optional variables
// without any value and an optional target (a job worker) without any value are left out, one line
// each, in the plan, the stage `hosting` of the state file and the report; a planned switch refuses a
// left-out worker unless `--no-workers` says that none runs (also with `--resume`). A reporting copy of
// a switched database (`copyVariables`) without a value is cleared, named in the same three places, and
// never refuses or stops a switch. A planned switch with the
// driver `vercel` is also refused, before stage 1, when a project's production deployment runs in
// STANDBY_HOSTING_REGION already (`assertRegionMoves`): the variable still names the last switch's.
//
// The preflight and each stage up to `open`, and `registry`, work on LOOK_AT_ONCE pairs at the same time;
// a stage begins only when the one before has ended for every pair, so nothing opens while a fence is
// under way. In `open` and `registry` the platform's pair of a run over the registry goes first, alone.
// Once a pair has failed no other is started; those under way end, and what they did is in the state file
// (`partial`), so that `--resume` does the rest of the stage; the fence, the final beat and the swap look at
// every pair again (`keptOf`). A lost side costs a run its full wait
// in the fence only, where it decides whether the side can still write: the preflight of a
// disaster gives it 5 s, and a stage after the fence asks it again for ASK_AGAIN_SECONDS.
//
// Without `--confirm` repeating exactly the names of the run, the plan is printed and nothing is
// changed (nor, without the registry, any connection opened); `--dry-run` also runs the read-only
// preflight. Every finished stage is written
// to the state file (`--state`, default `standby-switch.json` in the working folder; names, times
// and results only, never a URL or password), created when the preflight has passed; `--resume`
// continues after the last finished stage with the recorded mode and names; over the registry only when
// the databases still are the sides this run began with, or opened. Every line goes through
// the cleaner of the standby's environment (KSB5).
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unsafeRoleReason } from '../../packages/db/src/role-safety.ts';
import { inParallel, root as repoRoot } from '../db/lib.mjs';
import { logRow, stepTag } from '../kpi/k3.mjs';
import { afterStage, parseAfterSwitch } from './after-switch.mjs';
import { loadStandbyConfig, requireSource, StandbyConfigError, standbyEnv } from './config.mjs';
import { answeringWithin, connectKnowing, LOOK_AT_ONCE } from './connect.mjs';
import {
  DEFAULT_TERMINATE_MS,
  endApplicationBackends,
  fenceDatabase,
  noServerAnswered,
  openApplicationRoles,
  stopBeats,
} from './fence.mjs';
import {
  assertRegionMoves,
  clearedLine,
  DEFAULT_HOSTING_WAITS,
  healthStage,
  hostingStage,
  localDriver,
  manualDriver,
  NO_HEALTH_LINE,
  prepareHosting,
  readTargets,
  vercelDriver,
} from './hosting.mjs';
import { waitFor } from './pg-local.mjs';
import { commandConfig, REGISTRY_USAGE, SIDE_TIMEOUT_MS, takeRegistryArgs } from './registry.mjs';
import {
  checkPairRoles,
  checkStandbyLogins,
  closeDb,
  connectDb,
  StandbyRoleError,
  standbyRoleItems,
  withDeadline,
} from './roles.mjs';
import { cleanError, StandbyError, standbyCleaner } from './secrets.mjs';
import { pendingSeeds } from './seeds.mjs';
import { selectPairs } from './setup.mjs';
import { parseStandbyArgs, standbyStatus } from './status.mjs';
import {
  assertPlatformWritable,
  assertStandbysOf,
  openedSideOf,
  sidesProblem,
  stillItsStandby,
  swapPair,
  timeOf,
} from './swap.mjs';
import {
  assertSameDatabase,
  assertSourceIsPrimary,
  PUBLICATION,
  publicationExists,
  quoteIdent,
  subscriptionExists,
  subscriptionName,
} from './sync.mjs';
import { standbyTables } from './tables.mjs';

export const DEFAULT_STATE_FILE = 'standby-switch.json';
/** The state file's format; a file of another kind or version is refused by `--resume`. */
const STATE_KIND = 'standby-switch';
const STATE_VERSION = 1;
const APP = 'erp-standby-switch';

/** The highest lag a planned switch accepts after its preflight beat (design 2.7). */
export const PLANNED_LAG_LIMIT_SECONDS = 5;
/** An unowned sequence moves this far past its value. */
export const UNOWNED_SEQUENCE_STEP = 100_000n;
/** The roles whose safety the opening checks, with the kind of `assertSafeDbRole`. */
export const OPEN_CHECKED_ROLES = Object.freeze([
  ['erp_client', 'client'],
  ['erp_admin', 'admin'],
]);
/** The deadlines, in milliseconds; tests may shorten them. */
export const DEFAULT_WAITS = Object.freeze({
  preflightBeatMs: 30_000,
  lookMs: 45_000,
  fenceMs: 10_000,
  terminateMs: DEFAULT_TERMINATE_MS,
  finalBeatMs: 120_000,
  slotMs: 30_000,
});
/** KSB2: a disaster switch's scripted stages take at most this long (design section 9). */
export const DISASTER_TARGET_SECONDS = 300;
/** KSB3: a planned switch pauses the platform (stages 2 to 7) at most this long. */
export const PLANNED_PAUSE_TARGET_SECONDS = 120;

/**
 * The database stages of a mode (2.7, stages 1 to 6: the functions of STAGE_FNS, run per pair) and
 * `report`, in order. The whole run, with the hosting stages, is `switchStages`.
 */
export function stagesFor(mode) {
  return mode === 'planned'
    ? ['preflight', 'fence', 'final-beat', 'detach', 'sequences', 'open', 'report']
    : ['preflight', 'fence', 'detach', 'sequences', 'open', 'report'];
}

/** The stages of 2.8 that run once over the hosting targets, between `open` and `report`. */
export const HOSTING_STAGES = Object.freeze(['hosting', 'after', 'health']);

/** Every stage of a switch of `mode`, in the order the state file records them; `registry` adds its own. */
export function switchStages(mode, { registry = false } = {}) {
  const ids = stagesFor(mode);
  const swap = registry ? ['registry'] : [];
  return [...ids.slice(0, -1), ...swap, ...HOSTING_STAGES, ids.at(-1)];
}

/**
 * The stages during which a planned switch pauses the platform (stages 2 to 7): from the fence until
 * the hosting points at the opened standby.
 */
const PAUSE_STAGES = new Set([
  'fence',
  'final-beat',
  'detach',
  'sequences',
  'open',
  'registry',
  'hosting',
]);

export const SWITCH_USAGE =
  'pnpm standby:switch --disaster|--planned [--names a,b] [--confirm a,b] [--state <file>] ' +
  `[--resume] [--dry-run] [--driver <name>] [--no-workers] [--log] ${REGISTRY_USAGE}`;

const iso = timeOf;
const seconds = (ms) => Math.round(ms / 100) / 10;
// The same names, each counted once: `--confirm main,main` does not confirm `platform,main`.
const sameSet = (a, b) => {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((n) => y.has(n));
};
const splitNames = (value) =>
  String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

// ---------- the options ----------

/**
 * The options of `standby:switch`: `{ mode, names, confirm, state, resume, dryRun, log, driver,
 * noWorkers }`, with `registry` and `region` when the registry is asked for,
 * or undefined after printing the usage (an unknown option, a missing value, no mode or both).
 */
export function parseSwitchArgs(argv, log = console.error) {
  const from = takeRegistryArgs(argv, SWITCH_USAGE, log);
  if (!from) return undefined;
  const parsed = parseStandbyArgs(from.rest, {
    flags: ['--disaster', '--planned', '--resume', '--dry-run', '--log', '--no-workers'],
    values: ['--confirm', '--state', '--driver'],
    usage: SWITCH_USAGE,
    log,
  });
  if (!parsed) return undefined;
  const disaster = parsed.flags.has('--disaster');
  const planned = parsed.flags.has('--planned');
  if (disaster === planned) {
    log('give one mode: --disaster or --planned');
    log(`usage: ${SWITCH_USAGE}`);
    return undefined;
  }
  const confirm = parsed.values['--confirm'];
  return {
    mode: planned ? 'planned' : 'disaster',
    names: parsed.names,
    confirm: confirm === undefined ? undefined : splitNames(confirm),
    state: parsed.values['--state'],
    resume: parsed.flags.has('--resume'),
    dryRun: parsed.flags.has('--dry-run'),
    log: parsed.flags.has('--log'),
    driver: parsed.values['--driver'],
    noWorkers: parsed.flags.has('--no-workers'),
    ...(from.selection.registry && from.selection),
  };
}

// ---------- the state file ----------

/** A new state of a switch of `mode` over `names`. */
export function newState(mode, names, now = new Date()) {
  return {
    kind: STATE_KIND,
    version: STATE_VERSION,
    mode,
    names: [...names],
    startedAt: now.toISOString(),
    dataUpTo: {},
    stages: [],
  };
}

/**
 * The state of `path`, checked: its kind, version and mode, its names a list, its stages the first
 * stages of the mode in their order, each once and none skipped (a resume never runs past a
 * stage, such as the fence, that did not finish); its `partial`, the pairs a stopped stage had done, is of
 * the stage that comes next. Throws a StandbyError naming what is wrong.
 */
export function readState(path, mode) {
  const refuse = (why) => new StandbyError('STATE', `the state file ${path} ${why}`);
  if (!existsSync(path)) throw refuse('does not exist; there is no switch to resume');
  let state;
  try {
    state = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw refuse('cannot be read as JSON');
  }
  if (state?.kind !== STATE_KIND || state.version !== STATE_VERSION) {
    throw refuse('is not a state file of this version of standby:switch');
  }
  if (state.mode !== mode) {
    throw refuse(
      `records a ${state.mode} switch, not a ${mode} one; run it with --${state.mode} --resume, or give another --state`,
    );
  }
  if (!Array.isArray(state.names) || !state.names.every((n) => typeof n === 'string')) {
    throw refuse('has no list of names');
  }
  if (!Array.isArray(state.stages)) throw refuse('has no list of stages');
  if (
    ![undefined, true].includes(state.registry) ||
    !['undefined', 'string'].includes(typeof state.region) ||
    (state.registry && !(Array.isArray(state.lost) && Array.isArray(state.registered))) ||
    !(state.notes === undefined || Array.isArray(state.notes))
  ) {
    throw refuse('has a part for the registry that is not one');
  }
  const ids = switchStages(mode, state);
  let last = -1;
  for (const stage of state.stages) {
    const at = ids.indexOf(stage?.id);
    if (at < 0) throw refuse(`records the unknown stage "${String(stage?.id).slice(0, 20)}"`);
    if (at <= last) throw refuse('records its stages out of order or twice');
    last = at;
  }
  state.stages.forEach((stage, i) => {
    if (stage.id !== ids[i]) throw refuse(`skips the stage "${ids[i]}"`);
  });
  const { partial } = state;
  if (partial !== undefined) {
    const id = ids[state.stages.length];
    const result = partial?.result;
    if (
      partial?.id !== id ||
      id === 'preflight' ||
      !Object.hasOwn(STAGE_FNS, id) ||
      typeof result !== 'object' ||
      result === null ||
      !Object.keys(result).every((name) => state.names.includes(name))
    ) {
      throw refuse('has a part of a stage that is not the next one');
    }
  }
  if (typeof state.dataUpTo !== 'object' || state.dataUpTo === null) state.dataUpTo = {};
  return state;
}

/** The index in `switchStages` of the stage after the last one `state` finished. */
function nextStage(state) {
  const ids = switchStages(state.mode, state);
  const last = state.stages.at(-1);
  return last ? ids.indexOf(last.id) + 1 : 0;
}

/**
 * Writes `state` to `path`: the first time with `create` (fails when the file exists, so two runs
 * never share one), then through a temporary file and a rename, so a stop never leaves half a file.
 */
function writeState(path, state, { create }) {
  const text = `${JSON.stringify(state, null, 2)}\n`;
  if (create) {
    writeFileSync(path, text, { flag: 'wx', mode: 0o600 });
    return;
  }
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, text, { mode: 0o600 });
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}

// ---------- helpers of the stages ----------

/** One `standby.beat()` on the primary of `pair` as erp_replicator: `{ seq, beatAt }`. */
async function beat(pair, ctx) {
  const sql = ctx.connect(requireSource(pair), APP);
  try {
    const [row] =
      await sql`select seq::pg_catalog.text as seq, beat_at as "beatAt" from standby.beat()`;
    if (!row) throw new StandbyError('BEAT', `the primary of "${pair.name}" has no heartbeat row`);
    return { seq: BigInt(row.seq), beatAt: row.beatAt };
  } finally {
    await closeDb(sql);
  }
}

/** `run(primary, source)`: the primary of `pair` as erp_migrator and through its source URL. */
async function withBoth(pair, ctx, run) {
  const primary = ctx.connect(pair.primaryUrl, APP);
  const source = ctx.connect(requireSource(pair), APP);
  try {
    return await run(primary, source);
  } finally {
    await Promise.all([closeDb(primary), closeDb(source)]);
  }
}

/** Waits until the standby's heartbeat has reached `seq`; the heartbeat row it then holds. */
async function waitForBeat(replicator, pair, seq, timeoutMs, what) {
  try {
    return await waitFor(
      async () => {
        const [row] = await replicator`
          select seq::pg_catalog.text as seq, beat_at as "beatAt" from standby.heartbeat where id = 1`;
        return row && BigInt(row.seq) >= seq ? row : false;
      },
      { timeoutMs, intervalMs: 100, label: `${what} of "${pair.name}" to reach the standby` },
    );
  } catch (e) {
    throw new StandbyError('TIMEOUT', e instanceof Error ? e.message : String(e));
  }
}

async function subscriptionProgress(replicator, pairName) {
  const [row] = await replicator`
    select s.subenabled as enabled,
           count(r.srrelid)::pg_catalog.int4 as total,
           count(r.srrelid) filter (where r.srsubstate = 'r')::pg_catalog.int4 as ready
      from pg_catalog.pg_subscription s
      left join pg_catalog.pg_subscription_rel r on r.srsubid = s.oid
     where s.subname = ${subscriptionName(pairName)}
       and s.subdbid = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())
     group by s.subenabled`;
  return row ?? null;
}

/** The tables the standby should copy that the pair's subscription does not fill, read on the standby. */
async function uncopiedTables(replicator, pairName) {
  const rows = await replicator`
    select n.nspname || '.' || c.relname as name
      from pg_catalog.pg_subscription_rel r
      join pg_catalog.pg_subscription s on s.oid = r.srsubid
      join pg_catalog.pg_class c on c.oid = r.srrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where s.subname = ${subscriptionName(pairName)}`;
  const copied = new Set(rows.map((r) => r.name));
  return (await standbyTables(replicator)).filter((t) => !copied.has(t));
}

/** The first names of a list, and how many more. */
const someOf = (list) =>
  `${list.slice(0, 5).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}`;

/** Refuses unless `standby.state` read over `sql` is role `standby` (or one of `roles`) of `pair`. */
async function assertRole(sql, pair, roles, what) {
  const [state] = await sql`select role, pair from standby.state where id = 1`;
  if (state && roles.includes(state.role) && state.pair === pair.name) return state;
  throw new StandbyError(
    'NOT_A_STANDBY',
    `the standby of "${pair.name}" is not this pair's ${what} (standby.state.role is ` +
      `${state?.role ?? 'none'}${state?.pair ? ` of "${state.pair}"` : ''}); nothing was changed there`,
  );
}

// ---------- the stages ----------

/**
 * The mark of a `standby:migrate` run that has not finished on the pair's standby (seeds.mjs), read
 * now because the detach drops it with the subscription: null without one. A planned switch
 * refuses; a disaster switch goes on, also when the mark cannot be read, and its report names it.
 */
async function readSeeds(replicator, pair, ctx) {
  let seeds;
  try {
    seeds = await pendingSeeds(replicator, pair.name);
  } catch (e) {
    if (ctx.mode === 'planned') throw e;
    return { phase: 'unreadable', files: [], reason: cleanError(e, ctx.clean).message };
  }
  if (!seeds || ctx.mode !== 'planned') return seeds;
  const what =
    seeds.phase === 'purged'
      ? `lacks rows its applied migrations seed (${seeds.files.join(', ') || 'no file named'})`
      : 'holds seed rows of its own that the run has not removed';
  throw new StandbyError(
    'SEEDS',
    `a migration run has not finished on the standby of "${pair.name}", which ${what}; run pnpm standby:migrate, then switch`,
  );
}

/**
 * What the preflight of a run over the registry adds: a registered pair's standby is the database of its
 * id, its other sealed credentials log in there (`checkStandbyLogins`), and its roles are what the gate
 * of the registry asks (`standbyRoleItems`); nobody used them before, and after the switch every request
 * does. Returns the standby's own time, by which `open` tells a side
 * this run opened from one that was a primary before.
 */
async function assertRegistered(standby, pair, ctx) {
  if (pair.registered) {
    const [own] = await standby`select value from hosting.settings where key = 'database_id'`;
    if (own?.value !== pair.databaseId) {
      throw new StandbyError(
        'PREFLIGHT',
        `the standby of "${pair.name}" ${own ? `says it is the database ${own.value}` : 'holds no id of its own'}, not ${pair.databaseId}`,
      );
    }
    const problems = [
      ...(await checkStandbyLogins(pair, ctx.clean)),
      ...(await standbyRoleItems(pair, standby)),
    ];
    if (problems.length > 0) {
      throw new StandbyError(
        'LOGIN',
        `${problems.join('; ')} (pnpm standby:check --registry tries them)`,
      );
    }
  }
  const [{ now }] = await standby`select pg_catalog.clock_timestamp() as now`;
  return iso(now);
}

/** Stage `preflight` of one pair; with `ctx.readOnly` (`--dry-run`) it does not beat. */
async function preflight(pair, ctx) {
  const standby = ctx.connect(pair.standbyUrl, APP);
  const replicator = ctx.connect(pair.replicatorUrl, APP);
  try {
    await assertSameDatabase(pair.name, standby, replicator);
    await assertRole(standby, pair, ['standby'], 'standby');
    const sub = await subscriptionProgress(replicator, pair.name);
    if (!sub) {
      throw new StandbyError(
        'PREFLIGHT',
        `the standby of "${pair.name}" has no subscription ${subscriptionName(pair.name)}; it holds no copy to switch to`,
      );
    }
    if (sub.total === 0 || sub.ready < sub.total) {
      throw new StandbyError(
        'PREFLIGHT',
        `the first copy of "${pair.name}" has not finished (${sub.ready} of ${sub.total} tables); the standby is incomplete`,
      );
    }
    const seenAt = ctx.registry && (await assertRegistered(standby, pair, ctx));
    const seeds = await readSeeds(replicator, pair, ctx);
    const uncopied = await uncopiedTables(replicator, pair.name);
    let status;
    if (ctx.mode === 'planned' && !ctx.readOnly) {
      const items = await checkPairRoles(pair, ctx.clean);
      if (items.length > 0) throw new StandbyRoleError(items);
      await withBoth(pair, ctx, (primary, source) =>
        assertSourceIsPrimary(pair.name, primary, source),
      );
      const { seq } = await beat(pair, ctx);
      await waitForBeat(replicator, pair, seq, ctx.waits.preflightBeatMs, 'the preflight beat');
      status = await standbyStatus(pair, { clean: ctx.clean, beatIntervalSeconds: 0 });
    } else {
      // In a disaster the primary only adds a word to the state file: it is not waited for as long as
      // the driver would. The data-up-to time is the standby's.
      const primaryUrl =
        ctx.mode === 'disaster'
          ? answeringWithin(pair.primaryUrl, SIDE_TIMEOUT_MS / 1000)
          : pair.primaryUrl;
      status = await standbyStatus({ ...pair, primaryUrl }, { clean: ctx.clean });
    }
    if (ctx.mode === 'planned') {
      if (status.state !== 'streaming') {
        throw new StandbyError(
          'PREFLIGHT',
          `the pair "${pair.name}" is ${status.state}, not streaming${status.error ? ` (${status.error})` : ''}; a planned switch needs both sides`,
        );
      }
      // The heartbeat streams although a table does not: its rows would be missing after the switch.
      const lacks = [
        status.behind.length > 0
          ? `lacks migrations of its primary (${someOf(status.behind)})`
          : '',
        uncopied.length > 0 ? `does not copy ${someOf(uncopied)}` : '',
        status.unpublished.length > 0
          ? `gets nothing of ${someOf(status.unpublished)}, which the primary does not publish`
          : '',
      ].filter(Boolean);
      if (lacks.length > 0) {
        throw new StandbyError(
          'PREFLIGHT',
          `the standby of "${pair.name}" ${lacks.join(' and ')}; run pnpm standby:migrate, then switch`,
        );
      }
      if (
        !ctx.readOnly &&
        (status.lagSeconds === null || status.lagSeconds > PLANNED_LAG_LIMIT_SECONDS)
      ) {
        throw new StandbyError(
          'LAG',
          `the lag of "${pair.name}" is ${status.lagSeconds ?? 'unknown'} s, over the ${PLANNED_LAG_LIMIT_SECONDS} s of a planned switch`,
        );
      }
    }
    return {
      dataUpTo: status.dataUpTo,
      lagSeconds: status.lagSeconds,
      state: status.state,
      subscription: sub.enabled ? 'enabled' : 'disabled',
      ...(seeds ? { seeds } : {}),
      ...(uncopied.length > 0 ? { uncopied } : {}),
      ...(seenAt ? { seenAt } : {}),
    };
  } finally {
    await Promise.all([closeDb(standby), closeDb(replicator)]);
  }
}

/**
 * Stage `fence` of one pair: `{ result: 'fenced', ended }`. In disaster mode a fence that did not
 * succeed does not stop the switch: `unreachable` only when no server answered, else `failed` (the
 * old primary is there and may still take writes), both with the cleaned reason. It waits its full time
 * also for a side the preflight found silent: one that answers late would else go on taking writes. Who is
 * `unreachable` here is one of `ctx.silent` for the later stages.
 */
async function fence(pair, ctx) {
  const label = `the old primary of "${pair.name}"`;
  const sql = ctx.connect(pair.primaryUrl, APP);
  let answered = false;
  const work = async () => {
    await sql`select 1`;
    answered = true;
    await sql.begin((tx) => fenceDatabase(tx, label));
    const ended = await endApplicationBackends(sql, label, ctx.waits.terminateMs);
    return { result: 'fenced', ended };
  };
  try {
    if (ctx.mode === 'planned') return await work();
    let expired = false;
    try {
      return await withDeadline(ctx.waits.fenceMs, `the fence of ${label}`, work, () => {
        expired = true;
        return closeDb(sql);
      });
    } catch (e) {
      const nobody = !answered && (expired || noServerAnswered(e));
      if (nobody) ctx.silent?.add(pair.primaryUrl);
      return {
        result: nobody ? 'unreachable' : 'failed',
        reason: cleanError(e, ctx.clean).message,
      };
    }
  } finally {
    await closeDb(sql);
  }
}

// ---------- the cleanup of an old primary (design 2.9) ----------

/** The `CONNECT` grants of the database of `sql`, as one comparable text. */
async function connectAcl(sql) {
  const [row] = await sql`
    select coalesce(pg_catalog.string_agg(x::pg_catalog.text, ',' order by x::pg_catalog.text), '') as acl
      from pg_catalog.pg_database d
      cross join lateral pg_catalog.unnest(d.datacl) x
     where d.datname = pg_catalog.current_database()`;
  return row?.acl ?? '';
}

/**
 * Whether the database whose `standby.state` is `own` may be cleaned up as the old primary of the
 * pair `name`, while `other` is the state of the pair's standby in the same environment: `'clean'`,
 * or a StandbyError naming why nothing may change. Pure. The pair's standby must have been opened
 * as this pair's primary (no switch, no old primary); the database itself must be this pair's
 * `primary` that became one before the standby did (a database that became the primary later is the
 * live one: the variables were swapped too early), or already this pair's `standby` (cleaned
 * before: the cleanup is repeated and changes nothing that is in place). The rule is `sidesProblem`.
 */
export function cleanupDecision(name, own, other) {
  const refuse = (message) => new StandbyError('GUARD', `${message}; nothing was changed`);
  const roleOf = (row) => `${row?.role ?? 'none'}${row?.pair ? ` of "${row.pair}"` : ''}`;
  const problem = sidesProblem(name, own, other);
  if (problem === 'opened') {
    return refuse(
      `the standby of "${name}" has not been opened as the primary of this pair (standby.state.role is ` +
        `${roleOf(other)}): without a switch there is no old primary to clean up`,
    );
  }
  if (problem === 'left') {
    return refuse(
      `the primary of "${name}" is not this pair's old primary (standby.state.role is ${roleOf(own)})`,
    );
  }
  if (problem === 'newer') {
    return refuse(
      `the primary of "${name}" became this pair's primary after its standby did, so it is the live ` +
        'primary; run the cleanup before the variables are swapped, with the old primary as the primary',
    );
  }
  return 'clean';
}

/**
 * Drops the slot `erp_standby_<name>` of the database of `replicator` (erp_replicator, which has
 * REPLICATION) when it is there, waiting at most `timeoutMs` for a sender to let go of it; only that
 * slot, and only in this database. `'dropped'` or `'none'`. With `givenUp` (the retirement of a
 * standby) nobody is waited for: a sender still reading is ended, and the slots PostgreSQL made for
 * a first copy that never finished (`pg_<subscription>_sync_<table>_<system>`) go as well; a
 * database has one standby, so they are that standby's.
 */
export async function dropOldSlot(replicator, name, label, timeoutMs, { givenUp = false } = {}) {
  const slot = subscriptionName(name);
  let dropped = false;
  try {
    await waitFor(
      async () => {
        const rows = await replicator`
          select slot_name as "slotName", active, active_pid as pid
            from pg_catalog.pg_replication_slots
           where database = pg_catalog.current_database()
             and (slot_name = ${slot}
                  or (${givenUp} and slot_name ~ '^pg_[0-9]+_sync_[0-9]+_[0-9]+$'))`;
        for (const r of rows) {
          if (!r.active) {
            await replicator`select pg_catalog.pg_drop_replication_slot(${r.slotName})`;
            dropped = true;
          } else if (givenUp) {
            await replicator`select pg_catalog.pg_terminate_backend(${r.pid})`;
          }
        }
        return rows.every((r) => !r.active);
      },
      { timeoutMs, intervalMs: 200, label: `the slot ${slot} of ${label} to be free` },
    );
  } catch (e) {
    throw new StandbyError(
      'SLOT',
      `${e instanceof Error ? e.message : String(e)}; the rest of the cleanup is done, run it again`,
    );
  }
  return dropped ? 'dropped' : 'none';
}

/**
 * The cleanup of the old primary of the pair `name` (design 2.9): `url` reaches it as erp_migrator,
 * `replicatorUrl` as erp_replicator (STANDBY_SOURCE_URLS: the slot needs REPLICATION), `standbyUrl`
 * the pair's standby as erp_migrator (only read). After `cleanupDecision` allows it, in one
 * transaction on the old primary that re-reads its role: the fence of stage `fence`
 * (`fenceDatabase`), the publication `erp_standby` dropped, `standby.state.role = 'standby'` (fenced
 * and to be rebuilt as a standby: `standby:init --rebuild` accepts it). Then the backends of the
 * application roles ended (`endApplicationBackends`) and the slot `erp_standby_<name>` dropped. Returns
 * `{ result: 'cleaned' | 'unchanged', fence: 'fenced' | 'already', ended, publication:
 * 'dropped' | 'none', slot: 'dropped' | 'none', role: 'standby', was }`. `ctx`: `connect`, `waits`
 * (`terminateMs`, `slotMs`). Repeat-safe.
 */
export async function cleanOldPrimary({ name, url, replicatorUrl, standbyUrl }, ctx) {
  const label = `the old primary of "${name}"`;
  const waits = { ...DEFAULT_WAITS, ...ctx.waits };
  const old = ctx.connect(url, APP);
  const replicator = ctx.connect(replicatorUrl, APP);
  const standby = ctx.connect(standbyUrl, APP);
  try {
    await assertSourceIsPrimary(name, old, replicator);
    const read = (sql) =>
      sql`select role, pair, changed_at as "changedAt" from standby.state where id = 1`;
    const [[own], [other]] = await Promise.all([read(old), read(standby)]);
    const decision = cleanupDecision(name, own, other);
    if (decision instanceof Error) throw decision;
    const done = await old.begin(async (tx) => {
      const [state] = await tx`select role, pair from standby.state where id = 1 for update`;
      if (!state || state.role !== own.role || state.pair !== name) {
        throw new StandbyError(
          'GUARD',
          `the role of ${label} changed while the cleanup ran; nothing was changed`,
        );
      }
      const before = await connectAcl(tx);
      await fenceDatabase(tx, label);
      const after = await connectAcl(tx);
      await stopBeats(tx);
      const published = await publicationExists(tx);
      if (published) await tx.unsafe(`drop publication ${quoteIdent(PUBLICATION)}`);
      await tx`
        update standby.state set role = 'standby', pair = ${name}, changed_at = now()
         where id = 1 and role <> 'standby'`;
      return {
        fence: before === after ? 'already' : 'fenced',
        publication: published ? 'dropped' : 'none',
      };
    });
    const ended = await endApplicationBackends(old, label, waits.terminateMs);
    const slot = await dropOldSlot(replicator, name, label, waits.slotMs);
    const changed =
      done.fence === 'fenced' ||
      done.publication === 'dropped' ||
      slot === 'dropped' ||
      ended > 0 ||
      own.role !== 'standby';
    return {
      result: changed ? 'cleaned' : 'unchanged',
      fence: done.fence,
      ended,
      publication: done.publication,
      slot,
      role: 'standby',
      was: own.role,
    };
  } finally {
    await Promise.all([closeDb(old), closeDb(replicator), closeDb(standby)]);
  }
}

/** One line of the outcome of `cleanOldPrimary`. */
export function describeCleanup(name, r) {
  if (r.result === 'failed')
    return `the cleanup of the old primary of "${name}" failed (${r.reason})`;
  if (r.result === 'unchanged') {
    return `the old primary of "${name}" was cleaned up already (fenced, no publication, no slot ${subscriptionName(name)}, role standby); nothing changed`;
  }
  return (
    `the old primary of "${name}" was cleaned up: fence ${r.fence === 'fenced' ? 'set' : 'in place'}, ` +
    `${r.ended} connection(s) ended, publication ${r.publication === 'dropped' ? 'dropped' : 'none'}, ` +
    `slot ${subscriptionName(name)} ${r.slot === 'dropped' ? 'dropped' : 'none'}, role standby (was ${r.was})`
  );
}

/**
 * Stage `final-beat` of one pair (planned): one beat after the fence, waited for. The connections of
 * the application roles are ended once more first: one that passed the server's `CONNECT` check just
 * before the fence shows in `pg_stat_activity` a moment later only, and would write past the beat.
 */
async function finalBeat(pair, ctx) {
  const started = Date.now();
  await withBoth(pair, ctx, async (primary, source) => {
    // Another database's beat would count as arrived at once: no wait, and rows lost.
    await assertSourceIsPrimary(pair.name, primary, source);
    await endApplicationBackends(
      primary,
      `the old primary of "${pair.name}"`,
      ctx.waits.terminateMs,
    );
  });
  const { seq, beatAt } = await beat(pair, ctx);
  const replicator = ctx.connect(pair.replicatorUrl, APP);
  try {
    await waitForBeat(replicator, pair, seq, ctx.waits.finalBeatMs, 'the final beat');
  } finally {
    await closeDb(replicator);
  }
  return {
    seq: String(seq),
    dataUpTo: iso(beatAt),
    arrivedAfterSeconds: seconds(Date.now() - started),
  };
}

/** Stage `detach` of one pair: the subscription dropped without its slot. */
async function detach(pair, ctx) {
  const replicator = ctx.connect(pair.replicatorUrl, APP);
  try {
    await assertRole(replicator, pair, ['standby'], 'standby');
    const slot = subscriptionName(pair.name);
    if (!(await subscriptionExists(replicator, pair.name))) {
      return { result: 'detached', slotLeft: slot, already: true };
    }
    const name = quoteIdent(slot);
    await replicator.unsafe(`alter subscription ${name} disable`).simple();
    await replicator.unsafe(`alter subscription ${name} set (slot_name = none)`).simple();
    await replicator.unsafe(`drop subscription ${name}`).simple();
    return { result: 'detached', slotLeft: slot };
  } finally {
    await closeDb(replicator);
  }
}

/** The new value of a sequence (design 2.7): past its column's values and its own by the margin. */
export function nextSequenceValue(
  { value, start, increment, columnMax, columnMin, owned },
  margin,
) {
  const step = BigInt(increment);
  const up = step > 0n;
  // BigInt values: Math.max and Math.min do not take them. The further of two, in the direction.
  const pick = (a, b) => {
    if (a === null) return b;
    if (b === null) return a;
    const bFurther = up ? b > a : b < a;
    return bFurther ? b : a;
  };
  const current = value === null ? null : BigInt(value);
  // A sequence never used has issued nothing: it counts as one step before its start.
  const own = current ?? BigInt(start) - step;
  if (!owned) return up ? own + UNOWNED_SEQUENCE_STEP : own - UNOWNED_SEQUENCE_STEP;
  const column = up ? columnMax : columnMin;
  const base = pick(own, column === null ? null : BigInt(column));
  const m = BigInt(margin);
  return up ? base + m : base - m;
}

/** Stage `sequences` of one pair, on the standby as erp_replicator. */
async function sequences(pair, ctx) {
  const replicator = ctx.connect(pair.replicatorUrl, APP);
  try {
    await assertRole(replicator, pair, ['standby'], 'standby');
    const rows = await replicator`
      select pg_catalog.quote_ident(s.schemaname) || '.' || pg_catalog.quote_ident(s.sequencename) as ident,
             s.last_value::pg_catalog.text as value, s.start_value::pg_catalog.text as start,
             s.increment_by::pg_catalog.text as increment,
             case when a.attname is null then null
                  else pg_catalog.quote_ident(tn.nspname) || '.' || pg_catalog.quote_ident(t.relname) end as "tableIdent",
             case when a.attname is null then null else pg_catalog.quote_ident(a.attname) end as "columnIdent"
        from pg_catalog.pg_sequences s
        join pg_catalog.pg_namespace sn on sn.nspname = s.schemaname
        join pg_catalog.pg_class c on c.relnamespace = sn.oid and c.relname = s.sequencename and c.relkind = 'S'
        left join pg_catalog.pg_depend d
          on d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass and d.objid = c.oid
         and d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass and d.refobjsubid > 0
         and d.deptype in ('a', 'i')
        left join pg_catalog.pg_class t on t.oid = d.refobjid
        left join pg_catalog.pg_namespace tn on tn.oid = t.relnamespace
        left join pg_catalog.pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
       where s.schemaname not in ('pg_catalog', 'information_schema')
       order by 1`;
    let owned = 0;
    let unowned = 0;
    for (const row of rows) {
      let columnMax = null;
      let columnMin = null;
      if (row.columnIdent) {
        // Row security off: an error, never a silently smaller maximum, if any row were hidden.
        const [range] = await replicator.begin(async (tx) => {
          await tx`set local row_security = off`;
          return tx.unsafe(
            `select max(${row.columnIdent})::pg_catalog.text as max, min(${row.columnIdent})::pg_catalog.text as min from ${row.tableIdent}`,
          );
        });
        columnMax = range?.max ?? null;
        columnMin = range?.min ?? null;
        owned += 1;
      } else {
        unowned += 1;
      }
      const target = nextSequenceValue(
        { ...row, columnMax, columnMin, owned: Boolean(row.columnIdent) },
        ctx.sequenceMargin,
      );
      await replicator`select pg_catalog.setval(${row.ident}::pg_catalog.regclass, ${String(target)}::pg_catalog.int8, true)`;
    }
    return { owned, unowned, margin: ctx.sequenceMargin };
  } finally {
    await closeDb(replicator);
  }
}

/**
 * The re-check of a planned `open`: the old primary still refuses every application role, so the
 * fence cannot have been skipped. `'fenced'`, or `'unreachable'` when no server answers there and
 * this switch recorded the pair as fenced: the revoke is a committed catalog change, the
 * connections had ended and the final beat arrived after it, so nothing can be written there, also
 * once that server is back. Everything else refuses the opening.
 */
async function recheckOldPrimary(pair, ctx) {
  const primary = ctx.connect(pair.primaryUrl, APP);
  try {
    try {
      await primary`select 1`;
    } catch (e) {
      if (ctx.fenced?.has(pair.name) && noServerAnswered(e)) {
        ctx.silent?.add(pair.primaryUrl);
        return 'unreachable';
      }
      throw e;
    }
    const still = await openApplicationRoles(primary);
    if (still.length > 0) {
      throw new StandbyError(
        'FENCE',
        `the old primary of "${pair.name}" lets ${still.join(', ')} connect again; the standby was not opened`,
      );
    }
    return 'fenced';
  } finally {
    await closeDb(primary);
  }
}

/** Stage `open` of one pair, in one transaction on the standby as erp_migrator. */
async function open(pair, ctx) {
  const recheck = ctx.mode === 'planned' ? await recheckOldPrimary(pair, ctx) : undefined;
  const standby = ctx.connect(pair.standbyUrl, APP);
  let openedAt;
  try {
    await standby.begin(async (tx) => {
      const [state] = await tx`
        select role, pair, changed_at as "changedAt" from standby.state where id = 1 for update`;
      if (!state || state.pair !== pair.name || !['standby', 'primary'].includes(state.role)) {
        throw new StandbyError(
          'NOT_A_STANDBY',
          `the standby of "${pair.name}" is not this pair's standby (standby.state.role is ${state?.role ?? 'none'}); it was not opened`,
        );
      }
      // A stop before the state file was written: this run opened it. A side that was the primary before
      // the run began is the old one (the variables were changed meanwhile), and so is one that became a
      // standby since (another switch and its way back).
      const seenAt = ctx.registry && ctx.recorded('preflight', pair.name)?.seenAt;
      if (ctx.registry && !stillItsStandby(pair.name, state, seenAt)) {
        throw new StandbyError(
          'NOT_A_STANDBY',
          `the standby of "${pair.name}" ${state.role === 'primary' ? 'was a primary before' : 'became a standby after'} this switch began: it is not the side the switch started with; it was not opened`,
        );
      }
      if (await subscriptionExists(tx, pair.name)) {
        throw new StandbyError(
          'OPEN',
          `the standby of "${pair.name}" still has its subscription; it was not opened`,
        );
      }
      const [{ db }] = await tx`select pg_catalog.current_database() as db`;
      await tx.unsafe(`grant connect on database ${quoteIdent(db)} to public`);
      const [written] = await tx`
        update standby.state set role = 'primary', pair = ${pair.name}, changed_at = now() where id = 1
        returning changed_at as "changedAt"`;
      openedAt = iso(written?.changedAt);
      // Without the ownership of the database the grant is a warning and changes nothing.
      const mayConnect = await openApplicationRoles(tx);
      for (const [role, kind] of OPEN_CHECKED_ROLES) {
        const [found] = await tx`select 1 from pg_catalog.pg_roles where rolname = ${role}`;
        if (!found) {
          throw new StandbyError(
            'UNSAFE_ROLE',
            `the role ${role} does not exist at the standby of "${pair.name}"; it was not opened`,
          );
        }
        const reason = await unsafeRoleReason(tx, role, kind);
        if (reason) {
          throw new StandbyError(
            'UNSAFE_ROLE',
            `${role} is not a safe ${kind} role at the standby of "${pair.name}" (${reason}); it was not opened`,
          );
        }
        if (!mayConnect.includes(role)) {
          throw new StandbyError(
            'OPEN',
            `${role} may still not connect to the standby of "${pair.name}" (does erp_migrator own the database?); it was not opened`,
          );
        }
      }
    });
  } finally {
    await closeDb(standby);
  }
  const out = { result: 'opened', checked: OPEN_CHECKED_ROLES.map(([role]) => role) };
  // Which side this run opened, for the stages after `registry` turned the two round.
  if (ctx.registry) Object.assign(out, { side: 'standby', openedAt });
  if (recheck === 'unreachable') out.recheck = recheck;
  else if (ctx.mode === 'planned') {
    // Design 2.9: a planned switch cleans its old primary at once. The standby is open now and the
    // old primary fenced (checked above), so a failure here is recorded and reported, not fatal.
    try {
      out.oldPrimary = await cleanOldPrimary(
        {
          name: pair.name,
          url: pair.primaryUrl,
          replicatorUrl: requireSource(pair),
          standbyUrl: pair.standbyUrl,
        },
        ctx,
      );
    } catch (e) {
      out.oldPrimary = { result: 'failed', reason: cleanError(e, ctx.clean).message };
    }
  }
  return out;
}

/** The stage functions, by id; `runSwitch({ stageFns })` replaces any of them (tests). */
export const STAGE_FNS = Object.freeze({
  preflight,
  fence,
  'final-beat': finalBeat,
  detach,
  sequences,
  open,
  registry: swapPair,
});

// ---------- the plan and the report ----------

/** The lines of the plan of a switch; no connection is needed. */
export function planLines({
  mode,
  names,
  statePath,
  sequenceMargin,
  resumeAt,
  driver,
  hosting,
  registry,
}) {
  const targets = hosting?.targets ?? [];
  const none = 'no hosting target: recorded as skipped';
  const unasked = targets.filter((t) => t.healthUrl === undefined).map((t) => t.name);
  const each = {
    preflight:
      mode === 'planned'
        ? `erp_migrator and erp_replicator reach each standby, which is a standby with its subscription; one beat on each primary reaches its standby and the lag is at most ${PLANNED_LAG_LIMIT_SECONDS} s`
        : 'erp_migrator and erp_replicator reach each standby, which is a standby with its subscription; data up to the last beat each holds',
    fence:
      mode === 'planned'
        ? 'each old primary refuses every role but erp_migrator, erp_replicator and erp_backup and their connections end (required)'
        : `each old primary refuses the application roles and their connections end (best effort, ${DEFAULT_WAITS.fenceMs / 1000} s a pair)`,
    'final-beat': `one beat after the fence reaches each standby (at most ${DEFAULT_WAITS.finalBeatMs / 1000} s)`,
    detach: 'each standby drops its subscription; the slot stays on the old primary',
    sequences: `each sequence moves past its column's maximum plus ${sequenceMargin} (unowned: its value plus ${UNOWNED_SEQUENCE_STEP})`,
    open:
      mode === 'planned'
        ? 'each standby accepts the application roles and becomes the primary; erp_client and erp_admin pass the role safety check; each old primary is cleaned up (publication and slot dropped, role standby)'
        : 'each standby accepts the application roles and becomes the primary; erp_client and erp_admin pass the role safety check',
    registry:
      "each registered pair's credentials, host and provider_ref change places with its standby's on the platform's primary of now, after they were proven on the opened side; the row of every switched pair says switched",
    hosting:
      targets.length > 0
        ? `${targets.map((t) => `${t.name} (${t.driver}${t.hostingRegion ? `, stays in ${t.hostingRegion}` : ''})`).join(', ')} get the new database settings and a redeploy in ${hosting.region ?? 'the region next to the standby'}`
        : none,
    after:
      targets.length > 0
        ? 'the commands of STANDBY_AFTER_SWITCH that package.json has run with the new settings'
        : registry
          ? 'the commands of STANDBY_AFTER_SWITCH that package.json has run with the environment of this command'
          : none,
    health:
      targets.length > 0
        ? `each target's health check answers 200 within ${DEFAULT_HOSTING_WAITS.healthMs / 1000} s${unasked.length > 0 ? `; ${unasked.join(', ')} without one: ${NO_HEALTH_LINE}` : ''}`
        : none,
    report: 'the data each pair holds, the fence and the time of each stage',
  };
  const ids = switchStages(mode, { registry: registry !== undefined });
  const lines = [
    `standby:switch: the plan of a ${mode} switch of ${names.join(', ')}${registry ? ` (${regionOf(registry)})` : ''}`,
  ];
  ids.forEach((id, i) => {
    const done = resumeAt !== undefined && i < resumeAt ? ' (done)' : '';
    lines.push(`  ${i + 1}. ${id}${done}: ${each[id]}`);
  });
  for (const line of lostLines(registry?.lost)) lines.push(`  ${line}`);
  for (const line of registry?.notes ?? []) lines.push(`  ${line}`);
  for (const { line } of hosting?.leftOut ?? []) lines.push(`  ${line}`);
  for (const t of targets) {
    if (t.cleared?.length > 0) lines.push(`  ${clearedLine(t.name, t.cleared)}`);
  }
  if (driver && targets.length === 0) {
    lines.push('  hosting driver: none used (no hosting target)');
  }
  if (mode === 'disaster') {
    lines.push(
      '  Lost data: changes made on the old primary after its data-up-to time are not on the standby',
    );
  }
  lines.push(`  state file: ${statePath}`);
  return lines;
}

const regionOf = ({ region }) => (region === undefined ? 'every region' : `region ${region}`);

/** One line for each database that a switch over the registry leaves where it is. */
function lostLines(lost) {
  return (lost ?? []).map(({ databaseId, reason, switched }) =>
    switched
      ? `left out: ${databaseId}: ${reason}`
      : `lost: ${databaseId} is not switched and stays on its old side: ${reason}`,
  );
}

/**
 * What the swap leaves to be done for the databases `names` of the registry: their credentials are others
 * than the gate looked at, so it has to pass again (`swapStandbyCredentials`). None without one.
 */
function gateLines(names) {
  if (names.length === 0) return [];
  const ids = names.map((name) => databaseIdOf({ name }));
  const command = `pnpm db:databases set --id ${ids.length === 1 ? ids[0] : '<id>'} --state active`;
  return [
    `the gate of ${ids.join(', ')} ends with the swap: a database that is open goes on serving, but staff cannot open a closed one again until it has passed: ${command}${ids.length === 1 ? '' : ', for each of them'} (with the key rings of its credentials in the shell)`,
  ];
}

/** What it means that the registry has no credential of `role` for the database of `name` any more. */
function withoutRole(name, role) {
  const what =
    role === 'dispatch'
      ? `no jobs run for ${name}`
      : role === 'backup'
        ? `${name} has no nightly copy now`
        : `nothing reaches ${name} as erp_${role}`;
  return `${what}: its new primary has no credential for role ${role} in the registry (pnpm db:databases set-credential)`;
}

/** What the report says of the stage `registry` and of what a run over the registry left out. */
function registryLines(state) {
  if (!state.registry) return [];
  const stage = state.stages.find((s) => s.id === 'registry');
  const { swapped, names } = swapsOf(state);
  const lines = [
    `registry (${regionOf(state)}): ${swapped.length > 0 ? `${swapped.join(', ')} swapped` : 'no registered database swapped'} in ${seconds(stage?.ms ?? 0)} s`,
    ...lostLines(state.lost),
  ];
  for (const name of names) {
    for (const role of stage.result[name].missing ?? []) lines.push(withoutRole(name, role));
  }
  lines.push(...gateLines(swapped));
  const old = names.filter((name) => stage.result[name].backup);
  if (old.length > 0) {
    lines.push(
      `BACKUP_DATABASES still names the old side of ${old.join(', ')}: change it, or the nightly copy goes on copying a closed database`,
    );
  }
  return lines;
}

/** The pairs of the finished stage `registry`, and those of them whose credentials changed places. */
function swapsOf(state) {
  const result = state.stages.find((s) => s.id === 'registry')?.result ?? {};
  const names = state.names.filter((name) => result[name]);
  const swapped = names.filter((name) => ['swapped', 'unchanged'].includes(result[name].result));
  return { names, swapped };
}

/** What an operator reads of an old primary whose fence failed: a server answered there. */
const STILL_WRITES = 'it is up and may still take writes, so stop its writers now';

/** The line of a migration run that had not finished on the standby a disaster switch opened. */
function describeSeeds(name, { phase, files, reason }) {
  const named = files?.length > 0 ? files.join(', ') : 'none recorded';
  if (phase === 'purged') {
    return `The standby of "${name}" lacks rows its applied migrations seed: a run of standby:migrate had removed them and not finished. Add the rows of these files by hand: ${named}.`;
  }
  if (phase === 'migrating') {
    return `A run of standby:migrate had not finished on the standby of "${name}"; it may lack migrations of that run (pnpm db:migrate applies them to the new primary). Files whose seed rows may be missing: ${named}.`;
  }
  return `Whether a run of standby:migrate had finished on the standby of "${name}" could not be read (${reason ?? 'unknown'}): compare the rows its latest migrations seed.`;
}

/** The last lines of the report: what the hosting stages left for the operator to do. */
function targetWarnings(state) {
  const stage = (id) => state.stages.find((s) => s.id === id);
  const lines = [];
  for (const [entry, r] of Object.entries(stage('after')?.result ?? {})) {
    if (r?.result !== 'failed') continue;
    lines.push(
      `  after ${entry} failed (${r.reason}): waiting jobs of that region may not run until it has; with DATABASE_SECRET_KEYS set, run: ${r.byHand}`,
    );
  }
  const hosting = stage('hosting');
  const health = stage('health');
  for (const name of Object.keys(hosting?.result ?? {})) {
    if (!health || health.status === 'skipped' || Object.hasOwn(health.result, name)) continue;
    lines.push(
      `  ${name} was switched, but a later run left it out: check its health, and run jobs:rebuild with its APP_REGION and platform database.`,
    );
  }
  for (const [name, why] of Object.entries(hosting?.notSwitched ?? {})) {
    lines.push(
      `  ${name} was not switched: ${why}. If its project exists, it still uses the old database: set its new values there and redeploy it by hand.`,
    );
  }
  return lines;
}

/** One line per pair, the totals and the warnings of a finished switch. */
export function reportOf(state) {
  const timed = state.stages.filter((s) => s.id !== 'report');
  const totalSeconds = seconds(timed.reduce((sum, s) => sum + (s.ms ?? 0), 0));
  const pauseSeconds = seconds(
    timed.filter((s) => PAUSE_STAGES.has(s.id)).reduce((sum, s) => sum + (s.ms ?? 0), 0),
  );
  const fenceStage = state.stages.find((s) => s.id === 'fence');
  const lines = [`standby:switch report: ${state.mode} switch of ${state.names.join(', ')}`];
  const unfenced = [];
  for (const name of state.names) {
    const fenced = fenceStage?.result?.[name]?.result ?? 'not run';
    if (fenced !== 'fenced') unfenced.push(name);
    const times = timed.map((s) => `${s.id} ${seconds(s.ms ?? 0)} s`).join(', ');
    lines.push(
      `  ${name}: mode ${state.mode}, data up to ${state.dataUpTo[name] ?? 'unknown'}, fence ${fenced}; ${times}; total ${totalSeconds} s`,
    );
  }
  lines.push(
    state.mode === 'planned'
      ? `  total ${totalSeconds} s; the platform paused ${pauseSeconds} s (fence to hosting)`
      : `  total ${totalSeconds} s`,
  );
  if (state.mode === 'disaster') {
    lines.push(
      '  Lost data: changes made on the old primary after its data-up-to time may be lost, and a gap-free counter ' +
        '(an invoice series) may issue again a number issued after that time; compare the documents sent after it ' +
        "with the provider's copies (email, e-invoicing) before resuming numbered work.",
    );
  }
  for (const name of unfenced) {
    const { result, reason } = fenceStage?.result?.[name] ?? {};
    lines.push(
      result === 'failed'
        ? `  The old primary of "${name}" was not fenced (the fence failed${reason ? `: ${reason}` : ''}): ${STILL_WRITES}, and clean it up before it serves again.`
        : `  The old primary of "${name}" was not fenced: keep it from taking writes when it comes back, and clean it up before it serves again.`,
    );
  }
  const preflightStage = state.stages.find((s) => s.id === 'preflight');
  for (const name of state.names) {
    const seeds = preflightStage?.result?.[name]?.seeds;
    if (seeds) lines.push(`  ${describeSeeds(name, seeds)}`);
    const uncopied = preflightStage?.result?.[name]?.uncopied;
    if (uncopied?.length > 0) {
      lines.push(
        `  The standby of "${name}" did not copy these tables, so their rows are missing there: ${uncopied.join(', ')}.`,
      );
    }
  }
  for (const line of registryLines(state)) lines.push(`  ${line}`);
  const hosting = state.stages.find((s) => s.id === 'hosting');
  for (const [target, r] of Object.entries(hosting?.result ?? {})) {
    lines.push(`  hosting ${target}: ${describe('hosting', r)}`);
  }
  for (const { line } of hosting?.leftOut ?? []) lines.push(`  ${line}`);
  for (const { line } of hosting?.cleared ?? []) lines.push(`  ${line}`);
  const opened = state.stages.find((s) => s.id === 'open');
  for (const name of state.names) {
    // The registry has turned its pairs round already; for the environment's the operator does it later.
    const registered = state.registered?.includes(name);
    const cleanup = `pnpm standby:cleanup ${registered ? '--registry ' : ''}--old-primary ${name}`;
    const cleaned = opened?.result?.[name]?.oldPrimary;
    if (cleaned && cleaned.result !== 'failed') {
      lines.push(`  ${describeCleanup(name, cleaned)}.`);
      continue;
    }
    if (cleaned) lines.push(`  ${describeCleanup(name, cleaned)}.`);
    if (opened?.result?.[name]?.recheck === 'unreachable') {
      lines.push(
        `  The old primary of "${name}" did not answer when the standby was opened; it had been fenced. Before it serves again, run: ` +
          cleanup,
      );
    }
    lines.push(
      `  The replication slot ${subscriptionName(name)} stays on the old primary of "${name}" until it is cleaned up: ` +
        `${cleanup}${state.mode === 'disaster' || opened?.result?.[name]?.recheck === 'unreachable' ? ' once it is back' : ''}${registered ? '' : ', before the variables are swapped'}.`,
    );
  }
  lines.push(...targetWarnings(state));
  return { lines, totalSeconds, pauseSeconds, unfenced };
}

/** What a KPI row says of the registry: the region, the swapped and the lost databases, the seconds. */
function kpiRegistry(state) {
  if (!state.registry) return '';
  const stage = state.stages.find((s) => s.id === 'registry');
  const lost = state.lost.filter((l) => !l.switched).map((l) => l.databaseId);
  return `; ${regionOf(state)}: ${swapsOf(state).swapped.join(', ') || 'none'} swapped in ${seconds(stage?.ms ?? 0)} s, lost ${lost.join(', ') || 'none'}`;
}

/** The KPI_LOG row of a finished switch: KSB2 (disaster) or KSB3 (planned). */
export function kpiRow(state, report, date, tag) {
  const names = state.names.join(', ');
  const upTo = `${state.names.map((n) => `${n} ${state.dataUpTo[n] ?? 'unknown'}`).join('; ')}${kpiRegistry(state)}`;
  if (state.mode === 'planned') {
    const met =
      report.pauseSeconds <= PLANNED_PAUSE_TARGET_SECONDS ? 'target met' : 'target missed';
    return `| ${date} | ${tag} | KSB3 | planned switch of ${names}: pause ${report.pauseSeconds} s, total ${report.totalSeconds} s | ${met} (at most ${PLANNED_PAUSE_TARGET_SECONDS} s); data up to ${upTo} |`;
  }
  const met = report.totalSeconds <= DISASTER_TARGET_SECONDS ? 'target met' : 'target missed';
  const failed = report.unfenced.filter(
    (n) => state.stages.find((s) => s.id === 'fence')?.result?.[n]?.result === 'failed',
  );
  const fence =
    report.unfenced.length === 0
      ? 'every old primary fenced'
      : `unfenced: ${report.unfenced.join(', ')}${failed.length > 0 ? ` (fence failed on ${failed.join(', ')}: ${STILL_WRITES})` : ''}`;
  return `| ${date} | ${tag} | KSB2 | disaster switch of ${names}: stages ${report.totalSeconds} s | ${met} (at most ${DISASTER_TARGET_SECONDS} s); data up to ${upTo}; ${fence} |`;
}

/** A short line of one stage's result of one pair. */
function describe(id, r) {
  if (r === null || typeof r !== 'object') return String(r);
  if (id === 'preflight') {
    return `data up to ${r.dataUpTo ?? 'unknown'}${r.lagSeconds === null || r.lagSeconds === undefined ? '' : `, lag ${r.lagSeconds} s`}${r.seeds ? `, a migration run has not finished there (${r.seeds.phase})` : ''}`;
  }
  if (id === 'fence') {
    return r.result === 'fenced'
      ? `fenced, ${r.ended ?? 0} connection(s) ended`
      : `${r.result}${r.reason ? ` (${r.reason})` : ''}${r.result === 'failed' ? `; ${STILL_WRITES}` : ''}`;
  }
  if (id === 'final-beat') return `beat ${r.seq} arrived after ${r.arrivedAfterSeconds} s`;
  if (id === 'sequences') return `${r.owned} owned and ${r.unowned} unowned sequence(s) moved`;
  if (id === 'hosting') {
    if (r.result === 'deployed') return `deployed in ${r.region} (${r.via})`;
    if (r.result === 'waiting')
      return `waiting for the operator (${(r.variables ?? []).join(', ')})`;
    return `${r.result} (${(r.variables ?? []).join(', ')})`;
  }
  if (id === 'health') {
    return r.result === 'none' ? r.line : `answered 200 after ${r.afterSeconds} s`;
  }
  if (id === 'after')
    return r.result === 'ran' ? `ran in ${r.seconds} s` : `${r.result} (${r.reason})`;
  if (id === 'registry') {
    const without = r.missing ? `, without ${r.missing.join(', ')}` : '';
    if (r.result === 'swapped') return `its credentials reach the opened side now${without}`;
    if (r.result === 'unchanged')
      return `its credentials reached the opened side already${without}`;
    return 'its row says switched';
  }
  if (id === 'open' && r.recheck) return `${r.result ?? 'done'}; old primary ${r.recheck}`;
  if (id === 'open' && r.oldPrimary) {
    const o = r.oldPrimary;
    return `${r.result ?? 'done'}; old primary ${o.result === 'failed' ? `cleanup failed (${o.reason})` : o.result}`;
  }
  return r.result ?? 'done';
}

// ---------- a run over the registry ----------

const nameOfId = (databaseId) => databaseId.replaceAll('_', '-');
const databaseIdOf = (pair) => pair.databaseId ?? pair.name.replaceAll('-', '_');

/**
 * What a new switch over the registry takes of `config` (`loadRegistryConfig`), of `names` when given:
 * `{ pairs, lost }`. A database that is no pair now is never switched: a planned switch refuses, a
 * disaster switch leaves it out with its reason.
 */
function choosePairs(config, mode, names) {
  const has = new Set(config.pairs.map((p) => p.databaseId));
  const why = new Map(config.lost.map((l) => [l.databaseId, { reason: l.reason }]));
  for (const databaseId of config.switched ?? []) {
    why.set(databaseId, {
      reason: 'its standby is the old side of an earlier switch until it is rebuilt',
      switched: true,
    });
  }
  for (const databaseId of config.unprotected) {
    if (!has.has(databaseId) && !why.has(databaseId)) {
      why.set(databaseId, { reason: 'it has no standby' });
    }
  }
  let lost = [...why].map(([databaseId, w]) => ({ databaseId, ...w }));
  if (names) {
    lost = lost.filter((l) => names.includes(nameOfId(l.databaseId)));
    const known = new Set([
      ...config.pairs.map((p) => p.name),
      ...lost.map((l) => nameOfId(l.databaseId)),
    ]);
    // A name that is neither: refused by the rule of every command, which does not repeat it.
    if (names.some((n) => !known.has(n))) selectPairs(config, names);
  }
  if (mode === 'planned' && lost.length > 0) {
    throw new StandbyConfigError(
      `a planned switch moves every database it is asked for, and not these: ${lost.map((l) => `${l.databaseId} (${l.reason})`).join('; ')}; nothing was changed`,
    );
  }
  const pairs = names ? config.pairs.filter((p) => names.includes(p.name)) : config.pairs;
  if (pairs.length === 0) {
    if (lost.length === 0) selectPairs(config);
    throw noneLeft(lost);
  }
  return { pairs, lost };
}

const noneLeft = (lost) =>
  new StandbyConfigError(
    `no database can be switched: ${lost.map((l) => `${l.databaseId} (${l.reason})`).join('; ')}; nothing was changed`,
  );

/**
 * The pairs a resumed switch over the registry goes on with: those the state file records, whatever else
 * the registry holds. After the stage `registry` their URLs are turned round, which no later stage uses;
 * before it, a pair that says `switched` was moved by another run, and its standby is the old side.
 */
function resumePairs(config, state) {
  const refuse = (why) => new StandbyError('STATE', `${why}; nothing was changed`);
  const byName = new Map(config.pairs.map((p) => [p.name, p]));
  const opened = state.stages.some((s) => s.id === 'open');
  return state.names.map((name) => {
    const pair = byName.get(name);
    if (!pair) {
      const reason = config.lost.find((l) => nameOfId(l.databaseId) === name)?.reason;
      throw refuse(
        `the pair "${name}" of this switch cannot be loaded (${reason ?? 'it is no pair of the environment or the registry now'})`,
      );
    }
    if (pair.registered !== state.registered.includes(name)) {
      throw refuse(
        `the pair "${name}" comes from ${pair.registered ? 'the registry' : 'the environment'} now, and did not when this switch began: the environment was changed`,
      );
    }
    if (!opened && pair.state === 'switched') {
      throw refuse(`another switch has moved "${name}" since this one stopped`);
    }
    return pair;
  });
}

/**
 * The read-only preflight of every pair before the plan of a disaster switch over the registry:
 * `{ pairs, lost, ms, startedAt, result }`. A pair that fails it, or gives no answer in time, is lost;
 * only the platform's pair is fatal, because without it no database is reached.
 */
async function lookAt(pairs, platformName, preflightFn, ctx) {
  const startedAt = new Date();
  const reasons = new Map();
  const seen = new Map();
  let fatal;
  const one = async (pair) => {
    if (fatal) return;
    try {
      const found = await withDeadline(ctx.waits.lookMs, `the preflight of "${pair.name}"`, () =>
        preflightFn(pair, ctx),
      );
      seen.set(pair.name, found);
    } catch (e) {
      const reason = cleanError(e, ctx.clean).message;
      if (pair.name === platformName) {
        fatal = new StandbyError(
          'PREFLIGHT',
          `the pair of the platform database, "${pair.name}", cannot be switched, and no database without it: ${reason}; nothing was changed`,
        );
        return;
      }
      // Where the apps look for a database of the environment is not the registry's to say.
      const hosted = pair.registered ? '' : '; give its SWITCH_ variables the address it has now';
      reasons.set(pair.name, `${reason}${hosted}`);
    }
  };
  await inParallel(pairs, LOOK_AT_ONCE, one);
  if (fatal) throw fatal;
  const lost = pairs
    .filter((p) => reasons.has(p.name))
    .map((p) => ({ databaseId: databaseIdOf(p), reason: reasons.get(p.name) }));
  const left = pairs.filter((p) => seen.has(p.name));
  const result = Object.fromEntries(left.map((p) => [p.name, seen.get(p.name)]));
  return { pairs: left, lost, result, startedAt, ms: Date.now() - startedAt.getTime() };
}

/**
 * The migrator's variables for the after-commands: the databases of the environment that are primaries
 * once this switch is through. A registered database is not among them: the swapped registry answers for
 * it, and a variable would win over that. `turned` names the pairs of this run whose variables the operator
 * has changed since it opened them: their primaries are the new ones already.
 */
function migratorEnvOf({ env, config, names, turned }) {
  const { pairs } = loadStandbyConfig(env);
  if (pairs.length === 0) return {};
  const { name: platformName, side } = config.platform;
  // Moved by an earlier switch, while the variables still name its old side.
  const before = (p) =>
    side === 'standby' &&
    (p.name === platformName || Boolean(config.switched?.includes(databaseIdOf(p))));
  return standbyEnv({
    pairs: pairs.map((p) =>
      !turned.has(p.name) && (names.includes(p.name) || before(p))
        ? p
        : { ...p, standbyUrl: p.primaryUrl },
    ),
  });
}

/** The reporting variables of `pairs`, for a region whose apps no target of the switch reaches. */
function unsetLine(pairs, region) {
  const names = pairs
    .filter((p) => p.name !== 'platform')
    .map((p) =>
      p.name === 'main'
        ? 'REPORTING_TENANT_DATABASE_URL'
        : `REPORTING_TENANT_DATABASE_URL_${databaseIdOf(p).toUpperCase()}`,
    );
  return `no hosting target ${region === undefined ? '' : `in region ${region} `}could be changed: unset ${names.join(', ')} by hand wherever it is set, because it names a copy of an old primary, then redeploy there`;
}

// ---------- the command ----------

/**
 * `pnpm standby:switch` as a function. `options`: `argv` (the command line), `env`, `log` (one line
 * a call), `connect(url, application)` (the connector of every connection a stage opens; default
 * `connectDb`), `stageFns` (stage functions by id, replacing the real ones), `targets` (the hosting
 * targets of design 2.8, default `[]`: the hosting stages are then recorded `skipped`), `hosting`
 * (`{ local, fetch, vercelBaseUrl, run, healthFetch }`: the function of the driver `local`, the
 * fetch and base URL of the Vercel driver, the command runner of the after-commands and the Vercel
 * fallback, the fetch of the health checks), `stopAfter` (a stage id: stop once it is recorded, as
 * if the run had been interrupted), `cwd` (where the default state file is), `root` (whose
 * docs/KPI_LOG.md `--log` appends to, and whose package.json and folder the after-commands use),
 * `waits` (deadlines, see DEFAULT_WAITS and DEFAULT_HOSTING_WAITS), `load` (replaces `commandConfig` for
 * a run over the registry). Returns the exit code: 0 when
 * the switch finished (or the dry run passed, or the switch recorded was finished already), 1 when
 * it was refused, not confirmed or stopped (a target of the driver `manual` waiting included), 2
 * for bad options.
 */
export async function runSwitch(options = {}) {
  const {
    argv = [],
    env = process.env,
    log = console.log,
    connect: connectWith = connectDb,
    stageFns = {},
    targets = [],
    hosting: hostingOptions = {},
    stopAfter,
    cwd = process.cwd(),
    root = repoRoot,
    waits = {},
    load = commandConfig,
  } = options;
  let clean = standbyCleaner(env);
  const say = (line) => log(clean(String(line)));
  const args = parseSwitchArgs(argv, say);
  if (!args) return 2;
  const { mode } = args;
  // The URLs of the old sides that did not answer this run, in memory only.
  const silent = new Set();
  const connect = connectKnowing(connectWith, silent);
  let state;
  let statePath;
  try {
    if (args.resume && args.dryRun) {
      throw new StandbyError('OPTIONS', '--dry-run and --resume do not go together');
    }
    const over = args.registry === true;
    let config = over ? undefined : loadStandbyConfig(env);
    // The path is repeated in every line about the state file: a URL pasted there is never one.
    if (args.state?.includes('://')) {
      throw new StandbyError('OPTIONS', '--state takes the path of a file, not a URL');
    }
    statePath = resolve(cwd, args.state ?? DEFAULT_STATE_FILE);
    // Before any message repeats a name.
    if (config && args.names) selectPairs(config, args.names);
    if (args.resume) {
      state = readState(statePath, mode);
      if (Boolean(state.registry) !== over || state.region !== args.region) {
        const recorded = state.registry
          ? `with ${state.region === undefined ? '--registry' : `--region ${state.region}`}`
          : 'without --registry and --region';
        throw new StandbyError(
          'STATE',
          `the state file ${statePath} records a switch ${recorded}; resume it the same way`,
        );
      }
      if (args.names && !sameSet(args.names, state.names)) {
        throw new StandbyError(
          'STATE',
          `the state file ${statePath} records a switch of ${state.names.join(', ')}, not of ${over ? 'the names given' : args.names.join(', ')}`,
        );
      }
    } else if (existsSync(statePath)) {
      throw new StandbyError(
        'STATE',
        `the state file ${statePath} exists: continue that switch with --resume, or give another --state`,
      );
    }
    const allWaits = { ...DEFAULT_WAITS, ...DEFAULT_HOSTING_WAITS, ...waits };
    const fns = { ...STAGE_FNS, ...stageFns };
    let pairs;
    let lost = state?.lost ?? [];
    if (over) {
      config = await load(env, {
        registry: true,
        region: args.region,
        // Once the fence stands, the old side may be gone in a planned switch too, and the copy is whole.
        disaster: mode === 'disaster' || Boolean(state?.stages.some((s) => s.id === 'fence')),
        purpose: state ? 'rebuild' : 'use',
        logins: !state,
        connect,
        log: say,
      });
      clean = config.clean;
      if (state) pairs = resumePairs(config, state);
      else ({ pairs, lost } = choosePairs(config, mode, args.names));
    } else {
      pairs = selectPairs(config, args.names ?? state?.names);
    }
    const platformPair = over
      ? pairs.find((p) => !p.registered && p.name === config.platform.name)
      : undefined;
    const registry = over ? { env, platform: config.platform, platformPair } : undefined;
    // Found before anything opens: what the run could not write into the registry afterwards.
    if (over && !state && !platformPair) {
      const sql = connect(config.platform.url, APP);
      try {
        await assertPlatformWritable(sql);
      } finally {
        await closeDb(sql);
      }
    }
    // The databases tell which side is which, not the variables or the registry. Before the opening each
    // standby must be the one this switch began with. After it the operator may have changed the
    // variables, of one pair and not of another, and an old side that is back may answer while the new
    // one does not.
    const turned = new Set();
    if (over && state) {
      const recorded = (stage, name) => state.stages.find((s) => s.id === stage)?.result?.[name];
      const asking = { connect, clean, silent, recorded };
      if (!state.stages.some((s) => s.id === 'open')) await assertStandbysOf(pairs, asking);
      else {
        const own = pairs.filter((p) => !p.registered);
        await inParallel(own, LOOK_AT_ONCE, async (p) => {
          const { side } = await openedSideOf(p, recorded('open', p.name)?.openedAt, asking);
          if (side === 'primary') turned.add(p.name);
        });
      }
    }
    if (mode === 'planned') for (const pair of pairs) requireSource(pair);
    let looked;
    if (over && !state && mode === 'disaster') {
      looked = await lookAt(pairs, config.platform.name, fns.preflight, {
        ...{ mode, clean, connect, log: say, waits: allWaits, readOnly: true, registry },
        sequenceMargin: config.sequenceMargin,
        recorded: () => undefined,
      });
      pairs = looked.pairs;
      lost = [...lost, ...looked.lost];
      if (pairs.length === 0) throw noneLeft(lost);
    }
    const names = pairs.map((p) => p.name);
    // A resumed switch says again what its first plan said, until the registry was swapped.
    const notes = state
      ? state.stages.some((s) => s.id === 'registry')
        ? []
        : (state.notes ?? [])
      : [
          ...pairs.flatMap((p) => p.notes ?? []),
          ...gateLines(pairs.filter((p) => p.registered).map((p) => p.name)),
        ];
    if (state && !sameSet(names, state.names)) {
      throw new StandbyError(
        'STATE',
        `the state file ${statePath} records a switch of ${state.names.join(', ')}, not of ${names.join(', ')}`,
      );
    }
    // Every value the hosting stages need is there before stage 1, or nothing starts. A resumed
    // switch whose stage `hosting` left an optional target out goes on without it, whatever is set now.
    const before = state?.stages.find((s) => s.id === 'hosting')?.notSwitched ?? {};
    const asked = Array.isArray(targets)
      ? targets.filter((t) => !(t?.optional && Object.hasOwn(before, t.name)))
      : targets;
    const plan =
      Array.isArray(asked) && asked.length === 0 && !over
        ? undefined
        : prepareHosting(asked, env, {
            driver: args.driver,
            local: hostingOptions.local,
            mode,
            noWorkers: args.noWorkers,
            region: args.region,
            // Without the platform's pair the run changes nothing for the project of another region.
            movesPlatform: !over || platformPair !== undefined,
            // Whose reporting copies are copies of an old primary from now on.
            databaseIds: pairs.filter((p) => p.name !== 'platform').map(databaseIdOf),
            log: say,
          });
    // What the switch began to clear stays cleared, whatever values the environment has by now.
    for (const target of (state?.clearedVariables && plan?.targets) || []) {
      for (const name of state.clearedVariables[target.name] ?? []) {
        delete target.variables[name];
        if (!target.cleared.includes(name)) target.cleared.push(name);
      }
    }
    // Over the registry the after-commands belong to every switch, also in a region without a target.
    const hosting = over || plan?.targets.length ? plan : undefined;
    // The after-commands are read now too: a malformed STANDBY_AFTER_SWITCH is refused before
    // stage 1, not found after the hosting already points at the standby.
    if (hosting) parseAfterSwitch(env.STANDBY_AFTER_SWITCH);
    const resumeAt = state ? nextStage(state) : undefined;
    for (const line of planLines({
      mode,
      names,
      statePath,
      sequenceMargin: config.sequenceMargin,
      resumeAt,
      driver: args.driver,
      hosting: plan,
      registry: over ? { region: args.region, lost, notes } : undefined,
    })) {
      say(line);
    }

    const ctx = {
      mode,
      clean,
      connect,
      silent,
      log: say,
      waits: allWaits,
      sequenceMargin: config.sequenceMargin,
      readOnly: false,
      registry,
      notSwitched: plan?.notSwitched ?? {},
      leftOut: plan?.leftOut ?? [],
      hosting: hosting && {
        ...hosting,
        env: over
          ? {
              ...env,
              STANDBY_LOST_DATABASES: lost
                .filter((l) => !l.switched)
                .map((l) => l.databaseId)
                .join(','),
            }
          : env,
        // The databases that are primaries once this switch is through: the standbys of the pairs it
        // switches, the primaries of the others.
        migratorEnv: over
          ? migratorEnvOf({ env, config, names, turned })
          : standbyEnv({
              pairs: config.pairs.map((p) =>
                names.includes(p.name) ? p : { ...p, standbyUrl: p.primaryUrl },
              ),
            }),
        root,
        run: hostingOptions.run,
        healthFetch: hostingOptions.healthFetch,
        drivers: {
          vercel: vercelDriver({
            env,
            baseUrl: hostingOptions.vercelBaseUrl,
            fetch: hostingOptions.fetch,
            run: hostingOptions.run,
            root,
            waits: allWaits,
          }),
          manual: manualDriver(),
          local: hostingOptions.local ? localDriver(hostingOptions.local) : undefined,
        },
      },
    };

    // A planned switch that would leave the functions where they run is refused before stage 1.
    const regionMoves = async () => {
      if (mode === 'planned' && !args.resume && ctx.hosting) {
        await assertRegionMoves(ctx.hosting.targets, {
          region: ctx.hosting.region,
          log: say,
          drivers: ctx.hosting.drivers,
        });
      }
    };

    if (args.dryRun) {
      let failed = false;
      let refused = false;
      try {
        await regionMoves();
      } catch (e) {
        refused = true;
        say(`standby:switch --dry-run hosting: ${cleanError(e, clean).message}`);
      }
      const found = new Map();
      await inParallel(pairs, LOOK_AT_ONCE, async (pair) => {
        try {
          const r =
            looked?.result[pair.name] ?? (await fns.preflight(pair, { ...ctx, readOnly: true }));
          found.set(pair.name, describe('preflight', r));
        } catch (e) {
          failed = true;
          found.set(pair.name, cleanError(e, clean).message);
        }
      });
      for (const name of names) {
        say(`standby:switch --dry-run preflight ${name}: ${found.get(name)}`);
      }
      say(
        failed
          ? 'standby:switch --dry-run: the preflight failed; nothing was changed'
          : `standby:switch --dry-run: the preflight passed${looked && lost.length > 0 ? ` for ${names.join(', ')}, and the switch would leave out ${lost.map((l) => l.databaseId).join(', ')}` : ''}${refused ? ', but the switch would be refused (hosting)' : ''}; nothing was changed`,
      );
      return failed || refused ? 1 : 0;
    }

    if (!args.confirm || !sameSet(args.confirm, names)) {
      say(
        args.confirm
          ? `standby:switch: --confirm does not name the pairs of this switch (${names.join(', ')}); nothing was changed`
          : `standby:switch: nothing was changed; run again with --confirm ${names.join(',')} to switch`,
      );
      return 1;
    }

    if (state && resumeAt >= switchStages(mode, state).length) {
      say(`standby:switch: the switch recorded in ${statePath} is finished; nothing to do`);
      return 0;
    }
    await regionMoves();
    return await execute({
      mode,
      pairs,
      names,
      state,
      statePath,
      ctx,
      fns,
      stopAfter,
      args,
      root,
      env,
      say,
      looked,
      // What a run over the registry records from its first stage on.
      fields: over && {
        registry: true,
        ...(args.region !== undefined && { region: args.region }),
        registered: pairs.filter((p) => p.registered).map((p) => p.name),
        lost,
        notes,
        clearedVariables: Object.fromEntries(
          hosting.targets.filter((t) => t.cleared.length > 0).map((t) => [t.name, t.cleared]),
        ),
      },
    });
  } catch (e) {
    const message = e instanceof StandbyRoleError ? clean(e.message) : cleanError(e, clean).message;
    say(`standby:switch refused: ${message}`);
    return 1;
  }
}

/** The names of the pairs whose old primary `state` records as fenced. */
function fencedPairs(state) {
  const result = state.stages.find((s) => s.id === 'fence')?.result ?? {};
  return new Set(state.names.filter((name) => result[name]?.result === 'fenced'));
}

/** The stages that change a standby: a pair that a stopped run took through one is not taken through it again. */
const DONE_ONCE = new Set(['detach', 'sequences', 'open']);

/**
 * What a resumed run keeps of the stage `id`, stopped among its pairs: `{ result, ms, startedAt }`. Only the
 * results of DONE_ONCE. The others are asked of the databases again, for every pair: since the run stopped
 * an old primary may be back, or may have been opened by hand so that people could work, and has to be
 * fenced and to beat again; and whether a pair was swapped is read there, never from the file (one that
 * was stays as it is, `unchanged`).
 */
function keptOf(state, id) {
  const { partial } = state;
  if (partial?.id !== id) return { result: {}, ms: 0 };
  return {
    ...partial,
    ms: Number(partial.ms) || 0,
    result: DONE_ONCE.has(id) ? partial.result : {},
  };
}

/**
 * One database stage over `pairs`, LOOK_AT_ONCE at a time, but for `first`, which goes alone before the
 * others. `kept` are the results of the pairs that are done already, `run(pair)` does one, `save(result)`
 * records what is done so far, `line(name, r)` prints a pair. After a failure, of a pair or of `save`, no
 * other pair is started and those under way end. Returns `{ result, failures, unsaved }`; the lines, the
 * results and the failures (`{ name, error }`) stand in the order of `pairs`, whichever ended first.
 */
async function overPairs(pairs, { first, kept, run, save, line }) {
  const done = new Map(Object.entries(kept));
  const failed = new Map();
  let unsaved;
  let shown = 0;
  const show = (ended) => {
    for (; shown < pairs.length; shown++) {
      const { name } = pairs[shown];
      if (!done.has(name) && !ended) return;
      if (done.has(name) && !Object.hasOwn(kept, name)) line(name, done.get(name));
    }
  };
  const result = () =>
    Object.fromEntries(
      pairs.filter((p) => done.has(p.name)).map((p) => [p.name, done.get(p.name)]),
    );
  const one = async (pair) => {
    if (failed.size > 0 || unsaved || done.has(pair.name)) return;
    try {
      done.set(pair.name, await run(pair));
    } catch (error) {
      failed.set(pair.name, error);
      return;
    }
    show(false);
    try {
      save(result());
    } catch (error) {
      unsaved = error;
    }
  };
  if (first) await one(first);
  await inParallel(
    pairs.filter((p) => p !== first),
    LOOK_AT_ONCE,
    one,
  );
  show(true);
  const failures = pairs
    .filter((p) => failed.has(p.name))
    .map((p) => ({ name: p.name, error: failed.get(p.name) }));
  return { result: result(), failures, unsaved };
}

async function execute({
  mode,
  pairs,
  names,
  state: resumed,
  statePath,
  ctx,
  fns,
  stopAfter,
  args,
  root,
  env,
  say,
  looked,
  fields,
}) {
  const state = resumed ?? { ...newState(mode, names), ...fields };
  const ids = switchStages(mode, state);
  let written = Boolean(resumed);
  const stopped = (...causes) => {
    for (const [at, message] of causes) say(`standby:switch stopped at ${at}: ${message}`);
    say(
      written
        ? `standby:switch: the finished stages are in ${statePath}; fix the cause, then run again with --resume`
        : 'standby:switch: nothing was changed',
    );
    return 1;
  };
  for (let i = resumed ? nextStage(resumed) : 0; i < ids.length; i++) {
    const id = ids[i];
    const started = new Date();
    // The preflight of a disaster switch over the registry ran before the plan: its time counts from there.
    const startedAt = id === 'preflight' && looked ? looked.startedAt : started;
    let result;
    let status;
    let cleared = [];
    const kept = keptOf(state, id);
    if (HOSTING_STAGES.includes(id)) {
      const hosting = ctx.hosting;
      // Over the registry the after-commands belong to every switch, also in a region without a target.
      const none = !hosting || (state.registry && id !== 'after' && hosting.targets.length === 0);
      if (none) {
        result = {};
        status = 'skipped';
        say(`standby:switch ${id}: skipped (no hosting target)`);
        if (id === 'hosting' && state.registry && names.some((name) => name !== 'platform')) {
          cleared = [{ target: 'none', line: unsetLine(pairs, state.region) }];
          say(`standby:switch ${id}: ${cleared[0].line}`);
        }
      } else {
        try {
          if (id === 'hosting') {
            const out = await hostingStage(hosting.targets, {
              region: hosting.region,
              log: ctx.log,
              drivers: hosting.drivers,
            });
            result = out.result;
            cleared = out.cleared;
            if (out.waiting) status = 'waiting';
          } else if (id === 'after') {
            result = await afterStage(hosting.targets, {
              env: hosting.env,
              migratorEnv: hosting.migratorEnv,
              root: hosting.root,
              run: hosting.run,
              log: ctx.log,
              waits: ctx.waits,
              // The regions whose tenants are in a database this run switched.
              ...(state.registry ? { regions: [...new Set(pairs.map((p) => p.region))] } : {}),
            });
          } else {
            result = await healthStage(hosting.targets, {
              fetch: hosting.healthFetch,
              waits: ctx.waits,
            });
          }
        } catch (e) {
          return stopped([id, cleanError(e, ctx.clean).message]);
        }
        for (const [name, r] of Object.entries(result)) {
          say(`standby:switch ${id} ${name}: ${describe(id, r)}`);
        }
      }
    } else if (id === 'report') {
      const report = reportOf(state);
      for (const line of report.lines) say(line);
      if (args.log) {
        logRow(
          root,
          kpiRow(state, report, startedAt.toISOString().slice(0, 10), stepTag(root, env)),
        );
        say(
          `standby:switch: ${mode === 'planned' ? 'KSB3' : 'KSB2'} row appended to docs/KPI_LOG.md`,
        );
      }
      result = { totalSeconds: report.totalSeconds, pauseSeconds: report.pauseSeconds };
    } else {
      const stageCtx = {
        ...ctx,
        fenced: fencedPairs(state),
        recorded: (stage, name) => state.stages.find((s) => s.id === stage)?.result?.[name],
      };
      // What a stopped run recorded stays in the file until the pair is through again.
      const before = state.partial?.result;
      const out = await overPairs(pairs, {
        // Whoever reads the registry on the opened side finds it there, and a run whose platform cannot
        // be opened or turned round stops before any other pair, as when it was one after the other.
        first: ['open', 'registry'].includes(id) ? ctx.registry?.platformPair : undefined,
        kept: kept.result,
        run: async (pair) =>
          (id === 'preflight' && looked?.result[pair.name]) || (await fns[id](pair, stageCtx)),
        save: (part) => {
          // There is no state file before the preflight has passed, and it changes nothing.
          if (id === 'preflight') return;
          const all = { ...before, ...part };
          state.partial = {
            id,
            startedAt: kept.startedAt ?? startedAt.toISOString(),
            ms: kept.ms + Date.now() - started.getTime(),
            result: Object.fromEntries(
              names.filter((n) => Object.hasOwn(all, n)).map((n) => [n, all[n]]),
            ),
          };
          writeState(statePath, state, { create: false });
        },
        line: (name, r) => say(`standby:switch ${id} ${name}: ${describe(id, r)}`),
      });
      if (out.unsaved) {
        say(
          `standby:switch: the state file ${statePath} could not be written (${cleanError(out.unsaved, ctx.clean).message}); stopped in ${id}`,
        );
      }
      if (out.failures.length > 0) {
        const messageOf = (e) =>
          e instanceof StandbyRoleError ? ctx.clean(e.message) : cleanError(e, ctx.clean).message;
        return stopped(
          ...out.failures.map(({ name, error }) => [`${id} of "${name}"`, messageOf(error)]),
        );
      }
      if (out.unsaved) return 1;
      result = out.result;
      for (const [name, r] of Object.entries(result)) {
        if (r && typeof r === 'object' && typeof r.dataUpTo === 'string')
          state.dataUpTo[name] = r.dataUpTo;
      }
    }
    const finishedAt = new Date();
    delete state.partial;
    state.stages.push({
      id,
      startedAt: kept.startedAt ?? startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      ms:
        kept.ms +
        finishedAt.getTime() -
        started.getTime() +
        (id === 'preflight' && looked ? looked.ms : 0),
      ...(status ? { status } : {}),
      ...(id === 'hosting' && ctx.leftOut.length > 0 ? { leftOut: ctx.leftOut } : {}),
      ...(id === 'hosting' && Object.keys(ctx.notSwitched).length > 0
        ? { notSwitched: ctx.notSwitched }
        : {}),
      ...(cleared.length > 0 ? { cleared } : {}),
      result,
    });
    if (id === 'report') state.finishedAt = finishedAt.toISOString();
    try {
      writeState(statePath, state, { create: !written });
    } catch (e) {
      say(
        `standby:switch: the state file ${statePath} could not be written (${cleanError(e, ctx.clean).message}); stopped after ${id}`,
      );
      return 1;
    }
    written = true;
    if (status === 'waiting') {
      say(
        `standby:switch: waiting for the operator after ${id} (${statePath}); once every target above serves with its new settings, run again with --resume`,
      );
      return 1;
    }
    if (stopAfter === id && id !== 'report') {
      say(`standby:switch: stopped after ${id} as asked; run again with --resume`);
      return 0;
    }
  }
  say(`standby:switch: the ${mode} switch of ${names.join(', ')} is done (${statePath})`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let targets;
  try {
    targets = readTargets();
  } catch (e) {
    console.log(`standby:switch refused: ${cleanError(e, standbyCleaner()).message}`);
    process.exit(1);
  }
  process.exit(await runSwitch({ argv: process.argv.slice(2), targets }));
}
