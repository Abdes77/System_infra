// The local environments are written by hand in several places (plain Node cannot import
// packages/db/src/env.ts): each must name the same URLs as `localDbEnv` of its target, the
// URL of erp_dispatch included (docs/contracts/tenancy.md §1.8), and none for it on the platform.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { loadDbEnv, localDbEnv, type MigrateTarget } from '../../packages/db/src/env.ts';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import { dbEnv, root } from '../dev/lib.mjs';
import { rehearsalDbEnv } from '../rehearse/upgrade.mjs';
import { databases, roles } from './lib.mjs';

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

const databaseUrls = (env: Record<string, string | undefined>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).filter(
      (e): e is [string, string] => e[0].includes('DATABASE_URL') && Boolean(e[1]),
    ),
  );

describe('the local environments and localDbEnv', () => {
  it.each([
    ['.env.test', 'test'],
    ['.env.test.split', 'split'],
    ['.env.e2e', 'e2e'],
  ] as const)('%s names the URLs of target %s', (file, target) => {
    const env = parseEnv(readFileSync(join(root, file), 'utf8'));
    expect(databaseUrls(env)).toEqual(localDbEnv(target));
  });

  it.each(['dev', 'e2e'] as const)('dbEnv(%s) of tools/dev names them', (target) => {
    expect(dbEnv(target)).toEqual(localDbEnv(target));
  });

  it('rehearsalDbEnv of tools/rehearse names them', () => {
    expect(rehearsalDbEnv()).toEqual(localDbEnv('rehearsal'));
  });

  it('pnpm db:setup creates the databases of every local target, moved included', () => {
    const named = new Set<string>();
    for (const target of ['test', 'split', 'moved'] as const) {
      const env = loadDbEnv('migrator', localDbEnv(target));
      for (const url of [env.platformUrl, ...Object.values(env.tenantUrls)]) {
        named.add(new URL(url).pathname.slice(1));
      }
    }
    expect(named).toContain('erp_moved_platform');
    expect(named).toContain('erp_moved_tenant');
    for (const name of named) expect(databases, name).toContain(name);
  });

  it('.env.example names the dispatch URL of the dev target', () => {
    const env = parseEnv(readFileSync(join(root, '.env.example'), 'utf8'));
    expect(env.DISPATCH_TENANT_DATABASE_URL).toBe(localDbEnv('dev').DISPATCH_TENANT_DATABASE_URL);
    expect(env.DISPATCH_PLATFORM_DATABASE_URL).toBeUndefined();
  });

  it('pnpm db:setup creates the three databases of target multi', () => {
    const { platformUrl, tenantUrls } = loadDbEnv('migrator', localDbEnv('multi'));
    for (const url of [platformUrl, ...Object.values(tenantUrls)]) {
      expect(databases).toContain(new URL(url).pathname.slice(1));
    }
  });

  it('every target connects erp_dispatch with the password pnpm db:setup gives the role', () => {
    for (const target of [
      'dev',
      'test',
      'split',
      'e2e',
      'perf',
      'rehearsal',
      'multi',
      'moved',
    ] as MigrateTarget[]) {
      for (const url of Object.values(loadDbEnv('dispatch', localDbEnv(target)).tenantUrls)) {
        const u = new URL(url);
        expect([u.username, u.password], target).toEqual(['erp_dispatch', roles.erp_dispatch]);
      }
    }
  });
});
