// A file of its own, without the tick: `daily.ts` and the closing of a workspace (`../lifecycle/closing.ts`)
// both ask it, and the tick loads both.
import { usesStripeMock } from '@erp/server';

/** True when this process can ask Stripe, or a stand-in it was pointed at. */
export const hasStripe = (): boolean =>
  Boolean(process.env.STRIPE_SECRET_KEY) ||
  (usesStripeMock() && Boolean(process.env.STRIPE_MOCK_URL));
