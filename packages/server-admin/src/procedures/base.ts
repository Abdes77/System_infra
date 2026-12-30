// The oRPC implementer every staff handler starts from: the staff contract with the context the
// gate builds.
import { adminContract } from '@erp/api-contract-admin';
import { implement } from '@orpc/server';
import type { StaffAuditScope } from '../audit.ts';
import type { StaffSession } from '../gate.ts';

export interface AdminContext {
  requestId: string;
  staff: StaffSession;
  /** The permissions of the session's role. */
  permissions: readonly string[];
  /**
   * The audit row of this request (`../audit.ts`): a handler that changes something in a
   * transaction of its own calls `audit.record(tx)` inside it; otherwise the app writes the row
   * after a successful answer.
   */
  audit: StaffAuditScope;
  /**
   * The header `x-staff-task` of a repeated call: the id of the staff task whose answer it waits for
   * (`../staff-tasks/request.ts`). Unchecked text of the caller.
   */
  staffTask?: string;
}

export const impl = implement(adminContract).$context<AdminContext>();
