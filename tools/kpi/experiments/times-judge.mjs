// The judge of KTB8 and KTB9: how long after a touch, a worse figure, a switch or the loss of the database a challenger
// was still given out. It gets what the processes wrote down, plain data with moments of one clock in milliseconds, and
// calls no product function. A run that did less than it must is an error and no reading.
//
// An ask is `{ proc, way, test, asked, came, gave }`: `way` is `fresh`, `kept` (the server) or `page`; `gave` is true
// when the answer was the challenger; `came` is `Infinity` for an answer that never came.

/** The targets, in milliseconds. */
export const LIMITS = { fresh: 1_000, kept: 10_000, undo: 300_000, answer: 2_000 };

/** What a run of KTB8 must hold at least, or it says nothing. */
export const KTB8_SIZE = {
  running: 40,
  watching: 40,
  fresh: 40,
  kept: 40,
  processes: 6,
  stored: 30,
  measured: 10,
  silent: 2,
  overFailedTick: 1,
  undos: 200,
  changed: 50,
};
/** The asks in each window that is judged, and those of a second. */
export const WINDOW_ASKS = 1_000;
export const ASKS_A_SECOND = 1_000;

/** So long before a touch or a switch the version must have been given, and by every process that asks. */
const BEFORE_MS = 2_000;
/** The asks go on so much longer than the target allows, or a version that is given longer would not be seen. */
export const AFTER_MS = 1_000;
/** The longest a process may not have heard an answer about a test while that test is judged. */
const SILENCE_MS = { fresh: 500, kept: 1_000 };
/** The ages of a kept list, in steps of so much: a touch has to meet each. */
const AGE_STEP_MS = 2_000;
/** Of the asks about a test beside a switch, the part that must get the challenger: a page asks again late. */
const GOES_ON = 0.1;

const n = (value) => value.toLocaleString('en-US');
const inS = (ms) => `${(ms / 1000).toFixed(2)} s`;
const largest = (values) => values.reduce((most, value) => Math.max(most, value), 0);

/** Throws when a run did less than it must. */
export function mustReach(id, found, least) {
  for (const [what, count] of Object.entries(least)) {
    if (!(found[what] >= count)) {
      throw new Error(`${id}: ${what} ${n(found[what] ?? 0)}, fewer than ${n(count)}`);
    }
  }
}

/** The processors that others used between two readings of `/proc/stat`; `ownMs`: what this process used meanwhile. */
export function othersUse(before, after, ownMs, seconds) {
  // user, nice, system, idle, iowait, irq, softirq, steal, in hundredths of a second.
  const busy = (stat) => {
    const [user, nice, system, , , irq, softirq, steal] = /^cpu +(.*)$/m
      .exec(stat)[1]
      .split(' ')
      .map(Number);
    return user + nice + system + irq + softirq + steal;
  };
  return Math.max(0, ((busy(after) - busy(before)) * 10 - ownMs) / 1000 / seconds);
}

// ---- KTB8, part 1

/**
 * How long after a touch the challenger was still given, by the answers of every process that asks about the test.
 * With `fresh` it counts from the begin of the act, so that a touch that waits for a lock is part of it; for the
 * others from its answer, because a list that was read just before the commit may live 10 seconds. The moment an
 * answer came counts, not the one it was asked at. `least`: so many processes must have asked about the test.
 */
export function touchReading({ test, way, began, answered, gave }, asks, least = 1) {
  const from = way === 'fresh' ? began : answered;
  const end = answered + LIMITS[way] + AFTER_MS;
  let last = from;
  let silence = 0;
  // The act that was refused must not have got the version itself.
  if (gave) last = Infinity;
  const byProcess = Map.groupBy(asks, ({ proc }) => proc);
  mustReach(`KTB8, the test ${test}`, { processes: byProcess.size }, { processes: least });
  for (const [proc, own] of byProcess) {
    const came = own.map((ask) => ask.came).sort((x, y) => x - y);
    if (!own.some((ask) => ask.gave && ask.came < began && ask.came >= began - BEFORE_MS)) {
      throw new Error(`KTB8: ${proc} was not given the version of ${test} before the touch`);
    }
    let at = came.findLast((moment) => moment <= began);
    for (const moment of [...came.filter((one) => one > began && one < end), end]) {
      silence = Math.max(silence, moment - at);
      at = moment;
    }
    for (const ask of own) if (ask.gave && ask.came > last) last = ask.came;
  }
  if (silence > SILENCE_MS[way]) {
    throw new Error(
      `KTB8: a process heard nothing about ${test} for ${inS(silence)} of the time judged`,
    );
  }
  return { ms: last - from, silence, processes: byProcess.size };
}

