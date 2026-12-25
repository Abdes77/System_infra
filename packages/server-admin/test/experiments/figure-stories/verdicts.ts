// What the totals say. The numbers were worked out by hand with the formula of design part 43, 5.2:
//
//   q = share of the challenger / (its share + the share of `a`) in the stage of the unit,  w = 4q(1 − q),
//   m = the baseline,  y = the value of the unit (cut)
//   g =  w · (y − m) / q         for a unit of the challenger
//   g = −w · (y − m) / (1 − q)   for a unit of `a`
//   t units, mean G and standard deviation s of g, c challengers, e = 0.025 / c (while watching 0.0125 / c):
//   r² = (−2·ln(2e) + ln(1 − 2·ln(2e))) / 500
//   R  = s · k,  k = √( 2(t·r² + 1) / (t²·r²) · ln(1 + √(t·r² + 1) / (2e)) )
//   lead = G / mean of w,  low = (G − R) / mean of w,  high = (G + R) / mean of w
//
// For `better: 'less'` the sign of G turns. `k` needs only t and e, so the stories share its values:
//
//   e        r²           t     k
//   0.025    0.01587231   388   0.154780
//   0.025    0.01587231   400   0.152366    2(t·r² + 1) / (t²·r²) = 0.0057875, ln(1 + 2.71089 / 0.05) = 4.01128
//   0.0125   0.01900668   300   0.190878
//   0.0125   0.01900668   400   0.164336    0.0056577, ln(1 + 2.93304 / 0.025) = 4.77343
//   0.0125   0.01900668   800   0.116430
//   0.00625  0.02208552   400   0.175425
//
// At 50/50 w is 1 and g is 2(y − m) or −2(y − m): with as many units of both, G is the difference of the means.
import type { Goal, VersionKey } from '@erp/experiments';
import { expect } from 'vitest';
import {
  at,
  crowd,
  dayOf,
  evenly,
  type FigureStory,
  type FiguresHome,
  goal,
  type HandedRow,
  having,
  iso,
  type LeadLike,
  money,
  type PlannedUnit,
  planned,
  settles,
  stage,
  type TestReportLike,
} from './home.ts';

const NEEDS = [
  'put',
  'report',
  'keep',
  'kept',
  'keptVerdicts',
  'drop',
  'end',
  'forget',
] as const satisfies readonly (keyof FiguresHome)[];
type VerdictHome = FiguresHome & Required<Pick<FiguresHome, (typeof NEEDS)[number]>>;

const story = (
  id: string,
  title: string,
  tell: (home: VerdictHome) => Promise<void>,
): FigureStory => ({ id, group: 'verdict', title, run: (home) => tell(having(home, ...NEEDS)) });

type Value = number | null;
type Values = Map<string, Value>;
/** Per goal the value of each unit. */
type Book = Readonly<Record<string, Values>>;

/** Gives the units of each version their values in the order they were seen: `[how many, value]`, all of them. */
function values(
  units: readonly PlannedUnit[],
  per: Partial<Record<VersionKey, readonly (readonly [number, Value])[]>>,
): Values {
  const book: Values = new Map();
  for (const [version, groups] of Object.entries(per)) {
    const own = units.filter((u) => u.version === version);
    const list = groups.flatMap(([n, value]) => Array<Value>(n).fill(value));
    expect(list.length, `the values of ${version}`).toBe(own.length);
    own.forEach((u, i) => {
      book.set(u.unit, list[i] as Value);
    });
  }
  expect(book.size, 'a value for each unit').toBe(units.length);
  return book;
}
const together = (...books: Values[]): Values => new Map(books.flatMap((book) => [...book]));

function answersFrom(home: FiguresHome, id: string, book: Book): void {
  home.answers(id, (key, unit) => book[key]?.get(unit));
}

/** What is not told here is not checked. */
const says = (report: TestReportLike, what: Partial<TestReportLike>): void =>
  expect(report).toMatchObject(what);

/** `digits` behind the point; the working in the comments has as many. */
function leadIs(
  { leads }: TestReportLike,
  key: VersionKey,
  { low, high, lead, ...exact }: Omit<LeadLike, 'enough'>,
  digits: number,
): void {
  const found = leads[key];
  expect(found, `the lead of ${key}`).toBeDefined();
  expect(found?.enough).toBe(true);
  expect(found?.units).toBe(exact.units);
  if (exact.uncutLead === null) expect(found?.uncutLead).toBeNull();
  else expect(found?.uncutLead).toBeCloseTo(exact.uncutLead, digits);
  expect(found?.lead).toBeCloseTo(lead, digits);
  expect(found?.low, 'low').toBeCloseTo(low, digits);
  expect(found?.high, 'high').toBeCloseTo(high, digits);
}

