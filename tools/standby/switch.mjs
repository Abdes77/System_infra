// The switch-over to the standby (docs/design/part-31.md 2.7): `pnpm standby:switch --disaster|--planned
// [--names a,b] [--confirm a,b] [--state <file>] [--resume] [--dry-run] [--driver <name>] [--log]`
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
//               migrations and a source URL that is not the primary's. Last, what the stage `open`
//               asks of the application roles is asked now, read only (`openProblems`): a planned
//               switch that would end there is refused while the old primary still works, a disaster
//               goes on and names it. Read only, but for the planned beat.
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
//               and erp_admin, and erp_ops where it exists (`unsafeRoleReason`); an unsafe role
//               rolls the opening back. Planned: then the old primary is cleaned up at once (`cleanOldPrimary`, design 2.9: fenced,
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
// With no target (the default of `runSwitch`) the three are recorded `skipped`. Every value a target
// needs (its SWITCH_ variables, APP_DOMAIN, the Vercel secrets and region) is checked before stage 1,
// and the run is refused naming every missing variable, never a value. A planned switch with the
// driver `vercel` is also refused, before stage 1, when a project's production deployment runs in
// STANDBY_HOSTING_REGION already (`assertRegionMoves`): the variable still names the last switch's.
// It is refused before stage 1 as well when the two sides of a pair differ in which role holds the
// staff rights, or one has no record of it (`assertPairStates` of tools/db/ops-reach.mjs: the record is
// not copied, so the switch would change the role); a disaster switch goes on and its report names it.
//
// Without `--confirm` repeating exactly the names of the run, the plan is printed and nothing is
// opened or changed; `--dry-run` also runs the read-only preflight. Every finished stage is written
// to the state file (`--state`, default `standby-switch.json` in the working folder; names, times
// and results only, never a URL or password), created when the preflight has passed; `--resume`
// continues after the last finished stage with the recorded mode and names. Every line goes through
// the cleaner of the standby's environment (KSB5).
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { reachState } from '../../packages/db/src/ops-reach.ts';
import { unsafeRoleReason } from '../../packages/db/src/role-safety.ts';
import { root as repoRoot } from '../db/lib.mjs';
import { assertPairStates, pairProblem, pairStates } from '../db/ops-reach.mjs';
import { logRow, stepTag } from '../kpi/k3.mjs';
import { afterStage, parseAfterSwitch } from './after-switch.mjs';
import { loadStandbyConfig, requireSource, standbyEnv } from './config.mjs';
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
  DEFAULT_HOSTING_WAITS,
  healthStage,
  hostingStage,
  localDriver,
  manualDriver,
  prepareHosting,
  readTargets,
  vercelDriver,
} from './hosting.mjs';
import { waitFor } from './pg-local.mjs';
import { checkPairRoles, closeDb, connectDb, StandbyRoleError } from './roles.mjs';
import { cleanError, StandbyError, standbyCleaner } from './secrets.mjs';
import { pendingSeeds } from './seeds.mjs';
import { selectPairs } from './setup.mjs';
import { parseStandbyArgs, standbyStatus } from './status.mjs';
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
/**
 * The roles whose safety the opening checks, with the kind of `assertSafeDbRole`. A standby without
 * one of them is not opened, but for OPEN_OPTIONAL_ROLES.
 */
