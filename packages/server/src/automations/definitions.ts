// Every automation of the platform, as data. The admin app reads this list to make the texts of the
// code rows of the platform (packages/server-admin/src/automations), so nothing that runs may be
// imported here, directly or by a file it imports: no database, no adapter, no job
// (packages/server/test/automations/registry.test.ts walks the imports).
import type { AutomationDef } from '@erp/automations';
import { KNOWLEDGE_EXTRACT } from '../knowledge/automation.ts';

export const AUTOMATION_DEFINITIONS: readonly AutomationDef[] = [KNOWLEDGE_EXTRACT];
