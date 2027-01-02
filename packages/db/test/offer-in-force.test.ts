// The one rule by which the request path, the locks of the shell and the jobs know that an offer is in
// force (TOF1S09a; docs/design/part-42.md 3.5): what the state brings, never its name.
import { describe, expect, it } from 'vitest';
import { offerInForce } from '../src/index.ts';

describe('offerInForce', () => {
  it.each([
    ['nothing', { trialFeaturesOff: null, trialLimits: null }, false],
    ['features alone', { trialFeaturesOff: ['a.b'], trialLimits: null }, true],
    ['a limit alone', { trialFeaturesOff: null, trialLimits: { seats: 2 } }, true],
    ['an offer that takes nothing away', { trialFeaturesOff: [], trialLimits: {} }, true],
    ['features, read alone', { trialFeaturesOff: ['a.b'] }, true],
    ['no features, read alone', { trialFeaturesOff: null }, false],
  ])('%s', (_, values, expected) => {
    expect(offerInForce(values)).toBe(expected);
  });
});
