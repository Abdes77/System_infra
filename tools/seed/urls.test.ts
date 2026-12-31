// `pnpm seed --urls-from-env` (TS7AS10): the environment's databases are seeded only when every
// role the seed needs has its URLs and every database URL points at this machine.
import { describe, expect, it } from 'vitest';
import { localUrlsProblem } from './index.mjs';

const local = (role: string, host = '127.0.0.1') =>
  `postgres://erp_${role}:secret-${role}@${host}:54321/erp`;

function envOf(host?: string): Record<string, string> {
  const env: Record<string, string> = { PATH: '/usr/bin' };
  for (const role of ['migrator', 'admin', 'client']) {
    const prefix = role.toUpperCase();
    env[`${prefix}_PLATFORM_DATABASE_URL`] = local(role, host);
    env[`${prefix}_TENANT_DATABASE_URL`] = local(role, host);
  }
  return env;
}

describe('seed --urls-from-env', () => {
  it('accepts the URLs of a cluster on this machine', () => {
    expect(localUrlsProblem(envOf())).toBeNull();
    expect(localUrlsProblem(envOf('localhost'))).toBeNull();
  });

  it('needs the URLs of erp_migrator, erp_admin and erp_client', () => {
    const env = envOf();
    delete env.ADMIN_PLATFORM_DATABASE_URL;
    expect(localUrlsProblem(env)).toMatch(/ADMIN_PLATFORM_DATABASE_URL/);
  });

  it('refuses any database URL that points elsewhere, naming the variable and never the value', () => {
    const env = { ...envOf(), DISPATCH_TENANT_DATABASE_URL: local('dispatch', 'db.example.com') };
    const problem = localUrlsProblem(env);
    expect(problem).toBe('DISPATCH_TENANT_DATABASE_URL does not point at this machine');
    expect(problem).not.toMatch(/secret|example/);
    expect(localUrlsProblem({ ...envOf(), TENANT_DATABASE_URL: 'not a url' })).toBe(
      'TENANT_DATABASE_URL is not a URL',
    );
  });

  it('refuses a host in the query, which the driver takes instead of the one of the URL', () => {
    for (const query of ['host=db.example.com', 'host=localhost&host=db.example.com']) {
      const env = { ...envOf(), ADMIN_TENANT_DATABASE_URL: `${local('admin')}?${query}` };
      expect(localUrlsProblem(env), query).toBe(
        'ADMIN_TENANT_DATABASE_URL does not point at this machine',
      );
    }
    const same = { ...envOf(), ADMIN_TENANT_DATABASE_URL: `${local('admin')}?host=127.0.0.1` };
    expect(localUrlsProblem(same)).toBeNull();
  });
});
