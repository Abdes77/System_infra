// T06CS11a (KL1, docs/DECISIONS.md): `platformUrlOf` and `tenantUrlOf` give what `loadDbEnv`
// gives (the same URL, the same error) for every role and database id, reading only the names they
// need instead of a scan of the environment per call. Nothing is kept between calls: a change of
// `process.env` or another `env` object is seen by the next call.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Env, foreignDbUrls, loadDbEnv, platformUrlOf, tenantUrlOf } from '../src/env.ts';
import { tenantPool } from '../src/tenant-db.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

const ROLES = ['client', 'admin', 'ops', 'migrator', 'dispatch'] as const;
const IDS = ['main', 'MAIN', 'b', 'B', 'eu_2', 'x-y', 'c', 'constructor', '__proto__', 'ß', ''];

/** What `fn` gives, or the message of what it throws. */
const outcome = (fn: () => unknown): unknown => {
  try {
    return { value: fn() };
  } catch (error) {
    return { error: (error as Error).message, name: (error as Error).name };
  }
};

/** The answer of `loadDbEnv` for one id, as `tenantPool` read it (own entries only). */
const expected = (role: (typeof ROLES)[number], id: string, env: Env) =>
  outcome(() => {
    const { tenantUrls } = loadDbEnv(role, env);
    const key = id.toLowerCase();
    return Object.hasOwn(tenantUrls, key) ? tenantUrls[key] : undefined;
  });

const u = (name: string) => `postgres://u:p@localhost:5432/${name}`;

/** Environments that cover every form: plain, the role's own, extra ids, empty values, nothing. */
const ENVS: Env[] = [
  {},
  { PLATFORM_DATABASE_URL: u('p') },
  { PLATFORM_DATABASE_URL: u('p'), TENANT_DATABASE_URL: u('t') },
  {
    PLATFORM_DATABASE_URL: u('p'),
    TENANT_DATABASE_URL: u('t'),
    TENANT_DATABASE_URL_B: u('tb'),
    TENANT_DATABASE_URL_EU_2: u('teu'),
    TENANT_DATABASE_URL_MAIN: u('tmain'),
    TENANT_DATABASE_URL_c: u('lower'),
  },
  {
    CLIENT_PLATFORM_DATABASE_URL: u('cp'),
    CLIENT_TENANT_DATABASE_URL: u('ct'),
    CLIENT_TENANT_DATABASE_URL_B: u('ctb'),
    TENANT_DATABASE_URL_B: u('tb'),
    ADMIN_PLATFORM_DATABASE_URL: '',
    PLATFORM_DATABASE_URL: u('p'),
    ADMIN_TENANT_DATABASE_URL: u('at'),
    MIGRATOR_PLATFORM_DATABASE_URL: u('mp'),
    MIGRATOR_TENANT_DATABASE_URL: u('mt'),
    MIGRATOR_TENANT_DATABASE_URL_B: '',
    DISPATCH_TENANT_DATABASE_URL: u('dt'),
    DISPATCH_TENANT_DATABASE_URL_B: u('dtb'),
    DISPATCH_TENANT_DATABASE_URL_MAIN: u('dmain'),
  },
  { OPS_PLATFORM_DATABASE_URL: u('op'), PLATFORM_DATABASE_URL: u('p') },
  {
    OPS_PLATFORM_DATABASE_URL: u('op'),
    OPS_TENANT_DATABASE_URL: u('ot'),
    OPS_TENANT_DATABASE_URL_B: u('otb'),
    OPS_TENANT_DATABASE_URL_EU_2: '',
    OPS_TENANT_DATABASE_URL_MAIN: u('omain'),
    TENANT_DATABASE_URL_C: u('tc'),
  },
  { DISPATCH_TENANT_DATABASE_URL: '', TENANT_DATABASE_URL: u('t'), PLATFORM_DATABASE_URL: u('p') },
  // `dispatch` reads only its own names: a database that has the plain form alone is none of its.
  {
    PLATFORM_DATABASE_URL: u('p'),
    DISPATCH_TENANT_DATABASE_URL: u('dt'),
    TENANT_DATABASE_URL: u('t'),
    TENANT_DATABASE_URL_B: u('tb'),
    TENANT_DATABASE_URL_MAIN: u('tmain'),
    CLIENT_TENANT_DATABASE_URL_B: u('ctb'),
    ADMIN_TENANT_DATABASE_URL_B: u('atb'),
  },
  // TS7BS02: a regional deployment names no main tenant database; `eu` and an empty value are the
  // control plane's, an unfit value is regional.
  { APP_REGION: 'na' },
  { APP_REGION: 'na', PLATFORM_DATABASE_URL: u('p') },
  { APP_REGION: 'na', TENANT_DATABASE_URL_NA1: u('na1') },
  {
    APP_REGION: ' NA ',
    CLIENT_PLATFORM_DATABASE_URL: u('cp'),
    PLATFORM_DATABASE_URL: u('p'),
    TENANT_DATABASE_URL_B: u('tb'),
    CLIENT_TENANT_DATABASE_URL_B: u('ctb'),
    TENANT_DATABASE_URL: '',
    DISPATCH_TENANT_DATABASE_URL: '',
    DISPATCH_TENANT_DATABASE_URL_B: u('dtb'),
  },
  {
    APP_REGION: 'na',
    PLATFORM_DATABASE_URL: u('p'),
    TENANT_DATABASE_URL_MAIN: u('tmain'),
    DISPATCH_TENANT_DATABASE_URL_MAIN: u('dmain'),
  },
  {
    APP_REGION: 'na',
    PLATFORM_DATABASE_URL: u('p'),
    TENANT_DATABASE_URL: u('t'),
    DISPATCH_TENANT_DATABASE_URL: u('dt'),
  },
  { APP_REGION: 'xx', PLATFORM_DATABASE_URL: u('p'), DISPATCH_TENANT_DATABASE_URL_B: u('dtb') },
  { APP_REGION: '', PLATFORM_DATABASE_URL: u('p'), DISPATCH_TENANT_DATABASE_URL_B: u('dtb') },
  { APP_REGION: 'eu', PLATFORM_DATABASE_URL: u('p'), TENANT_DATABASE_URL_B: u('tb') },
];

