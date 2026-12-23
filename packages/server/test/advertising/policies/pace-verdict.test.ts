// The verdict of the pace (Q41.1304): the cases, the attacks, and generated histories of an account
// in which only what `judgePace` lets go on is applied. The histories keep their own record of what
// ran and never ask `sumAgo` for it.
import { describe, expect, it } from 'vitest';
import { seeded } from '../../../../ads-signals/test/random.ts';
import {
  type PaceCampaign,
  type PaceChange,
  type PaceRows,
  paceState,
} from '../../../src/advertising/policies/pace-state.ts';
import { withSum } from '../../../src/advertising/policies/pace-sums.ts';
import {
  judgeLaunch,
  judgePace,
  type LaunchPace,
  type PaceQuestion,
} from '../../../src/advertising/policies/pace-verdict.ts';
import type { SumEntry } from '../../../src/advertising/policies/types.ts';
import { attackCase, cases } from './cases/cases.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const iso = (at: number) => new Date(at).toISOString();
const dayOf = (at: number) => iso(at).slice(0, 10);

describe('the cases of the verdict', () => {
  const all = cases('pace-verdict');

  it('are there', () => {
    expect(all.length).toBeGreaterThanOrEqual(100);
  });

  it.each(all)('$id $title', ({ question, expect: answer }) => {
    expect(judgePace(question)).toEqual(answer);
    expect(JSON.stringify(judgePace(turned(question)))).toBe(JSON.stringify(judgePace(question)));
  });
});

describe('the cases of a launch', () => {
  const all = cases('pace-launch');

  it('are there', () => {
    expect(all.length).toBeGreaterThanOrEqual(23);
  });

  it.each(all)('$id $title', ({ launch, expect: answer }) => {
    expect(judgeLaunch(launch)).toEqual(answer);
    const { pace, sums, after } = launch;
    const items = pace.items.toReversed();
    const other = { pace: { ...pace, items }, sums: sums.toReversed(), after };
    expect(JSON.stringify(judgeLaunch(other))).toBe(JSON.stringify(answer && judgeLaunch(launch)));
  });
});

/** The same question with every list the other way round; sums of one instant keep their order. */
function turned(q: PaceQuestion): PaceQuestion {
  const alone = new Set(q.sums.map((entry) => entry.at)).size === q.sums.length;
  return {
    ...q,
    pace: { ...q.pace, items: q.pace.items.toReversed() },
    settled: q.settled.toReversed(),
    sums: alone ? q.sums.toReversed() : q.sums,
  };
}

const NOW = Date.parse('2026-12-10T12:00:00.000Z');
const BEFORE = iso(NOW - 30 * DAY);

/** An account past its slow start, half of the full daily 1,500, with one campaign of 1,000. */
const account: PaceRows = {
  now: iso(NOW),
  today: dayOf(NOW),
  fullDailyMinor: 3000,
  firstActiveAt: BEFORE,
  campaigns: [campaign('a', 1000)],
  changes: [],
  sums: [{ at: BEFORE, minor: 1000 }],
};
const slow = { fullDailyMinor: 1714, firstActiveAt: iso(NOW - DAY) };

function campaign(id: string, dailyMinor: number, change: Partial<PaceCampaign> = {}) {
  return { id, ours: true, active: true, heldBySafety: false, dailyMinor, endDay: null, ...change };
}
function inFlight(campaignId: string, to: PaceChange['to']): PaceChange {
  return { campaignId, to, state: 'in_flight', sentAt: iso(NOW - MINUTE), raise: false };
}
function ask(
  rows: PaceRows,
  action: PaceQuestion['action'],
  basis: PaceQuestion['basis'] = 'plan',
): PaceQuestion {
  const { pace, settled } = paceState(rows);
  const id = action.kind === 'other' ? '' : action.campaignId;
  const presentMinor = rows.campaigns.find((each) => each.id === id)?.dailyMinor ?? 0;
  const { sums } = rows;
  return { action, basis, presentMinor, pace, settled, sums, overtaken: false, rule: null };
}
const start = (campaignId: string) => ({ kind: 'start', campaignId }) as const;

