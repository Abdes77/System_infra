// @vitest-environment node
// `nextStep` over generated trials: when it goes forward everything the design asks for holds, and a
// second tick moves nothing. `stageMost` over every mean in whole percent.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type FigureStage,
  harm,
  harmOfTenants,
  type NextStep,
  nextStep,
  STAGES,
  type StageFacts,
  shouldReturn,
  stageMost,
} from '../src/index.ts';
import { load } from './cases/load.ts';

const starts = load('starts.json');
const start = (name: string, set: Partial<StageFacts> = {}): StageFacts => ({
  ...(starts.stageFacts[name] as StageFacts),
  ...set,
});
const HOUR_MS = 3_600_000;
const NOW = Date.parse(start('cases1').now);
const ago = (hours: number) => new Date(NOW - hours * HOUR_MS).toISOString();
const hoursSince = (time: string) => (NOW - Date.parse(time)) / HOUR_MS;

/** Mostly true, so that all conditions often hold together. */
const mostly = fc.integer({ min: 0, max: 9 }).map((n) => n > 0);
/** Grades of one version: `n` of them, each `grade`, with a spread. */
const grades = fc
  .record({ n: fc.constantFrom(0, 40, 49, 50, 60, 100, 200), grade: fc.constantFrom(3, 4, 4, 4) })
  .map(({ n, grade }) => ({ n, sum: n * grade, squares: n * (grade * grade + 1) }));
const totals = fc.record({ new: grades, old: grades });
const changes = fc
  .record({ n: fc.constantFrom(14, 15, 40), mean: fc.constantFrom(0, 0, 0, 0.3) })
  .map(({ n, mean }) => Array.from({ length: n }, (_, i) => mean + (i % 3) / 10));
const common = {
  stage: fc.constantFrom(1 as const, 2 as const, 3 as const, 4 as const),
  stageHours: fc.constantFrom(0, 23, 24, 48, 72, 168, 240, 336, 720, 1440),
  hoursBefore: fc.constantFrom(0, 100, 500, 2000),
  minutesAgo: fc.constantFrom(-1, 0, 1, 1, 1, 30, 31),
  limitsComplete: mostly,
  frozen: mostly.map((is) => !is),
  full: fc.boolean(),
  unitsOpen: fc.nat({ max: 1 }),
  verdict: fc.constantFrom('new' as const, 'old' as const, 'none' as const, null),
  mode: fc.constantFrom('apply' as const, 'show' as const),
};
const caseTrial = fc
  .record({
    ...common,
    after: fc.constantFrom(12, 48, 72),
    stages: fc.tuple(totals, totals, totals, totals),
  })
  .map(({ stageHours, hoursBefore, minutesAgo, after, stages, ...set }): StageFacts => {
    const base = start('cases1');
    return {
      ...base,
      ...set,
      stageSince: ago(stageHours),
      trialSince: ago(stageHours + hoursBefore),
      readAt: ago(minutesAgo / 60),
      figures: base.figures.map((figure) =>
        figure.early
          ? {
              ...figure,
              after,
              stages: stages
                .slice(0, set.stage)
                .map(
                  (s, i): FigureStage => ({ stage: (i + 1) as 1 | 2 | 3 | 4, share: 0.5, ...s }),
                ),
            }
          : figure,
      ),
    };
  });
const tenantTrial = fc
  .record({ ...common, new: changes, old: changes })
  .map(({ stageHours, hoursBefore, minutesAgo, new: ofNew, old, ...set }): StageFacts => {
    const base = start('tenants2');
    // In stage 1 the caller has no comparison to hand in.
    const lists = set.stage === 1 ? { new: [], old: [] } : { new: ofNew, old };
    return {
      ...base,
      ...set,
      stageSince: ago(stageHours),
      trialSince: ago(stageHours + hoursBefore),
      readAt: ago(minutesAgo / 60),
      tenantFigures: base.tenantFigures.map((figure) =>
        figure.early ? { ...figure, ...lists } : figure,
      ),
    };
  });
const trial = fc.oneof(caseTrial, tenantTrial);

/** The caller's facts right after a move to `stage`: nothing of it is counted yet. */
const moved = (facts: StageFacts, stage: 2 | 3 | 4): StageFacts => ({
  ...facts,
  stage,
  stageSince: facts.now,
  verdict: null,
  full: false,
  unitsOpen: 0,
  gradesWaiting: 0,
  tenantFigures: facts.tenantFigures.map((figure) => ({ ...figure, new: [], old: [] })),
});
const worse = (facts: StageFacts) =>
  facts.figures.some((f) => harm(f.stages, f).worse) ||
  facts.tenantFigures.some((f) => harmOfTenants(f, f.better).worse);

/** The answers of 20,000 generated trials that `check` looks at, counted. */
async function overTrials(check: (facts: StageFacts, answer: NextStep) => boolean | undefined) {
  let looked = 0;
  await fc.assert(
    fc.property(trial, (facts) => {
      if (check(facts, nextStep(facts))) looked++;
    }),
    { seed: 44110, numRuns: 20_000 },
  );
  return looked;
}

