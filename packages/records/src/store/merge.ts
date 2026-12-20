// Merging of concurrent saves (docs/contracts/records.md §6.9, permissions.md §4.3; design part
// 03, D5). A save whose `expectedVersion` is older than the stored version is applied to the
// stored row when none of the fields it changes was changed by the versions written since; the
// history rows of those versions say which fields they changed. Pure: `update` reads the stored
// row (locked) and the history, this file only decides.
import type { Values, ValuesPatch } from '../contract.ts';

/** The most versions a save may be behind and still be merged; further behind is refused. */
export const MERGE_MAX_VERSIONS = 50;

/** What the history rows of the versions `expectedVersion + 1 .. stored.version` changed. */
export interface Touched {
  /** The union of the field ids named in their `changes`. */
  fields: ReadonlySet<string>;
  /** The number of history rows found for that range. */
  rows: number;
}

/**
 * The decision for one save:
 * - `apply`: write the patch on the stored row (`merged` when the save was behind);
 * - `clash`: refused, the sorted ids of the fields both sides changed;
 * - `stale`: refused as before merging existed (ahead, too far behind, or history incomplete).
 */
export type MergePlan =
  | { apply: ValuesPatch; merged: boolean }
  | { clash: string[] }
  | { stale: true };

/** Deep equality of two stored values (JSON forms). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return (
    ka.length === kb.length &&
    ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

/**
 * True when `update` must read the history rows of the versions after `expectedVersion` before
 * `mergePlan` can decide: the save is behind, by at most `MERGE_MAX_VERSIONS`.
 */
export function needsHistory(storedVersion: number, expectedVersion: number): boolean {
  return expectedVersion < storedVersion && storedVersion - expectedVersion <= MERGE_MAX_VERSIONS;
}

/**
 * The rule of D5, with `cur` the stored version and `exp` the save's `expectedVersion`:
 * `exp == cur` applies the patch; `exp > cur` is stale; `exp < cur` merges when the history of
 * `exp + 1 .. cur` is complete (exactly `cur - exp` rows, at most `MERGE_MAX_VERSIONS`) and shares
 * no field with `mine`, the fields of `patch` whose value differs from the stored one. `patch` is
 * the validated patch without locked fields, so a clash names only fields the caller sent and may
 * write.
 */
export function mergePlan(
  stored: { version: number; values: Values },
  expectedVersion: number,
  patch: ValuesPatch,
  touched: Touched | null,
): MergePlan {
  const cur = stored.version;
  const exp = expectedVersion;
  if (exp === cur) return { apply: patch, merged: false };
  if (exp > cur || !needsHistory(cur, exp)) return { stale: true };
  if (!touched || touched.rows !== cur - exp) return { stale: true };
  const clash: string[] = [];
  for (const [field, value] of Object.entries(patch)) {
    const mine = !sameValue(stored.values[field] ?? null, value ?? null);
    if (mine && touched.fields.has(field)) clash.push(field);
  }
  if (clash.length > 0) return { clash: clash.sort() };
  return { apply: patch, merged: true };
}
