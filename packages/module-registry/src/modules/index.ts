// The views and operations of the tenant's modules: one file per module beside this one and one
// line each here. Those of the staff app stand in packages/api-contract-admin/src/modules/, so
// that no staff name reaches the client's bundle.
import { defineModuleList, type ModuleParts } from '../parts.ts';
import { audit } from './audit.ts';

export const MODULE_PARTS: readonly ModuleParts[] = defineModuleList([audit]);
