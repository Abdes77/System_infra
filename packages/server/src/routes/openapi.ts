// `GET /api/v1/openapi.json`: the description of the public API (design part 9, 4.1). The
// committed document of `packages/api-contract/openapi/v1.json` holds no tenant data, so anyone
// may fetch and cache it, signed in or not, on every hostname. It is an `open` route: answered
// before the hostname is resolved, reads no cookie, sets none and touches no database. The
// document is imported (never read from disk) so the one function bundle carries it; only this
// file names it, so the client bundle does not.
import doc from '@erp/api-contract/openapi/v1.json' with { type: 'json' };
import type { RouteModule } from './types.ts';

export const OPENAPI_HEADERS = {
  'content-type': 'application/json',
  'cache-control': 'public, max-age=300',
  'x-content-type-options': 'nosniff',
} as const;

/** Serialized once, at module load. */
const BODY = JSON.stringify(doc);

export const openapiRoute: RouteModule = {
  name: 'openapi',
  stage: 'open',
  mount(app) {
    app.get('/api/v1/openapi.json', (c) => c.body(BODY, 200, { ...OPENAPI_HEADERS }));
  },
};