export const OPEN_CHECKED_ROLES = Object.freeze([
  ['erp_client', 'client'],
  ['erp_admin', 'admin'],
  ['erp_ops', 'ops'],
]);
/** Checked where they exist: a hosted database may not have erp_ops yet, and opens without it. */
const OPEN_OPTIONAL_ROLES = Object.freeze(['erp_ops']);
/** The deadlines, in milliseconds; tests may shorten them. */
export const DEFAULT_WAITS = Object.freeze({
  preflightBeatMs: 30_000,
  fenceMs: 10_000,
  terminateMs: DEFAULT_TERMINATE_MS,
  finalBeatMs: 120_000,
  slotMs: 30_000,
  // A disaster switch asks the old primary for its state (ops-reach.mjs), which may be gone.
  reachMs: 5_000,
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

/** Every stage of a switch of `mode`, in the order the state file records them. */
export function switchStages(mode) {
  const ids = stagesFor(mode);
  return [...ids.slice(0, -1), ...HOSTING_STAGES, ids.at(-1)];
}

/**
 * The stages during which a planned switch pauses the platform (stages 2 to 7): from the fence until
 * the hosting points at the opened standby.
 */
const PAUSE_STAGES = new Set(['fence', 'final-beat', 'detach', 'sequences', 'open', 'hosting']);

export const SWITCH_USAGE =
  'pnpm standby:switch --disaster|--planned [--names a,b] [--confirm a,b] [--state <file>] ' +
  '[--resume] [--dry-run] [--driver <name>] [--log]';

const iso = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null);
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
 * The options of `standby:switch`: `{ mode, names, confirm, state, resume, dryRun, log, driver }`,
 * or undefined after printing the usage (an unknown option, a missing value, no mode or both).
 */
export function parseSwitchArgs(argv, log = console.error) {
  const parsed = parseStandbyArgs(argv, {
    flags: ['--disaster', '--planned', '--resume', '--dry-run', '--log'],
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
 * stage, such as the fence, that did not finish). Throws a StandbyError naming what is wrong.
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
  const ids = switchStages(mode);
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
  if (typeof state.dataUpTo !== 'object' || state.dataUpTo === null) state.dataUpTo = {};
  return state;
}

/** The index in `stagesFor(mode)` of the stage after the last one `state` finished. */
function nextStage(state) {
  const ids = switchStages(state.mode);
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

/** Runs `run()`; after `ms` it calls `abort()` and rejects. */
async function withDeadline(ms, label, run, abort) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      Promise.resolve(abort?.()).catch(() => {});
      reject(new StandbyError('TIMEOUT', `${label} did not finish within ${ms / 1000} s`));
    }, ms);
  });
  try {
    return await Promise.race([run(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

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
 * What of the stage `open` would end there, read now on the standby (as erp_migrator, `sql`), one
 * line each: a role of OPEN_CHECKED_ROLES that is missing or not safe, and a database erp_migrator
 * does not own, on which the opening's grant changes nothing. A right to create that comes from
 * PUBLIC is named with the statement that takes it away.
 */
async function openProblems(sql) {
  const out = [];
  for (const [role, kind] of OPEN_CHECKED_ROLES) {
    const [found] = await sql`select 1 from pg_catalog.pg_roles where rolname = ${role}`;
    if (!found) {
      // In state B the staff side works as erp_ops alone.
      if (OPEN_OPTIONAL_ROLES.includes(role) && (await reachState(sql)) !== 'B') continue;
      out.push(`the role ${role} does not exist`);
      continue;
    }
    const reason = await unsafeRoleReason(sql, role, kind);
    if (!reason) continue;
    const statement = reason === 'may-create' ? await revokeFromPublic(sql) : '';
    out.push(`${role} is not a safe ${kind} role (${reason})${statement}`);
  }
  const [own] = await sql`
    select pg_catalog.pg_has_role(r.oid, d.datdba, 'USAGE') as owns
      from pg_catalog.pg_database d, pg_catalog.pg_roles r
     where d.datname = pg_catalog.current_database() and r.rolname = 'erp_migrator'`;
  if (own?.owns === false) out.push('erp_migrator does not own the database');
  return out;
}

/** `; its owner runs there: REVOKE … FROM PUBLIC;` for what PUBLIC may make in the database, or ''. */
async function revokeFromPublic(sql) {
  const [row] = await sql`
    select pg_catalog.current_database() as db,
           pg_catalog.has_database_privilege('public', pg_catalog.current_database(), 'TEMP') as temp,
           pg_catalog.has_database_privilege('public', pg_catalog.current_database(), 'CREATE') as make`;
  const rights = [row.temp ? 'TEMPORARY' : '', row.make ? 'CREATE' : ''].filter(Boolean);
  if (rights.length === 0) return '';
  return `; its owner runs there: REVOKE ${rights.join(', ')} ON DATABASE ${quoteIdent(row.db)} FROM PUBLIC;`;
}

/**
 * What `openProblems` and the state of both sides (ops-reach.mjs) say of `pair`. A planned switch is
 * refused for the first (the second was asked before stage 1); a disaster switch goes on with both in
 * its result: `{ openProblems?, reach? }`. That something could not be read never stops it.
 */
async function readRights(standby, pair, ctx) {
  let problems;
  try {
    problems = await openProblems(standby);
  } catch (e) {
    if (ctx.mode === 'planned') throw e;
    problems = [`the roles could not be checked: ${cleanError(e, ctx.clean).message}`];
  }
  if (ctx.mode === 'planned') {
    if (problems.length === 0) return {};
    throw new StandbyError(
      'UNSAFE_ROLE',
      `the standby of "${pair.name}" could not be opened: ${problems.join('; ')}`,
    );
  }
  const options = { connect: ctx.connect, timeoutMs: ctx.waits.reachMs };
  const [states] = await pairStates([pair], options);
  const reach = states && pairProblem(states);
  return {
    ...(problems.length > 0 ? { openProblems: problems } : {}),
    ...(reach ? { reach } : {}),
  };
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
      status = await standbyStatus(pair, { clean: ctx.clean });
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
    const rights = await readRights(standby, pair, ctx);
    return {
      dataUpTo: status.dataUpTo,
      lagSeconds: status.lagSeconds,
      state: status.state,
      subscription: sub.enabled ? 'enabled' : 'disabled',
      ...(seeds ? { seeds } : {}),
      ...(uncopied.length > 0 ? { uncopied } : {}),
      ...rights,
    };
  } finally {
    await Promise.all([closeDb(standby), closeDb(replicator)]);
  }
}

/**
 * Stage `fence` of one pair: `{ result: 'fenced', ended }`. In disaster mode a fence that did not
 * succeed does not stop the switch: `unreachable` only when no server answered, else `failed` (the
 * old primary is there and may still take writes), both with the cleaned reason.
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

const changedAt = (row) => {
  const at = row?.changedAt;
  return at instanceof Date && !Number.isNaN(at.getTime()) ? at.getTime() : null;
};

/**
 * Whether the database whose `standby.state` is `own` may be cleaned up as the old primary of the
 * pair `name`, while `other` is the state of the pair's standby in the same environment: `'clean'`,
 * or a StandbyError naming why nothing may change. Pure. The pair's standby must have been opened
 * as this pair's primary (no switch, no old primary); the database itself must be this pair's
 * `primary` that became one before the standby did (a database that became the primary later is the
 * live one: the variables were swapped too early), or already this pair's `standby` (cleaned
 * before: the cleanup is repeated and changes nothing that is in place).
 */
export function cleanupDecision(name, own, other) {
  const refuse = (message) => new StandbyError('GUARD', `${message}; nothing was changed`);
  const roleOf = (row) => `${row?.role ?? 'none'}${row?.pair ? ` of "${row.pair}"` : ''}`;
  if (other?.role !== 'primary' || other.pair !== name) {
    return refuse(
      `the standby of "${name}" has not been opened as the primary of this pair (standby.state.role is ` +
        `${roleOf(other)}): without a switch there is no old primary to clean up`,
    );
  }
  if (!own || own.pair !== name || !['primary', 'standby'].includes(own.role)) {
    return refuse(
      `the primary of "${name}" is not this pair's old primary (standby.state.role is ${roleOf(own)})`,
    );
  }
  if (own.role === 'primary') {
    const mine = changedAt(own);
    const theirs = changedAt(other);
    if (mine === null || theirs === null || mine >= theirs) {
      return refuse(
        `the primary of "${name}" became this pair's primary after its standby did, so it is the live ` +
          'primary; run the cleanup before the variables are swapped, with the old primary as the primary',
      );
    }
  }
  return 'clean';
}

/**
 * Drops the slot `erp_standby_<name>` of the database of `replicator` (erp_replicator, which has
 * REPLICATION) when it is there, waiting at most `timeoutMs` for a sender to let go of it; only that
 * slot, and only in this database. `'dropped'` or `'none'`.
 */
async function dropOldSlot(replicator, name, label, timeoutMs) {
  const slot = subscriptionName(name);
  let dropped = false;
  try {
    await waitFor(
      async () => {
        const rows = await replicator`
          select active from pg_catalog.pg_replication_slots
           where slot_name = ${slot} and database = pg_catalog.current_database()`;
        if (rows.length === 0) return true;
        if (rows[0].active) return false;
        await replicator`select pg_catalog.pg_drop_replication_slot(${slot})`;
        dropped = true;
        return true;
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
      if (ctx.fenced?.has(pair.name) && noServerAnswered(e)) return 'unreachable';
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
  const checked = [];
  try {
    await standby.begin(async (tx) => {
      const [state] = await tx`select role, pair from standby.state where id = 1 for update`;
      if (!state || state.pair !== pair.name || !['standby', 'primary'].includes(state.role)) {
        throw new StandbyError(
          'NOT_A_STANDBY',
          `the standby of "${pair.name}" is not this pair's standby (standby.state.role is ${state?.role ?? 'none'}); it was not opened`,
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
      await tx`
        update standby.state set role = 'primary', pair = ${pair.name}, changed_at = now() where id = 1`;
      // Without the ownership of the database the grant is a warning and changes nothing.
      const mayConnect = await openApplicationRoles(tx);
      for (const [role, kind] of OPEN_CHECKED_ROLES) {
        const [found] = await tx`select 1 from pg_catalog.pg_roles where rolname = ${role}`;
        if (!found && OPEN_OPTIONAL_ROLES.includes(role)) continue;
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
        checked.push(role);
      }
    });
  } finally {
    await closeDb(standby);
  }
  const out = { result: 'opened', checked };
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
});

// ---------- the plan and the report ----------

/** The lines of the plan of a switch; no connection is needed. */
export function planLines({ mode, names, statePath, sequenceMargin, resumeAt, driver, hosting }) {
  const targets = hosting?.targets ?? [];
  const none = 'no hosting target: recorded as skipped';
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
        ? 'each standby accepts the application roles and becomes the primary; erp_client, erp_admin and (where it exists) erp_ops pass the role safety check; each old primary is cleaned up (publication and slot dropped, role standby)'
        : 'each standby accepts the application roles and becomes the primary; erp_client, erp_admin and (where it exists) erp_ops pass the role safety check',
    hosting:
      targets.length > 0
        ? `${targets.map((t) => `${t.name} (${t.driver}${t.hostingRegion ? `, stays in ${t.hostingRegion}` : ''})`).join(', ')} get the new database settings and a redeploy in ${hosting.region ?? 'the region next to the standby'}`
        : none,
    after:
      targets.length > 0
        ? 'the commands of STANDBY_AFTER_SWITCH that package.json has run with the new settings'
        : none,
    health:
      targets.length > 0
        ? `each target's health check answers 200 within ${DEFAULT_HOSTING_WAITS.healthMs / 1000} s`
        : none,
    report: 'the data each pair holds, the fence and the time of each stage',
  };
  const ids = switchStages(mode);
  const lines = [`standby:switch: the plan of a ${mode} switch of ${names.join(', ')}`];
  ids.forEach((id, i) => {
    const done = resumeAt !== undefined && i < resumeAt ? ' (done)' : '';
    lines.push(`  ${i + 1}. ${id}${done}: ${each[id]}`);
  });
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

/** `admin: OPS_…, …` of the addresses a disaster switch left on the old primary; '' without any. */
function opsLeftOf(state) {
  const left = state.stages.find((s) => s.id === 'hosting')?.opsLeft ?? {};
  return Object.entries(left)
    .map(([target, names]) => `${target}: ${names.join(', ')}`)
    .join('; ');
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
  for (const [name, names] of Object.entries(hosting?.opsLeft ?? {})) {
    lines.push(
      `  ${name}: ${names.join(', ')} got no new value, so where its host has them they still lead to the old primary and the background work of the staff side stays there: set them to the new primary's addresses of erp_ops and redeploy it by hand.`,
    );
  }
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
    const reach = preflightStage?.result?.[name]?.reach;
    if (reach) lines.push(`  Before this switch ${reach}.`);
    const problems = preflightStage?.result?.[name]?.openProblems;
    if (problems?.length > 0) {
      lines.push(
        `  The preflight found this of the roles at the standby of "${name}", which serves now: ${problems.join('; ')}. Repair what still holds.`,
      );
    }
  }
  const hosting = state.stages.find((s) => s.id === 'hosting');
  for (const [target, r] of Object.entries(hosting?.result ?? {})) {
    lines.push(`  hosting ${target}: ${describe('hosting', r)}`);
  }
  const opened = state.stages.find((s) => s.id === 'open');
  for (const name of state.names) {
    const cleaned = opened?.result?.[name]?.oldPrimary;
    if (cleaned && cleaned.result !== 'failed') {
      lines.push(`  ${describeCleanup(name, cleaned)}.`);
      continue;
    }
    if (cleaned) lines.push(`  ${describeCleanup(name, cleaned)}.`);
    if (opened?.result?.[name]?.recheck === 'unreachable') {
      lines.push(
        `  The old primary of "${name}" did not answer when the standby was opened; it had been fenced. Before it serves again, run: ` +
          `pnpm standby:cleanup --old-primary ${name}`,
      );
    }
    lines.push(
      `  The replication slot ${subscriptionName(name)} stays on the old primary of "${name}" until it is cleaned up: ` +
        `pnpm standby:cleanup --old-primary ${name}${state.mode === 'disaster' || opened?.result?.[name]?.recheck === 'unreachable' ? ' once it is back' : ''}, before the variables are swapped.`,
    );
  }
  lines.push(...targetWarnings(state));
  return { lines, totalSeconds, pauseSeconds, unfenced };
}

/** The KPI_LOG row of a finished switch: KSB2 (disaster) or KSB3 (planned). */
export function kpiRow(state, report, date, tag) {
  const names = state.names.join(', ');
  const upTo = state.names.map((n) => `${n} ${state.dataUpTo[n] ?? 'unknown'}`).join('; ');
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
    return `data up to ${r.dataUpTo ?? 'unknown'}${r.lagSeconds === null || r.lagSeconds === undefined ? '' : `, lag ${r.lagSeconds} s`}${r.seeds ? `, a migration run has not finished there (${r.seeds.phase})` : ''}${r.openProblems ? `; the stage open may stop there: ${r.openProblems.join('; ')}` : ''}${r.reach ? `; ${r.reach}` : ''}`;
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
  if (id === 'health') return `answered 200 after ${r.afterSeconds} s`;
  if (id === 'after')
    return r.result === 'ran' ? `ran in ${r.seconds} s` : `${r.result} (${r.reason})`;
  if (id === 'open' && r.recheck) return `${r.result ?? 'done'}; old primary ${r.recheck}`;
  if (id === 'open' && r.oldPrimary) {
    const o = r.oldPrimary;
    return `${r.result ?? 'done'}; old primary ${o.result === 'failed' ? `cleanup failed (${o.reason})` : o.result}`;
  }
  return r.result ?? 'done';
}

// ---------- the command ----------

/**
 * `pnpm standby:switch` as a function. `options`: `argv` (the command line), `env`, `log` (one line
 * a call), `connect(url, application)` (the connector of every connection a stage opens; default
 * `connectDb`), `stageFns` (stage functions by id, replacing the real ones; `states(pairs)`
 * replaces the check of both sides of every pair before stage 1 of a planned switch), `targets` (the hosting
 * targets of design 2.8, default `[]`: the hosting stages are then recorded `skipped`), `hosting`
 * (`{ local, fetch, vercelBaseUrl, run, healthFetch }`: the function of the driver `local`, the
 * fetch and base URL of the Vercel driver, the command runner of the after-commands and the Vercel
 * fallback, the fetch of the health checks), `stopAfter` (a stage id: stop once it is recorded, as
 * if the run had been interrupted), `cwd` (where the default state file is), `root` (whose
 * docs/KPI_LOG.md `--log` appends to, and whose package.json and folder the after-commands use),
 * `waits` (deadlines, see DEFAULT_WAITS and DEFAULT_HOSTING_WAITS). Returns the exit code: 0 when
 * the switch finished (or the dry run passed, or the switch recorded was finished already), 1 when
 * it was refused, not confirmed or stopped (a target of the driver `manual` waiting included), 2
 * for bad options.
 */
export async function runSwitch(options = {}) {
  const {
    argv = [],
    env = process.env,
    log = console.log,
    connect = connectDb,
    stageFns = {},
    targets = [],
    hosting: hostingOptions = {},
    stopAfter,
    cwd = process.cwd(),
    root = repoRoot,
    waits = {},
  } = options;
  const clean = standbyCleaner(env);
  const say = (line) => log(clean(String(line)));
  const args = parseSwitchArgs(argv, say);
  if (!args) return 2;
  const { mode } = args;
  let state;
  let statePath;
  try {
    if (args.resume && args.dryRun) {
      throw new StandbyError('OPTIONS', '--dry-run and --resume do not go together');
    }
    const config = loadStandbyConfig(env);
    // The path is repeated in every line about the state file: a URL pasted there is never one.
    if (args.state?.includes('://')) {
      throw new StandbyError('OPTIONS', '--state takes the path of a file, not a URL');
    }
    statePath = resolve(cwd, args.state ?? DEFAULT_STATE_FILE);
    // Before any message repeats a name.
    if (args.names) selectPairs(config, args.names);
    if (args.resume) {
      state = readState(statePath, mode);
      if (args.names && !sameSet(args.names, state.names)) {
        throw new StandbyError(
          'STATE',
          `the state file ${statePath} records a switch of ${state.names.join(', ')}, not of ${args.names.join(', ')}`,
        );
      }
    } else if (existsSync(statePath)) {
      throw new StandbyError(
        'STATE',
        `the state file ${statePath} exists: continue that switch with --resume, or give another --state`,
      );
    }
    const pairs = selectPairs(config, args.names ?? state?.names);
    const names = pairs.map((p) => p.name);
    if (state && !sameSet(names, state.names)) {
      throw new StandbyError(
        'STATE',
        `the state file ${statePath} records a switch of ${state.names.join(', ')}, not of ${names.join(', ')}`,
      );
    }
    if (mode === 'planned') for (const pair of pairs) requireSource(pair);
    // Every value the hosting stages need is there before stage 1, or nothing starts. A resumed
    // switch whose stage `hosting` left an optional target out goes on without it, whatever is set now.
    const leftOut = state?.stages.find((s) => s.id === 'hosting')?.notSwitched ?? {};
    const asked = Array.isArray(targets)
      ? targets.filter((t) => !(t?.optional && Object.hasOwn(leftOut, t.name)))
      : targets;
    const plan =
      Array.isArray(asked) && asked.length === 0
        ? undefined
        : prepareHosting(asked, env, {
            driver: args.driver,
            local: hostingOptions.local,
            log: say,
            mode,
          });
    const hosting = plan?.targets.length ? plan : undefined;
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
      hosting,
    })) {
      say(line);
    }

    const allWaits = { ...DEFAULT_WAITS, ...DEFAULT_HOSTING_WAITS, ...waits };
    const ctx = {
      mode,
      clean,
      connect,
      log: say,
      waits: allWaits,
      sequenceMargin: config.sequenceMargin,
      readOnly: false,
      notSwitched: plan?.notSwitched ?? {},
      opsLeft: plan?.opsLeft ?? {},
      hosting: hosting && {
        ...hosting,
        env,
        // The databases that are primaries once this switch is through: the standbys of the pairs it
        // switches, the primaries of the others.
        migratorEnv: standbyEnv({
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
    const fns = { states: (all) => assertPairStates(all, { connect }), ...STAGE_FNS, ...stageFns };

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

    // So is one of a pair whose sides differ in which role holds the staff rights, also when it is
    // resumed before its fence.
    const sameStates = async () => {
      if (mode === 'planned' && (resumeAt ?? 0) <= switchStages(mode).indexOf('fence')) {
        await fns.states(pairs);
      }
    };

    if (args.dryRun) {
      let failed = false;
      const refused = [];
      for (const [what, check] of [
        ['hosting', regionMoves],
        ['states', sameStates],
      ]) {
        try {
          await check();
        } catch (e) {
          refused.push(what);
          say(`standby:switch --dry-run ${what}: ${cleanError(e, clean).message}`);
        }
      }
      for (const pair of pairs) {
        try {
          const r = await fns.preflight(pair, { ...ctx, readOnly: true });
          say(`standby:switch --dry-run preflight ${pair.name}: ${describe('preflight', r)}`);
        } catch (e) {
          failed = true;
          say(`standby:switch --dry-run preflight ${pair.name}: ${cleanError(e, clean).message}`);
        }
      }
      say(
        failed
          ? 'standby:switch --dry-run: the preflight failed; nothing was changed'
          : `standby:switch --dry-run: the preflight passed${refused.length > 0 ? `, but the switch would be refused (${refused.join(', ')})` : ''}; nothing was changed`,
      );
      return failed || refused.length > 0 ? 1 : 0;
    }

    if (!args.confirm || !sameSet(args.confirm, names)) {
      say(
        args.confirm
          ? `standby:switch: --confirm does not name the pairs of this switch (${names.join(', ')}); nothing was changed`
          : `standby:switch: nothing was changed; run again with --confirm ${names.join(',')} to switch`,
      );
      return 1;
    }

    if (state && resumeAt >= switchStages(mode).length) {
      say(`standby:switch: the switch recorded in ${statePath} is finished; nothing to do`);
      return 0;
    }
    await regionMoves();
    await sameStates();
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
}) {
  const ids = switchStages(mode);
  const state = resumed ?? newState(mode, names);
  let written = Boolean(resumed);
  const stopped = (id, message) => {
    say(`standby:switch stopped at ${id}: ${message}`);
    say(
      written
        ? `standby:switch: the finished stages are in ${statePath}; fix the cause, then run again with --resume`
        : 'standby:switch: nothing was changed',
    );
    return 1;
  };
  for (let i = resumed ? nextStage(resumed) : 0; i < ids.length; i++) {
    const id = ids[i];
    const startedAt = new Date();
    let result;
    let status;
    if (HOSTING_STAGES.includes(id)) {
      const hosting = ctx.hosting;
      if (!hosting) {
        result = {};
        status = 'skipped';
        say(`standby:switch ${id}: skipped (no hosting target)`);
      } else {
        try {
          if (id === 'hosting') {
            const out = await hostingStage(hosting.targets, {
              region: hosting.region,
              log: ctx.log,
              drivers: hosting.drivers,
            });
            result = out.result;
            if (out.waiting) status = 'waiting';
          } else if (id === 'after') {
            result = await afterStage(hosting.targets, {
              env: hosting.env,
              migratorEnv: hosting.migratorEnv,
              root: hosting.root,
              run: hosting.run,
              log: ctx.log,
              waits: ctx.waits,
            });
          } else {
            result = await healthStage(hosting.targets, {
              fetch: hosting.healthFetch,
              waits: ctx.waits,
            });
          }
        } catch (e) {
          return stopped(id, cleanError(e, ctx.clean).message);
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
      result = {};
      const stageCtx = { ...ctx, fenced: fencedPairs(state) };
      for (const pair of pairs) {
        try {
          result[pair.name] = await fns[id](pair, stageCtx);
        } catch (e) {
          const message =
            e instanceof StandbyRoleError ? ctx.clean(e.message) : cleanError(e, ctx.clean).message;
          return stopped(`${id} of "${pair.name}"`, message);
        }
        say(`standby:switch ${id} ${pair.name}: ${describe(id, result[pair.name])}`);
      }
      for (const [name, r] of Object.entries(result)) {
        if (r && typeof r === 'object' && typeof r.dataUpTo === 'string')
          state.dataUpTo[name] = r.dataUpTo;
      }
    }
    const finishedAt = new Date();
    state.stages.push({
      id,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      ms: finishedAt.getTime() - startedAt.getTime(),
      ...(status ? { status } : {}),
      ...(id === 'hosting' && Object.keys(ctx.notSwitched).length > 0
        ? { notSwitched: ctx.notSwitched }
        : {}),
      ...(id === 'hosting' && Object.keys(ctx.opsLeft).length > 0 ? { opsLeft: ctx.opsLeft } : {}),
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
  const left = opsLeftOf(state);
  say(
    `standby:switch: the ${mode} switch of ${names.join(', ')} is done (${statePath})${left ? `; still leading to the old primary: ${left}` : ''}`,
  );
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
