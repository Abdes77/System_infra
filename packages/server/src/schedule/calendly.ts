// The tenant's Calendly link (step TSCHS07a; docs/design/part-37.md M2 and 5; autobuild/SPEC.md
// Q37.36; docs/DECISIONS.md "TSCH (plan)"): connecting leaves exactly one route claimed in
// `platform.schedule_hook_routes` (kind `calendly`), one signing key sealed in
// `tenant.schedule_calendly.signing_box` and one Calendly webhook subscription; a failure or a
// lost race leaves none of them behind.
//
// Calendly posts its deliveries to `https://<subdomain>.<tenantDomain()>/api/schedule/hooks/
// calendly/<route key>`; the route key (32 random bytes, base64url) is what the open route finds
// the tenant by, and the signing key what it proves the delivery with (TSCHS07b). Both are made
// here, by the server, never taken from an input. The route is claimed before anything is called,
// so no subscription ever posts to a key another tenant could hold, and released on every failure
// after the claim. The signing key reaches Calendly once, in the body of `webhook_subscribe`
// (named in `clean`, so `callConnector` cleans it from the answer and the call record), and is
// otherwise held only in its box: never in an answer, a log line, an audit row or an event.
//
// Nobody else builds the box's owner tag, opens the box or builds the callback URL: the route
// (TSCHS07b) and the re-subscribe (TSCHS08) use `calendlyBoxOwner`, `openCalendlySigningKey` and
// `calendlyCallbackUrl`. The settings `version` is never bumped here (docs/DECISIONS.md, TSCH
// review round 1): connect and disconnect write `tenant.schedule_calendly` only.
import { randomBytes } from 'node:crypto';
import type { Json, JsonObject } from '@erp/config';
import { type Actor, commitChange, platformApi, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { scrubError } from '../adapters/scrub.ts';
import {
  ConnectionNotFoundError,
  type ConnectorCallResult,
  calendly,
  callConnector,
  openSecrets,
  readConnection,
  type SecretBox,
  SecretsUnavailableError,
  sealSecrets,
} from '../connectors/index.ts';
import { tenantOrigin } from '../domain.ts';
import { generateSigningSecret } from '../workflows/hook-signature.ts';

/** The kind of the Calendly routes in `platform.schedule_hook_routes`. */
export const CALENDLY_ROUTE_KIND = 'calendly';
/** The path of the open route Calendly posts to, before the route key. */
export const CALENDLY_HOOK_PATH = '/api/schedule/hooks/calendly/';
/** The bytes of a route key: 32, which base64url writes in 43 characters. */
const ROUTE_KEY_BYTES = 32;
/** The tag of the box's owner, so the box never opens as a connection's or a channel's. */
const BOX_TAG = 'schedule_calendly';
/** The one name sealed in the box. */
const SIGNING_KEY = 'signingKey';
/** The prefix of a subscription's URI; the stored URI is checked against it. */
const SUBSCRIPTION_PREFIX = 'https://api.calendly.com/webhook_subscriptions/';
const SUBSCRIPTION_ID = /^[A-Za-z0-9_-]{1,100}$/;
/** The longest subscription URI the table keeps (`schedule_calendly_subscription_uri_len`). */
const MAX_SUBSCRIPTION_URI = 500;

/** The tenant holds a Calendly link already: the API's `CONFLICT`. */
export class ScheduleCalendlyConnectedError extends Error {
  readonly code = 'CONFLICT';
  readonly reason = 'schedule_calendly_connected';
  constructor() {
    super('schedule_calendly_connected: the tenant is connected to Calendly already');
    this.name = 'ScheduleCalendlyConnectedError';
  }
}

/**
 * A call to Calendly failed or answered without what the connect needs (`invalid_answer`). The
 * message and fields hold the operation and the call's code only (`http_401`, `timeout`,
 * `connection_disabled`...), never a key, a URI or a body.
 */
export class ScheduleCalendlyCallError extends Error {
  readonly reason = 'schedule_calendly_call_failed';
  constructor(
    readonly operation: string,
    readonly callCode: string,
    readonly transient: boolean,
  ) {
    super(`schedule: calendly ${operation} failed (${callCode})`);
    this.name = 'ScheduleCalendlyCallError';
  }
}

/**
 * Test seam: called inside the final change of a connect (`connect`) or a disconnect
 * (`disconnect`), before the row is written. A test that throws here proves that a failed write
 * releases the route and deletes the subscription.
 */
export const calendlyHooks: {
  beforeWrite: ((action: 'connect' | 'disconnect') => unknown) | null;
} = { beforeWrite: null };

/** What a box is bound to: the tenant, the connection and the route key of the link. */
export type CalendlyBoxRef = {
  tenantId: string;
  connectionId: string;
  routeKey: string;
};

/** The tenant's Calendly link, one row of `tenant.schedule_calendly`; the key stays sealed. */
export type CalendlyRow = CalendlyBoxRef & {
  subscriptionUri: string | null;
  signingBox: unknown;
  syncedAt: Date | null;
  errorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
};

/** A new route key: 32 random bytes in base64url, 43 characters. */
export function newCalendlyRouteKey(): string {
  return randomBytes(ROUTE_KEY_BYTES).toString('base64url');
}

/**
 * The owner id the signing key's box is sealed for: a tag of its own, the tenant, the connection
 * and the route key, so a row moved to another connection or key keeps a box that opens nowhere.
 */
export function calendlyBoxOwner(ref: CalendlyBoxRef): string {
  return JSON.stringify([BOX_TAG, ref.tenantId, ref.connectionId, ref.routeKey]);
}

/**
 * The signing key of a stored link, opened just in time. A box sealed for another tenant,
 * connection or route key, a missing box and missing keys throw `SecretsUnavailableError`.
 */
export function openCalendlySigningKey(row: CalendlyBoxRef & { signingBox: unknown }): string {
  const values = openSecrets(row.tenantId, calendlyBoxOwner(row), row.signingBox as SecretBox);
  const key = values[SIGNING_KEY];
  if (typeof key !== 'string' || key === '') {
    throw new SecretsUnavailableError('the secret box cannot be opened');
  }
  return key;
}

/** The URL Calendly posts the tenant's deliveries to: `<tenantOrigin>/api/schedule/hooks/calendly/<key>`. */
export async function calendlyCallbackUrl(tenantId: string, routeKey: string): Promise<string> {
  return `${await tenantOrigin(tenantId)}${CALENDLY_HOOK_PATH}${routeKey}`;
}

/** The tenant's Calendly link, or null when it has none. */
export async function readCalendly(db: TenantDb): Promise<CalendlyRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<CalendlyRow>(
      `select tenant_id as "tenantId", connection_id as "connectionId", route_key as "routeKey",
              subscription_uri as "subscriptionUri", signing_box as "signingBox",
              synced_at as "syncedAt", error_code as "errorCode", created_at as "createdAt",
              updated_at as "updatedAt"
         from tenant.schedule_calendly where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  return row ?? null;
}

/** The id of a subscription URI Calendly answered, or null when it is not one. */
export function subscriptionIdOf(uri: unknown): string | null {
  if (typeof uri !== 'string' || uri.length > MAX_SUBSCRIPTION_URI) return null;
  if (!uri.startsWith(SUBSCRIPTION_PREFIX)) return null;
  const id = uri.slice(SUBSCRIPTION_PREFIX.length);
  return SUBSCRIPTION_ID.test(id) ? id : null;
}

interface CallOptions {
  features: readonly string[];
  clean?: readonly string[];
  idempotencyKey?: string;
  takesBack?: boolean;
}

/** One call to the link's connection with source `schedule`. */
function call(
  db: TenantDb,
  actor: Actor,
  connectionId: string,
  operation: string,
  input: JsonObject,
  options: CallOptions,
): Promise<ConnectorCallResult> {
  return callConnector(db, actor, {
    connectionId,
    operation,
    input,
    source: 'schedule',
    features: options.features,
    ...(options.clean ? { clean: options.clean } : {}),
    ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
    ...(options.takesBack ? { takesBack: true } : {}),
  });
}

/** The output of a call that succeeded; any failure is thrown as `ScheduleCalendlyCallError`. */
async function callOk(
  db: TenantDb,
  actor: Actor,
  connectionId: string,
  operation: string,
  input: JsonObject,
  options: CallOptions,
): Promise<Record<string, Json>> {
  const res = await call(db, actor, connectionId, operation, input, options);
  if (!res.ok) throw new ScheduleCalendlyCallError(operation, res.code, res.transient);
  return res.output;
}

/**
 * Deletes a subscription; true when it is gone (a `404` counts as gone). The subscription's id is
 * cleaned from the call record. Never throws for a failed call: the caller decides.
 */
async function deleteSubscription(
  db: TenantDb,
  actor: Actor,
  connectionId: string,
  subscriptionUri: string,
  features: readonly string[],
  takesBack = false,
): Promise<ConnectorCallResult> {
  const id = subscriptionIdOf(subscriptionUri);
  return call(
    db,
    actor,
    connectionId,
    'webhook_delete',
    { uri: subscriptionUri },
    {
      features,
      takesBack,
      ...(id === null ? {} : { clean: [id] }),
    },
  );
}

/** Releases the tenant's route of a key; a failure is logged (codes only), never thrown. */
async function releaseRouteQuietly(tenantId: string, routeKey: string): Promise<void> {
  try {
    await platformApi().schedule_route_release(tenantId, CALENDLY_ROUTE_KIND, routeKey);
  } catch (error) {
    // The route key is a secret of the link: the scrubbed error names the failure, never the key.
    console.error(
      `schedule: calendly route_release_failed ${scrubError(error).replaceAll(routeKey, '[key]')}`,
    );
  }
}

export interface ConnectCalendlyInput {
  /** An integration connection of this tenant, of connector `calendly`. */
  connectionId: string;
  /** The tenant's feature keys that are on. */
  features: readonly string[];
}

/** The answer of a connect: no key, token or URI. */
export interface CalendlyConnected {
  connectionId: string;
}

/**
 * Connects the tenant's Calendly account (the caller has checked who may). Refused with
 * `ValidationError` `feature_off` without `schedule.calendly`, `ConnectionNotFoundError` for a
 * connection that is not this tenant's or not of connector `calendly`, and
 * `ScheduleCalendlyConnectedError` when the tenant holds a link already (also when a concurrent
 * connect wrote one first). In order:
 *   1. a new route key;
 *   2. the route claimed for the tenant and connection, before any call;
 *   3. `current_user`, for the user and organization URIs;
 *   4. a new signing key (`generateSigningSecret`), sealed for `calendlyBoxOwner`;
 *   5. `webhook_subscribe` with the callback URL, the signing key (input and `clean`) and an
 *      idempotency key;
 *   6. one change (audit `schedule.calendly.connect`, no key, URI or token): the tenant's
 *      `tenant.schedule_settings` row locked `for update`, refused when a link exists by then,
 *      else the `tenant.schedule_calendly` row inserted.
 * Any failure after step 2 releases the route; one after step 5 also deletes the subscription
 * (a `404` is fine). A failed call is thrown as `ScheduleCalendlyCallError`.
 */
export async function connectCalendly(
  db: TenantDb,
  actor: Actor,
  input: ConnectCalendlyInput,
): Promise<CalendlyConnected> {
  if (!input.features.includes(calendly.feature)) {
    throw new ValidationError([{ path: 'connectionId', code: 'feature_off' }]);
  }
  // The tenant's own rows only (`getTenantDb`): another tenant's connection id reads as none.
  const connection = await readConnection(db, input.connectionId);
  if (connection === null || connection.connector !== calendly.key) {
    throw new ConnectionNotFoundError();
  }
  if ((await readCalendly(db)) !== null) throw new ScheduleCalendlyConnectedError();

  const tenantId = db.tenantId;
  const connectionId = connection.id;
  const { features } = input;

  // 1 and 2. The route, before any call: from here on every failure releases it.
  const routeKey = newCalendlyRouteKey();
  await platformApi().schedule_route_claim(tenantId, CALENDLY_ROUTE_KIND, routeKey, connectionId);

  let subscriptionUri: string | null = null;
  try {
    // 3. Who the token belongs to.
    const me = await callOk(db, actor, connectionId, 'current_user', {}, { features });
    const { userUri, organizationUri } = me;
    if (typeof userUri !== 'string' || typeof organizationUri !== 'string') {
      throw new ScheduleCalendlyCallError('current_user', 'invalid_answer', false);
    }

    // 4. The signing key, sealed for this tenant, connection and route key.
    const signingKey = generateSigningSecret();
    const signingBox = sealSecrets(
      tenantId,
      calendlyBoxOwner({ tenantId, connectionId, routeKey }),
      {
        [SIGNING_KEY]: signingKey,
      },
    );

    // 5. The subscription. The key and the route key are cleaned from what comes back.
    const url = await calendlyCallbackUrl(tenantId, routeKey);
    const subscribed = await callOk(
      db,
      actor,
      connectionId,
      'webhook_subscribe',
      { url, organizationUri, userUri, signingKey },
      { features, clean: [signingKey, routeKey], idempotencyKey: newId() },
    );
    if (subscriptionIdOf(subscribed.uri) === null) {
      throw new ScheduleCalendlyCallError('webhook_subscribe', 'invalid_answer', false);
    }
    subscriptionUri = subscribed.uri as string;
    const uri = subscriptionUri;

    // 6. The row, under the tenant's lock; a link written meanwhile refuses this one.
    await commitChange(db, {
      actor,
      action: 'schedule.calendly.connect',
      object: { kind: 'schedule_calendly', id: connectionId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await calendlyHooks.beforeWrite?.('connect');
        await tx.query(
          'select 1 from tenant.schedule_settings where tenant_id = $1::uuid for update',
          [tx.tenantId],
        );
        const held = await tx.query(
          'select 1 from tenant.schedule_calendly where tenant_id = $1::uuid',
          [tx.tenantId],
        );
        if (held.length > 0) throw new ScheduleCalendlyConnectedError();
        // A tenant without a settings row has nothing to lock: the primary key settles the race.
        const inserted = await tx.query(
          `insert into tenant.schedule_calendly
             (tenant_id, connection_id, route_key, subscription_uri, signing_box)
           values ($1::uuid, $2::uuid, $3, $4, $5::jsonb)
           on conflict (tenant_id) do nothing
           returning tenant_id`,
          [tx.tenantId, connectionId, routeKey, uri, JSON.stringify(signingBox)],
        );
        if (inserted.length === 0) throw new ScheduleCalendlyConnectedError();
      },
      audit: () => ({ connectionId }),
      events: () => [{ topic: 'schedule.calendly.connect', payload: { connectionId } }],
    });
  } catch (error) {
    if (subscriptionUri !== null) {
      try {
        const gone = await deleteSubscription(
          db,
          actor,
          connectionId,
          subscriptionUri,
          features,
          true,
        );
        if (!gone.ok && gone.code !== 'http_404') {
          console.error(`schedule: calendly subscription_delete_failed code=${gone.code}`);
        }
      } catch (deleteError) {
        console.error(`schedule: calendly subscription_delete_failed ${scrubError(deleteError)}`);
      }
    }
    await releaseRouteQuietly(tenantId, routeKey);
    throw error;
  }
  return { connectionId };
}

/** The answer of a disconnect. */
export interface CalendlyDisconnected {
  /** False when the tenant had no link: nothing changed. */
  disconnected: boolean;
  /** Whether Calendly's subscription is known to be gone (deleted, or a `404`). */
  subscriptionDeleted: boolean;
}

/**
 * Disconnects the tenant's Calendly account: `webhook_delete` (a `404` is fine), the route
 * released, the `tenant.schedule_calendly` row deleted (audit `schedule.calendly.disconnect`).
 * A transient failure of the delete (`timeout`, a `5xx`, a `429`) is thrown as
 * `ScheduleCalendlyCallError` and changes nothing, so the same call again finishes the work. Any
 * other failure (the token revoked, the connection gone or disabled) cannot be fixed by trying
 * again: the link is removed anyway, and the subscription's deliveries reach a released route,
 * which refuses them. The delete is the clean-up of a subscription the platform made, so it is
 * sent with the connector's own feature key, even when the tenant's was switched off since.
 */
export async function disconnectCalendly(
  db: TenantDb,
  actor: Actor,
): Promise<CalendlyDisconnected> {
  const row = await readCalendly(db);
  if (row === null) return { disconnected: false, subscriptionDeleted: false };

  let subscriptionDeleted = row.subscriptionUri === null;
  if (row.subscriptionUri !== null) {
    const res = await deleteSubscription(db, actor, row.connectionId, row.subscriptionUri, [
      calendly.feature,
    ]);
    if (res.ok || res.code === 'http_404') subscriptionDeleted = true;
    else if (res.transient) throw new ScheduleCalendlyCallError('webhook_delete', res.code, true);
  }

  await platformApi().schedule_route_release(db.tenantId, CALENDLY_ROUTE_KIND, row.routeKey);

  await commitChange(db, {
    actor,
    action: 'schedule.calendly.disconnect',
    object: { kind: 'schedule_calendly', id: row.connectionId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await calendlyHooks.beforeWrite?.('disconnect');
      // Only the link that was read: a link made again meanwhile stays.
      await tx.query(
        'delete from tenant.schedule_calendly where tenant_id = $1::uuid and route_key = $2',
        [tx.tenantId, row.routeKey],
      );
    },
    audit: () => ({ connectionId: row.connectionId, subscriptionDeleted }),
    events: () => [
      { topic: 'schedule.calendly.disconnect', payload: { connectionId: row.connectionId } },
    ],
  });
  return { disconnected: true, subscriptionDeleted };
}
