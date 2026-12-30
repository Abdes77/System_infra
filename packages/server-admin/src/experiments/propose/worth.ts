// Whether a test of a subject is worth starting (track TAB4): only when a lead of 50 percent would
// show within the longest time its kind gives a test. What cannot be read never counts as "go ahead".
import type { Goal } from '@erp/experiments';
import {
  type BaselineFigures,
  draftForecast,
  type StoredForecast,
  type TestKind,
  tenantBaselineOf,
} from '@erp/server/experiments';
import { baselineOf } from '../baseline.ts';
import { answerOf, reportFailure } from '../walk.ts';
import type { ProposalHome } from './home.ts';

/** The part of 10,000 that a new version gets while no share is read from the staff's list (TAB4S04b). */
export const NEW_VERSION_SHARE = 2_000;

export type Worth =
  | { go: true; forecast: StoredForecast }
  | {
      go: false;
      /** `too_few`: it would take too long. `no_forecast`: nobody can say how long. */
      codes: ('too_few' | 'no_forecast')[];
      forecast: StoredForecast | null;
    };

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

/** `share`: that of the new version, in parts of 10,000; the version in use has the rest. */
export async function worthStarting(
  home: ProposalHome,
  kind: TestKind,
  subject: string,
  share: number,
  now: Date,
): Promise<Worth> {
  const forecastNow = async () =>
    draftForecast(
      {
        kind: kind.key,
        goals: kind.goals(subject),
        stages: [{ no: 1, from: now.toISOString(), shares: { a: 10_000 - share, b: share } }],
      },
      now,
      (goal) => usualFigures(home, kind, subject, goal, now),
    );
  let forecast: StoredForecast;
  try {
    forecast = await answerOf(forecastNow());
  } catch (error) {
    reportFailure(error, 'worth', ` for the kind ${kind.key}`);
    return { go: false, codes: ['no_forecast'], forecast: null };
  }
  const { daysFor50 } = forecast;
  if (daysFor50 === null) return { go: false, codes: ['no_forecast'], forecast };
  return daysFor50 <= kind.maxDays
    ? { go: true, forecast }
    : { go: false, codes: ['too_few'], forecast };
}
