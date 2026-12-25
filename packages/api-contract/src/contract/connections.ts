// `connections`: a tenant's connections to outside systems (docs/design/part-08.md 2.12 to 2.17
// and 4.2). A tenant administrator lists the connector types, adds, changes, tests and removes
// connections and reads their recent calls. Secrets are write-only: no procedure returns a
// value, `list` only says which names are set. Needs the feature `connectors.core` and the
// grant `config.edit.workflows` (design 2.16: the grant that edits workflows; `customize`
// implies it), so who may make the platform call outside sits in one grant.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { jsonObjectSchema } from '../schemas/config.ts';

const manage = {
  feature: 'connectors.core',
  scope: 'tenant',
  grant: 'config.edit.workflows',
} as const;

/** A setting of a connector or an input of an operation; labels are catalog keys (`connectors`). */
export const connectorFieldSchema = z.object({
  name: z.string(),
  type: z.enum(['text', 'url', 'number', 'boolean', 'choice', 'json']),
  labelKey: z.string(),
  required: z.boolean().optional(),
  /** Required only when another field of the same form holds this value. */
  requiredWhen: z.object({ field: z.string(), equals: z.string() }).optional(),
  options: z.array(z.string()).optional(),
  max: z.number().optional(),
  /** An anchored regular-expression source the text must match. */
  pattern: z.string().optional(),
});

export const connectorOutputFieldSchema = z.object({
  name: z.string(),
  type: z.enum(['text', 'number', 'boolean', 'date']),
  labelKey: z.string(),
});

export const connectorTypeSchema = z.object({
  key: z.string(),
  /** Catalog key of the connector's name. */
  nameKey: z.string(),
  /** Whether the connector's own feature key is on for the tenant. */
  enabled: z.boolean(),
  hosts: z.union([
    z.object({ fixed: z.array(z.string()) }),
    z.object({ fromSetting: z.literal('baseUrl') }),
  ]),
  settings: z.array(connectorFieldSchema),
  secrets: z.array(z.object({ name: z.string(), labelKey: z.string() })),
  operations: z.array(
    z.object({
      key: z.string(),
      labelKey: z.string(),
      input: z.array(connectorFieldSchema),
      /** 'declared': a workflow step declares the outputs it reads (JSON pointers). */
      output: z.union([z.array(connectorOutputFieldSchema), z.literal('declared')]),
    }),
  ),
});

export const connectionStatusSchema = z.enum(['active', 'disabled']);

export const connectionSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  connector: z.string(),
  host: z.string(),
  status: connectionStatusSchema,
  version: z.number().int(),
  /** Every secret name of the connector and whether it has a value; never the value. */
  secrets: z.array(z.object({ name: z.string(), set: z.boolean() })),
  lastTest: z.object({ at: z.string(), ok: z.boolean(), code: z.string().nullable() }).nullable(),
  updatedAt: z.string(),
});

export const connectorCallSchema = z.object({
  id: z.string(),
  at: z.string(),
  source: z.string(),
  method: z.string(),
  /** The path with its secret placeholders as written; never the query. */
  path: z.string(),
  status: z.number().int().nullable(),
  code: z.string().nullable(),
  ms: z.number().int(),
});

const idInput = z.object({ id: z.string() });

/** The OAuth procedures: the feature `connectors.oauth` (off), the same grant. */
const oauthManage = {
  feature: 'connectors.oauth',
  scope: 'tenant',
  grant: 'config.edit.workflows',
} as const;

const connectionIdInput = z.object({ connectionId: z.string() });

