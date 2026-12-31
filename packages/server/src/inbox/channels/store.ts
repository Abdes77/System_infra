// The channels of a tenant's inbox (docs/design/part-36.md D4, D8 and 5; autobuild/SPEC.md QINB.13
// and QINB.15): rows of `tenant.inbox_channels`, read through the tenant read transaction and
// changed only through `commitChange`, and the route of each channel's account in
// `platform.inbox_routes` (claimed through `platform_api.inbox_route_claim`, released through
// `_release`).
//
// The route and the row: `createChannel` claims the route **before** the row is written, so no
// two tenants ever hold one account (the claim is the platform's primary key on kind and account),
// and releases it when the write fails; `removeChannel` releases it after the row is gone, and
// only while the route still names that channel. A failed release leaves a route without its row,
// which the webhook answers `401` and the daily reconcile (TINBS12) releases.
//
// A mailbox is proven before its address is held (TINB2S16; autobuild/SPEC.md QINB.36): an email
// channel is written `unverified` and claims **no** route; a verification message with a token of
// 128 random bits in its subject goes to the claimed address (only the token's SHA-256 is stored,
// valid 24 hours), and the channel's own poll claims the route and sets it `active` when it finds
// the message in the mailbox (`proveMailbox` of `../email/poll.ts`). The message is platform mail
// (`sendEmail` with `platform: true`), sent after the row's commit with no transaction open, to an
// address the tenant's suppression list does not hold, and within three daily limits counted
// before it is sent: per channel, per address across every tenant (keyed by the address's
// SHA-256) and per tenant. Nothing an administrator does activates an `unverified` channel, and a
// verified mailbox whose IMAP host or user changes needs a new proof. A test channel needs none:
// its account id is a free label and its webhook needs the channel's own secret.
//
// The Meta kinds (TINB2S10; autobuild/SPEC.md QINB.32 and QINB.36): a WhatsApp, Messenger or
// Instagram channel names a connection of the caller's tenant (`connection_id`, read through the
// tenant read transaction: another tenant's connection is not found), of the kind's connector
// (`whatsapp_cloud`, or `meta_messaging`) and active; the account ids live only in the
// connection's settings and the channel's `external_id` must be the connection's `phoneNumberId`,
// `pageId` or `instagramAccountId` (`inbox_connection_invalid` otherwise). Before any route is
// claimed the account is proven with that connection's own token (the proof of control of the
// owner's `channels/whatsapp/src/server/connections.ts`, see THIRD_PARTY.md): the connector's
// `account_check` through `callConnector` (source `inbox`, no transaction open) must list the
// number among the business account's numbers, answer the Page itself for its token, or name the
// Instagram account as that Page's business account (`inbox_account_unproven` otherwise). A Page
// and its Instagram account stay with one workspace (`inbox_route_taken` when another holds the
// other half). A new WhatsApp channel also claims the route `whatsapp_account` of its business
// account (held by this tenant already is fine) and queues `inbox.whatsapp.templates.sync`. A
// widget channel's public key (its `external_id`) and its signing secret are made here, never
// taken from the input.
//
// Secrets are write-only: the values are held only between the input and `sealChannelSecrets`;
// rows, answers, audit rows, events and errors carry the secret names alone. A box is sealed for
// the row as it is stored (`channelBoxOwner`: id, kind, account and settings), so a change of the
// settings opens the box with the old owner and seals it again for the new one, and a changed
// mail server host needs its password again: a kept password never follows a mailbox to another
// server.
import { createHash, randomBytes } from 'node:crypto';
import type { JsonObject } from '@erp/config';
import {
  type Actor,
  authDb,
  commitChange,
  type Json,
  OUTBOX_SOURCE,
  PlatformApiError,
  platformApi,
  resolveTenant,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type CheckSettings, checkSocketHost, EgressError, normalizePattern } from '@erp/egress';
import { jobEvent } from '@erp/jobs';
import { z } from 'zod';
import { EmailSendError, sendEmail } from '../../adapters/email.ts';
import { MailSocketError } from '../../adapters/mail-socket.ts';
import { scrubError } from '../../adapters/scrub.ts';
import { countRequest } from '../../auth/rate-limit.ts';
import { callConnector } from '../../connectors/call.ts';
import { SecretsUnavailableError } from '../../connectors/secret-box.ts';
import { readConnection } from '../../connectors/store.ts';
import { checkEmailSuppression } from '../../email/log.ts';
import { readBinding } from '../binding.ts';
import {
  type EmailChannelSettings,
  emailChannelSettingsSchema,
  IMAP_SETTINGS_PORTS,
  SMTP_SETTINGS_PORTS,
} from '../email/config.ts';
import { checkChannelMail, EMAIL_SECRET_NAMES, EmailChannelSecrets } from '../email/mailbox.ts';
import {
  hasValidToken,
  POLL_BATCH,
  POLL_BUDGET_MS,
  proveMailbox,
  VERIFY_TTL_MS,
  verifyTokenHash,
} from '../email/poll.ts';
import { MAX_CHANNELS_PER_TENANT } from '../limits.ts';
import { MetaMessagingConnectionSettings } from '../messenger/credentials.ts';
import { settleAccountRoutes, WHATSAPP_ACCOUNT_ROUTE } from '../routes.ts';
import { inboxText } from '../text.ts';
import { WhatsAppConnectionSettings } from '../whatsapp/credentials.ts';
import { INBOX_WA_TEMPLATES_SYNC_JOB } from '../whatsapp/templates.ts';
import {
  generateWidgetKey,
  newWidgetSigningSecret,
  WIDGET_SECRET_NAME,
  widgetSettingsSchema,
} from '../widget/connection.ts';
import type { ChannelKind } from './contract.ts';
import { openChannelSecrets, sealChannelSecrets } from './secrets.ts';
import { testChannelSecret } from './test/adapter.ts';
import { TEST_CHANNEL_SECRET_NAME, TEST_SECRET_MIN_LENGTH } from './test/webhook.ts';

/** The kinds an administrator adds, each with its own feature key. */
export const CHANNEL_KIND_FEATURES = {
  email: 'inbox.email',
  test: 'inbox.test',
  whatsapp: 'inbox.whatsapp',
  messenger: 'inbox.meta',
  instagram: 'inbox.meta',
  widget: 'inbox.widget',
} as const satisfies Record<ChannelKind, string>;
export type ManagedKind = keyof typeof CHANNEL_KIND_FEATURES;
const isManaged = (kind: string): kind is ManagedKind => Object.hasOwn(CHANNEL_KIND_FEATURES, kind);

/** The kinds that send through a Meta connection, and the connector each needs. */
export const META_KIND_CONNECTORS = {
  whatsapp: 'whatsapp_cloud',
  messenger: 'meta_messaging',
  instagram: 'meta_messaging',
} as const;
export type MetaKind = keyof typeof META_KIND_CONNECTORS;
const isMetaKind = (kind: string): kind is MetaKind => Object.hasOwn(META_KIND_CONNECTORS, kind);

/**
 * The secret names an administrator may give, per kind. A Meta channel has none (the token is its
 * connection's), and a widget channel none either: its signing secret is made by the server.
 */
export const CHANNEL_SECRET_NAMES: Record<ManagedKind, readonly string[]> = {
  email: EMAIL_SECRET_NAMES,
  test: [TEST_CHANNEL_SECRET_NAME],
  whatsapp: [],
  messenger: [],
  instagram: [],
  widget: [],
};

/** At most this many template syncs of one WhatsApp channel asked for in an hour. */
export const MAX_TEMPLATE_SYNCS_PER_HOUR = 10;
/** The audit action of an asked-for template sync. */
export const TEMPLATES_SYNC_ACTION = 'inbox.whatsapp.templates.sync';

/** At most this many tests of one channel in an hour (QINB.15). */
export const MAX_CHANNEL_TESTS_PER_HOUR = 10;
/** The audit action and event topic of a channel test; the hourly limit counts its events. */
export const CHANNEL_TEST_ACTION = 'inbox.channels.test';

const MAX_SECRET_LENGTH = 1024;
const MAX_TEST_ACCOUNT_LENGTH = 200;
const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 320;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** No channel of this tenant has the id: `NOT_FOUND`. */
export class ChannelNotFoundError extends Error {
  constructor() {
    super('inbox channel not found');
    this.name = 'ChannelNotFoundError';
  }
}

