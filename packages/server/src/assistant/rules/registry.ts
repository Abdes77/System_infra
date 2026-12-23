// The rows of the assistant, by the path of their procedure (`records.create`). Each file of this
// folder defines the rows of one contract group; `index.ts` imports them all.
import type { ActionRule } from './types.ts';

const rules = new Map<string, ActionRule>();

/**
 * Defines the rows of a contract group. `rows` is keyed by the rest of the path (`list`,
 * `settings.get`). A path defined before throws, and then no row of this call is kept.
 */
export function defineRules(group: string, rows: Record<string, ActionRule>): void {
  const entries = Object.entries(rows).map(([name, rule]) => [`${group}.${name}`, rule] as const);
  for (const [path] of entries) {
    if (rules.has(path)) throw new Error(`defineRules: "${path}" has a row already`);
  }
  for (const [path, rule] of entries) rules.set(path, rule);
}

/** The row of a procedure; undefined without one, and then the assistant does not offer it. */
export function ruleOf(path: string): ActionRule | undefined {
  return rules.get(path);
}

export function allRules(): ReadonlyMap<string, ActionRule> {
  return rules;
}