describe('the attacks', () => {
  it(attackCase('A-1').title, () => {
    const swap = (budget: number, rows: PaceRows) =>
      judgePace(
        ask({ ...rows, campaigns: [campaign('n', budget, { active: false })] }, start('n')),
      );
    let sums = withSum(account.sums, { at: iso(NOW), minor: 0 }, iso(NOW));
    const refused = { answer: 'refused', pace: 'start_too_large', largestMinor: 1200 };
    expect(swap(1714, { ...account, sums })).toEqual(refused);
    expect(swap(1200, { ...account, sums })).toEqual({ answer: 'go_on' });
    for (let hours = 5; hours < 48; hours += 5) {
      const now = iso(NOW + hours * HOUR);
      sums = withSum(sums, { at: iso(NOW + hours * HOUR - MINUTE), minor: 1200 }, now);
      sums = withSum(sums, { at: now, minor: 0 }, now);
      expect(swap(1440, { ...account, now, sums })).not.toEqual({ answer: 'go_on' });
      expect(swap(1200, { ...account, now, sums })).toEqual({ answer: 'go_on' });
    }
  });

  it(attackCase('A-2').title, () => {
    const campaigns = ['a', 'b'].map((id) => campaign(id, 850, { active: false }));
    const changes = [inFlight('a', { active: true })];
    const rows = { ...account, ...slow, campaigns, changes, sums: [] };
    expect(judgePace(ask(rows, start('b')))).toEqual({
      answer: 'waiting',
      until: iso(NOW + MINUTE),
    });
  });

  it(attackCase('A-3').title, () => {
    const campaigns = [campaign('a', 200), campaign('b', 800, { active: false })];
    const firstActiveAt = iso(NOW - 6 * DAY);
    const sums = [{ at: firstActiveAt, minor: 200 }];
    const changes = [inFlight('b', { active: true })];
    const rows = { ...account, fullDailyMinor: 2000, firstActiveAt, campaigns, changes, sums };
    const { runningMinor } = paceState(rows);
    expect(runningMinor).toBe(200);
    const later = {
      ...rows,
      now: iso(NOW + 2 * DAY),
      campaigns: [campaign('a', 200), campaign('c', 1000, { active: false })],
      changes: [],
      sums: withSum(sums, { at: iso(NOW), minor: runningMinor }, iso(NOW)),
    };
    expect(judgePace(ask(later, start('c')))).toEqual({
      answer: 'refused',
      pace: 'start_too_large',
      largestMinor: 40,
    });
  });

  it(attackCase('A-4').title, () => {
    const past = { endDay: dayOf(NOW - DAY) };
    const end = dayOf(NOW + 20 * DAY);
    const rows = { ...account, ...slow, sums: [{ at: slow.firstActiveAt, minor: 850 }] };
    const move = { kind: 'end_day', campaignId: 'b', wasPast: true } as const;
    const campaigns = [campaign('a', 850, past), campaign('b', 850, past)];
    const changes = [inFlight('a', { endDay: end })];
    expect(judgePace(ask({ ...rows, campaigns, changes }, move))).toEqual({
      answer: 'waiting',
      until: iso(NOW + MINUTE),
    });
    const confirmed = [campaign('a', 850, { endDay: end }), campaign('b', 850, past)];
    expect(judgePace(ask({ ...rows, campaigns: confirmed }, move))).toEqual({
      answer: 'refused',
      pace: 'start_too_large',
      largestMinor: 7,
    });
  });

  it(attackCase('A-5').title, () => {
    const undo = { kind: 'budget', campaignId: 'a', toMinor: 1000 } as const;
    const rows = {
      ...account,
      campaigns: [campaign('a', 500)],
      sums: [{ at: BEFORE, minor: 500 }],
    };
    for (let asked = 0; asked < 5; asked += 1) {
      const at = NOW + asked * 2 * DAY;
      const answer = judgePace(ask({ ...rows, now: iso(at) }, undo, 'undo'));
      expect(answer).toEqual({ answer: 'waiting', until: iso(at + 2 * DAY) });
    }
  });

  it(attackCase('A-6').title, () => {
    const sentAt = iso(NOW - HOUR);
    const raise = { ...inFlight('a', { dailyMinor: 1200 }), sentAt, raise: true };
    const rows: PaceRows = {
      ...account,
      campaigns: [campaign('a', 1200)],
      changes: [{ ...raise, state: 'applied' }],
      sums: [...account.sums, { at: sentAt, minor: 1200 }],
    };
    const again = { kind: 'budget', campaignId: 'a', toMinor: 1440 } as const;
    for (const basis of ['plan', 'staff', 'test', 'runner'] as const) {
      expect(judgePace(ask(rows, again, basis))).toEqual({
        answer: 'waiting',
        until: iso(NOW + 47 * HOUR),
      });
    }
  });

  it(attackCase('A-7').title, () => {
    const begun = NOW - 47 * HOUR;
    const rows = {
      ...account,
      fullDailyMinor: 1714,
      firstActiveAt: iso(NOW - 100 * DAY),
      campaigns: [campaign('a', 10), campaign('b', 1200, { active: false })],
      sums: [
        { at: iso(NOW - 100 * DAY), minor: 1000 },
        { at: iso(begun - 60 * DAY), minor: 0 },
        { at: iso(begun), minor: 10 },
      ],
    };
    const refused = { answer: 'refused', pace: 'start_too_large' };
    expect(judgePace(ask(rows, start('b')))).toEqual({ ...refused, largestMinor: 847 });
    const later = { ...rows, now: iso(begun + 2 * DAY) };
    expect(judgePace(ask(later, start('b')))).toEqual({ ...refused, largestMinor: 2 });
  });

  it(attackCase('A-8').title, () => {
    const held = campaign('a', 800, { active: false, heldBySafety: true });
    const campaigns = [held, campaign('b', 400, { active: false })];
    const rows = { ...account, ...slow, campaigns, sums: [{ at: slow.firstActiveAt, minor: 800 }] };
    expect(judgePace(ask(rows, start('b')))).toEqual({
      answer: 'refused',
      pace: 'start_too_large',
      largestMinor: 57,
    });
  });
});

