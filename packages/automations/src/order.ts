// Not built: TSI0S06 writes the body.
import { notBuilt } from './not-built.ts';

/** A random order from the trial's id; `first` stays first. */
export function tenantOrder(
  trialId: string,
  tenantIds: readonly string[],
  first: string | null,
): string[] {
  return notBuilt('TSI0S06');
}
