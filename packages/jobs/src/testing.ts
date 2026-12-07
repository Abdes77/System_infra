// @erp/jobs/testing: helpers for tests.
import { clearRegistry } from './registry.ts';

/** Empties the registries of jobs, subscriptions and schedules. */
export function resetJobs(): void {
  clearRegistry();
}
