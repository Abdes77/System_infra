// Migrations 5990, 5993 and 5996: a workspace whose subscription was cancelled ends on its last paid day, and nobody else
// does (track TUI26, decisions D2, D3, D6, D7, D13, D15, D16 and D19 of autobuild/SPEC.md).
//
// First a model of the rule in TypeScript, written from those decisions: it shares no code and no SQL with
// the migration. It is compared with the database over a table of cases and over generated lives, whose
// steps go through the functions the servers call. Then the cases the decisions name, with days written
// out. Times are seconds from now (ended-support.ts).
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { PlatformApiError, platformApi } from '../../src/index.ts';
import { createTestTenant, newTenantId, withConn } from '../../src/testing.ts';
import {
  type Answer,
  clock,
  DAY,
  dates,
  type Hold,
  hold,
  invoicePaid,
  told as mailed,
  ownDatabase,
  paidFor,
  paidUnclocked,
  pass,
  read,
  rolledBack,
  type Sub,
  save,
  seed,
  setPass,
  stored,
  sub,
  type Time,
  type World,
  world,
} from './ended-support.ts';

ownDatabase();

// ---------- the model ----------

const FORTNIGHT = 14 * DAY;
const CURRENT = ['active', 'trialing', 'past_due'];
const LEFT_BEHIND = ['unpaid', 'paused'];
const NEVER_BEGAN = ['incomplete', 'incomplete_expired'];

/** The latest of the times that are known. */
function latest(...times: Time[]): Time {
  let found: Time = null;
  for (const t of times) if (t !== null && (found === null || t > found)) found = t;
  return found;
}

interface Verdict {
  running: Sub[];
  /** No subscription is current, one was cancelled, nothing else is there but what was left behind. */
  over: boolean;
  /** Every current one has a day it is cancelled to. */
  cancelled: boolean;
  /** The last paid day, of an ended workspace or as if the running ones had ended. */
  day: Time;
  /** The day a hold must reach: to give up what was left behind is no new end. */
  reach: Time;
  /** The debt's rule decides. */
  debt: boolean;
  /** When access ends; Infinity: not before its customer was told. */
  open: Time;
  own: Time;
}

/** The last day of what was paid of one that was given up: as its invoice says, within the period it is in. */
function paidDay(s: Sub): Time {
  const givenUp = LEFT_BEHIND.includes(s.status) || (s.status === 'canceled' && s.unpaid);
  if (!givenUp || s.paidUntil === null) return null;
  return s.periodEnd === null ? s.paidUntil : Math.min(s.paidUntil, s.periodEnd);
}

function judge(w: World): Verdict {
  const began = w.subs.filter((s) => !NEVER_BEGAN.includes(s.status));
  const running = began.filter((s) => CURRENT.includes(s.status));
  const gone = began.filter((s) => s.status === 'canceled');
  const behind = began.filter((s) => LEFT_BEHIND.includes(s.status));
  const over =
    running.length === 0 && gone.length > 0 && gone.length + behind.length === began.length;

  let day: Time = null;
  let reach: Time = null;
  for (const s of gone) {
    const end = s.ended === null ? s.cancelAt : s.ended;
    // Nobody paid the period in which it was given up; it counts only for want of any other day.
    const period = s.unpaid && end !== null ? null : s.periodEnd;
    const paid = paidDay(s);
    day = latest(day, end, period, paid);
    if (!s.unpaid || (end !== null && paid !== null && paid > end))
      reach = latest(reach, end, period, paid);
  }
  for (const s of behind) {
    day = latest(day, paidDay(s));
    reach = latest(reach, paidDay(s));
  }
  const ends = running.map((s) =>
    s.cancelAt !== null && !s.atPeriodEnd ? latest(s.cancelAt, s.periodEnd) : s.periodEnd,
  );
  day = ends.includes(null) ? null : latest(day, ...ends);
  reach = day === null ? null : (latest(reach, ...ends) ?? day);

  const held = reach !== null && w.hold !== null && reach <= w.hold.for ? w.hold : null;
  const untold = held !== null && held.until === Infinity;
  let debt = w.since !== null;
  if (w.since !== null && over && behind.length === 0 && day !== null && w.since >= day) {
    debt = untold && held !== null && w.since < held.at;
  }

  let open: Time = null;
  let own: Time = null;
  if (day !== null) {
    own = untold ? day : latest(day, held === null ? null : held.until);
    const given = [w.grace, w.shut].filter((d) => d !== null);
    if (untold && held !== null) {
      const since = given.filter((d) => d > held.at);
      open = since.length === 0 ? Infinity : latest(day, held.at + FORTNIGHT, ...since);
    } else {
      open = latest(own, ...given);
    }
  }
  return {
    running,
    over,
    cancelled: running.length > 0 && running.every((s) => s.atPeriodEnd || s.cancelAt !== null),
    day,
    reach,
    debt,
    open,
    own,
  };
}

/** What the two functions must answer about `w`. The policy is `default`: 14, 30 and 30 days. */
function expected(w: World): Answer {
  const v = judge(w);
  const closed = w.closedAt !== null;
  const subscribed = w.subs.some((s) => ![...NEVER_BEGAN, 'paused'].includes(s.status));
  const trial = w.trialEnds !== null && !subscribed;
  const ended = v.over && !v.debt;
  const state = { state: 'active', stage: 'ok', restricted: null, shut: null, close: null } as Pick<
    Answer,
    'state' | 'stage' | 'restricted' | 'shut' | 'close'
  >;
  if (closed) {
    Object.assign(state, { state: 'closed', stage: 'shut' });
  } else if (v.debt && w.since !== null) {
    state.restricted = w.grace ?? w.since + 14 * DAY;
    state.shut = w.shut ?? state.restricted + 16 * DAY;
    state.state = state.restricted > 0 ? 'past_due' : state.shut > 0 ? 'restricted' : 'shut';
    state.stage = state.state;
  } else if (trial && w.trialEnds !== null) {
    state.restricted = w.trialEnds;
    state.close = w.shut ?? w.trialEnds + 30 * DAY;
    state.shut = state.close;
    if (w.trialEnds > 0) state.state = 'trialing';
    else if (state.close > 0) Object.assign(state, { state: 'restricted', stage: 'restricted' });
    else Object.assign(state, { state: 'closed', stage: 'shut' });
  } else if (v.running.length > 0) {
    // These rows have no start: of several the newest cannot be told, so `compare` takes either.
    if (v.running.every((s) => s.status === 'trialing')) state.state = 'trialing';
  } else if (ended && v.open !== null && v.open <= 0) {
    Object.assign(state, { state: 'shut', stage: 'shut', shut: v.open });
  }

  const keepDays = Math.max(trial ? 30 : 90, w.keep ?? 0);
  const speaksOfDay = !closed && !v.debt && (ended || v.cancelled) && v.day !== null;
  const goneAt = goneSince(w, v);
  const willBeGone = v.running.length > 0 || ended ? v.open : null;
  const counts = goneAt === null ? null : latest(goneAt, closedLater(w, v));
  const from = counts ?? (willBeGone === Infinity ? null : willBeGone);
  return {
    ...state,
    endsAt: v.cancelled ? v.day : null,
    wouldEndAt: v.running.length > 0 && !v.cancelled ? v.day : null,
    endedAt: ended ? v.day : null,
    dayUnknown: ended && v.day === null,
    openUntil: speaksOfDay && v.open !== Infinity ? v.open : null,
    held: speaksOfDay && v.open === Infinity,
    ownUntil: speaksOfDay ? v.own : null,
    payOpensDays: !closed && v.over && v.debt ? 14 : null,
    goneAt,
    keepDays,
    keepUntil: from === null ? null : from + keepDays * DAY,
    deleteAt: counts === null ? null : counts + keepDays * DAY,
    cancelled: v.over && (v.debt || v.day !== null) && leftLast(w, v.debt),
  };
}

/**
 * Whether an end was asked for on the subscription that was over last; of several, on each (D13). Of one
 * that was over before anything was noted nobody knows: it is enough then that no debt decides. One whose last
 * period nobody paid is placed by the end of that period, before and after it was ended (migration 6009).
 */
function leftLast(w: World, debt: boolean): boolean {
  const over = w.subs.filter((s) => ['canceled', ...LEFT_BEHIND].includes(s.status));
  const day = (s: Sub): Time =>
    s.status === 'canceled' && !s.unpaid ? (s.ended ?? s.cancelAt ?? s.periodEnd) : s.periodEnd;
  const last = latest(...over.map(day));
  return over
    .filter((s) => day(s) === last)
    .every(
      (s) =>
        s.asked ||
        s.atPeriodEnd ||
        s.cancelAt !== null ||
        (!debt && s.status === 'canceled' && !hasNote(s)),
    );
}

/** Those that can go on by themselves: a debt that is heard of is of one of them. */
const canGoOn = (w: World) => w.subs.filter((s) => [...CURRENT, ...LEFT_BEHIND].includes(s.status));

/** Whether something is noted about it, or was: the note stays when what it said is over. */
const hasNote = (s: Sub): boolean =>
  s.noted ||
  s.unpaid ||
  s.asked ||
  s.known ||
  s.stands ||
  [s.heard, s.paid, s.paidUntil].some((t) => t !== null);

/** Its end was asked for: noted when it ended, or in the row still. */
const askedFor = (s: Sub): boolean =>
  s.asked || (s.status === 'canceled' && (s.atPeriodEnd || s.cancelAt !== null));

/**
 * Over by another end since `heard`, one that was asked for or, with `known`, of a debt we knew. Of the same
 * moment: a payment opens it all the same, an end starts no days.
 */
const overByAnother = (w: World, heard: Time, known: boolean): boolean =>
  heard !== null &&
  w.subs.some((s) => {
    if (s.status !== 'canceled') return false;
    const wanted = askedFor(s) || (known && s.known);
    const day = s.ended ?? s.cancelAt ?? s.periodEnd;
    return wanted && day !== null && (known ? day >= heard : day > heard);
  });

/** The 14 days of a debt or its payment go once something runs without a planned end; answers whether it does. */
function goesOn(w: World): boolean {
  const { running, cancelled } = judge(w);
  if (running.length === 0 || cancelled) return false;
  const until = w.hold?.until;
  const gave = (from: Time) => from !== null && from + FORTNIGHT === until;
  if (w.subs.some((s) => gave(s.heard) || gave(s.holdFrom))) w.hold = null;
  return true;
}

/** All that runs has a planned end, and it was left behind before, or only the event of its end is missing. */
const onlyBack = (w: World): boolean => {
  const running = w.subs.filter((s) => CURRENT.includes(s.status));
  return (
    running.length > 0 &&
    running.every((s) => {
      const day =
        s.cancelAt !== null && !s.atPeriodEnd ? latest(s.cancelAt, s.periodEnd) : s.periodEnd;
      const planned = s.atPeriodEnd || s.cancelAt !== null;
      return planned && (s.back !== null || (day !== null && day < 0));
    })
  );
};

/** The debt of `one` was paid, or with null everything the workspace owed. */
function paidTurn(w: World, one: Sub | null): void {
  const on = goesOn(w);
  const runs = w.subs.some((s) => CURRENT.includes(s.status));
  for (const s of one ? [one] : w.subs) {
    if (s.heard === null && !s.known && s.paid === null && s.holdFrom === null) continue;
    s.holdFrom = on ? null : (s.heard ?? s.holdFrom);
    // The period of one that is left behind is paid; while the workspace runs on another, nothing new is.
    const paid = one || !LEFT_BEHIND.includes(s.status) ? null : runs ? s.paid : 0;
    Object.assign(s, { heard: null, known: false, stands: false, paid, noted: hasNote(s) });
  }
}

