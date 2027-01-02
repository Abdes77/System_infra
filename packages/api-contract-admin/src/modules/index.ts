// The views and operations of the staff app: one file per area beside this one and one line each
// here. They stand in this staff package, so that no staff name reaches the client's bundle
// (design part 60, D4).
import { defineModuleList, type ModuleParts } from '@erp/module-registry';
import { plans } from './plans.ts';
import { tenants } from './tenants.ts';

export { plansAll } from './plans.ts';
export { tenantsAll } from './tenants.ts';

export const STAFF_MODULE_PARTS: readonly ModuleParts[] = defineModuleList([plans, tenants]);