/** A stale `expectedVersion`: `CONFLICT`. */
export class ChannelConflictError extends Error {
  readonly reason = 'version';
  constructor() {
    super('inbox channel conflict: version');
    this.name = 'ChannelConflictError';
  }
}

/**
 * Test seam: called inside the change, just before the row is written (`create`, `update`) or
 * deleted (`remove`). A test that throws here proves the route is released when the write fails.
 */
export const channelStoreHooks: {
  beforeWrite: ((action: 'create' | 'update' | 'remove', channelId: string) => unknown) | null;
} = { beforeWrite: null };

/** The verification messages one channel may be sent a day (TINB2S16). */
export const VERIFY_SENDS_PER_CHANNEL = 5;
/** The verification messages one address may be sent a day, across every tenant. */
export const VERIFY_SENDS_PER_ADDRESS = 5;
/** The verification messages one tenant may send a day. */
export const VERIFY_SENDS_PER_TENANT = 20;
const VERIFY_WINDOW_SECONDS = 86_400;

/** The channel's `ai_mode` (migration 3620). */
export const CHANNEL_AI_MODES = ['off', 'draft', 'auto'] as const;
export type ChannelAiMode = (typeof CHANNEL_AI_MODES)[number];

/** One row of `tenant.inbox_channels`, its columns in camelCase. */
export interface ChannelRow {
  id: string;
  kind: ChannelKind;
  name: string;
  status: 'active' | 'paused' | 'error' | 'disabled' | 'unverified';
  externalId: string;
  /** The connection a Meta channel sends through (`tenant.integration_connections`). */
  connectionId: string | null;
  settings: JsonObject;
  secretBox: unknown;
  secretNames: string[];
  lastOkAt: Date | null;
  lastErrorCode: string | null;
  /** What the AI does on the channel (TINB3): nothing, a draft a member approves, or a reply. */
  aiMode: ChannelAiMode;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  /** The poll's position in the mailbox (the proof keeps its search position here too). */
  cursor: unknown;
  /** The SHA-256 of the mailbox proof's token; never answered. */
  verifyHash: string | null;
  verifySentAt: Date | null;
  verifyExpiresAt: Date | null;
}

/** What the procedures answer of a channel: the secret names, never a value or the box. */
export interface ChannelSummary {
  id: string;
  kind: ChannelKind;
  name: string;
  status: ChannelRow['status'];
  externalId: string;
  connectionId: string | null;
  settings: JsonObject;
  secretNames: string[];
  lastOkAt: string | null;
  lastErrorCode: string | null;
  aiMode: ChannelAiMode;
  version: number;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS = `id::text, kind, name, status, external_id, connection_id::text, settings,
  secret_box, secret_names,
  last_ok_at, last_error_code, ai_mode, version, created_at, updated_at, cursor, verify_hash,
  verify_sent_at, verify_expires_at`;

type ChannelSqlRow = {
  id: string;
  kind: ChannelKind;
  name: string;
  status: ChannelRow['status'];
  external_id: string;
  connection_id: string | null;
  settings: JsonObject | null;
  secret_box: unknown;
  secret_names: string[] | null;
  last_ok_at: Date | null;
  last_error_code: string | null;
  ai_mode: ChannelAiMode;
  version: number;
  created_at: Date;
  updated_at: Date;
  cursor: unknown;
  verify_hash: string | null;
  verify_sent_at: Date | null;
  verify_expires_at: Date | null;
};

function toRow(r: ChannelSqlRow): ChannelRow {
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    status: r.status,
    externalId: r.external_id,
    connectionId: r.connection_id,
    settings: r.settings ?? {},
    secretBox: r.secret_box ?? null,
    secretNames: [...(r.secret_names ?? [])].sort(),
    lastOkAt: r.last_ok_at,
    lastErrorCode: r.last_error_code,
    aiMode: r.ai_mode,
    version: Number(r.version),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    cursor: r.cursor ?? {},
    verifyHash: r.verify_hash,
    verifySentAt: r.verify_sent_at,
    verifyExpiresAt: r.verify_expires_at,
  };
}

