// The one decision of the non-payment stage, shared by the member and the portal request paths.
// It imports types only, so it loads neither the sign-in library nor the billing code.
import type { ErrorCode, ProcedureMeta } from '@erp/api-contract';
import type { BillingStageName } from '@erp/db';

/**
 * The one decision of the non-payment stage (docs/design/part-01.md 2.5): `shut` refuses every
 * procedure that is not `lockExempt` with `TENANT_LOCKED`; `restricted` (read-only) refuses every
 * procedure that is neither `lockExempt` nor `effect: 'read'` with `TENANT_READ_ONLY`. A procedure
 * without `effect` counts as `change`. `null`: the stage allows the call.
 */
export function stageRefusal(
  meta: Pick<ProcedureMeta, 'lockExempt' | 'effect'>,
  stage: BillingStageName,
): Extract<ErrorCode, 'TENANT_LOCKED' | 'TENANT_READ_ONLY'> | null {
  if (meta.lockExempt) return null;
  if (stage === 'shut') return 'TENANT_LOCKED';
  if (stage === 'restricted' && (meta.effect ?? 'change') !== 'read') return 'TENANT_READ_ONLY';
  return null;
}
