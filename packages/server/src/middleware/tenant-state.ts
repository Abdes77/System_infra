// Item 6 of the request path: the state of the tenant from `tenant_runtime` and its non-payment
// stage from `billing_stage` (docs/design/part-01.md 2.5), read together and cached for 30 s.
// `limits.seats` is the subscription's quantity (capped by the plan's), see ../billing. The
// reader itself is `runtimeReaderWith` (runtime.ts), which the portal API shares.
import { tenantLimits } from '../billing/index.ts';
import { RUNTIME_TTL_MS, type RuntimeReader, runtimeReaderWith } from './runtime.ts';

export { RUNTIME_TTL_MS, type RuntimeReader };

/** The member API's reader: the limits with the subscription's seats. */
export function runtimeReader(now?: () => number): RuntimeReader {
  return runtimeReaderWith(tenantLimits, now);
}