/** The answer form of a row. */
export function channelSummary(row: ChannelRow): ChannelSummary {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    status: row.status,
    externalId: row.externalId,
    connectionId: row.connectionId,
    settings: row.settings,
    secretNames: [...row.secretNames],
    lastOkAt: row.lastOkAt?.toISOString() ?? null,
    lastErrorCode: row.lastErrorCode,
    aiMode: row.aiMode,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The tenant's channel with the id, or null (also for a text that is no id). */
export async function readChannel(db: TenantDb, id: string): Promise<ChannelRow | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.read((tx) =>
    tx.query<ChannelSqlRow>(
      `select ${COLUMNS} from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id.toLowerCase()],
    ),
  );
  return row ? toRow(row) : null;
}

/** The tenant's channels by kind and name. */
export async function listChannels(db: TenantDb): Promise<ChannelSummary[]> {
  const rows = await db.read((tx) =>
    tx.query<ChannelSqlRow>(
      `select ${COLUMNS} from tenant.inbox_channels where tenant_id = $1::uuid
        order by kind, name, id`,
      [tx.tenantId],
    ),
  );
  return rows.map(toRow).map(channelSummary);
}

// ---------- checks of the input ----------

const refuse = (issues: ValidationIssue[]): never => {
  throw new ValidationError(issues);
};

function hasControl(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function nameIssues(name: string | undefined): ValidationIssue[] {
  if (name === undefined) return [];
  const trimmed = name.trim();
  return trimmed.length === 0 || [...trimmed].length > MAX_NAME_LENGTH || hasControl(trimmed)
    ? [{ path: 'name', code: 'invalid_name' }]
    : [];
}

const emailAddress = z.email().max(MAX_EMAIL_LENGTH);

/** A Graph id: digits only (the account ids of Meta). */
const GRAPH_ID = /^\d{1,30}$/;

/**
 * The account id as stored: a mailbox address in lower case, a Graph id of a Meta kind, a test
 * account as given. A widget's key is never given (`widgetKeyIssues`).
 */
function externalIdOf(kind: ManagedKind, given: string): string | null {
  if (kind === 'email') {
    const address = given.trim().toLowerCase();
    return emailAddress.safeParse(address).success ? address : null;
  }
  if (isMetaKind(kind)) return GRAPH_ID.test(given) ? given : null;
  if (kind === 'widget') return null;
  const ok =
    given.length > 0 &&
    given.length <= MAX_TEST_ACCOUNT_LENGTH &&
    !hasControl(given) &&
    given.trim() === given;
  return ok ? given : null;
}

/** The settings as stored (parsed, normalized), or the issues. */
function settingsOf(
  kind: ManagedKind,
  given: Record<string, unknown> | undefined,
): { settings: JsonObject; issues: ValidationIssue[] } {
  if (kind === 'test' || isMetaKind(kind)) {
    // A Meta channel's account ids are its connection's: its own settings repeat none.
    const empty = given === undefined || Object.keys(given).length === 0;
    return {
      settings: {},
      issues: empty ? [] : [{ path: 'settings', code: 'invalid_setting' }],
    };
  }
  const parsed = (
    kind === 'widget' ? widgetSettingsSchema() : emailChannelSettingsSchema
  ).safeParse(given ?? (kind === 'widget' ? { allowedOrigins: [] } : {}));
  if (!parsed.success) {
    return {
      settings: {},
      issues: parsed.error.issues.map((issue) => ({
        path: ['settings', ...issue.path.map(String)].join('.'),
        code: 'invalid_setting',
      })),
    };
  }
  return { settings: parsed.data as JsonObject, issues: [] };
}

function secretIssues(
  kind: ManagedKind,
  secrets: Record<string, string>,
  required: boolean,
): ValidationIssue[] {
  const names = CHANNEL_SECRET_NAMES[kind];
  const issues: ValidationIssue[] = [];
  for (const [name, value] of Object.entries(secrets)) {
    if (!names.includes(name)) {
      issues.push({ path: `secrets.${name}`, code: 'unknown_secret' });
      continue;
    }
    const min = kind === 'test' ? TEST_SECRET_MIN_LENGTH : 1;
    if (typeof value !== 'string' || value.length < min || value.length > MAX_SECRET_LENGTH) {
      issues.push({ path: `secrets.${name}`, code: 'secret_invalid' });
    }
  }
  if (required) {
    for (const name of names) {
      if (!Object.hasOwn(secrets, name)) {
        issues.push({ path: `secrets.${name}`, code: 'secret_required' });
      }
    }
  }
  return issues;
}

/** The gate's settings of this process, as `socketResolverFromEnv` reads them. */
function gateSettings(env: Record<string, string | undefined> = process.env): CheckSettings {
  const selfDomains = [
    env.APP_DOMAIN,
    env.TENANT_DOMAIN,
    env.FALLBACK_EMAIL_DOMAIN,
    env.FILES_DOMAIN,
  ]
    .map((d) => (d === undefined || d.trim().startsWith('[') ? '' : d.trim().replace(/:\d*$/, '')))
    .filter((d) => d !== '');
  const blocked = (env.EGRESS_BLOCKED_HOSTS ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p !== '' && normalizePattern(p) !== '');
  return { blocked, selfDomains };
}

/**
 * The host problems of an email channel's servers, without any network: the gate's socket rules
 * (no IP literal, the allowed ports, no private name, the block list, the platform's own
 * domains) and a host that is a workspace's own domain. The DNS answer is checked again at every
 * connection (`adapters/mail-socket.ts`).
 */
async function hostIssues(settings: EmailChannelSettings): Promise<ValidationIssue[]> {
  const gate = gateSettings();
  const issues: ValidationIssue[] = [];
  const servers = [
    ['imap', settings.imap, IMAP_SETTINGS_PORTS],
    ['smtp', settings.smtp, SMTP_SETTINGS_PORTS],
  ] as const;
  for (const [protocol, server, ports] of servers) {
    const path = `settings.${protocol}.host`;
    const checked = checkSocketHost(server.host, server.port, { ports }, gate);
    if (!checked.ok) {
      issues.push({ path, code: 'host', message: checked.code });
    } else if ((await resolveTenant(checked.host)) !== null) {
      issues.push({ path, code: 'host', message: 'self_host' });
    }
  }
  return issues;
}

/** Seals the values for the channel as it will be stored; null when there are none. */
function seal(
  tenantId: string,
  ref: { id: string; kind: ChannelKind; externalId: string; settings: unknown },
  values: Record<string, string>,
): unknown {
  if (Object.keys(values).length === 0) return null;
  try {
    return sealChannelSecrets(tenantId, ref, values);
  } catch (error) {
    if (error instanceof SecretsUnavailableError) {
      return refuse([{ path: 'secrets', code: 'secrets_unavailable' }]);
    }
    throw error;
  }
}

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

/**
 * Releases the tenant's route of the account while it still names `channelId` (the claim this
 * call made), so a route claimed meanwhile for another channel stays (TINB2S12; the release of
 * `inbox_route_release_channel`, TINB2S15a). A failure is logged (codes only), never thrown.
 */
async function releaseRoute(
  tenantId: string,
  kind: string,
  externalId: string,
  channelId: string,
): Promise<void> {
  try {
    await platformApi().inbox_route_release_channel(tenantId, kind, externalId, channelId);
  } catch (error) {
    console.error(`inbox: route_release_failed kind=${kind} ${scrubError(error)}`);
  }
}

// ---------- routes and the proof of a Meta account (TINB2S10) ----------

/**
 * Claims the route of the account for the channel: another tenant's (or channel's) claim refuses
 * with `inbox_route_taken`.
 */
async function claimRoute(
  tenantId: string,
  kind: string,
  externalId: string,
  channelId: string,
): Promise<void> {
  try {
    await platformApi().inbox_route_claim(tenantId, kind, externalId, channelId);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'ROUTE_TAKEN') {
      refuse([{ path: 'externalId', code: 'inbox_route_taken' }]);
    }
    throw error;
  }
}

/**
 * Claims the route `whatsapp_account` of a business account for a WhatsApp channel (the hooks map
 * account-level events through it). Held by this tenant already (another number of the same
 * account) is fine and answers false; held by another tenant refuses with `inbox_route_taken`.
 * Answers true when this call claimed it.
 */
async function claimAccountRoute(
  tenantId: string,
  businessAccountId: string,
  channelId: string,
): Promise<boolean> {
  try {
    await platformApi().inbox_route_claim(
      tenantId,
      WHATSAPP_ACCOUNT_ROUTE,
      businessAccountId,
      channelId,
    );
    return true;
  } catch (error) {
    if (!(error instanceof PlatformApiError && error.code === 'ROUTE_TAKEN')) throw error;
    const held = await platformApi().inbox_route_find(WHATSAPP_ACCOUNT_ROUTE, businessAccountId);
    if (held?.tenantId === tenantId) return false;
    return refuse([{ path: 'connectionId', code: 'inbox_route_taken' }]);
  }
}

/** Releases the account route a failed write claimed (only while it names that channel). */
async function releaseAccountRoute(
  tenantId: string,
  businessAccountId: string,
  channelId: string,
): Promise<void> {
  try {
    await platformApi().inbox_route_release_channel(
      tenantId,
      WHATSAPP_ACCOUNT_ROUTE,
      businessAccountId,
      channelId,
    );
  } catch (error) {
    console.error(
      `inbox: route_release_failed kind=${WHATSAPP_ACCOUNT_ROUTE} ${scrubError(error)}`,
    );
  }
}

/** The account a Meta channel claims, as its connection's settings name it. */
type MetaAccount =
  | { kind: 'whatsapp'; connectionId: string; phoneNumberId: string; businessAccountId: string }
  | { kind: 'messenger'; connectionId: string; pageId: string; instagramAccountId: string | null }
  | { kind: 'instagram'; connectionId: string; pageId: string; instagramAccountId: string };

/**
 * The account of a Meta channel: the connection `connectionId` read in the caller's tenant only
 * (another tenant's is not found), of the kind's connector, active, and whose settings name
 * `externalId` as the number, the Page or the Instagram account. `inbox_connection_invalid`
 * otherwise.
 */
async function metaAccountOf(
  db: TenantDb,
  kind: MetaKind,
  connectionId: string | undefined,
  externalId: string,
): Promise<MetaAccount> {
  const invalid = (): never => refuse([{ path: 'connectionId', code: 'inbox_connection_invalid' }]);
  if (connectionId === undefined) return invalid();
  const connection = await readConnection(db, connectionId);
  if (
    connection === null ||
    connection.tenantId !== db.tenantId ||
    connection.status !== 'active' ||
    connection.connector !== META_KIND_CONNECTORS[kind]
  ) {
    return invalid();
  }
  if (kind === 'whatsapp') {
    const settings = WhatsAppConnectionSettings.safeParse(connection.settings);
    if (!settings.success || settings.data.phoneNumberId !== externalId) return invalid();
    return { kind, connectionId: connection.id, ...settings.data };
  }
  const settings = MetaMessagingConnectionSettings.safeParse(connection.settings);
  if (!settings.success) return invalid();
  const { pageId } = settings.data;
  const instagramAccountId = settings.data.instagramAccountId ?? null;
  if (kind === 'messenger') {
    if (pageId !== externalId) return invalid();
    return { kind, connectionId: connection.id, pageId, instagramAccountId };
  }
  if (instagramAccountId === null || instagramAccountId !== externalId) return invalid();
  return { kind, connectionId: connection.id, pageId, instagramAccountId };
}

const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

/**
 * The proof of control (ported from the owner's `channels/whatsapp/src/server/connections.ts`):
 * the connector's `account_check` with the connection's own token, through `callConnector`
 * (source `inbox`, no transaction open). WhatsApp: the number must be among the numbers of the
 * business account seen with that token. Messenger: the Page token's `/me` must be that Page.
 * Instagram: `/me` must be the connection's Page and name that Instagram account as its business
 * account. Otherwise `inbox_account_unproven`, with the call's code (never an answer's text) in
 * `message`. Answers the Instagram account the Page names (Messenger's pairing check).
 */
async function proveAccount(
  db: TenantDb,
  actor: Actor,
  account: MetaAccount,
  features: readonly string[],
): Promise<{ instagramAccountId: string | null }> {
  const unproven = (message?: string): never =>
    refuse([
      {
        path: 'externalId',
        code: 'inbox_account_unproven',
        ...(message === undefined ? {} : { message }),
      },
    ]);
  const result = await callConnector(db, actor, {
    connectionId: account.connectionId,
    operation: 'account_check',
    input: {},
    source: 'inbox',
    features,
  });
  if (!result.ok) return unproven(result.code);
  const out = result.output;
  if (account.kind === 'whatsapp') {
    const numbers = Array.isArray(out.phoneNumbers) ? out.phoneNumbers : [];
    const listed = numbers.some(
      (n) =>
        typeof n === 'object' &&
        n !== null &&
        !Array.isArray(n) &&
        textOf(n.id) === account.phoneNumberId,
    );
    if (!listed) return unproven();
    return { instagramAccountId: null };
  }
  if (textOf(out.pageId) !== account.pageId) return unproven();
  const instagramAccountId = textOf(out.instagramAccountId);
  if (account.kind === 'instagram' && instagramAccountId !== account.instagramAccountId) {
    return unproven();
  }
  return { instagramAccountId };
}

/**
 * A Page and its Instagram account stay with one workspace (the owner's
 * `messenger-instagram` rule): a Messenger channel is refused while another tenant holds the
 * Page's Instagram account, an Instagram channel while another tenant holds its Page.
 */
async function pairIssues(
  tenantId: string,
  account: MetaAccount,
  proven: { instagramAccountId: string | null },
): Promise<void> {
  if (account.kind === 'whatsapp') return;
  const other =
    account.kind === 'messenger'
      ? (proven.instagramAccountId ?? account.instagramAccountId)
      : account.pageId;
  if (other === null) return;
  const held = await platformApi().inbox_route_find(
    account.kind === 'messenger' ? 'instagram' : 'messenger',
    other,
  );
  if (held !== null && held.tenantId !== tenantId) {
    refuse([{ path: 'externalId', code: 'inbox_route_taken' }]);
  }
}

/** Reads and proves the account of a Meta channel (no route is claimed here). */
async function provenAccount(
  db: TenantDb,
  actor: Actor,
  kind: MetaKind,
  connectionId: string | undefined,
  externalId: string,
  features: readonly string[],
): Promise<MetaAccount> {
  const account = await metaAccountOf(db, kind, connectionId, externalId);
  const proven = await proveAccount(db, actor, account, features);
  await pairIssues(db.tenantId, account, proven);
  return account;
}

/**
 * Whether the WhatsApp number `phoneNumberId` is proven to be a number of the business account
 * `businessAccountId` now: the connection is this tenant's, `whatsapp_cloud`, active, names both
 * ids, and its `account_check` lists the number (the proof of `createChannel`, no transaction
 * open). The daily reconcile asks this before it claims an account's route again, so a
 * connection whose settings were edited to name another business account never claims that
 * account's route unproven (review of TINB2S10).
 */
export async function whatsappAccountProven(
  db: TenantDb,
  actor: Actor,
  input: { connectionId: string; phoneNumberId: string; businessAccountId: string },
  features: readonly string[],
): Promise<boolean> {
  try {
    const account = await metaAccountOf(db, 'whatsapp', input.connectionId, input.phoneNumberId);
    if (account.kind !== 'whatsapp' || account.businessAccountId !== input.businessAccountId) {
      return false;
    }
    await proveAccount(db, actor, account, features);
    return true;
  } catch (error) {
    if (error instanceof ValidationError) return false;
    throw error;
  }
}

// ---------- create ----------

export interface CreateChannelInput {
  kind: ManagedKind;
  name: string;
  /** The account id; a widget channel takes none (its key is made here). */
  externalId?: string | undefined;
  /** A Meta channel's connection (`tenant.integration_connections`). */
  connectionId?: string | undefined;
  settings?: Record<string, unknown> | undefined;
  secrets?: Record<string, string> | undefined;
}

export interface ChannelChangeOptions {
  /** The tenant's feature keys that are on: the proof's `callConnector` needs the connector's. */
  features?: readonly string[];
}

/** The issues of a `connectionId` given to (or missing from) a kind. */
function connectionInputIssues(kind: ManagedKind, connectionId: string | undefined) {
  const meta = isMetaKind(kind);
  return meta === (connectionId !== undefined)
    ? []
    : [{ path: 'connectionId', code: 'inbox_connection_invalid' }];
}

/**
 * Adds a channel of a managed kind (the caller has checked the kind's feature key). Refused with
 * `ValidationError` when the inbox was never bound (`inbox_not_bound`), the input is invalid,
 * a mail server host is refused (`host`), the tenant has `MAX_CHANNELS_PER_TENANT` channels
 * (`inbox_channel_limit`) or the account is held already (`inbox_route_taken`). A test or widget
 * channel's route is claimed before the row is written and released when the write fails. An
 * email channel is written `unverified` and claims nothing: its verification message is sent after
 * the commit (`rate_limited` when a daily limit is reached, before anything is written; a
 * suppressed address gets no message and the row `last_error_code` `suppressed`). A Meta channel's
 * connection is checked (`inbox_connection_invalid`) and its account proven
 * (`inbox_account_unproven`) before any claim; a WhatsApp channel claims its business account's
 * route too and queues its template sync.
 */
export async function createChannel(
  db: TenantDb,
  actor: Actor,
  input: CreateChannelInput,
  options: ChannelChangeOptions = {},
): Promise<ChannelSummary> {
  const kind = input.kind;
  if (!isManaged(kind)) return refuse([{ path: 'kind', code: 'unknown_kind' }]);
  const binding = await readBinding(db);
  if (binding.stored === null) return refuse([{ path: 'inbox', code: 'inbox_not_bound' }]);

  const secrets = input.secrets ?? {};
  const { settings, issues } = settingsOf(kind, input.settings);
  issues.unshift(...nameIssues(input.name));
  let externalId: string | null;
  if (kind === 'widget') {
    // The public key is the server's: a given one is refused, never stored.
    if ((input.externalId ?? '') !== '') {
      issues.push({ path: 'externalId', code: 'invalid_external_id' });
    }
    externalId = generateWidgetKey();
  } else {
    externalId = externalIdOf(kind, input.externalId ?? '');
    if (externalId === null) issues.push({ path: 'externalId', code: 'invalid_external_id' });
  }
  issues.push(...connectionInputIssues(kind, input.connectionId));
  issues.push(...secretIssues(kind, secrets, true));
  if (issues.length === 0 && kind === 'email') {
    issues.push(...(await hostIssues(settings as EmailChannelSettings)));
  }
  if (issues.length > 0 || externalId === null) return refuse(issues);
  if ((await channelCount(db)) >= MAX_CHANNELS_PER_TENANT) {
    return refuse([{ path: 'kind', code: 'inbox_channel_limit' }]);
  }
  // A Meta account: its connection checked and its account proven before anything is claimed.
  const account = isMetaKind(kind)
    ? await provenAccount(db, actor, kind, input.connectionId, externalId, options.features ?? [])
    : null;

  const id = newId();
  const name = input.name.trim();
  // A widget's signing secret is made here; no other kind's secret is.
  const values = kind === 'widget' ? { [WIDGET_SECRET_NAME]: newWidgetSigningSecret() } : secrets;
  const box = seal(db.tenantId, { id, kind, externalId, settings }, { ...values });
  const secretNames = Object.keys(values).sort();

  // A mailbox: proven before its address is held, so no route now (TINB2S16).
  if (kind === 'email') {
    const plan = await planProof(db.tenantId, id, externalId, 'externalId');
    const proof = proofColumns(plan);
    const created = await commitChange(db, {
      actor,
      action: 'inbox.channels.create',
      object: { kind: 'inbox_channel', id },
      authorize: async () => {},
      validate: lockChannelCount,
      apply: async (tx) => {
        await channelStoreHooks.beforeWrite?.('create', id);
        try {
          const [row] = await tx.query<ChannelSqlRow>(
            `insert into tenant.inbox_channels (tenant_id, id, kind, name, status, external_id,
               settings, secret_box, secret_names, last_error_code, verify_hash, verify_sent_at,
               verify_expires_at, created_by, updated_by)
             values ($1::uuid, $2::uuid, 'email', $3, 'unverified', $4, $5::jsonb, $6::jsonb,
               $7::text[], $8, $9, $10::timestamptz, $11::timestamptz, $12::uuid, $12::uuid)
             returning ${COLUMNS}`,
            [
              tx.tenantId,
              id,
              name,
              externalId,
              JSON.stringify(settings),
              box === null ? null : JSON.stringify(box),
              secretNames,
              proof.lastErrorCode,
              proof.hash,
              proof.sentAt,
              proof.expiresAt,
              actor.userId,
            ],
          );
          return toRow(row as ChannelSqlRow);
        } catch (error) {
          if (isUniqueViolation(error)) {
            refuse([{ path: 'externalId', code: 'inbox_route_taken' }]);
          }
          throw error;
        }
      },
      audit: () => ({
        kind,
        externalId,
        settings: Object.keys(settings).sort(),
        secretNames,
        proof: plan.kind,
      }),
      events: () => [{ topic: 'inbox.channels.create', payload: { channelId: id, kind } }],
    });
    if (plan.kind === 'send') {
      const sent = await sendProof(db, actor, created, plan);
      if (!sent) return channelSummary((await readChannel(db, id)) ?? created);
    }
    return channelSummary(created);
  }

  // 1. The routes, before anything is written: another tenant's (or channel's) claim refuses. A
  // WhatsApp number also claims its business account's route (this tenant's already is fine).
  await claimRoute(db.tenantId, kind, externalId, id);
  let accountClaimed = false;
  if (account?.kind === 'whatsapp') {
    try {
      accountClaimed = await claimAccountRoute(db.tenantId, account.businessAccountId, id);
    } catch (error) {
      await releaseRoute(db.tenantId, kind, externalId, id);
      throw error;
    }
  }
  const connectionId = account?.connectionId ?? null;

  // 2. The row; the routes go again when it is not written.
  try {
    return await commitChange(db, {
      actor,
      action: 'inbox.channels.create',
      object: { kind: 'inbox_channel', id },
      authorize: async () => {},
      validate: lockChannelCount,
      apply: async (tx) => {
        await channelStoreHooks.beforeWrite?.('create', id);
        try {
          const [row] = await tx.query<ChannelSqlRow>(
            `insert into tenant.inbox_channels (tenant_id, id, kind, name, external_id,
               connection_id, settings, secret_box, secret_names, created_by, updated_by)
             values ($1::uuid, $2::uuid, $3, $4, $5, $6::uuid, $7::jsonb, $8::jsonb, $9::text[],
               $10::uuid, $10::uuid)
             returning ${COLUMNS}`,
            [
              tx.tenantId,
              id,
              kind,
              name,
              externalId,
              connectionId,
              JSON.stringify(settings),
              box === null ? null : JSON.stringify(box),
              secretNames,
              actor.userId,
            ],
          );
          return channelSummary(toRow(row as ChannelSqlRow));
        } catch (error) {
          if (isUniqueViolation(error)) {
            refuse([{ path: 'externalId', code: 'inbox_route_taken' }]);
          }
          throw error;
        }
      },
      audit: () => ({
        kind,
        externalId,
        ...(connectionId === null ? {} : { connectionId }),
        settings: Object.keys(settings).sort(),
        secretNames,
      }),
      events: () => [
        { topic: 'inbox.channels.create', payload: { channelId: id, kind } },
        // A new number's templates are read at once (TINB2S07's job, on its own event).
        ...(kind === 'whatsapp'
          ? [jobEvent(INBOX_WA_TEMPLATES_SYNC_JOB, { channelId: id } as unknown as Json)]
          : []),
      ],
    });
  } catch (error) {
    await releaseRoute(db.tenantId, kind, externalId, id);
    if (accountClaimed && account?.kind === 'whatsapp') {
      await releaseAccountRoute(db.tenantId, account.businessAccountId, id);
    }
    throw error;
  }
}

/** One create at a time per tenant, so the channel limit holds under concurrent calls. */
async function lockChannelCount(tx: TenantWriteTx): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `inbox.channels:${tx.tenantId}`,
  ]);
  const [count] = await tx.query<{ n: number }>(
    'select count(*)::int as n from tenant.inbox_channels where tenant_id = $1::uuid',
    [tx.tenantId],
  );
  if (Number(count?.n ?? 0) >= MAX_CHANNELS_PER_TENANT) {
    refuse([{ path: 'kind', code: 'inbox_channel_limit' }]);
  }
}

// ---------- the mailbox proof (TINB2S16) ----------

/** A new token for a channel: the token itself goes only into the message, never to a row. */
interface Proof {
  kind: 'send';
  token: string;
  hash: string;
  sentAt: Date;
  expiresAt: Date;
}

/** What the next proof of a mailbox does: send a new token, or nothing (a suppressed address). */
type ProofPlan = Proof | { kind: 'suppressed' };

/** The `verify_*` columns and `last_error_code` a plan writes. */
function proofColumns(plan: ProofPlan): {
  hash: string | null;
  sentAt: string | null;
  expiresAt: string | null;
  lastErrorCode: string | null;
} {
  return plan.kind === 'send'
    ? {
        hash: plan.hash,
        sentAt: plan.sentAt.toISOString(),
        expiresAt: plan.expiresAt.toISOString(),
        lastErrorCode: null,
      }
    : { hash: null, sentAt: null, expiresAt: null, lastErrorCode: 'suppressed' };
}

const addressKey = (address: string): string =>
  createHash('sha256').update(address.trim().toLowerCase(), 'utf8').digest('hex');

/**
 * Decides the next proof of a mailbox before anything is written: an address on the tenant's
 * suppression list gets no message (platform mail itself skips suppression); otherwise one send is
 * counted against each daily limit (channel, address across every tenant, tenant), and the first
 * that is used up refuses with `rate_limited` (at `path`).
 */
async function planProof(
  tenantId: string,
  channelId: string,
  address: string,
  path: string,
): Promise<ProofPlan> {
  if ((await checkEmailSuppression(tenantId, address)).suppressed) return { kind: 'suppressed' };
  const limits: [key: string, max: number][] = [
    [`inbox-verify-channel:${tenantId}:${channelId}`, VERIFY_SENDS_PER_CHANNEL],
    [`inbox-verify-address:${addressKey(address)}`, VERIFY_SENDS_PER_ADDRESS],
    [`inbox-verify-tenant:${tenantId}`, VERIFY_SENDS_PER_TENANT],
  ];
  for (const [key, max] of limits) {
    const decision = await countRequest(authDb(), 'auth', key, {
      window: VERIFY_WINDOW_SECONDS,
      max,
    });
    if (!decision.allowed) refuse([{ path, code: 'rate_limited' }]);
  }
  const token = randomBytes(16).toString('base64url');
  const sentAt = new Date();
  return {
    kind: 'send',
    token,
    hash: verifyTokenHash(token),
    sentAt,
    expiresAt: new Date(sentAt.getTime() + VERIFY_TTL_MS),
  };
}

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.codePointAt(0)};`);

/**
 * The verification message of a mailbox: platform text from the catalog (namespace `inbox`), the
 * token in its subject, to the one address the channel claims. Nothing a tenant wrote is in it.
 */
export function mailboxProofMessage(
  address: string,
  token: string,
): { to: string; subject: string; text: string; html: string } {
  const text = inboxText('verify.text', { address });
  return {
    to: address,
    subject: inboxText('verify.subject', { token }),
    text,
    html: text
      .split('\n\n')
      .map((p) => `<p>${escapeHtml(p)}</p>`)
      .join(''),
  };
}

/**
 * Sends the verification message of a committed proof, with no transaction open: platform mail
 * from EMAIL_FROM to the claimed address, the token in its subject. A send the provider refuses
 * or does not take clears the token (`last_error_code` `send_failed`), so a check sends a new one;
 * answers whether it was sent.
 */
async function sendProof(
  db: TenantDb,
  actor: Actor,
  row: { id: string; externalId: string },
  proof: Proof,
): Promise<boolean> {
  try {
    await sendEmail({
      ...mailboxProofMessage(row.externalId, proof.token),
      platform: true,
      idempotencyKey: `inbox.verify:${row.id}:${proof.sentAt.toISOString()}`,
    });
    return true;
  } catch (error) {
    if (!(error instanceof EmailSendError)) throw error;
    console.error(`inbox: verify_send_failed code=${error.code}`);
    await commitChange(db, {
      actor,
      action: 'inbox.channels.verify',
      object: { kind: 'inbox_channel', id: row.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(
          `update tenant.inbox_channels
              set verify_hash = null, verify_sent_at = null, verify_expires_at = null,
                  last_error_code = 'send_failed'
            where tenant_id = $1::uuid and id = $2::uuid and status = 'unverified'
              and verify_hash = $3`,
          [tx.tenantId, row.id, proof.hash],
        );
      },
      audit: () => ({ state: 'send_failed' }),
      events: () => [
        { topic: 'inbox.channels.verify', payload: { channelId: row.id, state: 'send_failed' } },
      ],
    });
    return false;
  }
}

/** What `inbox.channels.verify` answers. */
export type VerifyState = 'verified' | 'sent' | 'pending' | 'taken' | 'suppressed';

export interface VerifyOptions {
  /** The time the token's validity is judged at; default the system clock. */
  clock?: () => Date;
}

/**
 * The proof of a channel now: a channel that is not an `unverified` mailbox is `verified` (a test
 * channel needs no proof); with a valid token its mailbox is read now (no transaction open while
 * it talks to the server): `verified`, `taken` or `pending`; without one a new token is sent
 * (`sent`, or `suppressed`, or `rate_limited` refused). A refused send answers `send_failed`.
 */
export async function verifyChannel(
  db: TenantDb,
  actor: Actor,
  row: ChannelRow,
  options: VerifyOptions = {},
): Promise<VerifyState> {
  const clock = options.clock ?? (() => new Date());
  if (row.kind !== 'email' || row.status !== 'unverified') return 'verified';
  if (hasValidToken(row, clock())) {
    const started = Date.now();
    const proof = await proveMailbox(db, actor, row, {
      clock,
      outOfTime: () => Date.now() - started >= POLL_BUDGET_MS,
      batch: POLL_BATCH,
    });
    if (proof.state !== 'expired') return proof.state;
  }
  const plan = await planProof(db.tenantId, row.id, row.externalId, 'id');
  if (plan.kind === 'suppressed') return 'suppressed';
  const stored = await commitChange(db, {
    actor,
    action: 'inbox.channels.verify',
    object: { kind: 'inbox_channel', id: row.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const updated = await tx.query(
        `update tenant.inbox_channels
            set verify_hash = $3, verify_sent_at = $4::timestamptz,
                verify_expires_at = $5::timestamptz, cursor = '{}'::jsonb, last_error_code = null
          where tenant_id = $1::uuid and id = $2::uuid and kind = 'email'
            and status = 'unverified'
          returning id`,
        [tx.tenantId, row.id, plan.hash, plan.sentAt.toISOString(), plan.expiresAt.toISOString()],
      );
      return updated.length > 0;
    },
    audit: (ok) => ({ state: ok ? 'sent' : 'stale' }),
    events: (ok) => [
      {
        topic: 'inbox.channels.verify',
        payload: { channelId: row.id, state: ok ? 'sent' : 'stale' },
      },
    ],
  });
  // Verified (or removed) meanwhile: nothing to send.
  if (!stored) {
    const now = await readChannel(db, row.id);
    if (now === null) throw new ChannelNotFoundError();
    return 'verified';
  }
  if (!(await sendProof(db, actor, row, plan))) {
    refuse([{ path: 'id', code: 'send_failed' }]);
  }
  return 'sent';
}

async function channelCount(db: TenantDb): Promise<number> {
  const [row] = await db.read((tx) =>
    tx.query<{ n: number }>(
      'select count(*)::int as n from tenant.inbox_channels where tenant_id = $1::uuid',
      [tx.tenantId],
    ),
  );
  return Number(row?.n ?? 0);
}

// ---------- update ----------

export interface UpdateChannelInput {
  id: string;
  expectedVersion: number;
  name?: string | undefined;
  status?: 'active' | 'paused' | 'disabled' | undefined;
  settings?: Record<string, unknown> | undefined;
  /** Per name: a value sets it; an absent name keeps it. */
  secrets?: Record<string, string> | undefined;
  /** A Meta channel's new connection: checked and its account proven again (TINB2S10). */
  connectionId?: string | undefined;
  /** What the AI does on the channel (TINB3S08); the caller checks the feature `inbox.ai.reply`. */
  aiMode?: ChannelAiMode | undefined;
}

/** The names of the settings whose values differ. */
function changedSettings(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names]
    .filter((n) => JSON.stringify(before[n] ?? null) !== JSON.stringify(after[n] ?? null))
    .sort();
}

/** The host of a server of stored email settings, or null when the settings are not readable. */
function hostOf(settings: Record<string, unknown>, protocol: 'imap' | 'smtp'): string | null {
  const parsed = emailChannelSettingsSchema.safeParse(settings);
  return parsed.success ? parsed.data[protocol].host : null;
}

/** The IMAP host and user of stored email settings (lower case), or null when not readable. */
function imapLoginOf(settings: Record<string, unknown>): string | null {
  const parsed = emailChannelSettingsSchema.safeParse(settings);
  return parsed.success
    ? JSON.stringify([
        parsed.data.imap.host.toLowerCase(),
        parsed.data.imap.username.trim().toLowerCase(),
      ])
    : null;
}

/**
 * Changes a channel at its expected version. `settings` replaces the settings (checked with the
 * kind's schema; an email channel's hosts are checked again). A changed IMAP host needs
 * `imapPassword` and a changed SMTP host `smtpPassword` in the same call (`secret_required`).
 * Every kept secret is opened with the box's old owner and sealed again for the row as it will
 * be (`secrets_unavailable` when the old box does not open).
 *
 * The mailbox proof (TINB2S16): the status of an `unverified` channel is the proof's alone (a
 * `status` refuses with `inbox_unverified`). A verified mailbox whose IMAP host or user changes
 * goes back to `unverified` (a `status` in the same call refuses with `inbox_unverified`): its
 * route is released after the commit and a new verification message is sent. An unverified
 * mailbox whose IMAP host or user changes searches its new server from the start.
 *
 * A Meta channel (TINB2S10) takes a new `connectionId`: checked as on create against the channel's
 * account (`inbox_connection_invalid`) and proven again with the new connection's token
 * (`inbox_account_unproven`) before anything is written; a WhatsApp channel claims the route of
 * its new business account first, and the old account's route follows the tenant's channels
 * after the commit (`settleAccountRoutes`). A widget channel's settings are checked with its own
 * rules; its key and secret are never set here (`inbox.widget.rotateKey`).
 */
export async function updateChannel(
  db: TenantDb,
  actor: Actor,
  input: UpdateChannelInput,
  options: ChannelChangeOptions = {},
): Promise<ChannelSummary> {
  const row = await readChannel(db, input.id);
  if (row === null) throw new ChannelNotFoundError();
  if (row.version !== input.expectedVersion) throw new ChannelConflictError();
  const kind = row.kind;
  if (!isManaged(kind)) return refuse([{ path: 'kind', code: 'unknown_kind' }]);

  const secrets = input.secrets ?? {};
  const issues = [...nameIssues(input.name), ...secretIssues(kind, secrets, false)];
  if (input.connectionId !== undefined && !isMetaKind(kind)) {
    issues.push({ path: 'connectionId', code: 'inbox_connection_invalid' });
  }
  if (row.status === 'unverified' && input.status !== undefined) {
    issues.push({ path: 'status', code: 'inbox_unverified' });
  }
  let settings = row.settings;
  if (input.settings !== undefined) {
    const next = settingsOf(kind, input.settings);
    issues.push(...next.issues);
    settings = next.settings;
  }
  if (issues.length === 0 && kind === 'email' && input.settings !== undefined) {
    const parsed = settings as EmailChannelSettings;
    issues.push(...(await hostIssues(parsed)));
    for (const protocol of ['imap', 'smtp'] as const) {
      const secret = protocol === 'imap' ? 'imapPassword' : 'smtpPassword';
      const moved = hostOf(row.settings, protocol) !== parsed[protocol].host;
      if (moved && !Object.hasOwn(secrets, secret)) {
        issues.push({ path: `secrets.${secret}`, code: 'secret_required' });
      }
    }
  }
  // A new IMAP host or user is another mailbox: a verified one needs a new proof.
  const imapMoved =
    kind === 'email' &&
    input.settings !== undefined &&
    imapLoginOf(row.settings) !== imapLoginOf(settings);
  const reprove = imapMoved && row.status !== 'unverified';
  if (reprove && input.status !== undefined) {
    issues.push({ path: 'status', code: 'inbox_unverified' });
  }
  if (issues.length > 0) refuse(issues);
  // Another connection: checked and proven again before anything is claimed or written.
  const reconnect =
    isMetaKind(kind) &&
    input.connectionId !== undefined &&
    input.connectionId.toLowerCase() !== row.connectionId;
  const account = reconnect
    ? await provenAccount(
        db,
        actor,
        kind as MetaKind,
        input.connectionId,
        row.externalId,
        options.features ?? [],
      )
    : null;
  const plan = reprove ? await planProof(db.tenantId, row.id, row.externalId, 'settings') : null;
  const proof = plan === null ? null : proofColumns(plan);

  const before = { id: row.id, kind, externalId: row.externalId, settings: row.settings };
  const after = { ...before, settings };
  const settingsChanged = changedSettings(row.settings, settings);
  const given = Object.keys(secrets).sort();
  let box = row.secretBox;
  let secretNames = row.secretNames;
  if (given.length > 0 || (row.secretBox !== null && settingsChanged.length > 0)) {
    const kept = row.secretNames.filter((n) => !Object.hasOwn(secrets, n));
    let values: Record<string, string> = {};
    if (kept.length > 0) {
      try {
        // As this store sealed it: for the row as it stands.
        const opened = openChannelSecrets(db.tenantId, { ...before, secretBox: row.secretBox });
        values = Object.fromEntries(
          kept.filter((n) => Object.hasOwn(opened, n)).map((n) => [n, opened[n] as string]),
        );
      } catch (error) {
        if (error instanceof SecretsUnavailableError) {
          refuse([{ path: 'secrets', code: 'secrets_unavailable' }]);
        }
        throw error;
      }
    }
    for (const name of given) values[name] = secrets[name] as string;
    box = seal(db.tenantId, after, values);
    secretNames = Object.keys(values).sort();
  }

  const name = input.name === undefined ? row.name : input.name.trim();
  const status = reprove ? 'unverified' : (input.status ?? row.status);
  const aiMode = input.aiMode ?? row.aiMode;
  const changed = [
    ...(name !== row.name ? ['name'] : []),
    ...(status !== row.status ? ['status'] : []),
    ...(aiMode !== row.aiMode ? ['aiMode'] : []),
  ];
  const connectionId = account?.connectionId ?? null;
  if (connectionId !== null) changed.push('connectionId');
  // A new business account's route, before the row names it (this tenant's already is fine).
  const accountClaimed =
    account?.kind === 'whatsapp'
      ? await claimAccountRoute(db.tenantId, account.businessAccountId, row.id)
      : false;
  let updated: ChannelRow;
  try {
    updated = await commitChange(db, {
      actor,
      action: 'inbox.channels.update',
      object: { kind: 'inbox_channel', id: row.id },
      authorize: async () => {},
      validate: async (tx) => {
        const [current] = await tx.query<{ version: number; status: string }>(
          `select version, status from tenant.inbox_channels
          where tenant_id = $1::uuid and id = $2::uuid for update`,
          [tx.tenantId, row.id],
        );
        if (current === undefined) throw new ChannelNotFoundError();
        if (Number(current.version) !== input.expectedVersion) throw new ChannelConflictError();
        // The poll (or the proof) changed the status meanwhile: decided on a stale state.
        if (current.status !== row.status) throw new ChannelConflictError();
      },
      apply: async (tx) => {
        await channelStoreHooks.beforeWrite?.('update', row.id);
        const [updated] = await tx.query<ChannelSqlRow>(
          `update tenant.inbox_channels
            set name = $3, status = $4, settings = $5::jsonb, secret_box = $6::jsonb,
                secret_names = $7::text[], ai_mode = $16, version = version + 1,
                updated_at = now(), updated_by = $8::uuid,
                cursor = case when $9::boolean then '{}'::jsonb else cursor end,
                verify_hash = case when $10::boolean then $11 else verify_hash end,
                verify_sent_at = case when $10::boolean then $12::timestamptz
                                      else verify_sent_at end,
                verify_expires_at = case when $10::boolean then $13::timestamptz
                                         else verify_expires_at end,
                last_error_code = case when $10::boolean then $14 else last_error_code end,
                connection_id = coalesce($15::uuid, connection_id)
          where tenant_id = $1::uuid and id = $2::uuid
          returning ${COLUMNS}`,
          [
            tx.tenantId,
            row.id,
            name,
            status,
            JSON.stringify(settings),
            box === null ? null : JSON.stringify(box),
            secretNames,
            actor.userId,
            imapMoved,
            proof !== null,
            proof?.hash ?? null,
            proof?.sentAt ?? null,
            proof?.expiresAt ?? null,
            proof?.lastErrorCode ?? null,
            connectionId,
            aiMode,
          ],
        );
        if (updated === undefined) throw new ChannelNotFoundError();
        return toRow(updated);
      },
      audit: () => ({
        changed,
        settings: settingsChanged,
        secretsSet: given,
        ...(connectionId === null ? {} : { connectionId }),
        ...(plan === null ? {} : { proof: plan.kind }),
      }),
      events: () => [{ topic: 'inbox.channels.update', payload: { channelId: row.id } }],
    });
  } catch (error) {
    if (accountClaimed && account?.kind === 'whatsapp') {
      await releaseAccountRoute(db.tenantId, account.businessAccountId, row.id);
    }
    throw error;
  }
  // The old business account's route follows the tenant's channels that remain on it.
  if (account?.kind === 'whatsapp') await settleAccountRoutes(db, row.id);
  if (plan === null) return channelSummary(updated);
  // Another mailbox now: the address is held again only after its proof.
  try {
    await platformApi().inbox_route_release_channel(db.tenantId, kind, row.externalId, row.id);
  } catch (error) {
    console.error(`inbox: route_release_failed kind=${kind} ${scrubError(error)}`);
  }
  if (plan.kind === 'send' && !(await sendProof(db, actor, updated, plan))) {
    return channelSummary((await readChannel(db, row.id)) ?? updated);
  }
  return channelSummary(updated);
}

// ---------- remove ----------

/**
 * Deletes a channel at its expected version, then releases its route if the route still names
 * this channel of this tenant. Its messages and threads stay (the records are the tenant's).
 */
export async function removeChannel(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number },
): Promise<void> {
  if (!UUID.test(input.id)) throw new ChannelNotFoundError();
  const id = input.id.toLowerCase();
  const gone = await commitChange(db, {
    actor,
    action: 'inbox.channels.remove',
    object: { kind: 'inbox_channel', id },
    authorize: async () => {},
    validate: async (tx) => {
      const [current] = await tx.query<{ version: number }>(
        `select version from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid
           for update`,
        [tx.tenantId, id],
      );
      if (current === undefined) throw new ChannelNotFoundError();
      if (Number(current.version) !== input.expectedVersion) throw new ChannelConflictError();
    },
    apply: async (tx) => {
      await channelStoreHooks.beforeWrite?.('remove', id);
      const [row] = await tx.query<{ kind: string; external_id: string; status: string }>(
        `delete from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid
          returning kind, external_id, status`,
        [tx.tenantId, id],
      );
      if (row === undefined) throw new ChannelNotFoundError();
      return { kind: row.kind, externalId: row.external_id, status: row.status };
    },
    audit: (row) => ({ kind: row.kind, externalId: row.externalId }),
    events: (row) => [
      { topic: 'inbox.channels.remove', payload: { channelId: id, kind: row.kind } },
    ],
  });
  // An unverified mailbox held no route: nothing is released (TINB2S16).
  if (gone.status === 'unverified') return;
  // The row is gone: its route goes, unless it names another channel by now. The check and the
  // delete are one statement (`inbox_route_release_channel`), so a claim in between stays.
  try {
    await platformApi().inbox_route_release_channel(db.tenantId, gone.kind, gone.externalId, id);
  } catch (error) {
    console.error(`inbox: route_release_failed kind=${gone.kind} ${scrubError(error)}`);
  }
  // A WhatsApp number: its business account's route moves to another number of the account, or
  // goes with the last one (TINB2S10).
  if (gone.kind === 'whatsapp') {
    try {
      await settleAccountRoutes(db, id);
    } catch (error) {
      console.error(
        `inbox: route_release_failed kind=${WHATSAPP_ACCOUNT_ROUTE} ${scrubError(error)}`,
      );
    }
  }
}

