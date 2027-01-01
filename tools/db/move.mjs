// pnpm db:move schedule --tenant <id> --to <database> --window <ISO time, UTC> --reason <text> [--notice-hours <n>]
// pnpm db:move plan --id <move>
// pnpm db:move run --id <move> [--now] [--keep-days <n>] [--rows-per-second <n>] [--max-active <n>]
// pnpm db:move run --watch [--lead-hours <n>] [--keep-days <n>] [--rows-per-second <n>] [--max-active <n>]
// pnpm db:move abort --id <move>
// pnpm db:move end-lost --id <move> --database <database> --confirm <database> [--although-it-answers]
// pnpm db:move list [--open]
// pnpm db:move drain --from <database> --to <database> --start <ISO time, UTC> --per-hour <n> --reason <text>
// Moves tenants between databases (docs/design/part-30.md 2.17, 2.23; TS6DS08b), as the migrator on
// the environment's databases (or `--target <t>`, as `pnpm db:databases`). The rules of a schedule
// are in packages/db/src/move-schedule.ts, the engine is `@erp/db/copy`, the order of `--watch` is in
// move-watch.mjs. `run` also needs the URLs of the client and the admin: after the switch the
// tenant's job queue is written again by both roles.
// `end-lost` is the word of the operator that a database of the move is lost for good: the move ends, and
// that database never comes back into service (packages/db/src/copy/lost.ts). One that still answers is
// refused without `--although-it-answers`.
// Ctrl-C (or SIGTERM) ends a run between two batches; a window is finished or given up first.
// No URL, password, key or sealed value is printed: every line goes through one function that
// scrubs it. Exits 0 on success and after a stop that was asked for, else 1.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { UnknownDatabaseError } from '../../packages/db/src/contract.ts';
import { abortMove, endLostMove, runMove } from '../../packages/db/src/copy/move.ts';
import { openCopySide } from '../../packages/db/src/copy/open.ts';
import { estimateWindow, measureTenant } from '../../packages/db/src/copy/plan.ts';
import { isServed } from '../../packages/db/src/copy/preflight.ts';
import { loadMove, MoveStateError } from '../../packages/db/src/copy/rows.ts';
import { readTenant } from '../../packages/db/src/copy/session.ts';
import {
  commandEnv,
  loadDbEnv,
  loadReportingUrls,
  targetFromArgs,
} from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { platformRunner } from '../../packages/db/src/move-guard.ts';
import {
  crossRegionRefusal,
  filesDecideMove,
  tenantHasFiles,
} from '../../packages/db/src/move-rules.ts';
import {
  lockMoveDatabases,
  moveProblems,
  NOTICE_HOURS,
  scheduleTenantMove,
} from '../../packages/db/src/move-schedule.ts';
import { databaseUrl } from '../../packages/db/src/registry.ts';
import { loadSecretKeys } from '../../packages/db/src/seal.ts';
import { endTenantPools } from '../../packages/db/src/tenant-db.ts';
import { passwordsOf, scrubUrlText } from '../../packages/db/src/url-scrub.ts';
import { rebuildPointers } from '../../packages/jobs/src/rebuild.ts';
import { databaseAsleep } from '../../packages/jobs/src/sleep.ts';
import { lockTenant } from '../../packages/server-admin/src/tenant-lock.ts';
import { rebuildEnv } from '../jobs/rebuild.ts';
import { setDatabase } from './databases.mjs';
import { watchMoves } from './move-watch.mjs';

const HOUR = 60 * 60_000;
const MINUTE = 60_000;
const DATABASE = /^[a-z][a-z0-9_]{0,30}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;
const SEALED = /\bv1\.[a-z0-9]{1,16}\.[A-Za-z0-9_.-]+/g;
const USAGE =
  'usage: pnpm db:move schedule --tenant <id> --to <database> --window <ISO time, UTC> --reason <text> [--notice-hours <n>] | plan --id <move> | run --id <move> [--now] [--keep-days <n>] [--rows-per-second <n>] [--max-active <n>] | run --watch [--lead-hours <n>] [--keep-days <n>] [--rows-per-second <n>] [--max-active <n>] | abort --id <move> | end-lost --id <move> --database <database> --confirm <database> [--although-it-answers] | list [--open] | drain --from <database> --to <database> --start <ISO time, UTC> --per-hour <n> --reason <text> [--target <t>]';

