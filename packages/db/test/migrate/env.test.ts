import { describe, expect, it } from 'vitest';
import { DbEnvError, loadDbEnv, localDbEnv } from '../../src/env.ts';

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

  it('gives the split target three databases', () => {
    const split = loadDbEnv('migrator', localDbEnv('split'));
    expect(Object.keys(split.tenantUrls)).toEqual(['main', 'b']);
    expect(new Set([split.platformUrl, ...Object.values(split.tenantUrls)]).size).toBe(3);
  });
});
