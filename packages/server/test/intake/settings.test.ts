// The intake setting `ai.sends` (track TIMPS1, design part 40 section 4.4): what may leave for the
// AI provider at each level, and the setting as `moduleSettingsFor` resolves it for a tenant.
import { type TenantDb, ValidationError } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AI_SENDS, type AiSends, mayLeave } from '../../src/intake/settings.ts';
import { moduleSettingsFor } from '../../src/settings-module/resolver.ts';
import { setTenantValue } from '../../src/settings-module/store.ts';
import { actorOf, failure, freshTenant, insertRaw } from '../settings-module/fixtures.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

describe('mayLeave', () => {
  const table: [AiSends, boolean, boolean, boolean, boolean][] = [
    // sends, names, examples, rows, document
    ['off', false, false, false, false],
    ['names', true, false, false, false],
    ['examples', true, true, false, true],
    ['rows', true, true, true, true],
  ];

  it('covers every level', () => {
    expect(table.map((row) => row[0])).toEqual([...AI_SENDS]);
  });

  it.each(table)('%s', (sends, names, examples, rows, document) => {
    expect({
      names: mayLeave(sends, 'names'),
      examples: mayLeave(sends, 'examples'),
      rows: mayLeave(sends, 'rows'),
      document: mayLeave(sends, 'document'),
    }).toEqual({ names, examples, rows, document });
  });
});

describe('the setting intake ai.sends', () => {
  let tenant: { db: TenantDb; tenantId: string; planKey: string };
  beforeAll(async () => {
    tenant = await freshTenant();
  });

  /** A new request context each time: a reader keeps the rows it has read. */
  const read = (of: typeof tenant) =>
    moduleSettingsFor({ db: of.db, runtime: { planKey: of.planKey } }).value('intake', 'ai.sends');

  const set = (value: unknown, expectedVersion: number | null) =>
    setTenantValue(tenant.db, actorOf(), {
      module: 'intake',
      key: 'ai.sends',
      value,
      expectedVersion,
    });

  it("is examples by default, then the tenant's value; an unknown value is refused", async () => {
    expect(await read(tenant)).toBe('examples');
    await set('off', null);
    expect(await read(tenant)).toBe('off');
    expect(await failure(set('everything', 1))).toBeInstanceOf(ValidationError);
    expect(await read(tenant)).toBe('off');
  });

  it('skips a stored unknown value and falls back to the default', async () => {
    const other = await freshTenant();
    await insertRaw(other.tenantId, 'intake', [{ key: 'ai.sends', value: 'everything' }]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await read(other)).toBe('examples');
      expect(warn).toHaveBeenCalledWith(
        'settings.module.invalid_value',
        expect.objectContaining({ module: 'intake', key: 'ai.sends' }),
      );
    } finally {
      warn.mockRestore();
    }
  });
});
