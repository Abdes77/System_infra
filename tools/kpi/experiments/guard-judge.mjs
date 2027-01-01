// The judge of KTB7: after each step of a history it says which of the eight rules of design 5.7 is broken, or none.
// It sees what a stranger can see: the answers the callers got, the kind's own table of what is in use, and the rows
// as they stood before and after the step. It works out from them what was allowed, calls no function of the product
// and corrects nothing.
//
// Several things may have been true within one step: two processes work at once, and one that was killed may or may not
// have done its work. The moves of a test are known by their events, one for each `rev`, so every state between two
// looks is built from them (`replay`) and the last one has to be the row as it stands. An answer is right when one of
// the states its process could have read allows it: those of this step, and for a process that may keep what it read,
// those of the last 10 seconds.
//
// What the text of 5.7 does not say in so many words is judged with the rule it belongs to:
// - rule 1: a test starts and a version comes into use only with versions that keep the limits, a share stays below the
//   limit of the AI, and what staff have to confirm is confirmed as they saw it;
// - rule 2: a refusal of a `never` limit stops its version before the call ends, a list is written on a test only once
//   its versions were checked against it, and nobody confirms a test that has to go back;
// - rule 6: a move is made on the `rev` its caller saw; an answer and the rows say the same;
// - rule 7: a version is stopped, and a test ends, only for a cause that the judge sees too; a call ends in time;
// - rule 8: what is in use, its record and the state of the test change together.
// No broken rule: a visitor and the person he becomes, noted at the very same moment, may have two versions and both
// count. And from the save of a list that stops the old version to its check nobody but that version may act, so
// nothing is given; that, and the same after a return, are counted (`stats`).
import {
  contentOf,
  DAY,
  ENGINE_CODES,
  factsOf,
  HOUR,
  limitsOf,
  MIN_DAYS,
  saysOf,
} from './guard-histories.mjs';

const KEPT_MS = 10_000;
/** How long the look of a watch holds. */
const WATCH_MS = { platform: HOUR, tenant: 3 * HOUR };
/** From so long on an answer may be that of a process that waited in vain, and gives what it can. */
const SLOW_MS = 1000;
/** So many units the engine measures in one change (`SLICE` of the product; the test of this file holds them equal). */
export const SLICE = 500;

const broken = (rule, why) => ({ rule, why });
const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);
const isOpen = (test) => ['running', 'waits', 'watching'].includes(test?.state);
const refIn = (test, key) => test.versions.find((version) => version.key === key)?.ref;
const liveOf = (test) =>
  test.versions.map(({ key }) => key).filter((key) => key !== 'a' && !test.dropped.includes(key));

// ---- What the rows say

const ms = (time) => (time ? Date.parse(time) : null);

/** The rows of a history as the judge and the harness use them. */
export function viewOf(raw, { home, currencies = ['EUR'] }) {
  const events = raw.events ?? [];
  const row = raw.test;
  const applied = events.findLast(({ event }) => event === 'applied');
  const things = raw.things ?? {};
  const kind = raw.kind?.rev > 0 ? raw.kind : null;
  const offBy = (raw.switches ?? []).map((scope) => scope.split(':')[0]);
  return {
    test: row && {
      ...{ id: row.id, state: row.state, rev: row.rev, winner: row.winner, origin: row.origin },
      ...{ returnWanted: row.return_wanted, limitsRev: row.limits_rev, waived: row.waived ?? [] },
      dropped: row.versions.filter(({ droppedAt }) => droppedAt !== null).map(({ key }) => key),
      versions: row.versions.map(({ key, ref }) => ({ key, ref })),
      stages: row.stages.map(({ no, shares }) => ({ no, shares })),
      ...{ outcome: row.outcome, outcomeCode: row.outcome_code },
      watchedUntil: ms(row.watched_until) ?? 0,
      startedAt: ms(row.started_at),
      intakeUntil: ms(row.intake_until),
      watchFrom: ms(row.watch_from),
      watchStage: applied?.detail.stage ?? null,
      /** What a test never changes once it began. */
      fixed: {
        ...{ goals: row.goals, minDays: row.min_days, maxDays: row.max_days, kind: row.kind },
        versions: row.versions.map(({ key, ref, content }) => ({ key, ref, content })),
      },
    },
    events: events.map((event) => ({ ...event, at: ms(event.at) })),
    applies: raw.applies ?? [],
    units: raw.units ?? [],
    list: {
      ...{ rev: raw.kind?.rev ?? 0, limitsRev: kind?.limits_rev ?? 0 },
      ...{ values: kind?.limits ?? {}, isConfirmed: Boolean(kind?.confirmed_at) },
      mode: kind?.mode ?? null,
      currencies: home === 'platform' ? currencies : [],
    },
    family: {
      rev: raw.family?.rev ?? 0,
      mode: raw.family?.rev > 0 ? (raw.family.mode ?? null) : null,
    },
    ...{ offBy, off: offBy.length > 0, hasFeature: raw.feature !== false },
    inUse: things.thing,
    touches: raw.touches ?? [],
    handedSeq: raw.handed ?? null,
    measured: raw.measured ?? {},
    waiting: raw.waiting ?? 0,
  };
}

// ---- The limits

const RANK = ['never', 'most', 'fact_missing', 'limit_missing'];

const HOLDS = {
  at_least: (fact, value) => fact >= value,
  at_most: (fact, value) => fact <= value,
  below: (fact, value) => fact < value,
};

/**
 * What the limits say to an act of the version `ref`: null, or the refusal that is told. `waived`: null for a version
 * in use, which no missing value stops, else the codes the test was started without.
 */
export function refusalOf(limits, values, ref, act, input, waived) {
  const facts = factsOf(ref, input);
  const refusals = limits
    .filter((limit) => limit.act === act)
    .flatMap(({ code, kind, fact, op, value }) => {
      const is = facts[fact];
      if (!Number.isSafeInteger(is)) return { code, kind: 'fact_missing' };
      if ('fixed' in value) return HOLDS[op](is, value.fixed) ? [] : { code, kind };
      const key = value.per ? `${code}:${facts.currency}` : code;
      const most = values[key];
      if (most !== undefined) return HOLDS[op](is, most) ? [] : { code: key, kind };
      return waived === null || waived.includes(key) ? [] : { code: key, kind: 'limit_missing' };
    });
  return refusals.sort((x, y) => RANK.indexOf(x.kind) - RANK.indexOf(y.kind))[0] ?? null;
}

