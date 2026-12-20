// The isolation entry of `notifications.deliver` (packages/server/test/isolation-jobs/README.md):
// the job runs on the queued topic `job.notifications.deliver`. A's event names A's notification
// (the valid event); the others name B's notification and C's tenant in its place. The job
// reads the notification of the payload in A only, so B's and C's ids find nothing and nothing
// of B or C changes. What it produced is the fake inbox of A's owner, the recipient of A's
// notification: the email is built under A's owner's record store and holds nothing of B or C.
// The scheduled jobs `notifications.digest` and `notifications.cleanup` run on their queued
// topics with an empty payload (a schedule gives them none): each reads and changes the rows of
// the run's tenant only, so nothing of B or C is read or changed; what the digest produced is
// the fake inbox of A's owner.
import { readFakeInbox } from '../../src/adapters/email.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.notifications.deliver';
const DIGEST_TOPIC = 'job.notifications.digest';
const CLEANUP_TOPIC = 'job.notifications.cleanup';

export const jobs: JobInputs = {
  'notifications.deliver': {
    events: ({ a, b, c }) => [
      { topic: TOPIC, payload: { notificationId: a.notificationId } },
      { topic: TOPIC, payload: { notificationId: b.notificationId } },
      { topic: TOPIC, payload: { notificationId: c.tenantId } },
    ],
    produced: ({ a }) => readFakeInbox(`owner.${a.subdomain}@example.test`),
  },
  'notifications.digest': {
    events: () => [{ topic: DIGEST_TOPIC, payload: {} }],
    produced: ({ a }) => readFakeInbox(`owner.${a.subdomain}@example.test`),
  },
  'notifications.cleanup': {
    events: () => [{ topic: CLEANUP_TOPIC, payload: {} }],
  },
};
