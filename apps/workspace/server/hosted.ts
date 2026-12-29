// The one Node function of the staff workspace's hosting project: every `/api/*` call (vercel.json
// rewrites it to `/api/index`). `node ../../tools/build/functions.mjs workspace` bundles this file
// into `.vercel/output/functions/api/index.func/index.mjs`; the host's Node launcher calls the
// default export as a `(req, res)` listener (docs/DECISIONS.md, TDEPS01).
import { assertTaxProviderConfig } from '@erp/server/adapters';
import { assertSigninConfig } from '@erp/server/auth';
import { warnSsoSecretsConfig } from '@erp/server/sso/secrets';
import { getRequestListener } from '@hono/node-server';
import { hostedFetch } from './index.ts';

// A hosted function has no `start()`: the same start-up checks run when the module loads.
assertSigninConfig();
warnSsoSecretsConfig();
assertTaxProviderConfig();

// Without WORKSPACE_HOST or WORKSPACE_TENANT_HOST every path answers 503.
export default getRequestListener(hostedFetch());