/** What may be shown of a connection's OAuth sign-in; never a token. */
export const connectionOAuthStatusSchema = z.object({
  /** Whether the connection's connector signs in with OAuth 2. */
  oauth: z.boolean(),
  flow: z.enum(['code', 'client_credentials']).nullable(),
  /** A sign-in stored a token and the connection's box holds the access token. */
  connected: z.boolean(),
  expiresAt: z.string().nullable(),
  scopes: z.array(z.string()),
  connectedAt: z.string().nullable(),
  refreshedAt: z.string().nullable(),
  refreshFailedAt: z.string().nullable(),
  refreshFailedCode: z.string().nullable(),
  /** The vendor could not be reached for a day in a row, since then; it is still asked. */
  unreachableSince: z.string().nullable(),
});

export const connections = {
  /** The registered connector types; labels are catalog keys of the namespace `connectors`. */
  types: procedure({ ...manage, effect: 'read' }).output(
    z.object({ types: z.array(connectorTypeSchema) }),
  ),
  list: procedure({ ...manage, effect: 'read' }).output(
    z.object({ items: z.array(connectionSchema) }),
  ),
  /**
   * Adds a connection with the id the client made (`newId()`); a repeated id answers `CONFLICT`.
   * `VALIDATION` codes: `unknown_connector`, `connector_off`, `key_taken`, `invalid_setting`,
   * `host` (the gate's code in `message`), `unknown_secret`, `secret_too_long`,
   * `secret_invalid`, `secrets_unavailable`.
   */
  create: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: z.string(),
        key: z.string(),
        name: z.string(),
        connector: z.string(),
        settings: jsonObjectSchema,
        secrets: z.record(z.string(), z.string()).optional(),
      }),
    )
    .output(z.object({ id: z.string(), version: z.number().int() })),
  /**
   * Changes a connection at `expectedVersion` (`CONFLICT` when stale). `settings` replaces the
   * settings; each secret is set (text), cleared (`null`) or kept (absent). When the host,
   * `auth` or `authHeader` changes, every set secret must be given again or cleared
   * (`secrets_required`).
   */
  update: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: z.string(),
        expectedVersion: z.number().int(),
        name: z.string().optional(),
        settings: jsonObjectSchema.optional(),
        secrets: z.record(z.string(), z.string().nullable()).optional(),
        status: connectionStatusSchema.optional(),
      }),
    )
    .output(z.object({ version: z.number().int() })),
  /** Deletes the connection; its call records stay. */
  remove: procedure({ ...manage, effect: 'change' })
    .input(idInput)
    .output(z.object({ ok: z.literal(true) })),
  /**
   * Runs the connector's test call and records its result; more than 10 tests of one
   * connection in an hour answer `VALIDATION` `rate_limited`.
   */
  test: procedure({ ...manage, effect: 'change' })
    .input(idInput)
    .output(
      z.object({
        ok: z.boolean(),
        status: z.number().int().optional(),
        code: z.string().optional(),
        ms: z.number().int(),
      }),
    ),
  /** The calls of a connection, newest first; `cursor` is the `nextCursor` of the page before. */
  calls: procedure({ ...manage, effect: 'read' })
    .input(
      z.object({
        id: z.string(),
        cursor: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    )
    .output(z.object({ items: z.array(connectorCallSchema), nextCursor: z.string().nullable() })),
  /** OAuth 2 sign-in of a connection (autobuild/SPEC.md Q37.62, Q37.65). */
  oauth: {
    /**
     * Starts the authorization code flow: answers the vendor's URL the browser opens (PKCE S256,
     * a one-time state). `NOT_FOUND` for no connection of the tenant. `VALIDATION` codes at
     * `connectionId`: `oauth_off`, `oauth_flow`, `connector_off`, `connection_disabled`,
     * `oauth_not_configured`, `secrets_unavailable`, `oauth_state_limit`.
     */
    start: procedure({ ...oauthManage, effect: 'change' })
      .input(connectionIdInput)
      .output(z.object({ url: z.string() })),
    /** The connection's OAuth state: connected, expiry, scopes, the last refresh failure. */
    status: procedure({ ...oauthManage, effect: 'read' })
      .input(connectionIdInput)
      .output(connectionOAuthStatusSchema),
  },
};
