// Tests of the pure parts of KWS9 (tools/kpi/sites/kws9.mjs): the verdict, each target missed
// alone; the groups, their sizes and shares, the same for the same seed; what counts as stored,
// refused and suspect; the simulated clock; the stretches of the load and what the times of the
// sign-ins say; and what a run answers to the runner and writes. The measurement itself (the door,
// the database, Chromium, the client API) is not run here.
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import type { DoorDeps, SiteRef } from '../../../packages/server/src/sites/door/index.ts';
import {
  doorRefusal,
  openDoor,
  ticketAnswer,
} from '../../../packages/server/src/sites/door/index.ts';
import {
  env,
  newPlace,
  newRule,
  newSite,
  newStand,
  proofOf,
  sending,
  ticketOf,
} from '../../../packages/server/test/sites/door/support.ts';
import { doorClient } from '../../../packages/site/src/client/ticket.ts';
import { readKpi, repoRoot } from '../lib.mjs';
import { childEnv, DATABASE, kpi, measure, parseArgs } from '../sites/kws9.mjs';
import { hourFrom, newClock } from '../sites/kws9-clock.mjs';
import { crashOnce } from '../sites/kws9-crash.ts';
import { type Hour, straightRequest } from '../sites/kws9-hour.ts';
import { judge } from '../sites/kws9-judge.mjs';
import {
  coresFor,
  homeOf,
  LOAD_RULE,
  loadPlan,
  mailOf,
  senderAt,
  sendingsOf,
} from '../sites/kws9-load-plan.mjs';
import {
  countStored,
  FORM_RULE,
  HOUR,
  KWS9_RULE,
  lastWords,
  planOf,
  randomOf,
  STRAIGHT,
  wordsOf,
} from '../sites/kws9-plan.mjs';
import { intervalOf, p95, signInTimes } from '../sites/kws9-ratio.mjs';
import { withShortSum } from '../sites/kws9-sums.ts';
import { runSites } from '../sites.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// No test here touches a database: a run that wants one finds that it does not answer. With
// `stand.child` set the database answers, and each command ends well and prints that text.
const stand = vi.hoisted(() => ({ child: null as string | null }));
vi.mock('../../db/lib.mjs', async (original) => ({
  ...(await original<object>()),
  psql: () => {
    if (stand.child === null) throw new Error('psql failed: no server');
  },
}));
vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>();
  const spawn = (...args: Parameters<typeof real.spawn>) => {
    const text = stand.child;
    if (text === null) return real.spawn(...args);
    const stdout = new PassThrough();
    const child = Object.assign(new EventEmitter(), { stdout, exitCode: null as number | null });
    stdout.once('end', () => {
      child.exitCode = 0;
      child.emit('close', 0, null);
    });
    setImmediate(() => stdout.end(text));
    return child;
  };
  return { ...real, spawn };
});

const plan = planOf();
const share = <T>(list: T[], pick: (one: T) => unknown) => {
  const out: Record<string, number> = {};
  for (const one of list) out[String(pick(one))] = (out[String(pick(one))] ?? 0) + 1;
  return out;
};

/** What the child of the hour reports when every target is just met. */
function result(of = plan) {
  return {
    made: {
      people: { script: 180, plain: 20 },
      office: { script: 9, plain: 1 },
      straight: share(of.straight, (one) => one.kind),
      programs: share(of.programs, (one) => one.kind),
    },
    answers: { programs: { stored: 900 }, 'straight old': { confirm: 909 } },
    stored: {
      people: { count: 200, refused: 0, suspect: 2, twice: 0, plainSuspect: 2 },
      office: { count: 10, refused: 4, suspect: 3, twice: 0 },
      straight: { stored: 0 },
      programs: { stored: Math.floor(of.sizes.programs / 100), suspect: 800 },
      browsers: { stored: of.sizes.browserAddresses * KWS9_RULE.perAddress.max },
      solver: { stored: of.sizes.solverAddresses * KWS9_RULE.perAddress.max },
    },
    browsers: {
      answers: Array.from({ length: of.sizes.browsers }, (_, i) =>
        i < of.sizes.browsers / 2 ? 'stored' : 'too_many',
      ),
      sums: Array.from({ length: 100 }, (_, i) => i + 1),
    } as { answers: string[]; sums: number[] } | null,
    noBrowser: null as string | null,
    solver: { answers: Array(of.sizes.solver).fill('stored'), sums: [7] },
  };
}

const WAYS = ['after', 'at once', 'press', 'other', 'crash'];
/** What the child of (d) reports when all is well. */
function doubles(times = 500) {
  const waysOf = (usedBy: string) =>
    Object.fromEntries(
      WAYS.map((way) => {
        const repeats = usedBy === 'door' && way !== 'other' ? times : 0;
        return [way, { cases: times, twice: 0, lost: 0, repeats }];
      }),
    ) as Record<string, { cases: number; twice: number; lost: number; repeats: number }>;
  const endpoints = ['door', 'caller'].map((usedBy) => ({
    name: `sample-${usedBy}`,
    usedBy,
    ways: waysOf(usedBy),
  }));
  return { times, endpoints, unmarked: 0 };
}

/** The other reading of (e), over the turns in which nothing was sent; nothing gates it. */
const idly = () => ({
  signIns: 900,
  askRatio: 1.08,
  askInterval: [1.01, 1.15],
  askMs: 19,
  enterRatio: 1.09,
  enterInterval: [1.02, 1.16],
  enterMs: 18.5,
});
/** What the child of (e) reports of a load of `minutes` when every target is just met. */
function loaded(minutes = 10) {
  const sent = minutes * 12_000;
  const all = sent * 2.5;
  return {
    value: {
      seconds: minutes * 60,
      sent,
      perSecond: 200,
      addresses: Math.min(100_000, sent),
      sites: 100,
      marks: sent,
      signIns: 3_000,
      askMs: { quiet: 20, load: 21 },
      enterMs: { quiet: 20, load: 21 },
      askRatio: 1.05,
      askInterval: [1.0201, 1.0799],
      enterRatio: 1.05,
      enterInterval: [1.0201, 1.0799],
      idle: idly(),
      quietRatio: 1.2,
      authRows: 0,
      expiredLeft: 999,
    },
    also: { groups: 60, middle: { ask: 1.01, enter: 1.02 }, long: { ask: 0.97, enter: 1.11 } },
    flood: {
      sent: all,
      passed: all,
      marks: all,
      suspect: 0,
      spare: 200,
      strayed: (all - sent) / 100,
      refused: {},
      unavailable: 0,
      latestMs: 12,
      doorP95: 4,
      cpuSeconds: 100,
    },
    people: { failed: {} as Record<string, number>, latestMs: 2 },
    cores: { api: '0-1', people: '1', door: '3' } as ReturnType<typeof coresFor>,
    awake: true,
    busy: { before: [9, 1], load: [9, 1], after: [9, 1] },
    expired: 320_000,
    leftAtOnce: 999,
  };
}
/** What it reports of a run without any load: no door, no rows, and both states alike. */
function quietly() {
  const { value, also, people, cores, awake, busy } = loaded();
  const { signIns, askMs, enterMs, quietRatio } = value;
  const ratios = { askRatio: 1.029, enterRatio: 0.971 };
  const intervals = { askInterval: [1.005, 1.055], enterInterval: [0.945, 0.995] };
  const times = { signIns, askMs, enterMs, quietRatio, ...ratios, ...intervals, idle: idly() };
  return { quiet: true, value: times, also, people, cores, awake, busy };
}
const context = { plan, rule: KWS9_RULE, minutes: 10, seconds: 1_700, loadBefore: '0.10' };
/** The verdict on the hour alone, on (d) alone and on (e) alone. */
const judgeHour = (hour: ReturnType<typeof result>) => judge({ hour }, context);
const judgeDouble = (double: ReturnType<typeof doubles>) => judge({ double }, context);
const judgeLoad = (load: ReturnType<typeof loaded> | ReturnType<typeof quietly>, minutes = 10) =>
  judge({ load }, { ...context, minutes });