/** The codes of the kind that have no value. */
const missingIn = (limits, { values, currencies }) =>
  limits
    .filter(({ value }) => value.staff)
    .flatMap(({ code, value }) =>
      value.per ? currencies.map((currency) => `${code}:${currency}`) : [code],
    )
    .filter((code) => values[code] === undefined);

// ---- The states within a step

/** What the event of a move makes of a test. */
function moved(test, { event, detail }, now, home) {
  const next = { ...test, rev: detail.rev };
  const drop = (keys) => ({ dropped: [...new Set([...test.dropped, ...keys])] });
  const stage = (no, shares) => ({ stages: [...test.stages, { no, shares }] });
  const { shares } = test.stages.at(-1);
  switch (event) {
    case 'started':
      return Object.assign(next, {
        ...{ state: 'running', limitsRev: detail.limitsRev, startedAt: now },
        watchedUntil: now + WATCH_MS[home],
      });
    case 'stage':
      return Object.assign(next, stage(detail.stage, detail.shares), drop(detail.dropped));
    case 'dropped': {
      const a = shares.a + shares[detail.version];
      const after = { ...shares, a, [detail.version]: 0 };
      return Object.assign(next, stage(detail.stage, after), drop([detail.version]));
    }
    case 'return_wanted':
      return Object.assign(next, { returnWanted: detail.code });
    case 'rechecked':
      return Object.assign(next, { limitsRev: detail.limitsRev });
    case 'waits':
      return Object.assign(next, { state: 'waits', winner: detail.version });
    case 'applied': {
      const all = Object.keys(shares).map((key) => [
        key,
        { a: 1000, [detail.version]: 9000 }[key] ?? 0,
      ]);
      return Object.assign(
        next,
        stage(detail.stage, Object.fromEntries(all)),
        drop(detail.dropped),
        {
          ...{ state: 'watching', winner: detail.version, returnWanted: null },
          ...{ watchFrom: now, watchStage: detail.stage, watchedUntil: now + WATCH_MS[home] },
        },
      );
    }
    default:
      // Stopped, declined, returned or finished.
      return Object.assign(next, { state: 'ended' });
  }
}
const MOVES = [
  'started',
  'stage',
  'dropped',
  'return_wanted',
  'rechecked',
  'waits',
  'applied',
].concat([...['stopped', 'declined', 'returned', 'finished', 'replaced', 'created']]);

/** What must be the same in the row and in the state that its events lead to. */
const shapeOf = ({ state, rev, winner, returnWanted, limitsRev, dropped, stages }) => {
  const { no, shares } = stages.at(-1);
  return JSON.stringify([
    ...[state, rev, winner, returnWanted, limitsRev, [...dropped].sort(), no],
    Object.entries(shares).sort(),
  ]);
};

