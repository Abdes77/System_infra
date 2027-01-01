// The plan limits of workflows as the server reads them (docs/design/part-08.md 2.40). The four
// keys and their defaults are in `@erp/config` (`workflow-limits.ts`), where the staff app has them
// too, and are handed on from here. Pure: no I/O.
import {
  DEFAULT_WORKFLOW_LIMITS,
  isLimitValue,
  WORKFLOW_LIMIT_KEYS,
  type WorkflowLimits,
} from '@erp/config';

export { DEFAULT_WORKFLOW_LIMITS, WORKFLOW_LIMIT_KEYS, type WorkflowLimits };

/**
 * The workflow limits of a tenant from its limits map (`ctx.limits`, `tenant_runtime.limits`):
 * each key counts when it is a whole number of 0 or more, else its default (`isLimitValue`).
 */
export function workflowLimitsOf(limits: Readonly<Record<string, number>>): WorkflowLimits {
  const pick = (member: keyof WorkflowLimits): number => {
    const key = WORKFLOW_LIMIT_KEYS[member];
    const v = Object.hasOwn(limits, key) ? limits[key] : undefined;
    return isLimitValue(v) ? v : DEFAULT_WORKFLOW_LIMITS[member];
  };
  return {
    runsPerMonth: pick('runsPerMonth'),
    callsPerMonth: pick('callsPerMonth'),
    emailsPerDay: pick('emailsPerDay'),
    active: pick('active'),
  };
}
