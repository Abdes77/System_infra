// @erp/permissions: the access policy computed from roles and rules
// (docs/contracts/permissions.md §1, §2). Pure and safe for the browser.
export * from './contract.ts';
export {
  type ChangedConditions,
  type CoverOptions,
  conditionNames,
  covers,
  coversChangedConditions,
  coversMovedMember,
  coversPlacedChange,
  coversPlacedRole,
  type DelegationReason,
  type DelegationResult,
  type OpenedField,
  openedBeyond,
  type RolePlaces,
} from './delegation.ts';
export * from './org.ts';
export {
  actionPolicy,
  buildAccessPolicy,
  grantsOf,
  intersectPolicies,
  limitWrites,
  namedRule,
  readOnlyPolicy,
} from './policy.ts';
export { restrictRecord } from './portal.ts';
export { buildServicePolicy, type CoverIssue, coverIssues } from './service.ts';
export { expandTagRules, hasUnexpandedTags } from './tags.ts';
export * from './vars.ts';
