// The one rule on which plan is sold with how many seats: `signup.start` and every payment page and
// trial of a signup, `billing.checkout`, `billing.preview` and `billing.change` all ask here. A plan
// is sold when it is active and public (`platform_api.plans_public`); or, to a signup, when a valid
// offer staff made opens it (`plan_by_offer`, migration 5986); or, to a workspace, when it is the plan
// the workspace is on (`openOwnPlan`); and with a number of seats inside the plan's bounds. Why a plan is
// not sold is never told apart: unknown, retired and not public are one refusal. Nothing is written here.
import type { OwnPlan, PlatformApi, PublicPlan, SeatBounds } from '@erp/db';

/** Why nothing is sold: the plan, or the number of seats and the bound it breaks. */
export type SaleRefusal =
  | { path: 'planKey'; code: 'plan_not_available' }
  | { path: 'seats'; code: 'seats_out_of_range'; bound: 'min' | 'max'; limit: number };

export interface Sale<Opened extends SeatBounds> {
  planKey: string;
  seats: number;
  /** The plan as an offer or the workspace opens it; asked only for a plan that is not public. */
  opened: (planKey: string) => Promise<Opened | null>;
}

export async function judgeSale<Opened extends SeatBounds>(
  api: Pick<PlatformApi, 'plans_public'>,
  { planKey, seats, opened }: Sale<Opened>,
): Promise<{ plan: PublicPlan | Opened } | { refused: SaleRefusal }> {
  const plan = (await api.plans_public()).find((p) => p.key === planKey) ?? (await opened(planKey));
  if (!plan) return { refused: { path: 'planKey', code: 'plan_not_available' } };
  const { seatMin, seatMax } = plan;
  if (seats < seatMin) {
    return {
      refused: { path: 'seats', code: 'seats_out_of_range', bound: 'min', limit: seatMin },
    };
  }
  if (seatMax !== null && seats > seatMax) {
    return {
      refused: { path: 'seats', code: 'seats_out_of_range', bound: 'max', limit: seatMax },
    };
  }
  return { plan };
}

/**
 * The present plan of a workspace, as far as it is open to that workspace although it is not public:
 * while it is active, for a purchase and for a change; once staff retired it, only to the subscription
 * that runs on it (`runsOn`: the plan of its price, `planOfPrice`; null when neither a line of ours nor a
 * lookup key names one, undefined without a subscription). The platform says which plan it is, never the caller. Null:
 * nothing beside the public plans is open.
 */
export async function openOwnPlan(
  api: Pick<PlatformApi, 'tenant_own_plan'>,
  tenantId: string,
  runsOn?: string | null,
): Promise<OwnPlan | null> {
  const own = await api.tenant_own_plan(tenantId);
  if (!own || own.active) return own;
  return runsOn === null || runsOn === own.key ? own : null;
}

/** For `Sale.opened`: the workspace's own plan (`openOwnPlan`) when it is the one asked for. */
export const openedAsOwn =
  (...[api, tenantId, runsOn]: Parameters<typeof openOwnPlan>) =>
  async (planKey: string): Promise<OwnPlan | null> => {
    const own = await openOwnPlan(api, tenantId, runsOn);
    return own?.key === planKey ? own : null;
  };

/** A signup asks for a payment page or a trial of a plan, or a number of seats, that is not sold. */
export class SaleError extends Error {
  constructor(readonly refusal: SaleRefusal) {
    super(`billing: not sold (${refusal.code})`);
    this.name = 'SaleError';
  }
}

/**
 * `judgeSale` for a signup that exists: throws `SaleError`. `signup` is
 * a row the server read for its own user (or for Stripe's page of it), never an id a caller sent.
 */
export async function assertSignupSale(
  api: Pick<PlatformApi, 'plans_public' | 'signup_plan_by_offer'>,
  signup: { id: string; planKey: string; seats: number },
): Promise<void> {
  const judged = await judgeSale<SeatBounds>(api, {
    planKey: signup.planKey,
    seats: signup.seats,
    opened: () => api.signup_plan_by_offer(signup.id),
  });
  if ('refused' in judged) throw new SaleError(judged.refused);
}
