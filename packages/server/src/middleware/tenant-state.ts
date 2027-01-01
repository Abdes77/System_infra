// Item 6 of the request path: the state of the tenant from `tenant_runtime` and its billing state
// from `billing_state` (docs/design/part-06.md 2.13 and 4.3; the stage of docs/design/part-01.md
// 2.5 is its `stage`), read together and cached for 30 s per tenant. `limits.seats` is the
// subscription's quantity (capped by the plan's), see ../billing. A trial loses its offer's
// features and takes its offer's limits; a read-only tenant under a policy with
// `readonly_features` keeps only those and the lock-exempt procedures' features; a tenant whose
// billing state is `closed` is closed (the request path answers NOT_FOUND) before the job that
// stores it has run. The reader itself is `runtimeReaderWith` (runtime.ts), which the portal API
// shares.
import { allowanceIn, tenantLimitsAndEnd } from '../billing/index.ts';
import {
  type FreshRuntimeReader,
  RUNTIME_TTL_MS,
  type RuntimeReader,
  runtimeReaderWith,
} from './runtime.ts';

export { type FreshRuntimeReader, RUNTIME_TTL_MS, type RuntimeReader };

/**
 * The member API's reader: the limits with the subscription's seats, the billing state applied, and for a
 * workspace that is cancelled or shut what its end is (`TenantState.end`).
 */
export function runtimeReader(now?: () => number): FreshRuntimeReader {
  return runtimeReaderWith({ limitsAndEndOf: tenantLimitsAndEnd }, now, allowanceIn);
}
