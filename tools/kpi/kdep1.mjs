// The KDEP1 reading of `pnpm check:deploy-build -- --kpi` (TDEPS02, TDEPS06). The target is a
// constant, as for the other KPI writers (fleet.mjs, lib.mjs `targets`): the run files
// (autobuild/plan.json) exist only while a track runs and are archived after it, so the
// reading must not need them. The text is KDEP1's target in autobuild/archive/TDEP/plan.json.
import { writeReading } from './lib.mjs';

export const KDEP1_TARGET =
  'every app with a vercel.json (at least 2: client, admin): bundle built, no .ts import, no ' +
  'external outside the allowed list, no @erp/ import; /api/health 200, the cron route 200 and ' +
  'the session route not 500 under plain node over HTTP from a copy outside the repository';

/**
 * Writes KDEP1 into autobuild/kpi.json under `root`: the number of apps that passed, a pass only
 * when every app passed and there are at least two.
 */
export function recordKdep1({ passed, apps, details }, root) {
  return writeReading(
    'KDEP1',
    {
      value: passed,
      target: KDEP1_TARGET,
      pass: passed === apps.length && apps.length >= 2,
      detail: details,
    },
    root,
  );
}
