// Test seams of the workflow engine; never imported by product code. A test registers a runner
// for a step type in place of the defined one (the registry itself refuses a second definition)
// and reads the tenant's state through a reader of its own instead of the job's shared one.
import { eventTriggerJobHooks } from '../jobs/workflows-event-trigger.ts';
import { stepJobHooks } from '../jobs/workflows-step.ts';
import { triggerJobHooks } from '../jobs/workflows-trigger.ts';
import type { RuntimeReader } from '../middleware/tenant-state.ts';
import { hookReceiveHooks } from './hooks.ts';
import { type StepRunner, testRunners } from './steps/index.ts';

/** Runs `run` for every step of type `type` until `clearTestStepRunners()`. */
export function setTestStepRunner(type: string, run: StepRunner): void {
  testRunners.set(type, run);
}

/** Removes every runner a test set: the defined runners are used again. */
export function clearTestStepRunners(): void {
  testRunners.clear();
}

/** The reader of the tenant's state the step job uses; null: the shared one again. */
export function setStepRuntime(reader: RuntimeReader | null): void {
  stepJobHooks.runtime = reader;
}

/** The reader of the tenant's state the trigger job uses; null: the shared one again. */
export function setTriggerRuntime(reader: RuntimeReader | null): void {
  triggerJobHooks.runtime = reader;
}

/** The reader of the tenant's state the event trigger job uses; null: the shared one again. */
export function setEventTriggerRuntime(reader: RuntimeReader | null): void {
  eventTriggerJobHooks.runtime = reader;
}

/** The reader of the tenant's state incoming calls use; null: the shared one again. */
export function setHookRuntime(reader: RuntimeReader | null): void {
  hookReceiveHooks.runtime = reader;
}
