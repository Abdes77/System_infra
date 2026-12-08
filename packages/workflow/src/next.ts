// `nextStep`: which step follows a step for an outcome (docs/design/part-08.md 2.18, 4.2a). The
// engine (T08E), the editor's preview (T08D) and `simulate` follow the same members.
import type { Step, WorkflowBody } from './types.ts';

/** What a step ends with: the member of the step that names the step after it. */
export type StepOutcome = 'next' | 'then' | 'else' | 'approved' | 'rejected';

/** The outcomes of each step type; a type not listed has `next` only. */
const OUTCOMES: Readonly<Record<string, readonly StepOutcome[]>> = {
  condition: ['then', 'else'],
  approval: ['approved', 'rejected'],
};

/** The outcomes a step of `type` can have. */
export const outcomesOf = (type: Step['type']): readonly StepOutcome[] =>
  (Object.hasOwn(OUTCOMES, type) ? OUTCOMES[type] : undefined) ?? ['next'];

/**
 * The step that follows the first step with id `stepId` for `outcome`: its member of that name.
 * `null` for an unknown step, an absent member, and an outcome the step's type does not have
 * (`then` of an email, `next` of a condition).
 */
export function nextStep(body: WorkflowBody, stepId: string, outcome: StepOutcome): string | null {
  const step = body.steps.find((s) => s.id === stepId);
  if (step === undefined || !outcomesOf(step.type).includes(outcome)) return null;
  const target = (step as Partial<Record<StepOutcome, unknown>>)[outcome];
  return typeof target === 'string' ? target : null;
}