/** An invoice of `s` was paid, for a period to `until`: noted, and a hold that stood goes on standing. */
function invoicePaidTurn(w: World, s: Sub, until: number): boolean {
  const over = ['canceled', 'incomplete_expired'].includes(s.status);
  if ((over && !hasNote(s)) || (s.paidUntil !== null && s.paidUntil >= until)) return false;
  const { reach } = judge(w);
  Object.assign(s, { paidUntil: until, noted: true });
  holdMoves(w, reach);
  return true;
}

/** A hold that stood for the day `was` stands for the one that is it now. */
function holdMoves(w: World, was: Time): void {
  if (w.hold && was !== null && was <= w.hold.for) {
    w.hold.for = latest(w.hold.for, judge(w).reach) as number;
  }
}

/**
 * The debt of `one`, or with null every debt, is settled, told by a server that names what was paid: no period
 * comes of it. Over, it is open for 14 days from now.
 */
function settledTurn(w: World, one: Sub | null, over: boolean): Time {
  const on = !over && goesOn(w);
  for (const s of one ? [one] : w.subs) {
    if (s.heard === null && !s.known && s.back === null && s.holdFrom === null) continue;
    const left = LEFT_BEHIND.includes(s.status);
    const heard = over && left ? 0 : null;
    const kept = on ? null : (s.heard ?? s.holdFrom);
    const holdFrom = over ? (left || s.back !== null ? 0 : null) : kept;
    Object.assign(s, { heard, holdFrom, known: false, stands: false, noted: true });
  }
  if (!over) return null;
  // One that runs to its planned end: the hold is for that end too, which comes some moments after its day.
  const v = judge(w);
  const end = v.running.length > 0 ? latest(v.day, FORTNIGHT) : null;
  return holdWritten(w, v, end, 0);
}

/** A mail named `day`, until which it is open: no debt it is over by starts its days anew. */
function toldTurn(w: World, day: number): void {
  if (w.hold?.until === Infinity) Object.assign(w.hold, { at: 0, until: Math.max(day, FORTNIGHT) });
  for (const s of w.subs) if (s.heard !== null) s.stands = true;
}

/** `invoice.paid` while no clock runs, of `one`; null: from a server that does not say of which. */
function paidUnclockedTurn(w: World, one: Sub | null): void {
  const noted = (s: Sub) => s.known || s.paid !== null || (s.heard !== null && !askedFor(s));
  if (w.since === null && w.subs.some(noted)) {
    const owed = (s: Sub) => s.heard !== null && !askedFor(s) && !overByAnother(w, s.heard, false);
    if (!judge(w).over) one ? settledTurn(w, one, false) : paidTurn(w, null);
    else if (w.closedAt === null && w.subs.some(owed))
      one ? settledTurn(w, one, true) : paidOverTurn(w);
  }
  clockTurn(w, null);
}

/** The workspace before a save; `near`: only the word of the end of what runs is missing. */
type Before = Verdict & { near: boolean };

/** What the save of `s` notes and holds (D15): it was `was`, and the workspace as `before` says. */
function savedTurn(w: World, s: Sub, was: Sub, before: Before, untold: boolean): void {
  const clear = w.since === null;
  const others = w.subs.filter((one) => one !== s);
  const ran = CURRENT.includes(was.status);
  const ended = s.status === 'canceled' && was.status !== 'canceled';
  let gaveUp = false;
  if (LEFT_BEHIND.includes(s.status)) {
    s.noted = true;
    if (!LEFT_BEHIND.includes(was.status)) Object.assign(s, { back: null, holdFrom: null });
    if (clear) s.heard ??= 0;
    else s.known = true;
    if (before.over) holdMoves(w, before.reach);
    gaveUp = clear && ran && !others.some((one) => CURRENT.includes(one.status));
  } else if (CURRENT.includes(s.status)) {
    ranTurn(w, s, was, before);
  } else if (ended) {
    s.noted = true;
    // It was over before, or its period is paid after all: the hold that stood is of this end too.
    const paid = LEFT_BEHIND.includes(was.status) && was.paid !== null;
    if (before.over || paid) holdMoves(w, before.reach);
    const marked = was.atPeriodEnd || was.cancelAt !== null || s.atPeriodEnd || s.cancelAt !== null;
    if (!marked && (ran || LEFT_BEHIND.includes(was.status))) {
      if (!clear) s.known = true;
      else if (!s.known) s.heard ??= 0;
      const byIt = was.heard !== null && !overByAnother(w, was.heard, true);
      gaveUp = clear && !s.known && (!before.over || byIt);
    }
  }
  if (!gaveUp || !judge(w).over) return;
  const left = w.subs.filter((one) => LEFT_BEHIND.includes(one.status));
  let from = latest(s.heard, ...left.map((one) => one.heard)) as number;
  if (!s.stands && !s.known && (ended || from + FORTNIGHT <= 0)) {
    // No mail had named a day: from now, once, for every debt that is heard of.
    for (const one of w.subs) {
      if (one.heard !== null && !one.stands) Object.assign(one, { heard: 0, stands: true });
    }
    from = 0;
  }
  if (untold || from + FORTNIGHT <= 0) return;
  holdTurn(w, ended ? (judge(w).day ?? 0) : 0, from);
}

/** `s` runs: its debt is paid then, or by another plan that of the workspace; or it was left behind before. */
function ranTurn(w: World, s: Sub, was: Sub, before: Before): void {
  const left = LEFT_BEHIND.includes(was.status);
  const pays = s.status !== 'past_due';
  const heard = s.heard !== null || s.known || s.paid !== null;
  const held = w.subs.some((one) => one.heard !== null || one.holdFrom !== null);
  if (!left && s.back === null && !(pays && heard) && !(s.status === 'active' && held)) return;
  const planned = judge(w).cancelled;
  let first = false;
  if (planned && (before.over || before.near) && left) {
    Object.assign(s, { back: 0, noted: true });
    first = s.heard !== null && s.holdFrom === null;
  } else if (!planned) s.back = null;
  if (w.since === null && pays) first ? settledTurn(w, s, true) : paidTurn(w, s);
  const { hold } = w;
  if (!planned || !before.over || !hold || before.reach === null || before.reach > hold.for) return;
  const ofPayment = w.subs.some(
    (one) => one.holdFrom !== null && one.holdFrom + FORTNIGHT === hold.until,
  );
  if (!left && !ofPayment) return;
  const day = judge(w).reach;
  const least =
    hold.until === Infinity ? (day === null ? null : day + DAY) : latest(day, hold.until);
  hold.for = latest(hold.for, least) as number;
}

function goneSince(w: World, v: Verdict): Time {
  if (w.closedAt !== null) return latest(w.closedAt, w.floor);
  if (!v.over || v.debt || v.open === null || v.open > 0) return null;
  // Later than its last paid day it was used while a debt ran, or on one that was left behind since.
  const used = [
    w.clockAt,
    ...w.subs.filter((s) => LEFT_BEHIND.includes(s.status)).map((s) => s.periodEnd),
  ];
  return latest(v.open, w.floor, ...used.map((t) => (t === null ? null : Math.min(t, 0))));
}

/**
 * What a closed workspace is kept from when that is later than its closing (D19): its last paid day and the
 * dated day it would be open until. Null for one that is not closed, and where neither is known. One that
 * nobody paid for and that ended after the closing (the deletion ends it, say) is judged as while it was left
 * behind: its end is no day that was paid.
 */
function closedLater(w: World, v: Verdict): Time {
  const { closedAt } = w;
  if (closedAt === null) return null;
  const ending = (s: Sub): Time => (s.ended === null ? s.cancelAt : s.ended);
  const late = (s: Sub) =>
    s.status === 'canceled' && s.unpaid && (latest(ending(s), closedAt) as number) > closedAt;
  const given = latest(w.grace, w.shut);
  if (!w.subs.some(late)) {
    // No day is known that was paid: what a hold gave stands all the same.
    if (v.day === null) return holdGives(w);
    if (v.open === null || v.open === Infinity) return v.day;
    return heldLater(w) ? Math.min(v.open, latest(v.day, given, holdGives(w)) as number) : v.open;
  }
  let paid: Time = null;
  for (const s of w.subs) {
    paid = latest(paid, paidDay(s));
    if (s.status === 'canceled' && !late(s)) {
      paid = latest(paid, ending(s), s.unpaid && ending(s) !== null ? null : s.periodEnd);
    } else if (CURRENT.includes(s.status)) {
      paid = latest(paid, s.periodEnd, s.atPeriodEnd ? null : s.cancelAt);
    }
  }
  if (paid === null) return holdGives(w);
  let hold = holdGives(w);
  if (w.hold !== null && w.hold.until === Infinity) {
    // One without a day: a date staff gave since then takes its place, 14 days from then at the least.
    hold = given !== null && given > w.hold.at ? w.hold.at + FORTNIGHT : null;
  }
  return latest(paid, hold, given);
}

/** A dated hold that was written after the closing: it gives no day itself. */
const heldLater = (w: World): boolean =>
  w.hold !== null && w.closedAt !== null && w.hold.until !== Infinity && w.hold.at > w.closedAt;
/**
 * The day a dated hold gives a closed workspace: one that stood at the closing its own. One written since then
 * took the place of what stood, and only what that can have given at most counts: the day itself where the later
 * one does not explain it, else 14 days from the closing. Nothing when an automatic deletion was under way as it
 * was written, and the days that are kept were over: then the day that had been said had come, hold or none.
 * One of staff is made on any day, and says nothing of that.
 */
function holdGives(w: World): Time {
  const { hold, closedAt, deletion } = w;
  if (hold === null || closedAt === null || hold.until === Infinity) return null;
  if (hold.at <= closedAt || hold.until > hold.at + FORTNIGHT) return hold.until;
  const byDeletion =
    deletion !== null &&
    !deletion.byStaff &&
    deletion.started <= hold.at + 300 &&
    (deletion.finished === null || deletion.finished >= hold.at) &&
    hold.at >= closedAt + expected({ ...w, closedAt: null }).keepDays * DAY;
  return byDeletion ? null : Math.min(hold.until, closedAt + FORTNIGHT);
}

/** Both dates of staff become these; the day that held before is kept as the floor. */
function datesTurn(w: World, grace: Time, shut: Time): void {
  if (grace === w.grace && shut === w.shut) return;
  const v = judge(w);
  const said = !v.debt && w.closedAt === null && (v.over || v.cancelled) && v.open !== Infinity;
  const held = goneSince(w, v) ?? (said ? v.open : null);
  if (held !== null) w.floor = latest(w.floor, Math.min(held, 0));
  w.grace = grace;
  w.shut = shut;
}

