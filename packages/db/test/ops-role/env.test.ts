// The addresses of `erp_ops` (docs/contracts/tenancy.md §4.1): only its own names count, a missing one
// is an error that names it and holds no value, and `opsConfigured` says the same without throwing.
import { describe, expect, it } from 'vitest';
import {
  commandEnv,
  DbEnvError,
  dbTargets,
  type Env,
  loadDbEnv,
  localDbEnv,
  opsConfigured,
  platformUrlOf,
  tenantUrlOf,
} from '../../src/env.ts';

const PLATFORM = 'OPS_PLATFORM_DATABASE_URL';
const TENANT = 'OPS_TENANT_DATABASE_URL';
const url = (name: string) => `postgres://marked-user:marked-secret@marked-host:5432/${name}`;

/** A staff project as it is hosted: the plain names hold the address of erp_admin. */
const STAFF: Env = {
  PLATFORM_DATABASE_URL: url('plain_platform'),
  TENANT_DATABASE_URL: url('plain_main'),
  TENANT_DATABASE_URL_B: url('plain_b'),
  ADMIN_PLATFORM_DATABASE_URL: url('admin_platform'),
  ADMIN_TENANT_DATABASE_URL: url('admin_main'),
  ADMIN_TENANT_DATABASE_URL_B: url('admin_b'),
};
const OPS: Env = { [PLATFORM]: url('ops_platform'), [TENANT]: url('ops_main') };

const errorOf = (fn: () => unknown): Error => {
  try {
    fn();
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a throw');
};

describe('the addresses of erp_ops', () => {
  it.each([
    ['both', {}, [PLATFORM, TENANT]],
    ['the platform address', { [TENANT]: url('ops_main') }, [PLATFORM]],
    ['the tenant address', { [PLATFORM]: url('ops_platform') }, [TENANT]],
    ['an empty one', { ...OPS, [TENANT]: '' }, [TENANT]],
    [
      'the main address beside a further one',
      { ...OPS, [TENANT]: '', [`${TENANT}_B`]: url('b') },
      [TENANT],
    ],
  ] as [string, Env, string[]][])(
    'missing: %s; never the plain or the ADMIN_ names, and no value in the message',
    (_, own, missing) => {
      const env = { ...STAFF, ...own };
      expect(opsConfigured(env)).toEqual({ ok: false, missing });
      for (const read of [
        () => loadDbEnv('ops', env),
        () => loadDbEnv('ops', commandEnv(undefined, env)),
        () => platformUrlOf('ops', env),
        () => tenantUrlOf('ops', 'main', env),
        () => tenantUrlOf('ops', 'b', env),
      ]) {
        const error = errorOf(read);
        expect(error).toBeInstanceOf(DbEnvError);
        for (const name of missing) expect(error.message).toContain(`${name} is not set`);
        expect(error.message).not.toMatch(/marked|postgres:/);
      }
    },
  );

  it('are read by their exact names; a further database without one is not reached', () => {
    const env: Env = {
      ...STAFF,
      ...OPS,
      [`${TENANT}_EU_2`]: url('ops_eu'),
      [`${TENANT}_c`]: url('lower'),
      [`${TENANT}_`]: url('no_id'),
      [`X_${TENANT}_D`]: url('x'),
      OPS_DATABASE_URL: url('other'),
    };
    expect(opsConfigured(env)).toEqual({ ok: true });
    expect(loadDbEnv('ops', env)).toEqual({
      platformUrl: url('ops_platform'),
      tenantUrls: { main: url('ops_main'), eu_2: url('ops_eu') },
    });
    expect(tenantUrlOf('ops', 'EU_2', env)).toBe(url('ops_eu'));
    // `b` has an address of erp_admin and a plain one; for erp_ops it has none.
    expect(tenantUrlOf('ops', 'b', env)).toBeUndefined();
  });

  it('are read by no other role', () => {
    for (const role of ['client', 'admin', 'migrator', 'dispatch'] as const) {
      expect(() => loadDbEnv(role, OPS), role).toThrow(DbEnvError);
    }
    expect(loadDbEnv('admin', { ...STAFF, ...OPS })).toEqual(loadDbEnv('admin', STAFF));
  });

  it("the ops store's names are no addresses", () => {
    const env = {
      OPS_DIR: '.tmp/ops',
      OPS_S3_BUCKET: 'bucket',
      OPS_S3_REGION: 'eu-central-1',
      OPS_SIGNING_SECRET: 'marked-secret',
    };
    expect(opsConfigured(env)).toEqual({ ok: false, missing: [PLATFORM, TENANT] });
    expect(() => loadDbEnv('ops', env)).toThrow(DbEnvError);
  });

  it('opsConfigured reads the environment as it is, and process.env by default', () => {
    // An environment without any address is the `dev` target for a command, never for this answer.
    expect(opsConfigured({})).toEqual({ ok: false, missing: [PLATFORM, TENANT] });
    expect(loadDbEnv('ops', commandEnv(undefined, {}))).toEqual(
      loadDbEnv('ops', localDbEnv('dev')),
    );
    expect(opsConfigured()).toEqual(opsConfigured(process.env));
    expect(opsConfigured()).toEqual({ ok: true });
  });

  it('an environment that holds only them is kept: never the local dev databases', () => {
    for (const env of [OPS, { [PLATFORM]: url('p') }, { [TENANT]: url('t') }]) {
      expect(commandEnv(undefined, env)).toBe(env);
    }
    expect(() => loadDbEnv('admin', commandEnv(undefined, OPS))).toThrow(DbEnvError);
  });

  it('the local dev target steps in only where none of the five names that count is set', () => {
    const counting = [
      'MIGRATOR_PLATFORM_DATABASE_URL',
      'PLATFORM_DATABASE_URL',
      'DISPATCH_TENANT_DATABASE_URL',
      PLATFORM,
      TENANT,
    ];
    for (const key of counting) {
      expect(commandEnv(undefined, { [key]: url('x') })[key], key).toBe(url('x'));
      const lone = { [key]: url('x') };
      expect(() => loadDbEnv('ops', commandEnv(undefined, lone)), key).toThrow(/is not set/);
    }
    const dev = loadDbEnv('ops', localDbEnv('dev'));
    const { ADMIN_PLATFORM_DATABASE_URL, ADMIN_TENANT_DATABASE_URL } = STAFF;
    for (const env of [
      Object.fromEntries(counting.map((key) => [key, ''])),
      { ADMIN_PLATFORM_DATABASE_URL, ADMIN_TENANT_DATABASE_URL },
      { TENANT_DATABASE_URL: url('plain_main'), [`${TENANT}_B`]: url('ops_b') },
    ]) {
      expect(loadDbEnv('ops', commandEnv(undefined, env))).toEqual(dev);
    }
  });

  it('every local target has them, on the databases of the migrator', () => {
    for (const target of dbTargets) {
      const ops = loadDbEnv('ops', localDbEnv(target));
      const migrator = loadDbEnv('migrator', localDbEnv(target));
      const place = (u: string) => new URL(u).pathname;
      expect(new URL(ops.platformUrl).username, target).toBe('erp_ops');
      expect(place(ops.platformUrl), target).toBe(place(migrator.platformUrl));
      expect(Object.keys(ops.tenantUrls), target).toEqual(Object.keys(migrator.tenantUrls));
      for (const [id, u] of Object.entries(ops.tenantUrls)) {
        expect(new URL(u).username, target).toBe('erp_ops');
        expect(place(u), target).toBe(place(migrator.tenantUrls[id] ?? ''));
      }
    }
  });
});