describe('nextStep over generated trials', () => {
  it('goes forward one stage only, and only when all that is asked for holds', async () => {
    const seen = new Set<string>();
    const forwards = await overTrials((facts, answer) => {
      if (answer.do !== 'forward') return false;
      const { unit, stage } = facts;
      seen.add(`${unit} ${stage}`);
      expect(answer.to).toBe(stage + 1);
      expect(facts.frozen).toBe(false);
      expect(worse(facts)).toBe(false);
      const read = hoursSince(facts.readAt as string);
      expect(read >= 0 && read <= 0.5).toBe(true);
      const rule = STAGES[stage - 1];
      const early = [...facts.figures, ...facts.tenantFigures].find((f) => f.early);
      const least =
        unit === 'case'
          ? Math.max(rule?.hours ?? Number.NaN, early?.after ?? Number.NaN)
          : stage === 1
            ? 168
            : 720;
      expect(hoursSince(facts.stageSince)).toBeGreaterThanOrEqual(least);
      expect(hoursSince(facts.trialSince)).toBeLessThan(unit === 'case' ? 90 * 24 : 150 * 24);
      if (stage === 2) expect(facts.limitsComplete).toBe(true);
      const now = facts.figures.find((f) => f.early)?.stages.find((s) => s.stage === stage);
      if (unit === 'case') expect(Math.min(now?.new.n ?? 0, now?.old.n ?? 0)).toBeGreaterThan(49);
      return true;
    });
    expect(forwards).toBeGreaterThan(200);
    expect([...seen].sort()).toEqual(['case 1', 'case 2', 'tenant 1', 'tenant 2']);
  });

  it('replaces only from stage 3 with a winner, complete limits, no worse figure and a fresh mark', async () => {
    const replaced = await overTrials((facts, answer) => {
      if (answer.do !== 'replace') return false;
      expect(facts).toMatchObject({
        stage: 3,
        verdict: 'new',
        mode: 'apply',
        limitsComplete: true,
        frozen: false,
      });
      expect(worse(facts)).toBe(false);
      const read = hoursSince(facts.readAt as string);
      expect(read >= 0 && read <= 0.5).toBe(true);
      expect(hoursSince(facts.stageSince)).toBeGreaterThanOrEqual(
        facts.unit === 'case' ? 240 : 1440,
      );
      return true;
    });
    expect(replaced).toBeGreaterThan(20);
  });

  it('moves nothing at a second tick', async () => {
    const moves = await overTrials((facts, answer) => {
      if (answer.do !== 'forward' && answer.do !== 'replace') return false;
      const to = answer.do === 'forward' ? answer.to : 4;
      expect(nextStep(moved(facts, to))).toEqual({ do: 'stay', why: 'time' });
      return true;
    });
    expect(moves).toBeGreaterThan(200);
  });

  it('moves nothing either when the time has passed and still nothing is counted', () => {
    const later = { stageSince: ago(500), trialSince: ago(1000) };
    for (const to of [2, 3] as const) {
      expect(nextStep({ ...moved(start('cases1'), to), ...later })).toEqual({
        do: 'stay',
        why: 'figures',
      });
      expect(nextStep({ ...moved(start('tenants1'), to), stageSince: ago(1500) })).toEqual({
        do: 'stay',
        why: 'figures',
      });
    }
  });

  it('waits while `shouldReturn` sends a worse figure back', async () => {
    const back = await overTrials((facts, answer) => {
      if (!worse(facts)) return false;
      expect(answer).toEqual({ do: 'stay', why: facts.frozen ? 'frozen' : 'figures' });
      const { stage, figures, tenantFigures } = facts;
      const asked = { ...starts.returnFacts[`stage${stage}`], figures, tenantFigures };
      expect(shouldReturn(asked as Parameters<typeof shouldReturn>[0])).toMatchObject({
        cause: 'figure',
      });
      return true;
    });
    expect(back).toBeGreaterThan(200);
  });
});

describe('nextStep on facts that cannot be right', () => {
  it('throws for every time it cannot read, whatever else holds', () => {
    for (const name of ['cases1', 'cases4', 'tenants3']) {
      for (const time of ['now', 'trialSince', 'stageSince', 'readAt']) {
        for (const frozen of [false, true]) {
          expect(() => nextStep(start(name, { frozen, [time]: 'unreadable' }))).toThrow(TypeError);
        }
      }
    }
  });

  it('does without figures only in a stage 4 that compares nothing', () => {
    const none = { compares: false, figures: [], tenantFigures: [] };
    expect(nextStep(start('cases4', none))).toEqual({ do: 'finish' });
    for (const name of ['cases1', 'cases2', 'cases3', 'tenants1']) {
      expect(() => nextStep(start(name, none))).toThrow(TypeError);
    }
  });
});

describe('stageMost', () => {
  const early = { key: 'early', better: 'more', after: 48, early: true } as const;

  it('is the same for a mean and for the rest to 1, for every whole percent', () => {
    for (let percent = 1; percent <= 99; percent++) {
      const rarer = Math.min(percent, 100 - percent);
      // 1.2 · 30 / (rarer / 100) in whole numbers.
      const wanted = rarer < 10 ? null : Math.max(60, Math.ceil(3600 / rarer));
      const before = { mean: percent / 100, notZero: 1 };
      expect(stageMost({ ...early, type: 'share' }, before), `${percent} %`).toBe(wanted);
      const ofRatio = percent < 10 ? null : Math.max(60, Math.ceil(3600 / percent));
      const notZero = { mean: 7, notZero: percent / 100 };
      expect(stageMost({ ...early, type: 'ratio' }, notZero), `${percent} %`).toBe(ofRatio);
    }
  });

  it('refuses a mean or part that is none', () => {
    for (const part of [-0.1, 1.1, Number.NaN]) {
      const before = { mean: part, notZero: part };
      expect(() => stageMost({ ...early, type: 'share' }, before)).toThrow(TypeError);
      expect(() => stageMost({ ...early, type: 'ratio' }, before)).toThrow(TypeError);
    }
  });
});