describe('the verdict', () => {
  it('is a pass when every target is just met, and names every number', () => {
    const all = { hour: result(), double: doubles(), load: loaded() };
    const { value, pass, detail, reading } = judge(all, context);
    expect(pass).toBe(true);
    expect(value).toEqual({
      straight: 0,
      programs: 100,
      refused: 0,
      suspect: 2,
      twice: 0,
      double: 0,
      load: { verdict: 'met', ...loaded().value },
    });
    expect(reading).toBe(
      '(a) 0 stored; (b) 100 stored and not suspect; people refused 0, suspect 2, same words twice 0; (d) twice 0, never through 0; (e) met: sign-in under load over without: code asked for 1.050 (1.020 to 1.080), code entered 1.050 (1.020 to 1.080); 200.0 sendings a second, 0 rows in auth.verification, 999 expired rows left',
    );
    expect(detail).not.toContain('missed');
    expect(detail).toContain('800 stored as suspect');
    expect(detail).toContain('500 of 1000 stored (at most 500), held: too_many 500');
    expect(detail).toContain('100 sums, middle 50 ms, 95th percentile 95 ms');
    expect(detail).toContain("office of 10 behind a robot's address: refused 4, suspect 3");
    expect(detail).toContain('holds for this rule only, 400 an hour');
    expect(detail).toContain('cores: API 0-1, the people who sign in 1, load and door 3');
    expect(detail).toContain('load of the machine before the start 0.10');
  });

  it.each([
    ['(a)', (r: ReturnType<typeof result>) => (r.stored.straight.stored = 1)],
    ['(b)', (r: ReturnType<typeof result>) => (r.stored.programs.stored = 101)],
    ['people refused', (r: ReturnType<typeof result>) => (r.stored.people.refused = 1)],
    ['people suspect', (r: ReturnType<typeof result>) => (r.stored.people.suspect = 3)],
    ['the same words twice', (r: ReturnType<typeof result>) => (r.stored.people.twice = 1)],
    // TWS18-F4: 25 and 10 addresses, 20 an hour each: what the lanes let through and no more.
    ['(c)', (r: ReturnType<typeof result>) => (r.stored.browsers.stored = 501)],
    ['the solving program', (r: ReturnType<typeof result>) => (r.stored.solver.stored = 201)],
  ])('is a miss when only %s is over its target', (name, spoil) => {
    const spoiled = result();
    spoil(spoiled);
    const { pass, detail } = judgeHour(spoiled);
    expect(pass).toBe(false);
    expect(detail.startsWith(`missed: ${name};`)).toBe(true);
  });

  it('is no pass without Chromium, and says why (TWS18-F9)', () => {
    const without = { ...result(), browsers: null, noBrowser: 'no Chromium at /x' };
    const { pass, detail } = judgeHour(without);
    expect(pass).toBe(false);
    expect(detail.startsWith('missed: (c) not measured;')).toBe(true);
    expect(detail).toContain('(c) not measured: no Chromium at /x');
  });

  it('is none when a group sent less than planned', () => {
    const one = result();
    one.made.programs.reuse = 2_499;
    expect(() => judgeHour(one)).toThrow('(b): 9999 sent, not 10000');
    const two = result();
    two.browsers?.answers.pop();
    expect(() => judgeHour(two)).toThrow('(c): 999 sent, not 1000');
  });

  type Doubles = ReturnType<typeof doubles>;
  const wayOf = (d: Doubles, endpoint: number, way: string) =>
    d.endpoints[endpoint]?.ways[way] as { cases: number; twice: number; lost: number };
  it.each([
    ['(d) done or noted twice', (d: Doubles) => (wayOf(d, 0, 'press').twice = 1)],
    ['(d) never got through', (d: Doubles) => (wayOf(d, 1, 'crash').lost = 1)],
    ['(d) let through without a mark', (d: Doubles) => (d.unmarked = 1)],
  ])('is a miss when only %s is over 0', (name, spoil) => {
    expect(judgeDouble(doubles()).pass).toBe(true);
    const spoiled = doubles();
    spoil(spoiled);
    const { pass, detail } = judgeDouble(spoiled);
    expect(pass).toBe(false);
    expect(detail.startsWith(`missed: ${name};`)).toBe(true);
  });

  it('is none when (d) sent too few, reached one endpoint, or no press ended in a repeat', () => {
    const few = doubles();
    wayOf(few, 1, 'other').cases = 499;
    expect(() => judgeDouble(few)).toThrow('(d) sample-caller, other: 499, not 500');
    const one = doubles();
    one.endpoints.pop();
    expect(() => judgeDouble(one)).toThrow('fewer than two endpoints');
    const silent = doubles();
    Object.assign(wayOf(silent, 0, 'press'), { repeats: 0 });
    expect(() => judgeDouble(silent)).toThrow('said repeat 1500 times, not 2000');
  });

  type Loaded = ReturnType<typeof loaded>;
  const rate = '(e) the rate, 199.9 a second for 600 s';
  it.each([
    [rate, (l: Loaded) => (l.value.perSecond = 199.9)],
    ['(e) the rate, 200.0 a second for 599 s', (l: Loaded) => (l.value.seconds = 599)],
    ['(e) not every sending let through', (l: Loaded) => (l.flood.passed -= 1)],
    ['(e) not every sending let through', (l: Loaded) => (l.flood.suspect = 1)],
    ['(e) not every sending left its mark', (l: Loaded) => (l.value.marks -= 1)],
    ['(e) not every sending left its mark', (l: Loaded) => (l.flood.marks -= 1)],
    ['(e) the sites', (l: Loaded) => (l.value.sites = 99)],
    ['(e) the addresses', (l: Loaded) => (l.value.addresses = 99_999)],
    ['(e) sign-ins failed', (l: Loaded) => (l.people.failed = { 'no code arrived': 1 })],
    ['(e) the number of sign-ins', (l: Loaded) => (l.value.signIns = 2_999)],
    ['(e) a code asked for', (l: Loaded) => (l.value.askRatio = 1.0500001)],
    ['(e) a code entered', (l: Loaded) => (l.value.enterRatio = 1.0500001)],
    ['(e) rows in auth.verification', (l: Loaded) => (l.value.authRows = 1)],
    ['(e) expired rows left', (l: Loaded) => (l.value.expiredLeft = 1_000)],
  ])('is a miss when only %s fails', (name, spoil) => {
    expect(judgeLoad(loaded()).pass).toBe(true);
    const spoiled = loaded();
    spoil(spoiled);
    const { pass, detail } = judgeLoad(spoiled);
    expect(pass).toBe(false);
    expect(detail.startsWith(`missed: ${name};`)).toBe(true);
  });

  // The three verdicts of (e), as docs/DECISIONS.md has them (TWS18S13a).
  it('says met, missed, or not measured, and only the first is a pass', () => {
    const verdict = (askRatio: number, askInterval: number[]) => {
      const one = loaded();
      Object.assign(one.value, { askRatio, askInterval });
      const { value, pass, detail, reading } = judgeLoad(one);
      const { verdict: read } = (value as { load: { verdict: string } }).load;
      expect(reading.startsWith(`(e) ${read}: `)).toBe(true);
      return { read, pass, said: detail.split(';')[0] };
    };
    expect(verdict(1.05, [1.021, 1.079])).toMatchObject({ read: 'met', pass: true });
    const missed = { read: 'missed', pass: false, said: 'missed: (e) a code asked for' };
    expect(verdict(1.051, [1.022, 1.08])).toEqual(missed);
    // Even when the interval lies wholly on the good side, or the ratio wholly on the wrong one.
    const reach = 'its interval reaches over 0.03';
    const unsure = {
      read: 'not measured',
      pass: false,
      said: `not measured: (e) a code asked for, ${reach}`,
    };
    expect(verdict(0.9, [0.86, 0.92])).toEqual(unsure);
    expect(verdict(0.9, [0.88, 0.94])).toEqual(unsure);
    expect(verdict(1.3, [1.2, 1.4])).toEqual(unsure);
    expect(verdict(Number.NaN, [Number.NaN, Number.NaN])).toEqual(unsure);
    const both = loaded();
    Object.assign(both.value, { enterInterval: [1.0, 1.07] });
    both.flood.strayed += 1;
    expect(judgeLoad(both).detail.split(';')[0]).toBe(
      `not measured: (e) a code entered, ${reach}, (e) the load of the turns`,
    );
    const asleep = { ...loaded(), awake: false };
    const unread = { value: { load: { verdict: 'not measured' } }, pass: false };
    expect(judgeLoad(asleep)).toMatchObject(unread);
    expect(judgeLoad(asleep).detail).toContain('not measured: (e) the cores were not kept awake;');
    // It says what it read all the same.
    expect(judgeLoad(both).detail).toContain('code entered 1.05 (interval 1.000 to 1.070; 21.0 ms');
    expect(judgeLoad(both).detail).toContain('sign-ins in each state at least 3000, 60 groups');
    // Another target missed beside it makes it no surer.
    both.value.authRows = 1;
    expect(judgeLoad(both)).toMatchObject(unread);
  });

  it('says the ratios over the turns without any sending, and gates none of them', () => {
    const one = loaded();
    Object.assign(one.value.idle, { askRatio: 3, enterInterval: [0.5, 9] });
    const { value, pass, detail } = judgeLoad(one);
    expect(pass).toBe(true);
    expect((value as { load: object }).load).toMatchObject({ idle: { askRatio: 3 } });
    expect(detail).toContain(
      'beside the verdict, over the turns in which nothing at all was sent (at least 900 sign-ins): code asked for 3.000 (interval 1.010 to 1.150; over 19.0 ms), code entered 1.090 (interval 0.500 to 9.000; over 18.5 ms)',
    );
    expect(judgeLoad(quietly()).detail).toContain('beside the verdict, over the turns');
  });

  it('of a run without any load asks for ratios of 1, give or take 0.03', () => {
    expect(judgeLoad(quietly())).toMatchObject({ pass: true });
    const off = quietly();
    Object.assign(off.value, { enterRatio: 0.969, enterInterval: [0.945, 0.99] });
    const { pass, detail } = judgeLoad(off);
    expect(pass).toBe(false);
    expect(detail.startsWith('missed: (e) a code entered, not 1 without a load;')).toBe(true);
    const wide = quietly();
    wide.value.askInterval = [0.99, 1.0601];
    expect(judgeLoad(wide).pass).toBe(false);
    expect(judgeLoad(wide).detail.startsWith('not measured: (e) a code asked for,')).toBe(true);
  });

  it('of a short load gates the rate and the rows, and only says the ratios', () => {
    const short = loaded(1);
    Object.assign(short.value, { askRatio: 2, enterRatio: 2, askInterval: [1, 3], signIns: 300 });
    const { pass, detail } = judgeLoad(short, 1);
    expect(pass).toBe(true);
    expect(detail).toContain('(not gated in a trial): code asked for 2 ');
    for (const spoil of [{ perSecond: 199 }, { authRows: 1 }, { expiredLeft: 1_000 }]) {
      const spoiled = loaded(1);
      Object.assign(spoiled.value, spoil);
      expect(judgeLoad(spoiled, 1).pass).toBe(false);
    }
  });

  it('on no part at all is no pass', () => {
    expect(judge({}, context).pass).toBe(false);
  });
});

