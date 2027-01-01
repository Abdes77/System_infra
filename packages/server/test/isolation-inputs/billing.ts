// Isolation inputs of `billing.*`: no input carries an id; the tenant comes from the host, and the
// subscription of `preview`, `change`, `cancel` and `resume` is the one the server finds for that tenant, and the
// tenant of `checkout` the one its session names (the input schemas are strict: a body naming a
// subscription or a tenant is refused).
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'billing.status': { input: () => undefined, swap: {} },
  // The owner is the billing user, but the seeded tenant has no Stripe customer: "not found".
  'billing.portal': { input: () => undefined, swap: {}, valid: [404] },
  // The isolation plan holds every tenant key, `billing.self_service` too; the owner pays.
  'billing.plans': { input: () => undefined, swap: {} },
  // The seeded subscription row has no Stripe subscription and the tenant no Stripe customer:
  // `VALIDATION` `no_subscription`, after the guard and the feature passed.
  'billing.preview': { input: () => ({ planKey: 'standard', seats: 100 }), swap: {}, valid: [422] },
  // The seeded subscription row is current: `VALIDATION` `has_subscription`, after the guard,
  // before any plan is read or any Stripe call is made.
  'billing.checkout': {
    input: () => ({ planKey: 'standard', seats: 100 }),
    swap: {},
    valid: [422],
  },
  'billing.change': {
    input: () => ({ planKey: 'standard', seats: 100, prorationDate: 1_700_000_000 }),
    swap: {},
    valid: [422],
  },
  // The same row: `no_subscription`, after the guard, before any Stripe call is made.
  'billing.cancel': {
    input: () => ({ endsAt: '2027-01-31T00:00:00.000Z' }),
    swap: {},
    valid: [422],
  },
  'billing.resume': { input: () => undefined, swap: {}, valid: [422] },
  // The same row: `has_subscription`, after the guard; an offer's id names no tenant.
  'billing.takeOffer': { input: () => ({ offerId: newId() }), swap: {}, valid: [422] },
};