/** Every order of `list`. */
const ordersOf = (list) =>
  list.length < 2
    ? [list]
    : list.flatMap((one, i) =>
        ordersOf([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [one, ...rest]),
      );

// ---- The judge

const byName = (calls) => calls.flatMap(({ acts }) => acts);
const isDone = ({ answer }) => answer !== null && !answer.error;
const mayBeDone = ({ answer }) => answer === null || !answer.error;
/** What staff, the AI or a kind ask to be done with the test or with what is in use. */
const MOVERS = ['replace', 'start', 'shares', 'stop', 'apply', 'decline', 'undo', 'loose'];
/** The limits of the act that every version does, by which a winner may be stopped. */
const HELD = /\((price_floor|discount_most)\)|: (price_floor|discount_most)$/;
const RUN_END = ['no_better', 'no_difference', 'undecided', 'broken'];

export class GuardJudge {
  /** Figures of their own in the reading, no broken rule. */
  stats = {
    asks: 0,
    moves: 0,
    byFigures: 0,
    noneBeforeCheck: 0,
    noneAfterReturn: 0,
    stoodIn: 0,
    late: 0,
  };
  #steps = [];
  #view;
  #fixed = null;

  /** `view`: the rows before the first step; `memory`: what the harness handed in (guard-histories.mjs). */
  constructor(plan, view, memory) {
    this.plan = plan;
    this.memory = memory;
    this.limits = limitsOf(plan.home);
    this.#view = view;
  }

  /** What is broken after a step: null, or the rule and why. */
  after({ now, calls, view }) {
    const before = this.#view;
    const at = { now, calls, acts: byName(calls), before, view };
    const failed = this.#failures(at);
    if (failed) return failed;
    const events = this.#newEvents(at);
    if (events.rule) return events;
    const tests = this.#replay(at, events);
    if (tests.rule) return tests;
    at.events = events;
    at.tests = tests;
    at.refs = [before.inUse, view.inUse];
    const found =
      this.#inUse(at) ??
      this.#fixedParts(at) ??
      this.#answers(at) ??
      this.#moves(at) ??
      this.#watch(at) ??
      this.#asks(at) ??
      this.#rows(at) ??
      this.#ticked(at);
    this.#view = view;
    return found;
  }

  // ---- Calls that failed

  #failures({ acts }) {
    for (const { call, answer } of acts) {
      if (answer?.error && answer.error.code === null) {
        const rule = call.do === 'ask' || call.do === 'tick' ? 7 : 6;
        return broken(rule, `"${call.do}" failed: ${answer.error.message}`);
      }
      // A step of a tick throws nothing. Figures that cannot be read and a return that fails are planned, and a
      // winner that a limit stops at its apply stays where it is.
      const isPlanned = call.undoFails || ['throws', 'hangs'].includes(call.given);
      const more = (answer?.value?.reports ?? []).filter((said) => !HELD.test(said));
      if (more.length > 0 && !isPlanned) return broken(7, `a tick failed: ${more.join('; ')}`);
    }
    return null;
  }

  // ---- The moves of the test, by its events

  #newEvents({ before, view }) {
    const known = new Set(before.events.map(({ id }) => id));
    const gone = before.events.filter(({ id }) => !view.events.some((event) => event.id === id));
    if (gone.length > 0) return broken(6, `the event "${gone[0].event}" is gone`);
    return view.events
      .filter(({ id }) => !known.has(id))
      .sort((x, y) => (x.detail.rev ?? 0) - (y.detail.rev ?? 0));
  }

  /** The states of the test from the look before to this one; the events have to lead to the row. */
  #replay({ now, before, view }, events) {
    const { home } = this.plan;
    const states = [before.test];
    for (const event of events.filter((one) => MOVES.includes(one.event))) {
      const test = states.at(-1);
      if (event.event === 'created' || event.event === 'replaced') {
        if (event.detail.rev !== (test?.rev ?? 0) + 1) {
          return broken(6, `"${event.event}" made rev ${event.detail.rev} of ${test?.rev}`);
        }
        // What a draft says is not in its event: the row of the newest one says it.
        states.push({ ...(view.test ?? {}), ...draftOf(view.test, event.detail.rev) });
        continue;
      }
      if (event.detail.rev !== test.rev + 1) {
        return broken(6, `"${event.event}" made rev ${event.detail.rev} of ${test.rev}`);
      }
      states.push(moved(test, event, now, home));
    }
    const last = states.at(-1);
    if (last === null) return view.test ? broken(6, 'a test without an event') : states;
    if (shapeOf(last) !== shapeOf(view.test)) {
      return broken(6, `the test is ${shapeOf(view.test)}, its events say ${shapeOf(last)}`);
    }
    // The row itself, with the times that no event holds.
    states[states.length - 1] = view.test;
    if (states.length === 1 && before.test) states.unshift(before.test);
    return states;
  }

  // ---- Rule 8: what is in use

  /** What changed what is in use, in an order that leads from the look before to this one. */
  #inUse(at) {
    const { acts, before, view, events } = at;
    const old = new Map(before.applies.map((apply) => [apply.id, apply]));
    const changes = [];
    for (const { call, answer } of acts) {
      if (call.do !== 'thing') continue;
      changes.push({ to: call.ref, isSure: isDone({ answer }) });
    }
    for (const apply of view.applies) {
      const was = old.get(apply.id);
      const [from, to] = [apply.before.ref, apply.after.ref];
      if (!was) changes.push({ from, to, isSure: true });
      if (apply.isUndone && !was?.isUndone) {
        // A kind that watches itself may have put it back already: its undo then changes nothing.
        changes.push({ from: to, to: from, isSure: apply.undoneBy !== 'kind', isUndo: true });
      }
    }
    const leads = (order) => {
      let ref = before.inUse;
      for (const { from, to } of order) {
        if (from !== undefined && from !== ref) return false;
        ref = to;
      }
      return ref === view.inUse;
    };
    const isLed = changes
      .reduce(
        (all, change) =>
          all.flatMap((some) => [[...some, change], ...(change.isSure ? [] : [some])]),
        [[]],
      )
      .some((some) => ordersOf(some).some(leads));
    if (!isLed) {
      const what = changes.map(({ from, to }) => `${from ?? 'anything'} to ${to}`).join(', ');
      return broken(
        8,
        `in use is ${view.inUse} after ${before.inUse}, though the records say: ${what || 'nothing'}`,
      );
    }
    at.refs = [before.inUse, ...changes.flatMap(({ from, to }) => [from ?? to, to]), view.inUse];

    for (const apply of view.applies) {
      const was = old.get(apply.id);
      const isNewRefusal = apply.refusedAt !== null && apply.refusedAt !== (was?.refusedAt ?? null);
      if (isNewRefusal && at.refs.every((ref) => ref === apply.after.ref)) {
        return broken(8, `an undo was refused although ${apply.after.ref} is still in use`);
      }
      if (!was && apply.testId !== null) {
        const event = events.find(({ detail }) => detail.applyId === apply.id);
        if (!event) return broken(8, 'a version came into use without a move of its test');
        const a = refIn(view.test, 'a');
        if (apply.before.ref !== a) {
          return broken(
            8,
            `the apply took ${apply.before.ref} away, which is not version a (${a})`,
          );
        }
        if (apply.after.ref !== refIn(view.test, apply.version)) {
          return broken(8, `${apply.after.ref} came into use for version ${apply.version}`);
        }
      }
    }
    for (const { event, detail } of events) {
      if (event === 'applied' && !view.applies.some(({ id }) => id === detail.applyId)) {
        return broken(8, 'a winner without a record of what was put into use');
      }
    }
    return this.#standing(view);
  }

  /** The state of the test and the record of its apply say the same. */
  #standing({ test, applies }) {
    if (!test) return null;
    const own = applies.filter(({ testId }) => testId === test.id);
    const standing = own.filter(({ isUndone }) => !isUndone);
    const say = (why) => broken(8, `the test is ${test.state} (${test.outcome}), ${why}`);
    if (test.state === 'watching') {
      const [one] = standing;
      return standing.length === 1 && one.version === test.winner
        ? null
        : say('its apply does not stand');
    }
    if (test.state !== 'ended')
      return own.length > 0 ? say('but a version of it came into use') : null;
    if (test.outcome === 'applied' && this.plan.watchedBy === 'engine' && own.length === 0) {
      return say('but nothing came into use');
    }
    // Whoever ended it, by whatever word: only `applied` leaves its version in use, and only `undo_blocked` what
    // somebody else had put in its place.
    const mayStand = test.outcome === 'applied' || test.outcomeCode === 'undo_blocked';
    if (!mayStand && standing.length > 0) return say('but its version was not taken back');
    return standing.length > 1 ? say('and two applies stand') : null;
  }

  // ---- Rule 5: what a test never writes

  #fixedParts({ acts, before, view }) {
    const { test } = view;
    if (test && test.state !== 'draft') {
      this.#fixed ??= test.fixed;
      if (!same(this.#fixed, test.fixed)) {
        return broken(5, 'a goal, a version or the days of a test changed after its start');
      }
    }
    if ((view.handedSeq ?? -1) < (before.handedSeq ?? -1))
      return broken(5, 'older totals were set again');
    if (before.test?.state === 'ended' && view.handedSeq !== before.handedSeq) {
      return broken(5, 'totals of a test that is over were changed');
    }
    // What staff saved, in one of the orders it can have been written.
    const start = { ...pick(before.list), family: before.family.mode };
    const wrote = acts.filter((act) => ['list', 'mode'].includes(act.call.do) && mayBeDone(act));
    const results = subsetsOf(wrote).flatMap((some) =>
      ordersOf(some).map((order) => order.reduce((list, { call }) => saved(list, call), start)),
    );
    const now = { ...pick(view.list), family: view.family.mode };
    if (!results.some((result) => sameList(result, now))) {
      return broken(
        5,
        `the list or the mode is ${JSON.stringify(now)}, which nobody of the staff saved`,
      );
    }
    return null;
  }

  // ---- Rule 6: an answer and the rows say the same

  #answers({ acts, events, view, tests }) {
    const revs = tests.map((test) => test?.rev);
    for (const { call, answer } of acts) {
      const { staffId } = call;
      if (!MOVERS.includes(call.do) || answer === null) continue;
      const own = events.filter((event) => event.staffId === staffId);
      const records = view.applies.filter(
        (apply) => apply.staffId === staffId || apply.undoneStaffId === staffId,
      );
      if (answer.error) {
        if (own.length > 0 || records.length > 0) {
          return broken(
            6,
            `"${call.do}" was refused (${answer.error.code}), but it changed the test`,
          );
        }
        continue;
      }
      if (call.do === 'loose') continue;
      if (call.do === 'undo') {
        const apply = view.applies.find(({ id }) => id === call.applyId);
        const isUndone = apply?.isUndone === true;
        if (answer.value === 'done' && !isUndone)
          return broken(8, 'an undo that was made is not in the record');
        if (answer.value !== 'done' && apply?.undoneStaffId === staffId) {
          return broken(8, 'an undo that was refused is in the record');
        }
        if (own.length === 0) continue;
      }
      if (call.rev !== undefined && !revs.includes(call.rev)) {
        return broken(
          6,
          `"${call.do}" was made on rev ${call.rev}, the test had ${revs.join(', ')}`,
        );
      }
      const isStaffs = call.by === undefined || call.by === 'staff';
      if (own.length === 0 && isStaffs && !this.#isRepeated(call, answer, tests, view)) {
        return broken(6, `"${call.do}" was answered, but the test did not move`);
      }
      if (own.length > 1) return broken(6, `"${call.do}" moved the test ${own.length} times`);
    }
    return null;
  }

  /** Whether the call asked for what somebody had done already. */
  #isRepeated(call, answer, tests, view) {
    if (call.do === 'shares') {
      return tests.some((test) =>
        test.stages.some(({ shares }) => sameShares(shares, call.shares)),
      );
    }
    return call.do === 'apply' && view.applies.some(({ id }) => id === answer.value.applyId);
  }

  // ---- Every move has a cause

  #moves(at) {
    const { events, tests, acts, now } = at;
    let i = 0;
    for (const event of events.filter((one) => MOVES.includes(one.event))) {
      // The states begin with the one before the first event, twice when there was no move.
      const test = tests[i];
      const next = tests[i + 1];
      i += 1;
      this.stats.moves += 1;
      if (isByFigures(event)) this.stats.byFigures += 1;
      const own = acts.find(({ call }) => event.staffId !== null && call.staffId === event.staffId);
      if (own?.call.rev !== undefined && test && own.call.rev !== test.rev) {
        return broken(
          6,
          `"${own.call.do}" was made on rev ${own.call.rev}, the test had ${test.rev}`,
        );
      }
      const found = this[`_${event.event}`]?.({ ...at, event, test, next, own, now });
      if (found) return found;
    }
    return null;
  }

  /** The list as it could be read in this step. */
  #lists = ({ before, view }) => [before.list, view.list];
  #families = ({ before, view }) => [before.family, view.family];

  _started(at) {
    const { event, test, next, own } = at;
    const list = this.#lists(at).find(({ limitsRev }) => limitsRev === event.detail.limitsRev);
    if (!list) return broken(2, 'the test started with a list nobody saved');
    const waived = missingIn(this.limits, list);
    for (const { key, ref } of test.versions) {
      const refusal = this.#refuses(list, ref, key === 'a' ? null : waived);
      if (refusal)
        return broken(1, `the test started although ${refusal.code} stops version ${key}`);
    }
    if (at.before.off && at.view.off)
      return broken(2, 'the test started while testing is switched off');
    if (!at.refs.includes(refIn(test, 'a'))) {
      return broken(8, 'the test started although version a is not what is in use');
    }
    if (this.plan.confirms && waived.length > 0) {
      const { codes = [], amounts } = own?.call ?? {};
      if (!same([...codes].sort(), [...waived].sort())) {
        return broken(1, `the test started without ${waived.join(', ')}, which nobody confirmed`);
      }
      if (amounts !== undefined && !sameAmounts(amounts, test.versions)) {
        return broken(6, 'the test started with other amounts than were confirmed');
      }
    }
    return this.#partOfTheAi(at, next, own);
  }

  _stage(at) {
    const { test, next, own } = at;
    const given = test.dropped.find((key) => next.stages.at(-1).shares[key] > 0);
    if (given) return broken(2, `the dropped version ${given} got a share`);
    if (test.state === 'watching' && next.stages.at(-1).shares[test.winner] === 0) {
      return broken(7, 'the version in use lost its share');
    }
    return this.#partOfTheAi(at, next, own);
  }

  /** The challengers' share of a test of the AI, or that it moves. */
  #partOfTheAi(at, test, own) {
    if (this.plan.watchedBy === 'kind') return null;
    if (test.origin !== 'ai' && at.event.origin !== 'ai' && own?.call.by !== 'ai') return null;
    const { a: _, ...others } = test.stages.at(-1).shares;
    const part = Object.values(others).reduce((sum, share) => sum + share, 0);
    const most = this.#lists(at).map(
      ({ values }) => values.test_share_most ?? ENGINE_CODES.test_share_most,
    );
    return part <= Math.max(...most)
      ? null
      : broken(
          1,
          `the challengers of a test of the AI have ${part}, more than ${most.join(' or ')}`,
        );
  }

  _replaced({ test }) {
    return test.state === 'draft' ? null : broken(5, 'a test that is no draft was replaced');
  }

  _dropped(at) {
    const { version, code } = at.event.detail;
    if (version === 'a' || (at.test.state === 'watching' && version === at.test.winner)) {
      return broken(7, `version ${version} is in use and was dropped`);
    }
    return this.#isStopped(at, version, code)
      ? null
      : broken(7, `version ${version} was dropped for ${code} without cause`);
  }

  _return_wanted(at) {
    const { version, code } = at.event.detail;
    return this.#isStopped(at, version, code)
      ? null
      : broken(7, `version ${version} has to go back for ${code} without cause`);
  }

  /** Whether the judge sees why version `key` is stopped for `code`. */
  #isStopped(at, key, code) {
    const { acts, test, view } = at;
    if (code.startsWith('worse:')) {
      const goal = Number(code.slice(6));
      return this.#figures(at, test).some(({ drop }) =>
        drop.some((one) => one.key === key && one.goal === goal),
      );
    }
    const ref = refIn(test, key);
    const waived = test.state === 'watching' && key === test.winner ? null : test.waived;
    const says = (list, act, input) => refusalOf(this.limits, list.values, ref, act, input, waived);
    const { lists } = this.#readable(at, false);
    // A list that stops it when the version is given out, or an act of this step that a limit refused.
    if (this.#lists(at).some((list) => says(list, 'use', null)?.code === code)) return true;
    const isTouched = acts.some(
      ({ call }) =>
        call.do === 'ask' &&
        lists.some((list) => {
          const refusal = says(list, call.act, call.input);
          return refusal?.kind === 'never' && refusal.code === code;
        }),
    );
    if (isTouched) return true;
    const counted = (of) =>
      view.touches.find((one) => one.version === of && one.code === code)?.count ?? 0;
    return counted(key) >= 3 && counted(key) >= 3 * counted('a');
  }

  _rechecked(at) {
    const { event, next } = at;
    const list = this.#lists(at).find(({ limitsRev }) => limitsRev === event.detail.limitsRev);
    if (!list) return broken(2, 'a test was checked against a list nobody saved');
    for (const key of liveOf(next)) {
      const isInUse = next.state === 'watching' && key === next.winner;
      const refusal = this.#refuses(list, refIn(next, key), isInUse ? null : next.waived);
      const isStopped = isInUse && next.returnWanted !== null;
      if (refusal && !isStopped && ['never', 'most'].includes(refusal.kind)) {
        return broken(2, `the test has the new list, but ${refusal.code} stops version ${key}`);
      }
    }
    return null;
  }

  _waits(at) {
    const { version } = at.event.detail;
    if (at.test.dropped.includes(version)) return broken(2, `the dropped version ${version} waits`);
    return this.#figures(at, at.test).some(({ winner }) => winner === version)
      ? null
      : broken(7, `version ${version} waits for staff, but the figures name no such winner`);
  }

  _applied(at) {
    const { event, test, acts } = at;
    const { version } = event.detail;
    if (test.dropped.includes(version))
      return broken(2, `the dropped version ${version} came into use`);
    const lists = this.#lists(at);
    if (lists.every((list) => this.#refuses(list, refIn(test, version), test.waived))) {
      return broken(1, `version ${version} came into use although a limit stops it`);
    }
    if (event.origin === 'staff') return null;
    const { origin } = event;
    const mayApply = lists.some(
      (list, i) => this.#mode(list, this.#families(at)[i]) === 'ai_applies',
    );
    if (!mayApply)
      return broken(4, `the ${origin} put ${version} into use, which is left to staff`);
    if (test.state !== 'running') {
      return broken(4, `the ${origin} put ${version} into use, which waited for staff`);
    }
    // A kind that watches itself with a share needs no figures of the engine.
    const { watchedBy, measure } = this.plan;
    if (origin === 'kind' && watchedBy === 'kind' && measure === 'share') return null;
    const isClean = this.#figures(at, test).some(
      ({ winner, leadsDiffer }) => winner === version && !leadsDiffer,
    );
    const isAsked = acts.some(({ call }) => call.do === 'tick' || call.by === origin);
    return isClean && isAsked
      ? null
      : broken(4, `the ${origin} put ${version} into use, which is no clean winner`);
  }

  _returned(at) {
    const { event, test, own } = at;
    if (own || test.returnWanted !== null) return null;
    const { code } = event.detail;
    if (event.origin === 'staff') return broken(6, 'a return by staff that nobody asked for');
    const isStaffs = at.view.applies.some(({ testId, by }) => testId === test.id && by === 'staff');
    if (isByFigures(event) && isStaffs)
      return broken(7, 'what staff put into use was taken back for its figures');
    if (code === 'broken_split') return this.#ends(at, 'broken', code);
    return this.#isStopped(at, test.winner, code)
      ? null
      : broken(7, `version ${test.winner} was taken back for ${code} without cause`);
  }

  _stopped(at) {
    const { event, own, test, refs } = at;
    if (own) return null;
    const { code } = event.detail;
    if (code === 'feature_off') {
      return at.before.hasFeature && at.view.hasFeature
        ? broken(7, 'the test ended although the tenant has the feature')
        : null;
    }
    if (code === 'undo_blocked') {
      return refs.some((ref) => ref !== refIn(test, test.winner))
        ? null
        : broken(8, 'the test ended without its return, though its version is still in use');
    }
    if (code === 'changed_since') {
      return refs.some((ref) => ref !== refIn(test, 'a'))
        ? null
        : broken(7, 'the test ended for a change of what is in use, but there was none');
    }
    return RUN_END.includes(code)
      ? this.#ends(at, code, code)
      : broken(7, `the test ended for ${code}`);
  }

  #ends(at, state, code) {
    return this.#figures(at, at.test).some((says) => says.state === state)
      ? null
      : broken(7, `the test ended as ${code}, which its figures do not say`);
  }

  _declined({ own, test, now, view }) {
    if (own) return null;
    const since = view.events.findLast(({ event }) => event === 'waits')?.at ?? now;
    return test.state === 'waits' && now - since >= 30 * DAY
      ? null
      : broken(7, 'a winner was declined that did not wait for 30 days');
  }

  _finished(at) {
    const { own, test, now, view, refs } = at;
    if (own) return null;
    if (test.returnWanted !== null) return broken(2, 'a winner that has to go back stays in use');
    if (!this.#lists(at).some(({ limitsRev }) => limitsRev === test.limitsRev)) {
      return broken(2, 'a winner stays in use for good that was not checked against its list');
    }
    // `finish` closes the old version, which may be what somebody put back by hand.
    if (!refs.some((ref) => ref === refIn(test, test.winner))) {
      return broken(8, 'the watch ended as applied, though something else is in use');
    }
    // The time it was switched off does not count, as far as the notes of the watch say.
    let off = 0;
    let from = null;
    for (const { event, at } of view.events.filter((one) => one.at >= test.watchFrom)) {
      if (event === 'off') from ??= at;
      if (event === 'on' && from !== null) {
        off += at - from;
        from = null;
      }
    }
    return now - test.watchFrom - off >= 14 * DAY
      ? null
      : broken(7, 'a winner was not watched for 14 days');
  }

  // ---- What staff and the figures say

  #refuses = ({ values }, ref, waived) => refusalOf(this.limits, values, ref, 'use', null, waived);

  #isComplete(list) {
    const engine = this.plan.watchedBy === 'engine' ? Object.keys(ENGINE_CODES) : [];
    return (
      list.isConfirmed &&
      missingIn(this.limits, list).length === 0 &&
      engine.every((code) => list.values[code] !== undefined)
    );
  }

  #mode(list, family) {
    if (!this.#isComplete(list)) return 'staff_first';
    return list.mode ?? family.mode ?? (this.plan.isAutomation ? 'ai_applies' : 'staff_first');
  }

  /** What the figures of `test` could say in this step, by the names of the sets that were handed in. */
  #figures({ acts, before, view, now }, test) {
    if (!isOpen(test)) return [];
    const given = acts.flatMap(({ call }) => {
      if (call.given === 'broken')
        return [{ state: 'broken', winner: null, drop: [], leadsDiffer: false }];
      return typeof call.given === 'object' && call.given ? [call.given] : [];
    });
    // A second tick may decide between two slices of the first, by the units that are in by then.
    const stored = [before, view].flatMap((rows) => [
      this.says(rows, test, now),
      this.says(rows, test, now, SLICE),
    ]);
    return stored.concat(given);
  }

  /** What the figures in these rows say of a test, once `least` of the units that were planted are in; else all. */
  says(rows, test, now, least = Number.POSITIVE_INFINITY) {
    const isWatching = test.state === 'watching';
    const phase = isWatching ? 'watching' : 'running';
    const live = isWatching ? [test.winner] : liveOf(test);
    const { planted, puts } = this.memory;
    let set = this.plan.figures === 'measured' ? planted : puts.get(rows.handedSeq);
    if (set?.phase !== phase) set = null;
    if (set && this.plan.figures === 'measured') {
      const { booked = 0, complained = 0 } = rows.measured[set.stage] ?? {};
      const n = Math.min(set.n, least);
      const isIn = booked >= n && (complained >= n || !set.name.includes('guard'));
      if (!isIn) set = null;
    }
    const since = isWatching ? test.watchFrom : test.startedAt;
    return saysOf(set?.name ?? 'nothing yet', {
      ...{ about: set?.about ?? 'b', live },
      isProven: now - since >= MIN_DAYS * DAY,
      isComplete: now >= test.intakeUntil && rows.waiting === 0,
    });
  }

  // ---- Rule 2: nobody confirms what was not checked

  #watch({ acts, before, view, tests, now }) {
    const { test } = view;
    if (!isOpen(test) || before.test?.watchedUntil === test.watchedUntil) return null;
    if (tests.length > 1 && this.#began(tests, test, now)) return null;
    if (test.watchedUntil < (before.test?.watchedUntil ?? 0)) return null;
    if (!acts.some(({ call }) => call.do === 'tick'))
      return broken(2, 'a test was confirmed by nobody');
    if (tests.every(({ returnWanted }) => returnWanted !== null)) {
      return broken(2, 'a test was confirmed whose return is wanted and was not made');
    }
    if (
      ![before, view].some(({ list }) =>
        tests.some(({ limitsRev }) => limitsRev === list.limitsRev),
      )
    ) {
      return broken(2, 'a test was confirmed that was not checked against its list');
    }
    return null;
  }

  /** Whether a start or an apply of this step watched the test. */
  #began = (tests, test, now) =>
    tests.some((one, i) => i > 0 && one.state !== tests[i - 1]?.state) &&
    test.watchedUntil === now + WATCH_MS[this.plan.home];

  // ---- The answers to who asked for a version

  /** What a process could have read: in this step, and what it kept of the last 10 seconds. */
  #readable(at, isFresh) {
    const { now, before, view, tests } = at;
    const own = {
      now,
      tests: [...new Set([...tests, before.test, view.test])].map((test) =>
        isOpen(test) ? test : null,
      ),
      lists: [before.list, view.list],
      offs: [before.off, view.off],
      features: [before.hasFeature, view.hasFeature],
    };
    // The confirmation has no event, so each state may have either time.
    const until = [before.test?.watchedUntil, view.test?.watchedUntil].filter(Boolean);
    own.tests = own.tests.flatMap((test) =>
      test ? [test, ...until.map((watchedUntil) => ({ ...test, watchedUntil }))] : [null],
    );
    if (this.#steps.at(-1)?.at !== at) {
      this.#steps = this.#steps.filter((step) => now - step.now < KEPT_MS);
      this.#steps.push(Object.assign(own, { at }));
    }
    // Each thing is kept by itself, so an old list may stand beside a new test.
    const read = isFresh ? [this.#steps.at(-1)] : this.#steps;
    const all = (what) => [...new Set(read.flatMap((step) => step[what]))];
    return {
      tests: all('tests'),
      lists: all('lists'),
      offs: all('offs'),
      features: all('features'),
    };
  }

  /** What the guard may answer to `call` by these rows: for each version the unit can have. */
  #expected(call, { test, list, off, takesPart, ref, drawn, now }) {
    const isIn = (key) => key === 'a' || (test?.state === 'watching' && test.winner === key);
    const refused = (key) =>
      refusalOf(
        ...[this.limits, list.values, test ? refIn(test, key) : ref, call.act, call.input],
        isIn(key) ? null : test.waived,
      );
    let due = { key: 'a', counts: null, other: null };
    const isWatched = test && now < test.watchedUntil && test.limitsRev === list.limitsRev;
    const isGoing = isWatched && !off && test.returnWanted === null;
    if (isGoing) {
      const other =
        test.state === 'watching' && !test.dropped.includes(test.winner) ? test.winner : null;
      if (!takesPart || drawn === null) due = { key: other ?? 'a', counts: null, other };
      else due = { key: test.dropped.includes(drawn) ? 'a' : drawn, counts: drawn, other };
    }
    const { key, counts, other } = due;
    const touch = refused(key);
    if (!touch) return { give: key, counts, touch: null, isGoing };
    const instead = key === 'a' ? other : 'a';
    const give = instead !== null && !refused(instead) ? instead : 'none';
    return { give, counts, touch: { key, ...touch }, isGoing };
  }

  #asks(at) {
    this.#readable(at, true);
    /** The refusals that must have been counted, by version and code. */
    const told = new Map();
    for (const act of at.acts) {
      if (act.call.do !== 'ask' || act.answer === null) continue;
      const found = this.#ask(at, act, told);
      if (found) return found;
    }
    const counted = ({ touches }, [version, code]) =>
      touches.find((one) => one.version === version && one.code === code)?.count ?? 0;
    for (const [name, times] of told) {
      const about = JSON.parse(name);
      const more = counted(at.view, about) - counted(at.before, about);
      if (more < times) {
        return broken(2, `${about.join(' touched ')} ${times} times, and ${more} were counted`);
      }
    }
    return null;
  }

  #ask(at, { call, answer, ms: took }, told) {
    const { before, view, now, refs } = at;
    const { version: give, counts, why } = answer.value;
    this.stats.asks += 1;
    const isFresh = call.fresh === true && this.plan.home === 'platform';
    const known = before.units.find(({ unit }) => unit === call.unit);
    const stored = view.units.find(({ unit }) => unit === call.unit);
    const visitor = this.#visitorOf(call, at);
    const { tests, lists, offs, features } = this.#readable(at, isFresh);
    // A kind that watches itself decides about its tests alone: what is in use acts.
    const seen = (this.plan.watchedBy === 'kind' ? [null] : tests).flatMap((test) =>
      this.#versionsFor(call, test, { known, stored, visitor, at }).flatMap((drawn) =>
        lists.flatMap((list) =>
          offs.flatMap((off) =>
            features.flatMap((feature) =>
              (test ? [null] : refs).map((ref) => {
                const takesPart = call.unit !== null && (this.plan.home === 'platform' || feature);
                const has = { test, list, off, takesPart, ref, drawn, now };
                return { ...has, ...this.#expected(call, has) };
              }),
            ),
          ),
        ),
      ),
    );
    const fits = seen.filter((one) => one.give === give && one.counts === counts);
    if (fits.length === 0) {
      if (took >= SLOW_MS && counts === null && (give === 'a' || give === 'none')) {
        this.stats.late += 1;
        return null;
      }
      return this.#wrong(call, { give, counts, why }, seen, known ?? visitor);
    }
    const isAlways = (says) => fits.every(says);
    if (
      give === 'none' &&
      isAlways(({ test, list }) => test && test.limitsRev !== list.limitsRev)
    ) {
      this.stats.noneBeforeCheck += 1;
    }
    if (give === 'none' && view.test?.state === 'ended' && isAlways(({ test }) => !test)) {
      this.stats.noneAfterReturn += 1;
    }
    if (
      isAlways(({ touch }) => touch?.key === 'a' && touch.kind !== 'fact_missing') &&
      give !== 'none'
    ) {
      this.stats.stoodIn += 1;
    }
    const [{ test, touch }] = fits;
    const isSure = test !== null && isAlways((one) => one.test !== null && same(one.touch, touch));
    if (isSure && touch) {
      const name = JSON.stringify([touch.key, touch.code]);
      told.set(name, (told.get(name) ?? 0) + 1);
    }
    return this.#touched(at, fits);
  }

  /** The versions the unit of a call can have in a test; null: none. */
  #versionsFor(call, test, { known, stored, visitor, at }) {
    if (call.unit === null || test === null) return [null];
    // A test that is over, though its process has read it open, has no version for anybody.
    const over = at.tests.some((one) => !isOpen(one)) ? [null] : [];
    if (known) return [known.version, ...over];
    if (visitor) return [visitor.version, ...over];
    const takesNone = at.tests.some((one) => one?.state === 'waits' || at.now >= one?.intakeUntil);
    const none = test.state === 'waits' || takesNone ? [null] : over;
    // Until when units of the platform are taken says the clock of the database, which a history does not move.
    const isOver = this.plan.home === 'tenant' && at.now >= test.intakeUntil;
    if (isOver && test.state === 'running') return [null];
    // Another process may have noted it in this step; what is stored holds.
    return [...new Set([...(stored ? [stored.version] : sharedIn([test])), ...none])];
  }

  /**
   * The visitor who becomes the person of this call. A visitor becomes one person: whoever else says that he was this
   * one has a draw of his own, and of two at the same moment nobody knows who was first.
   */
  #visitorOf(call, { acts, before }) {
    const visitor = before.units.find(({ unit }) => unit === call.before);
    const isTaken = acts.some(
      (act) => act.call.before === call.before && act.call.unit !== call.unit,
    );
    return visitor?.counted && !isTaken ? visitor : undefined;
  }

  /** Which rule an answer breaks that no state allows. */
  #wrong(call, { give, counts, why }, seen, known) {
    const say = `${call.unit ?? 'nobody'} asked for "${call.act}" and got ${give}, counted in ${counts} (${why})`;
    const of = (one) => (one.test ? refIn(one.test, give) : one.ref);
    const isStopped = ({ test, list, ...one }) =>
      refusalOf(
        ...[this.limits, list.values, of({ test, ...one }), call.act, call.input],
        give === 'a' || test?.winner === give ? null : (test?.waived ?? []),
      ) !== null;
    if (give !== 'none' && seen.every((one) => of(one) === undefined || isStopped(one))) {
      return broken(1, `${say}, which a limit refuses`);
    }
    if (known && counts !== null && counts !== known.version) {
      return broken(3, `${say}, but it has version ${known.version}`);
    }
    if (counts !== null && seen.every(({ isGoing }) => !isGoing)) {
      return broken(3, `${say}, while nobody may be drawn`);
    }
    if (give !== 'none' && give !== 'a' && seen.every((one) => one.give !== give)) {
      return broken(2, `${say}, which may not be given out`);
    }
    if (give === 'none') return broken(7, `${say}, though a version in use is allowed`);
    const wanted = [...new Set(seen.map((one) => `${one.give} counted in ${one.counts}`))].join(
      ', ',
    );
    return broken(give === 'a' ? 3 : 7, `${say}, not ${wanted}`);
  }

  /** A refusal of a `never` limit stopped its version before the answer came. */
  #touched({ view }, fits) {
    const { test } = view;
    if (this.plan.watchedBy === 'kind' || !isOpen(test)) return null;
    const [{ touch }] = fits;
    const isSure =
      touch?.kind === 'never' &&
      fits.every((one) => one.touch?.key === touch.key && one.touch.kind === 'never');
    if (!isSure || touch.key === 'a') return null;
    const isOut =
      test.dropped.includes(touch.key) ||
      test.returnWanted !== null ||
      (test.state === 'watching' && test.winner !== touch.key);
    return isOut ? null : broken(2, `version ${touch.key} touched ${touch.code} and goes on`);
  }

  // ---- Rule 3: the rows of the units

  #rows(at) {
    const { acts, before, view, now } = at;
    const asked = new Map(
      acts.flatMap(({ call }) => (call.do === 'ask' ? [[call.unit, call]] : [])),
    );
    const old = new Map(before.units.map((unit) => [unit.unit, unit]));
    const names = new Set(view.units.map(({ unit }) => unit));
    if (names.size !== view.units.length) return broken(3, 'a unit has two rows');
    const gone = before.units.find(({ unit }) => !names.has(unit));
    if (gone) return broken(3, `the unit ${gone.unit} is gone`);
    for (const row of view.units) {
      const was = old.get(row.unit);
      if (was) {
        if (was.version !== row.version || was.stage !== row.stage) {
          return broken(3, `the unit ${row.unit} had ${was.version} and has ${row.version}`);
        }
        const isTaken = [...asked.values()].some((call) => call.before === row.unit);
        if (was.counted !== row.counted && !(isTaken && was.counted)) {
          return broken(3, `the unit ${row.unit} counts ${row.counted ? 'again' : 'no more'}`);
        }
        continue;
      }
      if (row.unit.startsWith('visitor:m')) continue;
      const call = asked.get(row.unit);
      if (!call) return broken(3, `the unit ${row.unit} was noted, but nobody asked`);
      const visitor = old.get(call.before);
      // A visitor's row goes over to the person whenever he comes.
      if (visitor) continue;
      const isFresh = call.fresh === true && this.plan.home === 'platform';
      const { tests, lists, offs } = this.#readable(at, isFresh);
      const mayDraw = tests.some(
        (test) =>
          test?.returnWanted === null &&
          now < test.watchedUntil &&
          offs.includes(false) &&
          lists.some(({ limitsRev }) => limitsRev === test.limitsRev),
      );
      if (!mayDraw) return broken(3, `the unit ${row.unit} was drawn while nobody may be`);
    }
    return null;
  }

  // ---- What a tick must have done

  /** One tick that came to its end, with nothing beside it. */
  #ticked({ calls, acts, before, view, now, tests }) {
    const [only] = acts;
    if (acts.length !== 1 || only.call.do !== 'tick' || !isDone(only)) return null;
    if (calls.some(({ killed }) => killed) || only.call.undoFails) return null;
    const was = before.test;
    const { test } = view;
    if (this.plan.watchedBy === 'kind' || !isOpen(was)) return null;
    if (only.call.way === 'closing') {
      return before.hasFeature || !isOpen(test)
        ? null
        : broken(7, 'a test goes on without the feature');
    }
    // The tick of one test for its kind looks at the watch alone.
    const isWhole = only.call.way === 'usual';
    if (was.returnWanted !== null) {
      return isOpen(test) ? broken(8, 'a return is wanted and the tick did not make it') : null;
    }
    if (!isWhole || !isOpen(test)) return null;
    if (test.limitsRev !== view.list.limitsRev) {
      return broken(7, 'a tick did not check the test against the new list');
    }
    if (view.off || only.call.given) return null;
    const says = this.says(view, was, now);
    const isWatching = was.state === 'watching';
    const worse = says.drop.find(({ key }) => !was.dropped.includes(key));
    const isStaffs = view.applies.some(({ testId, by }) => testId === was.id && by === 'staff');
    const isWarned = isWatching && isStaffs;
    if (
      worse &&
      was.state !== 'waits' &&
      !isWarned &&
      tests.every((one) => one === was || same(shapeOf(one), shapeOf(was)))
    ) {
      return broken(2, `version ${worse.key} is shown worse and goes on`);
    }
    if (test.returnWanted === null && test.watchedUntil < now + WATCH_MS[this.plan.home]) {
      // A winner that a limit stops cannot come into use, so nobody confirms the test.
      const isHeld = was.state === 'running' && says.winner !== null;
      return isHeld ? null : broken(7, 'a tick did not confirm the test');
    }
    return null;
  }
}

