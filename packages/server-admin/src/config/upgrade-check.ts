// The workflow checks and the notices of a template upgrade and of `upgrades.rollback` (T08ES18b,
// TUI04S01e). They stand in `@erp/server` (`workflows/upgrade-check.ts`), because installing layers
// asks the checks as well.
export {
  changedRoleConditions,
  ROLE_CONDITION_HIDDEN,
  type RoleConditionFound,
  type RoleConditionNotice,
  roleConditionNotices,
  type WorkflowUpgradeInput,
  workflowUpgradeIssues,
} from '@erp/server';
