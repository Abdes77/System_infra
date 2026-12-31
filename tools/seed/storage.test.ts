// `pnpm seed --storage 1|2`: the form new tenants' configurations are stored in (T04S06).
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import { storageFromArgs } from './index.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

describe('seed --storage', () => {
  it('is 2 unless 1 is asked for, and refuses anything else', () => {
    expect(storageFromArgs([])).toBe(2);
    expect(storageFromArgs(['--target', 'e2e'])).toBe(2);
    expect(storageFromArgs(['--storage', '1', '--target', 'e2e'])).toBe(1);
    expect(storageFromArgs(['--storage=1'])).toBe(1);
    expect(storageFromArgs(['--storage', '2'])).toBe(2);
    expect(() => storageFromArgs(['--storage', '3'])).toThrow(/1 or 2/);
    expect(() => storageFromArgs(['--storage'])).toThrow(/1 or 2/);
  });
});
