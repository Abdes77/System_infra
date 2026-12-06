// @erp/permissions: the access policy computed from roles and rules
// (docs/contracts/permissions.md §1, §2). Pure and safe for the browser. Stubs until step S021.
import type { AccessPolicy } from '@erp/records/model';
import type { Grants, PolicyUser, RoleDef } from './contract.ts';

export * from './contract.ts';

const notBuilt = (name: string): Error =>
  new Error(`@erp/permissions: ${name} is not built yet (step S021)`);

/** permissions.md §2.1 to §2.7. */
export function buildAccessPolicy(_roles: readonly RoleDef[], _user: PolicyUser): AccessPolicy {
  throw notBuilt('buildAccessPolicy');
}

/** permissions.md §2.8. */
export function grantsOf(_roles: readonly RoleDef[]): Grants {
  throw notBuilt('grantsOf');
}
