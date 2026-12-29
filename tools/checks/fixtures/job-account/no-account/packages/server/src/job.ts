// A new job that does not say what it does for an account that does not pay.
import { defineJob } from '@erp/jobs';

defineJob({
  name: 'fixture.reminder',
  queue: 'automation',
  feature: 'core',
  handler: async () => {},
});
