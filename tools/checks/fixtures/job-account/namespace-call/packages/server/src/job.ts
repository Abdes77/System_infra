// A job defined through a namespace import, without its account: the check reads this call too.
import * as jobs from '@erp/jobs';

jobs.defineJob({
  name: 'fixture.reminder',
  queue: 'automation',
  feature: 'core',
  handler: async () => {},
});
