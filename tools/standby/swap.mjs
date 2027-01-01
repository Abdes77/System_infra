// Stage `registry` of a switch-over with `--registry` or `--region` (docs/design/part-31.md 2.14): once
// the standbys are open, the registry on the platform's primary of now points at them. For a pair of the
// registry its sealed credentials, `host` and `provider_ref` change places with its standby's
// (`swapStandbyCredentials`), so every tenant is reached on the former standby without a changed
// variable and the old side is the standby-to-be; for a pair of the environment only the state of its
// row is written, because its URLs are the operator's.
//
// This decides which database a tenant's request reaches, so nothing is taken from the state of a row
// or from what the run remembers of its URLs. The state file says at which time this run opened a
// side (`openedAt`, the `changed_at` it wrote into `standby.state` there); the databases say which of the
// two that is (`openedSide`). Before a pair is swapped, its four credentials are proven to reach that
// database, and that it is the one with this pair's id (`prove`). Each pair is one transaction with its
// rows locked: a process that stops anywhere leaves a pair either as it was or swapped.
//
// `sidesProblem` is the one rule that tells an old side from an opened one; the cleanup of an old primary
// (`cleanupDecision` of switch.mjs) asks it too.
import { DbEnvError } from '../../packages/db/src/env.ts';
import { forgetCredential } from '../../packages/db/src/registry.ts';
import {
  DatabasesError,
  requireStandbyLogins,
  requireStandbyUrls,
} from '../../packages/db/src/registry-write.ts';
import {
  markStandbySwitched,
  swapStandbyCredentials,
} from '../../packages/db/src/standby-registry.ts';
import { placeOf, secretsOf } from '../backup/restore.mjs';
import { cleaner, parseDatabases } from '../backup/run.mjs';
import { inParallel } from '../db/lib.mjs';
import { closeDb, LOOK_AT_ONCE, withDeadline } from './connect.mjs';
import { openApplicationRoles } from './fence.mjs';
import { askSides, readSideState, ringsOf } from './registry.mjs';
import { checkStandbyLogins } from './roles.mjs';
import { cleanError, StandbyError } from './secrets.mjs';
import { assertSameDatabase } from './sync.mjs';

const APP = 'erp-standby-switch';
/** How long the proof of one pair's credentials may take, while its rows are locked. */
const PROVE_MS = 30_000;

const refuse = (message) =>
  new StandbyError('REGISTRY', `${message}; the registry was not changed`);

/** The time of a `changed_at` as the state file keeps it, or null. */
export const timeOf = (at) =>
  at instanceof Date && !Number.isNaN(at.getTime()) ? at.toISOString() : null;

/**
 * What is wrong with `left` as the old side and `opened` as the opened side of the pair `name`, both what
 * a database says of itself (`standby.state`): `'opened'` when `opened` is not this pair's primary,
 * `'left'` when `left` never was a side of it, `'newer'` when `left` became the primary after `opened`
 * did, so that it is the live one; else null. Pure.
 */
export function sidesProblem(name, left, opened) {
  if (opened?.role !== 'primary' || opened.pair !== name) return 'opened';
  if (!left || left.pair !== name || !['primary', 'standby'].includes(left.role)) return 'left';
  if (left.role !== 'primary') return null;
  const [mine, theirs] = [timeOf(left.changedAt), timeOf(opened.changedAt)];
  return mine === null || theirs === null || mine >= theirs ? 'newer' : null;
}

/**
 * Whether `state` is still what the switch whose preflight saw the standby of the pair `name` at `seenAt`
 * left there: this pair's standby since before, or opened as its primary since. Another switch and its
 * way back turn a pair round, and the database that is its standby then is the old side of this one. Pure.
 */
export function stillItsStandby(name, state, seenAt) {
  const at = timeOf(state?.changedAt);
  if (state?.pair !== name || at === null || typeof seenAt !== 'string') return false;
  return state.role === 'standby' ? at <= seenAt : state.role === 'primary' && at >= seenAt;
}

/** What one side said, for a message. */
function saysOf(state) {
  if (state.silent !== undefined) return `does not answer (${state.silent})`;
  return `says ${state.role}${state.pair ? ` of "${state.pair}"` : ''} since ${timeOf(state.changedAt) ?? 'no known time'}`;
}

/**
 * Which of the two databases of the pair `name` this run opened at `openedAt`: `{ opened, left }`, each
 * `{ side, url, sql, state }`, with `sql` open. `urls` are `{ primary, standby }` as the environment or the
 * registry names them now, which may be turned round already. The opened side must answer and say that it
 * is this pair's primary since that very time; only the other may be silent, and is then one of
 * `silent` for whoever asks later. Anything else is a refusal, with both connections closed.
 */
