// Helpers the step definitions share: present branch targets, and the references and formulas
// of a `Recipients` member (notify, approval). Package-internal.
import type { ExpectType, Recipients, WorkflowRef } from '../types.ts';

/** The present targets, in member order. */
export const present = (targets: (string | undefined)[]): string[] =>
  targets.filter((t): t is string => t !== undefined);

/** The `next` target of a step without branch members. */
export const nextOf = (step: { next?: string }): string[] => present([step.next]);

/** Users, then roles, of a recipients member at `path` (`steps.<step id>.<member>`). */
export const recipientRefs = (r: Recipients | undefined, path: string): WorkflowRef[] => [
  ...(r?.users ?? []).map(
    (id, i): WorkflowRef => ({ kind: 'user', id, path: `${path}.users.${i}` }),
  ),
  ...(r?.roles ?? []).map(
    (id, i): WorkflowRef => ({ kind: 'role', id, path: `${path}.roles.${i}` }),
  ),
];

/** The user formulas of a recipients member at `path`. */
export const recipientFormulas = (r: Recipients | undefined, path: string) =>
  (r?.userFields ?? []).map((f, i) => ({
    path: `${path}.userFields.${i}`,
    formula: f.formula,
    purpose: 'value' as const,
    expect: 'user' as ExpectType,
  }));
