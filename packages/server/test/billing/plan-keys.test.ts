// The keys of the helper plans of the tests: the personal layer (track TUP5, docs/design/part-47.md
// section 14) is in no plan, nor are tag rules (`access.tags`, track TUI02): a test that uses them
// grants them by override. Nor are the platform's own switches (`STAFF_ONLY_FEATURES`: the automatic
// deletion). The product's plan `standard` is held by tools/seed/platform.test.ts.
import { FEATURE_KEYS, STAFF_ONLY_FEATURES } from '@erp/config';
import { TENANT_FEATURES } from '@erp/server/testing';
import { describe, expect, it } from 'vitest';
import { PLAN_FEATURES } from './support.ts';

describe('the helper plans', () => {
  it.each([
    ['of seedTenant', TENANT_FEATURES],
    ['of the billing tests', PLAN_FEATURES],
  ])(
    '%s hold core, no key of the personal layer, no tag rules and none of the staff-only keys',
    (_, keys) => {
      expect(FEATURE_KEYS.filter((key) => key.startsWith('personal.'))).toHaveLength(4);
      expect(keys).toContain('core');
      expect(keys.filter((key) => key.startsWith('personal.'))).toEqual([]);
      expect(FEATURE_KEYS).toContain('access.tags');
      expect(keys).not.toContain('access.tags');
      expect(STAFF_ONLY_FEATURES).toContain('lifecycle.auto_delete');
      expect(keys.filter((key) => STAFF_ONLY_FEATURES.includes(key))).toEqual([]);
    },
  );
});
