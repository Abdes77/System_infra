// The regions of `platform.regions` in code (docs/design/part-31.md 2.15) and the region this
// process serves (`APP_REGION`). Pure: it reaches no database. `test/regions/agree.test.ts` fails
// when this file and the table disagree; whether a region is open lives in the table only.
import type { Env } from './env.ts';

/** The region of the platform database and of the deployments that read it directly. */
export const CONTROL_PLANE_REGION = 'eu';

/**
 * The rows of `platform.regions`: a region, the region whose deployment serves it, and the
 * hosting region of its deployment (null: it has none of its own).
 */
export const REGIONS: Readonly<
  Record<string, { servingRegion: string; hostingRegion: string | null }>
> = {
  eu: { servingRegion: 'eu', hostingRegion: 'fra1' },
  na: { servingRegion: 'na', hostingRegion: 'iad1' },
  ca: { servingRegion: 'na', hostingRegion: null },
};

/** The region whose deployment serves `region`: itself when unknown, as `platform.serving_region`. */
export function servingRegion(region: string): string {
  return Object.hasOwn(REGIONS, region) ? (REGIONS[region]?.servingRegion ?? region) : region;
}

/**
 * Every region `servingRegion` maps to `region`, sorted: the regions whose databases a deployment
 * of `region` serves. A region served by another one (`ca`) serves none.
 */
export function servedDatabaseRegions(region: string): string[] {
  return [...new Set([...Object.keys(REGIONS), region])]
    .filter((id) => servingRegion(id) === region)
    .sort();
}

/**
 * The region this process serves: `APP_REGION` at call time, trimmed and in lower case; unset or
 * empty, the control plane's. It never throws: an unfit value is returned as it is, and
 * `appRegionProblem` names it.
 */
export function appRegion(env: Env = process.env): string {
  // Named in full for the process's own environment: `pnpm check` (env-example) finds it so.
  const value = env === process.env ? process.env.APP_REGION : env.APP_REGION;
  return value?.trim().toLowerCase() || CONTROL_PLANE_REGION;
}

/** Whether this process is a deployment of another region than the control plane's. */
export function isRegionalDeployment(env: Env = process.env): boolean {
  return appRegion(env) !== CONTROL_PLANE_REGION;
}

/**
 * Why `APP_REGION` is unfit, or null: it is set, but no region of `REGIONS` that serves itself.
 * The value itself is left out: whatever was pasted there does not reach a log.
 */
export function appRegionProblem(env: Env = process.env): string | null {
  const region = appRegion(env);
  if (Object.hasOwn(REGIONS, region) && servingRegion(region) === region) return null;
  const fit = Object.keys(REGIONS).filter((id) => servingRegion(id) === id);
  return `APP_REGION is no region with a deployment of its own (${fit.join(', ')})`;
}

/** The name of a job cursor that every region keeps for itself: `name`, or `<name>.<region>`. */
export function regionCursor(name: string, env: Env = process.env): string {
  return isRegionalDeployment(env) ? `${name}.${appRegion(env)}` : name;
}