// ---------- test ----------

/** The tests of the channel recorded in the last hour (the events of their audited changes). */
export async function recentChannelTestCount(db: TenantDb, id: string): Promise<number> {
  // The audit log is append-only for the API's database role (tenancy.md §5.3: insert only), so
  // the count reads the event each test writes in the same transaction as its audit row.
  const [row] = await db.read((tx) =>
    tx.query<{ n: number }>(
      `select count(*)::int as n from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic = $2 and o.payload->>'channelId' = $3
          and o.created_at > now() - interval '1 hour'`,
      [tx.tenantId, CHANNEL_TEST_ACTION, id],
    ),
  );
  return Number(row?.n ?? 0);
}

export interface ChannelTestOutcome {
  ok: boolean;
  code: string | null;
}

/**
 * Tries a channel, with no transaction open: an email channel logs in over IMAP, opens its
 * folder and greets its SMTP server (`checkChannelMail`, through the checked mail socket); a test
 * channel opens its signing secret. A failure is a code, never a server's text or a secret.
 */
export async function tryChannel(tenantId: string, row: ChannelRow): Promise<ChannelTestOutcome> {
  if (isMetaKind(row.kind)) return { ok: false, code: 'unknown_kind' };
  if (row.secretBox === null) return { ok: false, code: 'secrets_unavailable' };
  let opened: Record<string, string>;
  try {
    opened = openChannelSecrets(tenantId, { ...row, secretBox: row.secretBox });
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return { ok: false, code: 'secrets_unavailable' };
    throw error;
  }
  if (row.kind === 'test') {
    return testChannelSecret(opened) === null
      ? { ok: false, code: 'secrets_unavailable' }
      : { ok: true, code: null };
  }
  if (row.kind === 'widget') {
    const secret = opened[WIDGET_SECRET_NAME];
    return typeof secret === 'string' && secret.length > 0
      ? { ok: true, code: null }
      : { ok: false, code: 'secrets_unavailable' };
  }
  if (row.kind !== 'email') return { ok: false, code: 'unknown_kind' };
  const settings = emailChannelSettingsSchema.safeParse(row.settings);
  if (!settings.success) return { ok: false, code: 'invalid_setting' };
  const secrets = EmailChannelSecrets.safeParse(opened);
  if (!secrets.success) return { ok: false, code: 'secrets_unavailable' };
  try {
    await checkChannelMail(settings.data, secrets.data);
    return { ok: true, code: null };
  } catch (error) {
    if (error instanceof MailSocketError || error instanceof EgressError) {
      return { ok: false, code: error.code };
    }
    console.error(`inbox: channel_test_failed kind=email ${scrubError(error)}`);
    return { ok: false, code: 'server_error' };
  }
}

