// The contracts of this checkout as `contractToJson` describes them, shared by `pnpm
// contract:export` and `pnpm check:contract`. Loaded through tsx, as the feature-keys check does.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';

/** `{ tenant, admin, portal }`: the ContractJson of the tenant, staff and portal contracts. */
export async function currentContracts(root) {
  const load = (rel) => tsImport(pathToFileURL(join(root, rel)).href, import.meta.url);
  const tenant = await load('packages/api-contract/src/index.ts');
  const admin = await load('packages/api-contract-admin/src/index.ts');
  return {
    tenant: tenant.contractToJson(tenant.contract),
    admin: admin.contractToJson(admin.adminContract),
    portal: tenant.contractToJson(tenant.portalContract),
  };
}
