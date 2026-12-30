// `valueFor` of the seed for the two list-of-ids types (design part 03, 4.1).
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import { valueFor } from './index.mjs';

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

const TARGET = '0190a5e0-0000-7000-8000-000000000100';
const POOL = ['0190a5e0-0000-7000-8000-000000000a01', '0190a5e0-0000-7000-8000-000000000a02'];

describe('seed values of id lists', () => {
  const ctx = { created: new Map([[TARGET, POOL]]), ownerId: 'u', labelFieldId: 'f' };
  const type = { key: 'x_item' };

  it('gives a multiReference one record of the pool', () => {
    const field = { id: 'f2', key: 'k', type: 'multiReference', targetTypeId: TARGET };
    expect(valueFor(field, type, 0, ctx)).toEqual([POOL[0]]);
    expect(valueFor(field, type, 3, ctx)).toEqual([POOL[1]]);
  });

  it('gives an attachment no value', () => {
    expect(valueFor({ id: 'f3', key: 'a', type: 'attachment' }, type, 0, ctx)).toBeNull();
  });
});
