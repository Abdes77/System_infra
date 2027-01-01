// `computedModes`: the mode of every computed field of a schema (docs/design/part-07.md 2.21), for
// a screen that must know which fields a list can sort, filter and total by. The mode is derived
// from the formula, never stored in the field. Safe for the browser; it loads the parser, as
// `plansOf` does.
import type { SchemaView } from '../contract.ts';
import { plansOf } from './plans.ts';

/**
 * By field id: `save` (stored when its record is saved), `read` (calculated when shown: it does not
 * exist for sorting, filtering, grouping and totals) or `job` (stored, calculated by a job). A field
 * that is not computed, or whose formula is not correct, has none. The plans are
 * cached per schema object (`plansOf`); the map is a new one at every call.
 */
export function computedModes(schema: SchemaView): ReadonlyMap<string, 'save' | 'read' | 'job'> {
  const modes = new Map<string, 'save' | 'read' | 'job'>();
  for (const { computed } of plansOf(schema).types.values()) {
    for (const [fieldId, { mode }] of computed) modes.set(fieldId, mode);
  }
  return modes;
}