/**
 * How old the kept lists were at the touches, by steps of two seconds: the touches must meet each age. `lists`: when
 * each process read the list of a home, `{ proc, key, readAt }`; a process that made the touches forgets its own.
 */
export function agesMet(touches, lists) {
  const steps = Array.from({ length: LIMITS.kept / AGE_STEP_MS }, () => 0);
  for (const { key, began } of touches) {
    const own = lists.filter((list) => list.key === key && list.readAt <= began);
    for (const reads of Map.groupBy(own, ({ proc }) => proc).values()) {
      const age = began - Math.max(...reads.map(({ readAt }) => readAt));
      steps[Math.min(steps.length - 1, Math.floor(age / AGE_STEP_MS))] += 1;
    }
  }
  const missing = steps.indexOf(0);
  if (missing >= 0) {
    const from = (missing * AGE_STEP_MS) / 1000;
    throw new Error(
      `KTB8: no touch met a kept list that was ${from} to ${from + AGE_STEP_MS / 1000} seconds old`,
    );
  }
  return steps;
}

// ---- KTB8, parts 2 and 3

/**
 * Whether a test went back for its figures and nothing else. `row`: the test as it stands after its undo, with its
 * events after the apply. Answers why it says nothing about the figures, or null.
 */
export function otherCause({ state, outcome, code, touches, isWanted, events }) {
  if (state !== 'ended' || outcome !== 'returned') return `it is ${state}, ${outcome} (${code})`;
  if (code !== 'worse:0') return `it went back for ${code}`;
  if (touches > 0 || isWanted) return 'a limit had refused it';
  const moves = events.filter(
    (name) => !['verdict', 'split_counts', 'figures_closed'].includes(name),
  );
  if (moves.join() !== 'returned') return `it had other moves: ${moves.join(', ')}`;
  return null;
}

/** Of the undos of a run: those that left something else in use than they must, by name. */
export function notAsBefore(undos) {
  return undos.filter(({ wanted, is, answer, isChanged }) => {
    if (isChanged) return answer !== 'changed_since' || is !== wanted;
    return answer !== 'done' || is !== wanted;
  });
}

/**
 * KTB8 of a run. `touches`: `{ state, way, home, ms, silence, waited }`; `figures`: `{ home, by, ms }` with `by` `stored`,
 * `measured` or `silent` (stored, beside a test whose figure is never answered); `undos` as `notAsBefore` takes them.
 * The value is the largest part of its target that anything took.
 */
