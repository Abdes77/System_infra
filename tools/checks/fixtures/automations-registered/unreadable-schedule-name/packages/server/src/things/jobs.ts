import { defineSchedule } from '@erp/jobs';

export function every(name: string) {
  defineSchedule({ name, job: jobOf(name), everySeconds: 60 });
}
