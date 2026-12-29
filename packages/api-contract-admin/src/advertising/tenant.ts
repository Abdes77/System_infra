// `admin.advertising.tenant.*` and `.limits.*` (Q41.1187): one tenant's advertising, its modes and stops,
// and what it may spend. A staff procedure writes rows and queues a job; it never waits for a platform.
// An id of another tenant than the named one is `NOT_FOUND`.
//
// The one path of the money is `admin.advertising.funds`: the router `advertisingFunds = { fees, funds }`
// (track TADY) is mounted there as `{ ...advertisingFunds.funds, fees: advertisingFunds.fees }`, so
// `funds.get`, `.list`, `.adjust`, `.refund`, `.compare` and `funds.fees.list`, `.setPlan`, `.setTenant`.
// `advertisingFunds.*` stays as the old name until no caller is left.
import { adminProcedure } from '../meta.ts';
import {
  advertisingLimitsSetCeilingInputSchema,
  advertisingLimitsSetCeilingOutputSchema,
  advertisingLimitsSetErrorSchema,
  advertisingLimitsSetInputSchema,
  advertisingLimitsSetOutputSchema,
  advertisingTenantGetInputSchema,
  advertisingTenantGetOutputSchema,
  advertisingTenantSetModeInputSchema,
  advertisingTenantSetModeOutputSchema,
  advertisingTenantStartInputSchema,
  advertisingTenantStartOutputSchema,
  advertisingTenantStopInputSchema,
  advertisingTenantStopOutputSchema,
} from './schemas.ts';

export const advertisingTenant = {
  get: adminProcedure('advertising.read')
    .input(advertisingTenantGetInputSchema)
    .output(advertisingTenantGetOutputSchema),
  setMode: adminProcedure('advertising.manage')
    .input(advertisingTenantSetModeInputSchema)
    .output(advertisingTenantSetModeOutputSchema),
  stop: adminProcedure('advertising.manage')
    .input(advertisingTenantStopInputSchema)
    .output(advertisingTenantStopOutputSchema),
  /** Ends a stop by staff or for `changed_outside`. It accepts no terms and sets no budget. */
  start: adminProcedure('advertising.manage')
    .input(advertisingTenantStartInputSchema)
    .output(advertisingTenantStartOutputSchema),
};

export const advertisingLimits = {
  /** `VALIDATION` with a code of `advertisingLimitsErrors.set`. */
  set: adminProcedure('advertising.money')
    .input(advertisingLimitsSetInputSchema)
    .output(advertisingLimitsSetOutputSchema),
  setCeiling: adminProcedure('advertising.money')
    .input(advertisingLimitsSetCeilingInputSchema)
    .output(advertisingLimitsSetCeilingOutputSchema),
};
export const advertisingLimitsErrors = { set: advertisingLimitsSetErrorSchema };