type Turn = { pair: number; kind: string; load: boolean; from: number; to: number };
describe('the load', () => {
  it('is what the design asks: ten minutes unbroken, a little over 200 a second', () => {
    const all = loadPlan();
    const { long } = all;
    const turns = all.turns as Turn[];
    expect(all).toMatchObject({ whole: true, sites: 100, longSendings: 122_000, longSettle: 30 });
    expect(long.to - long.from).toBe(600);
    type Sending = { due: number; load: boolean; long: boolean; line: number };
    const both = sendingsOf(all) as Sending[];
    const sendings = both.filter(({ load }) => load);
    expect(sendings.length).toBe(all.sendings);
    // In the order they are due, each with a body of its own, all in a stretch with load.
    expect(both.every(({ due }, i) => i === 0 || due > (both[i - 1]?.due ?? 0))).toBe(true);
    expect(sendings.every(({ line }, i) => line === i)).toBe(true);
    /** How many of a list in order are due before that second; halved each time, not all looked at. */
    const dueBefore = (list: Sending[], second: number) => {
      let [low, high] = [0, list.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if ((list[middle]?.due ?? 0) < second * 1000) low = middle + 1;
        else high = middle;
      }
      return low;
    };
    const countIn = (list: Sending[], { from, to }: { from: number; to: number }) =>
      dueBefore(list, to) - dueBefore(list, from);
    const counts = [...turns.filter(({ load }) => load), long].map((one) => countIn(sendings, one));
    expect(counts.reduce((sum, n) => sum + n, 0)).toBe(sendings.length);
    expect(new Set(counts)).toEqual(new Set([305, 122_000]));
    // As many go to the door in a turn without load, with a body there is, and none in an idle one.
    const spare = both.filter(({ load }) => !load);
    const countsOf = (kind: string) =>
      new Set(turns.filter((one) => one.kind === kind).map((one) => countIn(both, one)));
    expect(countsOf('spare')).toEqual(new Set([305]));
    expect(countsOf('idle')).toEqual(new Set([0]));
    expect(spare.length).toBe(sendings.length - 122_000);
    expect(spare.every(({ line }) => line < all.sendings)).toBe(true);
    const unbroken = sendings.flatMap((one, i) =>
      one.long ? [{ ...one, ...senderAt(all, i) }] : [],
    );
    expect(unbroken.length).toBe(122_000);
    expect(new Set(unbroken.map(({ address }) => address)).size).toBe(100_000);
    expect(new Set(unbroken.map(({ site }) => site)).size).toBe(100);
    // No address and no site is over its limit, and nobody passes on trust.
    const senders = sendings.map((_, i) => senderAt(all, i));
    const each = Object.values(share(senders, ({ address }) => address));
    expect(Math.max(...each)).toBeLessThanOrEqual(LOAD_RULE.perAddress.max);
    const at = Object.values(share(senders, ({ site }) => site));
    expect(Math.max(...at)).toBeLessThanOrEqual(LOAD_RULE.perSite.max);
    expect([LOAD_RULE.proofAfter, LOAD_RULE.usedBy]).toEqual([0, 'door']);
    // Nobody signs in twice, so nobody asks for more codes than the sign-in allows.
    for (const theirs of [homeOf, mailOf]) {
      const people = Array.from({ length: all.signIns }, (_, i) => theirs(i));
      expect(new Set(people).size).toBe(all.signIns);
      expect(people.at(-1)).not.toMatch(/\.(25[6-9]|2[6-9]\d|[3-9]\d\d)(\.|$)/);
    }
  });

  it('takes turns beside it, each pair with one of both, in an order without a beat', () => {
    const { turns, long, warm, seconds, gap, pairs } = loadPlan() as unknown as Record<
      string,
      number
    > & { turns: Turn[]; long: { from: number; to: number } };
    expect(turns.every(({ from, to }) => to - from === 1.5)).toBe(true);
    // 25 minutes with load and 25 without, and 7.5 with nothing at all.
    const minutesOf = (kind: string) =>
      (turns.filter((one) => one.kind === kind).length * 1.5) / 60;
    expect(['load', 'spare', 'idle'].map(minutesOf)).toEqual([25, 25, 7.5]);
    expect(turns.every(({ kind, load }) => load === (kind === 'load'))).toBe(true);
    // One after the other, with the unbroken load in the middle.
    const half = turns.findIndex(({ pair }) => pair === (pairs ?? 0) / 2);
    const steps = turns.flatMap(({ from }, i) => (i === 0 ? [] : [from - (turns[i - 1]?.to ?? 0)]));
    expect(steps.every((step, i) => (i + 1 === half ? step > 600 : step === 0))).toBe(true);
    expect(turns[0]?.from).toBe(warm);
    expect((turns[half - 1]?.to ?? 0) + (gap ?? 0)).toBe(long.from);
    expect(turns[half]?.from).toBe(long.to + (gap ?? 0));
    expect(turns.at(-1)?.to).toBe(seconds);
    const kinds = Array.from({ length: pairs ?? 0 }, () => [] as string[]);
    for (const { pair, kind } of turns) kinds[pair]?.push(kind);
    expect(kinds.length).toBe(1_000);
    const orders = share(kinds, (one) => one.join(' '));
    // Each order of two and of three comes, none of them much more often than another.
    expect(Object.keys(orders).length).toBe(2 + 6);
    for (const [order, n] of Object.entries(orders)) {
      const even = order.includes('idle') ? 50 : 350;
      expect(Math.abs(n - even), order).toBeLessThan(even / 2);
    }
    // In each group of the interval as many idle turns, not always at the same places.
    const idle = kinds.map((one) => one.includes('idle'));
    const places = Array.from({ length: 100 }, (_, g) =>
      idle.slice(g * 10, g * 10 + 10).flatMap((one, i) => (one ? [i] : [])),
    );
    expect(places.every((one) => one.length === 3)).toBe(true);
    expect(new Set(places.map(String)).size).toBeGreaterThan(30);
    // The same at every start.
    expect(loadPlan().turns).toEqual(turns);
  });

  it('shrinks with its minutes', () => {
    const lengths = (minutes: number) => {
      const { turns, long } = loadPlan(minutes);
      return [turns.length * 1.5, long.to - long.from];
    };
    expect(lengths(1)).toEqual([345, 60]);
    expect(lengths(4)).toEqual([1_380, 240]);
    expect(loadPlan(1)).toMatchObject({ whole: false, longSettle: 6, longSendings: 12_200 });
  });
});

