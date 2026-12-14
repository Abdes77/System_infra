// The one Node function of the admin hosting project: every `/api/*` call (vercel.json rewrites
// it to `/api/index`). `node ../../tools/build/functions.mjs admin` bundles this file into
// `.vercel/output/functions/api/index.func/index.mjs`; the host's Node launcher calls the default
// export as a `(req, res)` listener (docs/DECISIONS.md, TDEPS01).
import { setDbRole } from '@erp/db';
import { getRequestListener } from '@hono/node-server';
import { hostedFetch } from './index.ts';

// Calls that name no role (`provision` of a new tenant) connect as the admin role.
setDbRole('admin');

// `hostedFetch` refuses every call while this project holds the tenant secrets key.
export default getRequestListener(hostedFetch);
