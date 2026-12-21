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
// Secrets are write-only: the values are held only between the input and `sealChannelSecrets`;
// rows, answers, audit rows, events and errors carry the secret names alone. A box is sealed for
// the row as it is stored (`channelBoxOwner`: id, kind, account and settings), so a change of the
// settings opens the box with the old owner and seals it again for the new one, and a changed
// mail server host needs its password again: a kept password never follows a mailbox to another
// server.
import type { JsonObject } from '@erp/config';
import {
  type Actor,
  commitChange,
  OUTBOX_SOURCE,
  PlatformApiError,
  platformApi,
  resolveTenant,
  type TenantDb,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type CheckSettings, checkSocketHost, EgressError, normalizePattern } from '@erp/egress';
import { z } from 'zod';
import { MailSocketError } from '../../adapters/mail-socket.ts';
import { scrubError } from '../../adapters/scrub.ts';
import { SecretsUnavailableError } from '../../connectors/secret-box.ts';
import { readBinding } from '../binding.ts';
import {
  type EmailChannelSettings,
  emailChannelSettingsSchema,
  IMAP_SETTINGS_PORTS,
  SMTP_SETTINGS_PORTS,
} from '../email/config.ts';
import { checkChannelMail, EMAIL_SECRET_NAMES, EmailChannelSecrets } from '../email/mailbox.ts';
import { MAX_CHANNELS_PER_TENANT } from '../limits.ts';
import type { ChannelKind } from './contract.ts';
import { openChannelSecrets, sealChannelSecrets } from './secrets.ts';
import { testChannelSecret } from './test/adapter.ts';
import { TEST_CHANNEL_SECRET_NAME, TEST_SECRET_MIN_LENGTH } from './test/webhook.ts';

/** The kinds an administrator adds today, each with its own feature key. */
export const CHANNEL_KIND_FEATURES = {
  email: 'inbox.email',
  test: 'inbox.test',
} as const satisfies Partial<Record<ChannelKind, string>>;
export type ManagedKind = keyof typeof CHANNEL_KIND_FEATURES;
const isManaged = (kind: string): kind is ManagedKind => Object.hasOwn(CHANNEL_KIND_FEATURES, kind);

/** The secret names of each kind. */
export const CHANNEL_SECRET_NAMES: Record<ManagedKind, readonly string[]> = {
  email: EMAIL_SECRET_NAMES,
  test: [TEST_CHANNEL_SECRET_NAME],
};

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

/** The channel's `ai_mode` (migration 3620). */
export const CHANNEL_AI_MODES = ['off', 'draft', 'auto'] as const;
export type ChannelAiMode = (typeof CHANNEL_AI_MODES)[number];

/** One row of `tenant.inbox_channels`, its columns in camelCase. */
export interface ChannelRow {
  id: string;
  kind: ChannelKind;
  name: string;
  status: 'active' | 'paused' | 'error' | 'disabled';
  externalId: string;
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
}

