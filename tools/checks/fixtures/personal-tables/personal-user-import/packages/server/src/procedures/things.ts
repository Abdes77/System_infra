import { personalUser } from '@erp/db';

export const who = (tenant: string, user: string) => personalUser(tenant, user);
