// Tests of the parts of KTB8 and KTB9 that need no database (tools/kpi/experiments/times-*.mjs): the judge at each
// target and just over it, on asks written by hand; what makes a run say nothing (a process that stops asking, touches
// that meet only young lists, a window with too few asks, a test that went back for something else); the answers that
// were on their way at a switch; the way to the database that can be cut; the planted faults, whose text has to be in
// the source; the findings, the deadline and the arguments. The measurement itself is not run here.
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cutProxy } from '../experiments/cut-proxy.mjs';
import { checkFault, FAULTS, TIMES_FAULTS } from '../experiments/guard-faults.mjs';
import { findings, openFindings } from '../experiments/guard-run.mjs';
import {
  ASKS_A_SECOND,
  agesMet,
  KTB8_SIZE,
  ktb8Reading,
  ktb9Reading,
  LIMITS,
  mustGoOn,
  notAsBefore,
  otherCause,
  othersUse,
  slowestAnswer,
  stoppedBeside,
  touchReading,
  WINDOW_ASKS,
  windowReading,
} from '../experiments/times-judge.mjs';
import { asksOf, faultReading, keepAll, missesOf } from '../experiments/times-run.mjs';
import { DEADLINES_S, deadlineOf, KPIS, parseArgs, throughPort } from '../experiments.mjs';

type Way = 'fresh' | 'kept' | 'page';
interface Ask {
  proc: string;
  way: Way;
  test: number;
  asked: number;
  came: number;
  gave: boolean;
}

/** Asks every `every` ms of `[from, to)`, answered 2 ms later; the version until `until`, by when the answer came. */
function asks(over: Partial<Ask>, { from = 0, to = 40_000, every = 100, until = 0 } = {}): Ask[] {
  const all: Ask[] = [];
  for (let asked = from; asked < to; asked += every) {
    const came = asked + 2;
    all.push({ proc: 'p1', way: 'kept', test: 1, asked, came, gave: came <= until, ...over });
  }
  return all;
}

describe('a touch', () => {
  const BEGAN = 5_000;
  const ANSWERED = 5_040;
  const touch = (way: Way, over = {}) => ({
    ...{ test: 1, way, began: BEGAN, answered: ANSWERED, gave: false, ...over },
  });
  /** One answer more, with the version, at `came`. */
  const late = (way: Way, came: number, asked = came - 2): Ask => ({
    ...{ proc: 'p1', way, test: 1, asked, came, gave: true },
  });

  it('counts from its answer until the last answer with the version', () => {
    const all = asks({}, { until: ANSWERED });
    expect(touchReading(touch('kept'), all).ms).toBe(0);
    const at = ANSWERED + LIMITS.kept;
    expect(touchReading(touch('kept'), [...all, late('kept', at)]).ms).toBe(LIMITS.kept);
    expect(touchReading(touch('kept'), [...all, late('kept', at + 1)]).ms).toBe(LIMITS.kept + 1);
  });
  it('counts from its begin with `fresh`: one that waits for a lock is no excuse', () => {
    const all = asks({ way: 'fresh' }, { until: ANSWERED });
    const at = BEGAN + LIMITS.fresh;
    expect(touchReading(touch('fresh'), [...all, late('fresh', at)]).ms).toBe(LIMITS.fresh);
    expect(touchReading(touch('fresh'), [...all, late('fresh', at + 1)]).ms).toBe(1_001);
  });
  it('takes an answer by when it came, not by when it was asked', () => {
    const all = [...asks({}, { until: ANSWERED }), late('kept', ANSWERED + 12_000, ANSWERED - 10)];
    expect(touchReading(touch('kept'), all).ms).toBe(12_000);
  });
  it('that got the version itself has no end', () => {
    const all = asks({}, { until: ANSWERED });
    expect(touchReading(touch('kept', { gave: true }), all).ms).toBe(Number.POSITIVE_INFINITY);
  });
  it('takes the slowest process', () => {
    const all = [
      ...asks({}, { until: ANSWERED }),
      ...asks({ proc: 'p2' }, { until: ANSWERED + 7_000 }),
    ];
    expect(touchReading(touch('kept'), all)).toMatchObject({ processes: 2 });
    expect(touchReading(touch('kept'), all).ms).toBeGreaterThan(6_800);
  });
  it('says nothing when a process stops asking, or never had the version', () => {
    const all = asks({}, { until: ANSWERED });
    const quiet = all.filter(({ came }) => came < 9_000 || came > 10_200);
    expect(() => touchReading(touch('kept'), quiet)).toThrow('heard nothing about 1');
    const ended = all.filter(({ came }) => came < 12_000);
    expect(() => touchReading(touch('kept'), ended)).toThrow('heard nothing about 1');
    const other = [...all, ...asks({ proc: 'p2' })];
    expect(() => touchReading(touch('kept'), other)).toThrow('p2 was not given the version of 1');
  });
  it('says nothing when a process never asked about the test, or nobody did', () => {
    const all = asks({}, { until: ANSWERED });
    expect(() => touchReading(touch('kept'), all, 3)).toThrow('processes 1, fewer than 3');
    expect(() => touchReading(touch('kept'), [])).toThrow('processes 0, fewer than 1');
  });

  it('meets a kept list of every age, or the run says nothing', () => {
    const lists = [0, 10_000, 20_000].map((readAt) => ({ proc: 'p1', key: 'platform', readAt }));
    const at = (began: number) => ({ key: 'platform', began });
    const every = [500, 12_500, 4_500, 16_500, 9_900].map(at);
    expect(agesMet(every, lists)).toEqual([1, 1, 1, 1, 1]);
    const young = [500, 1_000, 10_500, 11_000, 20_100].map(at);
    expect(() => agesMet(young, lists)).toThrow('2 to 4 seconds old');
    // The list of another home says nothing about this one.
    expect(() => agesMet([...every.slice(1), { key: 't1', began: 500 }], lists)).toThrow('0 to 2');
  });
});

