// What the two measures of `ads-funds.mjs` share (KAD15 there, KAD16 in ads-funds-ledger.mjs): days
// and amounts written from contract section 8, the generator of numbers, and how an invoice of the
// stand-in's ledger (`GET /mock/ledger`) reads. Nothing of the product is imported.

export const SEED = 20_261_224;
/** The fee of every tenant, in hundredths of a per cent: 15%. */
export const FEE_BP = 1_500;
/** Commands a worker does at the same time. */
export const PARALLEL = 8;

export const DAY_MS = 86_400_000;
export const MINUTE_MS = 60_000;
export const FIRST_MONTH = '2027-01';

export const monthOf = (at) => new Date(at).toISOString().slice(0, 7);
export const dayOf = (at) => new Date(at).toISOString().slice(0, 10);
export const startOf = (month, ahead = 0) => {
  const [year, number] = month.split('-').map(Number);
  return Date.UTC(year, number - 1 + ahead, 1);
};
export const monthAfter = (month, ahead = 1) => monthOf(startOf(month, ahead));
export const daysIn = (month) => (startOf(month, 1) - startOf(month)) / DAY_MS;
/** The days left of the month of `at`, that day included. */
export const daysLeft = (at) => daysIn(monthOf(at)) - new Date(at).getUTCDate() + 1;
export const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY_MS;
export const addDays = (day, days) => dayOf(Date.parse(day) + days * DAY_MS);
/** `minor` for `part` of `whole` days, rounded up; exact, since both numbers are small. */
export const shareUp = (minor, part, whole) => Math.ceil((minor * part) / whole);
/** The fee on this media, rounded half away from zero; exact, since both numbers are small. */
export const feeOn = (mediaMinor, feeBp) => Math.floor((mediaMinor * feeBp + 5_000) / 10_000);
export const sum = (items, of) => items.reduce((total, item) => total + of(item), 0);

/** A generator of numbers from 0 to 1 (mulberry32) for these parts. */
export function rngOf(...parts) {
  let state = 0x9e3779b9;
  for (const part of parts) {
    state = Math.imul(state ^ (Number(part) + 0x7f4a7c15), 0x85ebca6b);
    state ^= state >>> 13;
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export const billed = ({ mediaMinor, feeMinor, taxMinor }) => mediaMinor + feeMinor + taxMinor;
/** Whether money came for an invoice of the stand-in's ledger: by card, or from customer credit. */
export const isCovered = (invoice) =>
  invoice.status === 'paid' && invoice.paidMinor + invoice.creditUsedMinor >= billed(invoice);
/** Stripe marked it paid and left the rest, too small to charge, as a debt on the balance. */
export const isShort = (invoice) => {
  const gap = billed(invoice) - invoice.creditUsedMinor;
  return invoice.status === 'paid' && invoice.paidMinor === 0 && gap > 0 && gap < 50;
};

/** The command was under way when its worker died. */
export class Died extends Error {}

/** Does `work` for each item, at most `limit` at once. */
export async function each(items, limit, work) {
  const waiting = [...items];
  const run = async () => {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await work(item);
  };
  await Promise.all(Array.from({ length: Math.min(limit, waiting.length) }, run));
}

let senders = 0;
/**
 * The address an event is sent from, another one for each (198.18.0.0/15, kept for measurements).
 * The sign-in limits count the webhook by address, 100 a minute, and events without one share one
 * count. These measures are about the money, not about that limit: a refused event would only come
 * again later, as Stripe sends it.
 */
export function senderAddress() {
  const n = senders++ % 65_536;
  return `198.18.${n >> 8}.${n & 255}`;
}
