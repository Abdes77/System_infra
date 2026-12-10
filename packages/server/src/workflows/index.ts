// The workflow engine's registration (docs/design/part-08.md 4.5): its jobs, listed in
// `registerServerJobs()` through `registerWorkflowJobs()`. Loading this module loads the runners
// of the step types (`steps/index.ts`). Later steps add their jobs here (`workflows.arm`,
// `workflows.fire`, `workflows.cleanup`).
import { registerWorkflowsEscalateJob } from '../jobs/workflows-escalate.ts';
import { registerWorkflowsStepJob } from '../jobs/workflows-step.ts';
import { registerWorkflowsTriggerJob } from '../jobs/workflows-trigger.ts';
import './steps/index.ts';

/** Registers the jobs of the workflow engine; safe to call again. */
export function registerWorkflowJobs(): void {
  registerWorkflowsStepJob();
  registerWorkflowsTriggerJob();
  registerWorkflowsEscalateJob();
}
