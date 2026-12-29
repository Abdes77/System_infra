// A read of ordinary size with random stops, in small (long.ts): about 1,000 rows and 10 stops, by an
// injected clock. The large one, also in real time, is long.slow.test.ts.
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prepareKit } from './kit.ts';
import { longRead } from './long.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const SEED = 40_207;
const seed = `seed ${SEED}`;

beforeAll(async () => {
  // The runner writes a line for each page that could not be saved.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await prepareKit();
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
});

describe('a long read with random stops', () => {
  it('gives each of 1,010 rows once over 10 random stops, each slice in its time', async () => {
    const read = await longRead({
      rows: 1_010,
      pageRows: 20,
      stops: 10,
      seed: SEED,
      time: 'clock',
    });
    expect(read, seed).toMatchObject({
      rows: 1_010,
      missing: 0,
      repeated: 0,
      pages: 51,
      stops: 10,
      byKind: { throws: 4, dies: 3, budget: 3 },
    });
    expect(read.longestSliceMs, seed).toBeLessThanOrEqual(18_000);
    expect(read.latestPageMs, seed).toBeLessThanOrEqual(15_000);
    // Calls that take their whole timeout, asked for late in a slice, were among them.
    expect(read.latestPageMs, seed).toBeGreaterThan(10_000);
  });

  it('counts the ids that come again when rows are saved without the state', async () => {
    const read = await longRead({
      rows: 100,
      pageRows: 10,
      stops: 3,
      seed: SEED,
      time: 'clock',
      torn: true,
    });
    // One of the three stops is a death, and its page of ten is read and saved again.
    expect(read, seed).toMatchObject({ rows: 100, missing: 0, repeated: 10, pages: 11 });
  });
});
