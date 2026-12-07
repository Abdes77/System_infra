// The role this process connects as when a call names none (docs/contracts/tenancy.md §4.1).
import type { DbRole } from './contract.ts';

let processRole: DbRole = 'client';

/** Sets the role this process connects as when a call names none; `client` until called. */
export function setDbRole(role: DbRole): void {
  processRole = role;
}

export function currentDbRole(): DbRole {
  return processRole;
}
