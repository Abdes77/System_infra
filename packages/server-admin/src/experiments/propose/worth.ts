// Whether a test of a subject is worth starting (track TAB4): only when a lead of 50 percent would
// show within the longest time its kind gives a test. What cannot be read never counts as "go ahead".
//
// What is normal comes from the ended tests, or from the signups of a revenue goal. Where these have
// too few units a kind may say what it measured before any test. One of the two is used, whole: no
// member of one is ever filled in from the other. The past figures are asked for here alone, before a
// test is started and outside any transaction, and only days leave this file.
import type { Goal } from '@erp/experiments';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import {
  type BaselineFigures,
  draftForecast,
  ExperimentError,
  forecastOfPast,
  isRevenueGoal,
  type PastCode,
  pastFigures,
  pastWindow,
  type StoredForecast,
  type TestKind,
  tenantBaselineOf,
} from '@erp/server/experiments';
import { baselineOf } from '../baseline.ts';
import { answerOf, reportFailure } from '../walk.ts';
import type { ProposalHome } from './home.ts';

/** The part of 10,000 that a new version gets while no share is read from the staff's list (TAB4S04b). */
export const NEW_VERSION_SHARE = 2_000;

/** A forecast and the one source it was made from. */
interface Source {
  forecast: StoredForecast;
  /** `past`: what the kind measured before any test. */
  basis: 'tests' | 'past';
  /** The units of the source. */
  n: number;
  /** Too few of them to start anything. */
  littleHistory: boolean;
}

export type Worth =
  | ({ go: true } & Source)
  /** `too_few`: it would take too long. `no_forecast`: nobody can say how long. */
  | ({ go: false; codes: ('too_few' | 'no_forecast')[] } & Source)
  | { go: false; codes: ['no_forecast']; forecast: null };

/** What is normal for a goal of the subject; the one place where it is read. */
const usualFigures = (
  { read }: ProposalHome,
  { key }: TestKind,
  subject: string,
  goal: Goal,
  now: Date,
): Promise<BaselineFigures> =>
  read.scope === 'tenant'
    ? tenantBaselineOf(read.db, key, subject, { now, goal })
    : baselineOf(key, subject, { now, goal });

/** Whether past figures may stand in: not for revenue that `baselineOf` reads from the signups. */
const takesPast = ({ scope, measure }: TestKind, goal: Goal): boolean =>
  goal.measure !== 'rate' &&
  goal.baseline > 0 &&
  (scope === 'tenant' || !measure || !isRevenueGoal(goal));

/** The kind's own past figures. It gets copies, so that it cannot change what is decided with. */
async function askPast(
  { read }: ProposalHome,
  { propose }: TestKind,
  subject: string,
  goal: Goal,
  now: Date,
): Promise<ReturnType<typeof pastFigures>> {
  const [window, shown] = [pastWindow(goal, now), pastWindow(goal, now)];
  if (!propose?.past || !window || !shown) return { none: 'absent' };
  const answer = async () => {
    try {
      const past = await propose.past?.(read, subject, { ...goal }, shown);
      return pastFigures(past as Parameters<typeof pastFigures>[0], goal, window);
    } catch {
      return { none: 'failed' } as const;
    }
  };
  // `answer` throws nothing, so what is caught here is the time that ran out.
  return answerOf(answer()).catch(() => ({ none: 'slow' }) as const);
}

const REPORTED: readonly PastCode[] = ['malformed', 'failed', 'slow'];

/** By the kind and the code. Nothing of the kind's error is told, not even its name. */
function reportPast(kind: string, code: PastCode): void {
  if (!REPORTED.includes(code)) return;
  throttledReport(
    reportError,
    `experiments.past:${kind}:${code}`,
    reportableError(
      new Error(),
      `experiments: the past figures of "${kind}" are left out: ${code}`,
    ),
    { requestId: 'experiments.past' },
  );
}

/** `share`: that of the new version, in parts of 10,000; the version in use has the rest. */
export async function worthStarting(
  home: ProposalHome,
  kind: TestKind,
  subject: string,
  share: number,
  now: Date,
): Promise<Worth> {
  const shares = { a: 10_000 - share, b: share };
  const fromTests = async (): Promise<Source & { goal: Goal }> => {
    const goal = kind.goals(subject).find(({ role }) => role === 'winner');
    if (!goal) {
      throw new ExperimentError('invalid', { issues: [{ path: 'goals', code: 'winner' }] });
    }
    const stages = [{ no: 1, from: now.toISOString(), shares }];
    const usual = await usualFigures(home, kind, subject, goal, now);
    const test = { kind: kind.key, goals: [goal], stages };
    const forecast = await draftForecast(test, now, async () => usual);
    const { n, littleHistory } = usual;
    return { goal, forecast, basis: 'tests', n, littleHistory };
  };
  const fromPast = async (goal: Goal, usualN: number): Promise<Source | PastCode> => {
    const past = await askPast(home, kind, subject, goal, now);
    if ('none' in past) return past.none;
    const { n, littleHistory } = past.figures;
    if (n <= usualN) return 'fewer';
    const forecast = forecastOfPast(goal, past.figures, shares, now);
    return { forecast, basis: 'past', n, littleHistory };
  };

  let source: Source;
  try {
    const { goal, ...usual } = await answerOf(fromTests());
    source = usual;
    if (usual.littleHistory && takesPast(kind, goal)) {
      const past = await fromPast(goal, usual.n);
      if (typeof past === 'string') reportPast(kind.key, past);
      else source = past;
    }
  } catch (error) {
    reportFailure(error, 'worth', ` for the kind ${kind.key}`);
    return { go: false, codes: ['no_forecast'], forecast: null };
  }
  const { daysFor50 } = source.forecast;
  if (source.littleHistory || daysFor50 === null) {
    return { go: false, codes: ['no_forecast'], ...source };
  }
  return daysFor50 <= kind.maxDays
    ? { go: true, ...source }
    : { go: false, codes: ['too_few'], ...source };
}
