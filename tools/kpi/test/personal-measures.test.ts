// The verdicts of the measures of the personal layer (tools/kpi/personal/): at, above and below each
// target, and that a measure which saw nothing, or too little, is no reading. No worker, no
// database and no process is started here; the measures themselves run with
// `node tools/kpi/personal.mjs`.
import { describe, expect, it } from 'vitest';
import { DELAY_P95_MAX_MS, FAIR_P95_MAX_MS, p95 } from '../jobs.mjs';
import { kup4Reading, STATEMENTS_BEFORE } from '../personal/kup4.mjs';
import { kup5Reading } from '../personal/kup5.mjs';
import {
  GONE,
  kup7Reading,
  plainState,
  USERS as SWEPT,
  USER_MAX_MS,
  WANTED,
} from '../personal/kup7.mjs';
import { BROWSER_CASES, kup8Reading, WAYS } from '../personal/kup8.mjs';
import {
  FULL_CALLS,
  kup10Reading,
  LEAST_HIDDEN,
  P95_MAX_MS,
  PAGES,
  ROUND_COUNT,
} from '../personal/kup10.mjs';
import {
  FULL,
  kup13Reading,
  PLACES,
  scaled,
  TENANTS,
  USERS as USERS_EACH,
} from '../personal/kup13.mjs';
import { quietReading } from '../personal/quiet.mjs';

const steady = (n: number, ms: number) => Array.from({ length: n }, () => ms);
const { config, me } = STATEMENTS_BEFORE;

/** What the first half of KUP4 is judged by. */
const cost = () => ({
  ms: {
    config: { off: steady(300, 10), on: steady(300, 12) },
    me: { off: steady(300, 8), on: steady(300, 8) },
  },
  layer: { off: 0, on: 300, bare: 300 },
  statements: {
    configOff: steady(5, config),
    meOff: steady(5, me),
    configOn: steady(5, config + 12),
    meOn: [...steady(20, me), me + 1, ...steady(60, me), me + 1],
    meOnMs: 11_000,
  },
});

describe('KUP4, the cost at the start', () => {
  it('measure KUP4: passes up to 3 ms more at p95 and misses above', () => {
    expect(kup4Reading(cost())).toMatchObject({ value: 2, pass: true });
    const at = cost();
    at.ms.config.on = steady(300, 13);
    expect(kup4Reading(at)).toMatchObject({ value: 3, pass: true });
    at.ms.config.on = steady(300, 13.1);
    expect(kup4Reading(at)).toMatchObject({ value: 3.1, pass: false });
    // The p95 decides: 15 slow calls of 300 are not in it, 16 are.
    at.ms.config.on = [...steady(285, 10), ...steady(15, 90)];
    expect(kup4Reading(at).pass).toBe(true);
    at.ms.config.on = [...steady(284, 10), ...steady(16, 90)];
    expect(kup4Reading(at).pass).toBe(false);
  });

  it('measure KUP4: one statement more or fewer with the features off is a miss', () => {
    for (const kind of ['configOff', 'meOff'] as const) {
      for (const by of [1, -1]) {
        const other = cost();
        other.statements[kind][3] = (other.statements[kind][3] as number) + by;
        expect(kup4Reading(other).pass, `${kind} ${by}`).toBe(false);
      }
    }
  });

  it('measure KUP4: me.get may read the stop once in 5 s and nothing else', () => {
    const three = cost();
    three.statements.meOn[40] = me + 1;
    expect(kup4Reading(three).pass).toBe(true);
    three.statements.meOn[41] = me + 1;
    expect(kup4Reading(three).pass).toBe(false);
    const two = cost();
    two.statements.meOn[20] = me + 2;
    expect(kup4Reading(two).pass).toBe(false);
  });

  it('measure KUP4: too few calls, no layer in the answer or a blind counter is no reading', () => {
    const few = cost();
    few.ms.me.on = steady(299, 8);
    expect(() => kup4Reading(few)).toThrow('299 calls');
    for (const layer of [
      { off: 0, on: 0, bare: 0 },
      { off: 0, on: 299, bare: 299 },
      { off: 0, on: 300, bare: 299 },
      { off: 1, on: 300, bare: 300 },
    ]) {
      expect(() => kup4Reading({ ...cost(), layer })).toThrow('without a layer');
    }
    const blind = cost();
    blind.statements.meOn = steady(80, me);
    expect(() => kup4Reading(blind)).toThrow('did not see');
    const short = cost();
    short.statements.configOff = [];
    expect(() => kup4Reading(short)).toThrow('too few calls');
  });
});