async function openedSide(name, urls, openedAt, { connect, clean, silent }) {
  const asked = await askSides([urls.primary, urls.standby], { connect, clean, application: APP });
  const sides = asked.map((s, i) => ({ ...s, side: i === 0 ? 'primary' : 'standby' }));
  try {
    const found = sides.filter(
      ({ state }) =>
        openedAt !== undefined &&
        state.silent === undefined &&
        state.role === 'primary' &&
        state.pair === name &&
        timeOf(state.changedAt) === openedAt,
    );
    if (found.length !== 1) {
      throw refuse(
        `the side of "${name}" that this switch opened ${found.length === 0 ? 'does not answer as its primary' : 'cannot be told from the other'}: the database its primary's URL reaches ${saysOf(sides[0].state)}, the one its standby's URL reaches ${saysOf(sides[1].state)}`,
      );
    }
    const [opened] = found;
    const left = sides.find((s) => s !== opened);
    const problem =
      left.state.silent === undefined ? sidesProblem(name, left.state, opened.state) : null;
    if (problem !== null) {
      throw refuse(
        `the other side of "${name}" is not the one this switch left: it ${saysOf(left.state)}, the opened one ${saysOf(opened.state)}`,
      );
    }
    if (left.state.silent !== undefined) silent?.add(left.url);
    return { opened, left };
  } catch (e) {
    await Promise.all(sides.map((s) => closeDb(s.sql)));
    throw e;
  }
}

/**
 * The side of the environment's `pair` that a run opened at `openedAt`, by the names the environment gives
 * them now: `{ side, url, leftUrl }`, `side` `standby`, or `primary` once the operator changed the variables.
 * Refuses like `openedSide`.
 */
export async function openedSideOf(pair, openedAt, ctx) {
  const urls = { primary: pair.primaryUrl, standby: pair.standbyUrl };
  const { opened, left } = await openedSide(pair.name, urls, openedAt, ctx);
  await Promise.all([closeDb(opened.sql), closeDb(left.sql)]);
  return { side: opened.side, url: opened.url, leftUrl: left.url };
}

/**
 * Refuses a resume before the stage `open`, with nothing touched, unless the standby of every pair answers
 * and is still the one the preflight of this switch saw (`stillItsStandby`): the stages that follow would
 * fence the live side, end the copy of the other and open it. `ctx`: `connect`, `clean`, `recorded`.
 */
export async function assertStandbysOf(pairs, ctx) {
  const states = [];
  await inParallel(pairs, LOOK_AT_ONCE, async (pair, i) => {
    const [side] = await askSides([pair.standbyUrl], { ...ctx, application: APP });
    states[i] = side.state;
    await closeDb(side.sql);
  });
  pairs.forEach(({ name }, i) => {
    const state = states[i];
    const seenAt = ctx.recorded('preflight', name)?.seenAt;
    if (stillItsStandby(name, state, seenAt)) return;
    throw new StandbyError(
      'STATE',
      `the standby of "${name}" is not known to be the one this switch began with at ${seenAt ?? 'no known time'}: it ${saysOf(state)}; nothing was changed`,
    );
  });
}

/**
 * Refuses unless the platform database of `sql` is one the registry may be written on: not a standby
 * (the copy of a lost primary would lose the change), and not fenced (a switch of it is under way, and
 * what is written after its final beat stays behind).
 */
export async function assertPlatformWritable(sql) {
  const state = await readSideState(sql);
  if (state.role === 'standby') {
    throw refuse(
      'the platform database that can be reached is a standby; its own pair must be switched first, or in the same run',
    );
  }
  if (!(await openApplicationRoles(sql)).includes('erp_client')) {
    throw refuse('the platform database is fenced: a switch of it is under way');
  }
}

/**
 * Proves that the standby's credentials of the registered `pair` reach the opened database `opened`, and
 * that it is the pair's: the migrator reads its own id, the replicator reaches the same database, and
 * `client` and `admin` log in there and are told the same id. Then every one of them passes the gate of
 * a credential of the registry, of whose database in use they are from the commit on.
 */
async function prove(pair, opened, urls, { connect, clean }) {
  const id = pair.databaseId;
  const of = (role) => `the standby credential of ${id} for role ${role}`;
  // Before anything logs in with one of them, and told apart from a server that does not answer.
  await gate(() => requireStandbyUrls(id, urls));
  const [row] = await opened.sql`select value from hosting.settings where key = 'database_id'`;
  if (row?.value !== id) {
    throw refuse(
      `${of('migrator')} reaches ${row ? `the database ${row.value}` : 'a database that holds no id of its own'}`,
    );
  }
  const replicator = connect(urls.get('replicator'), APP);
  try {
    await assertSameDatabase(pair.name, opened.sql, replicator);
  } catch (e) {
    if (!(e instanceof StandbyError)) {
      throw refuse(`${of('replicator')} does not log in (${cleanError(e, clean).message})`);
    }
    throw refuse(`${of('replicator')} reaches another database than that for role migrator`);
  } finally {
    await closeDb(replicator);
  }
  const logins = ['client', 'admin'].map((role) => ({ role, url: urls.get(role) }));
  const problems = await checkStandbyLogins(
    { name: pair.name, databaseId: id, standbyUrl: opened.url, logins },
    clean,
    { opened: true },
  );
  if (problems.length > 0) throw refuse(problems.join('; '));
  await gate(() => requireStandbyLogins(id, urls));
}

