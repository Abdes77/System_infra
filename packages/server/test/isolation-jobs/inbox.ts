// The isolation entry of `inbox.ingest` (packages/server/test/isolation-jobs/README.md; design
// part 36 section 6): the job runs on the event `inbox.message.staged`, which names only a
// message id. It reads the staged row of that id in the run's tenant only, so A's event naming an
// id of A that has no staged row ends without a write, and the same event naming B's record id or
// C's tenant id finds nothing in A: nothing of B or C is read or changed. The job writes only
// tenant rows and records of A, so it has no `produced`.
import type { JobInputs } from './types.ts';

const TOPIC = 'inbox.message.staged';

export const jobs: JobInputs = {
  'inbox.ingest': {
    events: ({ a, b, c }) => [
      { topic: TOPIC, payload: { messageId: a.recordId } },
      { topic: TOPIC, payload: { messageId: b.recordId } },
      { topic: TOPIC, payload: { messageId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: TOPIC, payload: { messageId: c.tenantId } },
    ],
  },
};