/** A refusal with a sentence of this command; never holds a value that is not an id or a time. */
export class MoveCommandError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MoveCommandError';
  }
}

const TEXT = { type: 'string' };
const FLAG = { type: 'boolean' };
const OPTIONS = {
  target: TEXT,
  id: TEXT,
  tenant: TEXT,
  from: TEXT,
  to: TEXT,
  database: TEXT,
  confirm: TEXT,
  window: TEXT,
  start: TEXT,
  reason: TEXT,
  'notice-hours': TEXT,
  'per-hour': TEXT,
  'keep-days': TEXT,
  'lead-hours': TEXT,
  'rows-per-second': TEXT,
  'max-active': TEXT,
  now: FLAG,
  watch: FLAG,
  open: FLAG,
  'although-it-answers': FLAG,
};

// Per command: the options it requires and the further ones it accepts (besides --target).
const COMMANDS = {
  schedule: { required: ['tenant', 'to', 'window', 'reason'], optional: ['notice-hours'] },
  plan: { required: ['id'], optional: [] },
  run: {
    required: [],
    optional: ['id', 'watch', 'now', 'lead-hours', 'keep-days', 'rows-per-second', 'max-active'],
  },
  abort: { required: ['id'], optional: [] },
  'end-lost': { required: ['id', 'database', 'confirm'], optional: ['although-it-answers'] },
  list: { required: [], optional: ['open'] },
  drain: { required: ['from', 'to', 'start', 'per-hour', 'reason'], optional: [] },
};

/** The numbers: their name in the answer and what they may be. */
const NUMBERS = {
  'notice-hours': ['noticeHours', 0, 720],
  'per-hour': ['perHour', 1, 3_600],
  'keep-days': ['keepDays', 0, 3_650],
  'lead-hours': ['leadHours', 1, 720],
  'rows-per-second': ['rowsPerSecond', 1, 10_000_000],
  'max-active': ['maxActive', 0, 10_000],
};

function timeOf(flag, text) {
  const at = new Date(text);
  // A day that does not exist, such as 30 February, would become another one.
  const exists = !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 16) === text.slice(0, 16);
  if (!UTC.test(text) || !exists) {
    throw new MoveCommandError(`--${flag} is not a time in UTC such as 2027-01-31T21:00:00Z`);
  }
  return at;
}

/**
 * Reads the command line. Returns `{ command, target, ...options }` (`id`, `tenantId`, `from`, `to`,
 * `database`, `reason`, `windowAt` and `startAt` as dates, the numbers of `NUMBERS`, `now`, `watch`,
 * `open`, `althoughItAnswers`).
 * Throws `MoveCommandError` with a fixed sentence that repeats nothing of what was typed.
 */