describe('KUP4, the cost of the largest layer', () => {
  const all = { targets: 44, bytes: 65_406 };
  const largest = (over: object = {}) => ({
    ms: { off: steady(300, 30), on: steady(300, 38) },
    stored: all,
    told: all,
    pages: { off: 64, on: 64 },
    layerOff: 0,
    ...over,
  });
  const reading = (over: object = {}) => kup4Reading({ ...cost(), largest: largest(over) });
  const slower = (by: number) => ({ ms: { off: steady(300, 30), on: steady(300, 30 + by) } });

  it('KUP4 largest 1: 15 ms more at p95 than the same app without the features passes', () => {
    expect(reading()).toMatchObject({ value: { withoutLayer: 2, largestLayer: 8 }, pass: true });
    const at = reading(slower(15));
    expect(at).toMatchObject({ value: { withoutLayer: 2, largestLayer: 15 }, pass: true });
    expect(at.detail).toContain('44 targets and 65406 bytes');
  });

  it('KUP4 largest 2: just above misses, and the p95 decides', () => {
    expect(reading(slower(15.1))).toMatchObject({ value: { largestLayer: 15.1 }, pass: false });
    const on = (slow: number) => [...steady(300 - slow, 30), ...steady(slow, 90)];
    expect(reading({ ms: { off: steady(300, 30), on: on(15) } }).pass).toBe(true);
    expect(reading({ ms: { off: steady(300, 30), on: on(16) } }).pass).toBe(false);
  });

  it('KUP4 largest 3: stored rows below 60 kB and below 200 targets are not the largest', () => {
    const stored = (targets: number, bytes: number) => {
      const size = { targets, bytes };
      return () => reading({ stored: size, told: size });
    };
    expect(stored(199, 61_439)).toThrow('199 targets and 61439 bytes');
    expect(stored(199, 61_440)().pass).toBe(true);
    expect(stored(200, 20_000)().pass).toBe(true);
  });

  it('KUP4 largest 4: an answer without the layer, with less of it, or of another app is no reading', () => {
    for (const told of [
      { targets: 0, bytes: 0 },
      { ...all, targets: 43 },
      // As many targets, but ids of them were cut: they were not in the app.
      { ...all, bytes: all.bytes - 1 },
    ]) {
      expect(() => reading({ told })).toThrow(`told ${told.targets} of 44 targets`);
    }
    expect(() => reading({ pages: { off: 24, on: 64 } })).toThrow('another app: 24 pages for 64');
    expect(() => reading({ layerOff: 1 })).toThrow('1 answers with a layer');
  });

  it('KUP4 largest 5: too few rounds of either side are no reading', () => {
    for (const side of ['off', 'on']) {
      const ms = { ...largest().ms, [side]: steady(299, 30) };
      expect(() => reading({ ms }), side).toThrow('299 calls');
    }
  });

  it('KUP4 largest 6: the first half still decides, and still refuses what is no reading', () => {
    const slow = cost();
    slow.ms.config.on = steady(300, 13.1);
    expect(kup4Reading({ ...slow, largest: largest() })).toMatchObject({
      ...{ value: { withoutLayer: 3.1, largestLayer: 8 }, pass: false },
    });
    const more = cost();
    more.statements.configOff[0] = config + 1;
    expect(kup4Reading({ ...more, largest: largest() }).pass).toBe(false);
    const none = { ...cost(), layer: { off: 0, on: 0, bare: 0 } };
    expect(() => kup4Reading({ ...none, largest: largest() })).toThrow('without a layer');
  });
});