/** The clock starts at `since` (one that runs keeps its start), or stops. */
function clockTurn(w: World, since: Time): void {
  const ran = w.since !== null;
  w.clockAt = 0;
  if (since === null) {
    w.since = null;
    if (!ran) return;
    const kept = (d: Time) => ((judge(w).over || onlyBack(w)) && d !== null && d > 0 ? d : null);
    datesTurn(w, kept(w.grace), kept(w.shut));
  } else if (!ran) {
    w.since = since;
    const [one, ...more] = canGoOn(w);
    if (one && more.length === 0) Object.assign(one, { known: true, noted: true });
    const subscribed = w.subs.some((s) => ![...NEVER_BEGAN, 'paused'].includes(s.status));
    const trialUnpaid = w.trialEnds !== null && w.trialEnds <= 0 && !subscribed;
    datesTurn(
      w,
      w.grace !== null && w.grace < since ? null : w.grace,
      w.shut !== null && w.shut < since && !trialUnpaid ? null : w.shut,
    );
  }
}

/** The hold for an end on `end`, 14 days from `from`; null: somebody pays. Answers what stands. */
function holdTurn(w: World, end: Time, from = 0): Time {
  const before = judge(w);
  if (end === null) {
    if (w.closedAt !== null || !before.over || !before.debt) {
      if (w.since !== null && w.closedAt === null && onlyBack(w)) return settledTurn(w, null, true);
      if (w.since !== null && !before.over) settledTurn(w, null, false);
      // A debt that began with the end or later, of one that was given up: that is what is paid.
      const givenUp = (s: Sub) =>
        s.status === 'canceled' &&
        !askedFor(s) &&
        (s.heard !== null || (s.unpaid && s.known)) &&
        !overByAnother(w, s.heard ?? s.ended, false);
      if (w.since !== null && before.over && w.closedAt === null && w.subs.some(givenUp))
        return settledTurn(w, null, true);
      return null;
    }
    return settledTurn(w, null, true);
  }
  return holdWritten(w, before, end, from);
}

/** The same, told by a server that names nothing: 14 days from now, or to the end of every period given up. */
function paidOverTurn(w: World): Time {
  const before = judge(w);
  // Looked up before anything is written: what one note says does not depend on the order of the others.
  const beside = w.subs.map((s) => overByAnother(w, s.heard, false));
  for (const [n, s] of w.subs.entries()) {
    if (!s.unpaid && !s.known && s.heard === null) continue;
    // What is only left behind may run again, and this hold goes then: heard of now.
    const left = LEFT_BEHIND.includes(s.status);
    const paid = left && !beside[n] ? 0 : null;
    const heard = left ? 0 : null;
    Object.assign(s, { unpaid: false, known: false, stands: false, heard, paid, noted: true });
  }
  return holdWritten(w, before, null, 0);
}

function holdWritten(w: World, before: Verdict, end: Time, from: number): Time {
  const { day, reach } = judge(w);
  const wanted = end ?? day ?? 0;
  const counted = [wanted, reach, end === null ? before.reach : null].filter((d) => d !== null);
  const stands: Hold | null =
    w.hold !== null && counted.some((d) => w.hold !== null && d <= w.hold.for) ? w.hold : null;
  w.hold = {
    for: Math.max(wanted, day ?? wanted, stands?.for ?? wanted),
    at: 0,
    until: Math.max(wanted, from + FORTNIGHT, stands?.until ?? wanted),
  };
  return w.hold.until === Infinity ? null : w.hold.until;
}

// ---------- comparing ----------

/** The workspaces the database answers otherwise about than the model, in words. */
async function compare(c: SqlRunner, worlds: World[]): Promise<string[]> {
  const out: string[] = [];
  const answers = await read(c, worlds);
  for (const [n, w] of worlds.entries()) {
    const got = answers[n] as Answer;
    const want = expected(w);
    const trialing = w.subs.filter((s) => s.status === 'trialing').length;
    if (trialing > 0 && want.state === 'active' && got.state === 'trialing')
      want.state = 'trialing';
    if (JSON.stringify(got, order) !== JSON.stringify(want, order)) {
      out.push(`${show(w)}\n  got  ${show(got)}\n  want ${show(want)}`);
    }
    // Said once more without the model: who has a current subscription and owes nothing is never shut.
    const current = w.subs.some((s) => CURRENT.includes(s.status));
    if (current && w.since === null && w.closedAt === null && got.stage !== 'ok') {
      out.push(`SHUT WITH A CURRENT SUBSCRIPTION ${show(w)}`);
    }
  }
  return out;
}
const KEYS = Object.keys(expected(world())).sort();
const order = (key: string, value: unknown) =>
  key === '' ? KEYS.map((k) => String((value as Record<string, unknown>)[k])) : value;
const show = (v: unknown) =>
  JSON.stringify(v, (_, x) =>
    x === Infinity ? 'infinity' : typeof x === 'number' && Math.abs(x) >= DAY ? `${x / DAY}d` : x,
  );
/** The holds, dates and clocks that are stored otherwise than the model says. */
async function compareStored(c: SqlRunner, worlds: World[]): Promise<string[]> {
  const rows = await stored(c, worlds);
  return worlds.flatMap((w, n) => {
    const want = { since: w.since, grace: w.grace, shut: w.shut, floor: w.floor, hold: w.hold };
    return show(rows[n]) === show(want)
      ? []
      : [`STORED ${show(w)}\n  got  ${show(rows[n])}\n  want ${show(want)}`];
  });
}

// ---------- the whole table ----------

const STATUSES = [
  'incomplete',
  'incomplete_expired',
  'trialing',
  'active',
  'past_due',
  'canceled',
  'unpaid',
  'paused',
];

function table(): World[] {
  const out: World[] = [];
  const holds = (day: number): (Hold | null)[] => [
    null,
    // Dated: to come, passed, and one that belongs to an earlier end.
    { for: day, at: -6 * DAY, until: 8 * DAY },
    { for: day + DAY, at: -30 * DAY, until: -16 * DAY },
    { for: day - DAY, at: -DAY, until: 13 * DAY },
    // Without a day: set some days ago, and for an earlier end.
    { for: day, at: -5 * DAY, until: Infinity },
    { for: day - DAY, at: -5 * DAY, until: Infinity },
  ];
  // Staff's dates: none; passed; before the hold was set, and since; to come, near and far.
  const staff: [Time, Time][] = [
    [null, null],
    [-20 * DAY, -10 * DAY],
    [null, -DAY],
    [3 * DAY, null],
    [-20 * DAY, 40 * DAY],
  ];
  const full = (subs: () => Sub[], day: number, more: Partial<World> = {}) => {
    // The debt: none; from before the end, at it, after it, and one that began after the hold.
    for (const since of [null, day - 10 * DAY, day, day + DAY, -2 * DAY]) {
      if (since !== null && since > 0) continue;
      for (const h of holds(day)) {
        for (const [grace, shut] of staff) {
          out.push(world(subs(), { since, hold: h, grace, shut, clockAt: since, ...more }));
        }
      }
    }
  };
  // One row and two rows of each status, ended long ago, lately, or with time left that was paid.
  const row = (status: string, day: number): Sub =>
    status === 'canceled'
      ? sub(status, { ended: day, periodEnd: day - 3 * DAY })
      : sub(status, { periodEnd: day - 2 * DAY });
  for (const [n, a] of STATUSES.entries()) {
    for (const day of [-40 * DAY, -3 * DAY, 0, 6 * DAY]) {
      if (a === 'canceled' || day === -3 * DAY) full(() => [row(a, day)], day);
      for (const b of STATUSES.slice(n)) {
        const both = [a, b].includes('canceled') && !NEVER_BEGAN.includes(a);
        if (both && day <= 0 && day !== -3 * DAY) full(() => [row(a, day), row(b, day)], day);
        else if (day === -3 * DAY) {
          for (const since of [null, -20 * DAY, -DAY]) {
            out.push(world([row(a, day), row(b, day)], { since, clockAt: since }));
          }
        }
      }
    }
  }
  // Every mix of the times of a cancelled row, by the status it was given up in; and of a running one.
  const times: Time[] = [null, -50 * DAY, -4 * DAY, 0, 9 * DAY];
  for (const ended of times) {
    for (const cancelAt of times) {
      for (const periodEnd of times) {
        for (const unpaid of [false, true]) {
          for (const since of [null, -10 * DAY]) {
            const one = { ended, cancelAt, periodEnd, unpaid };
            out.push(world([sub('canceled', one)], { since }));
            out.push(
              world([sub('canceled', one), sub('canceled', { ended: -8 * DAY })], { since }),
            );
            out.push(world([sub('canceled', one), sub('unpaid', { periodEnd })], { since }));
            // An invoice of it was paid: for a period that is over, for this one, or beyond the row's.
            for (const paidUntil of [-6 * DAY, 9 * DAY, 30 * DAY]) {
              const h = { for: -4 * DAY, at: -5 * DAY, until: 9 * DAY };
              const paid = { ...one, paidUntil };
              out.push(world([sub('canceled', paid)], { since }));
              out.push(world([sub('canceled', paid)], { since, hold: { ...h } }));
              const left = sub(unpaid ? 'unpaid' : 'paused', { periodEnd, paidUntil });
              out.push(world([sub('canceled', one), left], { since, hold: { ...h } }));
            }
          }
        }
        for (const atPeriodEnd of [false, true]) {
          if (ended !== null) continue;
          for (const status of ['active', 'trialing', 'past_due']) {
            const one = { cancelAt, periodEnd, atPeriodEnd };
            out.push(world([sub(status, one)]));
            out.push(world([sub(status, one), sub('active', { periodEnd: 20 * DAY })]));
            const old = { ended: -30 * DAY, periodEnd: 70 * DAY, unpaid: true };
            out.push(world([sub(status, one), sub('canceled', old)]));
            out.push(world([sub(status, one), sub('canceled', old)], { shut: 30 * DAY }));
          }
        }
      }
    }
  }
  // Closed by staff, with everything else.
  full(() => [row('canceled', -5 * DAY)], -5 * DAY, { closedAt: -2 * DAY });
  full(() => [row('active', -5 * DAY)], -5 * DAY, { closedAt: -2 * DAY });
  // Closed before the last paid day; and one nobody paid for that ends after the closing, or ended before it.
  for (const closedAt of [-DAY, -10 * DAY]) {
    for (const shut of [null, -5 * DAY, -2 * DAY, 40 * DAY]) {
      for (const h of holds(-3 * DAY)) {
        for (const since of [null, -20 * DAY]) {
          const more = { closedAt, shut, since };
          const put = (...subs: Sub[]) =>
            out.push(world(subs, { ...more, hold: h === null ? null : { ...h } }));
          for (const periodEnd of [-3 * DAY, 200 * DAY]) {
            put(sub('active', { periodEnd }));
            put(sub('canceled', { ended: -20 * DAY, periodEnd }));
            for (const paidUntil of [null, -4 * DAY, 20 * DAY]) {
              const end = { periodEnd, paidUntil, unpaid: true };
              put(sub('unpaid', { ...end, unpaid: false }));
              for (const ended of [-15 * DAY, 0]) {
                put(sub('canceled', { ...end, ended }));
                put(sub('canceled', { ...end, ended }), sub('active', { periodEnd: 5 * DAY }));
                put(
                  sub('canceled', { ...end, ended }),
                  sub('canceled', { ended: 0, periodEnd: 0 }),
                );
              }
            }
          }
        }
      }
    }
  }
  // Closed long ago, one given up since: by its deletion, before it, after it, or with none.
  const deletions = [
    null,
    { started: -2 * DAY, finished: null },
    { started: -2 * DAY, finished: null, byStaff: true as const },
    { started: -2 * DAY, finished: 0 },
    { started: -9 * DAY, finished: -8 * DAY },
    { started: DAY, finished: null },
  ];
  for (const closedAt of [-50 * DAY, -95 * DAY, -120 * DAY]) {
    for (const deletion of deletions) {
      for (const at of [-DAY, 0, closedAt, closedAt - 3 * DAY]) {
        for (const until of [at + 14 * DAY, at + 40 * DAY]) {
          for (const paidUntil of [null, closedAt - 10 * DAY]) {
            for (const status of ['unpaid', 'canceled']) {
              const given = { closedAt, deletion, hold: { for: at, at, until } };
              const ended = status === 'canceled' ? at : null;
              const left = () =>
                sub(status, { ended, periodEnd: -30 * DAY, paidUntil, unpaid: ended !== null });
              out.push(world([left()], given), world([left()], { ...given, shut: 3 * DAY }));
              out.push(world([left(), row('canceled', closedAt - 40 * DAY)], given));
            }
          }
        }
      }
    }
  }
  // Without a subscription: staff's own, a trial without a card, one that never got its first payment.
  for (const trialEnds of [null, 5 * DAY, -5 * DAY, -45 * DAY]) {
    for (const status of [
      null,
      'incomplete',
      'incomplete_expired',
      'paused',
      'canceled',
      'active',
    ]) {
      for (const closedAt of [null, -DAY]) {
        for (const since of [null, -3 * DAY]) {
          for (const shut of [null, 7 * DAY]) {
            const subs = status ? [sub(status, { ended: null, periodEnd: -DAY })] : [];
            out.push(world(subs, { trialEnds, closedAt, since, shut }));
          }
        }
      }
    }
  }
  // The days that are kept, and the floor under them.
  for (const keep of [null, 30, 60, 400]) {
    for (const floor of [null, -60 * DAY, -DAY]) {
      for (const clockAt of [null, -70 * DAY, -2 * DAY]) {
        out.push(world([row('canceled', -30 * DAY)], { keep, floor, clockAt }));
        out.push(world([row('canceled', -30 * DAY)], { keep, floor, clockAt, closedAt: -9 * DAY }));
        out.push(world([], { keep, floor, clockAt, closedAt: -9 * DAY, trialEnds: -40 * DAY }));
      }
    }
  }
  return out;
}

