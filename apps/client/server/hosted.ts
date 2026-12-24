// The one Node function of the client hosting project: every `/api/*` call (vercel.json rewrites
// it to `/api/index`). `node ../../tools/build/functions.mjs client` bundles this file into
// `.vercel/output/functions/api/index.func/index.mjs`; the host's Node launcher calls the default
// export as a `(req, res)` listener (docs/DECISIONS.md, TDEPS01).

import { assertTaxProviderConfig } from '@erp/server/adapters';
import { assertSigninConfig } from '@erp/server/auth';
import { warnSsoSecretsConfig } from '@erp/server/sso/secrets';
import { getRequestListener } from '@hono/node-server';
import { app } from './index.ts';

// A hosted function has no `start()`: the same start-up checks run when the module loads.
assertSigninConfig();
warnSsoSecretsConfig();
assertTaxProviderConfig();

export default getRequestListener(app.fetch);