export function parseMoveArgs(argv) {
  if (argv.some((a) => /postgres(ql)?:\/\//i.test(a) || /:\/\/[^\s/@]*:[^\s/@]*@/.test(a))) {
    throw new MoveCommandError(
      'a database URL was given as an argument; name databases by their id',
    );
  }
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    throw new MoveCommandError(`the command line is not valid: ${e?.code ?? 'unknown'}; ${USAGE}`);
  }
  const { values, positionals } = parsed;
  const [command, ...rest] = positionals;
  if (command === undefined) throw new MoveCommandError(USAGE);
  const shape = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined;
  if (!shape) throw new MoveCommandError(`unknown command; ${USAGE}`);
  if (rest.length > 0) throw new MoveCommandError(`unexpected extra argument; ${USAGE}`);
  const allowed = new Set(['target', ...shape.required, ...shape.optional]);
  for (const name of Object.keys(values)) {
    if (!allowed.has(name)) throw new MoveCommandError(`${command} does not take --${name}`);
  }
  for (const name of shape.required) {
    if (values[name] === undefined || values[name] === '') {
      throw new MoveCommandError(`${command} needs --${name}`);
    }
  }
  if (command === 'run') {
    if ((values.id === undefined) === (values.watch !== true)) {
      throw new MoveCommandError('run needs either --id or --watch');
    }
    if (values.watch && values.now) throw new MoveCommandError('run --watch does not take --now');
    if (!values.watch && values['lead-hours'] !== undefined) {
      throw new MoveCommandError('run --id does not take --lead-hours');
    }
  }
  const out = { command, target: targetFromArgs(argv) };
  for (const [flag, name] of [
    ['id', 'id'],
    ['tenant', 'tenantId'],
  ]) {
    if (values[flag] === undefined) continue;
    if (!UUID.test(values[flag])) throw new MoveCommandError(`--${flag} is not an id (a UUID)`);
    out[name] = values[flag].toLowerCase();
  }
  for (const flag of ['from', 'to', 'database']) {
    if (values[flag] === undefined) continue;
    if (!DATABASE.test(values[flag])) {
      throw new MoveCommandError(`--${flag} is not the id of a database`);
    }
    out[flag] = values[flag];
  }
  if (out.from !== undefined && out.from === out.to) {
    throw new MoveCommandError('--from and --to are the same database');
  }
  if (values.confirm !== undefined && values.confirm !== out.database) {
    throw new MoveCommandError('--confirm does not repeat the id of the database');
  }
  if (values.window !== undefined) out.windowAt = timeOf('window', values.window);
  if (values.start !== undefined) out.startAt = timeOf('start', values.start);
  for (const [flag, [name, min, max]] of Object.entries(NUMBERS)) {
    const text = values[flag];
    if (text === undefined) continue;
    if (!/^\d{1,8}$/.test(text) || Number(text) < min || Number(text) > max) {
      throw new MoveCommandError(`--${flag} is not a whole number from ${min} to ${max}`);
    }
    out[name] = Number(text);
  }
  if (values.reason !== undefined) {
    const reason = values.reason.trim();
    if (reason.length < 3 || reason.length > 500) {
      throw new MoveCommandError('--reason has 3 to 500 characters');
    }
    out.reason = reason;
  }
  for (const flag of ['now', 'watch', 'open']) if (values[flag]) out[flag] = true;
  if (values['although-it-answers']) out.althoughItAnswers = true;
  return out;
}

// ---------- what the commands share ----------

/** Runs `fn` with one connection of the migrator to a tenant database. */
async function onDatabase({ env }, databaseId, fn) {
  const side = await openCopySide(databaseId, env, 1);
  try {
    return await fn(side);
  } finally {
    await side.close();
  }
}

/** What a move of the tenant would copy, and the minutes it would be read-only. */
const measureOn = (ctx, databaseId, tenantId, signal = ctx.stop) =>
  onDatabase(ctx, databaseId, async (source) => {
    const size = await measureTenant({ source, tenantId, signal });
    const { minutes } = await estimateWindow({ source, tenantId, tables: size.tables, signal });
    return { size, minutes };
  });

const storeMinutes = (ctx, id, minutes) =>
  ctx.platform.query(
    'update platform.tenant_moves set expected_minutes = $2::int, updated_at = now() where id = $1::uuid',
    [id, minutes],
  );

const tooLarge = (ctx, { refusals }) => {
  if (refusals.length === 0) return;
  ctx.say(
    `  the move will be refused (whole_too_large): too many rows of the tenant in ${refusals.join(', ')}`,
  );
};

async function moveOf(ctx, id) {
  const move = await loadMove(ctx.platform, id);
  if (!move) throw new MoveCommandError(`there is no move ${id}`);
  return move;
}

