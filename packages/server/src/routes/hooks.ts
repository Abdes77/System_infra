// `POST /api/hooks/:hookId` (docs/design/part-08.md 2.39, 4.5): an outside system starts a webhook
// workflow with a signed call. The tenant comes from the host, as for every tenant route, so a hook
// id of another tenant is not found. No session is read or created: a cookie changes nothing. The
// answers are `202 { runId }`, `413` for a body over 64 kB, `429` past 120 calls a minute of the
// endpoint, and for every other refusal the same `404` the API gives an unknown path, so a prober
// learns nothing (`receiveHook` of ../workflows/hooks.ts).
import { fail, tooLarge } from '../middleware/errors.ts';
import { SIGNATURE_HEADER } from '../workflows/hook-signature.ts';
import { receiveHook } from '../workflows/hooks.ts';
import type { RouteModule } from './types.ts';

/** `429`: the endpoint took its calls of this minute. */
function tooMany(requestId: string): Response {
  const body = {
    json: { defined: false, code: 'TOO_MANY_REQUESTS', status: 429, message: 'Too many requests' },
    meta: [],
  };
  return new Response(JSON.stringify(body), {
    status: 429,
    headers: {
      'content-type': 'application/json',
      'retry-after': '60',
      'x-request-id': requestId,
    },
  });
}

export const hooksRoute: RouteModule = {
  name: 'hooks',
  stage: 'host',
  mount(app) {
    app.post('/api/hooks/:hookId', async (c) => {
      const requestId = c.get('requestId');
      const answer = await receiveHook({
        tenantId: c.get('host').tenant?.id ?? null,
        hookId: c.req.param('hookId'),
        signature: c.req.header(SIGNATURE_HEADER) ?? null,
        body: c.req.raw.body,
        requestId,
      });
      switch (answer.status) {
        case 202:
          return new Response(JSON.stringify({ runId: answer.runId }), {
            status: 202,
            headers: {
              'content-type': 'application/json',
              'cache-control': 'no-store',
              'x-request-id': requestId,
            },
          });
        case 413:
          return tooLarge(requestId);
        case 429:
          return tooMany(requestId);
        default:
          return fail(c, 'NOT_FOUND');
      }
    });
  },
};
