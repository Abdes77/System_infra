// The text of a service credit on a customer's Stripe balance and invoice (T11C): not an email,
// but its words come from the same catalog.
import { emailText } from './text.ts';

/** `Service credit 2026-11`: the description of the credit for `month` (`YYYY-MM`). */
export function serviceCreditText(month: string, lang = 'en'): string {
  return emailText('serviceCredit.description', lang, { month });
}
