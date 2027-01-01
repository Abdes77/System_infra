// The roles a form of a workflow offers: those of members. A workflow neither runs as a role for the
// customers of the portal nor reaches or starts for one: the server's check answers `missing_ref`
// for it, as for a role that is gone.
import { isMemberRole, type LiveObject } from '@erp/config';
import type { RolePickerRole } from '../forms/RolePicker.tsx';
import { rolePickerRoles } from '../portal-notes.tsx';
import { type RoleObject, rolesOf } from '../roles-editor/model.ts';

/** The roles a workflow can run as, in the order of the draft. */
export function memberRolesOf(objects: readonly LiveObject[]): RoleObject[] {
  return rolesOf(objects).filter((r) => isMemberRole(r.body));
}

/** For the picker of several: a portal role stands there only while it is chosen, to be taken out. */
export function memberRoleChoices(
  objects: readonly LiveObject[],
  chosen: readonly string[],
): RolePickerRole[] {
  return rolePickerRoles(objects).filter((r) => r.audience !== 'portal' || chosen.includes(r.id));
}
