// A widget channel's own parts (docs/design/part-36.md 4.3; autobuild/SPEC.md QINB.30): its
// settings (`allowedOrigins`, `greeting`), its public key (random, prefixed: the channel's
// `external_id` and its route of kind `widget` in `platform.inbox_routes`, claimed by the channel
// store like every channel's) and its signing secret, sealed in the channel's own secret box
// (`sealChannelSecrets`), never a platform-wide variable. `rotateWidgetKey` gives the channel a new
// signing secret and revokes every session of the channel in the same `commitChange`, so every
// token issued before stops working at once (TINB2S10's `inbox.widget.rotateKey` calls it).
//
// `generateWidgetKey` and `isWidgetKey` are ported from the owner's repository
// (`packages/channels/widget/src/server/connection.ts`, see THIRD_PARTY.md); the source's storage
// of the connection (`ensureWidgetConnection`, `setWidgetEnabled`, the embed info) is not: the
// channel store and the route claim serve it (docs/DECISIONS.md, TINB2S09).
import { randomBytes } from 'node:crypto';
import { type Actor, commitChange, type TenantDb, ValidationError } from '@erp/db';
import { z } from 'zod';
import { SecretsUnavailableError } from '../../connectors/secret-box.ts';
import { sealChannelSecrets } from '../channels/secrets.ts';
import { ChannelConflictError, ChannelNotFoundError } from '../channels/store.ts';
import { inboxText } from '../text.ts';
import { MAX_ALLOWED_ORIGINS, normalizeOrigin, type OriginOptions } from './origins.ts';
import { WIDGET_SECRET_MIN_LENGTH } from './token.ts';

/** The route kind of a widget channel's public key. */
export const WIDGET_ROUTE_KIND = 'widget';
/** A public key: `wpk_` and 24 letters and digits (about 143 bits). */
export const WIDGET_KEY_PATTERN = /^wpk_[A-Za-z0-9]{24}$/;
/** The name of the signing secret in the channel's secret box. */
export const WIDGET_SECRET_NAME = 'signingSecret';
/** The longest greeting. */
export const WIDGET_GREETING_MAX = 500;
/** The audit action and event topic of a key rotation. */
export const WIDGET_ROTATE_ACTION = 'inbox.widget.rotateKey';

const KEY_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** A fresh public key: `wpk_` and 24 random letters and digits. */
export function generateWidgetKey(): string {
  for (;;) {
    const bytes = randomBytes(48);
    let key = '';
    for (const byte of bytes) {
      // 248 = 62 × 4: drop the bytes that would bias the alphabet.
      if (byte >= 248) continue;
      key += KEY_ALPHABET[byte % 62];
      if (key.length === 24) return `wpk_${key}`;
    }
  }
}

/** Whether `value` has the form of a public key. */
export function isWidgetKey(value: unknown): value is string {
  return typeof value === 'string' && WIDGET_KEY_PATTERN.test(value);
}

