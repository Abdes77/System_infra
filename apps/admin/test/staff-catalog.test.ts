// The catalog of the staff screens: every staff permission has a label and a description in the
// `admin` namespace of the English catalog and of the test language `ar-XB`, so that the role form
// never shows a bare key.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';
import { describe, expect, it } from 'vitest';

type Catalog = {
  admin: { permissions?: Record<string, { label?: unknown; description?: unknown }> };
};
const load = (name: string): Catalog =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '..', '..', '..', 'packages', 'i18n', 'locales', `${name}.json`),
      'utf8',
    ),
  );

describe.each(['en', 'ar-XB'])('catalog %s', (locale) => {
  const { admin } = load(locale);
  it.each([...STAFF_PERMISSIONS])('%s has a label and a description', (permission) => {
    const entry = admin.permissions?.[permission];
    for (const field of ['label', 'description'] as const) {
      const text = entry?.[field];
      expect(typeof text, `${permission}.${field}`).toBe('string');
      expect(String(text).trim().length, `${permission}.${field}`).toBeGreaterThan(0);
    }
  });
});