/** The rows are of this transaction: without it the planner looks them up as if there were none. */
const planned = (c: SqlRunner) =>
  c.query(
    'analyze auth.subscription, platform.tenants, platform.tenant_billing, platform.billing_end_checks',
  );

describe('the rule and its model', () => {
  it('agree over the whole table; then on the hold a payment asks for, and on the clock that stops', async () => {
    const worlds = table();
    expect(worlds.length).toBeGreaterThan(5000);
    const wrong: string[] = [];
    for (let n = 0; n < worlds.length; n += 250) {
      const some = worlds.slice(n, n + 250);
      await rolledBack(async (c) => {
        await seed(c, some);
        await planned(c);
        wrong.push(...(await compare(c, some)));
        // Somebody pays: the hold without an end, asked for of every one of them.
        const said = await hold(
          c,
          some.map((w) => [w, null]),
        );
        for (const [i, w] of some.entries()) {
          const was = show(w);
          const want = holdTurn(w, null);
          if (said[i] !== want) wrong.push(`HOLD ${was}\n  got ${said[i]}, want ${want}`);
        }
        wrong.push(...(await compareStored(c, some)), ...(await compare(c, some)));
        const owing = some.filter((w) => w.since !== null);
        await clock(
          c,
          owing.map((w) => [w, null]),
        );
        for (const w of owing) clockTurn(w, null);
        wrong.push(...(await compareStored(c, some)), ...(await compare(c, some)));
      });
    }
    expect(wrong.slice(0, 5).join('\n'), `${wrong.length} differences`).toBe('');
  }, 240_000);

  it('agree over 2,400 generated lives, step by step; who is told a day is never gone before it', async () => {
    const LIVES = 2400;
    const TOGETHER = 100;
    const STEPS = 14;
    const random = generator(20_261_230);
    const lives = Array.from({ length: LIVES }, () => world([], { clockAt: 0 }));
    const told = new Map<string, number>();
    // The day each was kept until after its last step, by what was answered then.
    const kept = new Map<string, number>();
    let closings = 0;
    const seen: Record<string, number> = {};
    const states: Record<string, number> = {};
    const out: string[] = [];
    // A part of them at a time: one transaction over all lives would be open for minutes (ended-support.ts).
    for (let n = 0; n < LIVES && out.length === 0; n += TOGETHER) {
      const some = lives.slice(n, n + TOGETHER);
      await rolledBack(async (c) => {
        await seed(c, some);
        for (let step = 0; step < STEPS && out.length === 0; step += 1) {
          // The pass over Stripe's list is on its way in the first half, and done in the second.
          const passOpen = step < STEPS / 2;
          await setPass(c, passOpen ? 'after:sub_1' : 'done');
          await planned(c);
          const did = await liveOn(c, some, random, seen, { passOpen, out, told, kept });
          out.push(...(await compareStored(c, some)), ...(await compare(c, some)));
          for (const w of some) {
            const now = expected(w);
            states[now.state] = (states[now.state] ?? 0) + 1;
            const before = told.get(w.id);
            // Closing brings no day forward that was answered while it was open, nor does time, nor opening again
            // one that nobody can use then (D19).
            const was = kept.get(w.id);
            const action = did.get(w.id) as Action;
            if (
              was !== undefined &&
              now.goneAt !== null &&
              ['close', 'wait', 'reopen'].includes(action)
            ) {
              if (action === 'close') closings += 1;
              if (now.keepUntil === null || now.keepUntil < was) {
                out.push(
                  `EARLIER AFTER ${action} ${show(w)}: ${show(now.keepUntil)}, ${show(was)}`,
                );
              }
            }
            if (now.keepUntil === null) kept.delete(w.id);
            else kept.set(w.id, now.keepUntil);
            if (now.deleteAt === null || now.goneAt === null) continue;
            // Of a closed one the days since it was gone: what is later by a paid day or a date of staff can be
            // taken back at Stripe, or by staff.
            const day = now.goneAt + now.keepDays * DAY;
            if (now.deleteAt < day || (w.closedAt === null && now.deleteAt !== day)) {
              out.push(`NOT ITS DAYS ${show(w)}: ${now.deleteAt / DAY}, ${day / DAY}`);
            }
            if (before !== undefined && day < before) {
              out.push(`EARLIER THAN TOLD ${show(w)}: ${day / DAY} after ${before / DAY}`);
            }
            told.set(w.id, day);
          }
        }
      });
    }
    expect(out.slice(0, 5).join('\n'), `${out.length} differences`).toBe('');
    expect(closings).toBeGreaterThan(100);
    // The lives went through everything they are made of.
    for (const action of ACTIONS) expect(seen[action], action).toBeGreaterThan(100);
    for (const state of ['active', 'trialing', 'past_due', 'restricted', 'shut', 'closed']) {
      expect(states[state], state).toBeGreaterThan(100);
    }
  }, 240_000);
});

