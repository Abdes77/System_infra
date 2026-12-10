// The job cases of the workflow engine (docs/design/part-08.md 4.5; packages/server/test/isolation/
// jobs.test.ts). `workflows.step` runs one step run of the run its payload names, read in the
// job's own tenant: A's run and step run are run (A's run moves on or fails), while the same event
// naming B's run and step run, or C's tenant id, finds nothing in A and changes nothing of B or C.
// `workflows.trigger` takes `record.*` events (T08ES05): `record.updated` of A's record (its
// current version) is read in A, while the same event naming B's record (with B's version) or C's
// tenant id finds no history row in A, so it starts nothing and changes nothing of B or C. A record
// trigger of A that a real event of A starts, next to events of B, is `K1 case 4` in
// `../isolation/workflows.test.ts`. `workflows.escalate` (T08ES07) escalates the approval its
// payload names, read in the job's own tenant: A's open approval is escalated in A, while the same
// event naming B's approval id or C's tenant id finds no approval in A and changes nothing of B or C.
import type { JobInputs } from './types.ts';

const STEP_TOPIC = 'job.workflows.step';
const ESCALATE_TOPIC = 'job.workflows.escalate';

export const jobs: JobInputs = {
  'workflows.step': {
    events: ({ a, b, c }) => [
      { topic: STEP_TOPIC, payload: { runId: a.runId, stepRunId: a.stepRunId } },
      { topic: STEP_TOPIC, payload: { runId: b.runId, stepRunId: b.stepRunId } },
      { topic: STEP_TOPIC, payload: { runId: c.tenantId, stepRunId: c.tenantId } },
    ],
  },
  'workflows.trigger': {
    events: ({ a, b, c }) => [
      {
        topic: 'record.updated',
        payload: { typeId: a.sharedTypeId, id: a.recordId, version: a.recordVersion },
      },
      {
        topic: 'record.updated',
        payload: { typeId: b.sharedTypeId, id: b.recordId, version: b.recordVersion },
      },
      {
        topic: 'record.updated',
        payload: { typeId: a.sharedTypeId, id: b.recordId, version: b.recordVersion },
      },
      { topic: 'record.updated', payload: { typeId: c.tenantId, id: c.ownerId, version: 1 } },
    ],
  },
  'workflows.escalate': {
    events: ({ a, b, c }) => [
      { topic: ESCALATE_TOPIC, payload: { approvalId: a.approvalId } },
      { topic: ESCALATE_TOPIC, payload: { approvalId: b.approvalId } },
      { topic: ESCALATE_TOPIC, payload: { approvalId: c.tenantId } },
    ],
  },
};
