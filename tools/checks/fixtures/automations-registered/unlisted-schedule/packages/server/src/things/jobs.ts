import { defineSchedule } from '@erp/jobs';

export const THINGS_JOB = 'things.follow_up';

defineSchedule({ name: THINGS_JOB, job, everySeconds: 60 });
