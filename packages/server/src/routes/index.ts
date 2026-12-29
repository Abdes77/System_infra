// Every route module of the client API besides the oRPC router. A later step adds a file and
// one line here; `createApp` mounts the list. Not in the list: `GET /api/audit/export`
// (audit-export.ts), a signed-in route that needs the checks of the rpc calls and their deps, so
// `createApp` mounts it itself next to the router.
import { authDb } from '@erp/db';
import { signInWithoutAddress } from '../auth/rate-limit.ts';
import { gatherReadinessFacts } from '../health/facts.ts';
import { cronRoute } from './cron.ts';
import { emailEventsRoute } from './email-events.ts';
import { filesRoute } from './files.ts';
import { filesLocalRoute } from './files-local.ts';
import { handoffRoute } from './handoff.ts';
import { healthRoute, readinessRouteWith } from './health.ts';
import { hooksRoute } from './hooks.ts';
import { inboxHooksRoute } from './inbox-hooks.ts';
import { inboxWidgetRoute } from './inbox-widget.ts';
import { manifestRoute } from './manifest.ts';
import { oauthCallbackRoute } from './oauth-callback.ts';
import { openapiRoute } from './openapi.ts';
import { paymentsHookRoute } from './payments-hook.ts';
import { paymentsPayRoute } from './payments-pay.ts';
import { scheduleHooksRoute } from './schedule-hooks.ts';
import { scimRoute } from './scim.ts';
import { signinOptionsRoute } from './signin.ts';
import { ssoRoute } from './sso.ts';
import type { RouteModule } from './types.ts';

export type { RouteModule } from './types.ts';
/** `GET /api/health/ready` with the real facts. */
export const readinessRoute: RouteModule = readinessRouteWith(() =>
  gatherReadinessFacts({
    signInWithoutAddress: () => signInWithoutAddress(authDb('client')),
    signInCodesByMail: true,
  }),
);
export const routes: readonly RouteModule[] = [
  healthRoute,
  readinessRoute,
  cronRoute(),
  emailEventsRoute(),
  filesRoute,
  filesLocalRoute,
  handoffRoute,
  hooksRoute,
  inboxHooksRoute(),
  inboxWidgetRoute(),
  manifestRoute,
  signinOptionsRoute,
  ssoRoute,
  scimRoute,
  oauthCallbackRoute,
  paymentsHookRoute,
  paymentsPayRoute,
  scheduleHooksRoute(),
  openapiRoute,
];
