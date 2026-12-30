// The local environments are written by hand in several places (plain Node cannot import
// packages/db/src/env.ts): each must name the same URLs as `localDbEnv` of its target, the
// URL of erp_dispatch included (docs/contracts/tenancy.md §1.8), and none for it on the platform.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { loadDbEnv, localDbEnv, type MigrateTarget } from '../../packages/db/src/env.ts';
import { loadSecretKeys } from '../../packages/db/src/seal.ts';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import { dbEnv, LOCAL_TENANT_SECRETS_KEYS, root } from '../dev/lib.mjs';
import { rehearsalDbEnv } from '../rehearse/upgrade.mjs';
import { databases, roles } from './lib.mjs';
import {
  ensureRegionsTarget,
  LOCAL_DATABASE_SECRET_KEYS,
  localUrl,
  regionsTargetEnv,
} from './regions-target.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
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
    ['.env.test.moved', 'moved'],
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
      'regions',
      'moved',
    ] as MigrateTarget[]) {
      for (const url of Object.values(loadDbEnv('dispatch', localDbEnv(target)).tenantUrls)) {
        const u = new URL(url);
        expect([u.username, u.password], target).toEqual(['erp_dispatch', roles.erp_dispatch]);
      }
    }
  });
});

describe('the local target regions', () => {
  const nameOf = (url: string | undefined) => new URL(url ?? '').pathname.slice(1);

  it('names its platform database and main, never na1; pnpm db:setup creates all three', () => {
    for (const role of ['client', 'admin', 'migrator'] as const) {
      const { platformUrl, tenantUrls } = loadDbEnv(role, localDbEnv('regions'));
      expect(nameOf(platformUrl), role).toBe('erp_reg_platform');
      expect(Object.keys(tenantUrls), role).toEqual(['main']);
      expect(nameOf(tenantUrls.main), role).toBe('erp_reg_eu');
    }
    expect(Object.keys(localDbEnv('regions')).filter((name) => /NA1/.test(name))).toEqual([]);
    for (const name of ['erp_reg_platform', 'erp_reg_eu', 'erp_reg_na']) {
      expect(databases).toContain(name);
    }
  });

  it('regionsTargetEnv: eu is the target with the key; na has no tenant URL but its dispatcher', () => {
    const set = (env: Record<string, string | undefined>) =>
      Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined));
    const key = { DATABASE_SECRET_KEYS: LOCAL_DATABASE_SECRET_KEYS };
    expect(set(regionsTargetEnv('eu'))).toEqual({ ...localDbEnv('regions'), ...key });
    const platform = Object.entries(localDbEnv('regions')).filter(([n]) => /PLATFORM/.test(n));
    const na = regionsTargetEnv('na');
    expect(set(na)).toEqual({
      ...Object.fromEntries(platform),
      ...key,
      APP_REGION: 'na',
      DISPATCH_TENANT_DATABASE_URL_NA1: localUrl('dispatch', 'erp_reg_na'),
    });
    // What the process itself holds is taken away, not left to be inherited.
    for (const name of ['TENANT_DATABASE_URL', ...Object.keys(localDbEnv('split'))]) {
      if (/TENANT_DATABASE_URL$/.test(name)) expect(Object.hasOwn(na, name), name).toBe(true);
    }
    expect(() => regionsTargetEnv('ca')).toThrow(/eu or na/);
  });

  it('its key ring is well formed and is not the one of the tenant secrets', () => {
    expect(loadSecretKeys({ DATABASE_SECRET_KEYS: LOCAL_DATABASE_SECRET_KEYS })).toHaveLength(1);
    expect(LOCAL_DATABASE_SECRET_KEYS.split(':')[1]).not.toBe(
      LOCAL_TENANT_SECRETS_KEYS.split(':')[1],
    );
  });

  it('is refused for another target and in production, before any connection', async () => {
    const lines: string[] = [];
    const log = (line: string) => void lines.push(line);
    for (const target of ['dev', 'test', 'multi', '']) {
      await expect(ensureRegionsTarget({ log, target }), target).rejects.toThrow(/regions only/);
    }
    for (const env of [
      { APP_ENV: 'production' },
      { APP_ENV: ' Production\n' },
      { VERCEL_ENV: 'production' },
    ]) {
      await expect(ensureRegionsTarget({ log, env })).rejects.toThrow(/is production$/);
    }
    expect(lines).toEqual([]);
  });
});
