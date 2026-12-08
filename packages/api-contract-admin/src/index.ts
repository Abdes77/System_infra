// @erp/api-contract-admin: the staff contract (docs/ARCHITECTURE.md section 13) and the staff
// roles. Staff only: never imported by the client app.
export { type ContractJson, contractToJson, procedurePaths } from '@erp/api-contract';
export { permissionProblems } from './check.ts';
export {
  type AdminContract,
  type AuditEntry,
  adminContract,
  auditEntrySchema,
  type ChangeItem,
  changeItemSchema,
  type Overrides,
  overridesSchema,
  type StaffRole,
  type StaffRoleSaveInput,
  type StaffUser,
  type StaffUserAddInput,
  type StaffUserSetDisabledInput,
  type StaffUserSetRoleInput,
  staffMeSchema,
  staffRoleSaveInputSchema,
  staffRoleSchema,
  staffUserAddInputSchema,
  staffUserSchema,
  staffUserSetDisabledInputSchema,
  staffUserSetRoleInputSchema,
  type TemplateDraft,
  type TemplateSummary,
  type TemplateVersion,
  type TenantDetail,
  templateDraftSchema,
  templateSummarySchema,
  templateVersionSchema,
  tenantDetailSchema,
  tenantSummarySchema,
  type UpgradeApplyResult,
  type UpgradeCandidate,
  type UpgradePlanResult,
  type UsageDay,
  upgradeApplyResultSchema,
  upgradeCandidateSchema,
  upgradePlanResultSchema,
  usageDaySchema,
} from './contract.ts';
export { STAFF_ONLY_MARKER } from './marker';
export { ADMIN_ERRORS, type AdminMeta, adminProcedure } from './meta.ts';
export {
  isStaffPermission,
  ROLE_VOCABULARY,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
  type StaffPermission,
  type StaffRoleKey,
} from './roles.ts';