/** Numbers from 0 to 1 that are the same in every run (mulberry32). */
function generator(start: number): () => number {
  let a = start;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const ACTIONS = [
  'wait',
  'buy',
  'renew',
  'run again',
  'fail',
  'unpaid',
  'cancel',
  'cancel to a day',
  'take back',
  'end',
  'end at once',
  'end learned late',
  'give up unpaid',
  'pay',
  'pay an invoice',
  'pay on an old server',
  'pay unclocked',
  'void',
  'tell',
  'staff date',
  'staff clears',
  'close',
  'reopen',
  'release',
] as const;
type Action = (typeof ACTIONS)[number];

/** One step of every life: an action that fits it, written through the functions, then told to the model. */
async function liveOn(
  c: SqlRunner,
  lives: World[],
  random: () => number,
  seen: Record<string, number>,
  {
    passOpen,
    out,
    told,
    kept,
  }: { passOpen: boolean; out: string[]; told: Map<string, number>; kept: Map<string, number> },
): Promise<Map<string, Action>> {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const plan: [World, Action][] = lives.map((w) => {
    const current = w.subs.some((s) => CURRENT.includes(s.status));
    const left = w.subs.some((s) => LEFT_BEHIND.includes(s.status));
    const over = judge(w).over;
    if (w.subs.length === 0) return [w, 'buy'];
    const fits: Action[] = ['wait', 'wait', 'wait'];
    if (current) {
      fits.push('renew', 'fail', 'cancel', 'cancel to a day', 'take back', 'end at once');
      fits.push('end', 'end', 'end learned late', 'unpaid');
    } else fits.push('buy');
    if (left) fits.push('give up unpaid', 'give up unpaid', 'run again');
    if (left || over) fits.push('pay unclocked');
    if (over) fits.push('fail', 'staff date', 'staff date', 'release', 'tell');
    if (left || over || current) fits.push('pay an invoice', 'pay an invoice');
    if (w.since !== null) fits.push('pay', 'pay', 'pay on an old server', 'void');
    fits.push('staff date', 'staff clears', w.closedAt === null ? 'close' : 'reopen');
    return [w, pick(fits)];
  });
  const by = (...actions: Action[]) => plan.filter(([, a]) => actions.includes(a)).map(([w]) => w);
  for (const [, a] of plan) seen[a] = (seen[a] ?? 0) + 1;

  // Time passes: some hours, days or months, or exactly to a time that is stored.
  const waits = by('wait').map((w): [World, number] => {
    const marks = [w.grace, w.shut, w.hold?.until, ...w.subs.map((s) => s.periodEnd)].filter(
      (t): t is number => typeof t === 'number' && t > 0 && t !== Infinity,
    );
    if (marks.length > 0 && random() < 0.3) return [w, pick(marks)];
    return [w, Math.floor(pick([DAY / 4, 5 * DAY, 20 * DAY, 45 * DAY, 130 * DAY]) * random()) + 1];
  });
  await pass(c, waits);
  for (const [w, t] of waits) {
    const back = (v: Time) => (v === null ? null : v - t);
    for (const key of ['closedAt', 'since', 'clockAt', 'grace', 'shut', 'floor'] as const) {
      w[key] = back(w[key]);
    }
    if (w.hold) w.hold = { for: w.hold.for - t, at: w.hold.at - t, until: w.hold.until - t };
    for (const s of w.subs) {
      for (const key of [
        'ended',
        'cancelAt',
        'periodEnd',
        'canceledAt',
        'heard',
        'paid',
        'paidUntil',
        'back',
        'holdFrom',
      ] as const)
        s[key] = back(s[key]);
    }
    for (const days of [told, kept]) {
      const day = days.get(w.id);
      if (day !== undefined) days.set(w.id, day - t);
    }
  }

  // What Stripe says of a subscription, saved as the servers save it.
  const saves: [World, Sub][] = [];
  const turns: [World, Sub, Sub, Before][] = [];
  const turn = (w: World, among: string[], change: (s: Sub) => void) => {
    const s = pick(w.subs.filter((one) => among.includes(one.status)));
    const was = { ...s };
    const before = { ...judge(w), near: onlyBack(w) };
    change(s);
    turns.push([w, s, was, before]);
    if (s.status === 'canceled' && LEFT_BEHIND.includes(was.status)) s.unpaid = was.paid === null;
    saves.push([w, s]);
    return was;
  };
  for (const w of by('buy')) {
    const s = sub(pick(['active', 'active', 'trialing', 'incomplete']), {
      periodEnd: pick([14, 30, 365]) * DAY,
    });
    w.subs.push(s);
    saves.push([w, s]);
    turns.push([w, s, s, { ...judge(w), near: false }]);
  }
  for (const w of by('renew')) {
    turn(w, CURRENT, (s) => {
      s.status = 'active';
      s.periodEnd = Math.max(s.periodEnd ?? 0, 0) + pick([30, 365]) * DAY;
    });
  }
  // Its debt was paid at Stripe: to go on, or to a planned end.
  for (const w of by('run again')) {
    const end = pick([{}, { atPeriodEnd: true }, { cancelAt: pick([0, 3, 20]) * DAY }]);
    turn(w, LEFT_BEHIND, (s) => {
      const status = pick(['active', 'active', 'past_due']);
      Object.assign(s, { atPeriodEnd: false, cancelAt: null, ...end, status });
    });
  }
  for (const w of by('unpaid')) {
    turn(w, CURRENT, (s) => void Object.assign(s, { status: pick(LEFT_BEHIND) }));
  }
  for (const w of by('cancel')) {
    turn(w, CURRENT, (s) => void Object.assign(s, { atPeriodEnd: true, canceledAt: 0 }));
  }
  for (const w of by('cancel to a day')) {
    turn(
      w,
      CURRENT,
      (s) => void Object.assign(s, { cancelAt: pick([2, 40, 90]) * DAY, canceledAt: 0 }),
    );
  }
  for (const w of by('take back')) {
    turn(
      w,
      CURRENT,
      (s) => void Object.assign(s, { atPeriodEnd: false, cancelAt: null, canceledAt: null }),
    );
  }
  const late: World[] = [];
  const endAt = (w: World, at: (s: Sub) => number) => {
    const was = turn(
      w,
      CURRENT,
      (s) => void Object.assign(s, { status: 'canceled', ended: at(s) }),
    );
    if (passOpen && !was.atPeriodEnd && was.cancelAt === null) late.push(w);
  };
  for (const w of by('end')) {
    // On the day it is cancelled to, when that has come; else now.
    endAt(w, (s) => {
      const day = s.atPeriodEnd ? s.periodEnd : s.cancelAt;
      return day === null ? 0 : Math.min(day, 0);
    });
  }
  for (const w of by('end at once')) {
    // The event of this end carries neither mark: whether one was asked for is noted by the save (D13).
    endAt(w, (s) => {
      s.asked = s.atPeriodEnd || s.cancelAt !== null;
      Object.assign(s, { atPeriodEnd: false, cancelAt: null });
      return 0;
    });
  }
  const asked = by('end learned late').map((w): [World, number] => [w, -pick([1, 5, 60]) * DAY]);
  await hold(c, asked);
  for (const [w, end] of asked) {
    holdTurn(w, end);
    endAt(w, () => end);
  }
  for (const w of by('give up unpaid')) {
    turn(w, LEFT_BEHIND, (s) => void Object.assign(s, { status: 'canceled', ended: 0 }));
  }
  await save(c, saves);
  for (const w of late) {
    // While the pass over Stripe's list is open, the save itself sets the hold for that row's day.
    const s = saves.find(([one]) => one === w)?.[1] as Sub;
    holdTurn(w, latest(s.ended, s.periodEnd));
  }
  for (const [w, s, was, before] of turns) savedTurn(w, s, was, before, late.includes(w));

  // An invoice of one of them was paid, for its period, one before it, one Stripe has cut short since, or one
  // it was not in yet; told in a while of its own, before what the clock does.
  const invoices = by('pay an invoice').map((w): [World, Sub, number] => {
    const s = pick(w.subs);
    return [w, s, (s.periodEnd ?? 0) + pick([0, 0, -30, -365, 20]) * DAY];
  });
  const news = await invoicePaid(c, invoices);
  for (const [n, [w, s, until]] of invoices.entries()) {
    const want = invoicePaidTurn(w, s, until);
    if (news[n] !== want) out.push(`NEWS ${show(w)}: ${news[n]}, not ${want}`);
  }
  const named = invoices.filter(([w]) => w.since === null && random() < 0.7);
  await paidFor(
    c,
    named.map(([w, s]) => [w, s]),
  );
  for (const [w, s] of named) paidUnclockedTurn(w, s);

  // The debt.
  const fails = by('fail').map((w): [World, number] => [w, -pick([0, 1, 9]) * DAY]);
  await clock(c, fails);
  for (const [w, since] of fails) clockTurn(w, since);
  const pays = by('pay');
  const said = await hold(
    c,
    pays.map((w) => [w, null]),
  );
  for (const [n, w] of pays.entries()) {
    const want = holdTurn(w, null);
    if (said[n] !== want) out.push(`HOLD ${show(w)}: ${said[n]}, not ${want}`);
  }
  const stops = by('pay', 'pay on an old server', 'void');
  await clock(
    c,
    stops.map((w) => [w, null]),
  );
  for (const w of stops) clockTurn(w, null);
  // Said once more without the model of the hold: whoever paid when all was over has 14 days.
  for (const [n, w] of pays.entries()) {
    const v = judge(w);
    if (said[n] !== null && v.over && v.open !== null && v.open < FORTNIGHT) {
      out.push(`PAID AND SHUT WITHIN 14 DAYS ${show(w)}`);
    }
  }

  const unclocked = by('pay unclocked').filter((w) => w.since === null);
  await paidUnclocked(c, ...unclocked);
  for (const w of unclocked) paidUnclockedTurn(w, null);

  // A mail names the day an ended workspace is open until.
  const mails = by('tell').flatMap((w): [World, number][] => {
    const v = judge(w);
    const ended = v.over && !v.debt && w.closedAt === null;
    return ended && v.open !== null && v.open > 0 && v.open !== Infinity ? [[w, v.open]] : [];
  });
  await mailed(c, mails);
  for (const [w, open] of mails) toldTurn(w, open);

  // Staff.
  const given: [World, Time, Time][] = [
    ...by('staff date').map((w): [World, Time, Time] => [
      w,
      pick([null, -3 * DAY, 4 * DAY]),
      pick([null, -DAY, 10 * DAY, 60 * DAY, 3650 * DAY]),
    ]),
    ...by('staff clears').map((w): [World, Time, Time] => [w, null, null]),
  ];
  await dates(c, given);
  for (const [w, grace, shut] of given) datesTurn(w, grace, shut);
  await c.query(
    `update platform.tenants set status = 'closed', closed_at = now() where id = any($1::uuid[])`,
    [by('close').map((w) => w.id)],
  );
  for (const w of by('close')) w.closedAt = 0;
  // As `tenants.reopen` will: the old day of the closing becomes the floor.
  const again = by('reopen');
  await c.query(
    `update platform.tenant_overrides o set gone_floor = greatest(o.gone_floor, t.closed_at)
       from platform.tenants t where t.id = o.tenant_id and t.id = any($1::uuid[])`,
    [again.map((w) => w.id)],
  );
  await c.query(
    `update platform.tenants set status = 'active', closed_at = null where id = any($1::uuid[])`,
    [again.map((w) => w.id)],
  );
  for (const w of again) {
    w.floor = latest(w.floor, w.closedAt);
    w.closedAt = null;
  }
  // The hold without a day that the release gives.
  const untold = by('release');
  for (const w of untold) w.hold = { for: judge(w).day ?? 0, at: 0, until: Infinity };
  await c.query(
    `update platform.tenant_billing b
        set end_hold_for = now() + make_interval(secs => x.day::float8), end_hold_at = now(),
            end_hold_until = 'infinity'
       from jsonb_to_recordset($1::text::jsonb) as x(id text, day text) where b.tenant_id = x.id::uuid`,
    [JSON.stringify(untold.map((w) => ({ id: w.id, day: String(w.hold?.for) })))],
  );
  return new Map(plan.map(([w, action]) => [w.id, action]));
}

describe('what is heard of a closed workspace, and the day it is deleted', () => {
  /** Saves `s` as `to`, and tells the model. */
  const turnTo = async (c: SqlRunner, list: [World, Sub, Partial<Sub>][]) => {
    const turns = list.map(([w, s, to]) => {
      const turn = [w, s, { ...s }, { ...judge(w), near: onlyBack(w) }] as const;
      Object.assign(s, to);
      if (s.status === 'canceled' && LEFT_BEHIND.includes(turn[2].status)) s.unpaid = true;
      return turn;
    });
    await save(
      c,
      list.map(([w, s]) => [w, s]),
    );
    for (const [w, s, was, before] of turns) savedTurn(w, s, was, before, false);
  };
  const end: Partial<Sub> = { status: 'canceled', ended: 0 };
  const ORDERS: [string, string, Partial<Sub>[]][] = [
    ['it ran: given up, then ended', 'active', [{ status: 'unpaid' }, end]],
    ['it was a trial: given up, then ended', 'trialing', [{ status: 'paused' }, end]],
    ['it ran: ended', 'active', [end]],
    ['it was left behind by then: ended', 'unpaid', [end]],
  ];
  it.each(ORDERS)('%s: never before what a hold gave that stood', async (_what, status, steps) => {
    await rolledBack(async (c) => {
      await setPass(c, 'done');
      const list: [World, Sub, number | null][] = [];
      for (const day of [-3, -50, -92, -98, -120]) {
        const closedAt = day * DAY;
        for (const from of [null, -12 * DAY, -2 * DAY, 0]) {
          for (const paidUntil of [null, closedAt - 20 * DAY]) {
            for (const beside of [false, true]) {
              const one = sub(status, { periodEnd: closedAt - 5 * DAY, paidUntil });
              if (status === 'unpaid') one.heard = closedAt - 2 * DAY;
              const older = sub('canceled', { ended: -300 * DAY, periodEnd: -300 * DAY });
              const at = closedAt + (from ?? 0);
              const until = from === null ? null : at + FORTNIGHT;
              const hold = until === null ? null : { for: until, at, until };
              const w = world(beside ? [one, older] : [one], { closedAt, hold });
              list.push([w, one, until]);
            }
          }
        }
      }
      const worlds = list.map(([w]) => w);
      await seed(c, worlds);
      const wrong = await compare(c, worlds);
      let taken = 0;
      for (const to of steps) {
        const said = worlds.map((w) => expected(w).deleteAt as number);
        await turnTo(
          c,
          list.map(([w, s]) => [w, s, to]),
        );
        wrong.push(...(await compareStored(c, worlds)), ...(await compare(c, worlds)));
        for (const [n, now] of (await read(c, worlds)).entries()) {
          const [w, s, until] = list[n] as (typeof list)[number];
          const closedAt = w.closedAt as number;
          const day = (now.deleteAt as number) - 90 * DAY;
          if (until !== null && day < until) wrong.push(`BEFORE ITS HOLD ${show(w)}: ${day / DAY}`);
          // Nor later than one could have given, than it was said already, or than the end of one that ran.
          const own = s.status === 'canceled' && !s.unpaid ? (s.ended as number) : -Infinity;
          const most = Math.max(closedAt + FORTNIGHT, (said[n] as number) - 90 * DAY, own);
          if (day > most) wrong.push(`LATER THAN A HOLD GIVES ${show(w)}: ${day / DAY}`);
          if (w.hold !== null && w.hold.at > closedAt) taken += 1;
        }
      }
      expect(wrong.slice(0, 5).join('\n'), `${wrong.length} differences`).toBe('');
      expect(taken).toBeGreaterThan(30);
    });
  });
});

// ---------- the cases the decisions name ----------

/** What is answered about one workspace that is written as it stands. */
const about = (c: SqlRunner, w: World): Promise<Answer> =>
  read(c, [w]).then((list) => list[0] as Answer);
async function put(c: SqlRunner, subs: Sub[], more: Partial<World> = {}): Promise<World> {
  const w = world(subs, more);
  await seed(c, [w]);
  return w;
}
const answerOf = (subs: Sub[], more: Partial<World> = {}): Promise<Answer> =>
  rolledBack(async (c) => about(c, await put(c, subs, more)));
const days = (n: number) => n * DAY;
const SHUT = { state: 'shut', stage: 'shut', restricted: null, close: null };
const OPEN = { state: 'active', stage: 'ok', restricted: null, shut: null, close: null };

describe('ended because it was cancelled (D2)', () => {
  it('cancelled to the end of the period: open to the second before it, shut from it', async () => {
    const paid = (end: number) => [
      sub('canceled', { ended: end, periodEnd: end, atPeriodEnd: true }),
    ];
    expect(await answerOf(paid(1))).toMatchObject({ ...OPEN, openUntil: 1, goneAt: null });
    expect(await answerOf(paid(0))).toMatchObject({ ...SHUT, shut: 0, endedAt: 0, goneAt: 0 });
  });

  it('cancelled to another day: that day, never before the period that was paid', async () => {
    const to = (cancelAt: number, periodEnd: number) => [sub('active', { cancelAt, periodEnd })];
    expect(await answerOf(to(days(40), days(20)))).toMatchObject({ ...OPEN, endsAt: days(40) });
    expect(await answerOf(to(days(3), days(20)))).toMatchObject({ ...OPEN, endsAt: days(20) });
    expect(
      await answerOf([
        sub('canceled', { ended: days(-1), cancelAt: days(-1), periodEnd: days(6) }),
      ]),
    ).toMatchObject({ ...OPEN, openUntil: days(6) });
  });

  it('cancelled at once at Stripe: the rest of what was paid stays open', async () => {
    expect(
      await answerOf([sub('canceled', { ended: days(-2), periodEnd: days(200) })]),
    ).toMatchObject({
      ...OPEN,
      endedAt: days(200),
    });
  });

  it('Stripe no longer knows it and our clock wrote the end: the period we stored is the least', async () => {
    const lost = { ended: days(-1), canceledAt: days(-1), periodEnd: days(12) };
    expect(await answerOf([sub('canceled', lost)])).toMatchObject({ ...OPEN, openUntil: days(12) });
  });

  it('no end known: the period counts; nothing known: open, and said so; `canceled_at` is no day', async () => {
    expect(await answerOf([sub('canceled', { periodEnd: days(-2) })])).toMatchObject({
      ...SHUT,
      shut: days(-2),
    });
    const unknown = await answerOf([sub('canceled', { canceledAt: days(-300) })]);
    expect(unknown).toMatchObject({ ...OPEN, dayUnknown: true, endedAt: null, keepUntil: null });
  });

  it('a trial with a card cancelled before its first charge: open to its last day, then shut, 90 days', async () => {
    const trial = { periodEnd: days(5), atPeriodEnd: true };
    expect(await answerOf([sub('trialing', trial)])).toMatchObject({
      state: 'trialing',
      endsAt: days(5),
      keepUntil: days(95),
    });
    expect(
      await answerOf([
        sub('canceled', { ended: days(-1), periodEnd: days(-1), atPeriodEnd: true }),
      ]),
    ).toMatchObject({ ...SHUT, shut: days(-1), keepDays: 90, deleteAt: days(89) });
  });

  it('given up while it was unpaid: its period was not paid for, once noted by the save', async () => {
    await rolledBack(async (c) => {
      for (const status of LEFT_BEHIND) {
        const s = sub(status, { periodEnd: days(300) });
        const w = await put(c, [s, sub('canceled', { ended: days(-9), periodEnd: days(-9) })]);
        await save(c, [[w, { ...s, status: 'canceled', ended: days(-1) }]]);
        expect(await about(c, w), status).toMatchObject({ ...SHUT, shut: days(-1) });
        // Told again: the note stays.
        await save(c, [[w, { ...s, status: 'canceled', ended: days(-1) }]]);
        expect(await about(c, w), status).toMatchObject({ ...SHUT, shut: days(-1) });
      }
      // One that Stripe ended out of an overdue state keeps its period: only the clock knows of the debt.
      const late = sub('past_due', { periodEnd: days(20) });
      const w = await put(c, [late]);
      await save(c, [[w, { ...late, status: 'canceled', ended: 0 }]]);
      expect(await about(c, w)).toMatchObject({ endedAt: days(20) });
    });
  });

  it('a leftover that charges nothing does not keep it open; alone it is no cancellation', async () => {
    const ended = sub('canceled', { ended: days(-3), periodEnd: days(-3) });
    for (const status of LEFT_BEHIND) {
      const left = () => sub(status, { periodEnd: days(9) });
      expect(await answerOf([ended, left()].map((s) => ({ ...s, id: sub('').id })))).toMatchObject(
        SHUT,
      );
      expect(await answerOf([left()]), status).toMatchObject({
        ...OPEN,
        endedAt: null,
        goneAt: null,
      });
    }
  });
});

describe('who it is not (R2)', () => {
  const ended = () => sub('canceled', { ended: days(-30), periodEnd: days(-30) });
  it.each<[string, () => Sub[], Partial<World>, Partial<Answer>]>([
    ['staff’s own workspace', () => [], {}, { ...OPEN, keepDays: 90, keepUntil: null }],
    [
      'a trial without a card',
      () => [],
      { trialEnds: days(3) },
      { state: 'trialing', keepDays: 30 },
    ],
    [
      'one whose first payment never came',
      () => [sub('incomplete_expired', { ended: days(-9) }), sub('incomplete')],
      {},
      OPEN,
    ],
    ['one that runs on another', () => [ended(), sub('active', { periodEnd: days(9) })], {}, OPEN],
    [
      'one that runs on another whose renewal we never heard of',
      () => [ended(), sub('active', { periodEnd: days(-40) })],
      {},
      { ...OPEN, wouldEndAt: days(-30), goneAt: null },
    ],
    [
      'one whose end was due and never told',
      () => [sub('active', { periodEnd: days(-9), atPeriodEnd: true })],
      {},
      { ...OPEN, endsAt: days(-9), goneAt: null, deleteAt: null },
    ],
    ['one whose new payment is overdue', () => [ended(), sub('past_due')], {}, OPEN],
    [
      'one with a later date from staff',
      () => [ended()],
      { shut: days(4) },
      { ...OPEN, openUntil: days(4) },
    ],
    [
      'the same by the other date',
      () => [ended()],
      { grace: days(4) },
      { ...OPEN, openUntil: days(4) },
    ],
    [
      'one that owes from before the end: the stages of the debt',
      () => [ended()],
      { since: days(-34) },
      {
        state: 'shut',
        stage: 'shut',
        restricted: days(-20),
        endedAt: null,
        goneAt: null,
        payOpensDays: 14,
      },
    ],
    [
      'the same, lately: past due, not shut',
      () => [sub('canceled', { ended: days(-2), periodEnd: days(-2) })],
      { since: days(-3) },
      { state: 'past_due', stage: 'past_due', shut: days(27), openUntil: null, payOpensDays: 14 },
    ],
    [
      'one with a status nobody knows yet',
      () => [ended(), sub('resting')],
      {},
      { ...OPEN, endedAt: null, goneAt: null },
    ],
  ])('%s', async (_, subs, more, want) => {
    expect(await answerOf(subs(), more)).toMatchObject(want);
  });

  it('a date of staff before the last paid day shuts nobody earlier', async () => {
    const running = sub('canceled', { ended: days(-1), periodEnd: days(10) });
    expect(await answerOf([running], { shut: days(-5), grace: days(-8) })).toMatchObject({
      ...OPEN,
      openUntil: days(10),
    });
  });

  it('a debt that began on the last paid day or later neither opens nor shortens anything', async () => {
    for (const since of [days(-30), days(-20)]) {
      expect(await answerOf([ended()], { since })).toMatchObject({
        ...SHUT,
        shut: days(-30),
        goneAt: days(-30),
        payOpensDays: null,
      });
      expect(await answerOf([ended()], { since, shut: days(2) })).toMatchObject(OPEN);
    }
  });
});

describe('a debt paid after the end (D6)', () => {
  const ended = (more: Partial<Sub> = {}) =>
    sub('canceled', { ended: days(-100), periodEnd: days(-100), ...more });
  /** The hold, then the clock stops, as `changeClock` will do it. */
  const pay = async (c: SqlRunner, w: World) => {
    const [until] = await hold(c, [[w, null]]);
    await clock(c, [[w, null]]);
    return until;
  };

  it('100 days after it: open for 14 days, then shut; kept 90 days after those', async () => {
    await rolledBack(async (c) => {
      const w = await put(c, [ended()], { since: days(-110) });
      expect(await about(c, w)).toMatchObject({ state: 'shut', payOpensDays: 14, goneAt: null });
      expect(await pay(c, w)).toBe(days(14));
      expect(await about(c, w)).toMatchObject({
        ...OPEN,
        openUntil: days(14),
        keepUntil: days(104),
      });
      await pass(c, [[w, days(14)]]);
      expect(await about(c, w)).toMatchObject({ ...SHUT, shut: 0, goneAt: 0, deleteAt: days(90) });
    });
  });

  it('paid twice, or asked again without a debt: the day does not move', async () => {
    await rolledBack(async (c) => {
      const w = await put(c, [ended()], { since: days(-110) });
      await pay(c, w);
      await pass(c, [[w, days(3)]]);
      expect(await pay(c, w)).toBe(null);
      expect(await about(c, w)).toMatchObject({ ...OPEN, openUntil: days(11) });
      // A crash between the hold and the clock: the second time gives no less.
      const again = await put(c, [ended()], { since: days(-110) });
      await hold(c, [[again, null]]);
      await pass(c, [[again, days(3)]]);
      expect(await pay(c, again)).toBe(days(14));
    });
  });

  it('a yearly period paid after its end counts in full; until then it gives no day', async () => {
    await rolledBack(async (c) => {
      const year = ended({ ended: days(-3), periodEnd: days(300), unpaid: true });
      const w = await put(c, [year], { since: days(-40) });
      expect(await about(c, w)).toMatchObject({ state: 'shut', endedAt: null, payOpensDays: 14 });
      expect(await invoicePaid(c, [[w, year, days(300)]])).toEqual([true]);
      // The debt decides as long as Stripe does not say that nothing is owed.
      expect(await about(c, w)).toMatchObject({ state: 'shut', endedAt: null, payOpensDays: 14 });
      expect(await pay(c, w)).toBe(days(300));
      expect(await about(c, w)).toMatchObject({
        ...OPEN,
        endedAt: days(300),
        openUntil: days(300),
      });
    });
  });

  it('a voided invoice is no payment: nothing is opened', async () => {
    await rolledBack(async (c) => {
      const w = await put(c, [ended()], { since: days(-110) });
      await clock(c, [[w, null]]);
      expect(await about(c, w)).toMatchObject({ ...SHUT, shut: days(-100), goneAt: 0 });
    });
  });

  it('beside a leftover the payment opens it too, and nothing for a plan that can go on by itself', async () => {
    await rolledBack(async (c) => {
      const both = await put(c, [ended(), sub('unpaid')], { since: days(-20) });
      expect(await pay(c, both)).toBe(days(14));
      expect(await about(c, both)).toMatchObject({ ...OPEN, openUntil: days(14) });
      const alone = await put(c, [sub('unpaid')], { since: days(-20) });
      const runs = await put(c, [sub('past_due')], { since: days(-20) });
      const closed = await put(c, [ended()], { since: days(-110), closedAt: days(-1) });
      expect(
        await hold(
          c,
          [alone, runs, closed].map((w) => [w, null]),
        ),
      ).toEqual([null, null, null]);
      expect((await stored(c, [alone, runs, closed])).map((s) => s.hold)).toEqual([
        null,
        null,
        null,
      ]);
    });
  });

  it('a leftover that is cancelled within the 14 days takes none of them back', async () => {
    await rolledBack(async (c) => {
      for (const status of LEFT_BEHIND) {
        const left = sub(status, { periodEnd: days(-60) });
        const w = await put(c, [ended(), left], { since: days(-110) });
        expect(await pay(c, w)).toBe(days(14));
        await pass(c, [[w, days(2)]]);
        await save(c, [[w, { ...left, status: 'canceled', ended: 0, periodEnd: days(-62) }]]);
        expect(await about(c, w), status).toMatchObject({ ...OPEN, openUntil: days(12) });
        // Nor does a second debt that is paid: the hold that stands is the least.
        await clock(c, [[w, days(-9)]]);
        expect(await pay(c, w)).toBe(days(14));
      }
    });
  });

  it('while the customer was not told yet: 14 days at least, whatever date staff gave for the debt', async () => {
    await rolledBack(async (c) => {
      const untold = { for: days(-100), at: days(-19), until: Infinity };
      const w = await put(c, [ended()], { since: days(-110), hold: untold, shut: days(1) });
      expect(await pay(c, w)).toBe(null);
      expect(await about(c, w)).toMatchObject({ ...OPEN, openUntil: days(14), held: false });
      const without = await put(c, [ended()], { since: days(-110), hold: untold, shut: days(-9) });
      await pay(c, without);
      expect(await about(c, without)).toMatchObject({ ...OPEN, openUntil: null, held: true });
    });
  });
});

describe('the hold for an end we did not know (D5, D6)', () => {
  it('14 days, or the end when that is later; it never prolongs a later cancellation', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(-6) });
      const w = await put(c, [s]);
      expect(await hold(c, [[w, days(-6)]])).toEqual([days(14)]);
      expect(await about(c, w)).toMatchObject({ ...OPEN, wouldEndAt: days(-6), openUntil: null });
      await save(c, [[w, { ...s, status: 'canceled', ended: days(-6) }]]);
      expect(await about(c, w)).toMatchObject({ ...OPEN, endedAt: days(-6), openUntil: days(14) });
      // He buys again and cancels to the third day: the old hold says nothing about that.
      await save(c, [[w, sub('active', { periodEnd: days(3), atPeriodEnd: true })]]);
      expect(await about(c, w)).toMatchObject({ endsAt: days(3), openUntil: days(3) });
      const far = await put(c, [sub('active', { periodEnd: days(9) })]);
      expect(await hold(c, [[far, days(40)]])).toEqual([days(40)]);
    });
  });

  it('counts when Stripe’s end lies inside a period that was paid', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(5) });
      const w = await put(c, [s]);
      await hold(c, [[w, days(-1)]]);
      await save(c, [[w, { ...s, status: 'canceled', ended: days(-1) }]]);
      expect(await about(c, w)).toMatchObject({ ...OPEN, endedAt: days(5), openUntil: days(14) });
    });
  });

  it('a workspace without a billing row gets one; an unknown one nothing', async () => {
    await rolledBack(async (c) => {
      const w = await put(c, [sub('canceled', { ended: days(-1) })]);
      await c.query('delete from platform.tenant_billing where tenant_id = $1::uuid', [w.id]);
      expect(await hold(c, [[w, days(-1)]])).toEqual([days(14)]);
      expect(await about(c, w)).toMatchObject({ ...OPEN, openUntil: days(14) });
      expect(await hold(c, [[world(), days(3)]])).toEqual([null]);
    });
  });
});

