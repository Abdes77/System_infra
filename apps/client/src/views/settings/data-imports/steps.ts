// The steps of an import, in their order. Each is a chunk of its own that the frame draws; one that is
// not in the list is not drawn and has no button. A step gets only what `StepProps` says: what it shows
// it reads from the two shared keys (`queries.ts`), and a run at work from the frame (`active-run.ts`).
import type { ComponentType } from 'react';
import type { Plan, Project, RunKind } from './queries';

/** Why nothing may be changed now; the frame says it. */
export type Locked = null | 'run_active' | 'project_closed' | 'project_removing';

export type StepProps = {
  projectId: string;
  /** With a value the step shows its content without controls, but for those of its own run. */
  locked: Locked;
  /** The run the address names, when it is of this step; it is of this import. */
  run?: string;
  /** The table the address names, by its place from 1. */
  table?: number;
  /**
   * For a step that saves by itself: with true the button to the next step is off and says
   * "Saving…", until false or another step. The same function from draw to draw.
   */
  onWaiting?: (waiting: boolean) => void;
};

export type ImportStep = {
  key: string;
  labelKey: string;
  /** The kinds of run whose newest one opens this step, and that `&run=` opens here. */
  runKinds?: readonly RunKind[];
  load: () => Promise<{ default: ComponentType<StepProps> }>;
  /** Done: the person may go on to the next step. */
  ready(x: { project: Project; plan: Plan }): boolean;
};

export const STEPS: readonly ImportStep[] = [];

/** The step of a kind of run. */
export const stepOfKind = (steps: readonly ImportStep[], kind: RunKind): ImportStep | undefined =>
  steps.find((step) => step.runKinds?.includes(kind));

/**
 * The step an import stands at, for an address that names none: that of the newest run of a kind any
 * step has; else the files while no table is ready, else the matching. The plan does not decide it: an
 * import with tables stands at "Match" with a plan and without.
 */
export function startStep(
  steps: readonly ImportStep[],
  project: Pick<Project, 'runs' | 'objects'>,
  _plan: Plan,
): ImportStep | undefined {
  for (const { kind } of project.runs) {
    const step = stepOfKind(steps, kind);
    if (step) return step;
  }
  const key = project.objects.some((o) => o.state === 'ready') ? 'match' : 'files';
  return steps.find((step) => step.key === key) ?? steps[0];
}
