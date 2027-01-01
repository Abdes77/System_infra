// `POST /api/schedule/hooks/calendly/:key`: Calendly's deliveries of a connected tenant (step
// TSCHS07b; docs/design/part-37.md M2 and 5; autobuild/SPEC.md Q37.36), on the pattern of
// `inbox-hooks.ts`. The route of the source (`packages/scheduling/src/server/calendly-hook.ts` of
// the owner's repository) is not ported: its routing is this pattern's (docs/DECISIONS.md, TSCH
// (plan)).
//
// The route is open to the internet on any host, and a tenant id never comes from the request:
//   1. The body is read as its exact bytes, at most 1 MiB (`413`), and kept only when it is valid
//      UTF-8 (the text then encodes back to the same bytes, which the signature covers).
//   2. The route key of the path, when it is 43 base64url characters, is looked up once:
//      `schedule_route_find('calendly', key)` names the tenant and the connection. Then
//      `getTenantDb(tenantId)`, the tenant's `tenant.schedule_calendly` row (it must hold that
//      route key and that connection) and its signing key, opened with `openCalendlySigningKey`.
//      Nothing else of the tenant is read, and nothing is written, before step 3.
//   3. The signature (`Calendly-Webhook-Signature`, HMAC-SHA256 over `<timestamp>.<body>`, 180 s
//      either side, constant-time comparison: `checkCalendlySignature`) is checked with the link's
//      key, or with a fixed dummy key when the key is malformed or unknown, the row differs or the
//      box does not open, so all of them answer the same `401` after the same work.
//   4. Proven: a tenant that is not active, or lacks `schedule.core` or `schedule.calendly`, also
//      answers `401` and writes nothing.
//   5. The body is parsed (`400` for one that cannot be read) and applied with
//      `applyCalendlyDelivery`: `204`.
// No answer echoes anything of the request, and nothing of the body or the key is logged.
import { getTenantDb, platformApi } from '@erp/db';
import { bodyLimit } from 'hono/body-limit';
import { scrubError } from '../adapters/scrub.ts';
import { SecretsUnavailableError } from '../connectors/index.ts';
import { errorResponse, tooLarge } from '../middleware/errors.ts';
import {
  CALENDLY_HOOK_PATH,
  CALENDLY_ROUTE_KIND,
  openCalendlySigningKey,
  readCalendly,
} from '../schedule/calendly.ts';
import {
  applyCalendlyDelivery,
  CALENDLY_HOOK_FEATURES,
  CALENDLY_SIGNATURE_HEADER,
  checkCalendlySignature,
  parseCalendlyDelivery,
} from '../schedule/calendly-events.ts';
import type { RouteModule } from './types.ts';

/** The path of the route, its last part the route key. */
export const SCHEDULE_CALENDLY_HOOK_PATH = `${CALENDLY_HOOK_PATH}:key`;
/** The largest delivery read: 1 MiB. */
export const SCHEDULE_HOOK_MAX_BYTES = 1024 * 1024;

/**
 * Test seam: the clock the signature's time is checked against; null for the real time. A test
 * sets it to prove the 180 s window to the second.
 */
export const scheduleHookClock: { now: (() => Date) | null } = { now: null };

/**
 * The key checked when there is no real one: the signature is computed all the same, and the
 * answer is `401` whatever it says.
 */
const DUMMY_KEY = 'whsec_schedule-calendly-hook-dummy-key-never-valid';
/** A route key: 32 bytes in base64url, 43 characters (`newCalendlyRouteKey`). */
const ROUTE_KEY = /^[A-Za-z0-9_-]{43}$/;

/** The tenant a route key names and the link's opened signing key, read before any proof. */
interface FoundLink {
  tenantId: string;
  signingKey: string;
}

async function findLink(key: string): Promise<FoundLink | null> {
  const route = await platformApi().schedule_route_find(CALENDLY_ROUTE_KIND, key);
  if (!route) return null;
  const row = await readCalendly(getTenantDb(route.tenantId));
  if (row === null || row.routeKey !== key || row.connectionId !== route.connectionId) return null;
  try {
    return { tenantId: route.tenantId, signingKey: openCalendlySigningKey(row) };
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return null;
    throw error;
  }
}

/**
 * Whether the link's tenant is active and has the features of Calendly's deliveries. The plan's, on
 * purpose: a booking or a cancellation that Calendly delivers is recorded also while the billing state
 * takes the feature away, because it already happened there (docs/ARCHITECTURE.md, "The rule at the
 * open doors").
 */
async function tenantTakesHooks(tenantId: string): Promise<boolean> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (runtime?.status !== 'active') return false;
  return CALENDLY_HOOK_FEATURES.every((key) => runtime.features.includes(key));
}

export function scheduleHooksRoute(): RouteModule {
  return {
    name: 'schedule-hooks',
    stage: 'open',
    mount(app) {
      app.post(
        SCHEDULE_CALENDLY_HOOK_PATH,
        bodyLimit({
          maxSize: SCHEDULE_HOOK_MAX_BYTES,
          onError: (c) => tooLarge(c.get('requestId')),
        }),
        async (c) => {
          const requestId = c.get('requestId');
          const unauthorized = () => errorResponse('UNAUTHENTICATED', undefined, requestId);
          // 1. The exact bytes.
          const bytes = new Uint8Array(await c.req.arrayBuffer());
          if (bytes.byteLength > SCHEDULE_HOOK_MAX_BYTES) return tooLarge(requestId);
          let rawBody: string | null;
          try {
            rawBody = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
          } catch {
            rawBody = null;
          }

          // 2. The route and the signing key, from the key of the path.
          const key = c.req.param('key') ?? '';
          const link = ROUTE_KEY.test(key) ? await findLink(key) : null;

          // 3. The signature, with the link's key or the dummy one.
          const proven = checkCalendlySignature(
            link?.signingKey ?? DUMMY_KEY,
            c.req.header(CALENDLY_SIGNATURE_HEADER) ?? null,
            rawBody ?? '',
            scheduleHookClock.now?.() ?? new Date(),
          );
          if (rawBody === null || link === null || !proven) return unauthorized();

          // 4. A tenant that takes no deliveries.
          if (!(await tenantTakesHooks(link.tenantId))) return unauthorized();

          // 5. The delivery applied.
          const delivery = parseCalendlyDelivery(rawBody);
          if (delivery === null) return c.body(null, 400);
          try {
            await applyCalendlyDelivery(link.tenantId, delivery);
          } catch (error) {
            // The route key is a secret of the link: the scrubbed error never names it.
            console.error(
              `schedule: calendly hook_failed ${scrubError(error).replaceAll(key, '[key]')}`,
            );
            throw error;
          }
          return c.body(null, 204);
        },
      );
    },
  };
}
