// The jobs of the intake (docs/design/part-40-core.md section 4.5), a line for each.
import { registerIntakeCollectJob } from '../jobs/intake-collect.ts';
import { registerIntakeLoadJob } from '../jobs/intake-load.ts';
import { registerIntakePreviewJob } from '../jobs/intake-preview.ts';
import { registerIntakeProposeJob } from '../jobs/intake-propose.ts';
import { registerIntakeSweepJob } from '../jobs/intake-sweep.ts';

/** Defines the jobs of the intake, those this process does not know already. */
export function registerIntakeJobs(): void {
  registerIntakeCollectJob();
  registerIntakeProposeJob();
  registerIntakePreviewJob();
  registerIntakeLoadJob();
  registerIntakeSweepJob();
}