describe('`cancel_at` (D9)', () => {
  it('is written when it is named and kept when an old server does not name it', async () => {
    await rolledBack(async (c) => {
      const s = sub('active', { periodEnd: days(9) });
      const w = await put(c, [s]);
      const ends = async () => (await about(c, w)).endsAt;
      await save(c, [[w, { ...s, cancelAt: days(33) }]]);
      expect(await ends()).toBe(days(33));
      await save(c, [[w, s]], true);
      expect(await ends()).toBe(days(33));
      await save(c, [[w, s]]);
      expect(await ends()).toBe(null);
    });
  });
});

describe('workspace_end (D7)', () => {
  const NOTHING = {
    endsAt: null,
    wouldEndAt: null,
    endedAt: null,
    dayUnknown: false,
    openUntil: null,
    held: false,
    ownUntil: null,
    payOpensDays: null,
    goneAt: null,
    keepDays: 90,
    keepUntil: null,
    deleteAt: null,
    cancelled: false,
  };
  const end = async (subs: Sub[], more: Partial<World> = {}) => {
    const { state, stage, restricted, shut, close, ...rest } = await answerOf(subs, more);
    return rest;
  };
  const over = (day: number) => sub('canceled', { ended: day, periodEnd: day });

  it('every column: runs, cancelled, held, open by a date, shut, closed, owes, day unknown', async () => {
    expect(await end([])).toEqual(NOTHING);
    expect(await end([sub('active', { periodEnd: days(20) })])).toEqual({
      ...NOTHING,
      wouldEndAt: days(20),
      keepUntil: days(110),
    });
    expect(await end([sub('active', { periodEnd: days(20), atPeriodEnd: true })])).toEqual({
      ...NOTHING,
      endsAt: days(20),
      openUntil: days(20),
      ownUntil: days(20),
      keepUntil: days(110),
    });
    const untold = { for: days(-5), at: days(-1), until: Infinity };
    expect(await end([over(days(-5))], { hold: untold })).toEqual({
      ...NOTHING,
      endedAt: days(-5),
      held: true,
      ownUntil: days(-5),
      cancelled: true,
    });
    // A date staff gave since then takes the place of the hold, never less than 14 days from it.
    expect(await end([over(days(-5))], { hold: untold, shut: days(1) })).toMatchObject({
      held: false,
      openUntil: days(13),
      keepUntil: days(103),
    });
    expect(await end([over(days(-5))], { shut: days(8) })).toEqual({
      ...NOTHING,
      endedAt: days(-5),
      openUntil: days(8),
      ownUntil: days(-5),
      keepUntil: days(98),
      cancelled: true,
    });
    const told = { for: days(-5), at: days(-5), until: days(9) };
    expect(await end([over(days(-5))], { hold: told, shut: days(30) })).toMatchObject({
      openUntil: days(30),
      ownUntil: days(9),
    });
    expect(await end([over(days(-5))])).toEqual({
      ...NOTHING,
      endedAt: days(-5),
      openUntil: days(-5),
      ownUntil: days(-5),
      goneAt: days(-5),
      keepUntil: days(85),
      deleteAt: days(85),
      cancelled: true,
    });
    expect(await end([over(days(-5))], { closedAt: days(-2) })).toEqual({
      ...NOTHING,
      endedAt: days(-5),
      goneAt: days(-2),
      keepUntil: days(88),
      deleteAt: days(88),
      cancelled: true,
    });
    expect(await end([over(days(-5))], { since: days(-9) })).toEqual({
      ...NOTHING,
      payOpensDays: 14,
    });
    expect(await end([sub('canceled')])).toEqual({ ...NOTHING, dayUnknown: true });
  });

  it('closed by staff: 90 days; a trial without a card: 30; what somebody chose stays or wins', async () => {
    const closedAt = days(-1);
    expect(await end([], { closedAt })).toMatchObject({ keepDays: 90, deleteAt: days(89) });
    expect(await end([], { closedAt, trialEnds: days(-31) })).toMatchObject({
      keepDays: 30,
      deleteAt: days(29),
    });
    expect(await end([over(days(-3))], { closedAt, trialEnds: days(-90) })).toMatchObject({
      keepDays: 90,
    });
    for (const [keep, customer, trial] of [
      [30, 90, 30],
      [60, 90, 60],
      [400, 400, 400],
    ] as const) {
      expect((await end([over(days(-3))], { keep })).keepDays, String(keep)).toBe(customer);
      expect((await end([], { keep, trialEnds: days(-31), closedAt })).keepDays).toBe(trial);
    }
  });

  it('the end of an unpaid one after the closing leaves the day as it was: the deletion ends it itself', async () => {
    await rolledBack(async (c) => {
      const left = () =>
        sub('unpaid', { periodEnd: days(-80), paidUntil: days(-110), heard: days(-105) });
      // Its deletion is under way since yesterday: nothing else ends one on the day itself and waits for none.
      const deletion = { started: days(-1), finished: null };
      const given = { closedAt: days(-100), deletion };
      const beside = sub('canceled', { ended: days(-300), periodEnd: days(-300) });
      for (const w of [
        await put(c, [left()], given),
        await put(c, [left()], { ...given, shut: days(-20) }),
        await put(c, [left(), beside], given),
      ]) {
        const before = await about(c, w);
        expect(before.deleteAt, show(w)).toBe(w.shut === null ? days(-10) : days(70));
        await save(c, [[w, { ...(w.subs[0] as Sub), status: 'canceled', ended: 0 }]]);
        // The 14 days of a debt nobody had heard of are written all the same: opened again, it has them.
        expect((await stored(c, [w]))[0]?.hold).toMatchObject({ at: 0, until: days(14) });
        const after = await about(c, w);
        expect([after.deleteAt, after.keepUntil], show(w)).toEqual([
          before.deleteAt,
          before.keepUntil,
        ]);
      }
    });
  });

  it('a hold of the release stood at the closing; one that ran then is given up and ended after it', async () => {
    await rolledBack(async (c) => {
      // Until the twelfth day from its closing, two days after the release; what it paid is known, or not.
      for (const paidUntil of [days(-5), null]) {
        const stood = { for: days(9), at: days(-5), until: days(9) };
        const w = await put(c, [sub('active', { periodEnd: days(-5), paidUntil })], {
          closedAt: days(-3),
          hold: stood,
        });
        expect((await about(c, w)).deleteAt).toBe(days(99));
        const s = w.subs[0] as Sub;
        await save(c, [[w, { ...s, status: 'unpaid' }]]);
        expect((await about(c, w)).deleteAt, `unpaid, paid until ${paidUntil}`).toBe(days(99));
        await save(c, [[w, { ...s, status: 'canceled', ended: 0 }]]);
        expect((await stored(c, [w]))[0]?.hold).toMatchObject({ at: 0, until: days(14) });
        // That one's day is not known any more: 14 days from the closing, the most it can have given.
        expect((await about(c, w)).deleteAt, `ended, paid until ${paidUntil}`).toBe(days(101));
      }
    });
  });

  it('one left behind ends between the day without that hold and the day with it, and no deletion did it', async () => {
    await rolledBack(async (c) => {
      const left = () =>
        sub('unpaid', { periodEnd: days(-80), paidUntil: days(-110), heard: days(-95) });
      const beside = () => sub('canceled', { ended: days(-300), periodEnd: days(-300) });
      const stood = { for: days(-95), at: days(-95), until: days(-81) };
      const over = { started: days(-9), finished: days(-8) };
      for (const subs of [[left(), beside()], [left()]]) {
        for (const deletion of [null, over]) {
          const w = await put(
            c,
            subs.map((s) => ({ ...s, id: sub('').id })),
            {
              closedAt: days(-95),
              hold: { ...stood },
              deletion,
            },
          );
          expect((await about(c, w)).deleteAt, show(w)).toBe(days(9));
          await save(c, [[w, { ...(w.subs[0] as Sub), status: 'canceled', ended: 0 }]]);
          expect((await stored(c, [w]))[0]?.hold).toMatchObject({ at: 0, until: days(14) });
          expect((await about(c, w)).deleteAt, show(w)).toBe(days(9));
        }
      }
    });
  });

  it('staff ask for its deletion before the day that was said, and it ends one and fails: that day stays', async () => {
    await rolledBack(async (c) => {
      const left = sub('unpaid', { periodEnd: days(-85), paidUntil: days(-110), heard: days(-91) });
      const w = await put(c, [left], {
        closedAt: days(-91),
        hold: { for: days(-91), at: days(-91), until: days(-77) },
        deletion: { started: days(-1), finished: null, byStaff: true },
      });
      expect((await about(c, w)).deleteAt).toBe(days(13));
      await save(c, [[w, { ...left, status: 'canceled', ended: 0 }]]);
      expect((await stored(c, [w]))[0]?.hold).toMatchObject({ at: 0, until: days(14) });
      await c.query(
        `update platform.tenant_operations set state = 'failed', finished_at = now() where tenant_id = $1::uuid`,
        [w.id],
      );
      expect((await about(c, w)).deleteAt).toBe(days(13));
    });
  });

  it('where nothing stood it is 14 days later at most, once, whoever ends it how often', async () => {
    await rolledBack(async (c) => {
      const left = (id: number) => sub('unpaid', { periodEnd: days(-80), heard: days(-97 - id) });
      const w = await put(c, [left(1), left(2)], { closedAt: days(-95) });
      expect((await about(c, w)).deleteAt).toBe(days(-5));
      const [one, two] = w.subs as [Sub, Sub];
      await save(c, [[w, { ...one, status: 'canceled', ended: 0 }]]);
      expect((await about(c, w)).deleteAt).toBe(days(9));
      await pass(c, [[w, days(4)]]);
      await save(c, [[w, { ...two, status: 'canceled', ended: 0 }]]);
      expect((await about(c, w)).deleteAt).toBe(days(5));
    });
  });

  it('a hold after the closing that took the place of an earlier one brings no day forward', async () => {
    await rolledBack(async (c) => {
      const subs = () => [
        sub('canceled', { ended: days(-40), periodEnd: days(-40) }),
        sub('unpaid', { periodEnd: days(-15), paidUntil: days(-30), heard: days(-2) }),
      ];
      // Heard of two days ago, closed yesterday: kept from the twelfth day on.
      const stood = { for: 0, at: days(-2), until: days(12) };
      const w = await put(c, subs(), { closedAt: days(-1), hold: stood });
      expect(await about(c, w)).toMatchObject({ goneAt: days(-1), deleteAt: days(102) });
      await save(c, [[w, { ...(w.subs[1] as Sub), status: 'canceled', ended: 0 }]]);
      // What stood is not kept: 14 days from the closing are the most it can have given.
      expect(await about(c, w)).toMatchObject({ goneAt: days(-1), deleteAt: days(103) });
      // One that reached further than a new one gives is known by that.
      const far = { for: days(-30), at: 0, until: days(40) };
      const longer = await put(c, subs(), { closedAt: days(-1), hold: far });
      expect((await about(c, longer)).deleteAt).toBe(days(130));
    });
  });

  it('nor one that ran at the closing and ended since, whose cancellation had no day in our row', async () => {
    await rolledBack(async (c) => {
      await c.query(
        `insert into platform.job_cursors (name, cursor) values ('billing.ends_pass', 'from:2020-01-01T00:00:00Z')
         on conflict (name) do update set cursor = excluded.cursor`,
      );
      // As migration 5990 left it three days ago: 14 days, for an end that our row did not hold.
      const stood = { for: days(11), at: days(-3), until: days(11) };
      const w = await put(c, [sub('active', { periodEnd: days(1) })], {
        closedAt: days(-2),
        hold: stood,
      });
      expect((await about(c, w)).deleteAt).toBe(days(101));
      await save(c, [[w, { ...(w.subs[0] as Sub), status: 'canceled', ended: 0 }]]);
      expect((await stored(c, [w]))[0]?.hold).toMatchObject({ at: 0, until: days(14) });
      expect((await about(c, w)).deleteAt).toBe(days(102));
    });
  });

  it('the day that is shown is the day that counts, beside a leftover of a longer period', async () => {
    await rolledBack(async (c) => {
      const runs = sub('active', { periodEnd: days(20) });
      const w = await put(c, [
        runs,
        sub('canceled', { ended: days(-40), periodEnd: days(200), unpaid: true }),
      ]);
      const shown = await about(c, w);
      expect(shown).toMatchObject({ wouldEndAt: days(20), keepUntil: days(110) });
      const cancelled = { ...runs, atPeriodEnd: true };
      await save(c, [[w, cancelled]]);
      expect(await about(c, w)).toMatchObject({ endsAt: days(20), keepUntil: shown.keepUntil });
      await pass(c, [[w, days(20)]]);
      await save(c, [[w, { ...cancelled, status: 'canceled', ended: 0, periodEnd: 0 }]]);
      expect(await about(c, w)).toMatchObject({ ...SHUT, endedAt: 0, keepUntil: days(90) });
    });
  });

  it('the deletion is never earlier than it was said: dates cleared, a clock that stops, opened again', async () => {
    await rolledBack(async (c) => {
      const old = () => over(days(-60));
      // Gone since staff's date; staff take the date back.
      const cleared = await put(c, [old()], { shut: days(-10) });
      expect(await about(c, cleared)).toMatchObject({ goneAt: days(-10), deleteAt: days(80) });
      await dates(c, [[cleared, null, null]]);
      expect(await about(c, cleared)).toMatchObject({
        ...SHUT,
        shut: days(-60),
        deleteAt: days(80),
      });
      // Open by a date to come; taken back, it counts as gone from that moment.
      const open = await put(c, [old()], { shut: days(10) });
      await dates(c, [[open, null, null]]);
      expect(await about(c, open)).toMatchObject({ ...SHUT, goneAt: 0, deleteAt: days(90) });
      // The clock of a last invoice stops and clears the date that has passed.
      const settled = await put(c, [old()], { shut: days(-10), since: days(-59) });
      expect(await about(c, settled)).toMatchObject({ goneAt: days(-10) });
      await clock(c, [[settled, null]]);
      expect((await stored(c, [settled]))[0]).toMatchObject({ shut: null, floor: 0 });
      expect((await about(c, settled)).deleteAt).toBe(days(90));
      // Closed and opened again, with the floor `tenants.reopen` writes.
      const reopened = await put(c, [old()], { floor: days(-4) });
      expect((await about(c, reopened)).deleteAt).toBe(days(86));
      // Bought again, cancelled again.
      await save(c, [[cleared, sub('active', { periodEnd: days(3), atPeriodEnd: true })]]);
      expect(await about(c, cleared)).toMatchObject({ ...OPEN, goneAt: null, keepUntil: days(93) });
    });
  });

  it('used again on a plan that was then left behind: gone since that one’s period, not since the old end', async () => {
    const old = () => over(days(-80));
    for (const status of LEFT_BEHIND) {
      expect(await answerOf([old(), sub(status, { periodEnd: days(-6) })]), status).toMatchObject({
        ...SHUT,
        shut: days(-80),
        goneAt: days(-6),
        deleteAt: days(84),
      });
      // Its period runs still: gone since now, at the earliest.
      expect(await answerOf([old(), sub(status, { periodEnd: days(20) })]), status).toMatchObject({
        ...SHUT,
        goneAt: 0,
        deleteAt: days(90),
      });
    }
  });

  it('a year typed wrongly and corrected leaves no trace', async () => {
    await rolledBack(async (c) => {
      const w = await put(c, [over(days(-2))], { shut: days(3650) });
      expect((await about(c, w)).keepUntil).toBe(days(3740));
      await dates(c, [[w, null, days(30)]]);
      expect(await about(c, w)).toMatchObject({ openUntil: days(30), keepUntil: days(120) });
      await pass(c, [[w, days(31)]]);
      expect(await about(c, w)).toMatchObject({ goneAt: days(-1), deleteAt: days(89) });
    });
  });

  it('the floor has no say in access, and no floor is written where nobody was told a day', async () => {
    expect(await answerOf([sub('active', { periodEnd: days(9) })], { floor: 0 })).toMatchObject(
      OPEN,
    );
    await rolledBack(async (c) => {
      const runs = await put(c, [sub('active', { periodEnd: days(9) })], { shut: days(5) });
      const owes = await put(c, [sub('past_due')], { shut: days(5), since: days(-1) });
      const own = await put(c, [], { shut: days(5) });
      const list = [runs, owes, own];
      await dates(
        c,
        list.map((w) => [w, null, null]),
      );
      expect((await stored(c, list)).map((s) => s.floor)).toEqual([null, null, null]);
    });
  });
});

