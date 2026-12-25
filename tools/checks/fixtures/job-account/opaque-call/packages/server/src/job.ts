// The job's definition is built elsewhere: the check could not read its account.
import { defineJob } from '@erp/jobs';

const def = {
  name: 'fixture.reminder',
  queue: 'automation' as const,
  feature: 'core',
  handler: async () => {},
};
defineJob(def);
