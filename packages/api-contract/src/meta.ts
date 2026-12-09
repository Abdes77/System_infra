// The `meta` every procedure carries (docs/ARCHITECTURE.md section 4, item 7) and the one builder
// procedures start from, so none can be written without a feature key and a scope.
import type { FeatureKey } from '@erp/config';
import type { GrantKey } from '@erp/permissions';
import { oc } from '@orpc/contract';
import { ERRORS } from './errors.ts';

/** `tenant`: on a tenant host, signed in. `app`: on `app.<domain>`, no tenant. `public`: no session. */
export const SCOPES = ['tenant', 'app', 'public'] as const;
export type ProcedureScope = (typeof SCOPES)[number];

export interface ProcedureMeta {
  /** A key of `FEATURES`; a tenant without it gets `NOT_FOUND`, like an unknown path. */
  feature: FeatureKey;
  scope: ProcedureScope;
  /** Answers while the tenant is locked for non-payment; every other procedure gets `TENANT_LOCKED`. */
  lockExempt?: boolean;
  /**
   * A grant the user must hold (permissions.md); without it the answer is `FORBIDDEN`. A list
   * means "any of them"; an empty list refuses everyone.
   */
  grant?: GrantKey | readonly GrantKey[];
}

/** The start of every procedure: its meta and the error codes of `errors.ts`. */
export function procedure(meta: ProcedureMeta) {
  return oc.$meta<ProcedureMeta>(meta).errors(ERRORS);
}
