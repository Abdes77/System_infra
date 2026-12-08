// The role this process connects as when a call names none (docs/contracts/tenancy.md §4.1).
import type { DbRole } from './contract.ts';

let processRole: DbRole = 'client';

/** Sets the role this process connects as when a call names none; `client` until called. */
export function setDbRole(role: DbRole): void {
  assertNotDispatch(role, 'setDbRole');
  processRole = role;
}

/** The role this process connects as when a call names none. */
export function currentDbRole(): DbRole {
  return processRole;
}

/**
 * `erp_dispatch` holds nothing on tenant, platform or sign-in data (tenancy.md §1.8): the ways
 * to that data refuse it before any connection is opened.
 */
export function assertNotDispatch(role: DbRole, where: string): void {
  if (role === 'dispatch') {
    throw new TypeError(`${where}: the role "dispatch" reaches no tenant or platform data`);
  }
}