/** The states of the verdicts kept so far, the oldest first. */
const statesOf = async (home: VerdictHome, id: string) =>
  (await home.keptVerdicts(id)).map((v) => v.state);

const missingOf = (report: TestReportLike, key: string): number => report.missing[key] ?? 0;

const keptOf = async (home: VerdictHome, id: string) =>
  [...(await home.kept(id))].sort((x, y) => x.stage - y.stage || x.units - y.units);

export const VERDICTS: readonly FigureStory[] = [
  story('FS11', 'a share over two stages, and a rate: too early, then a winner', async (home) => {
    const early = crowd('ab', 100, { from: at(1) });
    const later = crowd('aaaab', 40, { stage: 2, from: at(5) });
    const units = [...early, ...later];
    const id = await home.open({
      ...evenly,
      stages: [stage(1, 0, { a: 5000, b: 5000 }), stage(2, 5, { a: 8000, b: 2000 })],
      // In `seen_1d` b is far worse. It is only shown, so it decides nothing.
      goals: [goal('chosen_1d'), goal('seen_1d', { role: 'shown' })],
      units,
    });
    answersFrom(home, id, {
      chosen_1d: together(
        values(early, {
          a: [
            [10, 1],
            [90, 0],
          ],
          b: [
            [40, 1],
            [60, 0],
          ],
        }),
        values(later, {
          a: [
            [48, 1],
            [112, 0],
          ],
          b: [
            [24, 1],
            [16, 0],
          ],
        }),
      ),
      seen_1d: values(units, { a: [[260, 1]], b: [[140, 0]] }),
    });
    const before = await home.report(id, at(7));
    says(before, { state: 'running', outcome: null, verdict: 'too_early', winner: null });
    says(before, { waitingFor: 'units', settledUntil: null });
    expect([before.units.a ?? 0, before.units.b ?? 0]).toEqual([0, 0]);
    // 400 units, two goals.
    await settles(home, id, at(7), 800);

    // m = 0.2. (y − m) is 0.8 for a hit and −0.2 for none; the squares are 0.64 and 0.04.
    // Stage 1, q = 0.5, w = 1: a  −2 · (10 − 20) = 20          4 · (10 · 0.64 + 90 · 0.04) = 40
    //                          b   2 · (40 − 20) = 40          4 · (40 · 0.64 + 60 · 0.04) = 112
    // Stage 2, q = 0.2, w = 0.64, for b w / q = 3.2, for a −w / 0.8 = −0.8:
    //                          a  −0.8 · (48 − 32) = −12.8     0.64 · (48 · 0.64 + 112 · 0.04) = 22.528
    //                          b   3.2 · (24 − 8) = 51.2       10.24 · (24 · 0.64 + 16 · 0.04) = 163.84
    // Sums: g 98.4, g² 338.368, w 200 · 1 + 200 · 0.64 = 328, so the mean of w is 0.82.
    // G = 98.4 / 400 = 0.246; lead = 0.246 / 0.82 = 0.3: b is 0.3 ahead in each stage (0.4 to 0.1, 0.6 to 0.3).
    // All stages in one pot would say 64/140 − 58/260 = 0.234.
    // s² = 338.368 / 400 − 0.246² = 0.785404, s = 0.886230; one challenger, e = 0.025: R = s · 0.152366 = 0.135032.
    // low = (0.246 − 0.135032) / 0.82 = 0.1353, high = (0.246 + 0.135032) / 0.82 = 0.4647.
    const lead = { units: 400, lead: 0.3, low: 0.1353, high: 0.4647, uncutLead: null };
    const open = await home.report(id, at(13, 12));
    says(open, { verdict: 'too_early', winner: null, drop: [], waitingFor: 'days', days: 13.5 });
    says(open, { units: { a: 260, b: 140 }, settledUntil: null, leadsDiffer: false });
    leadIs(open, 'b', lead, 3);

    const over = await home.report(id, at(14));
    says(over, { verdict: 'winner', winner: 'b', drop: [], waitingFor: null, days: 14 });
    leadIs(over, 'b', lead, 3);

    // Day 14 begins and nothing else changes: that alone brings the new verdict.
    await home.keep(id, at(13, 12));
    expect(await statesOf(home, id)).toEqual(['too_early']);
    await home.keep(id, at(14));
    expect(await statesOf(home, id)).toEqual(['too_early', 'winner']);

    // A rate, tries and hits a platform told: judged by the sums of all sources and stages. Each of the three
    // parts has 90 tries a version, fewer than the 200 that count; even two of them have 180.
    const part = (no: number, version: VersionKey, hits: number): HandedRow => ({
      ...{ goal: 'clicked', stage: no, version, n: 90 },
      ...{ sum: hits, squares: hits, hits },
    });
    const rate = await home.open({
      ...evenly,
      stages: [stage(1, 0, { a: 5000, b: 5000 }), stage(2, 3, { a: 5000, b: 5000 })],
      goals: [goal('clicked', { measure: 'rate' })],
      units: [],
      delivery: 'outside',
      minDays: 7,
      maxDays: 21,
    });
    await home.put(rate, {
      source: 'ads',
      seq: 1,
      rows: [part(1, 'a', 9), part(1, 'b', 18), part(2, 'a', 9), part(2, 'b', 18)],
    });
    const other = [part(2, 'a', 9), part(2, 'b', 18)];
    // 14 days, but 180 tries.
    says(await home.report(rate, at(14)), { verdict: 'too_early', winner: null });
    // Its last day is day 21, that of this test: with these tries it ends without an answer.
    says(await home.report(rate, at(20, 23)), { verdict: 'too_early', winner: null });
    says(await home.report(rate, at(21)), { verdict: 'undecided', winner: null, drop: [] });
    await home.put(rate, { source: 'search', seq: 1, rows: other });
    // 27 of 270 and 54 of 270, together 81 of 540 = 0.15:
    // z = 0.1 / √(0.15 · 0.85 · 2 / 270) = 0.1 / 0.030732 = 3.25, more than 2.81. Not before day 7.
    says(await home.report(rate, at(6, 23)), { verdict: 'too_early', winner: null });
    says(await home.report(rate, at(7)), { verdict: 'winner', winner: 'b', drop: [] });
  }),

  story('FS12', 'an amount whose two leads differ', async (home) => {
    // Cut at 10,000 and, for the second total, at 40,000: the large ones here pay 60,000.
    const goals = [
      money('paid_1d', { baseline: 2_600, uncutBaseline: 5_600, uncutCapMinor: 40_000 }),
    ];
    // One every ten minutes: from day 1 at 00:00 to day 3 at 18:30.
    const units = crowd('ab', 200, { from: at(1), step: 10 });
    const ofA = [
      [100, 0],
      [80, 4_000],
      [20, 60_000],
    ] as const;

    // As such a result is when it waits for staff.
    // The visitor who became a person is never measured, so nothing waits for it.
    const visitor = planned('b', iso(0, 12), { counted: false });
    const all = [visitor, ...units];
    const id = await home.open({ ...evenly, goals, units: all, state: 'waits', winner: 'b' });
    const book = values(units, {
      a: ofA,
      b: [
        [40, 0],
        [146, 4_000],
        [14, 60_000],
      ],
    });
    // The 161st unit, one of `a` that paid nothing: seen 1,600 minutes after day 1 at 00:00, on day 2.
    const late = units[160] as PlannedUnit;
    expect([late.version, book.get(late.unit)]).toEqual(['a', 0]);
    answersFrom(home, id, { paid_1d: new Map([...book, [late.unit, null]]) });
    expect(await home.measureOnce(id, at(5))).toBe(399);
    // The day before the day of the only unit that still waits, though 239 seen later have their result.
    const partly = await home.report(id, at(5));
    says(partly, { settledUntil: dayOf(1), units: { a: 199, b: 200 } });
    answersFrom(home, id, { paid_1d: book });
    await settles(home, id, at(5, 6), 1);

    // First total: a  80 · 4,000 + 20 · 10,000 = 520,000, mean 2,600; b  146 · 4,000 + 14 · 10,000 = 724,000, mean
    // 3,620. lead = 1,020, which is 0.3923 of the baseline 2,600.
    // Second: a  320,000 + 20 · 40,000 = 1,120,000, mean 5,600; b  584,000 + 14 · 40,000 = 1,144,000, mean 5,720.
    // uncutLead = 120, 0.0214 of 5,600. 0.3923 − 0.0214 = 0.3709 is more than the tolerance 0.1: they differ.
    // Σ(y − m)², in millions: a  100 · 6.76 + 80 · 1.96 + 20 · 54.76 = 1,928; b  40 · 6.76 + 146 · 1.96 + 14 · 54.76
    // = 1,323.2. Together 3,251.2, times 4 is 13,004.8. s² = 13,004.8 / 400 − 1.02² = 31.4716, s = 5,609.96.
    // R = 5,609.96 · 0.152366 = 854.8: low 165.2, high 1,874.8. b has 160 payers, a 100: enough.
    const report = await home.report(id, at(14));
    leadIs(report, 'b', { units: 400, lead: 1_020, low: 165.2, high: 1_874.8, uncutLead: 120 }, 0);
    says(report, { state: 'waits', verdict: 'winner', winner: 'b', leadsDiffer: true, drop: [] });
    // Nothing waits any more: the day of the newest unit.
    says(report, { waitingFor: 'staff', settledUntil: dayOf(3), units: { a: 200, b: 200 } });

    // With ten large ones: first total b  150 · 4,000 + 10 · 10,000 = 700,000, mean 3,500, lead 900; second
    // b  600,000 + 400,000 = 1,000,000, mean 5,000, uncutLead −600. What the cut hides is the opposite: no winner.
    // Σ(y − m)²: b  40 · 6.76 + 150 · 1.96 + 10 · 54.76 = 1,112, with a 3,040, times 4 is 12,160 million.
    // s² = 30.4 − 0.81 = 29.59 million, s = 5,439.67, R = 828.8: low 71.2, above 0 all the same; high 1,728.8.
    const second = crowd('ab', 200, { from: at(1) });
    const hidden = await home.open({ ...evenly, goals, units: second, intakeUntil: iso(20, 12) });
    answersFrom(home, hidden, {
      paid_1d: values(second, {
        a: ofA,
        b: [
          [40, 0],
          [150, 4_000],
          [10, 60_000],
        ],
      }),
    });
    await settles(home, hidden, at(5), 400);
    const early = await home.report(hidden, at(15));
    leadIs(early, 'b', { units: 400, lead: 900, low: 71.2, high: 1_728.8, uncutLead: -600 }, 0);
    says(early, { verdict: 'too_early', winner: null, leadsDiffer: false });
    // Intake ends on day 20 at 12:00 and no unit waits: nothing more will come. That alone, on the same day and
    // with the same totals, brings a new verdict.
    await home.keep(hidden, at(20, 6));
    expect(await statesOf(home, hidden)).toEqual(['too_early']);
    says(await home.report(hidden, at(20, 12)), {
      verdict: 'undecided',
      winner: null,
      waitingFor: null,
    });
    await home.keep(hidden, at(20, 12));
    expect(await statesOf(home, hidden)).toEqual(['too_early', 'undecided']);
  }),

  story('FS13', '3 % missing: too early, and undecided when complete', async (home) => {
    /** 200 units of each version, seen on day 1; of each `gone` never get a value. */
    const openWith = async (gone: number, extra: readonly PlannedUnit[] = []) => {
      const units = crowd('ab', 200, { from: at(1) });
      // Never measured, so its row waits for ever; the test does not.
      const visitor = planned('b', iso(1), { counted: false });
      const id = await home.open({
        ...evenly,
        // Of `seen_1d` all 400 stay missing. It is only shown: the 2 % are those of the winner goal.
        goals: [goal('chosen_1d'), goal('seen_1d', { role: 'shown' })],
        units: [visitor, ...units, ...extra],
        intakeUntil: iso(16),
      });
      const none = 200 - gone;
      const book = values(units, {
        a: [
          [40, 1],
          [none - 40, 0],
          [gone, null],
        ],
        b: [
          [100, 1],
          [none - 100, 0],
          [gone, null],
        ],
      });
      answersFrom(home, id, {
        chosen_1d: new Map([...book, ...extra.map((u) => [u.unit, 0] as const)]),
        seen_1d: new Map([
          ...units.map((u) => [u.unit, null] as const),
          ...extra.map((u) => [u.unit, 0] as const),
        ]),
      });
      expect(await home.measureOnce(id, at(5))).toBe(2 * none);
      // 7 days after the time of the goals, day 2: from day 9 on they are missing. All 400 for `seen_1d`.
      await settles(home, id, at(12), 2 * gone + 400);
      return id;
    };

    // Seen on the last day of intake, so due on day 16 at 10:00.
    const last = planned('a', iso(15, 10));
    const id = await openWith(6, [last]);
    // 12 of 400 are missing: 12 / (388 + 12) = 3 %, more than 2 %.
    // m = 0.2, 194 units each: a  −2 · (40 − 38.8) = −2.4, b  2 · (100 − 38.8) = 122.4: G = 120 / 388 = 0.3093.
    // g²: 4 · (40 · 0.64 + 154 · 0.04) = 127.04, 4 · (100 · 0.64 + 94 · 0.04) = 271.04: s² = 398.08 / 388 − 0.3093² =
    // 0.930327, s = 0.964534, R = s · 0.154780 = 0.1493: low 0.1600, high 0.4586. The leader is proven.
    const open = await home.report(id, at(15));
    leadIs(open, 'b', { units: 388, lead: 0.3093, low: 0.16, high: 0.4586, uncutLead: null }, 3);
    says(open, { verdict: 'too_early', winner: null, units: { a: 194, b: 194 } });
    expect([missingOf(open, 'chosen_1d'), missingOf(open, 'seen_1d')]).toEqual([12, 400]);

    // Intake is over, but one unit still waits: not complete.
    says(await home.report(id, at(16)), { verdict: 'too_early', waitingFor: 'results' });
    await home.keep(id, at(16));
    // One unit, two goals.
    await settles(home, id, at(16, 10), 2);
    // 12 / (389 + 12) = 2.99 %. Nothing more will come.
    const complete = await home.report(id, at(16, 10));
    says(complete, { verdict: 'undecided', winner: null, waitingFor: null });
    says(complete, { units: { a: 195, b: 194 } });
    // What is kept says the same as the report.
    await home.keep(id, at(16, 10));
    expect(await statesOf(home, id)).toEqual(['too_early', 'undecided']);

    // 8 of 400 are 2 %, which is not more than 2 %.
    const few = await home.report(await openWith(4), at(15));
    expect(missingOf(few, 'chosen_1d')).toBe(8);
    says(few, { verdict: 'winner', winner: 'b', units: { a: 196, b: 196 } });
  }),

  story('FS14', 'a version in use is watched by what came after it alone', async (home) => {
    const watchFrom = 8;
    const stages = [
      stage(1, 0, { a: 4000, b: 2000, c: 4000 }),
      // It begins in the moment c comes into use. (TAB3 gives 9 : 1; at 1 : 1 the figures are easier to check.)
      stage(2, watchFrom, { a: 5000, b: 0, c: 5000 }),
    ];
    const guard = (key: string): Goal =>
      goal(key, { role: 'guard', better: 'less', baseline: 0.1 });
    const goals = [money('paid_1d'), guard('refund_1d'), guard('complaint_1d')];
    const common = { ...evenly, stages, goals, minDays: 10 };
    // b was not dropped: that it is judged no more follows from the watching.
    const watching = { state: 'watching', winner: 'c', watchFrom: iso(watchFrom) } as const;
    const none = (units: readonly PlannedUnit[]): Values => new Map(units.map((u) => [u.unit, 0]));

    /** c far ahead before day 8 and worse since then; as many refunds and complaints with each version. */
    const openMain = async (over: typeof watching | { state: 'running' }) => {
      const before = crowd('abcac', 100, { from: at(1) });
      const since = crowd('ac', 200, { stage: 2, from: at(8, 1) });
      const units = [...before, ...since];
      const id = await home.open({ ...common, units, ...over });
      answersFrom(home, id, {
        paid_1d: together(
          values(before, { a: [[200, 2_000]], b: [[100, 2_000]], c: [[200, 9_000]] }),
          values(since, {
            a: [
              [160, 6_000],
              [40, 20_000],
            ],
            c: [
              [160, 4_000],
              [40, 12_000],
            ],
          }),
        ),
        refund_1d: none(units),
        complaint_1d: together(
          values(before, {
            a: [
              [20, 1],
              [180, 0],
            ],
            b: [
              [10, 1],
              [90, 0],
            ],
            c: [
              [20, 1],
              [180, 0],
            ],
          }),
          values(since, {
            a: [
              [20, 1],
              [180, 0],
            ],
            c: [
              [20, 1],
              [180, 0],
            ],
          }),
        ),
      });
      // 900 units, three goals.
      await settles(home, id, at(10), 2_700);
      await home.keep(id, at(14));
      return id;
    };

    // Since day 8, m = 5,000 in both totals. First: a  960,000 + 40 · 10,000 = 1,360,000, mean 6,800; c  640,000 +
    // 400,000 = 1,040,000, mean 5,200: lead −1,600. Second: a  960,000 + 800,000, mean 8,800; c  640,000 + 480,000,
    // mean 5,600: uncutLead −3,200.
    // Σ(y − m)², in millions: a  160 · 1 + 40 · 25 = 1,160, c the same: 2,320, times 4 is 9,280.
    // s² = 9,280 / 400 − 1.6² = 20.64, s = 4,543.13; e = 0.0125 / 1, as only c has a share beside a since then:
    // R = 4,543.13 · 0.164336 = 746.6: low −2,346.6, high −853.4. c is worse, and it is the only one judged.
    const watched = await openMain(watching);
    const report = await home.report(watched, at(14, 12));
    says(report, { state: 'watching', verdict: 'no_better', winner: null, leadsDiffer: false });
    expect(report.drop).toEqual([{ key: 'c', goal: 0 }]);
    expect(Object.keys(report.leads)).toEqual(['c']);
    leadIs(
      report,
      'c',
      { units: 400, lead: -1_600, low: -2_346.6, high: -853.4, uncutLead: -3_200 },
      0,
    );
    // From day 8 at 00:00 to day 14 at 12:00.
    says(report, { days: 6.5 });
    // Of each stage the counts are kept, 2 : 1 : 2 and 1 : 1.
    const counts = [
      { stage: 1, units: 200, counts: { a: 80, b: 40, c: 80 } },
      { stage: 1, units: 400, counts: { a: 160, b: 80, c: 160 } },
      { stage: 2, units: 200, counts: { a: 100, c: 100 } },
      { stage: 2, units: 400, counts: { a: 200, c: 200 } },
    ];
    expect(await keptOf(home, watched)).toMatchObject(counts);

    // The same figures in a test that is not watched. a : c is 1 : 1 in both stages, w = 1.
    // Stage 1: a  200 · 2,000, c  200 · 9,000: 7,000 ahead with 400 units. Both: G = (7,000 · 400 − 1,600 · 400) / 800
    // = 2,700, in the second total (2,800,000 − 1,280,000) / 800 = 1,900.
    // Σ(y − m)² of stage 1: 200 · 9 + 200 · 16 = 5,000 million. s² = 4 · 7,320 / 800 − 2.7² = 29.31, s = 5,413.87; two
    // challengers, e = 0.0125: R = 5,413.87 · 0.116430 = 630.3: low 2,069.7, high 3,330.3.
    // b has what a has in stage 1: lead 0, no better and no worse. 2,700 / 5,000 − 1,900 / 5,000 = 0.16, above 0.1.
    const running = await home.report(await openMain({ state: 'running' }), at(14, 12));
    says(running, { verdict: 'winner', winner: 'c', drop: [], leadsDiffer: true, days: 14.5 });
    leadIs(
      running,
      'c',
      { units: 800, lead: 2_700, low: 2_069.7, high: 3_330.3, uncutLead: 1_900 },
      0,
    );
    expect(running.leads.b?.lead).toBeCloseTo(0, 6);

    // The guard goals and the split. Before day 8: 110 of a, 40 of b, 50 of c at 2 : 1 : 2, a broken split
    // (30²/80 + 0 + 30²/80 = 22.5 with 2 degrees of freedom: p = e^(−11.25) = 0.000013), and a complaint of each of
    // the 110 and of none of the 50. Since then a sound split, and complaints of 10 of 200 and of 50 of 200.
    const odd = crowd('aaaaaaaaaaabbbbccccc', 10, { from: at(1) });
    const even = crowd('ac', 200, { stage: 2, from: at(8, 1) });
    const guarded = await home.open({ ...common, units: [...odd, ...even], ...watching });
    answersFrom(home, guarded, {
      // Every second unit pays 9,000, the same for each version: nobody is ahead.
      paid_1d: together(
        values(odd, {
          a: [
            [55, 0],
            [55, 9_000],
          ],
          b: [
            [20, 0],
            [20, 9_000],
          ],
          c: [
            [25, 0],
            [25, 9_000],
          ],
        }),
        values(even, {
          a: [
            [100, 0],
            [100, 9_000],
          ],
          c: [
            [100, 0],
            [100, 9_000],
          ],
        }),
      ),
      refund_1d: none([...odd, ...even]),
      complaint_1d: together(
        values(odd, { a: [[110, 1]], b: [[40, 0]], c: [[50, 0]] }),
        values(even, {
          a: [
            [10, 1],
            [190, 0],
          ],
          c: [
            [50, 1],
            [150, 0],
          ],
        }),
      ),
    });
    // 600 units, three goals.
    await settles(home, guarded, at(10), 1_800);
    await home.keep(guarded, at(14));
    expect(await keptOf(home, guarded)).toMatchObject([
      { stage: 1, units: 200, counts: { a: 110, b: 40, c: 50 } },
      ...counts.slice(2),
    ]);
    // Since day 8, m = 0.1, less is better: a  −2 · (10 − 20) = 20, c  2 · (50 − 20) = 60: G = 0.2, lead −0.2.
    // g²: 4 · (10 · 0.81 + 190 · 0.01) = 40, 4 · (50 · 0.81 + 150 · 0.01) = 168: s² = 0.52 − 0.04, s = 0.692820.
    // Two guard goals and one challenger, e = 0.0125 / 2: R = s · 0.175425 = 0.1215. −0.2 + 0.1215 is below 0: worse.
    // With the first stage a would be the worse one: G = (80 − 2 · (110 − 11) + 2 · (0 − 5)) / 560 = −0.2286.
    const byGuard = await home.report(guarded, at(14, 12));
    says(byGuard, { verdict: 'no_better', winner: null });
    // 0 is the winner goal, 1 the guard goal `refund_1d`, 2 `complaint_1d`.
    expect(byGuard.drop).toEqual([{ key: 'c', goal: 2 }]);
    expect(byGuard.leads.c?.lead).toBeCloseTo(0, 6);

    // The split since day 8 does count: 150 of a and 50 of c at 1 : 1, 50²/100 + 50²/100 = 50.
    const broken = await home.open({
      ...common,
      units: crowd('aaac', 50, { stage: 2, from: at(8, 1) }),
      ...watching,
    });
    await home.keep(broken, at(9));
    says(await home.report(broken, at(9, 1)), { verdict: 'broken', winner: null, drop: [] });
  }),

  story('FS15', 'a broken split is judged by the first 400 units, not by all 430', async (home) => {
    // By the time they were seen: 200 with 110 of a, 200 with 130 of a, then 30 of b.
    const units = [
      ...crowd('aaaaaaaaaaabbbbbbbbb', 10, { from: at(1) }),
      ...crowd('aaaaaaaaaaaaabbbbbbb', 10, { from: at(1, 4) }),
      ...crowd('b', 30, { from: at(1, 8) }),
    ];
    // Visitors who became a person: the person is among the 430, they count no more.
    const visitors = crowd('b', 15, { from: at(0, 12) }).map((u) => ({ ...u, counted: false }));
    const id = await home.open({
      ...evenly,
      goals: [goal('chosen_1d')],
      // Told from the last to the first: the order of the rows says nothing.
      units: [...visitors, ...units].reverse(),
    });
    expect(await home.kept(id)).toEqual([]);
    says(await home.report(id, at(2)), { verdict: 'too_early' });

    // 200: 110 to 90, 10²/100 · 2 = 2, sound. 400: 240 to 160, 40²/200 · 2 = 16 with one degree of freedom:
    // p = 0.00006, below 0.0001. All 430: 240 to 190, 25²/215 · 2 = 5.8, p = 0.016: that would say nothing.
    const kept = [
      { stage: 1, units: 200, counts: { a: 110, b: 90 } },
      { stage: 1, units: 400, counts: { a: 240, b: 160 } },
    ];
    await home.keep(id, at(2));
    expect(await keptOf(home, id)).toEqual(kept);
    says(await home.report(id, at(2)), {
      verdict: 'broken',
      winner: null,
      drop: [],
      waitingFor: null,
    });
    expect((await home.keptVerdicts(id)).map((v) => v.state)).toEqual(['broken']);

    // Once each.
    await home.keep(id, at(2, 1));
    expect(await keptOf(home, id)).toEqual(kept);
    expect(await home.keptVerdicts(id)).toHaveLength(1);
  }),

  story('FS16', 'a test stopped on day 5 stands still', async (home) => {
    /** 100 units of each version seen on day 1, one of a on day 4; read after 48 hours. Stopped on day 5. */
    const stopped = async () => {
      const units = crowd('ab', 100, { from: at(1) });
      const last = planned('a', iso(4));
      const id = await home.open({
        ...evenly,
        goals: [money('paid_2d', { afterHours: 48, baseline: 6_000, uncutBaseline: 6_000 })],
        units: [...units, last],
      });
      const book = values(units, { a: [[100, 4_000]], b: [[100, 8_000]] });
      answersFrom(home, id, { paid_2d: new Map([...book, [last.unit, 4_000]]) });
      await settles(home, id, at(4, 12), 200);
      says(await home.report(id, at(4, 12)), {
        verdict: 'too_early',
        waitingFor: 'days',
        days: 4.5,
      });
      await home.keep(id, at(4, 12));
      await home.end(id, at(5));
      return { id, last };
    };
    // m = 6,000: a  −2 · (4,000 − 6,000) = 4,000, b  2 · (8,000 − 6,000) = 4,000. Every g is 4,000, so s and R are 0:
    // the lead 4,000 is proven, and on day 14 it would name b. The test never saw day 14.
    const lead = { units: 200, lead: 4_000, low: 4_000, high: 4_000, uncutLead: 4_000 };
    const stands = (report: TestReportLike, settledUntil?: string | null) => {
      says(report, { state: 'ended', outcome: 'stopped', verdict: 'too_early', winner: null });
      says(report, { drop: [], leadsDiffer: false, days: 5, waitingFor: null });
      if (settledUntil !== undefined) says(report, { settledUntil });
      says(report, { units: { a: 100, b: 100 } });
      leadIs(report, 'b', lead, 3);
    };

    const { id, last } = await stopped();
    stands(await home.report(id, at(5)));
    // The tick closes the figures. The unit of day 4 waits for its result: all is settled up to day 3.
    await home.keep(id, at(5, 0, 10));
    stands(await home.report(id, at(20)), dayOf(3));
    // It was due on day 6. An ended test is not measured.
    expect(await home.measureOnce(id, at(20))).toBe(0);
    await home.keep(id, at(20));
    stands(await home.report(id, at(20)), dayOf(3));
    await home.forget(id);
    expect(await home.unit(id, last.unit)).toBeNull();
    stands(await home.report(id, at(40)), dayOf(3));

    // One whose units were gone before a tick closed its figures: the verdict kept on day 4 speaks.
    const { id: unclosed } = await stopped();
    await home.forget(unclosed);
    stands(await home.report(unclosed, at(40)), null);
  }),

  story('FS17', 'a drop brings a new verdict although no total changed', async (home) => {
    const units = crowd('abcac', 100, { from: at(1) });
    const id = await home.open({
      ...evenly,
      stages: [stage(1, 0, { a: 4000, b: 2000, c: 4000 })],
      goals: [goal('chosen_1d')],
      units,
    });
    answersFrom(home, id, {
      chosen_1d: values(units, {
        a: [
          [80, 1],
          [120, 0],
        ],
        b: [
          [5, 1],
          [95, 0],
        ],
        c: [
          [90, 1],
          [110, 0],
        ],
      }),
    });
    const none = { state: 'too_early', winner: null, drop: [], leadsDiffer: false };
    const kept: unknown[] = [none];
    await home.keep(id, at(3));
    expect(await home.keptVerdicts(id)).toEqual(kept);
    // From here to the drop only the results are new: no other day, no other unit.
    await settles(home, id, at(3), 500);
    const totals = await home.totals(id);

    // m = 0.2, two challengers: e = 0.025 / 2 = 0.0125.
    // b: q = 2 / 6, w = 8 / 9; b  8/3 · (5 − 20) = −40, a  −4/3 · (80 − 40) = −53.33: G = −93.33 / 300 = −0.3111.
    // g²: 64/9 · (5 · 0.64 + 95 · 0.04) = 49.78, 16/9 · (80 · 0.64 + 120 · 0.04) = 99.56: s² = 0.497778 − 0.096790,
    // s = 0.633236, R = s · 0.190878 = 0.120871. Divided by 8 / 9: lead −0.35, low −0.4860, high −0.2140: worse.
    const ofB = { units: 300, lead: -0.35, low: -0.486, high: -0.214, uncutLead: null };
    // c: q = 0.5; c  2 · (90 − 40) = 100, a  −2 · (80 − 40) = −80: G = 20 / 400 = 0.05.
    // g²: 4 · (90 · 0.64 + 110 · 0.04) = 248, 4 · 56 = 224: s² = 1.18 − 0.0025, s = 1.085127, R = s · 0.164336 =
    // 0.178325: low −0.1283, high 0.2283: nothing is shown. With e = 0.025 low would be 0.05 − 0.1653 = −0.1153.
    const ofC = { units: 400, lead: 0.05, low: -0.1283, high: 0.2283, uncutLead: null };
    const first = await home.report(id, at(3, 10));
    says(first, { verdict: 'too_early', drop: [{ key: 'b', goal: 0 }], waitingFor: 'units' });
    leadIs(first, 'b', ofB, 3);
    leadIs(first, 'c', ofC, 3);

    kept.push({ ...none, drop: [{ key: 'b', goal: 0 }] });
    await home.keep(id, at(3, 10));
    expect(await home.keptVerdicts(id)).toEqual(kept);

    // On the same day, without a new unit.
    await home.drop(id, 'b', at(3, 10, 10));
    await home.keep(id, at(3, 10, 20));
    kept.push(none);
    expect(await home.keptVerdicts(id)).toEqual(kept);
    const second = await home.report(id, at(3, 10, 20));
    says(second, { verdict: 'too_early', winner: null, waitingFor: 'units' });
    expect(second.drop).toEqual([]);
    // b is judged no more; c is held to the bound of a test that began with two challengers.
    expect(Object.keys(second.leads)).toEqual(['c']);
    leadIs(second, 'c', ofC, 3);

    // A new day brings the same verdict: nothing to keep.
    await home.keep(id, at(4, 10));
    expect(await home.keptVerdicts(id)).toEqual(kept);

    await home.drop(id, 'c', at(4, 10, 10));
    await home.keep(id, at(4, 10, 20));
    kept.push({ ...none, state: 'no_better' });
    expect(await home.keptVerdicts(id)).toEqual(kept);
    const last = await home.report(id, at(4, 10, 20));
    says(last, { state: 'running', verdict: 'no_better', winner: null, waitingFor: null });
    expect([last.drop, last.leads]).toEqual([[], {}]);
    const plain = (rows: typeof totals) => rows.map((r) => JSON.stringify(r)).sort();
    expect(plain(await home.totals(id)), 'no total changed').toEqual(plain(totals));
  }),
];
