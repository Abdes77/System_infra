// The views and operations of the tenant's modules: one file per module beside this one and one
// line each here. Those of the staff app stand in packages/api-contract-admin/src/modules/, so
// that no staff name reaches the client's bundle.
import { defineModuleList, type ModuleParts } from '../parts.ts';
import { audit } from './audit.ts';
import { inbox } from './inbox.ts';
import { members } from './members.ts';
import { people } from './people.ts';
import { roles } from './roles.ts';
import { sites } from './sites.ts';

export const MODULE_PARTS: readonly ModuleParts[] = defineModuleList([
  audit,
  inbox,
  members,
  people,
  roles,
  sites,
]);
