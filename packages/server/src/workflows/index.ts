// The workflow engine's registration (docs/design/part-08.md 4.5): its jobs, listed in
// `registerServerJobs()` through `registerWorkflowJobs()`. Loading this module loads the runners
// of the step types (`steps/index.ts`). Later steps add their jobs here (`workflows.cleanup`).
import { registerWorkflowsArmJob } from '../jobs/workflows-arm.ts';
import { registerWorkflowsCleanupJob } from '../jobs/workflows-cleanup.ts';
import { registerWorkflowsEscalateJob } from '../jobs/workflows-escalate.ts';
import { registerWorkflowsEventTriggerJob } from '../jobs/workflows-event-trigger.ts';
import { registerWorkflowsFireJob } from '../jobs/workflows-fire.ts';
import { registerWorkflowsStepJob } from '../jobs/workflows-step.ts';
import { registerWorkflowsTriggerJob } from '../jobs/workflows-trigger.ts';
import './steps/index.ts';

/** Registers the jobs of the workflow engine; safe to call again. */
export function registerWorkflowJobs(): void {
  registerWorkflowsStepJob();
  registerWorkflowsTriggerJob();
  registerWorkflowsEventTriggerJob();
  registerWorkflowsEscalateJob();
  registerWorkflowsArmJob();
  registerWorkflowsFireJob();
  registerWorkflowsCleanupJob();
}