describe('a wrong question', () => {
  const raise = { kind: 'budget', campaignId: 'a', toMinor: 1100 } as const;

  it('is refused: a decision of a rule without its rule, a raise of a campaign nobody knows', () => {
    expect(() => judgePace(ask(account, raise, 'policy'))).toThrow(/^pace: wrong rule$/);
    const unknown = { ...raise, campaignId: 'x' };
    expect(() => judgePace(ask(account, unknown))).toThrow(/^pace: wrong id$/);
  });

  it('is refused: a launch with one campaign twice, or a budget that is no whole amount', () => {
    const { pace } = paceState(account);
    const launch = (after: LaunchPace['after']) => () =>
      judgeLaunch({ pace, sums: account.sums, after });
    const one = { id: 'a', dailyMinor: 1000 };
    expect(launch([one, one])).toThrow(/^pace: wrong id$/);
    expect(launch([{ ...one, dailyMinor: 1.5 }])).toThrow(/^pace: wrong dailyMinor$/);
  });
});

it('a raise in flight counts for the start of its own campaign', () => {
  const rows = {
    ...account,
    campaigns: [campaign('a', 900), campaign('b', 300, { active: false })],
    changes: [{ ...inFlight('b', { dailyMinor: 360 }), raise: true }],
  };
  // 900 + 360 = 1,260 is above 1,200; 900 + 300 fits, should the raise fail.
  expect(judgePace(ask(rows, start('b')))).toEqual({ answer: 'waiting', until: iso(NOW + MINUTE) });
});

it('the step of a raise is measured from the mirror, not from a raise whose end is unknown', () => {
  // Sent 50 hours ago, so its gap is over; whether the 1,200 ever ran nobody knows.
  const old = { ...inFlight('a', { dailyMinor: 1200 }), sentAt: iso(NOW - 50 * HOUR), raise: true };
  const rows = { ...account, changes: [old] };
  const raise = (toMinor: number) => ({ kind: 'budget', campaignId: 'a', toMinor }) as const;
  expect(judgePace(ask(rows, raise(1440)))).toEqual({
    answer: 'refused',
    pace: 'raise_too_large',
    largestMinor: 1200,
  });
  expect(judgePace(ask(rows, raise(1200)))).toEqual({ answer: 'go_on' });
});