/** The window waits for a reporting copy only when this environment names it. */
function sayReportingCopy(ctx, { toDatabaseId: id }) {
  const known = loadReportingUrls(ctx.env)[id.toLowerCase()] !== undefined;
  ctx.say(`reporting copy of ${id}: ${known ? 'checked' : 'not configured here'}`);
}

/** The tenant works on the source, and nothing keeps it from saving. */
const EARLY = new Set(['scheduled', 'copying', 'ready']);

/** Staff asked to give the move up: a row of the watch (`aborting`), or one of `loadMove`. */
const isGivenUp = ({ aborting, cursor }) =>
  aborting === true || (cursor !== undefined && 'abort_requested' in cursor);

/**
 * Both roles write the tenant's queue again after the switch, when it would be too late to find that
 * one cannot reach the target. A tenant that cannot save now is helped whatever is missing here, and
 * so is a move that is given up: an abort writes no queue, and a deletion of the tenant waits for it.
 */
async function requireRoles(ctx, move) {
  if (EARLY.has(move.state) && !isGivenUp(move)) await requireRoleUrls(ctx, move.toDatabaseId);
}

/** The addresses of both roles for the rebuild of a queue there; the missing one by its name. */
async function requireRoleUrls(ctx, databaseId) {
  const suffix = databaseId === 'main' ? '' : `_${databaseId.toUpperCase()}`;
  for (const role of ['client', 'admin']) {
    loadDbEnv(role, ctx.env);
    try {
      await databaseUrl(databaseId, role, ctx.env);
    } catch (error) {
      if (!(error instanceof UnknownDatabaseError)) throw error;
      throw new MoveCommandError(
        `the role ${role} has no address of ${databaseId}: set ` +
          `${role.toUpperCase()}_TENANT_DATABASE_URL${suffix}, or store its credential with ` +
          '"pnpm db:databases set-credential"',
      );
    }
  }
}

// ---------- schedule and drain ----------

/**
 * The refusal of every move between these regions, whatever the tenant holds; null when there is none,
 * and for a target that is not registered.
 */
const otherDeployment = ({ fromRegion: from, toRegion: to }) =>
  from && to ? crossRegionRefusal({ from, to, hasFiles: false, handled: false }) : null;

/** Schedules one move: the rules first, then the measuring, which may take minutes. */
async function scheduleOne(ctx, input) {
  const { tenantId, toDatabaseId: to } = input;
  const [place] = await ctx.platform.query(
    `select t.database_id as "from", f.region as "fromRegion", d.region as "toRegion", d.state
       from platform.tenants t
       join platform.databases f on f.id = t.database_id
       left join platform.databases d on d.id = $2
      where t.id = $1::uuid`,
    [tenantId, to],
  );
  const deps = { hasFiles: false, clock: ctx.clock };
  // Refused whatever the tenant and the target hold: neither is opened.
  const apart = place && otherDeployment(place);
  if (place && place.from !== to && place.state === 'active' && !apart) {
    if (filesDecideMove(place.fromRegion, place.toRegion)) {
      deps.hasFiles = await onDatabase(ctx, place.from, ({ lanes: [lane] }) =>
        readTenant(lane, tenantId, tenantHasFiles),
      );
    }
    deps.served = await onDatabase(ctx, to, (side) => isServed(side, ctx.databaseAsleep));
  }
  const problems = await moveProblems(ctx.platform, input, deps);
  if (problems.length > 0) return { problems };
  const { size, minutes } = await measureOn(ctx, place.from, tenantId);
  const made = await ctx.sql.begin(async (tx) => {
    const platform = platformRunner(tx);
    // The order of tenant-lock.ts: the tenant, then the databases, then the move.
    await lockTenant(platform, tenantId, 'no key update');
    await lockMoveDatabases(platform, tenantId, to);
    return scheduleTenantMove(platform, { ...input, expectedMinutes: minutes }, deps);
  });
  if ('problems' in made) return made;
  ctx.say(
    `move ${made.id} scheduled: tenant ${tenantId} from ${place.from} to ${to}, window ` +
      `${input.windowAt.toISOString()}, notice ${input.noticeHours ?? NOTICE_HOURS} h, ` +
      `read-only for about ${minutes} min`,
  );
  tooLarge(ctx, size);
  return { id: made.id, minutes };
}

