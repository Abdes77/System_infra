// Helpers of the website chat's route tests (step TINB2S18): a widget channel as TINB2S10's
// procedure makes it, the tenant's host, the app with the widget's routes, and the three calls as a
// visitor's browser makes them.
import { normaliseHost, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { sealChannelSecrets } from '../../../src/inbox/channels/secrets.ts';
import { generateWidgetKey, newWidgetSigningSecret } from '../../../src/inbox/widget/connection.ts';
import {
  createWidgetService,
  type WidgetServiceOptions,
} from '../../../src/inbox/widget/service.ts';
import { inboxWidgetRoute } from '../../../src/routes/inbox-widget.ts';
import { routes } from '../../../src/routes/index.ts';
import { type TestApp, testApp } from '../../../src/testing.ts';
import { type InboxTenant, inChange } from '../support.ts';

export const SITE = 'https://shop.widget.test';
export const OTHER_SITE = 'https://blog.widget.test';
export const EVIL_SITE = 'https://evil.widget.test';

export interface WidgetChannel {
  id: string;
  key: string;
  secret: string;
}

const claimed: { tenantId: string; key: string }[] = [];

/** A widget channel: route claimed, signing secret sealed in its box. */
export async function widgetChannel(
  t: InboxTenant,
  input: { origins?: string[]; status?: string } = {},
): Promise<WidgetChannel> {
  const id = newId();
  const key = generateWidgetKey();
  const secret = newWidgetSigningSecret();
  const settings = { allowedOrigins: input.origins ?? [SITE, OTHER_SITE] };
  const box = sealChannelSecrets(
    t.tenantId,
    { id, kind: 'widget', externalId: key, settings },
    { signingSecret: secret },
  );
  await platformApi().inbox_route_claim(t.tenantId, 'widget', key, id);
  claimed.push({ tenantId: t.tenantId, key });
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels
         (tenant_id, id, kind, name, status, external_id, settings, secret_box, secret_names)
       values ($1::uuid, $2::uuid, 'widget', 'Website chat', $3, $4, $5::jsonb, $6::jsonb,
               array['signingSecret'])`,
      [
        tx.tenantId,
        id,
        input.status ?? 'active',
        key,
        JSON.stringify(settings),
        JSON.stringify(box),
      ],
    ),
  );
  return { id, key, secret };
}

/** Releases the routes `widgetChannel` claimed (a file's `afterAll`). */
export async function releaseWidgetRoutes(): Promise<void> {
  for (const route of claimed.splice(0)) {
    await platformApi().inbox_route_release(route.tenantId, 'widget', route.key);
  }
}

/** The tenant's own host, as `createTestTenant` made it (the local upload link needs it). */
export async function hostOf(tenantId: string): Promise<string> {
  const rows = await withConn('admin', 'platform', (c) =>
    c.query<{ subdomain: string }>('select subdomain from platform.tenants where id = $1::uuid', [
      tenantId,
    ]),
  );
  const domain =
    normaliseHost(process.env.TENANT_DOMAIN ?? '') ||
    normaliseHost(process.env.APP_DOMAIN ?? '') ||
    'erp.test';
  return `${(rows[0] as { subdomain: string }).subdomain}.${domain}`;
}

/** The client API with the widget's routes over a service of `options` (its clock). */
export function widgetApp(options: WidgetServiceOptions = {}): TestApp {
  const service = createWidgetService(options);
  return testApp({
    routes: routes.map((r) => (r.name === 'inbox-widget' ? inboxWidgetRoute({ service }) : r)),
  });
}

let nextAddress = Math.floor(Math.random() * 62_500);
/**
 * A fresh client address, so the per-address limit of one case never reaches another's. Counted from a
 * random place, not drawn: two draws were alike now and then, and "another address" was refused (429).
 */
export const address = (): string => {
  nextAddress = (nextAddress + 1) % 62_500;
  return `198.51.${Math.floor(nextAddress / 250)}.${nextAddress % 250}`;
};

export interface CallOptions {
  origin?: string | null;
  ip?: string;
  headers?: Record<string, string>;
}

function headersOf(options: CallOptions, token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-forwarded-for': options.ip ?? address(),
    ...options.headers,
  };
  const origin = options.origin === undefined ? SITE : options.origin;
  if (origin !== null) headers.origin = origin;
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return headers;
}

/** `POST /api/inbox/widget/session` with `body` (an object as JSON, a string as is). */
export function postSession(
  app: TestApp,
  host: string,
  body: unknown,
  options: CallOptions = {},
): Promise<Response> {
  return app.fetch(
    new Request(`https://${host}/api/inbox/widget/session`, {
      method: 'POST',
      headers: headersOf(options),
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

/** `POST /api/inbox/widget/messages` with the token and `body`. */
export function postMessages(
  app: TestApp,
  host: string,
  token: string | undefined,
  body: unknown,
  options: CallOptions = {},
): Promise<Response> {
  return app.fetch(
    new Request(`https://${host}/api/inbox/widget/messages`, {
      method: 'POST',
      headers: headersOf(options, token),
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

/** `GET /api/inbox/widget/messages?after=` with the token. */
export function getMessages(
  app: TestApp,
  host: string,
  token: string | undefined,
  after: string | null = null,
  options: CallOptions = {},
): Promise<Response> {
  const query = after === null ? '' : `?after=${encodeURIComponent(after)}`;
  const headers = headersOf(options, token);
  delete headers['content-type'];
  return app.fetch(new Request(`https://${host}/api/inbox/widget/messages${query}`, { headers }));
}

/** A response as a test compares refusals: status, headers but the request id, and body. */
export async function shapeOf(res: Response): Promise<{
  status: number;
  headers: [string, string][];
  body: string;
}> {
  const headers = [...res.headers.entries()]
    .filter(([name]) => name !== 'x-request-id')
    .sort(([a], [b]) => a.localeCompare(b));
  return { status: res.status, headers, body: await res.text() };
}
