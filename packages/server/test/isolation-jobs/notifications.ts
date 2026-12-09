// The isolation entry of `notifications.deliver` (packages/server/test/isolation-jobs/README.md):
// the job runs on the queued topic `job.notifications.deliver`. A's event names a fresh uuid; the
// others name B's record and C's tenant as the notification. None is a notification of A, so the
// job finds nothing in A and changes nothing anywhere. T07AS05 points it at real notification ids.
import { newId } from '@erp/db/id';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.notifications.deliver';

export const jobs: JobInputs = {
  'notifications.deliver': {
    events: ({ b, c }) => [
      { topic: TOPIC, payload: { notificationId: newId() } },
      { topic: TOPIC, payload: { notificationId: b.recordId } },
      { topic: TOPIC, payload: { notificationId: c.tenantId } },
    ],
  },
};