it('a launch names the end of the gap of a raise as the instant at which more passes', () => {
  // a was raised 10 hours ago while b was cut: the sum did not change then, so only the gap ends.
  const raised = {
    ...inFlight('a', { dailyMinor: 600 }),
    sentAt: iso(NOW - 10 * HOUR),
    raise: true,
  };
  const rows: PaceRows = {
    ...account,
    campaigns: [campaign('a', 600), campaign('b', 400)],
    changes: [{ ...raised, state: 'applied' }],
  };
  const after = [
    { id: 'a', dailyMinor: 700 },
    { id: 'b', dailyMinor: 400 },
  ];
  expect(judgeLaunch({ pace: paceState(rows).pace, sums: rows.sums, after })).toEqual({
    code: 'pace_too_large',
    campaigns: [
      { id: 'a', wantedMinor: 700, largestMinor: 600 },
      { id: 'b', wantedMinor: 400, largestMinor: 400 },
    ],
    until: iso(NOW + 38 * HOUR),
  });
});

it('a pause of a paused campaign does not let its start pass as running already', () => {
  const campaigns = [campaign('a', 1000), campaign('x', 5000, { active: false })];
  const refused = { answer: 'refused', pace: 'start_too_large', largestMinor: 200 };
  expect(judgePace(ask({ ...account, campaigns }, start('x')))).toEqual(refused);
  // 1,000 + 5,000 is above 1,200 with the pause in flight too: it stops nothing that runs.
  const rows = { ...account, campaigns, changes: [inFlight('x', { active: false })] };
  expect(judgePace(ask(rows, start('x')))).toEqual(refused);
  const { pace } = paceState(rows);
  const after = [
    { id: 'a', dailyMinor: 1000 },
    { id: 'x', dailyMinor: 5000 },
  ];
  expect(judgeLaunch({ pace, sums: rows.sums, after })?.campaigns[1]?.largestMinor).toBe(200);
  // The pause of a campaign that runs still keeps it in the sum, and its return is no start.
  const running = { ...account, changes: [inFlight('a', { active: false })] };
  expect(judgePace(ask(running, start('a')))).toEqual({ answer: 'go_on' });
});

// ---------------------------------------------------------------------------------------------
// Histories: 20 days of one account, some of them of an account that has run for a month.

type Fault = 'swap not counted' | 'start forgotten' | 'gap by days' | 'in flight noted';

/** One thing that became true for a campaign `from` an instant on, and when we learned it. */
interface Fact {
  from: number;
  known: number;
  to: PaceChange['to'];
}
interface Flying extends PaceChange {
  sent: number;
  ends: number;
  applies: boolean;
  /** It takes effect when it is sent; what lowers runs on until it is confirmed. */
  up: boolean;
}
interface Seen {
  questions: number;
  raised: number;
  started: number;
  waited: number;
  late: number;
}

