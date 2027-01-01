// The plan limits of workflows (docs/design/part-08.md 2.40): four keys of the plan's limits map
// (the map that carries `seats` and part 4's keys), which staff raise per tenant with the limit
// override (`overrides.setLimit`). Pure and browser-safe. The server reads them with
// `workflowLimitsOf` (`packages/server/src/workflows/limits.ts`), by the one rule `isLimitValue`.

/** The four limits of one tenant's workflows. */
export interface WorkflowLimits {
  /** Runs started in one UTC month; a trigger over it starts no run (`skipped_limit`). */
  runsPerMonth: number;
  /** Connector calls in one UTC month; a step over it fails with `limit_calls`. */
  callsPerMonth: number;
  /** Emails sent by steps in one UTC day; a step over it fails with `limit_emails`. */
  emailsPerDay: number;
  /** Enabled workflows, checked at `builder.publish` (`too_many_active`). */
  active: number;
}

/** The key of each limit in the plan's limits map and in an override. */
export const WORKFLOW_LIMIT_KEYS = {
  runsPerMonth: 'workflows.runsPerMonth',
  callsPerMonth: 'workflows.callsPerMonth',
  emailsPerDay: 'workflows.emailsPerDay',
  active: 'workflows.active',
} as const satisfies Record<keyof WorkflowLimits, string>;

/** The limits where neither the plan nor an override sets one. */
export const DEFAULT_WORKFLOW_LIMITS: Readonly<WorkflowLimits> = Object.freeze({
  runsPerMonth: 2000,
  callsPerMonth: 5000,
  emailsPerDay: 200,
  active: 50,
});
