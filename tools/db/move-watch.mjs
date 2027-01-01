// `pnpm db:move run --watch` (docs/design/part-30.md 2.17; TS6DS08b): one process that takes every
// scheduled move through its copy, its window, its switch and its cleaning. It does one thing at a
// time and never waits inside a move: each turn it reads the open moves, chooses the most urgent
// piece of work and does that one. Everything it must know after a restart is in the moves' rows;
// what it keeps itself is only when to come back to a move, and what it has said already.
//
// Two rules keep a window from waiting for the work of another move. Work that can be put off ends
// before the next window: a slice of a copy by its length, everything else by its signal, which a
// look at the rows during the work raises (`lookMs`). And a window whose database stays away is let
// go after `holdMs`; the others get their turn, then it comes first again.
import { setTimeout as delay } from 'node:timers/promises';
import { runMove } from '../../packages/db/src/copy/move.ts';
import { isFinished } from '../../packages/db/src/copy/switch.ts';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

/** The times of the watch in milliseconds; a test makes them shorter. */
export const WATCH_TIMES = {
  /** A piece of a bulk copy. */
  sliceMs: MINUTE,
  /** Work that can be put off ends this long before the window of another move. */
  nearMs: 15 * SECOND,
  /** So often the rows are read during such work. */
  lookMs: 5 * SECOND,
  /** So long a move in its window may wait for a database that is away before others get a turn. */
  holdMs: MINUTE,
  /** The row of a move in its window is touched every 10 s; one older than this has no runner. */
  silentMs: MINUTE,
  /** When a move that ended with an error, or that another runner has, is looked at again. */
  retryMs: MINUTE,
  /** The same for a tenant that could not be measured. */
  measureAgainMs: 10 * MINUTE,
  /** The longest pause when there is nothing to do. */
  idleMs: 15 * SECOND,
  /** A ready move is kept fresh before every copy from this long before its window. */
  readyMs: 15 * MINUTE,
};

/** What a move can need, the most urgent first. */
const RANK = {
  /** The tenant cannot save, and nobody works on it. */
  windowLeft: 1,
  /** Switched, but the old database does not say so yet, or the queue is not rebuilt. */
  switchLeft: 2,
  abort: 3,
  windowDue: 4,
  windowNear: 5,
  copy: 6,
  minutes: 7,
  round: 8,
  clean: 9,
};
/** These are done to their end: a tenant waits for them. */
const NOT_PUT_OFF = new Set([RANK.windowLeft, RANK.switchLeft, RANK.windowDue]);

const IN_WINDOW = new Set(['read_only', 'verifying', 'switching']);

/**
 * The codes in `error` that nothing but a person ends (design 2.21): the check found a difference it
 * could not repair, the target came back from a backup of before the copy, the tenant is not where the
 * move says, a cleaning would have deleted live rows, or the announced time is gone. A new time clears
 * the code; `run --id` tries again.
 */
const NEEDS_PERSON = new Set([
  'verify_failed',
  'target_restored',
  'route_differs',
  'not_hosted',
  'window_missed',
  'notice_missing',
  'lives_here',
  'tenant_unknown',
  'state_differs',
  'own_id_differs',
]);
const codesOf = (error) => (error === null ? [] : error.split(', '));

/** The lines of a run that waits for a database, and those that say nothing about that. */
const WAITS = /^db\.move_(?:window_waits|give_up_waits|platform_away|lane_lost) /;
const NO_NEWS = /^db\.move_(?:window_failed|verify_failed|lock_lost) /;

/** Every open move, the earliest window first. */
async function openMoves(platform) {
  return platform.query(
    `select id::text as id, tenant_id::text as "tenantId", from_database_id as "fromDatabaseId",
            to_database_id as "toDatabaseId", state, window_at as "windowAt",
            expected_minutes as "expectedMinutes", stats, cleanup_after as "cleanupAfter", error,
            (cursor ? 'abort_requested' and state in
              ('scheduled', 'copying', 'ready', 'read_only', 'verifying')) as aborting,
            (extract(epoch from now() - updated_at) * 1000)::float8 as "silentMs"
       from platform.tenant_moves
      where state not in ('done', 'aborted', 'failed')
      order by window_at, id`,
  );
}

