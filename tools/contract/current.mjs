// The contracts of this checkout as `contractToJson` describes them, shared by `pnpm
// contract:export` and `pnpm check:contract`. Loaded through tsx, as the feature-keys check does.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';

/** The module `packages/api-contract/src/index.ts` of `root`, loaded through tsx. */
export function tenantContractModule(root) {
  return tsImport(
    pathToFileURL(join(root, 'packages/api-contract/src/index.ts')).href,
    import.meta.url,
  );
}

/**
 * `{ tenant, admin, public, portal }`: the ContractJson of the tenant contract, of the staff
 * contract, of the public procedures (`publicContract` of the tenant contract) and of the portal
 * contract.
 */
export async function currentContracts(root) {
  const load = (rel) => tsImport(pathToFileURL(join(root, rel)).href, import.meta.url);
  const tenant = await tenantContractModule(root);
  const admin = await load('packages/api-contract-admin/src/index.ts');
  return {
    tenant: tenant.contractToJson(tenant.contract),
    admin: admin.contractToJson(admin.adminContract),
    public: tenant.contractToJson(tenant.publicContract(tenant.contract)),
    portal: tenant.contractToJson(tenant.portalContract),
  };
}
