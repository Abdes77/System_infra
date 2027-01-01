// KIMP2a: the share of fixture columns whose kind and format `detectColumns` gets right. The
// line it prints is the measured figure; the held-out tables show only their share.
import { describe, expect, it } from 'vitest';
import { detectColumns } from '../src/index.ts';
import { LIMITS, scoreKinds } from './score.ts';

const { all, heldOut, misses } = scoreKinds(detectColumns);
process.stdout.write(
  `KIMP2a ${all.share} % (${all.right} of ${all.columns}), held-out ${heldOut.share} %\n`,
);
for (const miss of misses) process.stdout.write(`  ${miss}\n`);

describe('the kinds of the fixture columns', () => {
  it('KIMP2a: all tables', () => {
    expect(all.share).toBeGreaterThanOrEqual(LIMITS.kinds);
  });

  it('KIMP2a: held-out tables', () => {
    expect(heldOut.share).toBeGreaterThanOrEqual(LIMITS.kinds);
  });
});