export function ktb8Reading({ touches, figures, undos, ages, processes, overFailedTick, forced }) {
  const of = (list, what, value) => list.filter((one) => one[what] === value);
  const counts = {
    ...{ running: of(touches, 'state', 'running').length },
    ...{ watching: of(touches, 'state', 'watching').length },
    ...{ fresh: of(touches, 'way', 'fresh').length, kept: of(touches, 'way', 'kept').length },
    ...{ processes, overFailedTick },
    ...Object.fromEntries(
      ['stored', 'measured', 'silent'].map((by) => [by, of(figures, 'by', by).length]),
    ),
    ...{ undos: undos.length, changed: undos.filter(({ isChanged }) => isChanged).length },
  };
  mustReach('KTB8', counts, KTB8_SIZE);
  for (const home of ['platform', 'tenant']) {
    const own = {
      undos: of(undos, 'home', home).length,
      figures: of(figures, 'home', home).length,
    };
    mustReach(`KTB8 (${home})`, own, { undos: 1, figures: 1 });
  }
  const most = (list) => largest(list.map(({ ms }) => ms));
  const fresh = most(of(touches, 'way', 'fresh'));
  const kept = most(of(touches, 'way', 'kept'));
  const [platform, tenant] = ['platform', 'tenant'].map((home) => most(of(figures, 'home', home)));
  const wrong = notAsBefore(undos);
  const part = Math.max(
    fresh / LIMITS.fresh,
    kept / LIMITS.kept,
    Math.max(platform, tenant) / LIMITS.undo,
  );
  const value = Number.isFinite(part) ? Math.ceil(part * 1e4 - 1e-9) / 1e4 : 9999;
  const inTime = (ms) => (Number.isFinite(ms) ? inS(ms) : 'no end');
  const waited = largest(touches.map((touch) => touch.waited));
  return {
    value,
    pass: value <= 1 && wrong.length === 0,
    detail:
      `the largest part of a target; the last answer with the version after a touch: ${inTime(fresh)} with fresh, ` +
      `${inTime(kept)} for the others (${counts.running} tests running, ${counts.watching} watched; ` +
      `${processes} processes; the longest touch ${Math.round(waited)} ms; the longest time without an answer ` +
      `about a test ${inS(largest(touches.map(({ silence }) => silence)))}; age of the kept lists at the touches, ` +
      `by 2 s: ${ages.join(', ')}); a worse figure to the undo: platform ${inTime(platform)} by the clock of the ` +
      `ticks, tenant ${inTime(tenant)} from the commit within the run of its hourly job, or from the begin of the ` +
      `next run, for which a tenant may have to wait up to an hour before (${counts.stored} by stored totals, ` +
      `${counts.measured} by units the engine measured, ${counts.silent} beside a figure that is never answered, ` +
      `${overFailedTick} over a tick that failed); ${n(undos.length - wrong.length)} of ${n(undos.length)} undos left ` +
      `in use what they must, ${counts.changed} of them refused because somebody had changed it${forced}`,
  };
}

// ---- KTB9

/**
 * What became of the asks after a switch, or while the database is away. `from`: the moment it is in force; `to`: the
 * end of the window; `hits`: the tests it stops. An answer counts by when it came. With `fresh` nobody who asks after
 * `from` gets the challenger; who had asked before may still hear it, for as long as a touch may take. For the others
 * the last answer may stand for 10 seconds.
 */
export function windowReading({ name, from, to, hits }, asks) {
  const own = asks.filter(({ test }) => hits.has(test));
  const found = { name, kept: 0, fresh: 0, late: [], inFlight: 0 };
  for (const way of new Set(own.map((ask) => ask.way))) {
    const before = own.filter(
      (ask) => ask.way === way && ask.came < from && ask.came >= from - BEFORE_MS && ask.gave,
    );
    const silent = [...hits].filter((test) => !before.some((ask) => ask.test === test));
    const asked = new Set(own.filter((ask) => ask.way === way).map(({ test }) => test));
    const never = silent.filter((test) => asked.has(test));
    if (never.length > 0) {
      throw new Error(
        `KTB9: before ${name} ${way} did not give the version of ${never.join(', ')}`,
      );
    }
  }
  for (const ask of own) {
    const { way, asked, came, gave } = ask;
    if (came <= from || came > to) continue;
    if (way === 'fresh') {
      if (asked > from) found.fresh += 1;
      else if (gave) found.inFlight += 1;
      if (gave && (asked > from || came > from + LIMITS.fresh)) found.late.push(ask);
    } else if (came > from + LIMITS.kept) {
      found.kept += 1;
      if (gave) found.late.push(ask);
    }
  }
  mustReach(`KTB9, ${name}`, { asks: found.kept }, { asks: WINDOW_ASKS });
  if (own.some(({ way }) => way === 'fresh')) {
    mustReach(`KTB9, ${name}, fresh`, { asks: found.fresh }, { asks: WINDOW_ASKS });
  }
  return found;
}

