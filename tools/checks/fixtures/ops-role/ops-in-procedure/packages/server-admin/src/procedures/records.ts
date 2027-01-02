import { getTenantDb } from '@erp/db';

export const open = (id: string) => getTenantDb(id, { role: 'ops' });
