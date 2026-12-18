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
//
// The schedule `inbox.sweep` runs on its queued topic with an empty payload (it reads none): it
// reads and writes the rows of `tenant.inbox_messages` of the run's tenant only, and its events
// name A's message ids only, so nothing of B or C is read or changed.
//
// The schedule `inbox.routes.reconcile` runs on its queued topic with an empty payload: it reads
// A's routes through `platform_api.inbox_routes_of(A)` and A's channel rows, releases and claims
// routes for A only, and writes A's channel rows. What it produced outside the tenant tables is
// A's routes in `platform.inbox_routes`, which must name nothing of B or C.
//
// `inbox.reply` (TINB3S06) runs on `inbox.message.stored` and on its queued topic `job.inbox.reply`,
// which name only a conversation id. It reads the thread row of that id in the run's tenant only:
// A's events naming an id of A without a thread end without a write (A's AI settings are off, so
// even A's own conversations would end there), and the same events naming B's record id or C's
// tenant id find nothing in A: nothing of B or C is read, sent to a model or changed. It writes
// tenant rows and records of A only, so it has no `produced`.
import { platformApi } from '@erp/db';
import type { JobInputs } from './types.ts';

const TOPIC = 'inbox.message.staged';
const POLL_TOPIC = 'job.inbox.email.poll';
const SEND_TOPIC = 'job.inbox.send';
const SWEEP_TOPIC = 'job.inbox.sweep';
const RECONCILE_TOPIC = 'job.inbox.routes.reconcile';
const STORED_TOPIC = 'inbox.message.stored';
const REPLY_TOPIC = 'job.inbox.reply';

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
  'inbox.sweep': {
    events: ({ b, c }) => [
      { topic: SWEEP_TOPIC, payload: {} },
      { topic: SWEEP_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: SWEEP_TOPIC, payload: { tenantId: c.tenantId } },
    ],
  },
  'inbox.reply': {
    events: ({ a, b, c }) => [
      { topic: STORED_TOPIC, payload: { conversationId: a.recordId, direction: 'in' } },
      { topic: REPLY_TOPIC, payload: { conversationId: a.recordId } },
      { topic: STORED_TOPIC, payload: { conversationId: b.recordId, direction: 'in' } },
      { topic: REPLY_TOPIC, payload: { conversationId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: REPLY_TOPIC, payload: { conversationId: c.tenantId } },
    ],
  },
  'inbox.routes.reconcile': {
    events: ({ b, c }) => [
      { topic: RECONCILE_TOPIC, payload: {} },
      { topic: RECONCILE_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: RECONCILE_TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: ({ a }) => platformApi().inbox_routes_of(a.tenantId),
  },
};
