// Procedures that always need a second permission beside the one their meta names. The gate asks for the
// first, the handler for the second, before anything else. A role that holds only the first is refused.
// (`tenants.reopen` asks for a second one with a new end only, so it is none of these.)
import type { StaffPermission } from '@erp/api-contract-admin';

export const SECOND_RIGHT: Readonly<Record<string, StaffPermission>> = {
  'tenants.price.give': 'plans.write',
};
