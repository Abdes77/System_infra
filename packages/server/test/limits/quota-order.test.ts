// The order of the quotas (`limits.status`, the limits page) is one order, whichever file that
// defines a quota was loaded first (chain F, repairs 22).
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FILES = [
  () => import('../../src/api-keys/usage.ts'),
  () => import('../../src/datasources/limits.ts'),
  () => import('../../src/webhooks/limits.ts'),
];
const ORDER = [
  'records.count',
  'storage.bytes',
  'ai.tokens_month',
  'api.calls_month',
  'datasources.calls_month',
  'webhooks.deliveries_month',
];

beforeEach(() => {
  vi.resetModules();
});

describe('definedQuotas', () => {
  it.each([
    ['as they are named', [0, 1, 2]],
    ['the other way round', [2, 1, 0]],
    ['data sources first', [1, 2, 0]],
  ])(
    'answers in one order: %s',
    async (_name, order) => {
      for (const i of order) await FILES[i]?.();
      const { definedQuotas } = await import('../../src/limits/quota.ts');
      expect(definedQuotas().map((q) => q.key)).toEqual(ORDER);
    },
    30_000,
  );
});
