// Inputs of the `SECURITY DEFINER` functions that `erp_client` may not execute, keyed
// `<schema>.<function>`, for the attack case of packages/server/test/isolation/
// definer-temp-types.test.ts (finding F-17). That case calls every definer function each app role
// may execute, from the catalog; the client's functions of `platform_api` take their arguments
// from `functions` (platform-api.ts), every other one from here. A definer function without an
// entry fails the case by name.
import { newTenantId } from '@erp/db/testing';
import { functions } from './platform-api.ts';
import type { DefinerInputs } from './types.ts';

const signupCreate = functions.signup_create;
if (!signupCreate) throw new Error('platform-api.ts has no entry for signup_create');

export const definers: DefinerInputs = {
  // erp_admin only: the same arguments as `signup_create`, which it shares `signup_insert` with.
  'platform_api.signup_create_staff': { args: signupCreate.args },
  // erp_admin only since 0102 (finding F-02): a tenant id that names no tenant, so the call ends
  // TENANT_NOT_FOUND and no branding changes.
  'platform_api.branding_set': {
    args: [
      { type: 'uuid', value: () => newTenantId() },
      { type: 'jsonb', value: () => ({}) },
    ],
  },
  // erp_admin only, in every tenant database: a tenant with no row anywhere, so nothing is deleted.
  'tenant_fn.purge_tenant': { args: [{ type: 'uuid', value: () => newTenantId() }] },
};
