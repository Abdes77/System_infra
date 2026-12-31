// @erp/module-registry: a module names each read ("view") and act ("operation") once, in data, and
// pages use them by name (design part 60, D4 to D6 and 4.1). Pure and browser-safe: no React, no
// contract, no server, no Node built-in; test/entry.test.ts and .dependency-cruiser.cjs hold it.
export { ModulePartError, type PartField, type PartFields, type PartValues } from './check.ts';
export { auditEntries } from './modules/audit.ts';
export { inboxLeads } from './modules/inbox.ts';
export { MODULE_PARTS } from './modules/index.ts';
export { membersAll, membersInvitations, membersSeats } from './modules/members.ts';
export { peopleAll } from './modules/people.ts';
export { rolesAll } from './modules/roles.ts';
export { PART_NAME_PATTERN } from './names.ts';
export { defineOperation, type ModuleOperationSpec } from './operation.ts';
export { defineModuleList, defineModuleParts, type ModuleParts } from './parts.ts';
export { defineView, type ModuleViewSpec, type ViewColumn } from './view.ts';
