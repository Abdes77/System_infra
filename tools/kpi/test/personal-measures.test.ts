// The verdicts of the measures of the personal layer (tools/kpi/personal/): at, above and below each
// target, and that a measure which saw nothing, or too little, is no reading. No worker, no
// database and no process is started here; the measures themselves run with
// `node tools/kpi/personal.mjs`.
import { describe, expect, it } from 'vitest';
import { DELAY_P95_MAX_MS, FAIR_P95_MAX_MS, p95 } from '../jobs.mjs';
import { kup4Reading, STATEMENTS_BEFORE } from '../personal/kup4.mjs';
import {
  bothHalves,
  GONE,
  JSON_MAX,
  JSON_MIN,
  kup7OwnReading,
  kup7Reading,
  OWN_WANTED,
  ownWrong,
  plainState,
  RECORDS,
  RECORDS_LOST,
  USERS as SWEPT,
  USER_MAX_MS,
  WANTED,
} from '../personal/kup7.mjs';
import { BROWSER_CASES, kup8Reading, WAYS } from '../personal/kup8.mjs';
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

describe('KUP4, the cost at the start', () => {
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

describe('KUP7, own fields and own values', () => {
  const did = [
    ['mark', 'mark', 'mark', 'stamp'],
    ['mark', 'stamp'],
    ['mark', 'stamp'],
    ['mark', 'delete', 'delete', 'stamp'],
  ];
  type Values = { values: string[]; fields: string[]; mark: boolean };
  type State = Record<keyof typeof OWN_WANTED, Values>;
  const wanted = () => structuredClone(OWN_WANTED) as State;
  const kills = () =>
    did.flatMap((of, step) =>
      of.map((_, i) => ({
        step,
        point: i + 1,
        signal: 'SIGKILL',
        answered: false,
        commits: i + 1,
        runs: 1,
        outcome: 'done',
        twice: ['stamp'],
        state: wanted(),
      })),
    );
  const whole = () => ({
    calm: { did, twice: ['stamp'], state: wanted() },
    kills: kills(),
    full: {
      width: { records: RECORDS, json: 4_000, stored: 4_100 },
      outcome: 'done',
      ms: 6_540,
      state: wanted(),
      held: { kept: RECORDS - RECORDS_LOST, lost: 0 },
    },
  });

  it('measure KUP7: own values pass when every end is the undisturbed one, and say so', () => {
    const reading = kup7OwnReading(whole());
    expect(reading).toMatchObject({ value: 6.5, pass: true });
    expect(reading.detail).toContain('12 kill points over 4 sweeps');
    expect(reading.detail).toContain('12 of 12 end as the undisturbed one');
    expect(reading.detail).toContain('0 values deleted');
    expect(reading.detail).toContain('0 left over');
    expect(reading.detail).toContain('done within one run of 6.5 s');
    expect(reading.detail).toContain('4000 bytes of JSON (row 4100 bytes)');
  });

  it('measure KUP7: a value deleted in reach, one left over and a wrong note each miss', () => {
    expect(ownWrong(wanted())).toEqual({ deleted: 0, left: 0 });
    const lost = whole();
    lost.kills[4]?.state.partly.values.shift();
    expect(kup7OwnReading(lost)).toMatchObject({ pass: false });
    expect(kup7OwnReading(lost).detail).toContain('1 values deleted');
    expect(kup7OwnReading(lost).detail).toContain('not 2/1');
    const left = whole();
    left.kills[11]?.state.fields.fields.push('removed for 40 days');
    left.kills[11]?.state.fields.values.push('old alone: removed for 40 days');
    expect(kup7OwnReading(left)).toMatchObject({ pass: false });
    expect(kup7OwnReading(left).detail).toContain('2 left over');
    // Neither lost nor left, and yet another end.
    const note = whole();
    (note.full.state.partly.values as string[])[2] = 'kept: bare, lost on day 35';
    expect(ownWrong(note.full.state)).toEqual({ deleted: 0, left: 0 });
    expect(kup7OwnReading(note).pass).toBe(false);
    // All alike and all wrong is no pass either.
    const wrong = whole();
    for (const one of [wrong.calm, wrong.full, ...wrong.kills]) one.state['role taken'].mark = true;
    expect(kup7OwnReading(wrong).pass).toBe(false);
    expect(kup7OwnReading(wrong).detail).toContain('which itself ends wrong');
  });

  it('measure KUP7: a second time that wrote anything but its stamp, and a run never done, miss', () => {
    const wrote = whole();
    (wrote.kills[0] as { twice: string[] }).twice = ['mark', 'stamp'];
    expect(kup7OwnReading(wrote).pass).toBe(false);
    const calm = whole();
    calm.calm.twice = ['delete', 'stamp'];
    expect(kup7OwnReading(calm).pass).toBe(false);
    const never = whole();
    (never.kills[3] as { outcome: string }).outcome = 'again';
    expect(kup7OwnReading(never).pass).toBe(false);
  });

  it('measure KUP7: the largest user is done within one run, with every value counted', () => {
    const change = (over: object) => ({ ...whole(), full: { ...whole().full, ...over } });
    for (const outcome of ['again', 'failed']) {
      expect(kup7OwnReading(change({ outcome })).pass, outcome).toBe(false);
    }
    const kept = RECORDS - RECORDS_LOST;
    const one = kup7OwnReading(change({ held: { kept: kept - 1, lost: 0 } }));
    expect(one).toMatchObject({ pass: false });
    expect(one.detail).toContain('1 values deleted');
    const rest = kup7OwnReading(change({ held: { kept, lost: 3 } }));
    expect(rest).toMatchObject({ pass: false });
    expect(rest.detail).toContain('3 left over');
    expect([RECORDS, RECORDS_LOST]).toEqual([20_000, 2_000]);
  });

  it('measure KUP7: records of another width or number are no reading', () => {
    const wide = (json: number, records = RECORDS) => {
      const one = whole();
      one.full.width = { records, json, stored: json };
      return () => kup7OwnReading(one);
    };
    for (const json of [JSON_MIN, JSON_MAX]) expect(wide(json)().pass).toBe(true);
    for (const json of [JSON_MIN - 1, JSON_MAX + 1, Number.NaN]) {
      expect(wide(json)).toThrow('bytes of JSON');
    }
    expect(wide(4_000, RECORDS - 1)).toThrow('19999 records');
    expect([JSON_MIN, JSON_MAX]).toEqual([3_072, 5_120]);
  });

  it('measure KUP7: own values with a kill that was none, too few points or an empty sweep are no reading', () => {
    for (const change of [
      { answered: true },
      { signal: null },
      { commits: 0 },
      { commits: 2 },
      { point: 40 },
    ]) {
      const one = whole();
      Object.assign(one.kills[4] as object, change);
      expect(() => kup7OwnReading(one), JSON.stringify(change)).toThrow(/sweep 2, commit 1/);
    }
    const few = whole();
    few.calm.did = did.slice(0, 3);
    expect(() => kup7OwnReading(few)).toThrow('8 kill points');
    const empty = whole();
    empty.calm.did = [...did, []];
    expect(() => kup7OwnReading(empty)).toThrow('kill points');
  });

  it('measure KUP7: both halves decide', () => {
    const half = (value: number, pass: boolean) => ({ value, pass, detail: `half ${value}` });
    expect(bothHalves(half(1, true), half(2, true))).toEqual({
      value: { msAUser: 1, sLargestUser: 2 },
      pass: true,
      detail: 'half 1; half 2',
    });
    expect(bothHalves(half(1, false), half(2, true)).pass).toBe(false);
    expect(bothHalves(half(1, true), half(2, false)).pass).toBe(false);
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
