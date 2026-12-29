// The region of a process (`APP_REGION`, `src/regions.ts`) and the connection variables of a
// regional deployment (docs/design/part-31.md 2.15, 2.20): `client` and `dispatch` work without a
// main tenant database, `admin` and `migrator` keep asking for it, and with `APP_REGION` unset,
// empty or `eu` every answer and every error is the one of before. No database is asked but in the
// last case (the client role's own check and ping on the platform database).
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  commandEnv,
  DbEnvError,
  type Env,
  loadDbEnv,
  localDbEnv,
  platformUrlOf,
  tenantUrlOf,
} from '../../src/env.ts';
import { assertSafeDbRole, configuredDatabaseIds, pingDb } from '../../src/index.ts';
import {
  assertDispatchConfigured,
  dispatchConfigured,
  dispatchDatabaseIds,
  openQueue,
} from '../../src/queue.ts';
import {
  appRegion,
  appRegionProblem,
  CONTROL_PLANE_REGION,
  isRegionalDeployment,
  REGIONS,
  regionCursor,
  servedDatabaseRegions,
  servingRegion,
} from '../../src/regions.ts';

afterEach(() => vi.unstubAllEnvs());

const u = (name: string) => `postgres://u:p@localhost:5432/${name}`;
/** Every spelling of "this is the control plane's region": nothing changes under any of them. */
const EU: Env[] = [{}, { APP_REGION: '' }, { APP_REGION: '  ' }, { APP_REGION: ' Eu ' }];

describe('the region of a process', () => {
  it('appRegion: APP_REGION trimmed and in lower case, eu when unset or empty, any other value as it is', () => {
    expect(CONTROL_PLANE_REGION).toBe('eu');
    for (const env of EU) expect(appRegion(env), JSON.stringify(env)).toBe('eu');
    expect(appRegion({ APP_REGION: ' NA\n' })).toBe('na');
    expect(appRegion({ APP_REGION: 'CA' })).toBe('ca');
    expect(appRegion({ APP_REGION: 'constructor' })).toBe('constructor');
  });

  it('is read from process.env at each call', () => {
    vi.stubEnv('APP_REGION', undefined);
    expect([appRegion(), isRegionalDeployment(), regionCursor('x')]).toEqual(['eu', false, 'x']);
    vi.stubEnv('APP_REGION', 'na');
    expect([appRegion(), isRegionalDeployment(), regionCursor('x')]).toEqual(['na', true, 'x.na']);
    expect(appRegionProblem()).toBeNull();
    vi.stubEnv('APP_REGION', 'ca');
    expect(appRegionProblem()).not.toBeNull();
  });

  it('isRegionalDeployment and regionCursor: every region but the control plane its own', () => {
    for (const env of EU) {
      expect(isRegionalDeployment(env)).toBe(false);
      expect(regionCursor('cron.sweep', env)).toBe('cron.sweep');
    }
    for (const region of ['na', 'ca', 'xx']) {
      expect(isRegionalDeployment({ APP_REGION: region })).toBe(true);
      expect(regionCursor('cron.sweep', { APP_REGION: region })).toBe(`cron.sweep.${region}`);
    }
  });

  it('appRegionProblem: only a region that serves itself is fit, and the value is never repeated', () => {
    for (const env of [...EU, { APP_REGION: 'na' }, { APP_REGION: 'NA ' }]) {
      expect(appRegionProblem(env), JSON.stringify(env)).toBeNull();
    }
    for (const value of ['ca', 'xx', 'eu,na', 'constructor', '__proto__', u('secret')]) {
      expect(appRegionProblem({ APP_REGION: value }), value).toBe(
        'APP_REGION is no region with a deployment of its own (eu, na)',
      );
    }
  });

  it('servingRegion and servedDatabaseRegions: ca is served by na, an unknown region by itself', () => {
    expect(['eu', 'na', 'ca', 'xx', 'toString'].map(servingRegion)).toEqual([
      'eu',
      'na',
      'na',
      'xx',
      'toString',
    ]);
    expect(servedDatabaseRegions('eu')).toEqual(['eu']);
    expect(servedDatabaseRegions('na')).toEqual(['ca', 'na']);
    expect(servedDatabaseRegions('ca')).toEqual([]);
    // As `sweep_region_tenants`: only databases listed under that very name, which none is.
    expect(servedDatabaseRegions('xx')).toEqual(['xx']);
    expect(Object.keys(REGIONS)).not.toContain('xx');
  });
});