/** What the move needs at `now`, whether or not it may be done yet. */
function ranksOf(move, now, leadMs, { readyMs }) {
  const { state } = move;
  if (IN_WINDOW.has(state)) return [RANK.windowLeft];
  const cleaning = move.cleanupAfter !== null && move.cleanupAfter.getTime() <= now;
  if (state === 'cleaning') return [RANK.clean];
  if (state === 'switched') {
    if (!isFinished({ row: move })) return [RANK.switchLeft];
    return cleaning ? [RANK.clean] : [];
  }
  if (move.aborting) return [RANK.abort];
  const ahead = move.windowAt.getTime() - now;
  const ranks = [];
  if (state === 'ready') {
    if (ahead <= 0) ranks.push(RANK.windowDue);
    else if (ahead <= readyMs) ranks.push(RANK.windowNear);
    else if (ahead <= leadMs) ranks.push(RANK.round);
  } else if (ahead <= leadMs) {
    ranks.push(RANK.copy);
  }
  if (move.expectedMinutes === null) ranks.push(RANK.minutes);
  return ranks;
}

/**
 * Works on the open moves until `stop`.
 * - `platform`: a connection of the migrator to the platform database, outside a transaction;
 * - `env`, `deps`: the environment and the further `MoveDeps` of every run (`rebuildPointers`,
 *   `throttle`, `keepDays`), `limits` its `MoveLimits`;
 * - `say(line)`: prints a line without a secret;
 * - `begin(move)`: called before each run of a move, a throw puts the move off;
 * - `measure(move, signal)`: finds and stores the minutes of a move that has none;
 * - `leadMs`: copies begin this long before their window;
 * - `clock`, `sleep`, `times`: for tests.
 */