/** Runs one history; answers the first broken promise, or null. */
function history(
  seed: number,
  fault: Fault | null,
  seen: Seen,
  look?: (q: PaceQuestion) => void,
): string | null {
  const random = seeded(seed);
  const begin = NOW + random.below(DAY);
  const fullDailyMinor = random.between(1000, 6000);
  const half = Math.floor(fullDailyMinor / 2);
  const mirror: PaceCampaign[] = [];
  const facts = new Map<string, Fact[]>();
  let flying: Flying[] = [];
  /** Raises that were sent and did not fail. */
  let raises: PaceChange[] = [];
  let sums: SumEntry[] = [];
  let firstActive: number | null = null;
  let now = begin;

  const learn = (id: string, from: number, known: number, to: PaceChange['to']) =>
    facts.set(id, [...(facts.get(id) ?? []), { from, known, to }]);
  const add = (dailyMinor: number, active: boolean, from: number): PaceCampaign => {
    const one = campaign(`c${mirror.length}`, dailyMinor, { active });
    mirror.push(one);
    for (const to of [{ dailyMinor }, { active }]) learn(one.id, from, from, to);
    return one;
  };
  if (random.chance(50)) {
    firstActive = begin - 30 * DAY;
    const minor = random.between(100, fullDailyMinor);
    add(minor, true, firstActive);
    sums = [{ at: iso(firstActive), minor }];
  }

  const rows = (forJudge: boolean): PaceRows => {
    let changes: PaceChange[] = [...flying, ...raises.filter((each) => each.state === 'applied')];
    if (forJudge && fault === 'start forgotten') {
      changes = changes.filter(({ to }) => !('active' in to && to.active));
    }
    if (forJudge && fault === 'gap by days') {
      const days = (at: string) => Date.parse(at.slice(0, 10)) / DAY;
      changes = changes.map((each) => ({
        ...each,
        raise: each.raise && days(iso(now)) - days(each.sentAt) < 2,
      }));
    }
    const firstActiveAt = firstActive === null ? null : iso(firstActive);
    const today = dayOf(now);
    return {
      now: iso(now),
      today,
      fullDailyMinor,
      firstActiveAt,
      campaigns: mirror,
      changes,
      sums,
    };
  };
  const note = (at: number) => {
    const { runningMinor, pace } = paceState(rows(false));
    const wrong = pace.items.reduce((sum, each) => sum + (each.active ? each.dailyMinor : 0), 0);
    const minor = fault === 'in flight noted' ? wrong : runningMinor;
    sums = withSum(sums, { at: iso(at), minor }, iso(now));
  };

  // The record of the truth: what is known now of what ran at an instant.
  const ranAt = (at: number, clock: 'from' | 'known'): number => {
    let sum = 0;
    for (const list of facts.values()) {
      let [active, daily, end] = [false, 0, null as string | null];
      for (const fact of list) {
        if (fact[clock] > at) continue;
        if ('active' in fact.to) active = fact.to.active;
        else if ('dailyMinor' in fact.to) daily = fact.to.dailyMinor;
        else end = fact.to.endDay;
      }
      if (active && (end === null || end >= dayOf(at))) sum += daily;
    }
    return sum;
  };
  const lastSum = (at: number, clock: 'from' | 'known'): number => {
    const instants = [at];
    for (const list of facts.values()) for (const fact of list) instants.push(fact[clock]);
    for (let day = Date.parse(dayOf(at)); day > begin - DAY; day -= DAY)
      instants.push(day, day - 1);
    for (const each of instants.filter((one) => one <= at).sort((a, b) => b - a)) {
      const sum = ranAt(each, clock);
      if (sum > 0) return sum;
    }
    return 0;
  };
  /** The most that can run now: everything in flight may end either way. */
  const mostNow = (): number =>
    mirror.reduce((sum, one) => {
      const mine = flying.filter((each) => each.campaignId === one.id).map((each) => each.to);
      const on = one.active || mine.some((to) => 'active' in to);
      const ends = mine.flatMap((to) => ('endDay' in to ? [to.endDay] : []));
      const open = [one.endDay, ...ends].some((end) => end === null || end >= dayOf(now));
      const budgets = mine.flatMap((to) => ('dailyMinor' in to ? [to.dailyMinor] : []));
      return on && open ? sum + Math.max(one.dailyMinor ?? 0, ...budgets) : sum;
    }, 0);

  const confirm = (change: Flying) => {
    flying = flying.filter((each) => each !== change);
    raises = raises.filter((each) => each !== change);
    const at = mirror.findIndex((one) => one.id === change.campaignId);
    if (change.applies) {
      mirror[at] = { ...(mirror[at] as PaceCampaign), ...change.to };
      learn(change.campaignId, change.up ? change.sent : now, now, change.to);
      if (change.raise) raises.push({ ...change, state: 'applied' });
      if ('active' in change.to && change.to.active) firstActive ??= change.sent;
    }
    // A raise or an end day sent after this start, and applied before its end was known, changed no
    // sum by itself: the sum with all of them ran from the last one on.
    const applied = (facts.get(change.campaignId) ?? []).map((fact) => fact.from);
    note(change.up ? Math.max(change.sent, ...applied) : now);
  };
  /** Lets time pass: the end of what is in flight, and every midnight, in their order. */
  const passTo = (then: number) => {
    for (;;) {
      const next = flying.toSorted((a, b) => a.ends - b.ends)[0];
      const midnight = Date.parse(dayOf(now)) + DAY;
      const at = Math.min(next?.ends ?? midnight, midnight);
      if (at > then) break;
      now = Math.max(now, at);
      if (next && next.ends === at) confirm(next);
      else note(now);
    }
    now = then;
  };

  const send = (id: string, to: PaceChange['to'], up: boolean, raise = false) => {
    const late = random.chance(30);
    if (late) seen.late += 1;
    const ends = now + (late ? random.between(HOUR, 60 * HOUR) : random.between(1, 10 * MINUTE));
    const applies = random.chance(late ? 50 : 85);
    const sentAt = iso(now);
    const change: Flying = {
      ...{ campaignId: id, to, state: 'in_flight', sentAt, raise },
      ...{ sent: now, ends, applies, up },
    };
    flying.push(change);
    if (raise) raises.push(change);
  };
  /** One change of one member at a time, as the claim holds it. */
  const free = (id: string, member: 'active' | 'dailyMinor' | 'endDay') =>
    !flying.some((each) => each.campaignId === id && member in each.to);

  /** Asks, sends when it may go on, and answers the first promise that is broken. */
  const attempt = (action: PaceQuestion['action'], to: PaceChange['to'], swap: boolean) => {
    if (action.kind === 'other') return null;
    const id = action.campaignId;
    const one = mirror.find((each) => each.id === id) as PaceCampaign;
    const present = one.dailyMinor ?? 0;
    const raise = 'dailyMinor' in to && to.dailyMinor > present;
    const basis = raise && random.chance(15) ? 'undo' : random.pick(['plan', 'staff', 'test']);
    const q = ask(rows(true), action, basis as PaceQuestion['basis']);
    look?.(q);
    seen.questions += 1;
    const answer = judgePace(
      fault === 'swap not counted' && swap ? { ...q, action: { kind: 'other' } } : q,
    );
    const starts = action.kind === 'start' || (action.kind === 'end_day' && action.wasPast);
    if (answer.answer === 'waiting' && starts && flying.length === 0) {
      seen.waited += 1;
      const until = Date.parse(answer.until);
      if (until <= now || until > now + 9 * DAY) return `a start waits until ${answer.until}`;
      // Nothing else changes: the same rows, asked again when the wait is over.
      const again = ask({ ...rows(true), now: answer.until }, action, q.basis);
      if (judgePace(again).answer !== 'go_on') return 'a start waits a second time';
    }
    if (answer.answer !== 'go_on') return null;

    const earlier = raises.filter((each) => each.campaignId === id);
    const later = !('endDay' in to) || to.endDay === null || (one.endDay ?? '9') < to.endDay;
    send(id, to, later && !('dailyMinor' in to && !raise), raise);
    if (raise && basis !== 'undo') {
      if (earlier.some((each) => now - Date.parse(each.sentAt) < 2 * DAY)) return 'raised twice';
      if ('dailyMinor' in to && to.dailyMinor * 10 > present * 12)
        return 'raised by more than 20 %';
    }
    if (!raise && !starts) return null;
    if (raise) seen.raised += 1;
    else seen.started += 1;
    const most = mostNow();
    // A raise of a campaign that does not run changes no sum.
    if (raise && !(one.active && (one.endDay === null || one.endDay >= dayOf(now)))) return null;
    if (firstActive === null || now < firstActive + 7 * DAY) {
      return most > half ? `slow start: ${most} above ${half}` : null;
    }
    const ago = now - 2 * DAY;
    const ran = lastSum(ago, 'from');
    const fits = most * 10 <= ran * 12;
    if (fits && ranAt(ago, 'from') > 0) return null;
    // A gap: also never above the half, which is all that holds when nothing ran before it. A small start that ends it can have been in flight 48 hours
    // ago, with a later sum noted before its end was known; its own sum is then noted at that later
    // one (Q41.1306, "never before the last entry"), and the level before the gap still holds.
    const before = lastSum(ago, 'known');
    if (!fits && (ranAt(ago, 'known') > 0 || (before > 0 && most * 10 > before * 12))) {
      return `${most} above 1.2 times ${ran}`;
    }
    return most > half ? `after a gap: ${most} above ${half}` : null;
  };

  /** A budget near one of the bounds, for a campaign beside what runs. */
  const near = (without: string | null): number => {
    const others = mirror.reduce(
      (sum, one) => (one.active && one.id !== without ? sum + (one.dailyMinor ?? 0) : sum),
      0,
    );
    const ran = sums.length > 0 ? random.pick(sums).minor : 0;
    const bound = random.pick([half, Math.floor((ran * 12) / 10), random.between(1, half)]);
    return Math.max(1, bound - others + random.between(-1, 1));
  };

  while (now < begin + 20 * DAY) {
    const lastRaise = raises.at(-1);
    const jump = random.pick([
      random.between(1, 30 * MINUTE),
      random.between(HOUR, 12 * HOUR),
      random.between(HOUR, 30 * HOUR),
      lastRaise ? Date.parse(lastRaise.sentAt) + 2 * DAY + random.between(-1, 1) - now : HOUR,
    ]);
    passTo(now + Math.max(1, jump));

    const one = mirror.length > 0 ? random.pick(mirror.slice(-6)) : null;
    const present = one?.dailyMinor ?? 0;
    const past = !!one?.endDay && one.endDay < dayOf(now);
    const kind = random.below(100);
    let broken: string | null = null;
    if (!one || kind < 12) {
      const fresh = add(near(null), false, now);
      broken = attempt(start(fresh.id), { active: true }, false);
    } else if (kind < 45) {
      const step = Math.floor((present * 12) / 10);
      const toMinor = random.pick([step, step, step + 1, near(one.id), present + 1]);
      const action = { kind: 'budget', campaignId: one.id, toMinor } as const;
      if (toMinor > present && free(one.id, 'dailyMinor')) {
        broken = attempt(action, { dailyMinor: toMinor }, false);
      }
    } else if (kind < 53) {
      const dailyMinor = random.between(Math.ceil(present / 2), present);
      if (dailyMinor < present && free(one.id, 'dailyMinor')) send(one.id, { dailyMinor }, false);
    } else if (kind < 60) {
      if (one.active && free(one.id, 'active')) send(one.id, { active: false }, false);
    } else if (kind < 74) {
      if (!one.active && free(one.id, 'active')) {
        broken = attempt(start(one.id), { active: true }, false);
      }
    } else if (kind < 84) {
      const endDay = random.chance(20) ? null : dayOf(now + random.between(0, 4) * DAY);
      const action = { kind: 'end_day', campaignId: one.id, wasPast: past } as const;
      if (free(one.id, 'endDay')) broken = attempt(action, { endDay }, false);
    } else if (kind < 96) {
      // The swap: what runs is paused, and a new campaign starts under a new id.
      for (const each of mirror) {
        if (each.active && free(each.id, 'active')) send(each.id, { active: false }, false);
      }
      passTo(now + 11 * MINUTE);
      const fresh = add(near(null), false, now);
      broken = attempt(start(fresh.id), { active: true }, true);
    } else {
      // A gap: everything is paused, for hours or for days.
      for (const each of mirror) {
        if (each.active && free(each.id, 'active')) send(each.id, { active: false }, false);
      }
      passTo(now + random.between(HOUR, 4 * DAY));
    }
    if (broken) return `history ${seed}, ${iso(now)}: ${broken}`;
  }
  return null;
}

