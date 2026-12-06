// The oRPC implementer every staff handler starts from: the staff contract with the context the
// gate builds.
import { adminContract } from '@erp/api-contract-admin';
import { implement } from '@orpc/server';
import type { StaffSession } from '../gate.ts';

export interface AdminContext {
  requestId: string;
  staff: StaffSession;
  /** The permissions of the session's role. */
  permissions: readonly string[];
}

export const impl = implement(adminContract).$context<AdminContext>();
