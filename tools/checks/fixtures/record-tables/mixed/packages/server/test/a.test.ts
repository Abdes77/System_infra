import { expect, it } from 'vitest';

it('names a record table in a test, which the seam allows', () => {
  expect('select 1 from tenant.records limit 1').toContain('tenant.records');
});
