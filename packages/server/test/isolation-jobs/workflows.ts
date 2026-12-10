// The job cases of the workflow engine (docs/design/part-08.md 4.5; packages/server/test/isolation/
// jobs.test.ts). `workflows.step` runs one step run of the run its payload names, read in the
// job's own tenant: A's run and step run are run (A's run moves on or fails), while the same event
// naming B's run and step run, or C's tenant id, finds nothing in A and changes nothing of B or C.
import type { JobInputs } from './types.ts';

const STEP_TOPIC = 'job.workflows.step';

export const jobs: JobInputs = {
  'workflows.step': {
    events: ({ a, b, c }) => [
      { topic: STEP_TOPIC, payload: { runId: a.runId, stepRunId: a.stepRunId } },
      { topic: STEP_TOPIC, payload: { runId: b.runId, stepRunId: b.stepRunId } },
      { topic: STEP_TOPIC, payload: { runId: c.tenantId, stepRunId: c.tenantId } },
    ],
  },
};
