// T06CS11a: the hostname cache of the host stage (`workspaceResolver`) never keeps an answer read
// before this process changed a hostname's tenant, even when a later lookup already started a fresh
// cache. `platform_api.resolve_host` is replaced by lookups the test answers in the order it wants;
// the count of changes (`hostChanges`, `noteHostChange`) is the real one.

import type { TenantRef } from '@erp/db';
import { noteHostChange } from '@erp/db';
import { afterAll, describe, expect, it, vi } from 'vitest';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

interface Lookup {
  host: string;
  answer(ref: TenantRef | null): void;
}
const lookups: Lookup[] = [];

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: () => ({
      resolve_host: (host: string) =>
        new Promise<TenantRef | null>((resolve) => lookups.push({ host, answer: resolve })),
    }),
  };
});

const { HOST_CACHE_MS, workspaceResolver } = await import('../../src/domain.ts');

const ref = (tenantId: string): TenantRef => ({
  tenantId,
  status: 'active',
  databaseId: 'main',
  region: 'eu',
  name: tenantId,
  branding: {} as TenantRef['branding'],
});

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('front door: a lookup older than a change of hostnames is not kept', () => {
  it('the answer of a lookup that began before the change never lands in the fresh cache', async () => {
    let t = 1_000_000;
    const resolver = workspaceResolver(() => t);
    const host = 'shop.example.test';
    // Lookup 1 begins; the host belongs to A.
    const first = resolver.resolve(host);
    await settle();
    // This process moves the host to B; lookup 2 begins after the change (a fresh cache).
    noteHostChange();
    const second = resolver.resolve(host);
    await settle();
    expect(lookups.map((l) => l.host)).toEqual([host, host]);
    // Lookup 2 answers B first, lookup 1 (the old read) answers A last.
    lookups[1]?.answer(ref('tenant-b'));
    expect((await second)?.tenantId).toBe('tenant-b');
    lookups[0]?.answer(ref('tenant-a'));
    expect((await first)?.tenantId).toBe('tenant-a');
    // The cache holds B's answer, never A's old one: no new lookup, and B.
    t += HOST_CACHE_MS - 1;
    expect((await resolver.resolve(host))?.tenantId).toBe('tenant-b');
    expect(lookups).toHaveLength(2);
    // After the TTL the host is looked up again.
    t += 1;
    const third = resolver.resolve(host);
    await settle();
    expect(lookups).toHaveLength(3);
    lookups[2]?.answer(null);
    expect(await third).toBeNull();
    // No tenant is never kept: the next request looks again.
    const fourth = resolver.resolve(host);
    await settle();
    expect(lookups).toHaveLength(4);
    lookups[3]?.answer(ref('tenant-c'));
    expect((await fourth)?.tenantId).toBe('tenant-c');
  });

  it('a host that may not be looked up (the tenant domain itself, a reserved name) never reaches the lookup', async () => {
    const resolver = workspaceResolver(() => 0);
    const before = lookups.length;
    const domain = process.env.APP_DOMAIN ?? 'erp.test';
    expect(await resolver.resolve(domain)).toBeNull();
    expect(await resolver.resolve(`admin.${domain}`)).toBeNull();
    expect(lookups).toHaveLength(before);
  });
});
