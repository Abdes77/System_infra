// The kinds of store.test.ts, for the test and for the process it kills (store-child.ts).
import type { Json } from '@erp/experiments';
import { defineTestKind } from '@erp/server/experiments';
import { removeTestKindForTests } from '../../../../server/src/experiments/kinds.ts';
import { standIns } from '../../../../server/test/experiments/stand-in-kinds.ts';
import type { Saved } from '../../../src/experiments/propose/home.ts';

export const KIND = 'tab4_store.platform';
export const TENANT_KIND = 'tab4_store.tenant';

/** Defines both; answers the undo. What `KIND` has in use is never what a test hands in. */
export function useStoreKinds(): () => void {
  const { platform, tenant } = standIns();
  const current = async () => ({ ref: 'newer', content: { words: 'came into use meanwhile' } });
  defineTestKind({ ...platform, key: KIND, current });
  defineTestKind({ ...tenant, key: TENANT_KIND });
  return () => {
    for (const key of [KIND, TENANT_KIND]) removeTestKindForTests(key);
  };
}

/** 1,000 tokens in and 100 out on `claude-opus-5-5`: 6,000 millionths of a dollar. */
export const COST = 6_000;
export const SPENT: Saved['spent'] = {
  model: 'claude-opus-5-5',
  requests: 1,
  usage: { input: 1_000, output: 100, cacheRead: 0, cacheWrite: 0 },
};
export const IN_USE = { ref: 'then', content: { words: 'when it was asked' } };

export const written = (content: Json, over: Partial<Saved> = {}): Saved => ({
  state: 'written',
  content,
  reason: 'Shorter',
  inUse: IN_USE,
  codes: [],
  spent: SPENT,
  ...over,
});
