// @vitest-environment node
// The shared suite on the stand-in. TIP2, TIP3 and TIP7 run the same list on the functions of the server.
import { describe, expect, it } from 'vitest';
import { pretendedHarness, unitsSuite } from '../../src/testing/index.ts';

describe('TIP9-K2 shared suite on the stand-in', () => {
  const cases = unitsSuite(pretendedHarness());
  for (const c of cases) it(c.name, c.run);
  it('at least 60 cases', () => {
    expect(cases.length).toBeGreaterThanOrEqual(60);
  });
});