async function schedule(ctx, { tenantId, to, windowAt, reason, noticeHours }) {
  const input = { tenantId, toDatabaseId: to, windowAt, reason, noticeHours };
  const { problems = [] } = await scheduleOne(ctx, input);
  for (const { code, message } of problems) ctx.fail(`${code}: ${message}`);
  return problems.length > 0 ? 1 : 0;
}

/** Problems of the target: the next tenant would meet them as well. */
const OF_TARGET = new Set([
  'target_not_active',
  'target_full',
  'target_not_empty',
  'target_not_served',
]);

async function drain(ctx, { from, to, startAt, perHour, reason }) {
  const earliest = ctx.clock() + NOTICE_HOURS * HOUR;
  if (startAt.getTime() < earliest) {
    throw new MoveCommandError(
      `--start is less than ${NOTICE_HOURS} hours from now, so nobody could be told in time`,
    );
  }
  // Every tenant would be refused: `from` stays open to new ones.
  const [regions] = await ctx.platform.query(
    `select f.region as "fromRegion", t.region as "toRegion"
       from platform.databases f join platform.databases t on t.id = $2 where f.id = $1`,
    [from, to],
  );
  const refused = regions && otherDeployment(regions);
  if (refused) {
    ctx.fail(`${refused.code}: ${refused.message}; nothing was changed`);
    return 1;
  }
  // First, so that no new tenant is placed there meanwhile.
  await setDatabase(ctx.sql, { id: from, acceptsNew: false });
  ctx.say(`${from} accepts no new tenants`);
  const tenants = await ctx.platform.query(
    `select t.id::text as id from platform.tenants t
      where t.database_id = $1 and t.status = 'active'
        and not exists (select from platform.tenant_moves m
                         where m.tenant_id = t.id and m.state not in ('done', 'aborted', 'failed'))
      order by t.id`,
    [from],
  );
  const apart = HOUR / perHour;
  let scheduled = 0;
  let failed = 0;
  for (const { id: tenantId } of tenants) {
    if (ctx.stop.aborted) break;
    const windowAt = new Date(startAt.getTime() + Math.round(scheduled * apart));
    let problems;
    try {
      const made = await scheduleOne(ctx, { tenantId, toDatabaseId: to, windowAt, reason });
      if (made.id === undefined) problems = made.problems;
      else {
        scheduled += 1;
        if (made.minutes * MINUTE > apart) {
          ctx.say(
            `  warning: it is longer than the ${Math.round(apart / 1_000)} s between two ` +
              'windows, so the next ones may open late; drain fewer per hour',
          );
        }
      }
    } catch (error) {
      if (ctx.stop.aborted) break;
      problems = [{ code: 'not_measured', message: firstLine(error) }];
    }
    if (!problems) continue;
    failed += 1;
    for (const { code, message } of problems) ctx.fail(`tenant ${tenantId}: ${code}: ${message}`);
    if (problems.some(({ code }) => OF_TARGET.has(code))) break;
  }
  ctx.say(`${scheduled} move(s) scheduled, ${tenants.length - scheduled} tenant(s) without one`);
  await sayWhoIsLeft(ctx, from);
  return failed > 0 || ctx.stop.aborted ? 1 : 0;
}

async function sayWhoIsLeft(ctx, databaseId) {
  const left = await ctx.platform.query(
    `select status, count(*)::int as n from platform.tenants where database_id = $1
      group by status order by status`,
    [databaseId],
  );
  const all = left.reduce((sum, { n }) => sum + n, 0);
  const by = left.map(({ status, n }) => `${n} ${status}`).join(', ');
  ctx.say(`${all} tenant(s) still point at ${databaseId}${all > 0 ? `: ${by}` : ''}`);
  if (all > 0) {
    ctx.say(
      '  active ones leave by their move, closed ones by their deletion; until then the database ' +
        'cannot be retired',
    );
  }
}

