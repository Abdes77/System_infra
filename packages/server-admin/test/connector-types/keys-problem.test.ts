import { describe, expect, it } from 'vitest';
import { adminKeysProblem, adminSecretProblem } from '../../src/auth/secret.ts';

describe('adminKeysProblem', () => {
  it('is null when TENANT_SECRETS_KEYS is unset or empty', () => {
    expect(adminKeysProblem({})).toBeNull();
    expect(adminKeysProblem({ TENANT_SECRETS_KEYS: '' })).toBeNull();
  });
  it('names the variable when it is set', () => {
    expect(adminKeysProblem({ TENANT_SECRETS_KEYS: 'k1:abc' })).toBe(
      'TENANT_SECRETS_KEYS must not be set on the admin API',
    );
  });
  it('names ADS_MANAGER_PRIVATE_KEY when it is set, and never its value', () => {
    expect(adminKeysProblem({ ADS_MANAGER_PRIVATE_KEY: 'marked-private-key' })).toBe(
      'ADS_MANAGER_PRIVATE_KEY must not be set on the admin API',
    );
    expect(adminKeysProblem({ ADS_MANAGER_PRIVATE_KEY: '' })).toBeNull();
  });
  it('a public key, or none, stops nothing', () => {
    expect(adminKeysProblem({ ADS_MANAGER_PUBLIC_KEY: 'anything' })).toBeNull();
    expect(adminKeysProblem({ ADS_MANAGER_PUBLIC_KEY: '' })).toBeNull();
  });
  it('leaves adminSecretProblem alone', () => {
    expect(adminSecretProblem({ ADMIN_AUTH_SECRET: 'a', TENANT_SECRETS_KEYS: 'k' })).toBeNull();
  });
});
