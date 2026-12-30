// The intake settings `ai.sends` (track TIMPS1, design part 40 section 4.4) and `documents.sends`
// (track TIMPU, Q40.475): what may leave for the AI provider at each level, and the settings as
// `moduleSettingsFor` resolves them for a tenant.
import { type TenantDb, ValidationError } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AI_SENDS,
  type AiSends,
  DOCUMENT_SENDS,
  documentSends,
  mayLeave,
  type SendSetting,
} from '../../src/intake/settings.ts';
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

describe('documentSends', () => {
  it('is what `documents.sends` says with `examples` or `rows`, and `none` with less', () => {
    const table: [AiSends, SendSetting[]][] = [
      ['off', ['none', 'none', 'none']],
      ['names', ['none', 'none', 'none']],
      ['examples', ['none', 'text', 'all']],
      ['rows', ['none', 'text', 'all']],
    ];
    expect(table.map(([sends]) => sends)).toEqual([...AI_SENDS]);
    expect([...DOCUMENT_SENDS]).toEqual(['none', 'text', 'all']);
    expect(
      AI_SENDS.map((sends) => [sends, DOCUMENT_SENDS.map((own) => documentSends(sends, own))]),
    ).toEqual(table);
  });
});

describe.each([
  { key: 'ai.sends', byDefault: 'examples', stricter: 'off' },
  { key: 'documents.sends', byDefault: 'all', stricter: 'none' },
])('the setting intake $key', ({ key, byDefault, stricter }) => {
  let tenant: { db: TenantDb; tenantId: string; planKey: string };
  beforeAll(async () => {
    tenant = await freshTenant();
  });

  /** A new request context each time: a reader keeps the rows it has read. */
  const read = (of: typeof tenant) =>
    moduleSettingsFor({ db: of.db, runtime: { planKey: of.planKey } }).value('intake', key);

  const set = (value: unknown, expectedVersion: number | null) =>
    setTenantValue(tenant.db, actorOf(), {
      module: 'intake',
      key,
      value,
      expectedVersion,
    });

  it("is the default, then the tenant's value; an unknown value is refused", async () => {
    expect(await read(tenant)).toBe(byDefault);
    await set(stricter, null);
    expect(await read(tenant)).toBe(stricter);
    expect(await failure(set('everything', 1))).toBeInstanceOf(ValidationError);
    expect(await read(tenant)).toBe(stricter);
  });

  it('skips a stored unknown value and falls back to the default', async () => {
    const other = await freshTenant();
    await insertRaw(other.tenantId, 'intake', [{ key, value: 'everything' }]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await read(other)).toBe(byDefault);
      expect(warn).toHaveBeenCalledWith(
        'settings.module.invalid_value',
        expect.objectContaining({ module: 'intake', key }),
      );
    } finally {
      warn.mockRestore();
    }
  });
});
