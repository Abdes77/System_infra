// The isolation entry of `inbox.ingest` (packages/server/test/isolation-jobs/README.md; design
// part 36 section 6): the job runs on the event `inbox.message.staged`, which names only a
// message id. It reads the staged row of that id in the run's tenant only, so A's event naming an
// id of A that has no staged row ends without a write, and the same event naming B's record id or
// C's tenant id finds nothing in A: nothing of B or C is read or changed. The job writes only
// tenant rows and records of A, so it has no `produced`.
//
// The scheduled job `inbox.email.poll` runs on its queued topic with an empty payload (a schedule
// gives it none, and it reads no payload): it reads the email channels of the run's tenant only
// and writes their rows, their staged messages and their notifications in A only, so nothing of B
// or C is read or changed. Its mail goes to the channels' own mailboxes through the mail port;
// A's channels in this case have none to read, so it produces nothing outside the tenant tables.
//
// `inbox.send` runs on its queued topic `job.inbox.send`, which names only a message id. It reads
// the outbound row of that id in the run's tenant only, so A's event naming an id of A that has no
// outbound row ends without a write, and the same event naming B's record id (with B's tenant id
// beside it) or C's tenant id finds nothing in A: nothing of B or C is read, sent or changed. Its
// parts go out through A's own channels only; with no row there is nothing to send.
import type { JobInputs } from './types.ts';

const TOPIC = 'inbox.message.staged';
const POLL_TOPIC = 'job.inbox.email.poll';
const SEND_TOPIC = 'job.inbox.send';

export const jobs: JobInputs = {
  'inbox.ingest': {
    events: ({ a, b, c }) => [
      { topic: TOPIC, payload: { messageId: a.recordId } },
      { topic: TOPIC, payload: { messageId: b.recordId } },
      { topic: TOPIC, payload: { messageId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: TOPIC, payload: { messageId: c.tenantId } },
    ],
  },
  'inbox.email.poll': {
    events: ({ b, c }) => [
      { topic: POLL_TOPIC, payload: {} },
      { topic: POLL_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: POLL_TOPIC, payload: { tenantId: c.tenantId } },
    ],
  },
  'inbox.send': {
    events: ({ a, b, c }) => [
      { topic: SEND_TOPIC, payload: { messageId: a.recordId } },
      { topic: SEND_TOPIC, payload: { messageId: b.recordId } },
      { topic: SEND_TOPIC, payload: { messageId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: SEND_TOPIC, payload: { messageId: c.tenantId } },
    ],
  },
};