describe('what a test went back for', () => {
  const back = {
    ...{ state: 'ended', outcome: 'returned', code: 'worse:0', touches: 0, isWanted: false },
    events: ['verdict', 'returned'],
  };
  it('is its figures, and nothing else', () => {
    expect(otherCause(back)).toBeNull();
  });
  it.each([
    [{ state: 'watching', outcome: null, code: null }, 'it is watching'],
    [{ outcome: 'stopped', code: 'by_staff' }, 'stopped (by_staff)'],
    [{ code: 'price_floor' }, 'it went back for price_floor'],
    [{ touches: 1 }, 'a limit had refused it'],
    [{ isWanted: true }, 'a limit had refused it'],
    [{ events: ['return_wanted', 'returned'] }, 'other moves: return_wanted, returned'],
  ])('%j says nothing about them', (over, why) => {
    expect(otherCause({ ...back, ...over })).toContain(why);
  });
});

describe('KTB8', () => {
  const many = <T>(count: number, one: (i: number) => T) =>
    Array.from({ length: count }, (_, i) => one(i));
  const homes = ['platform', 'tenant'];
  const run = (over = {}) => ({
    touches: many(80, (i) => ({
      ...{ test: i, state: i < 40 ? 'running' : 'watching', way: i % 2 === 0 ? 'fresh' : 'kept' },
      ...{ home: homes[i % 2], ms: i % 2 === 0 ? 1_000 : 10_000, silence: 100, waited: 30 },
    })),
    figures: many(42, (i) => ({
      ...{ home: homes[i % 2], ms: 300_000 },
      by: i < 30 ? 'stored' : i < 40 ? 'measured' : 'silent',
    })),
    undos: many(200, (i) => ({
      ...{ home: homes[i % 2], kind: 'k', subject: `s${i}`, wanted: 'aa', is: 'aa' },
      ...(i < 50
        ? { isChanged: true, answer: 'changed_since' }
        : { isChanged: false, answer: 'done' }),
    })),
    ...{ ages: [1, 1, 1, 1, 1], processes: 6, overFailedTick: 1, forced: '' },
    ...over,
  });
  const withFirst = <T>(list: T[], find: (one: T) => boolean, over: object) => {
    const at = list.findIndex(find);
    return list.map((one, i) => (i === at ? { ...one, ...over } : one));
  };

  it('passes at each target', () => {
    expect(ktb8Reading(run())).toMatchObject({ value: 1, pass: true });
  });
  it.each([
    ['fresh', { ms: 1_001 }, 1.001],
    ['kept', { ms: 10_001 }, 1.0001],
    ['kept', { ms: Number.POSITIVE_INFINITY }, 9999],
  ])('misses just over that of a touch (%s, %j)', (way, over, value) => {
    const touches = withFirst(run().touches, (one) => one.way === way, over);
    expect(ktb8Reading(run({ touches }))).toMatchObject({ value, pass: false });
  });
  it.each(homes)('misses just over that of a worse figure (%s)', (home) => {
    const figures = withFirst(run().figures, (one) => one.home === home, { ms: 300_040 });
    expect(ktb8Reading(run({ figures }))).toMatchObject({ value: 1.0002, pass: false });
  });
  it('never rounds a miss away', () => {
    const touches = withFirst(run().touches, ({ way }) => way === 'kept', { ms: 10_000.1 });
    expect(ktb8Reading(run({ touches }))).toMatchObject({ value: 1.0001, pass: false });
  });
  it.each([
    ['another byte in use', false, { is: 'ab' }],
    ['refused without a change', false, { answer: 'changed_since' }],
    ['an undo over a change', true, { answer: 'done' }],
    ['a change that is gone', true, { is: 'ab' }],
  ])('misses with one undo that is wrong: %s', (_, isChanged, over) => {
    const undos = withFirst(run().undos, (one) => one.isChanged === isChanged, over);
    expect(notAsBefore(undos)).toHaveLength(1);
    expect(ktb8Reading(run({ undos }))).toMatchObject({ value: 1, pass: false });
  });
  it.each([
    ['running', { touches: run().touches.slice(1) }],
    ['processes', { processes: 5 }],
    ['stored', { figures: run().figures.slice(1) }],
    ['measured', { figures: run().figures.filter((_, i) => i !== 35) }],
    ['silent', { figures: run().figures.slice(0, 41) }],
    ['overFailedTick', { overFailedTick: 0 }],
    ['undos', { undos: run().undos.slice(0, 199) }],
    ['changed', { undos: [...run().undos.slice(1), run().undos.at(-1)] }],
  ])('says nothing with too few: %s', (what, over) => {
    const least = KTB8_SIZE[what as keyof typeof KTB8_SIZE];
    expect(() => ktb8Reading(run(over))).toThrow(`KTB8: ${what} ${least - 1}, fewer than ${least}`);
  });
  it('says that it was forced', () => {
    const forced = '; forced although other processes used 3.0 processors';
    expect(ktb8Reading(run({ forced })).detail).toMatch(/3\.0 processors$/);
  });
  it('names each part that missed, for the findings', () => {
    const seen = {
      ...{ touches: withFirst(run().touches, ({ way }) => way === 'fresh', { ms: 1_001 }) },
      figures: withFirst(run().figures, () => true, { ms: Number.POSITIVE_INFINITY }),
      undos: withFirst(run().undos, ({ isChanged }) => !isChanged, { is: 'ab' }),
      windows: [{ name: 'all', late: [{ test: 7 }] }],
      ...{ stopped: ['one kind: 4 kept'], slowest: 2_001 },
    };
    const { KTB8, KTB9 } = missesOf(seen);
    expect(KTB8.map(({ rule }: { rule: string }) => rule)).toEqual(['touch', 'figure', 'in use']);
    expect(KTB9.map(({ rule }: { rule: string }) => rule)).toEqual(['all', 'beside', 'answer']);
    expect(KTB9[0].why).toContain('1 challengers too late');
    const { touches, figures, undos } = run();
    const none = { windows: [], stopped: [], slowest: LIMITS.answer };
    expect(missesOf({ touches, figures, undos, ...none })).toEqual({ KTB8: [], KTB9: [] });
  });
});

