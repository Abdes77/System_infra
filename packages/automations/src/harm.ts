// Not built: TSI0S05 writes the body.
import type { FigureDef, StageTotals } from './contract.ts';
import { notBuilt } from './not-built.ts';

export function harm(
  stages: readonly StageTotals[],
  p: {
    mean: number;
    type: FigureDef['type'];
    better: FigureDef['better'];
    nonZero?: { new: number; old: number };
  },
): { enough: boolean; harm: number; lower: number; worse: boolean } {
  return notBuilt('TSI0S05');
}
