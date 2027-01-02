// The one Node function of the admin hosting project: every `/api/*` call (vercel.json rewrites
// it to `/api/index`). `node ../../tools/build/functions.mjs admin` bundles this file into
// `.vercel/output/functions/api/index.func/index.mjs`; the host's Node launcher calls the default
// export as a `(req, res)` listener (docs/DECISIONS.md, TDEPS01).
import { setDbRole } from '@erp/db';
import { passByCall, startPassesBy } from '@erp/server-admin';
import { getRequestListener } from '@hono/node-server';
import { hostedFetch } from './index.ts';

// Calls that name no role (`provision` of a new tenant) connect as the admin role.
setDbRole('admin');
// This function may be frozen once a request is answered: the pass of the staff tasks a request starts
// runs in a call of the cron route instead.
startPassesBy(passByCall);

// `hostedFetch` refuses every call while this project holds the tenant secrets key, and every call but
// the cron route's while its database role is not safe.
export default getRequestListener(hostedFetch);