/** Records a test of the channel: its audit row and event (what the hourly limit counts). */
export async function recordChannelTest(
  db: TenantDb,
  actor: Actor,
  id: string,
  outcome: ChannelTestOutcome,
): Promise<void> {
  await commitChange(db, {
    actor,
    action: CHANNEL_TEST_ACTION,
    object: { kind: 'inbox_channel', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query(
        'select id from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, id],
      );
      if (rows.length === 0) throw new ChannelNotFoundError();
    },
    audit: () => ({ ok: outcome.ok, code: outcome.code }),
    events: () => [
      {
        topic: CHANNEL_TEST_ACTION,
        payload: { channelId: id, ok: outcome.ok, code: outcome.code },
      },
    ],
  });
}

/** Whether `kind` is a kind an administrator manages, and its feature key. */
export function kindFeature(kind: string): string | null {
  return isManaged(kind) ? CHANNEL_KIND_FEATURES[kind] : null;
}

/**
 * Tries a Meta channel (TINB2S10): its connection is checked and its account proven again, as on
 * create, with no transaction open. A failure is the refusal's code (`inbox_connection_invalid`,
 * `inbox_account_unproven`, `inbox_route_taken`), never an answer's text.
 */
export async function tryMetaChannel(
  db: TenantDb,
  actor: Actor,
  row: ChannelRow,
  features: readonly string[],
): Promise<ChannelTestOutcome> {
  if (!isMetaKind(row.kind)) return { ok: false, code: 'unknown_kind' };
  try {
    await provenAccount(
      db,
      actor,
      row.kind,
      row.connectionId ?? undefined,
      row.externalId,
      features,
    );
    return { ok: true, code: null };
  } catch (error) {
    if (error instanceof ValidationError) {
      return { ok: false, code: error.issues[0]?.code ?? 'inbox_account_unproven' };
    }
    throw error;
  }
}