/** Runs a check of registry-write.ts; its refusal names the id, the role and the rule only. */
async function gate(check) {
  try {
    await check();
  } catch (e) {
    throw e instanceof DatabasesError ? refuse(e.message) : e;
  }
}

/**
 * Whether BACKUP_DATABASES of `env` names the database of `url`. Without the variable, or when it cannot
 * be read, true: it is the backup host's, and the operator's shell need not hold it.
 */
function backupNames(env, url) {
  const raw = String(env.BACKUP_DATABASES ?? '').trim();
  if (raw === '') return true;
  try {
    return parseDatabases(raw).some((d) => placeOf(d.url) === placeOf(url));
  } catch {
    return true;
  }
}

/** The roles of `had` that `has` lacks. */
const missingOf = (had, has) => [...had.keys()].filter((role) => !has.has(role));

async function swapRegistered(pair, platform, ctx) {
  const { env } = ctx.registry;
  const id = pair.databaseId;
  // The URLs are opened here, so the cleaner of the run need not know them.
  let { clean } = ctx;
  let missing = [];
  let backup = false;
  try {
    const result = await swapStandbyCredentials(
      platform,
      id,
      () => ringsOf(env),
      async ({ registry, standby, unopened }, tx) => {
        const urls = [...registry.values(), ...standby.values()];
        const known = cleaner(urls.flatMap((url) => secretsOf(url)));
        clean = (text) => ctx.clean(known(text));
        const using = { connect: ctx.connect, clean, silent: ctx.silent };
        await assertPlatformWritable(tx);
        const { opened, left } = await openedSide(
          pair.name,
          { primary: registry.get('migrator'), standby: standby.get('migrator') },
          ctx.recorded('open', pair.name)?.openedAt,
          using,
        );
        try {
          backup = backupNames(env, left.url);
          if (opened.side === 'primary') {
            missing = missingOf(standby, registry);
            return 'unchanged';
          }
          missing = [...new Set([...missingOf(registry, standby), ...unopened])];
          await withDeadline(PROVE_MS, `the proof of the credentials of "${pair.name}"`, () =>
            prove(pair, opened, standby, using),
          );
          // Once more: the proof took its time, and a fence may have come meanwhile.
          await assertPlatformWritable(tx);
          return 'swap';
        } finally {
          await Promise.all([closeDb(opened.sql), closeDb(left.sql)]);
        }
      },
      { withoutDispatch: ctx.mode === 'disaster' },
    );
    for (const role of ['client', 'admin', 'migrator', 'dispatch']) {
      try {
        forgetCredential(id, role, env);
      } catch (e) {
        // The environment of this command need not name the platform database for every role.
        if (!(e instanceof DbEnvError)) throw e;
      }
    }
    return { result, ...(missing.length > 0 && { missing }), ...(backup && { backup }) };
  } catch (e) {
    throw cleanError(e, clean);
  }
}

/**
 * The sides of the platform's pair of this run, looked for once in a run, whichever pair asks first: with
 * the old region gone each look takes the time it takes to give up on it.
 */
function platformSides(ctx) {
  const { registry } = ctx;
  if (registry.sides === undefined) {
    const { platformPair } = registry;
    const looking = openedSideOf(
      platformPair,
      ctx.recorded('open', platformPair.name)?.openedAt,
      ctx,
    );
    registry.sides = looking;
    // A failed look is not remembered.
    looking.catch(() => {
      registry.sides = undefined;
    });
  }
  return registry.sides;
}

async function recordSwitched(pair, platform, ctx) {
  const { leftUrl } =
    pair === ctx.registry.platformPair
      ? await platformSides(ctx)
      : await openedSideOf(pair, ctx.recorded('open', pair.name)?.openedAt, ctx);
  await platform.begin(async (tx) => {
    await assertPlatformWritable(tx);
    await markStandbySwitched(tx, pair.databaseId);
  });
  const backup = backupNames(ctx.registry.env, leftUrl);
  return { result: 'recorded', ...(backup && { backup }) };
}

/**
 * Stage `registry` of one pair, on the platform's primary of now: the side this run opened when the
 * platform's pair is in the run (`ctx.registry.platformPair`), else the one the registry was read on.
 * `ctx`: `connect`, `clean`, `silent` (`connectKnowing`), `recorded(stage, name)` (what the state file holds)
 * and `registry` (`{ env, platform, platformPair }`). Several pairs may be swapped at the same time: each
 * locks the rows of its own database only. Returns `{ result: 'swapped' | 'unchanged' | 'recorded', missing?, backup? }`:
 * `missing` the roles the registry has no credential for any more, `backup` that BACKUP_DATABASES names
 * the old side. Repeat-safe.
 */
export async function swapPair(pair, ctx) {
  const { registry } = ctx;
  const { url } = registry.platformPair ? await platformSides(ctx) : registry.platform;
  const platform = ctx.connect(url, APP);
  try {
    return await (pair.registered ? swapRegistered : recordSwitched)(pair, platform, ctx);
  } finally {
    await closeDb(platform);
  }
}
