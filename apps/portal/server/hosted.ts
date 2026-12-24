// The one Node function of the portal hosting project: every `/api/*` call (vercel.json rewrites
// it to `/api/index`). `node ../../tools/build/functions.mjs portal` bundles this file into
// `.vercel/output/functions/api/index.func/index.mjs`; the host's Node launcher calls the default
// export as a `(req, res)` listener (docs/DECISIONS.md, TDEPS01). It imports the portal API only,
// so the sign-in library and the member procedures are never part of the bundle (design 5.4).
import { assertTaxProviderConfig } from '@erp/server/adapters';
import { getRequestListener } from '@hono/node-server';
import { app } from './index.ts';

// A hosted function has no `start()`: the same start-up checks run when the module loads.
assertTaxProviderConfig();

export default getRequestListener(app.fetch);