describe('a window of KTB9', () => {
  const FROM = 5_000;
  const window = { name: 'all', from: FROM, to: 30_000, hits: new Set([1]) };
  /** Before the switch everybody gets the version; after it 1,000 asks and more of each way do not. */
  const all = [
    ...asks({ way: 'kept' }, { every: 10, until: FROM }),
    ...asks({ way: 'fresh', proc: 'p2' }, { every: 10, until: FROM }),
  ];
  const one = (way: Way, asked: number, came: number): Ask => ({
    ...{ proc: 'p1', way, test: 1, asked, came, gave: true },
  });
  const lateOf = (...more: Ask[]) => windowReading(window, [...all, ...more]).late.length;

  it.each(['kept', 'page'] as const)('lets the last answer stand for 10 seconds (%s)', (way) => {
    const before = one(way, FROM - 20, FROM - 10);
    expect(lateOf(before, one(way, FROM + 9_990, FROM + 10_000))).toBe(0);
    expect(lateOf(before, one(way, FROM + 9_990, FROM + 10_001))).toBe(1);
  });
  it('gives nothing to who asks after it with `fresh`', () => {
    expect(lateOf(one('fresh', FROM + 0.1, FROM + 5))).toBe(1);
  });
  it('counts an answer that was on its way by itself, and it is late after a second', () => {
    const near = windowReading(window, [...all, one('fresh', FROM - 1, FROM + 1_000)]);
    expect(near).toMatchObject({ late: [], inFlight: 1 });
    expect(lateOf(one('fresh', FROM - 1, FROM + 1_001))).toBe(1);
    // One that is asked in time and comes after the 10 seconds is late too.
    expect(lateOf(one('kept', FROM - 1, FROM + 10_001))).toBe(1);
  });
  it('says nothing with too few asks', () => {
    const few = all.filter(({ way, came }) => way !== 'kept' || came < FROM + 10_000);
    const some = asks({}, { from: FROM + 10_000, to: FROM + 10_000 + 999 * 10, every: 10 });
    expect(some).toHaveLength(WINDOW_ASKS - 1);
    expect(() => windowReading(window, [...few, ...some])).toThrow('asks 999, fewer than 1,000');
    const more = asks({}, { from: FROM + 10_000, to: FROM + 20_000, every: 10 });
    expect(windowReading(window, [...few, ...more]).kept).toBe(WINDOW_ASKS);
    const kept = all.filter(({ way, came }) => way !== 'fresh' || came < FROM + 9_000);
    expect(() => windowReading(window, kept)).toThrow('all, fresh: asks');
  });
  it('says nothing when a test did not give the version before it', () => {
    const hits = new Set([1, 2]);
    const other = asks({ test: 2 }, { every: 10 });
    expect(() => windowReading({ ...window, hits }, [...all, ...other])).toThrow(
      'before all kept did not give the version of 2',
    );
  });
  it('sees a test beside a switch that stops, and one that nobody asked for', () => {
    const beside = { ...window, beside: new Set([2]) };
    const goes = asks({ test: 2 }, { until: 40_000 });
    expect(stoppedBeside(beside, [...all, ...goes])).toEqual([]);
    expect(stoppedBeside(beside, [...all, ...asks({ test: 2 }, { until: FROM })])).toEqual([
      '2 kept',
    ]);
    expect(() => stoppedBeside(beside, all)).toThrow('beside all was not asked for');
  });
  it('sees a test beside a short window that stops when its kept answer is over', () => {
    const beside = { ...window, to: FROM + 28_000, beside: new Set([2]) };
    const stops = asks({ test: 2 }, { until: FROM + LIMITS.kept });
    expect(stoppedBeside(beside, [...all, ...stops])).toEqual(['2 kept']);
  });
  it('says nothing when one way of asking falls silent, however many the others are', () => {
    const pages = asks({ way: 'page' }, { every: 10, until: FROM });
    const after = (at: number) => all.filter(({ way, came }) => way !== 'kept' || came < at);
    expect(() => mustGoOn(window, [...all, ...pages])).not.toThrow();
    for (const at of [FROM + 5_000, FROM + 15_000]) {
      const some = [...after(at), ...pages];
      expect(windowReading(window, some).kept).toBeGreaterThan(WINDOW_ASKS);
      expect(() => mustGoOn(window, some)).toThrow('p1 kept 1 got no answers any more after all');
    }
    const beside = { ...window, hits: new Set([2]), beside: new Set([1]) };
    expect(() => mustGoOn(beside, after(FROM + 5_000))).toThrow('p1 kept 1 got no answers');
  });
});