/** What the procedures answer of a channel: the secret names, never a value or the box. */
export interface ChannelSummary {
  id: string;
  kind: ChannelKind;
  name: string;
  status: ChannelRow['status'];
  externalId: string;
  settings: JsonObject;
  secretNames: string[];
  lastOkAt: string | null;
  lastErrorCode: string | null;
  aiMode: ChannelAiMode;
  version: number;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS = `id::text, kind, name, status, external_id, settings, secret_box, secret_names,
  last_ok_at, last_error_code, ai_mode, version, created_at, updated_at`;

type ChannelSqlRow = {
  id: string;
  kind: ChannelKind;
  name: string;
  status: ChannelRow['status'];
  external_id: string;
  settings: JsonObject | null;
  secret_box: unknown;
  secret_names: string[] | null;
  last_ok_at: Date | null;
  last_error_code: string | null;
  ai_mode: ChannelAiMode;
  version: number;
  created_at: Date;
  updated_at: Date;
};

function toRow(r: ChannelSqlRow): ChannelRow {
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    status: r.status,
    externalId: r.external_id,
    settings: r.settings ?? {},
    secretBox: r.secret_box ?? null,
    secretNames: [...(r.secret_names ?? [])].sort(),
    lastOkAt: r.last_ok_at,
    lastErrorCode: r.last_error_code,
    aiMode: r.ai_mode,
    version: Number(r.version),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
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

/** The account id as stored: a mailbox address in lower case, a test account as given. */
function externalIdOf(kind: ManagedKind, given: string): string | null {
  if (kind === 'email') {
    const address = given.trim().toLowerCase();
    return emailAddress.safeParse(address).success ? address : null;
  }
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
  if (kind === 'test') {
    const empty = given === undefined || Object.keys(given).length === 0;
    return {
      settings: {},
      issues: empty ? [] : [{ path: 'settings', code: 'invalid_setting' }],
    };
  }
  const parsed = emailChannelSettingsSchema.safeParse(given ?? {});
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

/** Releases the tenant's route of the account; a failure is logged (codes only), never thrown. */
async function releaseRoute(tenantId: string, kind: string, externalId: string): Promise<void> {
  try {
    await platformApi().inbox_route_release(tenantId, kind, externalId);
  } catch (error) {
    console.error(`inbox: route_release_failed kind=${kind} ${scrubError(error)}`);
  }
}

// ---------- create ----------

export interface CreateChannelInput {
  kind: ManagedKind;
  name: string;
  externalId: string;
  settings?: Record<string, unknown> | undefined;
  secrets?: Record<string, string> | undefined;
}

/**
 * Adds a channel of a managed kind (the caller has checked the kind's feature key). Refused with
 * `ValidationError` when the inbox was never bound (`inbox_not_bound`), the input is invalid,
 * a mail server host is refused (`host`), the tenant has `MAX_CHANNELS_PER_TENANT` channels
 * (`inbox_channel_limit`) or the account is held already (`inbox_route_taken`). The route is
 * claimed before the row is written and released when the write fails.
 */
export async function createChannel(
  db: TenantDb,
  actor: Actor,
  input: CreateChannelInput,
): Promise<ChannelSummary> {
  const kind = input.kind;
  if (!isManaged(kind)) return refuse([{ path: 'kind', code: 'unknown_kind' }]);
  const binding = await readBinding(db);
  if (binding.stored === null) return refuse([{ path: 'inbox', code: 'inbox_not_bound' }]);

  const secrets = input.secrets ?? {};
  const externalId = externalIdOf(kind, input.externalId);
  const { settings, issues } = settingsOf(kind, input.settings);
  issues.unshift(...nameIssues(input.name));
  if (externalId === null) issues.push({ path: 'externalId', code: 'invalid_external_id' });
  issues.push(...secretIssues(kind, secrets, true));
  if (issues.length === 0 && kind === 'email') {
    issues.push(...(await hostIssues(settings as EmailChannelSettings)));
  }
  if (issues.length > 0 || externalId === null) return refuse(issues);
  if ((await channelCount(db)) >= MAX_CHANNELS_PER_TENANT) {
    return refuse([{ path: 'kind', code: 'inbox_channel_limit' }]);
  }

  const id = newId();
  const name = input.name.trim();
  const box = seal(db.tenantId, { id, kind, externalId, settings }, { ...secrets });
  const secretNames = Object.keys(secrets).sort();

  // 1. The route, before anything is written: another tenant's (or channel's) claim refuses.
  try {
    await platformApi().inbox_route_claim(db.tenantId, kind, externalId, id);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'ROUTE_TAKEN') {
      return refuse([{ path: 'externalId', code: 'inbox_route_taken' }]);
    }
    throw error;
  }

  // 2. The row; the route goes again when it is not written.
  try {
    return await commitChange(db, {
      actor,
      action: 'inbox.channels.create',
      object: { kind: 'inbox_channel', id },
      authorize: async () => {},
      validate: async (tx) => {
        // One create at a time per tenant, so the limit holds under concurrent calls.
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
      },
      apply: async (tx) => {
        await channelStoreHooks.beforeWrite?.('create', id);
        try {
          const [row] = await tx.query<ChannelSqlRow>(
            `insert into tenant.inbox_channels (tenant_id, id, kind, name, external_id, settings,
               secret_box, secret_names, created_by, updated_by)
             values ($1::uuid, $2::uuid, $3, $4, $5, $6::jsonb, $7::jsonb, $8::text[], $9::uuid,
               $9::uuid)
             returning ${COLUMNS}`,
            [
              tx.tenantId,
              id,
              kind,
              name,
              externalId,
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
      audit: () => ({ kind, externalId, settings: Object.keys(settings).sort(), secretNames }),
      events: () => [{ topic: 'inbox.channels.create', payload: { channelId: id, kind } }],
    });
  } catch (error) {
    await releaseRoute(db.tenantId, kind, externalId);
    throw error;
  }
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

/**
 * Changes a channel at its expected version. `settings` replaces the settings (checked with the
 * kind's schema; an email channel's hosts are checked again). A changed IMAP host needs
 * `imapPassword` and a changed SMTP host `smtpPassword` in the same call (`secret_required`).
 * Every kept secret is opened with the box's old owner and sealed again for the row as it will
 * be (`secrets_unavailable` when the old box does not open).
 */
export async function updateChannel(
  db: TenantDb,
  actor: Actor,
  input: UpdateChannelInput,
): Promise<ChannelSummary> {
  const row = await readChannel(db, input.id);
  if (row === null) throw new ChannelNotFoundError();
  if (row.version !== input.expectedVersion) throw new ChannelConflictError();
  const kind = row.kind;
  if (!isManaged(kind)) return refuse([{ path: 'kind', code: 'unknown_kind' }]);

  const secrets = input.secrets ?? {};
  const issues = [...nameIssues(input.name), ...secretIssues(kind, secrets, false)];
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
  if (issues.length > 0) refuse(issues);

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
  const status = input.status ?? row.status;
  const aiMode = input.aiMode ?? row.aiMode;
  const changed = [
    ...(name !== row.name ? ['name'] : []),
    ...(status !== row.status ? ['status'] : []),
    ...(aiMode !== row.aiMode ? ['aiMode'] : []),
  ];
  return commitChange(db, {
    actor,
    action: 'inbox.channels.update',
    object: { kind: 'inbox_channel', id: row.id },
    authorize: async () => {},
    validate: async (tx) => {
      const [current] = await tx.query<{ version: number }>(
        `select version from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid
           for update`,
        [tx.tenantId, row.id],
      );
      if (current === undefined) throw new ChannelNotFoundError();
      if (Number(current.version) !== input.expectedVersion) throw new ChannelConflictError();
    },
    apply: async (tx) => {
      await channelStoreHooks.beforeWrite?.('update', row.id);
      const [updated] = await tx.query<ChannelSqlRow>(
        `update tenant.inbox_channels
            set name = $3, status = $4, settings = $5::jsonb, secret_box = $6::jsonb,
                secret_names = $7::text[], ai_mode = $9, version = version + 1,
                updated_at = now(), updated_by = $8::uuid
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
          aiMode,
        ],
      );
      if (updated === undefined) throw new ChannelNotFoundError();
      return channelSummary(toRow(updated));
    },
    audit: () => ({ changed, settings: settingsChanged, secretsSet: given }),
    events: () => [{ topic: 'inbox.channels.update', payload: { channelId: row.id } }],
  });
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
      const [row] = await tx.query<{ kind: string; external_id: string }>(
        `delete from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid
          returning kind, external_id`,
        [tx.tenantId, id],
      );
      if (row === undefined) throw new ChannelNotFoundError();
      return { kind: row.kind, externalId: row.external_id };
    },
    audit: (row) => ({ kind: row.kind, externalId: row.externalId }),
    events: (row) => [
      { topic: 'inbox.channels.remove', payload: { channelId: id, kind: row.kind } },
    ],
  });
  // The row is gone: its route goes, unless it names another channel by now.
  let route: { tenantId: string; channelId: string } | null = null;
  try {
    route = await platformApi().inbox_route_find(gone.kind, gone.externalId);
  } catch (error) {
    console.error(`inbox: route_find_failed kind=${gone.kind} ${scrubError(error)}`);
  }
  if (route?.tenantId === db.tenantId && route.channelId === id) {
    await releaseRoute(db.tenantId, gone.kind, gone.externalId);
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
