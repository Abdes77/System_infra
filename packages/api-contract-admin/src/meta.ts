// The `meta` every staff procedure carries and the builder they start from, so none can be
// written without a feature key and a permission.
import { ERRORS } from '@erp/api-contract';
import type { FeatureKey } from '@erp/config';
import { oc } from '@orpc/contract';
import type { StaffPermission } from './roles.ts';

export interface AdminMeta {
  /** Always `admin.core`: staff features are not switched per tenant. */
  feature: FeatureKey;
  /** The permission the staff session's role must hold; without it the answer is `FORBIDDEN`. */
  permission: StaffPermission;
}

/** The error codes of the tenant API plus `NOT_IMPLEMENTED`, what a procedure without a handler answers. */
export const ADMIN_ERRORS = {
  ...ERRORS,
  NOT_IMPLEMENTED: { status: 501, message: 'Not implemented yet' },
} as const;

export function adminProcedure(permission: StaffPermission) {
  return oc.$meta<AdminMeta>({ feature: 'admin.core', permission }).errors(ADMIN_ERRORS);
}
