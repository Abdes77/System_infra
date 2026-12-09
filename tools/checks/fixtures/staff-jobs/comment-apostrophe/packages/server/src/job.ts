import { defineJob } from '@erp/jobs';

export const staffJob = defineJob({
  handler: async () => {
    // the tenant's rows are not touched here
  },
  name: 'staff.cleanup',
  queue: 'staff',
  feature: 'admin.core',
});
