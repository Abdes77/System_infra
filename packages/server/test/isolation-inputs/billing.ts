// Isolation inputs of `billing.*`: no input carries an id; the tenant comes from the host.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'billing.status': { input: () => undefined, swap: {} },
  // The owner is the billing user, but the seeded tenant has no Stripe customer: "not found".
  'billing.portal': { input: () => undefined, swap: {}, valid: [404] },
};
