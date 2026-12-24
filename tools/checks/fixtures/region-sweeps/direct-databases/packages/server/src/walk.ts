import { configuredDatabaseIds, localDatabaseIds, tenantDatabaseIds } from '@erp/db';

// A comment that names tenantDatabaseIds is fine, and so is the list of the region.
export const served = () => localDatabaseIds({ role: 'client' });
export const all = () => tenantDatabaseIds({ role: 'client' });
export const named = () => configuredDatabaseIds();
