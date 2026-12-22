// The limits of the intake module (docs/design/part-40-core.md section 4.4, track TIMPS1). Pure and
// browser-safe. Values come from `tenant_runtime.limits` (the plan's, then the tenant override) and
// are read as `fairUseOf` reads: a value that is not a positive whole number takes the default.
// These are limits of one module, not of the workspace's use, so they are not in fair-use.ts.

/** The keys of the limits, in the plan and in an override, with their defaults. */
export const INTAKE_LIMITS = {
  /** Staged rows of one project. */
  rows: { key: 'intake.rows', default: 250_000 },
  /** Open projects of a workspace. */
  projects: { key: 'intake.projects', default: 20 },
  /** Bytes of one file; a value above the default counts as the default. */
  fileBytes: { key: 'intake.file_bytes', default: 26_214_400 },
  /** Bytes of staged cells of one project. */
  stagedBytes: { key: 'intake.staged_bytes', default: 524_288_000 },
} as const;

/** The tenant's values by member of `INTAKE_LIMITS`. */
export interface IntakeLimits {
  rows: number;
  projects: number;
  fileBytes: number;
  stagedBytes: number;
}

/** The intake limits of a tenant from its limits (`ctx.limits`: plan, then override). */
export function intakeLimitsOf(limits: Readonly<Record<string, number>>): IntakeLimits {
  const read = (member: keyof IntakeLimits): number => {
    const { key, default: fallback } = INTAKE_LIMITS[member];
    const v = Object.hasOwn(limits, key) ? limits[key] : undefined;
    return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : fallback;
  };
  return {
    rows: read('rows'),
    projects: read('projects'),
    fileBytes: Math.min(read('fileBytes'), INTAKE_LIMITS.fileBytes.default),
    stagedBytes: read('stagedBytes'),
  };
}
