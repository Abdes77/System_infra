import { describe, expect, it } from 'vitest';
import { commandEnv, DbEnvError, dbTargets, loadDbEnv, localDbEnv } from '../../src/env.ts';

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

  it('reads the environment anew at every call: nothing is remembered between calls', () => {
    const live: Record<string, string | undefined> = {
      PLATFORM_DATABASE_URL: 'postgres://plain/platform',
      TENANT_DATABASE_URL: 'postgres://plain/main',
      DISPATCH_TENANT_DATABASE_URL: 'postgres://dispatch/main',
    };
    const main = { main: 'postgres://plain/main' };
    expect(loadDbEnv('client', live).tenantUrls).toEqual(main);
    expect(loadDbEnv('dispatch', live).tenantUrls).toEqual({ main: 'postgres://dispatch/main' });

    // Added later, the role's own form listed before the plain one: it still wins.
    live.CLIENT_TENANT_DATABASE_URL_B = 'postgres://client/b';
    live.TENANT_DATABASE_URL_B = 'postgres://plain/b';
    live.DISPATCH_TENANT_DATABASE_URL_B = 'postgres://dispatch/b';
    expect(loadDbEnv('client', live).tenantUrls).toEqual({ ...main, b: 'postgres://client/b' });
    expect(loadDbEnv('admin', live).tenantUrls).toEqual({ ...main, b: 'postgres://plain/b' });
    expect(loadDbEnv('dispatch', live).tenantUrls).toEqual({
      main: 'postgres://dispatch/main',
      b: 'postgres://dispatch/b',
    });

    // Emptied later: an empty role form counts as unset and never hides the plain one.
    live.CLIENT_TENANT_DATABASE_URL_B = '';
    expect(loadDbEnv('client', live).tenantUrls).toEqual({ ...main, b: 'postgres://plain/b' });

    // Changed and removed later.
    live.TENANT_DATABASE_URL = 'postgres://moved/main';
    delete live.TENANT_DATABASE_URL_B;
    delete live.DISPATCH_TENANT_DATABASE_URL_B;
    expect(loadDbEnv('client', live).tenantUrls).toEqual({ main: 'postgres://moved/main' });
    expect(loadDbEnv('dispatch', live).tenantUrls).toEqual({ main: 'postgres://dispatch/main' });
    delete live.TENANT_DATABASE_URL;
    expect(() => loadDbEnv('client', live)).toThrow(/TENANT_DATABASE_URL/);
  });

  it('matches the names exactly: no other case, no other prefix, no empty id', () => {
    const tenantUrls = (role: 'client' | 'dispatch') =>
      loadDbEnv(role, {
        PLATFORM_DATABASE_URL: 'postgres://plain/platform',
        TENANT_DATABASE_URL: 'postgres://plain/main',
        DISPATCH_TENANT_DATABASE_URL: 'postgres://dispatch/main',
        tenant_database_url_b: 'postgres://lower/b',
        TENANT_DATABASE_URL_b: 'postgres://lower-id/b',
        TENANT_DATABASE_URL_: 'postgres://empty-id',
        X_TENANT_DATABASE_URL_B: 'postgres://x/b',
        X_CLIENT_TENANT_DATABASE_URL_B: 'postgres://x-client/b',
        CLIENT_TENANT_DATABASE_URL_B_X: 'postgres://client/b_x',
        ADMIN_TENANT_DATABASE_URL_B: 'postgres://admin/b',
        X_DISPATCH_TENANT_DATABASE_URL_B: 'postgres://x-dispatch/b',
        DISPATCH_TENANT_DATABASE_URL_C: undefined,
      }).tenantUrls;
    expect(tenantUrls('client')).toEqual({
      main: 'postgres://plain/main',
      b_x: 'postgres://client/b_x',
    });
    expect(tenantUrls('dispatch')).toEqual({ main: 'postgres://dispatch/main' });
  });

  it('gives the moved target its own two databases, apart from test', () => {
    expect(dbTargets).toContain('moved');
    const moved = loadDbEnv('migrator', localDbEnv('moved'));
    expect(new URL(moved.platformUrl).pathname).toBe('/erp_moved_platform');
    expect(Object.keys(moved.tenantUrls)).toEqual(['main']);
    expect(new URL(moved.tenantUrls.main ?? '').pathname).toBe('/erp_moved_tenant');
    const test = loadDbEnv('migrator', localDbEnv('test'));
    expect(moved.platformUrl).not.toBe(test.platformUrl);
    expect(moved.tenantUrls.main).not.toBe(test.tenantUrls.main);
    expect(commandEnv('moved', {})).toEqual(localDbEnv('moved'));
  });

  it('gives the split target three databases', () => {
    const split = loadDbEnv('migrator', localDbEnv('split'));
    expect(Object.keys(split.tenantUrls)).toEqual(['main', 'b']);
    expect(new Set([split.platformUrl, ...Object.values(split.tenantUrls)]).size).toBe(3);
  });

  it('gives the multi target three databases of its own, apart from test and split', () => {
    const multi = loadDbEnv('migrator', localDbEnv('multi'));
    const name = (url: string) => new URL(url).pathname.slice(1);
    expect(name(multi.platformUrl)).toBe('erp_multi_platform');
    expect(
      Object.fromEntries(Object.entries(multi.tenantUrls).map(([id, u]) => [id, name(u)])),
    ).toEqual({
      main: 'erp_multi_a',
      b: 'erp_multi_b',
    });
    const others = new Set(
      (['test', 'split'] as const).flatMap((target) => {
        const env = loadDbEnv('migrator', localDbEnv(target));
        return [env.platformUrl, ...Object.values(env.tenantUrls)].map(name);
      }),
    );
    for (const url of [multi.platformUrl, ...Object.values(multi.tenantUrls)]) {
      expect(others.has(name(url))).toBe(false);
    }
    // The dispatch role reaches the two tenant databases, never the platform (tenancy.md §1.8).
    expect(Object.keys(loadDbEnv('dispatch', localDbEnv('multi')).tenantUrls)).toEqual([
      'main',
      'b',
    ]);
    expect(localDbEnv('multi').DISPATCH_PLATFORM_DATABASE_URL).toBeUndefined();
  });
});