const nothingSeen = (): Seen => ({ questions: 0, raised: 0, started: 0, waited: 0, late: 0 });

describe('over 2,000 histories of 20 days', () => {
  it.each([0, 1, 2, 3])('every promise of the pace holds (part %i)', (part) => {
    const seen = nothingSeen();
    for (let seed = part * 500 + 1; seed <= (part + 1) * 500; seed += 1) {
      expect(history(seed, null, seen)).toBeNull();
    }
    // The histories press the bounds: each promise was at stake often enough.
    expect(seen.questions).toBeGreaterThan(10_000);
    expect(seen.raised).toBeGreaterThan(500);
    expect(seen.started).toBeGreaterThan(2000);
    expect(seen.waited).toBeGreaterThan(100);
    expect(seen.late).toBeGreaterThan(2000);
  });

  it('equal questions in another order have equal answers, byte for byte', () => {
    const answers = new Set<string>();
    for (let seed = 1; seed <= 200; seed += 1) {
      history(seed, null, nothingSeen(), (q) => {
        const answer = judgePace(q);
        answers.add(answer.answer);
        expect(JSON.stringify(judgePace(turned(q)))).toBe(JSON.stringify(answer));
      });
    }
    expect([...answers].sort()).toEqual(['go_on', 'refused', 'waiting']);
  });

  const faults: [Fault, RegExp][] = [
    ['swap not counted', /above/],
    ['start forgotten', /above/],
    ['gap by days', /raised twice/],
    ['in flight noted', /above 1\.2 times/],
  ];
  it.each(faults)('the promises find a planted fault: %s', (fault, promise) => {
    const seen = nothingSeen();
    let found: string | null = null;
    let seed = 0;
    while (!found && seed < 2000) found = history(++seed, fault, seen);
    expect(found).toMatch(promise);
  });
});

