// The purposes a payment can have (autobuild/SPEC.md, the contract for callers): what a module does
// when its payment moves. A purpose is registered in every process that works off payments, the
// client app and the worker, by importing the file that defines it. `waiting`, `disputed` and
// `differs` belong to states that come with TWS9S13; until then nothing calls them.
import type { DefinePaymentPurpose, PaymentPurpose } from './types.ts';

/** As the database wants it (`payments_purpose_check`, 4531). */
const KEY = /^[a-z][a-z0-9_.]{0,39}$/;

const purposes = new Map<string, PaymentPurpose>();

/** Registers a purpose. Its key stands in stored payments, so it never changes. */
export const definePaymentPurpose: DefinePaymentPurpose = (p) => {
  if (!KEY.test(p.key)) throw new Error(`payment purpose: "${p.key}" is no key`);
  const known = purposes.get(p.key);
  if (known !== undefined && known !== p) {
    throw new Error(`payment purpose: "${p.key}" is defined twice`);
  }
  purposes.set(p.key, p);
  return p;
};

/** The purpose of a key; undefined when this process does not know it. */
export function paymentPurpose(key: string): PaymentPurpose | undefined {
  return purposes.get(key);
}
