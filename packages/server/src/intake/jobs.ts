// The jobs of the intake (docs/design/part-40-core.md section 4.5), a line for each.
import { registerIntakeCollectJob } from '../jobs/intake-collect.ts';
import { registerIntakeProposeJob } from '../jobs/intake-propose.ts';
import { registerIntakeSweepJob } from '../jobs/intake-sweep.ts';
import { registerDocumentReader } from './document-collect.ts';

/** Defines the jobs of the intake, those this process does not know already, and who reads documents. */
export function registerIntakeJobs(): void {
  registerDocumentReader();
  registerIntakeCollectJob();
  registerIntakeProposeJob();
  registerIntakeSweepJob();
}
