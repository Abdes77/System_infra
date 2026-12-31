// The layers of a company's industry (track TIP8, docs/design/part-48.md): installing modules and packs
// with their roles, who holds a role, and which roles the system may give.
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
  noDeadAssignments,
  type PublishedStack,
  retireDeadAssignments,
  type SystemAdminRoles,
  systemAdminRoles,
} from './roles.ts';
