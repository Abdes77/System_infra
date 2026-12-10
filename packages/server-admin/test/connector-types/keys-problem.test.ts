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
  it('leaves adminSecretProblem alone', () => {
    expect(adminSecretProblem({ ADMIN_AUTH_SECRET: 'a', TENANT_SECRETS_KEYS: 'k' })).toBeNull();
  });
});