/** A launch over a generated account: some campaigns stay, some change, some are new. */
function launch(seed: number): { rows: PaceRows; after: { id: string; dailyMinor: number }[] } {
  const random = seeded(seed);
  const campaigns = Array.from({ length: random.between(1, 6) }, (_, index) =>
    campaign(`c${index}`, random.between(50, 900), { active: random.chance(60) }),
  );
  const ran = campaigns.reduce((sum, one) => (one.active ? sum + one.dailyMinor : sum), 0);
  const changes = campaigns
    .filter(() => random.chance(20))
    .map((one) => ({
      ...inFlight(one.id, { dailyMinor: one.dailyMinor }),
      ...{ state: 'applied', raise: true, sentAt: iso(NOW - random.between(1, 60) * HOUR) },
    })) as PaceChange[];
  const rows = {
    ...account,
    ...{ campaigns, changes, fullDailyMinor: random.between(500, 6000) },
    firstActiveAt: iso(NOW - random.between(1, 20) * DAY),
    sums: [
      { at: BEFORE, minor: random.between(50, 3000) },
      { at: iso(NOW - random.between(1, 90) * HOUR), minor: ran },
    ],
  };
  const after = campaigns
    .filter(() => random.chance(80))
    .map(({ id, dailyMinor }) => ({
      id,
      dailyMinor: random.pick([dailyMinor, Math.floor(dailyMinor * 1.2), random.between(1, 1100)]),
    }));
  return { rows, after };
}