// ---------- plan, list, abort ----------

async function plan(ctx, { id }) {
  const move = await moveOf(ctx, id);
  if (!EARLY.has(move.state)) {
    throw new MoveCommandError(`the move is in state ${move.state}; there is nothing to plan`);
  }
  const { size, minutes } = await measureOn(ctx, move.fromDatabaseId, move.tenantId);
  await storeMinutes(ctx, id, minutes);
  for (const { table, policy, rows, bytes } of size.tables) {
    if (rows > 0) ctx.say(`  ${table} (${policy}): ${rows} rows, ${bytes} bytes`);
  }
  ctx.say(`move ${id}: ${size.rows} rows, ${size.bytes} bytes, read-only for about ${minutes} min`);
  tooLarge(ctx, size);
  sayReportingCopy(ctx, move);
  return 0;
}

async function list(ctx, { open }) {
  const moves = await ctx.platform.query(
    `select id::text as id, tenant_id::text as tenant, from_database_id as "from",
            to_database_id as "to", state, window_at as "windowAt", expected_minutes as minutes,
            notice_hours as hours, notice_sent_at as "sentAt", cleanup_after as "cleanupAfter",
            error, cursor ? 'abort_requested' as aborting
       from platform.tenant_moves
      where $1::boolean is false or state not in ('done', 'aborted', 'failed')
      order by window_at, id`,
    [open === true],
  );
  for (const m of moves) {
    const cleaning = m.state === 'switched' && m.cleanupAfter;
    ctx.say(
      [
        m.id,
        `tenant=${m.tenant}`,
        `from=${m.from}`,
        `to=${m.to}`,
        `state=${m.state}`,
        `window=${m.windowAt.toISOString()}`,
        `minutes=${m.minutes ?? '-'}`,
        `notice=${m.hours}h,${m.sentAt ? 'sent' : 'not sent'}`,
        `error=${m.error ?? '-'}`,
        ...(cleaning ? [`cleanup=${m.cleanupAfter.toISOString()}`] : []),
        ...(m.aborting && m.state !== 'aborted' ? ['abort requested'] : []),
      ].join(' '),
    );
  }
  if (moves.length === 0) ctx.say('no moves');
  return 0;
}

const sayRefusals = (ctx, refusals) => {
  for (const { code, message } of refusals) ctx.say(`  ${code}: ${message}`);
};

async function abort(ctx, { id }) {
  await moveOf(ctx, id);
  let result;
  try {
    result = await abortMove(id, { env: ctx.env, log: ctx.say, signal: ctx.stop }, ctx.limits);
  } catch (error) {
    if (!(error instanceof MoveStateError)) throw error;
    throw new MoveCommandError(
      `the move is in state ${error.found}; it cannot be aborted any more`,
    );
  }
  if (result.state === 'aborted') {
    ctx.say(`move ${id}: aborted; the tenant stays where it was`);
    return 0;
  }
  ctx.say(`move ${id}: ${result.state ?? 'unknown'}${result.error ? `, ${result.error}` : ''}`);
  sayRefusals(ctx, result.refusals);
  ctx.say('  the abort is stored: the next run of the move ends it');
  return 1;
}

/**
 * Ends a move whose database is lost for good. What the engine does and refuses is in lost.ts; here
 * the operator hears what is left to do by hand.
 */
