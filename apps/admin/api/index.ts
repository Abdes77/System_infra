// The one Node function of the admin hosting project: every `/api/*` call (vercel.json).
import { setDbRole } from '@erp/db';
import { hostedFetch } from '../server/index.ts';

// Calls that name no role (`provision` of a new tenant) connect as the admin role.
setDbRole('admin');

// `hostedFetch` refuses every call while this project holds the tenant secrets key.
export default { fetch: hostedFetch };
