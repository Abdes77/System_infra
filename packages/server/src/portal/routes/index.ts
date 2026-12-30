// The route modules of the portal API besides the oRPC router (docs/design/part-20.md 4.2).
// `open` routes are mounted before the hostname is resolved (health); `host` routes after the host
// stage and the state gate, with `host`, `runtime`, `portalSettings` and `stage` on the context
// but no session. Each module gets the app's start floor and wait (`PortalRouteDeps`). The sign-in
// start, verify and sign-out are in `signin.ts`.
import { getTenantDb } from '@erp/db';
import type { Hono } from 'hono';
import { readFile } from '../../adapters/files.ts';
import { brandingOf } from '../../branding.ts';
import { designChoiceOf } from '../../design-choice.ts';
import type { AppEnv } from '../../middleware/context.ts';
import { errorResponse } from '../../middleware/errors.ts';
import { fileAnswer, PUBLIC_FILE_KINDS } from '../../routes/files.ts';
import { healthRoute } from '../../routes/health.ts';
import type { PortalEnv } from '../context.ts';
import { BOOTSTRAP_PATH } from '../state.ts';
import { portalSignInStartRoute, portalSignInVerifyRoute, portalSignOutRoute } from './signin.ts';

/** What `createPortalApp` gives every route module. */
export interface PortalRouteDeps {
  /** The least time the sign-in start and verify take to answer, in ms. */
  startMinMs: number;
  /** How the sign-in start and verify wait for their floor. */
  sleep: (ms: number) => Promise<void>;
}

/** A route module of the portal API, like `RouteModule` of the member API. */
export interface PortalRouteModule {
  name: string;
  stage: 'open' | 'host';
  mount(app: Hono<PortalEnv>, deps: PortalRouteDeps): void;
}

/** Where the portal serves the tenant's logo. */
export const PORTAL_LOGO_PATH = '/api/portal/logo';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `GET /api/health`: the member API's route as it is, on any hostname. */
export const portalHealthRoute: PortalRouteModule = {
  name: 'health',
  stage: 'open',
  mount(app) {
    // The member route only reads the request id and the settings; it never reads what the
    // portal's stages add, so the narrower app type is safe here.
    healthRoute.mount(app as unknown as Hono<AppEnv>);
  },
};

/**
 * `GET /api/portal/bootstrap`: what the portal page shows before sign-in: the tenant's name and
 * colours (`brandingOf`, as the member host shows them), its design pack and fixed mode
 * (`designChoiceOf`, as `/api/branding/colors` answers them; the tenant's state is the one the gate
 * read), the portal's title, the logo's address, whether "stay signed in" is offered and whether the
 * workspace is shut. Never stored by a cache without asking again (`no-cache`).
 */
export const portalBootstrapRoute: PortalRouteModule = {
  name: 'bootstrap',
  stage: 'host',
  mount(app) {
    app.get(BOOTSTRAP_PATH, async (c) => {
      const tenant = c.get('host').tenant;
      if (!tenant) return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
      const settings = c.get('portalSettings');
      const branding = await brandingOf(tenant);
      const { design, mode } = await designChoiceOf(tenant, { get: async () => c.get('runtime') });
      return c.json(
        {
          name: branding.name,
          title: settings.title,
          logoUrl: branding.logoFileId !== undefined ? PORTAL_LOGO_PATH : null,
          colors: branding.colors,
          design,
          mode,
          remember: settings.rememberDays !== null,
          locked: c.get('stage') === 'shut',
        },
        200,
        { 'cache-control': 'no-cache' },
      );
    });
  },
};

/** `GET /api/portal/logo`: the bytes of the branding's logo file, nothing else; 404 without one. */
export const portalLogoRoute: PortalRouteModule = {
  name: 'logo',
  stage: 'host',
  mount(app) {
    app.get(PORTAL_LOGO_PATH, async (c) => {
      const tenant = c.get('host').tenant;
      if (!tenant) return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
      const { logoFileId } = await brandingOf(tenant);
      if (logoFileId === undefined || !UUID.test(logoFileId))
        return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
      const file = await readFile(getTenantDb(tenant.id), logoFileId);
      if (!file || !PUBLIC_FILE_KINDS.includes(file.kind))
        return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
      return fileAnswer(file, c.get('requestId'));
    });
  },
};

/** Every route module of the portal API; `createPortalApp` mounts the list. */
export const portalRoutes: readonly PortalRouteModule[] = [
  portalHealthRoute,
  portalBootstrapRoute,
  portalLogoRoute,
  portalSignInStartRoute,
  portalSignInVerifyRoute,
  portalSignOutRoute,
];