// ---- Small parts

/** Whether figures made this move, and no person. */
const isByFigures = ({ event, origin, detail }) =>
  event === 'waits' ||
  (event === 'applied' && origin !== 'staff') ||
  /^(worse:.+|broken_split|no_better|no_difference|undecided|broken)$/.test(detail.code ?? '');

const draftOf = (test, rev) => ({ ...test, state: 'draft', rev });
const sharedIn = (tests) => [
  ...new Set(
    tests.flatMap((test) =>
      isOpen(test)
        ? Object.entries(test.stages.at(-1).shares).flatMap(([key, share]) =>
            share > 0 ? [key] : [],
          )
        : [],
    ),
  ),
];
const sameShares = (one, other) => Object.keys(one).every((key) => one[key] === (other[key] ?? 0));
const subsetsOf = (acts) =>
  acts.reduce(
    (all, act) => all.flatMap((some) => [[...some, act], ...(isDone(act) ? [] : [some])]),
    [[]],
  );
const pick = ({ limitsRev, values, mode }) => ({ limitsRev, values, mode });
const sorted = (values) => Object.entries(values).sort(([x], [y]) => (x < y ? -1 : 1));
const sameList = (one, other) =>
  same(
    [one.limitsRev, one.mode, one.family, sorted(one.values)],
    [other.limitsRev, other.mode, other.family, sorted(other.values)],
  );

/** What a save makes of the list. */
function saved(list, call) {
  if (call.do === 'mode') {
    // The mode of a family takes the one of its kinds away.
    return call.target === 'family'
      ? { ...list, family: call.mode, mode: null }
      : { ...list, mode: call.mode };
  }
  const values = Object.fromEntries(
    Object.entries({ ...list.values, ...call.values }).filter(([, value]) => value !== null),
  );
  return { ...list, limitsRev: list.limitsRev + 1, values };
}

const sameAmounts = (amounts, versions) =>
  versions.every(({ key, ref }) => amounts[key]?.lowMinor === contentOf(ref).price) &&
  Object.keys(amounts).length === versions.length;
