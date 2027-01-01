// The `meta` every staff procedure carries and the builder they start from, so none can be
// written without a feature key and a permission.
import { ERRORS, type ProcedureEffect, viewSchemas } from '@erp/api-contract';
import type { FeatureKey } from '@erp/config';
import type { ModuleViewSpec } from '@erp/module-registry';
import { ContractProcedure, oc } from '@orpc/contract';
import type { StaffPermission } from './roles.ts';

export interface AdminMeta {
  /** Always `admin.core`: staff features are not switched per tenant. */
  feature: FeatureKey;
  /** The permission the staff session's role must hold; without it the answer is `FORBIDDEN`. */
  permission: StaffPermission;
  /**
   * What the procedure does, for the catalogue of names (`./modules`). Only a view or an operation
   * sets it; whether a call is audited does not follow from it (`READ_ONLY_PROCEDURES` of
   * packages/server-admin).
   */
  effect?: ProcedureEffect;
}

/** The error codes of the tenant API plus `NOT_IMPLEMENTED`, what a procedure without a handler answers. */
export const ADMIN_ERRORS = {
  ...ERRORS,
  NOT_IMPLEMENTED: { status: 501, message: 'Not implemented yet' },
} as const;

export function adminProcedure(permission: StaffPermission) {
  return oc.$meta<AdminMeta>({ feature: 'admin.core', permission }).errors(ADMIN_ERRORS);
}

/**
 * The procedure of a staff view, `views.<module>.<name>` (design part 60, 4.2): effect `read`, input
 * and output from the spec, as `viewProcedure` makes one of the tenant's API. A refused input answers
 * `VALIDATION`. What it gives is no builder, so that nothing is changed after it.
 */
export function staffViewProcedure<const S extends ModuleViewSpec>(
  permission: StaffPermission,
  spec: S,
) {
  const { input, output } = viewSchemas(spec);
  const built = oc
    .$meta<AdminMeta>({ feature: 'admin.core', permission, effect: 'read' })
    .errors(ADMIN_ERRORS)
    .input(input)
    .output(output);
  return new ContractProcedure(built['~orpc']);
}