export async function watchMoves({
  platform,
  env,
  stop,
  say,
  begin,
  measure,
  leadMs,
  deps = {},
  limits = {},
  clock = Date.now,
  sleep,
  times: given = {},
}) {
  const times = { ...WATCH_TIMES, ...given };
  /** When the watch may come back, by move and kind of work. */
  const waits = new Map();
  /** The aborts this watch tried and that only a person can finish. */
  const abortsLeft = new Set();
  /** What was printed last, by move. */
  const told = new Map();

  const keyOf = (move, rank) => (rank === RANK.minutes ? `${move.id} minutes` : move.id);
  const waitFor = (move, rank, until) => {
    waits.set(keyOf(move, rank), { until, at: move.windowAt.getTime(), aborting: move.aborting });
  };
  /** A new window, or an abort, ends every wait: staff want something else now. */
  const waitsUntil = (move, rank) => {
    const wait = waits.get(keyOf(move, rank));
    const same = wait && wait.at === move.windowAt.getTime() && wait.aborting === move.aborting;
    return same ? wait.until : 0;
  };
  const isStuck = (move) =>
    move.aborting
      ? abortsLeft.has(move.id)
      : codesOf(move.error).some((code) => NEEDS_PERSON.has(code));

  /** What could be done now, the most urgent first. */
  const tasksOf = (moves, now) =>
    moves
      .filter((move) => !isStuck(move))
      .flatMap((move) => ranksOf(move, now, leadMs, times).map((rank) => ({ move, rank })))
      .filter(({ move, rank }) => waitsUntil(move, rank) <= now)
      .sort((a, b) => a.rank - b.rank);

  /** When the next window of another move may open. */
  const nextWindow = (moves, except) =>
    Math.min(
      ...moves
        .filter((m) => m.id !== except && m.state === 'ready' && !m.aborting && !isStuck(m))
        .map((m) => Math.max(m.windowAt.getTime(), waitsUntil(m, RANK.windowDue))),
    );

  const choose = (moves, now) =>
    tasksOf(moves, now).find(
      ({ move, rank }) => NOT_PUT_OFF.has(rank) || nextWindow(moves, move.id) > now + times.nearMs,
    );

  /** Whether the work `task` has to make room for another move. */
  const isInTheWay = (task, moves, now) => {
    if (nextWindow(moves, task.move.id) <= now + times.nearMs) return true;
    return tasksOf(moves, now).some(({ move, rank }) => {
      if (move.id === task.move.id) return false;
      // Another runner may be at work there: only a row nobody touches is worth an end of this.
      if (rank <= RANK.switchLeft) return move.silentMs > times.silentMs;
      return task.rank >= RANK.round && rank < task.rank;
    });
  };

  const tell = (move, state, error, refusals = []) => {
    const text = `move ${move.id}: ${state}${error ? `, ${error}` : ''}`;
    if (told.get(move.id) === text) return;
    told.set(move.id, text);
    say(text);
    for (const { code, message } of refusals) say(`  ${code}: ${message}`);
  };
  const tellStuck = (moves) => {
    for (const move of moves.filter(isStuck)) {
      const key = `${move.id} person`;
      const text = `${move.state} ${move.error} ${move.windowAt.getTime()}`;
      if (told.get(key) === text) continue;
      told.set(key, text);
      say(
        `move ${move.id} (${move.state}) needs a person: ${move.error}; it is left alone until ` +
          `it has a new time or "pnpm db:move run --id ${move.id}" was run`,
      );
    }
  };

  const rest = async (ms) => {
    if (sleep) await sleep(ms);
    else await delay(ms, undefined, { signal: stop }).catch(() => {});
  };

  /** One run of a move, without a wait inside it. */
  const run = async (move, moves, signal, hold) => {
    await begin(move);
    let held;
    const log = (line) => {
      say(line);
      if (WAITS.test(line)) held ??= setTimeout(hold, times.holdMs);
      else if (!NO_NEWS.test(line)) {
        clearTimeout(held);
        held = undefined;
      }
    };
    const room = nextWindow(moves, move.id) - times.nearMs - clock();
    try {
      const result = await runMove(
        move.id,
        {
          ...deps,
          env,
          clock,
          ...(sleep ? { sleep } : {}),
          log,
          wait: false,
          signal,
          sliceMs: Math.max(0, Math.min(times.sliceMs, room)),
        },
        limits,
      );
      const { state, next, error, refusals, ended } = result;
      if (ended === 'busy') tell(move, move.state, 'another runner has it');
      else if (state !== null) tell(move, state, error, refusals);
      if (move.aborting && ended === null && next === null && state !== 'aborted') {
        abortsLeft.add(move.id);
      }
      return result.at?.getTime();
    } finally {
      clearTimeout(held);
    }
  };

  const work = async (task, moves) => {
    const { move, rank } = task;
    const unit = new AbortController();
    let yielded = false;
    let looking;
    const look = async () => {
      const now = await openMoves(platform);
      if (!isInTheWay(task, now, clock()) || unit.signal.aborted) return;
      yielded = true;
      unit.abort(new Error('another move comes first'));
    };
    const looks = NOT_PUT_OFF.has(rank)
      ? undefined
      : setInterval(() => {
          // A platform that does not answer is met by the work itself.
          looking ??= look()
            .catch(() => {})
            .finally(() => {
              looking = undefined;
            });
        }, times.lookMs);
    const signal = AbortSignal.any([stop, unit.signal]);
    const again = rank === RANK.minutes ? times.measureAgainMs : times.retryMs;
    let until;
    try {
      if (rank === RANK.minutes) {
        await measure(move, signal);
      } else {
        const hold = () => unit.abort(new Error('the database stays away'));
        until = await run(move, moves, signal, hold);
      }
    } catch (error) {
      if (!signal.aborted || error !== signal.reason) {
        const message = error instanceof Error ? error.message : 'failed';
        say(`move ${move.id}: ${message.split('\n')[0]}`);
        // Whatever state the next run answers is news then.
        told.delete(move.id);
      }
    } finally {
      clearInterval(looks);
      await looking;
    }
    // Work that made room goes on as soon as it can; all other work without a time waits a while.
    waitFor(move, rank, until ?? (yielded ? 0 : clock() + again));
  };

  let away = false;
  while (!stop.aborted) {
    let moves;
    try {
      moves = await openMoves(platform);
    } catch (error) {
      if (!away) say(`the platform database does not answer (${error?.code ?? 'unknown'})`);
      away = true;
      await rest(times.idleMs);
      continue;
    }
    if (away) say('the platform database answers again');
    away = false;
    tellStuck(moves);
    const now = clock();
    const task = choose(moves, now);
    if (task) {
      await work(task, moves);
      continue;
    }
    const later = [...waits.values()].map((wait) => wait.until);
    const events = [nextWindow(moves), ...later].filter((at) => at > now);
    await rest(Math.min(times.idleMs, ...events.map((at) => at - now)));
  }
}
