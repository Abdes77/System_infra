// `simulate`: the steps a run passes, in order, under given outcomes (docs/design/part-08.md
// 2.18, 2.19, 4.2a). The same walk the engine makes; a wait or an approval is just a step here.
import { WORKFLOW_LIMITS } from './limits.ts';
import { nextStep, type StepOutcome } from './next.ts';
import type { WorkflowBody } from './types.ts';

/** How a step ended: an outcome of its type, or `fail`. */
export type SimulatedOutcome = StepOutcome | 'fail';

/** The walk: the step ids passed and why it ended. */
export type Simulation = { path: string[]; end: 'done' | 'failed' | 'limit' };

/** The outcome a step has when `outcomes` does not name it. */
const DEFAULT_OUTCOME: Readonly<Record<string, StepOutcome>> = {
  condition: 'then',
  approval: 'approved',
};

/**
 * Walks `body` from `start`: each step ends with `outcomes[id]` (default `then` for a condition,
 * `approved` for an approval, `next` for the others) and the walk moves to the step that
 * `nextStep` names. Ends `done` when no step follows (or `start` is absent or names no step),
 * `failed` after a step whose outcome is `fail`, `limit` when the path already holds
 * `stepsPerRun` steps (the step is not added). Never throws.
 */
export function simulate(
  body: WorkflowBody,
  outcomes: Readonly<Record<string, SimulatedOutcome>>,
): Simulation {
  const path: string[] = [];
  let id: string | null = body.start ?? null;
  for (;;) {
    const step = id === null ? undefined : body.steps.find((s) => s.id === id);
    if (id === null || step === undefined) return { path, end: 'done' };
    if (path.length >= WORKFLOW_LIMITS.stepsPerRun) return { path, end: 'limit' };
    path.push(id);
    const drawn = Object.hasOwn(outcomes, id) ? outcomes[id] : undefined;
    const fallback = Object.hasOwn(DEFAULT_OUTCOME, step.type)
      ? DEFAULT_OUTCOME[step.type]
      : undefined;
    const outcome = drawn ?? fallback ?? 'next';
    if (outcome === 'fail') return { path, end: 'failed' };
    id = nextStep(body, id, outcome);
  }
}
