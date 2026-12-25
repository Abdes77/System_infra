// Whether a trial goes on, waits or ends (design part 44, section 5.5; Q44.110). Sending back is
// the work of `shouldReturn`: a trial with a worse figure only stays here.
import type { FigureDef, NextStep, StageFacts, StageRule } from './contract.ts';
import { RARER_LEAST } from './harm.ts';
import { harmOfFigure, worseFigure } from './return.ts';
import { harmOfTenants } from './tenants.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Totals the tick read longer ago may hide what came in since. */
const FRESH_MS = 30 * 60_000;
/** Without a winner after so many days a trial ends. */
const TOO_LONG_DAYS = { case: 90, tenant: 150 };
/** Stage 4 of tenants that cannot be compared. */
const TENANTS_FINISH_DAYS = 60;

const rules: StageRule[] = [
  { stage: 1, share: 0.05, most: 'early', hours: 24, tenantHours: 168 },
  { stage: 2, share: 0.15, most: 500, hours: 72, tenantHours: 72 },
  { stage: 3, share: 0.5, most: null, hours: 168, tenantHours: 168 },
  { stage: 4, share: 0.9, most: null, hours: 336, tenantHours: 336 },
];

/** Section 5.5. */
export const STAGES: readonly StageRule[] = Object.freeze(rules.map((rule) => Object.freeze(rule)));

function readTime(time: string, what: string): number {
  const at = Date.parse(time);
  if (Number.isNaN(at)) throw new TypeError(`${what} is no time: ${time}`);
  return at;
}

/** The hours a stage lasts at least. */
function hoursOf(facts: StageFacts): number {
  const { unit, stage } = facts;
  const rule = STAGES.find((one) => one.stage === stage);
  if (!rule) throw new TypeError(`there is no stage ${stage}`);
  const least = unit === 'tenant' ? rule.tenantHours : rule.hours;
  if (stage === 4 && !facts.compares) return least;
  const figures: readonly FigureDef[] = unit === 'tenant' ? facts.tenantFigures : facts.figures;
  const early = figures.filter((figure) => figure.early);
  const winner = figures.find((figure) => figure.names === 'winner');
  if (early.length === 0) throw new TypeError('no early figure is handed in');
  if (!winner) throw new TypeError('no figure that names the winner is handed in');
  // Five tenants cannot be compared, so no figure is waited for.
  if (unit === 'tenant' && stage === 1) return least;
  const awaited = stage === 3 ? [...early, winner] : early;
  return Math.max(least, ...awaited.map((figure) => figure.after));
}

/** One early figure can be judged by the units of the present stage alone. */
function hasEnough(facts: StageFacts): boolean {
  if (facts.unit === 'tenant') {
    return facts.tenantFigures.some(
      (figure) => figure.early && harmOfTenants(figure, figure.better).enough,
    );
  }
  return facts.figures.some((figure) => {
    const ofStage = figure.stages.filter((one) => one.stage === facts.stage);
    return figure.early && harmOfFigure(figure, ofStage).enough;
  });
}

export function nextStep(facts: StageFacts): NextStep {
  const { unit, stage, verdict, limitsComplete } = facts;
  const now = readTime(facts.now, 'the clock');
  const inTrial = now - readTime(facts.trialSince, 'the beginning of the trial');
  const inStage = now - readTime(facts.stageSince, 'the beginning of the stage');
  const readAgo =
    facts.readAt === null ? null : now - readTime(facts.readAt, 'the mark of the last reading');
  const time = inStage >= hoursOf(facts) * HOUR_MS;

  if (facts.frozen) return { do: 'stay', why: 'frozen' };
  if (worseFigure(facts.figures, facts.tenantFigures) !== null) {
    return { do: 'stay', why: 'figures' };
  }

  if (stage === 4) {
    if (!time) return { do: 'stay', why: 'time' };
    const ends =
      unit === 'case' ||
      !facts.compares ||
      hasEnough(facts) ||
      inStage >= TENANTS_FINISH_DAYS * DAY_MS;
    return ends ? { do: 'finish' } : { do: 'stay', why: 'figures' };
  }

  const fresh = readAgo !== null && readAgo >= 0 && readAgo <= FRESH_MS;
  const enough = (unit === 'tenant' && stage === 1) || hasEnough(facts);
  const complete = time && fresh && enough;
  if (stage === 3 && complete) {
    if (verdict === 'none' || verdict === 'old') return { do: 'end', as: 'no_better' };
    if (verdict === 'new' && facts.mode === 'show') return { do: 'end', as: 'waits_for_staff' };
    if (verdict === 'new' && limitsComplete) return { do: 'replace' };
  }
  if (inTrial >= TOO_LONG_DAYS[unit] * DAY_MS) {
    return { do: 'end', as: 'undecided', why: 'too_long' };
  }
  const nothingComes =
    facts.full && facts.unitsOpen === 0 && facts.gradesWaiting === 0 && !facts.paidOut;
  if (unit === 'case' && fresh && nothingComes && !enough) {
    return { do: 'end', as: 'undecided', why: 'too_few_figures' };
  }
  if (!time) return { do: 'stay', why: 'time' };
  if (!complete) return { do: 'stay', why: 'figures' };
  if (stage === 1) return { do: 'forward', to: 2 };
  // What is left in stage 3: no verdict yet, or a winner that only the staff's limits hold back.
  if (stage === 3 && verdict === null) return { do: 'stay', why: 'figures' };
  if (stage === 3 || !limitsComplete) return { do: 'stay', why: 'limits_incomplete' };
  return { do: 'forward', to: 3 };
}

/** Slack for units whose result never comes. */
const SLACK = 1.2;
const MOST = { least: 60, most: 360 };

/** The most units of stage 1, 360 for a grade: the caller closes that draw earlier, when 60 pairs are there to be
 * graded. Null: the rarer outcome is too rare, the trial cannot begin. Not used for tenants as units. */
export function stageMost(
  early: FigureDef,
  before: { mean: number; notZero: number },
): number | null {
  if (early.type === 'grade') return MOST.most;
  const part = early.type === 'share' ? before.mean : before.notZero;
  if (!(part >= 0 && part <= 1)) {
    throw new TypeError(`a mean or part of "${early.key}" is between 0 and 1, not ${part}`);
  }
  const rarer = early.type === 'share' ? Math.min(part, 1 - part) : part;
  if (rarer === 0) return null;
  // To 9 decimals: 1 − 0.8 is a little less than 0.2 in a computer, and 80 % is 180 units like 20 %.
  const units = Math.ceil(Math.round(((SLACK * RARER_LEAST) / rarer) * 1e9) / 1e9);
  return units > MOST.most ? null : Math.max(MOST.least, units);
}
