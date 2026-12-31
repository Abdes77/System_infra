// The mode of each computed field, and what follows from it for a query
// (docs/design/part-07.md 2.21). Apart from the hooks of `computed.ts`: the prefetch asks this, and
// so it is in the first load of the client (K6).
import type { TypePlans } from '../hooks.ts';

/** The mode of each computed field of a type, by field id. */
export type ComputedModes = Readonly<Record<string, 'save' | 'read' | 'job'>>;

export function modesOf(plans: TypePlans | null): ComputedModes {
  return Object.fromEntries(Object.entries(plans?.computed ?? {}).map(([id, c]) => [id, c.mode]));
}

/**
 * Whether the record store can sort, filter and total by the field: false for a computed field
 * of mode `read`, or of a mode not known yet.
 */
export function queryable(
  field: { id: string; computed?: unknown },
  modes: ComputedModes,
): boolean {
  const mode = modes[field.id];
  return mode === undefined ? !field.computed : mode !== 'read';
}
