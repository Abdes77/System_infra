// Not built: TSI0S05 writes the bodies.
import type { FigureDef } from './contract.ts';
import { notBuilt } from './not-built.ts';

/** Leavers are handed in with the worst change: -1 for 'more', +1 for 'less'. */
export function harmOfTenants(
  changes: { new: readonly number[]; old: readonly number[] },
  better: FigureDef['better'],
): { enough: boolean; worse: boolean } {
  return notBuilt('TSI0S05');
}

/** How many of them are on the new version in a stage. */
export function tenantsOnNew(stage: 1 | 2 | 3 | 4, total: number): number {
  return notBuilt('TSI0S05');
}