describe('KTB9', () => {
  const window = { name: 'all', kept: 1_000, fresh: 1_000, inFlight: 0, late: [] as object[] };
  const run = (over = {}) => ({
    ...{ windows: [window], stopped: [], rate: ASKS_A_SECOND, slowest: LIMITS.answer },
    ...{ backAfter: { fresh: 3_000, page: null }, cut: { dropped: 5, refused: 3 }, forced: '' },
    ...over,
  });
  it('passes at its targets', () => {
    const reading = ktb9Reading(run());
    expect(reading).toMatchObject({ value: 0, pass: true });
    expect(reading.detail).toContain('fresh 3.00 s, page not yet');
  });
  it('misses with one challenger, an answer that takes longer, and a test beside that stops', () => {
    const windows = [window, { ...window, late: [{}] }];
    expect(ktb9Reading(run({ windows }))).toMatchObject({ value: 1, pass: false });
    expect(ktb9Reading(run({ slowest: 2_001 })).pass).toBe(false);
    expect(ktb9Reading(run({ slowest: Number.POSITIVE_INFINITY })).detail).toContain('for ever');
    expect(ktb9Reading(run({ stopped: ['one kind: 4 kept'] })).pass).toBe(false);
  });
  it('says nothing with too few asks a second, or when nobody missed the database', () => {
    expect(() => ktb9Reading(run({ rate: 999.9 }))).toThrow('asks a second 999');
    expect(() => ktb9Reading(run({ cut: { dropped: 0, refused: 3 } }))).toThrow('dropped 0');
    expect(() => ktb9Reading(run({ cut: { dropped: 5, refused: 0 } }))).toThrow('refused 0');
  });
  it('takes a caller who waits for ever by his wait, and one whose call was over before by none', () => {
    const window = { from: 100, to: 200 };
    expect(slowestAnswer(window, [{ asked: 0, came: 99 }])).toBe(0);
    expect(slowestAnswer(window, [{ asked: 90, came: 150 }])).toBe(60);
    const never = { asked: 150, came: Number.POSITIVE_INFINITY };
    expect(slowestAnswer(window, [never])).toBe(Number.POSITIVE_INFINITY);
  });
  it('takes what a process wrote down, also an answer that never came', () => {
    const log = { way: 'kept', test: [3, 4], asked: [10, 20], came: [12, -1], gave: [1, 0] };
    expect(asksOf([{ role: 'kept-1', logs: [log] }])).toEqual([
      { proc: 'kept-1', way: 'kept', test: 3, asked: 10, came: 12, gave: true },
      {
        proc: 'kept-1',
        way: 'kept',
        test: 4,
        asked: 20,
        came: Number.POSITIVE_INFINITY,
        gave: false,
      },
    ]);
  });
});

