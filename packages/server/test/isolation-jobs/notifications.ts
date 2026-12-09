// The isolation entry of `notifications.deliver` (packages/server/test/isolation-jobs/README.md):
// the job runs on the queued topic `job.notifications.deliver`. A's event names A's notification
// (the valid event); the others name B's notification and C's tenant in its place. The job
// reads the notification of the payload in A only, so B's and C's ids find nothing and nothing
// of B or C changes.
import type { JobInputs } from './types.ts';

const TOPIC = 'job.notifications.deliver';

export const jobs: JobInputs = {
  'notifications.deliver': {
    events: ({ a, b, c }) => [
      { topic: TOPIC, payload: { notificationId: a.notificationId } },
      { topic: TOPIC, payload: { notificationId: b.notificationId } },
      { topic: TOPIC, payload: { notificationId: c.tenantId } },
    ],
  },
};
