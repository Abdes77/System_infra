// The shapes of the portal API's request path (docs/design/part-20.md 4.2): what its stages keep on
// the Hono context (`PortalEnv`) and the context every portal procedure handler receives
// (`PortalContext`). `config`, `schema`, `policy`, `store` and `configVersion` are filled by
// `withPortalAccess` for a signed-in portal user and by `withLinkAccess` for a public link. Types
// only: nothing here loads the sign-in library or the member procedures.
import type { ResolvedConfig } from '@erp/config';
import type { Actor, BillingStageName, TenantDb } from '@erp/db';
import type { AccessPolicy, RecordStore, SchemaView } from '@erp/records';
import type { AppEnv, TenantInfo, TenantState } from '../middleware/context.ts';
import type { UsageCounters } from '../usage.ts';
import type { PortalSettings } from './state.ts';

/** The signed-in portal user: the columns `readPortalSession` reads, its session id and expiry. */
export interface PortalUserInfo {
  /** The portal user's id (`portal_users.id`). */
  id: string;
  name: string;
  email: string;
  status: 'invited' | 'active' | 'disabled';
  /** The record the portal user stands for (both or neither). */
  recordTypeId: string | null;
  recordId: string | null;
  roleIds: string[];
  version: number;
  /** The session row's id (`portal_sessions.id`). */
  sessionId: string;
  /** When the session ends (UTC). */
  expiresAt: Date;
}

/** The public link a request came with: the columns `readPortalLink` reads, never its token. */
export interface PortalLinkInfo {
  /** The link's id (`portal_links.id`). */
  id: string;
  /** When the link ends (UTC). */
  expiresAt: Date;
  /** The one record it shows. */
  typeId: string;
  recordId: string;
  /** The portal role it is viewed with. */
  roleId: string;
  /** The page it opens, and the page's `id` parameter that takes the record. */
  pageId: string;
  paramName: string;
}

/** Who acts: a portal user or a link. */
export interface PortalSubject {
  kind: 'user' | 'link';
  id: string;
}

/** The context of a portal procedure handler. */
export interface PortalContext {
  requestId: string;
  /** The hostname the request came on. */
  host: string;
  tenant: TenantInfo;
  runtime: TenantState;
  /** The feature keys that are on for the tenant. */
  features: readonly string[];
  limits: Readonly<Record<string, number>>;
  db: TenantDb;
  /** The signed-in portal user; null for a link request, whatever cookie it carries. */
  portalUser: PortalUserInfo | null;
  /** The link of a link request; null for everyone else. */
  link: PortalLinkInfo | null;
  subject: PortalSubject | null;
  actor: Actor;
  /** This and the next three: null without a portal user or a link. */
  config: ResolvedConfig | null;
  schema: SchemaView | null;
  policy: AccessPolicy | null;
  store: RecordStore | null;
  /** The published version the access was built from; 0 without an access or without a version. */
  configVersion: number;
  /** The usage counters of the request; a handler adds its metrics. */
  usage: UsageCounters | undefined;
}

/** The variables of the portal app's Hono context: the member app's plus what the gate read. */
export interface PortalEnv extends AppEnv {
  Variables: AppEnv['Variables'] & {
    /** The tenant's state (`tenant_runtime` and its non-payment stage). */
    runtime: TenantState;
    /** The tenant's `portal_settings` row, enabled. */
    portalSettings: PortalSettings;
    /** The non-payment stage of the tenant. */
    stage: BillingStageName;
  };
}
