import { defineJob } from '@erp/jobs';

export const staffJob = defineJob({
  name: 'staff.cleanup',
  queue: 'staff',
  feature: 'admin.core',
  handler: async () => {},
});
