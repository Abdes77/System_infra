// Swedish OCR payment references (design part 15, 4.2): digits, an optional length digit and a
// Luhn check digit, at most 25 digits in all.

import { luhnDigit, luhnOk } from './luhn.ts';

export interface OcrOptions {
  lengthDigit?: boolean;
}

/** `digits` plus, when asked, the length digit, plus the Luhn check digit. */
export function swedishOcr(digits: string, options?: OcrOptions): string {
  if (typeof digits !== 'string' || !/^[0-9]+$/.test(digits)) {
    throw new RangeError('An OCR reference is made from one or more ASCII digits');
  }
  const withLength = options?.lengthDigit === true;
  const total = digits.length + (withLength ? 1 : 0) + 1;
  if (total > 25) throw new RangeError('An OCR reference has at most 25 digits');
  const body = withLength ? digits + String(total % 10) : digits;
  return body + luhnDigit(body);
}

/** True for 2 to 25 ASCII digits with a valid check digit (and length digit when asked). */
export function ocrOk(text: string, options?: OcrOptions): boolean {
  if (typeof text !== 'string' || !/^[0-9]{2,25}$/.test(text)) return false;
  if (!luhnOk(text)) return false;
  if (options?.lengthDigit === true) {
    return text.charCodeAt(text.length - 2) - 48 === text.length % 10;
  }
  return true;
}
