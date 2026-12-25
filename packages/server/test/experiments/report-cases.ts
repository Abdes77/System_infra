// What the stories FS11 to FS17 cannot show of a report and of the verdicts that are kept (TAB2S04c), told once for
// both homes: report.test.ts of the staff side and tenant-report.test.ts connect themselves through `ReportHome`.
import { newId } from '@erp/db/id';
import type { Json } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import type { Reading, TestReport, TestRow, TotalRow } from '@erp/server/experiments';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  at,
  crowd,
  evenly,
  goal,
  iso,
  money,
  type PlannedUnit,
  planned,
  stage,
} from '../../../server-admin/test/experiments/figure-stories/home.ts';
import { answerMeasured } from './measured-kinds.ts';
import { droppedRow, type StoredEvent } from './planted-tests.ts';
import { AHEAD, chose, type Handed, MOVES, moveOf, ONE_WORSE, THREE } from './report-as-verdict.ts';

export interface ReportHome {
  /** The kind of this home whose units are measured. */
  measured: string;
  /** Stores a test as it is given; without `kind` its results are handed in. */
  open(over: Partial<TestRow>): Promise<string>;
  read(id: string): Promise<TestRow | null>;
  /** Writes values into its row, past the moves. */
  change(id: string, over: Partial<TestRow>): Promise<void>;
  plant(id: string, units: readonly PlannedUnit[]): Promise<void>;
  /** `n` counted units of stage 1, a and b in turn, a second apart from day 1 on; the last is stored first. */
  plantMany(id: string, n: number): Promise<void>;
  /** Stores a total of the engine, unchecked. */
  plantTotal(id: string, row: TotalRow): Promise<void>;
  put(id: string, source: string, rows: readonly Handed[]): Promise<void>;
  /** One slice of due units; answers how many it settled. */
  slice(id: string, now: Date, size?: number): Promise<number>;
  /** `between` runs after every statement of the report. */
  report(id: string, now: Date, between?: () => Promise<unknown>): Promise<TestReport>;
  figures(id: string): Promise<readonly TotalRow[]>;
  /** `dies`: its process dies before the second write. */
  keep(
    id: string,
    now: Date,
    opts?: { dies?: boolean },
  ): Promise<{ reading: Reading | null; kept: boolean }>;
  openFor(now: Date): Promise<string[]>;
  events(id: string): Promise<StoredEvent[]>;
  /** Stores an event `verdict` as a process with another clock did: its id is above every id made here. */
  plantVerdict(id: string, detail: Json, at: string): Promise<void>;
  stop(id: string, now: Date): Promise<void>;
  /** Deletes the units of a test that ended, as the tick does. */
  purge(id: string): Promise<void>;
}

const NONE = { state: 'too_early', winner: null, drop: [], leadsDiffer: false };
const WON = { ...NONE, state: 'winner', winner: 'b' };
const CHOSEN: Partial<TestRow> = { ...evenly, goals: [goal('chosen_1d')] };
const RUN_MS = 60_000;
/** A millisecond after `time`. */
const later = (time: string): string => new Date(Date.parse(time) + 1).toISOString();

