// @vitest-environment node
// Q41.1003: `src/wire.ts` is the shared contract, byte for byte.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SUM = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';

describe('the contract copy', () => {
  it('has the sum of the shared contract', () => {
    const bytes = readFileSync(new URL('../src/wire.ts', import.meta.url));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(SUM);
  });
});