describe('KUP5, drawing the largest page and menu', () => {
  const drawn = (over: object = {}) => ({
    ms: steady(300, 6),
    base: { blocks: 2_000, items: 200 },
    least: { blocks: 1_911, items: 190 },
    lists: { all: 277, changed: 277 },
    asExpected: true,
    bytes: 152_370,
    mayStore: 65_536,
    ...over,
  });
  const reading = (over: object = {}) => kup5Reading(drawn(over));

  it('KUP5 1: 10 ms at p95 passes', () => {
    expect(reading({ ms: steady(300, 10) })).toMatchObject({ value: 10, pass: true });
    expect(reading({ ms: [...steady(285, 6), ...steady(15, 40)] }).pass).toBe(true);
    expect(reading().detail).toContain('1911 of them in the result');
  });

  it('KUP5 2: just above misses, whatever the rounded number says', () => {
    expect(reading({ ms: steady(300, 10.001) }).pass).toBe(false);
    expect(reading({ ms: [...steady(284, 6), ...steady(16, 40)] }).pass).toBe(false);
  });

  it('KUP5 3: too few rounds are no reading', () => {
    expect(() => reading({ ms: steady(299, 1) })).toThrow('299 rounds');
  });

  it('KUP5 4: a layer that did nothing, or not in every container, is no reading', () => {
    expect(() => reading({ lists: { all: 277, changed: 0 } })).toThrow('changed 0 of 277');
    expect(() => reading({ lists: { all: 277, changed: 276 } })).toThrow('changed 276 of 277');
    expect(() => reading({ lists: { all: 0, changed: 0 } })).toThrow('changed 0 of 0');
  });

  it('KUP5 5: fewer than 1,900 blocks in a result, or a smaller page or menu, is no reading', () => {
    expect(() => reading({ least: { blocks: 1_899, items: 190 } })).toThrow('1899 blocks');
    expect(reading({ least: { blocks: 1_900, items: 190 } }).pass).toBe(true);
    // A hidden group of the menu spares the function its items too: the 19 of it and itself.
    expect(() => reading({ least: { blocks: 1_911, items: 171 } })).toThrow('171 items');
    expect(() => reading({ least: { blocks: 1_911, items: 189 } })).toThrow('189 items');
    expect(() => reading({ base: { blocks: 1_999, items: 200 } })).toThrow('1999 blocks');
    expect(() => reading({ base: { blocks: 2_000, items: 199 } })).toThrow('199 items');
  });

  it('KUP5 6: a result that is not the expected one is no reading', () => {
    expect(() => reading({ asExpected: false })).toThrow('not the page and the menu');
  });
});