describe('what the sign-ins say', () => {
  const all = loadPlan(2);
  const turns = all.turns as Turn[];
  /** 24 sign-ins a second, as slow as `msOf` says of its turn; between the turns 9,999 ms. */
  const signedIn = (msOf: (turn: Turn, n: number) => number) => {
    let n = 0;
    return Array.from({ length: all.signIns }, (_, i) => {
      const at = i / all.signInsPerSecond;
      const turn = turns.find(({ from, to }) => at >= from && at < to);
      if (!turn || at < turn.from + 0.25) return { at, ask: 9_999, enter: 9_999 };
      n += 1;
      return { at, ask: msOf(turn, n), enter: 20 };
    });
  };

  it('compares the turns, leaves out only the first 0.25 seconds of each, and rounds nothing', () => {
    const { value, also } = signInTimes(
      all,
      signedIn(({ kind }) => ({ load: 10.4, spare: 10, idle: 8 })[kind] ?? 0),
    );
    expect(value).toEqual({
      signIns: 200 * 30,
      askMs: { quiet: 10, load: 10.4 },
      enterMs: { quiet: 20, load: 20 },
      askRatio: 1.04,
      askInterval: [1.04, 1.04],
      enterRatio: 1,
      enterInterval: [1, 1],
      quietRatio: 1,
      // Of the same load, over the turns in which nothing was sent.
      idle: {
        signIns: 60 * 30,
        askMs: 8,
        enterMs: 20,
        askRatio: 1.3,
        askInterval: [1.3, 1.3],
        enterRatio: 1,
        enterInterval: [1, 1],
      },
    });
    expect(also).toMatchObject({ groups: 20, middle: { ask: 1.04, enter: 1 } });
    // The unbroken load is said, and moves no ratio.
    expect(also.long).toEqual({ ask: 999.9, enter: 499.95 });
    const slower = signedIn(({ pair }) => (pair >= 100 ? 15 : 10));
    expect(signInTimes(all, slower).value).toMatchObject({ quietRatio: 1.5, askRatio: 1 });
  });

  it('sees every tenth sign-in that is slower under the load', () => {
    // From 10 to 12 ms, even; a tenth of those under load 2 ms later.
    const random = randomOf(1);
    const plain = signedIn(() => 10 + 2 * random());
    const slowed = signedIn(({ load }, n) => 10 + 2 * random() + (load && n % 10 === 0 ? 2 : 0));
    const [before, after] = [plain, slowed].map((list) => signInTimes(all, list).value);
    expect(before?.askRatio).toBeCloseTo(1, 1);
    expect(before?.askInterval[1]).toBeLessThan(1.02);
    expect(after?.askRatio).toBeGreaterThan(1.07);
    expect(after?.askInterval[0]).toBeGreaterThan(1.05);
    // The other request was not touched.
    expect(after?.enterRatio).toBe(1);
  });

  it('is surer with more groups that agree, less sure when they do not, the same each time', () => {
    const state = (msOf: (group: number, i: number) => number, groups: number) =>
      Array.from({ length: groups * 20 }, (_, i) => ({
        group: Math.floor(i / 20),
        ms: msOf(Math.floor(i / 20), i),
      }));
    const even = state((_, i) => 10 + (i % 20) / 10, 40);
    expect(intervalOf(even, even, 40)).toEqual([1, 1]);
    // A tenth of the groups is slow in one state only: drawn never, once or more.
    const spells = state((group, i) => (group % 10 === 0 ? 20 : 10 + (i % 20) / 10), 40);
    const [from = 0, to = 0] = intervalOf(spells, even, 40);
    expect(from).toBeLessThan(1.1);
    expect(to).toBeGreaterThan(1.6);
    expect(intervalOf(spells, even, 40)).toEqual([from, to]);
    // Slow in both states at once, as when the machine is: no matter.
    expect(intervalOf(spells, spells, 40)).toEqual([1, 1]);
  });

  it('draws whole groups, as a plain reckoning does', () => {
    const list = [5, 1, 4, 2, 3, 9].map((ms, i) => ({ ms, group: i % 2 }));
    // One group alone is drawn whole each time.
    const one = list.map(({ ms }) => ({ ms, group: 0 }));
    expect(
      intervalOf(
        one,
        one.map(({ ms }) => ({ ms: ms * 2, group: 0 })),
        1,
      ),
    ).toEqual([0.5, 0.5]);
    // Of two groups: only the first (5), only the second (9), or both (9).
    const flat = [0, 1].map((group) => ({ ms: 1, group }));
    expect(intervalOf(list, flat, 2)).toEqual([5, 9]);
  });

  it('takes the nearest rank, and nothing for nobody', () => {
    expect(p95(Array.from({ length: 100 }, (_, i) => 100.5 - i))).toBe(95.5);
    expect(p95([])).toBeNaN();
  });

  it('keeps the processes apart where there are cores for it', () => {
    expect(coresFor(2)).toBeNull();
    expect(coresFor(3)).toEqual({ api: '0-1', people: '1', door: '2' });
    expect(coresFor(4)).toEqual({ api: '0-1', people: '1', door: '3' });
    expect(coresFor(8)).toEqual({ api: '0-1', people: '1', door: '3-7' });
  });
});

