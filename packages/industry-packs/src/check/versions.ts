// What a new version of a pack may not do to the version before it.
import type { PackIssue } from '../types.ts';

/**
 * What `pack` takes away from or changes in `before`; both are plain data that may be no pack. It
 * answers nothing yet: the comparison is step TIP1S06 of the plan, and so is `format` at `@before`
 * for a `before` that is no pack.
 */
export function versionIssues(_pack: unknown, _before: unknown): readonly PackIssue[] {
  return [];
}
