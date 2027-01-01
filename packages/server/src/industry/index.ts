// The layers of a company's industry (track TIP8, docs/design/part-48.md): installing modules and packs
// with their roles, who holds a role, which roles the system may give, and what the company's packs say.
export {
  type ChangeKind,
  type ChangeState,
  type InstallAnswer,
  type InstallBy,
  InstallConflictError,
  type InstallConflictReason,
  type RefusedRole,
  type RoleSet,
} from './changes.ts';
export {
  type AssignedRole,
  assignedRolesOf,
  type RolePlace,
  type StillAssigned,
} from './holders.ts';
export { type InstallInput, type InstallOptions, installLayers } from './install.ts';
export { layerHasDataText } from './layer-data-text.ts';
export {
  adminRoleIds,
  noDeadAssignments,
  type PublishedStack,
  retireDeadAssignments,
  type SystemAdminRoles,
  systemAdminRoles,
  withAdminRoles,
} from './roles.ts';
export { activePack, type PackContext, packSection, packSections } from './sections.ts';
