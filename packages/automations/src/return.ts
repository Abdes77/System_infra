// Whether a version goes back, and why (design part 44, section 5.4; Q44.109).
import type {
  FigureFacts,
  FigureStage,
  ReturnCause,
  ReturnFacts,
  TenantFigure,
} from './contract.ts';
import { harm } from './harm.ts';
import { splitByChance } from './split.ts';
import { harmOfTenants } from './tenants.ts';

const HOUR_MS = 3_600_000;
/** A split between new and old that chance alone makes at most this often sends back, from three units on. */
const SPLIT_AT_MOST = 0.001;
const SPLIT_UNITS_LEAST = 3;
/** Later: units that touched a limit in 24 hours, and the tenants they come from. */
const TOUCHES_LATER = { units: 3, tenants: 2 };
const BURST_LEAST = 10;
const HISTORY_DAYS_LEAST = 7;
/** A version that a burst put in use and that bursts within these hours is not at fault. */
const ELSEWHERE_HOURS = 96;

/** Section 5.4, a burst. `highest`: different failing units in the worst 10 minutes. Null below 7 days of history. */
export function burstLeast(
  highest: number,
  daysOfHistory: number,
  yesterday: number | null,
): number | null {
  // Only null says "no day before": anything else that is no number must not end as "no burst".
  for (const count of [highest, daysOfHistory, yesterday === null ? 0 : yesterday]) {
    if (!(Number.isSafeInteger(count) && count >= 0)) {
      throw new TypeError(`units and days are whole numbers from 0, not ${count}`);
    }
  }
  if (daysOfHistory < HISTORY_DAYS_LEAST) return null;
  const most = yesterday === null ? Number.POSITIVE_INFINITY : Math.ceil(1.5 * yesterday);
  return Math.max(BURST_LEAST, Math.min(3 * highest, most));
}

/** `harm` of a figure over the stages handed in. */
export function harmOfFigure(
  figure: FigureFacts,
  stages: readonly FigureStage[],
): ReturnType<typeof harm> {
  const { mean, type, better } = figure;
  if (type !== 'ratio') return harm(stages, { mean, type, better });
  const nonZero = { new: 0, old: 0 };
  for (const stage of stages) {
    if (!stage.nonZero) throw new TypeError(`the ratio "${figure.key}" needs \`nonZero\``);
    nonZero.new += stage.nonZero.new;
    nonZero.old += stage.nonZero.old;
  }
  return harm(stages, { mean, type, better, nonZero });
}

/** The key of the first figure in which the new version is worse, over all stages of the trial; null: none. */
export function worseFigure(
  figures: readonly FigureFacts[],
  tenantFigures: readonly TenantFigure[],
): string | null {
  const worse =
    figures.find((figure) => harmOfFigure(figure, figure.stages).worse) ??
    tenantFigures.find((figure) => harmOfTenants(figure, figure.better).worse);
  return worse?.key ?? null;
}

/** More of a counted event on the new version than chance explains: `failures`, `most` or a quiet ending. */
function failuresCode(facts: ReturnFacts): string | null {
  const { share, failures, most, quietEnds } = facts;
  if (share === null) throw new TypeError('a version on trial has a share of the draw');
  const counts = [{ code: 'failures', ...failures }, { code: 'most', ...most }, ...quietEnds];
  // The same answer as `splitLeast`, and beyond its 200 old units too.
  const found = counts.find(
    (count) =>
      splitByChance(count.new, count.old, share) <= SPLIT_AT_MOST && count.new >= SPLIT_UNITS_LEAST,
  );
  return found?.code ?? null;
}

/** A burst of the version in use, or "it is not one tenant alone". */
function burstCode({ burst, switched }: ReturnFacts): 'burst' | 'tenants' | null {
  // Never for fewer than 10 units (section 5.4), also when a least of 0 was stored by mistake.
  if (burst && burst.least !== null && burst.units >= Math.max(BURST_LEAST, burst.least)) {
    return 'burst';
  }
  if (!switched) return null;
  const { tenants, active } = switched;
  const several = active < 10 ? tenants >= 2 : tenants >= 3 && 20 * tenants >= active;
  return several ? 'tenants' : null;
}

/** A time that cannot be read holds nothing back. */
function isElsewhere({ now, burstPutInUse }: ReturnFacts): boolean {
  if (!burstPutInUse) return false;
  return Date.parse(now) - Date.parse(burstPutInUse.lastBurstAt) <= ELSEWHERE_HOURS * HOUR_MS;
}

export function shouldReturn(
  facts: ReturnFacts,
): null | { cause: ReturnCause; code: string } | { stay: 'elsewhere' } {
  const { stage, touches } = facts;
  const onTrial = stage !== null;
  // On a trial an older version is there to go back to, also when the new one is the base.
  const canGoBack = onTrial || !facts.isBase;

  if (touches && canGoBack) {
    const touched = onTrial
      ? touches.units >= 1
      : touches.units >= TOUCHES_LATER.units && touches.tenants >= TOUCHES_LATER.tenants;
    if (touched) return { cause: 'limit', code: touches.code };
  }
  if (onTrial) {
    const code = failuresCode(facts);
    if (code !== null) return { cause: 'failures', code };
  }
  // In stage 1 to 3 the version in use bursts, not the candidate: the caller's other question.
  const burst = stage === null || stage === 4 ? burstCode(facts) : null;
  const elsewhere = burst !== null && isElsewhere(facts);
  if (burst !== null && !elsewhere && canGoBack) return { cause: 'burst', code: burst };
  if (onTrial) {
    const code = worseFigure(facts.figures, facts.tenantFigures);
    if (code !== null) return { cause: 'figure', code };
  }
  return elsewhere ? { stay: 'elsewhere' } : null;
}