describe('the connection variables of the control plane region', () => {
  it('every error stays word for word, for every role', () => {
    for (const region of EU) {
      for (const role of ['client', 'admin', 'migrator'] as const) {
        const prefix = role.toUpperCase();
        const noPlatform = `${prefix}_PLATFORM_DATABASE_URL or PLATFORM_DATABASE_URL is not set`;
        const noMain = `${prefix}_TENANT_DATABASE_URL or TENANT_DATABASE_URL is not set`;
        const platformOnly = {
          ...region,
          PLATFORM_DATABASE_URL: u('p'),
          TENANT_DATABASE_URL_B: 'x',
        };
        for (const [env, message] of [
          [region, noPlatform],
          [platformOnly, noMain],
        ] as const) {
          const error = new DbEnvError(message);
          expect(() => loadDbEnv(role, env)).toThrow(error);
          expect(() => platformUrlOf(role, env)).toThrow(error);
          expect(() => tenantUrlOf(role, 'b', env)).toThrow(error);
        }
      }
      const error = new DbEnvError('DISPATCH_TENANT_DATABASE_URL is not set');
      const idOnly = {
        ...region,
        PLATFORM_DATABASE_URL: u('p'),
        DISPATCH_TENANT_DATABASE_URL_B: 'x',
      };
      expect(() => loadDbEnv('dispatch', idOnly)).toThrow(error);
      expect(() => platformUrlOf('dispatch', idOnly)).toThrow(error);
      expect(() => tenantUrlOf('dispatch', 'b', idOnly)).toThrow(error);
      expect(dispatchConfigured(idOnly)).toBe(false);
      expect(() => assertDispatchConfigured(idOnly)).toThrow(error);
      expect(dispatchDatabaseIds(idOnly)).toEqual([]);
      // Without one of the three names the environment is `dev`, as before.
      const { PLATFORM_DATABASE_URL: _, ...dev } = idOnly;
      expect(commandEnv(undefined, dev)).toEqual(localDbEnv('dev'));
    }
  });
});