describe('KUP7, the sweep', () => {
  const did = ['delete', 'forget', 'forget', 'mark', 'delete', 'mark', 'forget', 'stamp'];
  const kills = () =>
    did.map((_, i) => ({
      point: i + 1,
      signal: 'SIGKILL',
      answered: false,
      commits: i + 1,
      runs: 1,
      outcome: 'done',
      state: structuredClone(WANTED) as Record<string, object>,
    }));
  const large = (ms = 1_000) => ({
    runs: [
      { ms, users: SWEPT / 2 },
      { ms, users: SWEPT / 2 },
    ],
    left: 0,
  });
  const whole = () => ({ calm: { did, state: WANTED }, kills: kills(), large: large() });

  it('measure KUP7: every kill point with the end of the undisturbed run passes, one other end misses', () => {
    expect(kup7Reading(whole())).toMatchObject({ value: 8, pass: true });
    const lost = whole();
    (lost.kills[2] as { state: object }).state = {
      ...WANTED,
      member: { ...WANTED.member, things: ['kept', 'lost'] },
    };
    expect(kup7Reading(lost)).toMatchObject({ pass: false });
    expect(kup7Reading(lost).detail).toContain('not after commit 3');
    const never = whole();
    (never.kills[7] as { outcome: string }).outcome = 'again';
    expect(kup7Reading(never).pass).toBe(false);
    // All alike and all wrong is no pass either.
    const wrong = whole();
    const state = { ...WANTED, leaver: { ...WANTED.leaver, things: [] } };
    wrong.calm.state = state;
    for (const kill of wrong.kills) kill.state = state;
    expect(kup7Reading(wrong)).toMatchObject({ pass: false });
  });

  it('measure KUP7: a kill that was none, came too late or is missing is no reading', () => {
    for (const change of [
      { answered: true },
      { signal: null },
      { signal: 'SIGTERM' },
      { commits: 3 },
      { commits: 5 },
      { point: 40 },
    ]) {
      const one = whole();
      Object.assign(one.kills[3] as object, change);
      expect(() => kup7Reading(one as never), JSON.stringify(change)).toThrow(/commit 4/);
    }
    const seven = whole();
    seven.calm.did = did.slice(1);
    expect(() => kup7Reading(seven)).toThrow('7 kill points');
    for (const kind of ['mark', 'delete', 'forget', 'stamp']) {
      const without = whole();
      without.calm.did = did.map((d) => (d === kind ? 'other' : d));
      expect(() => kup7Reading(without)).toThrow(`of the kind ${kind}`);
    }
  });

  it('measure KUP7: 60 s a run, the gate a user, and the going on in a next run', () => {
    const at = (ms: number, users = SWEPT / 2) => ({
      ...whole(),
      large: { runs: [ms, 1].map((m) => ({ ms: m, users })), left: 0 },
    });
    const gate = USER_MAX_MS * SWEPT - 1;
    expect(kup7Reading(at(gate)).pass).toBe(true);
    expect(kup7Reading(at(gate + 1)).pass).toBe(false);
    // So many users that the time a user is small: the longest run alone decides.
    expect(kup7Reading(at(60_000, 1e6)).pass).toBe(true);
    expect(kup7Reading(at(60_001, 1e6)).pass).toBe(false);
    const single = { runs: [{ ms: 1, users: SWEPT }], left: 0 };
    expect(kup7Reading({ ...whole(), large: single }).pass).toBe(false);
    expect(kup7Reading({ ...whole(), large: { ...large(), left: 1 } }).pass).toBe(false);
    const none = { runs: [], left: 0 };
    expect(() => kup7Reading({ ...whole(), large: none })).toThrow('0 users swept');
    expect(USER_MAX_MS).toBeLessThanOrEqual(100);
    expect(GONE).toBe(SWEPT / 10);
  });

  it('measure KUP7: a state is compared without times and ids, and nothing else of it is lost', () => {
    const now = Date.parse('2026-12-25T12:00:00.000Z');
    const names = { u1: 'member', u2: 'leaver', u3: 'back' };
    const recent = '2026-12-25T11:59:00.000Z';
    const old = '2026-11-15T12:00:00.000Z';
    const users = {
      u2: { goneSince: recent, sweptAt: recent, things: ['kept'] },
      u1: { goneSince: null, sweptAt: old, things: [] },
      u3: { goneSince: old, sweptAt: null, things: ['a'] },
      u9: { goneSince: null, sweptAt: recent, things: [] },
    };
    const plain = plainState(users, names, now);
    expect(plain).toEqual({
      back: { gone: 'before', swept: false, things: ['a'] },
      leaver: { gone: 'now', swept: true, things: ['kept'] },
      member: { gone: null, swept: false, things: [] },
      'nobody known': { gone: null, swept: true, things: [] },
    });
    expect(Object.keys(plain)).toEqual(['back', 'leaver', 'member', 'nobody known']);
  });
});

describe('KUP8, the way off', () => {
  type Try = {
    way: string;
    at: number;
    seen: Record<string, number>;
    before: Record<string, number>;
  };
  const tries = (ms: Partial<Record<string, number>> = {}): Try[] =>
    Object.entries(WAYS).flatMap(([way, { of }]) =>
      [0, 1, 2].map((i) => ({
        way,
        at: 1_000,
        // The last of the three is the worst.
        seen: Object.fromEntries(of.map((p) => [p, 1_000 + (i === 2 ? (ms[way] ?? 50) : 50)])),
        before: Object.fromEntries(of.map((p) => [p, 1])),
      })),
    );
  const cases = () =>
    BROWSER_CASES.map((title) => ({ title: `shell: ${title}`, status: 'passed' }));

  it('measure KUP8: 10 s for all and 30 s for one tenant pass, one millisecond more misses', () => {
    const most = { switch: 10_000, feature: 30_000, setting: 30_000 };
    expect(kup8Reading({ tries: tries(most), cases: cases() })).toMatchObject({
      value: { switch: 10, feature: 30, setting: 30 },
      pass: true,
    });
    for (const [way, ms] of Object.entries(most)) {
      const late = tries({ [way]: ms + 1 });
      expect(kup8Reading({ tries: late, cases: cases() }).pass, way).toBe(false);
    }
  });

  it('measure KUP8: a red or skipped browser case misses, a missing one is no reading', () => {
    for (const status of ['failed', 'skipped']) {
      const red = cases().map((c, i) => (i === 1 ? { ...c, status } : c));
      expect(kup8Reading({ tries: tries(), cases: red }).pass).toBe(false);
    }
    expect(() => kup8Reading({ tries: tries(), cases: cases().slice(1) })).toThrow('has no case');
    expect(() => kup8Reading({ tries: tries(), cases: [] })).toThrow('has no case');
  });

  it('measure KUP8: fewer than three tries, a cold process or a change never seen is no reading', () => {
    expect(() => kup8Reading({ tries: tries().slice(1), cases: cases() })).toThrow('switch: 2');
    expect(() => kup8Reading({ tries: [], cases: cases() })).toThrow('0 tries');
    const cold = tries();
    (cold[4] as Try).before = { config: 1, caller: 1 };
    expect(() => kup8Reading({ tries: cold, cases: cases() })).toThrow('feature: me did not have');
    const never = tries();
    delete (never[8] as Try).seen.caller;
    expect(() => kup8Reading({ tries: never, cases: cases() })).toThrow('caller never saw');
  });
});

