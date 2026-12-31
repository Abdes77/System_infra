// The workflow checks of a template upgrade and of `upgrades.rollback` (T08ES18b). They stand in
// `@erp/server` (`workflows/upgrade-check.ts`), because installing layers asks them as well.
export { type WorkflowUpgradeInput, workflowUpgradeIssues } from '@erp/server';
