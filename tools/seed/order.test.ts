// `seedOrder` of the seed: id order, with a type after the targets of its required references
// (TINBS15: `inbox_conversation` requires a `lead`, whose type id is higher).
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import { seedOrder } from './index.mjs';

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

const type = (id: string, fields: object[] = []) => ({ id, fields });
const ref = (targetTypeId: string, required: boolean) => ({
  id: `f-${targetTypeId}`,
  type: 'reference',
  targetTypeId,
  required,
});

describe('seed order of record types', () => {
  it('keeps the id order when no required reference points ahead', () => {
    const types = [type('c'), type('a'), type('b', [ref('a', true)])];
    expect(seedOrder(types).map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('puts a type after the target of its required reference', () => {
    const types = [type('a'), type('b', [ref('d', true)]), type('c', [ref('b', true)]), type('d')];
    expect(seedOrder(types).map((t) => t.id)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('does not move a type for an optional reference, a self reference or a missing target', () => {
    const types = [
      type('a', [ref('c', false), ref('a', true), ref('z', true)]),
      type('b'),
      type('c'),
    ];
    expect(seedOrder(types).map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps every type once when required references form a cycle', () => {
    const types = [type('a', [ref('b', true)]), type('b', [ref('a', true)]), type('c')];
    expect(seedOrder(types).map((t) => t.id)).toEqual(['c', 'a', 'b']);
  });
});