describe('the plan', () => {
  it('is the same for the same seed and another one for another seed', () => {
    expect(planOf()).toEqual(plan);
    expect(planOf({ seed: 1 })).not.toEqual(plan);
    expect(share(planOf({ seed: 1 }).programs, (b) => b.kind)).toEqual(
      share(plan.programs, (b) => b.kind),
    );
  });

  it('has 200 people, 20 without script, 180 with an address of their own', () => {
    const { people } = plan;
    expect(people).toHaveLength(200);
    expect(share(people, (p) => p.script)).toEqual({ true: 180, false: 20 });
    expect(share(people, (p) => p.office)).toEqual({ null: 180, 0: 10, 1: 10 });
    for (const office of [0, 1]) {
      const inside = people.filter((p) => p.office === office);
      expect(inside.filter((p) => !p.script)).toHaveLength(1);
      expect(new Set(inside.map((p) => p.address)).size).toBe(1);
    }
    expect(new Set(people.map((p) => p.address)).size).toBe(182);
    for (const script of [true, false]) {
      const kinds = new Set(people.filter((p) => p.script === script).map((p) => p.kind));
      for (const kind of ['simple', 'old', 'repeat', 'double', 'correction']) {
        expect(kinds).toContain(kind);
      }
    }
    const hasty = people.filter((p) => p.kind === 'hasty');
    expect(hasty).toHaveLength(6);
    for (const p of hasty) expect([p.script, (p.presses[0] ?? 0) < 2_000]).toEqual([false, true]);
  });

  it('has 10,000 straight to the address, every way alike', () => {
    expect(plan.straight).toHaveLength(10_000);
    const counts = share(plan.straight, (a) => a.kind);
    expect(Object.keys(counts).toSorted()).toEqual(STRAIGHT.toSorted());
    for (const n of Object.values(counts)) expect([909, 910]).toContain(n);
  });

  it('has 10,000 by programs from 50 addresses: a quarter, a quarter and the rest', () => {
    expect(plan.programs).toHaveLength(10_000);
    expect(share(plan.programs, (b) => b.kind)).toEqual({
      reuse: 2500,
      garbage: 2500,
      again: 5000,
    });
    const each = Object.values(share(plan.programs, (b) => b.address));
    expect(each).toEqual(Array(50).fill(200));
    // The challenge is only asked of a ticket that was fetched.
    expect(share(plan.programs, (b) => `${b.kind} ${b.from}`)).toEqual({
      'reuse fetched': 1250,
      'reuse confirm': 1250,
      'garbage fetched': 2500,
      'again fetched': 2500,
      'again confirm': 2500,
    });
    for (const b of plan.programs) expect(b.wait).toBeGreaterThan(2_000);
  });

  it('has 1,000 by browsers from 25 addresses and 500 by the program that solves', () => {
    expect(plan.browsers.map((c) => c.count)).toEqual(Array(25).fill(40));
    expect(plan.solver.map((s) => s.count)).toEqual(Array(10).fill(50));
  });

  it('puts an office behind the address of a robot, late, and nobody else', () => {
    const robots = new Set(plan.programs.map((b) => b.address));
    expect(plan.office).toHaveLength(10);
    expect(plan.office.filter((o) => !o.script)).toHaveLength(1);
    for (const o of plan.office) {
      expect(robots).toContain(o.address);
      expect(o.at).toBeGreaterThanOrEqual(HOUR / 2);
    }
    const rest = [plan.people, plan.straight, plan.browsers, plan.solver].flat();
    for (const { address } of rest) expect(robots).not.toContain(address);
  });

  it('lies within the hour and shrinks with --sendings, 200 of (b) to an address', () => {
    for (const { at } of [plan.people, plan.office, plan.straight, plan.programs].flat()) {
      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(HOUR);
    }
    const small = planOf({ sendings: 500 });
    expect(small.people).toHaveLength(200);
    expect([small.straight.length, small.programs.length]).toEqual([500, 500]);
    expect(new Set(small.programs.map((b) => b.address)).size).toBe(2);
    expect(share(small.browsers, (c) => c.count)).toEqual({ 50: 1 });
  });

  it('has the same people without robots, and no office without the robot at its address', () => {
    const alone = planOf({ parts: '' });
    expect(alone.people).toEqual(plan.people);
    const { office, straight, programs, browsers, solver } = alone;
    expect([office, straight, programs, browsers, solver].flat()).toEqual([]);
    expect(planOf({ parts: 'c' }).browsers).toEqual(plan.browsers);
    expect(planOf({ parts: 'b' }).office).toHaveLength(10);
  });
});