/** Whether `kind` sends through a Meta connection. */
export function isMetaChannelKind(kind: string): kind is MetaKind {
  return isMetaKind(kind);
}

// ---------- WhatsApp templates (TINB2S10) ----------

/** One mirrored template of a WhatsApp channel, as `inbox.whatsapp.templates.list` answers it. */
export interface ChannelTemplate {
  name: string;
  language: string;
  status: string;
  category: string | null;
  components: Json[];
  externalId: string | null;
  rejectionReason: string | null;
  syncedAt: string;
}

/** The tenant's WhatsApp channel with the id, or null (another kind, or no such channel). */
export async function readWhatsAppChannel(db: TenantDb, id: string): Promise<ChannelRow | null> {
  const row = await readChannel(db, id);
  return row?.kind === 'whatsapp' ? row : null;
}

/** The mirrored templates of the tenant's channel `channelId`, by name and language. */
export async function listChannelTemplates(
  db: TenantDb,
  channelId: string,
): Promise<ChannelTemplate[]> {
  const rows = await db.read((tx) =>
    tx.query<{
      name: string;
      language: string;
      status: string;
      category: string | null;
      components: Json[] | null;
      external_id: string | null;
      rejection_reason: string | null;
      synced_at: Date;
    }>(
      `select name, language, status, category, components, external_id, rejection_reason,
              synced_at
         from tenant.inbox_wa_templates
        where tenant_id = $1::uuid and channel_id = $2::uuid
        order by name, language`,
      [tx.tenantId, channelId],
    ),
  );
  return rows.map((r) => ({
    name: r.name,
    language: r.language,
    status: r.status,
    category: r.category,
    components: Array.isArray(r.components) ? r.components : [],
    externalId: r.external_id,
    rejectionReason: r.rejection_reason,
    syncedAt: r.synced_at.toISOString(),
  }));
}

