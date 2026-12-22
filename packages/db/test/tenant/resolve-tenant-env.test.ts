// resolveTenant beyond the frozen contract test (docs/contracts/tenancy.md §4.2): how APP_ENV is
// written must not open the preview parameter in production.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TestTenant } from '../../src/contract.ts';
import { resolveTenant } from '../../src/index.ts';
import { createTestTenant } from '../../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

describe('resolveTenant and APP_ENV', () => {
  let one: TestTenant;
  let two: TestTenant;
  beforeAll(async () => {
    one = await createTestTenant();
    two = await createTestTenant();
  });
  afterEach(() => vi.unstubAllEnvs());
  const resolved = async () =>
    (await resolveTenant(one.host, { previewTenant: two.subdomain }))?.tenantId;

  it.each(['Production', 'PRODUCTION', ' production ', ' '])(
    'APP_ENV %j is production: the preview parameter is ignored',
    async (value) => {
      vi.stubEnv('APP_ENV', value);
      expect(await resolved()).toBe(one.tenantId);
    },
  );

  it.each(['Preview', ' development '])('APP_ENV %j honours it', async (value) => {
    vi.stubEnv('APP_ENV', value);
    expect(await resolved()).toBe(two.tenantId);
  });
});
