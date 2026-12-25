// Another name for defineJob: the check could not read the call, so the name is refused.
import { defineJob as dj } from '@erp/jobs';

dj({
  name: 'fixture.reminder',
  queue: 'automation',
  feature: 'core',
  handler: async () => {},
});
