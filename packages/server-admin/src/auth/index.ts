// The staff sign-in instance, contained (docs/ARCHITECTURE.md sections 11 and 13, R21).
// createStaffAuth builds it; staffAuthRouter is the only way an outside request reaches it;
// getStaffSession reads the session the admin API accepts; ensureStaffUser makes staff users;
// `user-store.ts` holds the rows the staff-user procedures read and write.

import type { SqlRunner } from '@erp/db';
import type { StaffSession } from '../gate.ts';
import { createStaffAuthInstance } from './instance.ts';
import { staffRouterOver } from './router.ts';
import { readStaffSession } from './session.ts';
import type { StaffAuth, StaffAuthDeps, StaffAuthRouter } from './types.ts';
import { ensureStaffUser as ensureUser, type StaffUserInput } from './users.ts';

export {
  STAFF_AUTH_ALLOWED,
  STAFF_AUTH_BASE_PATH,
  STAFF_AUTH_BLOCKED,
  STAFF_PASSKEY_FRESH_ROUTES,
  STAFF_PASSKEY_FRESH_SECONDS,
  STAFF_PASSKEY_SESSION_ROUTES,
  type StaffAuthRoute,
} from './allow-list.ts';
export { type CommandStaff, findStaffByEmail } from './command-staff.ts';
export { ENROLMENT_CLOSED, enrolmentOpen, STAFF_ENROL_DAYS } from './enrolment.ts';
export {
  STAFF_CODE_SECONDS,
  STAFF_COOKIE_PREFIX,
  STAFF_SESSION_SECONDS,
  secondFactorKey,
  staffInstanceOf,
  staffPasskeyOrigin,
  staffPasskeyRpId,
} from './instance.ts';
export {
  editorRights,
  lastManagerLeft,
  lockStaffChanges,
  lockStaffChangesShared,
  type ManagerChange,
  STAFF_CHANGE_LOCK_KEY,
} from './managers.ts';
export { staffNames } from './names.ts';
export { readStaffRolePermissions } from './role-rows.ts';
export {
  deleteStaffRoleRow,
  insertStaffRoleRow,
  listStaffRoleRows,
  readStaffRoleRow,
  type StaffRoleRow,
  type StaffRoleWrite,
  updateStaffRoleRow,
} from './role-store.ts';
export { adminAuthSecret, adminKeysProblem, adminSecretProblem } from './secret.ts';
export { base32Bytes, base32Text, newTotpSecret, totpCode, totpSecretOf } from './totp.ts';
export type { StaffAuth, StaffAuthDeps, StaffAuthEndpoint, StaffAuthRouter } from './types.ts';
export {
  endStaffSessions,
  endSupportAccess,
  listStaffUserRows,
  openStaffEnrolment,
  readStaffUserRow,
  type StaffUserRow,
  type StaffUserWrite,
  type SupportHolders,
  setStaffUserDisabled,
  setStaffUserRole,
  staffEmailTaken,
  staffIdsOfRole,
  staffWithoutAuthenticator,
  writeStaffUserRow,
} from './user-store.ts';
export { SEEDED_STAFF, type StaffUserInput } from './users.ts';

let shared: StaffAuth | undefined;
const sharedStaffAuth = (): StaffAuth => {
  shared ??= createStaffAuthInstance();
  return shared;
};

/** Builds the staff instance. Without arguments the other functions share one instance. */
export function createStaffAuth(deps?: StaffAuthDeps): StaffAuth {
  if (deps === undefined) return sharedStaffAuth();
  return createStaffAuthInstance(deps);
}

/** The router mounted at /api/auth of the admin host: allow-listed routes only, the rest 404. */
export function staffAuthRouter(auth?: StaffAuth): StaffAuthRouter {
  return staffRouterOver(() => auth ?? sharedStaffAuth());
}

/** The staff session of a request (R21), or null; the admin app's session provider. */
export function getStaffSession(request: Request, auth?: StaffAuth): Promise<StaffSession | null> {
  if (!request.headers.get('cookie')) return Promise.resolve(null);
  return readStaffSession(request, auth ?? sharedStaffAuth());
}

/**
 * Creates or updates a staff user (server code only: the seed, the owner command and tests);
 * returns its id. `tx`: write on this transaction of the caller instead of one of its own.
 */
export function ensureStaffUser(
  input: StaffUserInput,
  auth?: StaffAuth,
  tx?: SqlRunner,
): Promise<string> {
  return ensureUser(input, auth ?? sharedStaffAuth(), tx);
}
