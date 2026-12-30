// Whether a platform's account limit may be trusted (contract section 13 of track TADS): has the live check
// settled in which unit the platform takes the limit and gives it back? Until it has, every change of a
// limit waits, a lower one too. TADR fills it for each platform; without a filler nothing is confirmed.
import type { AdsPlatform } from '@erp/ads';
import { mistakeLine } from '../core/mistake.ts';

export interface CapUnits {
  confirmed(): Promise<boolean>;
}

const fillers = new Map<AdsPlatform, CapUnits>();

/** Throws when the platform has one already. The answer takes this one away again. */
export function registerCapUnits(platform: AdsPlatform, units: CapUnits): () => void {
  if (fillers.has(platform)) throw new Error(`registerCapUnits: ${platform} has one already`);
  fillers.set(platform, units);
  return () => {
    if (fillers.get(platform) === units) fillers.delete(platform);
  };
}

/**
 * True only when the filler says exactly that. Ask it at each judgement and keep no answer, not even
 * within a run: it may be taken back between writing, claiming, sending and reading back.
 */
export async function capUnitsConfirmed(platform: AdsPlatform): Promise<boolean> {
  try {
    return (await fillers.get(platform)?.confirmed()) === true;
  } catch (error) {
    // The line alone: it is asked inside the claim's transaction, and of no tenant.
    mistakeLine('cap_units', { platform }, error);
    return false;
  }
}
