// `hostFor` (TS6BS05 and TS6BS06, docs/design/part-30.md 2.10 stage 2): every host has its adapter,
// and making one reads no option yet. What each adapter does is in its own files.
import { describe, expect, it, vi } from 'vitest';
import { hostFor } from '../../src/hosts/index.ts';

describe('hostFor', () => {
  it('answers the adapter of "local", of "postgres" and of "neon"', () => {
    for (const kind of ['local', 'postgres', 'neon'] as const) {
      const adapter = hostFor(kind);
      expect(adapter.host).toBe(kind);
      expect(typeof adapter.create).toBe('function');
      expect(typeof adapter.remove).toBe('function');
    }
  });

  it('refuses a missing key of "neon" when it is used, not when it is made', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const adapter = hostFor('neon', { env: {}, fetch: fetchFn });
    expect(() => adapter.checkRegion('eu')).not.toThrow();
    const saveRef = vi.fn(async () => {});
    const input = { id: 'a', kind: 'shared', region: 'eu', providerRef: {}, saveRef } as const;
    const refusal = { name: 'HostError', code: 'config', message: 'NEON_API_KEY is not set' };
    await expect(adapter.create(input)).rejects.toMatchObject(refusal);
    await expect(adapter.remove({ id: 'a', providerRef: {} })).rejects.toMatchObject(refusal);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(saveRef).not.toHaveBeenCalled();
  });
});
