/** How a loss is divided over what a charge still holds (track TADY, Q41.521, contract section 12). */
import { shareUp } from './amounts.ts';
import type { Parts } from './types.ts';

/**
 * The parts of a loss, in proportion to the rest: media rounded up, then the fee, and the tax is
 * what remains. No part is above its rest, and a loss above the whole rest is cut to it.
 */
export function splitLoss(rest: Parts, lossMinor: number): Parts {
  const { mediaMinor, feeMinor, taxMinor } = rest;
  const whole = mediaMinor + feeMinor + taxMinor;
  const loss = Math.min(Math.max(0, lossMinor), whole);
  if (loss === 0) return { mediaMinor: 0, feeMinor: 0, taxMinor: 0 };
  const media = shareUp(mediaMinor, loss, whole);
  // Rounded up too, so that what remains for the tax is never above its exact share.
  const fee = Math.min(shareUp(feeMinor, loss, whole), loss - media);
  return { mediaMinor: media, feeMinor: fee, taxMinor: loss - media - fee };
}
