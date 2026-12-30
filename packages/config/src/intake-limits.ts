// The limits of the intake module (docs/design/part-40-core.md section 4.4, track TIMPS1). Pure and
// browser-safe. Values come from `tenant_runtime.limits` (the plan's, then the tenant override) and
// are read as every limit is (`isLimitValue` of limits.ts): a whole number of 0 or more counts and 0
// allows none; anything else, and a key that is not there, takes the default.
// These are limits of one module, not of the workspace's use, so they are not in fair-use.ts.
import { limitOr } from './limits.ts';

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
  /** Pages of one document the model may read; a value above 500 counts as 500. */
  documentPages: { key: 'intake.document_pages', default: 50 },
} as const;

/** The most pages the reader reads of a document (`DOC_LIMITS` of `@erp/intake-docs`). */
const MOST_DOCUMENT_PAGES = 500;

/** The tenant's values by member of `INTAKE_LIMITS`. */
export interface IntakeLimits {
  rows: number;
  projects: number;
  fileBytes: number;
  stagedBytes: number;
  documentPages: number;
}

/** The intake limits of a tenant from its limits (`ctx.limits`: plan, then override). */
export function intakeLimitsOf(limits: Readonly<Record<string, number>>): IntakeLimits {
  const read = (member: keyof IntakeLimits): number => {
    const { key, default: fallback } = INTAKE_LIMITS[member];
    return limitOr(Object.hasOwn(limits, key) ? limits[key] : undefined, fallback);
  };
  return {
    rows: read('rows'),
    projects: read('projects'),
    fileBytes: Math.min(read('fileBytes'), INTAKE_LIMITS.fileBytes.default),
    stagedBytes: read('stagedBytes'),
    documentPages: Math.min(read('documentPages'), MOST_DOCUMENT_PAGES),
  };
}