export function tellReportCases(connect: () => ReportHome): void {
  let home: ReportHome;
  const reports: string[] = [];
  beforeEach(() => {
    home = connect();
    reports.length = 0;
    resetReportThrottle();
    vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      reports.push(init.body);
      return new Response();
    });
  });
  afterEach(async () => {
    await settleReports();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  /** A test whose units the engine measures; `value`: what each unit gives, by its version. */
  async function measured(
    units: readonly PlannedUnit[],
    value: (unit: PlannedUnit) => number | null,
    over: Partial<TestRow> = {},
  ): Promise<string> {
    const id = await home.open({ ...CHOSEN, kind: home.measured, ...over });
    await home.plant(id, units);
    const byName = new Map(units.map((unit) => [unit.unit, value(unit)]));
    answerMeasured(byName.keys(), (_goal, unit) => byName.get(unit));
    return id;
  }
  const handed = async (rows: readonly Handed[], over: Partial<TestRow> = {}): Promise<string> => {
    const id = await home.open({ ...CHOSEN, ...over });
    await home.put(id, 'account', rows);
    return id;
  };
  const eventsOf = async (id: string, name: string) =>
    (await home.events(id)).filter(({ event }) => event === name);
  const verdicts = async (id: string) => (await eventsOf(id, 'verdict')).map((e) => e.detail);

  describe('nextMove takes the report as a verdict', () => {
    it.each(MOVES)('$what', async ({ test, rows, says, move }) => {
      const report = await home.report(await handed(rows, test), at(14));
      expect(report).toMatchObject(says);
      expect(moveOf(report, at(14))).toEqual(move);
    });

    it('and says nothing of a version that is dropped, or in a stage that has just begun', async () => {
      const id = await handed(ONE_WORSE, THREE);
      await home.change(id, droppedRow((await home.read(id)) as TestRow, 'b', at(3)));
      const report = await home.report(id, at(3, 1));
      expect(report).toMatchObject({ verdict: 'too_early', drop: [], waitingFor: 'units' });
      expect(Object.keys(report.leads)).toEqual(['c']);
      expect(moveOf(report, at(3, 1), { dropped: ['b'] })).toEqual({ do: 'stay' });
    });
  });

  describe('waitingFor', () => {
    const waits = async (id: string, now: Date) => (await home.report(id, now)).waitingFor;

    it('staff, units, days, and null for a verdict that is final', async () => {
      expect(await waits(await handed(AHEAD, { state: 'waits', winner: 'b' }), at(14))).toBe(
        'staff',
      );
      const id = await handed(AHEAD);
      expect(await waits(id, at(13, 23))).toBe('days');
      expect(await waits(id, at(14))).toBeNull();
      expect(await waits(await handed([chose('a', 90, 18), chose('b', 90, 22)]), at(14))).toBe(
        'units',
      );
    });

    it('results, while a unit is due after intake is over; then null', async () => {
      const id = await measured([planned('a', iso(19, 12)), planned('b', iso(19, 13))], () => 1);
      expect(await waits(id, at(19, 23))).toBe('units');
      expect(await waits(id, at(20))).toBe('results');
      expect(await home.slice(id, at(21))).toBe(2);
      expect(await home.report(id, at(21))).toMatchObject({
        verdict: 'undecided',
        waitingFor: null,
        units: { a: 1, b: 1 },
      });
    });
  });

  it('a test without any total is too early with no leads, also one that has units', async () => {
    for (const id of [
      await home.open(CHOSEN),
      await measured(crowd('ab', 5, { from: at(1) }), () => 1),
      await handed([]),
    ]) {
      expect(await home.report(id, at(3))).toMatchObject({
        verdict: 'too_early',
        winner: null,
        drop: [],
        units: { a: 0, b: 0 },
        waitingFor: 'units',
        days: 3,
      });
      expect((await home.report(id, at(3))).leads).toEqual({});
    }
  });

  it('a test nobody knows is not found', async () => {
    for (const id of [newId(), 'no id']) {
      const asks = [
        () => home.report(id, at(1)),
        () => home.figures(id),
        () => home.keep(id, at(1)),
      ];
      for (const ask of asks) await expect(ask()).rejects.toMatchObject({ code: 'not_found' });
    }
  });

  describe('an ended test stands still', () => {
    /** b is proven ahead from day 2 on; one unit of day 4 still waits when the test is stopped on day 5. */
    async function stopped(): Promise<string> {
      const units = [...crowd('ab', 100, { from: at(1) }), planned('a', iso(4, 12))];
      const id = await measured(units, ({ version }) => (version === 'a' ? 4_000 : 8_000), {
        goals: [money('paid_1d')],
      });
      expect(await home.slice(id, at(4))).toBe(200);
      await home.keep(id, at(4));
      await home.stop(id, at(5));
      return id;
    }

    it('with its figures closed: on the day, 20 days later, and without its units', async () => {
      const id = await stopped();
      const onTheDay = await home.report(id, at(5));
      expect(onTheDay).toMatchObject({
        state: 'ended',
        outcome: 'stopped',
        verdict: 'too_early',
        days: 5,
        units: { a: 100, b: 100 },
        settledUntil: iso(3).slice(0, 10),
        waitingFor: null,
      });
      expect(onTheDay.leads.b?.lead).toBeCloseTo(4_000, 3);
      expect(await home.openFor(at(5, 1))).toContain(id);

      const { rev } = (await home.read(id)) as TestRow;
      expect(await home.keep(id, at(6))).toMatchObject({
        kept: true,
        reading: { days: 5, complete: false },
      });
      expect(await home.keep(id, at(7))).toMatchObject({ kept: false, reading: { days: 5 } });
      const closed = { ...NONE, days: 5, complete: false, settledUntil: iso(3).slice(0, 10) };
      expect(await eventsOf(id, 'figures_closed')).toEqual([
        { event: 'figures_closed', detail: closed, origin: 'watch', at: iso(5) },
      ]);
      expect(await verdicts(id)).toEqual([NONE]);
      expect((await home.read(id))?.rev).toBe(rev);
      expect(await home.openFor(at(5, 1))).not.toContain(id);

      expect(await home.report(id, at(25))).toEqual(onTheDay);
      await home.purge(id);
      expect(await home.report(id, at(40))).toEqual(onTheDay);
    });

    it('without them closed: the same but for settledUntil', async () => {
      const id = await stopped();
      const onTheDay = await home.report(id, at(5));
      expect(await home.report(id, at(25))).toEqual(onTheDay);
      // From then on its units are deleted slice by slice: the ones that are left say nothing, or the report would
      // call a day settled as soon as the unit that waits is gone.
      expect(await home.report(id, at(36))).toEqual({ ...onTheDay, settledUntil: null });
      await home.purge(id);
      expect(await home.report(id, at(40))).toEqual({ ...onTheDay, settledUntil: null });
      // 30 days after the end nobody asks for it any more, and what is left of its units closes nothing.
      expect(await home.openFor(at(34, 23))).toContain(id);
      expect(await home.openFor(at(35, 1))).not.toContain(id);
      expect(await home.keep(id, at(40))).toMatchObject({
        kept: false,
        reading: { verdict: NONE },
      });
      expect(await eventsOf(id, 'figures_closed')).toEqual([]);
    });

    it('also when totals were handed in after its last kept verdict', async () => {
      const id = await handed([chose('a', 10, 1), chose('b', 10, 1)]);
      await home.keep(id, at(13));
      await home.put(id, 'account', AHEAD);
      await home.stop(id, at(14));
      const onTheDay = await home.report(id, at(14));
      expect(onTheDay).toMatchObject({ verdict: 'winner', winner: 'b', days: 14 });
      await home.keep(id, at(14, 1));
      expect(await home.report(id, at(20))).toEqual(onTheDay);
    });
  });

  it(
    'a kind that watches itself is told like the engine, from the totals of 300 sources',
    async () => {
      const both = [
        await home.open({ ...CHOSEN, watchedBy: 'kind' }),
        await home.open({ ...CHOSEN, watchedBy: 'engine' }),
      ];
      const sources = Array.from({ length: 300 }, (_, i) => `account ${i}`);
      for (const id of both) {
        for (let i = 0; i < sources.length; i += 10) {
          await Promise.all(
            sources
              .slice(i, i + 10)
              .map((source) => home.put(id, source, [chose('a', 2, 0), chose('b', 3, 1)])),
          );
        }
      }
      const [byKind, byEngine] = await Promise.all(both.map((id) => home.report(id, at(14))));
      expect(byKind).toEqual(byEngine);
      expect(byKind).toMatchObject({ verdict: 'winner', winner: 'b', units: { a: 600, b: 900 } });
      expect(await home.figures(both[0] as string)).toEqual([
        chose('a', 600, 0),
        chose('b', 900, 300),
      ]);
      for (const id of both) {
        expect((await home.keep(id, at(14))).kept).toBe(true);
        expect(await verdicts(id)).toEqual([WON]);
      }
    },
    RUN_MS,
  );

  describe('a verdict', () => {
    it('that stays the same keeps no second event, and leaves the row as it is', async () => {
      const id = await handed(AHEAD);
      const before = await home.read(id);
      expect(await home.keep(id, at(3))).toMatchObject({ kept: true, reading: { verdict: NONE } });
      await home.put(id, 'other', [chose('b', 10, 9)]);
      expect((await home.keep(id, at(5))).kept).toBe(false);
      // Four members and no lead, however many totals there are.
      expect(await home.events(id)).toEqual([
        { event: 'verdict', detail: NONE, origin: 'watch', at: iso(3) },
      ]);
      expect((await home.keep(id, at(14))).kept).toBe(true);
      expect(await verdicts(id)).toEqual([NONE, WON]);
      expect(await home.read(id)).toEqual(before);
    });

    it('is a new one after a drop, although no total changed', async () => {
      const id = await handed(ONE_WORSE, THREE);
      await home.keep(id, at(3));
      const totals = await home.figures(id);
      await home.change(id, droppedRow((await home.read(id)) as TestRow, 'b', at(3, 1)));
      expect((await home.keep(id, at(3, 1, 10))).kept).toBe(true);
      expect((await home.keep(id, at(3, 1, 20))).kept).toBe(false);
      expect(await verdicts(id)).toEqual([{ ...NONE, drop: [{ key: 'b', goal: 0 }] }, NONE]);
      expect(await home.figures(id)).toEqual(totals);
    });

    it('of a watched test hears nothing of the stages before', async () => {
      const id = await handed(AHEAD, { minDays: 7 });
      await home.keep(id, at(8));
      const { stages, rev } = (await home.read(id)) as TestRow;
      await home.change(id, {
        state: 'watching',
        winner: 'b',
        watchFrom: iso(8),
        stages: [...stages, stage(2, 8, { a: 1000, b: 9000 })],
        rev: rev + 1,
      });
      // The winner has just come into use.
      const begun = await home.report(id, at(8, 12));
      expect(begun).toMatchObject({ verdict: 'too_early', days: 0.5, waitingFor: 'units' });
      expect(begun.leads).toEqual({});
      await home.keep(id, at(8, 12));

      await home.put(id, 'account', [...AHEAD, chose('a', 200, 100, 2), chose('b', 1800, 180, 2)]);
      const report = await home.report(id, at(10));
      expect(report).toMatchObject({ verdict: 'no_better', drop: [{ key: 'b', goal: 0 }] });
      expect(report.leads.b).toMatchObject({ units: 2000 });
      expect(report.leads.b?.lead).toBeCloseTo(-0.4, 6);
      const watched = { state: 'watching', applied: { by: 'ai', winner: 'b' } } as const;
      expect(moveOf(report, at(10), watched)).toEqual({ do: 'return', code: 'worse:0' });
      await home.keep(id, at(10));
      expect(await verdicts(id)).toEqual([
        WON,
        NONE,
        { ...NONE, state: 'no_better', drop: [{ key: 'b', goal: 0 }] },
      ]);
    });

    it('told by a process whose clock is behind is the newest all the same', async () => {
      const id = await handed([chose('a', 1, 0)]);
      await home.keep(id, at(16));
      await home.put(id, 'account', AHEAD);
      expect((await home.keep(id, at(15))).kept).toBe(true);
      expect((await home.keep(id, at(15))).kept).toBe(false);
      expect((await eventsOf(id, 'verdict')).map((e) => [e.at, e.detail])).toEqual([
        [iso(16), NONE],
        // After it and not beside it: of two at one moment the ids would say which is newer.
        [later(iso(16)), WON],
      ]);
    });

    it('is the newest also after one of a process whose clock is ahead, until the end and after it', async () => {
      const id = await measured(crowd('ab', 100, { from: at(1) }), () => 1);
      await home.plantVerdict(id, WON, iso(3));
      expect(await home.keep(id, at(3))).toMatchObject({ kept: true, reading: { verdict: NONE } });
      expect((await home.keep(id, at(3))).kept).toBe(false);
      expect(await verdicts(id)).toEqual([WON, NONE]);
      // Ended at the moment of the first one, and never closed.
      await home.stop(id, at(3));
      await home.purge(id);
      expect(await home.report(id, at(40))).toMatchObject({ verdict: 'too_early', winner: null });
    });
  });

  it('ten calls at once keep one of each', async () => {
    const id = await measured(crowd('ab', 200, { from: at(1) }), () => 1);
    const answers = await Promise.all(Array.from({ length: 10 }, () => home.keep(id, at(2))));
    expect(answers.filter(({ kept }) => kept)).toHaveLength(1);
    const names = (await home.events(id)).map(({ event }) => event);
    expect(names).toEqual(['split_counts', 'split_counts', 'verdict']);
    await home.stop(id, at(5));
    await Promise.all(Array.from({ length: 10 }, () => home.keep(id, at(5, 1))));
    expect(await eventsOf(id, 'figures_closed')).toHaveLength(1);
  });

  it('a call whose process dies between two events leaves neither', async () => {
    const id = await measured(crowd('ab', 100, { from: at(1) }), () => 1);
    await expect(home.keep(id, at(2), { dies: true })).rejects.toThrow('the process died');
    expect((await home.events(id)).filter(({ origin }) => origin === 'watch')).toEqual([]);
    expect((await home.keep(id, at(2))).kept).toBe(true);
    expect(await home.events(id)).toHaveLength(2);
  });

  describe('a slice of units committed while the report reads', () => {
    const paid = { goals: [money('paid_1d')] };
    const value = ({ version }: PlannedUnit) => (version === 'a' ? 4_000 : 8_000);

    it('is in the report as a whole or not at all', async () => {
      const id = await measured(crowd('ab', 200, { from: at(1) }), value, paid);
      expect(await home.slice(id, at(3), 100)).toBe(100);
      const before = await home.report(id, at(3));
      expect(await home.report(id, at(3), () => home.slice(id, at(3), 100))).toEqual(before);
      const after = await home.report(id, at(3));
      expect(after.units).not.toEqual(before.units);
      expect(after.leads.b?.uncutLead).toBeCloseTo(4_000, 3);
    });

    it('never leaves two totals of other units, in 20 slices beside the reports', async () => {
      const id = await measured(crowd('ab', 500, { from: at(1) }), value, paid);
      let left = true;
      const slices = (async () => {
        for (let i = 0; i < 20; i += 1) expect(await home.slice(id, at(3), 50)).toBe(50);
        left = false;
      })();
      while (left) {
        const { leads, units } = await home.report(id, at(3));
        if (!leads.b) continue;
        expect(leads.b.uncutLead).toBeCloseTo(4_000, 3);
        expect(leads.b.units).toBe((units.a ?? 0) + (units.b ?? 0));
      }
      await slices;
      expect((await home.report(id, at(3))).units).toEqual({ a: 500, b: 500 });
    });
  });

  describe('the split of a stage', () => {
    it('that jumps from 150 to 900 units is kept at 200, 400 and 800, by the first ones seen', async () => {
      const units = [
        ...crowd('aab', 100, { from: at(1) }),
        ...crowd('abbbb', 120, { from: at(1, 12) }),
      ];
      expect(units).toHaveLength(900);
      const id = await measured(units.slice(0, 150), () => 1);
      await home.keep(id, at(2));
      expect(await eventsOf(id, 'split_counts')).toEqual([]);
      const visitors = crowd('b', 60, { from: at(0) }).map((unit) => ({ ...unit, counted: false }));
      await home.plant(id, [...units.slice(150), ...visitors].reverse());
      await home.keep(id, at(3));
      await home.keep(id, at(3, 1));
      const first = (size: number) => {
        const seen = units.slice(0, size).map((unit) => unit.version);
        const a = seen.filter((version) => version === 'a').length;
        return { stage: 1, units: size, counts: { a, b: size - a } };
      };
      const kept = await eventsOf(id, 'split_counts');
      expect(kept.map(({ detail }) => detail)).toEqual([200, 400, 800].map(first));
      expect(kept.map((event) => event.origin)).toEqual(['watch', 'watch', 'watch']);
    });

    it('of 100,000 units is read and kept in less than a second', { timeout: RUN_MS }, async () => {
      const id = await home.open({ ...CHOSEN, kind: home.measured });
      await home.plantMany(id, 100_000);
      const began = performance.now();
      expect((await home.keep(id, at(3))).kept).toBe(true);
      const took = performance.now() - began;
      const sizes = Array.from({ length: 9 }, (_, i) => 200 * 2 ** i);
      expect((await eventsOf(id, 'split_counts')).map(({ detail }) => detail)).toEqual(
        sizes.map((units) => ({ stage: 1, units, counts: { a: units / 2, b: units / 2 } })),
      );
      expect(took).toBeLessThan(1_000);
    });
  });

  it('a figure the rules refuse is reported by its path, and nothing is kept', async () => {
    const id = await measured(crowd('ab', 100, { from: at(1) }), () => 1);
    // Four units with the value 1 have four squares.
    await home.plantTotal(id, { ...chose('b', 4, 4), squares: 1 });
    const path = 'stages[0].totals.b.squares';
    expect(await home.keep(id, at(2))).toEqual({ reading: null, kept: false });
    expect((await home.events(id)).filter(({ origin }) => origin === 'watch')).toEqual([]);
    await settleReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain(home.measured);
    expect(reports[0]).toContain(path);
    expect(reports[0]).not.toContain(id);
    await expect(home.report(id, at(2))).rejects.toMatchObject({
      name: 'ExperimentError',
      code: 'invalid',
      issues: [{ path, code: 'figure' }],
    });
  });

  it('openForVerdict names the open tests, no draft', async () => {
    const draft = { state: 'draft', startedAt: null, intakeUntil: null } as const;
    const ids = await Promise.all([
      home.open(CHOSEN),
      home.open({ ...CHOSEN, state: 'waits', winner: 'b' }),
      home.open({ ...CHOSEN, state: 'watching', winner: 'b', watchFrom: iso(2) }),
      home.open({ ...CHOSEN, ...draft }),
    ]);
    const found = await home.openFor(at(3));
    expect(ids.map((id) => found.includes(id))).toEqual([true, true, true, false]);
    expect(found).toEqual([...found].sort());
    const id = ids[3] as string;
    expect((await home.keep(id, at(3))).kept).toBe(false);
    expect(await home.events(id)).toEqual([]);
  });
}