describe('a launch that passes', () => {
  it('passes in the claim too, change by change, and so do the budgets a refusal names', () => {
    const seen = { passed: 0, refused: 0 };
    for (let seed = 1; seed <= 3000; seed += 1) {
      const { rows, after: wanted } = launch(seed);
      const pass = (after: LaunchPace['after']) =>
        judgeLaunch({ pace: paceState(rows).pace, sums: rows.sums, after });
      const answer = pass(wanted);
      seen[answer ? 'refused' : 'passed'] += 1;
      const largest = answer?.campaigns.map(({ id, largestMinor }) => ({
        id,
        dailyMinor: largestMinor,
      }));
      const after = largest ?? wanted;
      expect(pass(after)).toBeNull();
      if (answer?.until) expect(Date.parse(answer.until)).toBeGreaterThan(NOW);

      // Its pauses and cuts first, then each raise, then each start.
      const budget = (id: string) => after.find((each) => each.id === id)?.dailyMinor;
      const state = rows.campaigns.map((one) => ({
        ...one,
        active: one.active && budget(one.id) !== undefined,
        dailyMinor: Math.min(one.dailyMinor, budget(one.id) ?? one.dailyMinor),
      }));
      const judge = (action: PaceQuestion['action']) =>
        expect(judgePace(ask({ ...rows, campaigns: state }, action))).toEqual({ answer: 'go_on' });
      for (const one of state) {
        const toMinor = budget(one.id) ?? 0;
        if (toMinor <= one.dailyMinor) continue;
        judge({ kind: 'budget', campaignId: one.id, toMinor });
        one.dailyMinor = toMinor;
      }
      for (const one of state) {
        // A budget of 0 is no start: nothing fits for this campaign now.
        if (one.active || !budget(one.id)) continue;
        judge(start(one.id));
        one.active = true;
      }
    }
    expect(Math.min(seen.passed, seen.refused)).toBeGreaterThan(300);
  });
});