describe('KUP10, own pages after a right was taken away', () => {
  const rounds = () =>
    Object.fromEntries(Array.from({ length: ROUND_COUNT }, (_, i) => [`round ${i}`, 60]));
  const found = (over: object = {}) => ({
    answers: PAGES * 2,
    hidden: LEAST_HIDDEN,
    empty: 50,
    leaks: 0,
    hiddenSorts: 0,
    missing: 0,
    failures: [] as string[],
    rounds: rounds(),
    ms: { pages: steady(PAGES, 20), full: steady(FULL_CALLS, 40) },
    ...over,
  });
  const timed = (pages: number[], full: number[]) => found({ ms: { pages, full } });

  it('measure KUP10: passes with nothing wrong and up to 150 ms, each count and more time miss', () => {
    expect(P95_MAX_MS).toBe(150);
    expect(kup10Reading(found())).toMatchObject({ value: 40, pass: true });
    for (const over of [
      { leaks: 1 },
      { hiddenSorts: 1 },
      { missing: 1 },
      { failures: ['the full page'] },
    ]) {
      expect(kup10Reading(found(over)).pass, JSON.stringify(over)).toBe(false);
    }
    const fast = steady(PAGES, 20);
    expect(kup10Reading(timed(fast, steady(FULL_CALLS, 150))).pass).toBe(true);
    expect(kup10Reading(timed(fast, steady(FULL_CALLS, 150.1))).pass).toBe(false);
    expect(kup10Reading(timed(steady(PAGES, 150.1), steady(FULL_CALLS, 20))).pass).toBe(false);
  });

  it('measure KUP10: the full page has a p95 of its own, its 95th value of 100', () => {
    // Six slow calls of the full page: in no p95 over all 600, but in that of its hundred.
    const six = [...steady(94, 20), ...steady(6, 900)];
    expect(kup10Reading(timed(steady(PAGES, 20), six))).toMatchObject({ value: 900, pass: false });
    const five = [...steady(95, 20), ...steady(5, 900)];
    expect(kup10Reading(timed(steady(PAGES, 20), five))).toMatchObject({ value: 20, pass: true });
    const many = [...steady(474, 20), ...steady(26, 900)];
    expect(kup10Reading(timed(many, steady(FULL_CALLS, 20))).pass).toBe(false);
  });

  it('measure KUP10: too little looked at is no reading', () => {
    expect(() => kup10Reading(found({ answers: PAGES - 1 }))).toThrow('499 answers');
    expect(() => kup10Reading(found({ hidden: LEAST_HIDDEN - 1 }))).toThrow('299 pages');
    const blind = { ...rounds(), 'round 3': 0 };
    expect(() => kup10Reading(found({ rounds: blind }))).toThrow('hidden: round 3');
    const { 'round 0': _, ...six } = rounds();
    expect(() => kup10Reading(found({ rounds: six }))).toThrow('6 rounds of 7');
    expect(() => kup10Reading(timed(steady(PAGES - 1, 1), steady(FULL_CALLS, 1)))).toThrow(
      '499 and 100 timed calls',
    );
    expect(() => kup10Reading(timed(steady(PAGES, 1), steady(FULL_CALLS - 1, 1)))).toThrow(
      '500 and 99 timed calls',
    );
  });
});

