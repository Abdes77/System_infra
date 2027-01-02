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
// `workflows.leave` settles the approvals its payload names, read in the job's own tenant: A's own, while
// B's approval and owner or C's ids find no approval in A and change nothing of B or C.
// `workflows.arm` (T08ES09) takes `config.published { version, source }` of tenant A: here A's
// version, and the same event naming B's versions and C's tenant id. It reads no id of the event:
// it compares A's published configuration with A's schedule rows (`tenant.workflow_schedules` of A
// only), so B's and C's rows stay as they are. `workflows.fire` (T08ES09) fires the schedule row
// its payload names, read in the job's own tenant: A's workflow (a button workflow, so A has no
// row of it), B's workflow id and C's tenant id find no row in A, start nothing and change nothing
// of B or C. `workflows.cleanup` (T08ES13) runs on its queued topic with an empty payload (a
// schedule gives it none): it deletes old rows of the run's tenant only, so nothing of B or C is
// read or changed; the same topic with a payload naming B's tenant, run and approval, or C's
// tenant, is read no differently (T08ES15: every job has events naming B's and C's ids).
import type { JobInputs } from './types.ts';

const STEP_TOPIC = 'job.workflows.step';
const ESCALATE_TOPIC = 'job.workflows.escalate';
const LEAVE_TOPIC = 'job.workflows.leave';
const FIRE_TOPIC = 'job.workflows.fire';
const CLEANUP_TOPIC = 'job.workflows.cleanup';
const AT = '2030-01-01T09:00:00.000Z';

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
  'workflows.leave': {
    events: ({ a, b, c }) => [
      { topic: LEAVE_TOPIC, payload: { userId: a.ownerId, approvalIds: [a.approvalId] } },
      { topic: LEAVE_TOPIC, payload: { userId: b.ownerId, approvalIds: [b.approvalId] } },
      { topic: LEAVE_TOPIC, payload: { userId: c.ownerId, approvalIds: [c.tenantId] } },
    ],
  },
  'workflows.arm': {
    events: ({ a, b, c }) => [
      { topic: 'config.published', payload: { version: a.version, source: 'publish' } },
      { topic: 'config.published', payload: { version: b.version, source: 'rollback' } },
      { topic: 'config.published', payload: { version: b.latestVersion, source: 'upgrade' } },
      { topic: 'config.published', payload: { version: 1, source: c.tenantId } },
    ],
  },
  'workflows.fire': {
    events: ({ a, b, c }) => [
      { topic: FIRE_TOPIC, payload: { workflowId: a.workflowId, at: AT } },
      { topic: FIRE_TOPIC, payload: { workflowId: b.workflowId, at: AT } },
      { topic: FIRE_TOPIC, payload: { workflowId: c.tenantId, at: AT } },
    ],
  },
  'workflows.cleanup': {
    events: ({ b, c }) => [
      { topic: CLEANUP_TOPIC, payload: {} },
      {
        topic: CLEANUP_TOPIC,
        payload: { tenantId: b.tenantId, runId: b.runId, approvalId: b.approvalId },
      },
      { topic: CLEANUP_TOPIC, payload: { tenantId: c.tenantId } },
    ],
  },
};