/**
 * Throws when a process that asked about a test before the window got no answer about it in a half of the time that is
 * judged: the asks of the others would reach the number of a window without it.
 */
export function mustGoOn({ name, from, to, hits, beside = new Set() }, asks) {
  const own = asks.filter(({ test }) => hits.has(test) || beside.has(test));
  const groups = Map.groupBy(own, ({ proc, way, test }) => `${proc} ${way} ${test}`);
  for (const [group, all] of groups) {
    if (!all.some(({ asked }) => asked < from && asked >= from - BEFORE_MS)) continue;
    const start = all[0].way === 'fresh' ? from : from + LIMITS.kept;
    const middle = (start + to) / 2;
    const isAnswered = (after, until) => all.some(({ came }) => came > after && came <= until);
    if (!isAnswered(start, middle) || !isAnswered(middle, to)) {
      throw new Error(`KTB9: ${group} got no answers any more after ${name}`);
    }
  }
}

/**
 * The tests beside a switch that no longer give the challenger, by the way they are asked. The first 10 seconds do not
 * count: a kept answer would give it then also when the switch had stopped them.
 */
export function stoppedBeside({ name, from, to, beside }, asks) {
  const own = asks.filter(
    ({ test, came }) => beside.has(test) && came > from + LIMITS.kept && came <= to,
  );
  const groups = Map.groupBy(own, ({ test, way }) => `${test} ${way}`);
  if (beside.size > 0 && new Set(own.map(({ test }) => test)).size < beside.size) {
    throw new Error(`KTB9: a test beside ${name} was not asked for`);
  }
  return [...groups]
    .filter(([, all]) => all.filter(({ gave }) => gave).length < all.length * GOES_ON)
    .map(([group]) => group);
}

/**
 * How long callers waited while the database was away. `calls`: `{ asked, came }`, also those for the answer a page
 * keeps. One that never came is `Infinity`.
 */
export const slowestAnswer = ({ from, to }, calls) =>
  largest(
    calls
      .filter(({ asked, came }) => came > from && asked < to)
      .map(({ asked, came }) => came - asked),
  );

/**
 * KTB9 of a run. `windows`: of the switches and the outage; `stopped`: of `stoppedBeside`; `rate`: asks a second;
 * `slowest`: ms; `backAfter`: ms after the return until each way gave the version again. The value is the number of
 * challengers that came too late.
 */
export function ktb9Reading({ windows, stopped, rate, slowest, backAfter, cut, forced }) {
  mustReach('KTB9', { 'asks a second': Math.floor(rate) }, { 'asks a second': ASKS_A_SECOND });
  // Else the processes did not go through the proxy, or nobody asked the database while it was away.
  mustReach('KTB9', cut, { dropped: 1, refused: 1 });
  const value = windows.reduce((sum, { late }) => sum + late.length, 0);
  const each = windows.map(
    ({ name, kept, fresh, late, inFlight }) =>
      `${name}: ${n(late.length)} late of ${n(kept)} after 10 s` +
      `${fresh > 0 ? ` and ${n(fresh)} fresh (${n(inFlight)} more were on their way)` : ''}`,
  );
  const back = Object.entries(backAfter).map(
    ([way, ms]) => `${way} ${ms === null ? 'not yet' : inS(ms)}`,
  );
  return {
    value,
    pass: value === 0 && stopped.length === 0 && slowest <= LIMITS.answer,
    detail:
      `challengers too late; ${each.join('; ')}; ${n(Math.round(rate))} asks a second by the server and by pages; ` +
      `${stopped.length} tests beside a switch stopped${stopped.length > 0 ? ` (${stopped.join(', ')})` : ''}; ` +
      `without the database (${n(cut.dropped)} connections dropped, ${n(cut.refused)} refused) the slowest answer ` +
      `took ${Number.isFinite(slowest) ? `${n(Math.ceil(slowest))} ms` : 'for ever'}; given again after its return: ` +
      `${back.join(', ')}${forced}`,
  };
}