describe('the planted faults', () => {
  it.each(Object.keys(TIMES_FAULTS))('%s changes a text that stands in the source once', (name) => {
    expect(() => checkFault(name)).not.toThrow();
    expect(Object.keys(FAULTS)).not.toContain(name);
  });
  const touches = (ms: number, way = 'kept') => ({ readings: [{ way, ms }] });
  const late = (way: string) => [{ late: [{ way }] }];
  it('are found by what each of them does, and by nothing else', () => {
    const cache = (seen: object) =>
      faultReading('stale-cache', { touches: null, windows: [], ...seen });
    expect(cache({ touches: touches(10_001) }).found).toBe(true);
    expect(cache({ touches: touches(10_000) }).found).toBe(false);
    expect(cache({ windows: late('kept') }).found).toBe(true);
    const page = (seen: object) =>
      faultReading('no-valid-until', { touches: null, windows: [], ...seen });
    expect(page({ windows: late('page') }).found).toBe(true);
    expect(page({ windows: late('kept'), touches: touches(20_000) }).found).toBe(false);
  });
});

describe('the findings', () => {
  const ids = ['KTB8', 'KTB9'];
  const seen = (late: object[]) => ({
    ...{ touches: [], figures: [], undos: [], stopped: [], slowest: 0 },
    windows: [{ name: 'all', late }],
  });
  const about = { seed: 1, step: 'TAB3S12', log: () => {} };
  let root = '';
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('of a run that broke are kept, and only a whole run on other code closes them', () => {
    root = mkdtempSync(join(tmpdir(), 'ktb9-'));
    const [server, ...others] = [
      ...['packages/server/src/experiments', 'packages/server-admin/src/experiments'],
      ...['packages/experiment-rules/src', 'packages/experiments/src'],
      ...['packages/db/migrations/platform', 'packages/db/migrations/tenant'],
    ].map((dir) => join(root, dir)) as [string, ...string[]];
    for (const dir of [server, ...others]) mkdirSync(dir, { recursive: true });
    keepAll(root, ids, { ...about, seen: seen([{ test: 7 }]), readings: {} });
    expect(openFindings(root, ids).same).toMatchObject([
      { kpi: 'KTB9', rule: 'all', step: 'TAB3S12' },
    ]);

    writeFileSync(join(server, 'kept.ts'), 'repaired');
    keepAll(root, ids, { ...about, seen: seen([]), readings: {} });
    expect(openFindings(root, ids).older).toHaveLength(1);
    const readings = { KTB8: { pass: true }, KTB9: { pass: true } };
    keepAll(root, ids, { ...about, seen: seen([]), readings });
    expect(openFindings(root, ids)).toMatchObject({ same: [], older: [] });
    expect(findings(root)).toHaveLength(1);
  });
});

