// `advertisingFunds.*` (track TADY, autobuild/SPEC.md Q41.524): our fee on the advertising money
// of tenants. Fees are whole basis points, 0 to 10,000; null is "not set", which is not 0.
import { z } from 'zod';
import { adminProcedure } from '../meta.ts';

const feeBp = z.number().int().min(0).max(10_000);

const fees = {
  /** Every plan with its fee; null where none is set. */
  list: adminProcedure('advertising.read')
    .input(z.object({}))
    .output(
      z.object({
        plans: z.array(
          z.object({
            planKey: z.string(),
            feeBp: feeBp.nullable(),
            /** ISO time the fee was last set. */
            setAt: z.string().nullable(),
          }),
        ),
      }),
    ),
  /** Sets a plan's fee. An unknown plan: `VALIDATION` `unknown_plan`. */
  setPlan: adminProcedure('advertising.money')
    .input(z.object({ planKey: z.string(), feeBp }))
    .output(z.object({ planKey: z.string(), feeBp })),
  /** Gives one tenant its own fee; null returns it to its plan's. */
  setTenant: adminProcedure('advertising.money')
    .input(z.object({ tenantId: z.string(), feeBp: feeBp.nullable() }))
    .output(z.object({ tenantId: z.string(), feeBp: feeBp.nullable() })),
};

export const advertisingFunds = { fees };
