// The local environments are written by hand in several places (plain Node cannot import
// packages/db/src/env.ts): each must name the same URLs as `localDbEnv` of its target, the
// URL of erp_dispatch included (docs/contracts/tenancy.md §1.8), and none for it on the platform.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { loadDbEnv, localDbEnv, type MigrateTarget } from '../../packages/db/src/env.ts';
import { dbEnv, root, splitOpsUrls } from '../dev/lib.mjs';
import { rehearsalDbEnv } from '../rehearse/upgrade.mjs';
import { databases, roles } from './lib.mjs';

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

  it('.env.example names the addresses of erp_ops, empty: a host of another project has none', () => {
    const env = parseEnv(readFileSync(join(root, '.env.example'), 'utf8'));
    expect(env.OPS_PLATFORM_DATABASE_URL).toBe('');
    expect(env.OPS_TENANT_DATABASE_URL).toBe('');
  });

  it('the local stack keeps the addresses of erp_ops, and only them, for its staff processes', () => {
    const dev = {
      ...dbEnv('dev'),
      OPS_TENANT_DATABASE_URL_B: 'x',
      OPS_DIR: 'd',
      OPS_S3_BUCKET: 'b',
    };
    const { staff, shared } = splitOpsUrls(dev);
    expect(Object.keys(staff).sort()).toEqual([
      'OPS_PLATFORM_DATABASE_URL',
      'OPS_TENANT_DATABASE_URL',
      'OPS_TENANT_DATABASE_URL_B',
    ]);
    expect(shared).toMatchObject({ OPS_DIR: 'd', OPS_S3_BUCKET: 'b' });
    expect(
      Object.keys(shared)
        .filter((n) => n.startsWith('OPS_'))
        .sort(),
    ).toEqual(['OPS_DIR', 'OPS_S3_BUCKET']);
    expect({ ...staff, ...shared }).toEqual(dev);
  });

  it('pnpm db:setup creates the three databases of target multi', () => {
    const { platformUrl, tenantUrls } = loadDbEnv('migrator', localDbEnv('multi'));
    for (const url of [platformUrl, ...Object.values(tenantUrls)]) {
      expect(databases).toContain(new URL(url).pathname.slice(1));
    }
  });

  it('every target connects erp_dispatch and erp_ops with the password pnpm db:setup gives them', () => {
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
      for (const role of ['dispatch', 'ops'] as const) {
        const { platformUrl, tenantUrls } = loadDbEnv(role, localDbEnv(target));
        for (const url of [platformUrl, ...Object.values(tenantUrls)].filter(Boolean)) {
          const u = new URL(url);
          expect([u.username, u.password], target).toEqual([`erp_${role}`, roles[`erp_${role}`]]);
        }
      }
    }
  });
});