describe('commandEnv', () => {
  it('uses the dev target only when the environment holds no URL at all', () => {
    expect(commandEnv(undefined, {})).toEqual(localDbEnv('dev'));
    expect(commandEnv(undefined, { PLATFORM_DATABASE_URL: '' })).toEqual(localDbEnv('dev'));
    expect(commandEnv(undefined, { DISPATCH_TENANT_DATABASE_URL: '' })).toEqual(localDbEnv('dev'));
    for (const name of ['MIGRATOR_PLATFORM_DATABASE_URL', 'PLATFORM_DATABASE_URL']) {
      const env = { [name]: 'postgres://host/platform' };
      expect(commandEnv(undefined, env), name).toBe(env);
    }
  });

  it('keeps an environment that holds only the dispatch URL: never the local dev databases', () => {
    const env = { DISPATCH_TENANT_DATABASE_URL: 'postgres://dispatch/main' };
    expect(commandEnv(undefined, env)).toBe(env);
    expect(loadDbEnv('dispatch', commandEnv(undefined, env)).tenantUrls).toEqual({
      main: 'postgres://dispatch/main',
    });
    // The other roles are not given local URLs either: their variables are named as missing.
    expect(() => loadDbEnv('client', commandEnv(undefined, env))).toThrow(DbEnvError);
  });

  it('gives a named target its local URLs whatever the environment holds', () => {
    const env = { DISPATCH_TENANT_DATABASE_URL: 'postgres://dispatch/main' };
    expect(commandEnv('test', env)).toEqual(localDbEnv('test'));
    expect(commandEnv('multi', env)).toEqual(localDbEnv('multi'));
    expect(() => commandEnv('nowhere', env)).toThrow(DbEnvError);
  });

  it('never repeats a target that can be a URL, with or without its scheme, and names the known ones', () => {
    const said = (target: string): string => {
      try {
        commandEnv(target, {});
      } catch (e) {
        expect(e).toBeInstanceOf(DbEnvError);
        return (e as Error).message;
      }
      throw new Error('not refused');
    };
    for (const typed of [
      'user:pw@host/db',
      'postgres://user:pw@host/db',
      'mysql://user:pw@host/db',
      `postgres://user:a"pw@host/db`,
      'user@host/db',
      'host:5432/db',
    ]) {
      expect(said(typed), typed).toBe(
        `--target is not the name of a target (its value is not repeated here); use one of ${dbTargets.join(', ')}`,
      );
    }
    expect(said('nowhere')).toBe(`unknown target "nowhere"; use one of ${dbTargets.join(', ')}`);
  });
});
