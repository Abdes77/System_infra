// The isolation entries of the jobs of shared screens (packages/server/test/isolation-jobs/README.md).
// The scheduled job `screens.share.expire` runs on its queued topic with an empty payload (a
// schedule gives it none): it reads and changes the shares of the run's tenant only.
import type { JobInputs } from './types.ts';

const EXPIRE_TOPIC = 'job.screens.share.expire';

export const jobs: JobInputs = {
  'screens.share.expire': {
    events: () => [{ topic: EXPIRE_TOPIC, payload: {} }],
  },
};