/** A fresh signing secret: 32 random bytes, base64url (43 characters). */
export function newWidgetSigningSecret(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * The signing secret held in a widget channel's opened secrets: the value named
 * `WIDGET_SECRET_NAME`, when it is text of at least `WIDGET_SECRET_MIN_LENGTH` characters;
 * otherwise null (the channel can neither issue nor prove a token).
 */
export function widgetSigningSecret(credentials: unknown): string | null {
  if (typeof credentials !== 'object' || credentials === null) return null;
  const secret = (credentials as Record<string, unknown>)[WIDGET_SECRET_NAME];
  return typeof secret === 'string' && secret.length >= WIDGET_SECRET_MIN_LENGTH ? secret : null;
}

/**
 * The settings of a widget channel as an administrator gives them (TINB2S10): the allowed
 * origins (exact `https://` origins, `http://` only under `APP_ENV=test`, at most
 * `MAX_ALLOWED_ORIGINS`, each once; stored normalized) and an optional greeting.
 */
export function widgetSettingsSchema(options: OriginOptions = {}) {
  return z
    .object({
      allowedOrigins: z
        .array(z.string())
        .max(MAX_ALLOWED_ORIGINS)
        .transform((origins, ctx) => {
          const out: string[] = [];
          origins.forEach((origin, index) => {
            const normalized = normalizeOrigin(origin, options);
            if (normalized === null) {
              ctx.addIssue({ code: 'custom', path: [index], message: 'invalid_origin' });
            } else if (!out.includes(normalized)) {
              out.push(normalized);
            }
          });
          return out;
        }),
      greeting: z.string().trim().min(1).max(WIDGET_GREETING_MAX).optional(),
    })
    .strict();
}

export interface WidgetChannelSettings {
  allowedOrigins: string[];
  greeting?: string;
}

/**
 * The settings of a stored widget channel, read leniently: the origins that are valid now (a
 * stored `http://` origin counts only under `APP_ENV=test`), at most `MAX_ALLOWED_ORIGINS`, and
 * the greeting when it is text. Never throws.
 */
export function readWidgetSettings(
  stored: unknown,
  options: OriginOptions = {},
): WidgetChannelSettings {
  const value =
    typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const origins = Array.isArray(value.allowedOrigins) ? value.allowedOrigins : [];
  const allowedOrigins: string[] = [];
  for (const origin of origins.slice(0, MAX_ALLOWED_ORIGINS)) {
    const normalized = typeof origin === 'string' ? normalizeOrigin(origin, options) : null;
    if (normalized !== null && !allowedOrigins.includes(normalized))
      allowedOrigins.push(normalized);
  }
  const greeting =
    typeof value.greeting === 'string' && value.greeting.trim().length > 0
      ? value.greeting.trim().slice(0, WIDGET_GREETING_MAX)
      : undefined;
  return greeting === undefined ? { allowedOrigins } : { allowedOrigins, greeting };
}

/** The greeting the widget shows first: the channel's own, else the catalog's. */
export function widgetGreeting(settings: WidgetChannelSettings): string {
  return settings.greeting ?? inboxText('widget.greeting');
}

export interface RotatedWidgetKey {
  channelId: string;
  /** The sessions revoked by the rotation. */
  revokedSessions: number;
}

/**
 * Gives the widget channel `channelId` of `db`'s tenant a new signing secret, sealed in its box
 * for the row as it is stored, and revokes every live session of the channel (`revoked_at =
 * now()`), in one `commitChange`. The public key stays: the website's snippet keeps working, and
 * every visitor starts a new session. Throws `ChannelNotFoundError` when the tenant has no widget
 * channel with the id, and `ValidationError` (`secrets_unavailable`) when the secret keys are
 * missing. The caller has checked the member's right (TINB2S10). With `expectedVersion`, a
 * channel at another version throws `ChannelConflictError`, checked under the row's lock.
 */
export async function rotateWidgetKey(
  db: TenantDb,
  actor: Actor,
  channelId: string,
  options: { expectedVersion?: number } = {},
): Promise<RotatedWidgetKey> {
  const secret = newWidgetSigningSecret();
  return commitChange(db, {
    actor,
    action: WIDGET_ROTATE_ACTION,
    object: { kind: 'inbox_channel', id: channelId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<{
        id: string;
        kind: string;
        external_id: string;
        settings: unknown;
        version: number;
      }>(
        `select id::text, kind, external_id, settings, version from tenant.inbox_channels
          where tenant_id = $1::uuid and id::text = $2 for update`,
        [tx.tenantId, channelId],
      );
      if (row?.kind !== 'widget') throw new ChannelNotFoundError();
      if (
        options.expectedVersion !== undefined &&
        Number(row.version) !== options.expectedVersion
      ) {
        throw new ChannelConflictError();
      }
      let box: unknown;
      try {
        box = sealChannelSecrets(
          tx.tenantId,
          { id: row.id, kind: 'widget', externalId: row.external_id, settings: row.settings ?? {} },
          { [WIDGET_SECRET_NAME]: secret },
        );
      } catch (error) {
        if (error instanceof SecretsUnavailableError) {
          throw new ValidationError([{ path: 'secrets', code: 'secrets_unavailable' }]);
        }
        throw error;
      }
      await tx.query(
        `update tenant.inbox_channels
            set secret_box = $3::jsonb, secret_names = $4::text[], version = version + 1,
                updated_at = now(), updated_by = $5::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, row.id, JSON.stringify(box), [WIDGET_SECRET_NAME], actor.userId],
      );
      const revoked = await tx.query<{ id: string }>(
        `update tenant.inbox_widget_sessions set revoked_at = now()
          where tenant_id = $1::uuid and channel_id = $2::uuid and revoked_at is null
          returning id`,
        [tx.tenantId, row.id],
      );
      return { channelId: row.id, revokedSessions: revoked.length };
    },
    audit: (result) => ({ revokedSessions: result.revokedSessions }),
    events: (result) => [{ topic: WIDGET_ROTATE_ACTION, payload: { channelId: result.channelId } }],
  });
}