describe('KUP13, every tenant every day', () => {
  const runs = (n = TENANTS) =>
    Array.from({ length: n }, (_, i) => ({ tenantId: `t${i}`, outcome: 'done' }));
  const reading = (over: object = {}, waits: object = {}) =>
    kup13Reading({
      runs: runs(),
      tookMs: 20_000,
      swept: FULL * USERS_EACH,
      waits: {
        interactive: steady(100, 900),
        automation: steady(100, 900),
        bulk: steady(100, 900),
        ...waits,
      },
      ...over,
    });

  it('measure KUP13: 500 tenants are scaled to 5,000 and held against 900 s', () => {
    expect(scaled(90, 500)).toBe(900);
    expect(scaled(12, 5_000)).toBe(12);
    expect(reading()).toMatchObject({ value: 200, pass: true });
    expect(reading({ tookMs: 90_000 })).toMatchObject({ value: 900, pass: true });
    expect(reading({ tookMs: 90_010 }).pass).toBe(false);
    expect(reading().detail).toContain('measured on 500');
  });

  it('measure KUP13: the limits are those of KJ2 and KJ3, and bulk is said but does not decide', () => {
    expect(PLACES.interactive).toEqual({ most: DELAY_P95_MAX_MS, decides: true });
    expect(PLACES.automation).toEqual({ most: FAIR_P95_MAX_MS, decides: true });
    for (const [place, most] of [
      ['interactive', DELAY_P95_MAX_MS],
      ['automation', FAIR_P95_MAX_MS],
    ] as const) {
      expect(reading({}, { [place]: steady(100, most) }).pass, place).toBe(true);
      expect(reading({}, { [place]: steady(100, most + 1) }).pass, place).toBe(false);
    }
    const behind = reading({}, { bulk: steady(100, 60_000) });
    expect(behind.pass).toBe(true);
    expect(behind.detail).toContain('bulk p95 60 s of 100 (at most 5: missed, not in the verdict)');
  });

  it('measure KUP13: tenants, users or probes that are missing are no reading', () => {
    expect(() => reading({ runs: runs(499) })).toThrow('499 tenants');
    expect(() => reading({ runs: [...runs(499), ...runs(1)] })).toThrow('499 tenants');
    expect(() => reading({ runs: [] })).toThrow('0 tenants');
    const failed = runs().map((run, i) => (i === 7 ? { ...run, outcome: 'failed' } : run));
    expect(() => reading({ runs: failed })).toThrow('1 runs did not');
    expect(() => reading({ swept: FULL * USERS_EACH - 1 })).toThrow('users swept');
    expect(() => reading({ tookMs: 0 })).toThrow('no time');
    for (const place of Object.keys(PLACES)) {
      expect(() => reading({}, { [place]: steady(99, 1) })).toThrow(`${place}: 99 probes`);
      expect(() => reading({}, { [place]: undefined })).toThrow(`${place}: 0 probes`);
    }
  });
});

describe('QUIET, the hidden rows in front of a page', () => {
  const page = (ms: number[]) => ({ ms, whole: ms.length, inFront: 10_000 });

  it('measure QUIET: 200 ms at p95 passes, more misses', () => {
    expect(p95(steady(200, 7))).toBe(7);
    expect(quietReading(page(steady(200, 200)))).toMatchObject({ value: 200, pass: true });
    expect(quietReading(page(steady(200, 200.01))).pass).toBe(false);
    expect(quietReading(page([...steady(190, 20), ...steady(10, 900)])).pass).toBe(true);
    expect(quietReading(page([...steady(189, 20), ...steady(11, 900)])).pass).toBe(false);
  });

  it('measure QUIET: too few readings, too few hidden rows or another page is no reading', () => {
    expect(() => quietReading(page(steady(199, 1)))).toThrow('199 readings');
    expect(() => quietReading(page([]))).toThrow('0 readings');
    expect(() => quietReading({ ...page(steady(200, 1)), inFront: 9_999 })).toThrow('9999 hidden');
    expect(() => quietReading({ ...page(steady(200, 1)), whole: 199 })).toThrow('1 pages');
  });
});