/**
 * Queues the template sync of a WhatsApp channel (`job.inbox.whatsapp.templates.sync
 * { channelId }`, TINB2S07's job) with its audit row, at most `MAX_TEMPLATE_SYNCS_PER_HOUR` an
 * hour per channel (counted through `countRequest` before anything is written; `rate_limited`).
 */
export async function queueTemplatesSync(
  db: TenantDb,
  actor: Actor,
  channelId: string,
): Promise<void> {
  const decision = await countRequest(
    authDb(),
    'auth',
    `inbox-wa-templates-sync:${db.tenantId}:${channelId}`,
    { window: 3600, max: MAX_TEMPLATE_SYNCS_PER_HOUR },
  );
  if (!decision.allowed) refuse([{ path: 'channelId', code: 'rate_limited' }]);
  await commitChange(db, {
    actor,
    action: TEMPLATES_SYNC_ACTION,
    object: { kind: 'inbox_channel', id: channelId },
    authorize: async () => {},
    validate: async (tx) => {
      const found = await tx.query(
        `select id from tenant.inbox_channels
          where tenant_id = $1::uuid and id = $2::uuid and kind = 'whatsapp'`,
        [tx.tenantId, channelId],
      );
      if (found.length === 0) throw new ChannelNotFoundError();
    },
    apply: async () => {},
    audit: () => ({ queued: true }),
    events: () => [jobEvent(INBOX_WA_TEMPLATES_SYNC_JOB, { channelId } as unknown as Json)],
  });
}
