// Luhn check digit (internal): serves OCR references, Swedish numbers and the rule checker.

/** Sum of the Luhn digits of `body`, counting from the right with the first digit doubled. */
function luhnSum(body: string): number {
  let sum = 0;
  let double = true;
  for (let i = body.length - 1; i >= 0; i--) {
    let d = body.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum;
}

/** True for one or more ASCII digits whose last is a valid Luhn check digit. */
export function luhnOk(digits: string): boolean {
  if (typeof digits !== 'string' || !/^[0-9]+$/.test(digits)) return false;
  return luhnDigit(digits.slice(0, -1)) === digits.slice(-1);
}

/** The Luhn check digit for `digits` (`digits` is the number without its check digit; it may be empty). */
export function luhnDigit(digits: string): string {
  if (typeof digits !== 'string' || !/^[0-9]*$/.test(digits)) {
    throw new RangeError('luhnDigit needs ASCII digits');
  }
  return String((10 - (luhnSum(digits) % 10)) % 10);
}
