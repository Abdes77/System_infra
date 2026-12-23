// The regions of the host `neon` (TS6BS05, docs/design/part-30.md 2.10).
import { describe, expect, it } from 'vitest';
import { hostFor } from '../../src/hosts/index.ts';
import { NEON_REGIONS, neonRegion } from '../../src/hosts/regions.ts';

describe('neonRegion', () => {
  it('answers Frankfurt for eu, the only region so far', () => {
    expect(neonRegion('eu')).toBe('aws-eu-central-1');
    expect(NEON_REGIONS).toEqual({ eu: 'aws-eu-central-1' });
  });

  it('refuses every other region with what to do instead', () => {
    for (const region of ['ca', 'us', 'EU', '', 'toString', '__proto__']) {
      const refusal = expect.objectContaining({
        name: 'HostError',
        code: 'region',
        message: `Neon has no region for ${region}; use --host postgres with a database made by hand`,
      });
      expect(() => neonRegion(region), region).toThrow(refusal);
      expect(() => hostFor('neon', { env: {} }).checkRegion(region), region).toThrow(refusal);
    }
  });
});
