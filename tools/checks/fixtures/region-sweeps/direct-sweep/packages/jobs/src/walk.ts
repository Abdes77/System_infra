import { platformApi } from '@erp/db';

// A comment that names sweep_tenants is fine; the call below is not.
export const firstPage = () => platformApi().sweep_tenants(null, 100);