describe('a sending straight to the address', () => {
  const site: SiteRef = newSite();
  const { deps } = newStand();
  const rule = newRule();
  const hour = {
    deps,
    site,
    rule,
    otherSite: { ...site, siteId: newSite().siteId },
    otherTenant: { ...site, tenantId: newSite().tenantId },
    place: newPlace(),
  } as Omit<Hour, 'clock' | 'endpoint'> as Hour;
  const ask = (request: Request) => openDoor(request, site, rule, deps as DoorDeps);

  it.each(STRAIGHT)(
    '%s: held in every form, let in with the wrong part put right',
    async (kind) => {
      for (const variant of [0, 1, 2]) {
        for (const withPlace of [true, false]) {
          const address = `10.${variant}.${Number(withPlace)}.${STRAIGHT.indexOf(kind)}`;
          const one = { id: 'a1', at: 0, kind, address, withPlace, variant };
          expect((await ask(straightRequest(hour, one))).ok).toBe(false);
          expect(await ask(straightRequest(hour, one, true))).toMatchObject({
            ok: true,
            body: { who: ['a1'], message: [wordsOf('a1')] },
            suspect: false,
          });
        }
      }
    },
  );
});

describe('a crash behind the door', () => {
  it.each([
    ['at once', 1_000, ['crash', 'repeat', 'through']],
    [
      'after the sum it asks for',
      0,
      ['proof_needed', 'crash', 'proof_needed', 'repeat', 'proof_needed', 'through'],
    ],
  ])(
    'ends the first sending let through, %s; the next press gets through',
    async (_, proofAfter, all) => {
      // The real clock: altcha reads the end of a sum from no other.
      const { deps } = newStand({ now: Date.now });
      const site = newSite();
      const rule = newRule({ usedBy: 'door', proofAfter, addressTrust: undefined });
      const seen: string[] = [];
      const crash = crashOnce(async (request) => {
        const result = await openDoor(request, site, rule, deps);
        seen.push(result.ok ? 'crash' : result.code);
        return result;
      });
      const client = doorClient({
        action: '/_s/form',
        door: rule.name,
        place: newPlace(),
        wait: async () => {},
        fetch: async (input, init) => {
          const request = new Request(new URL(String(input), `https://${site.host}/contact`), init);
          const early = { ...deps, now: () => Date.now() - 5_000 };
          if (request.method === 'GET') return ticketAnswer(request, site, early);
          request.headers.set('origin', `https://${site.host}`);
          request.headers.set('x-forwarded-for', '203.0.113.9');
          const broken = await crash(request);
          if (broken) return broken;
          const result = await openDoor(request, site, rule, deps);
          const repeat = !result.ok && 'repeat' in result && result.repeat;
          seen.push(result.ok ? 'through' : repeat ? 'repeat' : result.code);
          return result.ok ? Response.json({ sent: true }) : doorRefusal(result);
        },
      });
      const press = () =>
        client.send(new URLSearchParams({ message: 'the same words', _more: '' }));
      await expect(press()).rejects.toThrow(TypeError);
      expect(await press()).toMatchObject({ state: 'answered', response: { ok: true } });
      expect(seen).toEqual(all);
    },
  );
});

describe('a short sum', () => {
  it('has the ticket, the parameters and the end of the door’s own, and opens that ticket alone', async () => {
    const site = newSite();
    // altcha reads the clock of the machine.
    const { deps } = newStand({ now: Date.now });
    const rule = newRule({ usedBy: 'door', proofAfter: 0 });
    const sent = (ticket: string, proof?: string) =>
      openDoor(sending(site, { ticket, proof }), site, rule, deps);
    const [ticket, other] = [0, 1].map(() => ticketOf(site, rule, deps, 5_000)) as [string, string];
    const refused = async () => {
      const result = await sent(ticket);
      if (result.ok) throw new Error('let through without a sum');
      return doorRefusal(result);
    };
    const first = await refused();
    const own = await first.clone().json();
    const short = await withShortSum(first, env);
    expect([short.status, short.headers.get('x-door')]).toEqual([429, 'proof_needed']);
    const answer = await short.json();
    const fixed = ({ algorithm, cost, data, expiresAt, keyLength }: Record<string, unknown>) => ({
      ...{ algorithm, cost, data, expiresAt, keyLength },
    });
    expect(fixed(answer.challenge.parameters)).toEqual(fixed(own.challenge.parameters));
    const proof = await proofOf(answer.challenge);
    const { solution } = JSON.parse(Buffer.from(proof, 'base64').toString());
    expect(solution.counter).toBe(3);
    expect(await sent(other, proof)).toMatchObject({ ok: false, code: 'proof_needed' });
    expect(await sent(ticket, proof)).toMatchObject({ ok: true });
  });

  it('leaves every other answer as it is', async () => {
    const answer = Response.json({ sent: true });
    expect(await withShortSum(answer, env)).toBe(answer);
  });
});

