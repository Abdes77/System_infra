// A file of one listed job gains a second job, whose payload has an `account` that is not the
// job's own.
import { defineJob } from '@erp/jobs';

defineJob({ name: 'fixture.old', queue: 'bulk', feature: 'core', handler: async () => {} });
defineJob({
  name: 'fixture.new',
  queue: 'bulk',
  feature: 'core',
  handler: async () => ({ again: { account: 'records' } as never }),
});