describe('the way to the database', () => {
  const ends: (() => unknown)[] = [];
  afterEach(async () => {
    for (const end of ends.splice(0).reverse()) await end();
  });
  const reach = (port: number) =>
    new Promise<Socket | string>((resolve) => {
      const socket = connect({ port, host: '127.0.0.1' });
      ends.push(() => socket.destroy());
      socket.once('error', (error: NodeJS.ErrnoException) => resolve(String(error.code)));
      socket.once('connect', () => resolve(socket));
    });

  it('relays, drops every connection when it is cut, refuses new ones, and comes back', async () => {
    const server = createServer((socket) => {
      socket.on('error', () => {});
      socket.pipe(socket);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    ends.push(() => server.close());
    const { port } = server.address() as { port: number };
    const proxy = await cutProxy({ host: '127.0.0.1', port });
    ends.push(() => proxy.end());

    const said = async () => {
      const socket = (await reach(proxy.port)) as Socket;
      socket.write('hello');
      expect(String((await once(socket, 'data'))[0])).toBe('hello');
      return socket;
    };
    const open = await said();
    const isClosed = new Promise((resolve) => open.once('close', resolve));
    open.on('error', () => {});
    expect(await proxy.cut()).toBe(1);
    await isClosed;
    expect(await reach(proxy.port)).toBe('ECONNREFUSED');
    await proxy.restore();
    await said();
  });
  it('is that of every address of a database, and changes nothing else', () => {
    const env = {
      DATABASE_URL: 'postgres://u:p@db.local:5432/one?x=1',
      ADMIN_PLATFORM_DATABASE_URL: 'postgres://a:b@db.local/two',
      OTHER: 'postgres://u:p@db.local/one',
    };
    expect(throughPort(env, 4_711)).toEqual({
      DATABASE_URL: 'postgres://u:p@127.0.0.1:4711/one?x=1',
      ADMIN_PLATFORM_DATABASE_URL: 'postgres://a:b@127.0.0.1:4711/two',
    });
  });
});

describe('the run', () => {
  it('has 400 seconds, which can only be shortened', () => {
    expect(DEADLINES_S.times).toBe(400);
    expect(deadlineOf('times', '500')).toBe(400);
    expect(deadlineOf('times', '20')).toBe(20);
  });
  it('knows what other processes use, without its own', () => {
    const stat = (user: number, idle: number) =>
      `cpu  ${user} 0 100 ${idle} 50 0 0 0 0 0\ncpu0 1 1`;
    // 900 hundredths of a second in three seconds are three processors.
    expect(othersUse(stat(1_000, 0), stat(1_900, 300), 0, 3)).toBe(3);
    expect(othersUse(stat(1_000, 0), stat(1_900, 300), 3_000, 3)).toBe(2);
    expect(othersUse(stat(1_000, 0), stat(1_000, 1_200), 10, 3)).toBe(0);
  });
  it('is one for both, with its faults and options', () => {
    expect([KPIS.KTB8.run, KPIS.KTB9.run]).toEqual(['times', 'times']);
    expect(parseArgs(['--only', 'KTB8,KTB9', '--force'])).toMatchObject({
      ...{ kpis: ['KTB8', 'KTB9'], force: true },
    });
    for (const id of ['KTB8', 'KTB9'] as const) {
      for (const fault of KPIS[id].faults) {
        expect(parseArgs(['--only', id, '--fault', fault])).toMatchObject({ kpis: [id], fault });
      }
    }
    expect(parseArgs(['--only', 'KTB8', '--figures', 'given'])).toMatchObject({ figures: 'given' });
  });
  it.each([
    [['--only', 'KTB8', '--fault', 'no-valid-until'], /--fault takes stale-cache with --only KTB8/],
    [['--only', 'KTB8,KTB9', '--fault', 'stale-cache'], /--fault/],
    [['--only', 'KTB9', '--figures', 'given'], /--figures/],
    [['--only', 'KTB8', '--history', '1'], /--history/],
    [['--only', 'KTB7,KTB8', '--force'], /--force goes with/],
    [['--force'], /--force goes with/],
  ])('refuses %j', (argv, why) => {
    expect(() => parseArgs(argv)).toThrow(why);
  });
});
