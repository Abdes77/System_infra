// The keys of the helper plans of the tests: the personal layer (track TUP5, docs/design/part-47.md
// section 14) is in no plan, so a test that uses it grants it by override. The product's plan
// `standard` is held by tools/seed/platform.test.ts.
import { FEATURE_KEYS } from '@erp/config';
import { TENANT_FEATURES } from '@erp/server/testing';
import { describe, expect, it } from 'vitest';
import { PLAN_FEATURES } from './support.ts';

describe('the helper plans', () => {
  it.each([
    ['of seedTenant', TENANT_FEATURES],
    ['of the billing tests', PLAN_FEATURES],
  ])('%s hold core and no key of the personal layer', (_, keys) => {
    expect(FEATURE_KEYS.filter((key) => key.startsWith('personal.'))).toHaveLength(4);
    expect(keys).toContain('core');
    expect(keys.filter((key) => key.startsWith('personal.'))).toEqual([]);
  });
});