describe('what the stored rows say', () => {
  const row = (who: string, over = {}) => ({ who, words: wordsOf(who), suspect: false, ...over });
  const all = plan.people.map((p) => row(p.id, { words: lastWords(p) }));
  const [first, second] = plan.people.filter((p) => p.kind === 'correction');

  it('nothing is wrong when everybody has their last words stored once', () => {
    expect(countStored(plan, all)).toMatchObject({
      people: { count: 200, refused: 0, suspect: 0, twice: 0, plainSuspect: 0 },
      office: { count: 10, refused: 10 },
      straight: { stored: 0 },
      programs: { stored: 0, suspect: 0 },
    });
  });

  it('refused is who has nothing stored, or only words corrected since', () => {
    const { id = '' } = first ?? {};
    const others = all.filter((r) => r.who !== id && r.who !== second?.id);
    const { people } = countStored(plan, [...others, row(id)]);
    expect(people).toMatchObject({ refused: 2, twice: 0 });
  });

  it('the first words beside the corrected ones are no repeat; the same twice are', () => {
    const { id = '' } = first ?? {};
    expect(countStored(plan, [...all, row(id)]).people.twice).toBe(0);
    expect(countStored(plan, [...all, row(id), row(id)]).people.twice).toBe(1);
  });

  it('of the suspect people counts those without script apart', () => {
    const suspectOf = (script: boolean) =>
      plan.people.filter((p) => p.script === script).slice(0, 3);
    const rows = [...suspectOf(true), ...suspectOf(false).slice(1)].map((p) =>
      row(p.id, { suspect: true }),
    );
    expect(countStored(plan, rows).people).toMatchObject({ suspect: 5, plainSuspect: 2 });
  });

  it('counts the groups apart, and of (b) the suspect ones apart', () => {
    const suspect = { suspect: true };
    const rows = [row('a1', suspect), row('b1'), row('b2', suspect), row('b3', suspect)];
    const counted = countStored(plan, [
      ...rows,
      row('c0-1'),
      row('s0-1'),
      row('o1', suspect),
      row('p1', suspect),
    ]);
    expect(counted).toMatchObject({
      people: { suspect: 1 },
      office: { suspect: 1, refused: 9 },
      straight: { stored: 1 },
      programs: { stored: 1, suspect: 2 },
      browsers: { stored: 1 },
      solver: { stored: 1 },
    });
  });
});

describe('the simulated clock', () => {
  it('begins now, or at the next midnight UTC from 22:55 on', () => {
    const noon = Date.UTC(2026, 11, 23, 12);
    expect(hourFrom(noon)).toBe(noon);
    const last = Date.UTC(2026, 11, 23, 22, 55);
    expect(hourFrom(last)).toBe(last);
    expect(hourFrom(last + 1)).toBe(Date.UTC(2026, 11, 24));
  });

  it('plays an hour in order, and nothing under way takes longer than the lag', async () => {
    const start = Date.now();
    const clock = newClock({ start, lag: 10_000 });
    const seen: [string, number][] = [];
    const see = (what: string) => seen.push([what, Math.round((clock.now() - start) / 1000)]);
    await clock.play([
      { at: HOUR - 1_000, run: async () => void see('last') },
      { at: 5_000, run: async () => void see('second') },
      {
        at: 1_000,
        run: async () => {
          see('first');
          // Slow in real time: the clock stands still before the last one.
          await clock.during(() => new Promise((go) => setTimeout(go, 50)));
          see('answered');
          await clock.wait(60_000);
          see('waited');
        },
      },
    ]);
    expect(seen).toEqual([
      ['first', 1],
      ['second', 5],
      ['answered', 5],
      ['waited', 65],
      ['last', 3_599],
    ]);
  });

  it('is never behind the real one, and ends with the first failure', async () => {
    let real = 1_000;
    const clock = newClock({ start: 0, real: () => real });
    expect(clock.now()).toBe(1_000);
    real = 5_000;
    expect(clock.now()).toBe(5_000);
    const failing = { at: 0, run: () => Promise.reject(new Error('the door threw')) };
    const waiting = { at: 0, run: () => clock.wait(HOUR) };
    await expect(clock.play([failing, waiting])).rejects.toThrow('the door threw');
  });
});