async function endLost(ctx, { id, database, althoughItAnswers }) {
  const { fromDatabaseId: from, toDatabaseId: to, state: before, stats } = await moveOf(ctx, id);
  // The command writes the queue then, and "run it again" would never help.
  if (before === 'switched' && stats.queueRebuilt !== true) await requireRoleUrls(ctx, to);
  const { ended, state, error, refusals } = await endLostMove(
    id,
    database,
    {
      env: ctx.env,
      log: ctx.say,
      rebuildPointers: ctx.rebuildPointers,
      signal: ctx.stop,
      althoughItAnswers,
    },
    ctx.limits,
  );
  if (ended === 'busy') {
    ctx.fail(
      `another runner has the move ${id}: stop it first, one with --watch as well, then run this again`,
    );
    return 1;
  }
  if (state === 'aborted' || state === 'done') {
    ctx.say(`move ${id}: ${state}; the tenant works on ${state === 'aborted' ? from : to}`);
    ctx.say(
      `  ${database} was not emptied and never comes back into service; set it to retired with ` +
        '"pnpm db:databases set", then remove it with "pnpm db:create --remove"',
    );
    return 0;
  }
  if (state === null) ctx.fail(`the command lost its place at the move ${id}; run it again`);
  else {
    ctx.fail(`the move ${id} is not ended yet: ${state}${error ? `, ${error}` : ''}; run it again`);
    sayRefusals(ctx, refusals);
  }
  return 1;
}

// ---------- run ----------

function throttleOf({ rowsPerSecond, maxActive }) {
  return {
    ...(rowsPerSecond === undefined ? {} : { rowsPerSecond }),
    ...(maxActive === undefined ? {} : { maxActive }),
  };
}

const KEPT_OUT = new Set(['read_only', 'verifying', 'switching']);
const GOOD_END = new Set(['switched', 'cleaning', 'done', 'aborted']);

/** What a run that ended means for the operator; answers the exit code. */
function sayEnd(ctx, move, { state, error, next, at, refusals, ended }) {
  const { id, fromDatabaseId: from } = move;
  if (ended === 'busy') {
    ctx.fail(`another runner has the move ${id}`);
    return 1;
  }
  if (state === null) {
    ctx.fail(`the run lost its place; see "pnpm db:move list --open" and run it again`);
    return 1;
  }
  ctx.say(`move ${id}: ${state}${error ? `, ${error}` : ''}`);
  sayRefusals(ctx, refusals);
  if (KEPT_OUT.has(state)) {
    ctx.fail(`the tenant still cannot save; run "pnpm db:move run --id ${id}" at once`);
    return 1;
  }
  if (ctx.stop.aborted) {
    if (state === 'ready' && error === 'stopped') {
      ctx.say(`  stopped: the window was given up, and the tenant works on ${from}`);
    } else if (state === 'switched') ctx.say('  stopped: the switch was finished first');
    else ctx.say('  stopped: the next run goes on from here');
    return 0;
  }
  if (next !== null && at !== null) ctx.say(`  worth another run from ${at.toISOString()}`);
  return GOOD_END.has(state) && error === null ? 0 : 1;
}

async function run(ctx, args) {
  const { id, now = false, keepDays, leadHours = 24 } = args;
  const deps = {
    rebuildPointers: ctx.rebuildPointers,
    databaseAsleep: ctx.databaseAsleep,
    throttle: { ...ctx.throttle, ...throttleOf(args) },
    ...(keepDays === undefined ? {} : { keepDays }),
  };
  const said = new Set();
  const begin = async (move) => {
    if (!said.has(move.id)) sayReportingCopy(ctx, move);
    said.add(move.id);
    await requireRoles(ctx, move);
  };
  if (args.watch) {
    ctx.say(`watching: copies begin ${leadHours} h before their window`);
    await watchMoves({
      platform: ctx.platform,
      env: ctx.env,
      stop: ctx.stop,
      say: ctx.say,
      begin,
      async measure(move, signal) {
        const { size, minutes } = await measureOn(ctx, move.fromDatabaseId, move.tenantId, signal);
        await storeMinutes(ctx, move.id, minutes);
        ctx.say(`move ${move.id}: read-only for about ${minutes} min`);
        tooLarge(ctx, size);
      },
      leadMs: leadHours * HOUR,
      deps,
      limits: ctx.limits,
      clock: ctx.clock,
      sleep: ctx.sleep,
      times: ctx.times,
    });
    ctx.say('stopped');
    return 0;
  }
  const move = await moveOf(ctx, id);
  if (now && move.noticeHours > 0) {
    throw new MoveCommandError(
      `--now is for a move without notice; this one was announced for ${move.windowAt.toISOString()}`,
    );
  }
  await begin(move);
  const result = await runMove(
    id,
    { ...deps, env: ctx.env, log: ctx.say, signal: ctx.stop, clock: ctx.clock, now },
    ctx.limits,
  );
  return sayEnd(ctx, move, result);
}

