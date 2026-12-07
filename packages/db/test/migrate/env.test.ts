import { describe, expect, it } from 'vitest';
import { DbEnvError, dbTargets, loadDbEnv, localDbEnv } from '../../src/env.ts';

describe('loadDbEnv', () => {
  const env = {
    PLATFORM_DATABASE_URL: 'postgres://plain/platform',
    TENANT_DATABASE_URL: 'postgres://plain/main',
    TENANT_DATABASE_URL_B: 'postgres://plain/b',
    CLIENT_PLATFORM_DATABASE_URL: 'postgres://client/platform',
    CLIENT_TENANT_DATABASE_URL_B: 'postgres://client/b',
    ADMIN_TENANT_DATABASE_URL_C: 'postgres://admin/c',
    MIGRATOR_PLATFORM_DATABASE_URL: '',
  };

  it('prefers the role-prefixed form and falls back to the plain one', () => {
    expect(loadDbEnv('client', env)).toEqual({
      platformUrl: 'postgres://client/platform',
      tenantUrls: { main: 'postgres://plain/main', b: 'postgres://client/b' },
    });
    expect(loadDbEnv('migrator', env)).toEqual({
      platformUrl: 'postgres://plain/platform',
      tenantUrls: { main: 'postgres://plain/main', b: 'postgres://plain/b' },
    });
  });

  it('names the missing variable', () => {
    expect(() => loadDbEnv('admin', {})).toThrow(DbEnvError);
    expect(() => loadDbEnv('admin', { PLATFORM_DATABASE_URL: 'x' })).toThrow(/TENANT_DATABASE_URL/);
  });

  it('reads only the DISPATCH_ names for erp_dispatch, with no platform URL', () => {
    expect(
      loadDbEnv('dispatch', {
        ...env,
        DISPATCH_TENANT_DATABASE_URL: 'postgres://dispatch/main',
        DISPATCH_TENANT_DATABASE_URL_B: 'postgres://dispatch/b',
      }),
    ).toEqual({
      platformUrl: '',
      tenantUrls: { main: 'postgres://dispatch/main', b: 'postgres://dispatch/b' },
    });
    // The plain names hold another role's URL on a host: never a fallback.
    expect(() => loadDbEnv('dispatch', env)).toThrow(DbEnvError);
    expect(() => loadDbEnv('dispatch', env)).toThrow(/DISPATCH_TENANT_DATABASE_URL/);
    expect(() => loadDbEnv('dispatch', { ...env, DISPATCH_TENANT_DATABASE_URL: '' })).toThrow(
      DbEnvError,
    );
    // ...and the other roles never read the DISPATCH_ names.
    expect(
      loadDbEnv('client', { ...env, DISPATCH_TENANT_DATABASE_URL_C: 'postgres://dispatch/c' })
        .tenantUrls,
    ).toEqual({ main: 'postgres://plain/main', b: 'postgres://client/b' });
  });

  it('gives every local target the dispatch URLs of its tenant databases', () => {
    for (const target of dbTargets) {
      const local = localDbEnv(target);
      expect(local.DISPATCH_PLATFORM_DATABASE_URL, target).toBeUndefined();
      const dispatch = loadDbEnv('dispatch', local);
      const migrator = loadDbEnv('migrator', local);
      expect(Object.keys(dispatch.tenantUrls), target).toEqual(Object.keys(migrator.tenantUrls));
      for (const [id, url] of Object.entries(dispatch.tenantUrls)) {
        const u = new URL(url);
        expect(u.username, target).toBe('erp_dispatch');
        expect(u.pathname, target).toBe(new URL(migrator.tenantUrls[id] ?? '').pathname);
      }
    }
  });

  it('gives the split target three databases', () => {
    const split = loadDbEnv('migrator', localDbEnv('split'));
    expect(Object.keys(split.tenantUrls)).toEqual(['main', 'b']);
    expect(new Set([split.platformUrl, ...Object.values(split.tenantUrls)]).size).toBe(3);
  });
});