describe('database URLs read by name', () => {
  it('give what loadDbEnv gives, for every role, id and environment', () => {
    for (const env of ENVS) {
      for (const role of ROLES) {
        expect(
          outcome(() => platformUrlOf(role, env)),
          `${role} platform in ${JSON.stringify(env)}`,
        ).toEqual(outcome(() => loadDbEnv(role, env).platformUrl));
        for (const id of IDS) {
          expect(
            outcome(() => tenantUrlOf(role, id, env)),
            `${role} "${id}" in ${JSON.stringify(env)}`,
          ).toEqual(expected(role, id, env));
        }
      }
    }
  });

  it('see a change of process.env at the next call', () => {
    // `tenantPool` as the admin: the client needs the region of `zz` first (TS7BS12).
    vi.stubEnv('ADMIN_TENANT_DATABASE_URL_ZZ', '');
    expect(tenantUrlOf('admin', 'zz')).toBeUndefined();
    vi.stubEnv('ADMIN_TENANT_DATABASE_URL_ZZ', u('zz'));
    expect(tenantUrlOf('admin', 'zz')).toBe(u('zz'));
    expect(tenantPool('zz', 'admin')).toBeDefined();
    vi.stubEnv('ADMIN_TENANT_DATABASE_URL_ZZ', '');
    expect(() => tenantPool('zz', 'admin')).toThrow('no tenant database "zz" is configured');
    const before = platformUrlOf('client');
    vi.stubEnv('CLIENT_PLATFORM_DATABASE_URL', u('moved'));
    expect(platformUrlOf('client')).toBe(u('moved'));
    vi.stubEnv('CLIENT_PLATFORM_DATABASE_URL', before);
    expect(platformUrlOf('client')).toBe(before);
  });

  it('see a change of an env object passed by the caller at the next call', () => {
    const env: Env = { PLATFORM_DATABASE_URL: u('p'), TENANT_DATABASE_URL: u('t') };
    expect(tenantUrlOf('admin', 'b', env)).toBeUndefined();
    env.TENANT_DATABASE_URL_B = u('tb');
    expect(tenantUrlOf('admin', 'b', env)).toBe(u('tb'));
    env.ADMIN_TENANT_DATABASE_URL_B = u('atb');
    expect(tenantUrlOf('admin', 'b', env)).toBe(u('atb'));
    env.PLATFORM_DATABASE_URL = u('p2');
    expect(platformUrlOf('admin', env)).toBe(u('p2'));
  });
});

describe('foreignDbUrls', () => {
  it('names the addresses of stronger roles and of the import, and none of the client', () => {
    const foreign = [
      'ADMIN_PLATFORM_DATABASE_URL',
      'ADMIN_TENANT_DATABASE_URL',
      'ADMIN_TENANT_DATABASE_URL_B',
      'BACKUP_DATABASE_URL_NA1',
      'DISPATCH_TENANT_DATABASE_URL',
      'FINDER_IMPORT_DATABASE_URL',
      'FINDER_KPI_DATABASE_URL',
      'MIGRATOR_PLATFORM_DATABASE_URL',
      'MIGRATOR_TENANT_DATABASE_URL_NA1',
      'OPS_PLATFORM_DATABASE_URL',
      'OPS_TENANT_DATABASE_URL',
      'OPS_TENANT_DATABASE_URL_B',
      'SWITCH_ADMIN_TENANT_DATABASE_URL_B',
      'SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL',
    ];
    const own = [
      'PLATFORM_DATABASE_URL',
      'TENANT_DATABASE_URL',
      'TENANT_DATABASE_URL_B',
      'CLIENT_PLATFORM_DATABASE_URL',
      'CLIENT_TENANT_DATABASE_URL_B',
      'REPORTING_TENANT_DATABASE_URL',
    ];
    const env = Object.fromEntries([...own, ...foreign].map((name) => [name, u('x')]));
    expect(foreignDbUrls(env)).toEqual(foreign);
    expect(foreignDbUrls({ ...env, ...Object.fromEntries(foreign.map((n) => [n, ' '])) })).toEqual(
      [],
    );
  });
});