// ---------- the process ----------

const RUN = { schedule, plan, run, abort, 'end-lost': endLost, list, drain };

const firstLine = (error) => (error instanceof Error ? error.message : 'failed').split('\n')[0];

/** Every password of the environment's database URLs, and its keys. */
function secretsOf(env, keys) {
  const urls = Object.entries(env).filter(([name, url]) => /DATABASE_URL/.test(name) && url);
  return [
    ...urls.flatMap(([, url]) => passwordsOf(url)),
    ...keys.flatMap(({ key }) => [key.toString('base64'), key.toString('hex')]),
  ];
}

/** Aborted by the first Ctrl-C or SIGTERM of the process. */
function stopOfProcess(say) {
  const controller = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM']) {
    process.on(name, () => {
      if (controller.signal.aborted) return;
      say('stopping: a batch is ended first, and a window is finished or given up');
      controller.abort(new MoveCommandError('stopped'));
    });
  }
  return controller.signal;
}

/**
 * Runs the command; resolves to its exit code. `io` has `stdout` and `stderr` (objects with
 * `write(text)`; default the process streams) and `stop`, the signal that ends a run (default: the
 * signals of the process). A test also gives `rebuildPointers`, `limits`, `times`, `throttle`,
 * `clock` and `sleep`. `env` is the process environment.
 */
export async function main(argv, io = {}, env = process.env) {
  const { stdout = process.stdout, stderr = process.stderr } = io;
  let secrets = [];
  const writeTo = (stream, text) => {
    stream.write(`${scrubUrlText(text, secrets).replace(SEALED, '<sealed>')}\n`);
  };
  const say = (text) => writeTo(stdout, text);
  const fail = (text) => writeTo(stderr, `db:move: ${text}`);
  let sql;
  try {
    const args = parseMoveArgs(argv);
    const vars = { ...commandEnv(args.target, env) };
    if (env.DATABASE_SECRET_KEYS) vars.DATABASE_SECRET_KEYS = env.DATABASE_SECRET_KEYS;
    // Before the keys are read: their error may hold a part of them.
    secrets = secretsOf(vars, []);
    secrets = secretsOf(vars, loadSecretKeys(vars));
    // `rebuildPointers` connects by the process environment, which is read when a pool opens.
    if (env === process.env) Object.assign(process.env, vars, rebuildEnv(args.target));
    sql = connect(loadDbEnv('migrator', vars).platformUrl);
    const ctx = {
      env: vars,
      sql,
      platform: platformRunner(sql),
      say,
      fail,
      stop: io.stop ?? stopOfProcess(say),
      clock: io.clock ?? Date.now,
      sleep: io.sleep,
      times: io.times,
      limits: io.limits,
      throttle: io.throttle,
      rebuildPointers: io.rebuildPointers ?? rebuildPointers,
      // As the client, whose worker runs the tenant's jobs; what cannot be read counts as awake.
      databaseAsleep:
        io.databaseAsleep ?? ((id) => databaseAsleep('worker', id, { role: 'client' })),
    };
    return await RUN[args.command](ctx, args);
  } catch (error) {
    fail(firstLine(error));
    return 1;
  } finally {
    if (sql) await sql.end({ timeout: 5 }).catch(() => {});
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const code = await main(process.argv.slice(2));
  // What the queue was rebuilt with wakes a sleeping worker through the touch it started.
  await endTenantPools();
  process.exit(code);
}
