// The databases the rehearsal reaches (T02BS20, review of T02BS10): its commands, servers and
// workers get the rehearsal database's URLs and no other, whatever URLs the shell holds.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { DATABASE, rehearsalDbEnv, rehearsalEnv } from '../upgrade.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const elsewhere = 'postgres://someone:secret@db.example.com:5432/erp';

describe('rehearsalEnv', () => {
  it('drops every database URL of the shell and keeps the rest', () => {
    const env = rehearsalEnv({
      PATH: '/usr/bin',
      LOAD_RATE: '80',
      MIGRATOR_PLATFORM_DATABASE_URL: elsewhere,
      PLATFORM_DATABASE_URL: elsewhere,
      TENANT_DATABASE_URL: elsewhere,
      CLIENT_TENANT_DATABASE_URL_B: elsewhere,
      MIGRATOR_TENANT_DATABASE_URL_B: elsewhere,
      TENANT_DATABASE_URL_EU: elsewhere,
      DISPATCH_TENANT_DATABASE_URL_B: elsewhere,
    });
    expect(env.PATH).toBe('/usr/bin');
    expect(env.LOAD_RATE).toBe('80');
    const urls = Object.entries(env).filter(([name]) => name.includes('DATABASE_URL'));
    expect(Object.fromEntries(urls)).toEqual(rehearsalDbEnv());
    for (const [name, url] of urls) {
      expect(new URL(String(url)).pathname, name).toBe(`/${DATABASE}`);
    }
  });
});
