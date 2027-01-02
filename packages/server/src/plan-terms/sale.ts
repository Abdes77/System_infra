// Which plan is sold with how many seats, and the seats of its limits. Nothing is written here.
import type { PlatformApi, PublicPlan, SeatBounds } from '@erp/db';

/** The plan of a signup that names none; its Stripe price carries the lookup key of the same name. */
export const PLAN_KEY = 'standard';

/** The most seats one signup may ask for, whatever the plan's own bounds are. */
export const SEATS_MAX = 100_000;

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

/**
 * The one rule on which plan is sold with how many seats. A plan is sold when it is active and public
 * (`platform_api.plans_public`) or when `opened` gives it, and with a number of seats inside its bounds. Why
 * a plan is not sold is never told apart: unknown, retired and not public are one refusal.
 */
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
 * The limits with `seats` from the subscription: its quantity, capped by the plan's (and
 * overrides') `seats` when those set one. Without a current subscription the limits stay as
 * they are (a workspace made by staff or seeds).
 */
export function limitsWithSeats(
  limits: Readonly<Record<string, number>>,
  quantity: number | null,
): Record<string, number> {
  if (quantity === null) return { ...limits };
  const cap = limits.seats;
  return { ...limits, seats: typeof cap === 'number' ? Math.min(cap, quantity) : quantity };
}
