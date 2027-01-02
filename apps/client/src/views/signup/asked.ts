/**
 * What a link to `/signup` asks for. Kept through sign-in and the way back from payment. `withoutOffer`:
 * the offer was refused after its trial's code, so the signup goes on without one and names no code.
 */
export type Asked = { offer?: string; plan?: string; seats?: number; withoutOffer?: true };

const OFFER_MAX = 40;
const PLAN = /^[A-Za-z0-9_.-]{1,64}$/;
const SEATS_MAX = 100_000;

/** The four of an address or of the kept copy; anything else is dropped. */
export function askedOf(search: Record<string, unknown>): Asked {
  const asked: Asked = {};
  // The router reads `?seats=2` as a number, and the kept copy holds one.
  const text = (value: unknown): string =>
    typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  const offer = text(search.offer);
  if (/^(1|true)$/.test(String(search.withoutOffer))) asked.withoutOffer = true;
  else if (offer !== '' && offer.length <= OFFER_MAX) asked.offer = offer;
  const plan = text(search.plan);
  if (PLAN.test(plan)) asked.plan = plan;
  const seats = text(search.seats);
  if (/^\d+$/.test(seats) && Number(seats) >= 1 && Number(seats) <= SEATS_MAX) {
    asked.seats = Number(seats);
  }
  return asked;
}
