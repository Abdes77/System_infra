// A read of ordinary size that is interrupted often (long.ts): 25,000 rows of about 1 KB in 250 pages,
// with 100 random stops. A slow test, some minutes: collected only with `ERP_SLOW_TESTS=1`
// (vitest.config.ts). It is read twice: in real time, which gives the figures of
// `.tmp/intake-sources/long.json`, and by an injected clock whose calls take up to their timeout.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { figuresFile, prepareKit } from './kit.ts';
import { type LongFigures, type LongRead, longRead } from './long.ts';

const SEED = 25_100;
const seed = `seed ${SEED}`;
const READ = { rows: 25_000, pageRows: 100, stops: 100, seed: SEED } satisfies Partial<LongRead>;
const MEMORY = 268_435_456;

describe('a read of 25,000 rows with 100 random stops', () => {
  let real: LongFigures;
  let clock: LongFigures;

  beforeAll(async () => {
    const file = figuresFile('long');
    rmSync(file, { force: true });
    // The runner writes a line for each page that could not be saved.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await prepareKit();
    real = await longRead({ ...READ, time: 'real' });
    clock = await longRead({ ...READ, time: 'clock' });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ ...real, seed: SEED, clock }, null, 2)}\n`);
  }, 840_000);
  afterAll(() => {
    vi.restoreAllMocks();
  });

  it('gives each of the 25,000 rows once', () => {
    for (const read of [real, clock]) {
      expect(read, seed).toMatchObject({ rows: 25_000, missing: 0, repeated: 0, pages: 250 });
    }
  });

  it('comes to 100 random stops of all three kinds', () => {
    for (const read of [real, clock]) {
      expect(read, seed).toMatchObject({
        stops: 100,
        byKind: { throws: 34, dies: 33, budget: 33 },
      });
    }
  });

  it('has no slice over 18 s and no page that ends after 15 s', () => {
    for (const read of [real, clock]) {
      expect(read.longestSliceMs, seed).toBeLessThanOrEqual(18_000);
      expect(read.latestPageMs, seed).toBeLessThanOrEqual(15_000);
    }
    // Calls that take their whole timeout, asked for late in a slice, were among them.
    expect(clock.latestPageMs, seed).toBeGreaterThan(14_000);
  });

  it('keeps the growth of memory under 256 MB', () => {
    for (const read of [real, clock]) {
      expect(read.memoryGrowthBytes, seed).toBeGreaterThan(0);
      expect(read.memoryGrowthBytes, seed).toBeLessThan(MEMORY);
    }
  });
});