describe('the command', () => {
  let root = '';
  const printed: string[] = [];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'kws9-'));
    for (const folder of ['docs', 'autobuild']) mkdirSync(join(root, folder));
    // The commands of a run start in the root and read its test environment.
    for (const name of ['tools', '.env.test']) symlinkSync(join(repoRoot, name), join(root, name));
    printed.length = 0;
  });
  afterEach(() => {
    stand.child = null;
    rmSync(root, { recursive: true });
    vi.restoreAllMocks();
  });
  const run = (...argv: string[]) => {
    const log = (line: string) => printed.push(line);
    const env = { KWS_STEP: 'TWS18S08' };
    const only = ['--only', 'KWS9', ...argv];
    return runSites({ argv: only, root, env, date: '2026-12-23', log, fail: log });
  };
  const childSays = (of: ReturnType<typeof planOf>, spoil = 0, load = loaded()) => {
    const said = result(of);
    said.stored.straight.stored = spoil;
    stand.child = [
      `KWS9_HOUR ${JSON.stringify(said)}`,
      `KWS9_DOUBLE ${JSON.stringify(doubles())}`,
      `KWS9_LOAD ${JSON.stringify(load)}`,
      '',
    ].join('\n');
  };
  const log = () => readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');
  const nothingRecorded = () => {
    expect(readKpi(root)).toEqual({});
    expect(existsSync(join(root, 'docs', 'KPI_LOG.md'))).toBe(false);
  };

  it('writes the reading and one row; --gate ends with 1 on a miss', async () => {
    const { value, reading } = judge(
      { hour: result(), double: doubles(), load: loaded() },
      context,
    );
    childSays(plan);
    expect(await run('--gate')).toBe(0);
    expect(readKpi(root).KWS9).toMatchObject({ value, pass: true, target: kpi.target });
    expect(log().trimEnd().split('\n').at(-1)).toContain(
      `| 2026-12-23 | TWS18S08 | KWS9 | ${reading} | target met; `,
    );
    childSays(plan, 1);
    expect(await run('--gate')).toBe(1);
    expect(log()).toContain('| target missed; missed: (a);');
    expect(await run()).toBe(0);
  });

  it('a trial answers reading null and writes nothing, met or missed', async () => {
    const small = planOf({ sendings: 500 });
    childSays(small);
    const answered = await measure({ argv: ['--sendings', '500'] });
    expect(answered).toMatchObject({ pass: true, reading: null });
    expect(await run('--gate', '--sendings', '500')).toBe(0);
    childSays(small, 1);
    expect(await run('--sendings', '500')).toBe(1);
    childSays(plan);
    expect(await run('--address-trust', '20')).toBe(0);
    expect(printed.at(-1)).toContain('a trial, nothing recorded: passed');
    nothingRecorded();
  });

  it('a good trial of one minute ends with 0 and records nothing, one under its rate with 1', async () => {
    childSays(plan, 0, loaded(1));
    expect(await run('--gate', '--parts', 'e', '--load-minutes', '1')).toBe(0);
    expect(printed.at(-1)).toContain('a trial, nothing recorded: passed; (e) 12000 sendings');
    // Only the part asked for: what the child of the hour would say is not looked at.
    expect(printed.at(-1)).not.toContain('(a)');
    const slow = loaded(1);
    slow.value.perSecond = 187.25;
    childSays(plan, 0, slow);
    expect(await run('--parts', 'e', '--load-minutes', '1')).toBe(1);
    expect(printed.at(-1)).toContain('missed: (e) the rate, 187.3 a second');
    nothingRecorded();
  });

  it('a run that is not sure enough is recorded as not measured, no pass; as a trial it is not', async () => {
    const wide = loaded();
    wide.value.enterInterval = [1.01, 1.0801];
    childSays(plan, 0, wide);
    expect(await run('--parts', 'e')).toBe(1);
    const why = 'not measured: (e) a code entered, its interval reaches over 0.03;';
    expect(printed.at(-1)).toContain(`a trial, nothing recorded: missed; ${why}`);
    expect(printed.at(-1)).toContain('code entered 1.05 (interval 1.010 to 1.080;');
    nothingRecorded();
    // It takes the place of a reading that was a pass.
    childSays(plan);
    expect(await run('--gate')).toBe(0);
    childSays(plan, 0, wide);
    expect(await run('--gate')).toBe(1);
    expect(readKpi(root).KWS9).toMatchObject({
      pass: false,
      value: { load: { verdict: 'not measured', enterInterval: [1.01, 1.0801] } },
      detail: expect.stringMatching(/^not measured: /),
    });
    const row = log().trimEnd().split('\n').at(-1);
    expect(row).toContain('(e) not measured: sign-in under load over without');
    expect(row).toContain(`| target missed; ${why}`);
  });

  it('a run that broke throws its reason, records nothing and ends with 1', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const signals = process.listenerCount('SIGTERM');
    const reason = 'measurement broke: psql failed: no server';
    await expect(measure({ argv: ['--sendings', '500'] })).rejects.toThrow(reason);
    // The drop at the end was tried as well, and did not hide the reason.
    expect(error).toHaveBeenCalledWith(expect.stringContaining('not dropped'));
    expect(process.listenerCount('SIGTERM')).toBe(signals);
    for (const argv of [['--gate'], ['--gate', '--sendings', '500'], []]) {
      expect(await run(...argv)).toBe(1);
      expect(printed.at(-1)).toBe(`KWS9: no reading, nothing recorded: ${reason}`);
    }
    nothingRecorded();
  });

  it('a wrong argument throws and writes nothing', async () => {
    await expect(measure({ argv: ['--sendings', 'many'] })).rejects.toThrow('--sendings takes');
    expect(await run('--sendings', 'many')).toBe(1);
    nothingRecorded();
  });

  it('takes the arguments of a trial; without them it is the measurement', () => {
    const whole = {
      parts: 'abcde',
      loadMinutes: 10,
      sendings: 10_000,
      quiet: false,
      limits: KWS9_RULE,
      small: false,
    };
    expect(parseArgs(['--only', 'KWS9', '--gate'])).toEqual(whole);
    expect(parseArgs(['--sendings', '500', '--address-trust', '20'])).toEqual({
      ...whole,
      sendings: 500,
      limits: { ...KWS9_RULE, addressTrust: 20 },
      small: true,
    });
    expect(parseArgs(['--parts', 'de', '--load-minutes', '1'])).toEqual({
      ...whole,
      parts: 'de',
      loadMinutes: 1,
      small: true,
    });
    expect(parseArgs(['--parts', 'e', '--quiet'])).toMatchObject({ quiet: true, small: true });
    // Asked for at its full size, it is a trial all the same.
    expect(parseArgs(['--load-minutes', '10']).small).toBe(true);
    expect(parseArgs(['--parts', 'p', '--rule', 'form'])).toEqual({
      ...whole,
      parts: 'p',
      limits: FORM_RULE,
      small: true,
    });
    const wrong: [string[], string][] = [
      [['--address-trust', '21'], 'from 0 to 20'],
      [['--load-minutes', '11'], 'from 1 to 10'],
      [['--load-minutes'], 'from 1 to 10'],
      [['--parts', 'af'], '--parts takes'],
      [['--parts'], '--parts takes'],
      [['--rule', 'none'], '--rule takes'],
    ];
    for (const [argv, why] of wrong) expect(() => parseArgs(argv)).toThrow(why);
    // Word for word that of TWS8 (Q45.811).
    expect(FORM_RULE).toEqual({
      perAddress: { window: 3600, max: 10 },
      perSite: { window: 3600, max: 2000 },
      proofAfter: 30,
    });
    expect(KWS9_RULE).toEqual({
      perAddress: { window: 3600, max: 20 },
      perSite: { window: 3600, max: 2000 },
      proofAfter: 400,
      addressTrust: 2,
    });
  });

  it('points the child at its own database only', () => {
    const env = childEnv({
      OTHER_DATABASE_URL: 'postgres://prod/x',
      CLIENT_IP_HEADER: 'x-real-ip',
    });
    const urls = Object.entries(env).filter(([name]) => name.includes('DATABASE_URL'));
    expect(urls.length).toBeGreaterThan(5);
    for (const [, url] of urls) expect(new URL(String(url)).pathname).toBe(`/${DATABASE}`);
    expect(env).not.toHaveProperty('CLIENT_IP_HEADER');
    expect(env).not.toHaveProperty('TENANT_TX_LIMIT_MS');
  });
});