describe('through platformApi()', () => {
  const codeOf = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
    );

  it('answers dates, counts and flags; TENANT_NOT_FOUND; both server roles', async () => {
    const { tenantId } = await createTestTenant();
    for (const role of ['client', 'admin'] as const) {
      const api = platformApi(role);
      expect(await api.workspace_end(tenantId)).toEqual({
        endsAt: null,
        wouldEndAt: null,
        endedAt: null,
        dayUnknown: false,
        openUntil: null,
        held: false,
        ownUntil: null,
        payOpensDays: null,
        goneAt: null,
        keepDays: 90,
        keepUntil: null,
        deleteAt: null,
        cancelled: false,
      });
      expect(await codeOf(api.workspace_end(newTenantId()))).toBe('TENANT_NOT_FOUND');
      expect(await api.billing_end_hold(tenantId, null)).toBeNull();
      expect(await api.billing_end_hold(newTenantId(), new Date())).toBeNull();
    }
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenants set status = 'closed', closed_at = '2026-03-01T00:00:00Z' where id = $1::uuid`,
        [tenantId],
      ),
    );
    expect(await platformApi().workspace_end(tenantId)).toMatchObject({
      goneAt: new Date('2026-03-01T00:00:00Z'),
      keepUntil: new Date('2026-05-30T00:00:00Z'),
      deleteAt: new Date('2026-05-30T00:00:00Z'),
    });
    const far = new Date('2100-01-01T00:00:00Z');
    expect(await platformApi().billing_end_hold(tenantId, far)).toEqual(far);
  });
});