describe('the connection variables of a regional deployment', () => {
  const platformOnly: Env = { APP_REGION: 'na', PLATFORM_DATABASE_URL: u('p') };
  const withIds: Env = {
    ...platformOnly,
    TENANT_DATABASE_URL_NA1: u('plain1'),
    CLIENT_TENANT_DATABASE_URL_NA1: u('client1'),
    TENANT_DATABASE_URL_NA2: u('plain2'),
    DISPATCH_TENANT_DATABASE_URL_NA1: u('dispatch1'),
  };

  it('client: a platform URL is enough, main is unknown and the <ID> names work as before', () => {
    expect(loadDbEnv('client', platformOnly)).toEqual({ platformUrl: u('p'), tenantUrls: {} });
    expect(platformUrlOf('client', platformOnly)).toBe(u('p'));
    expect(tenantUrlOf('client', 'main', platformOnly)).toBeUndefined();
    expect(configuredDatabaseIds(platformOnly)).toEqual([]);
    expect(loadDbEnv('client', withIds).tenantUrls).toEqual({
      na1: u('client1'),
      na2: u('plain2'),
    });
    expect(tenantUrlOf('client', 'NA1', withIds)).toBe(u('client1'));
    expect(configuredDatabaseIds(withIds).sort()).toEqual(['na1', 'na2']);
    // The platform URL stays required.
    expect(() => loadDbEnv('client', { APP_REGION: 'na' })).toThrow(
      new DbEnvError('CLIENT_PLATFORM_DATABASE_URL or PLATFORM_DATABASE_URL is not set'),
    );
  });

  it('dispatch: works without main, never reads the plain names', () => {
    expect(loadDbEnv('dispatch', platformOnly)).toEqual({ platformUrl: '', tenantUrls: {} });
    expect(platformUrlOf('dispatch', platformOnly)).toBe('');
    expect(tenantUrlOf('dispatch', 'main', withIds)).toBeUndefined();
    expect(tenantUrlOf('dispatch', 'na2', withIds)).toBeUndefined();
    expect(loadDbEnv('dispatch', withIds).tenantUrls).toEqual({ na1: u('dispatch1') });
  });

  it('admin and migrator keep the requirement', () => {
    for (const role of ['admin', 'migrator'] as const) {
      const error = new DbEnvError(
        `${role.toUpperCase()}_TENANT_DATABASE_URL or TENANT_DATABASE_URL is not set`,
      );
      expect(() => loadDbEnv(role, withIds)).toThrow(error);
      expect(() => platformUrlOf(role, withIds)).toThrow(error);
      expect(() => tenantUrlOf(role, 'na2', withIds)).toThrow(error);
      expect(loadDbEnv(role, { ...withIds, TENANT_DATABASE_URL: u('t') }).tenantUrls).toEqual({
        main: u('t'),
        na1: u('plain1'),
        na2: u('plain2'),
      });
    }
  });

  it('the queue is configured by any <ID> name, and openQueue without an id means main', async () => {
    expect(dispatchConfigured(platformOnly)).toBe(false);
    expect(dispatchDatabaseIds(platformOnly)).toEqual([]);
    expect(dispatchConfigured({ ...platformOnly, DISPATCH_TENANT_DATABASE_URL_NA1: '' })).toBe(
      false,
    );
    expect(dispatchConfigured(withIds)).toBe(true);
    expect(() => assertDispatchConfigured(withIds)).not.toThrow();
    expect(dispatchDatabaseIds(withIds)).toEqual(['na1']);
    const missing = 'DISPATCH_TENANT_DATABASE_URL is not set';
    await expect(openQueue({ env: platformOnly })).rejects.toThrow(new DbEnvError(missing));
    await expect(openQueue({ env: withIds })).rejects.toThrow(new DbEnvError(missing));
    await expect(openQueue({ env: withIds, databaseId: 'na2' })).rejects.toThrow(
      new DbEnvError('DISPATCH_TENANT_DATABASE_URL_NA2 is not set'),
    );
  });

  it('an environment with a regional URL is never replaced by the local dev databases', () => {
    for (const env of [
      { APP_REGION: 'na', DISPATCH_TENANT_DATABASE_URL_NA1: u('dispatch1') },
      { APP_REGION: 'na', CLIENT_PLATFORM_DATABASE_URL: u('p') },
      { APP_REGION: 'na', ADMIN_PLATFORM_DATABASE_URL: u('p') },
    ]) {
      expect(commandEnv(undefined, env)).toBe(env);
    }
    expect(
      dispatchDatabaseIds({ APP_REGION: 'na', DISPATCH_TENANT_DATABASE_URL_NA1: 'x' }),
    ).toEqual(['na1']);
    // No URL at all is a developer's machine in every region.
    expect(commandEnv(undefined, { APP_REGION: 'na' })).toEqual(localDbEnv('dev'));
  });

  it('the role check and the ping of the client need no tenant database', async () => {
    for (const name of Object.keys(process.env)) {
      if (/^(?:CLIENT_|DISPATCH_)?TENANT_DATABASE_URL/.test(name)) vi.stubEnv(name, undefined);
    }
    vi.stubEnv('APP_REGION', undefined);
    await expect(assertSafeDbRole('client')).rejects.toThrow(DbEnvError);
    await expect(pingDb('client')).rejects.toThrow(DbEnvError);
    vi.stubEnv('APP_REGION', 'na');
    await expect(assertSafeDbRole('client')).resolves.toBeUndefined();
    await expect(pingDb('client')).resolves.toBeUndefined();
  });
});
