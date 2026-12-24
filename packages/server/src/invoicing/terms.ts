// The payment terms of an invoice (design part 15, section 4.6): when it is due and what the buyer
// quotes when paying. Pure: no clock, no time zone.

import { swedishOcr } from '@erp/einvoice';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_TERMS_DAYS = 365;

export class TermsError extends Error {
  readonly code: 'ocr_not_possible';

  constructor(code: 'ocr_not_possible') {
    super(`invoice terms: ${code}`);
    this.name = 'TermsError';
    this.code = code;
  }
}

/** The calendar date `termsDays` days after `issueDate`, both `YYYY-MM-DD`. */
export function dueDate(issueDate: string, termsDays: number): string {
  if (!Number.isInteger(termsDays) || termsDays < 0 || termsDays > MAX_TERMS_DAYS) {
    throw new RangeError('the payment terms are 0 to 365 days');
  }
  const parts = DATE.exec(issueDate);
  if (parts === null) throw new RangeError('the issue date is not YYYY-MM-DD');
  const date = new Date(0);
  date.setUTCFullYear(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  // A day that does not exist, such as 30 February, would have rolled over into another one.
  if (date.toISOString().slice(0, 10) !== issueDate) {
    throw new RangeError('the issue date is not a calendar date');
  }
  date.setUTCDate(date.getUTCDate() + termsDays);
  if (date.getUTCFullYear() > 9999) throw new RangeError('the due date is past the year 9999');
  return date.toISOString().slice(0, 10);
}

/**
 * The `supply` a product of this `kind` is sold as: `goods` for `goods`, `services` for `service`;
 * `null` for no kind or one that says nothing.
 */
export function supplyOf(kind: string | null): 'goods' | 'services' | null {
  if (kind === 'goods') return 'goods';
  return kind === 'service' ? 'services' : null;
}

/**
 * With `ocr`, a Swedish OCR reference made from the digits of the invoice number; otherwise the
 * number itself.
 */
export function paymentReference(number: string, options: { ocr: boolean }): string {
  if (!options.ocr) return number;
  try {
    return swedishOcr(number.replace(/[^0-9]/g, ''));
  } catch (error) {
    // No digits, or more than an OCR reference takes.
    if (error instanceof RangeError) throw new TermsError('ocr_not_possible');
    throw error;
  }
}
