// The website chat's service (docs/design/part-36.md 4.3, 13 L2 and L6; autobuild/SPEC.md QINB.30,
// QINB.31, QINB.35): a visitor starts (or resumes) a session, posts messages and files and reads
// their conversation. No HTTP here: the open routes of TINB2S18 (`routes/inbox-widget.ts`) are a
// thin layer over `startSession`, `post` and `listMessages`, and answer every refusal with the one
// refusal of `inbox/refusal.ts`.
//
// Every call is tied to one tenant and one widget channel, and the tenant id never comes from the
// request:
//   - `startSession` by the channel's public key: `inbox_route_find('widget', key)` names the
//     tenant (only an active one) and the channel;
//   - `postMessage` and `listMessages` by the token: its unproven tenant and channel ids name the
//     one channel whose signing secret then proves the token or not, and the route of that
//     channel's key must still name that tenant and channel.
// Then the tenant must be active with `inbox.core` and `inbox.widget`, the channel a widget channel
// `active`, and the request's origin one of the channel's allowed origins. Each call opens exactly
// one secret box (the channel's, or the dummy box of `inbox/refusal.ts` when no channel is known)
// and checks one signature (with the channel's secret or a dummy one), whatever happens next. A
// token is good only while its session row is neither revoked nor expired, for its channel and
// tenant, and from the origin the session started on. Every refusal is the one code
// `inbox_widget_refused`; a limit is `inbox_widget_limited` (`limits.ts`).
//
// The features are those the billing state leaves (`tenantAllowance`), as in the app's own API: a
// chat is begun by a stranger, so while one of its features is taken away no session starts or
// resumes, no message or file is taken and nothing is listed. That is `inbox_widget_closed`, told only
// after the origin and the key (or the token and its session) were found good; the visitor reads that
// the chat is closed and never why. A feature the tenant does not have at all stays the one refusal.
//
// A visitor's message is staged with `stageInbound` like every channel's; its sender is the
// session's visitor id with the name, email and phone the visitor gave in the start form (the first
// message confirms them, and `resolveLead` makes the email and phone the lead's keys then), never
// anything taken from message text. The conversation is read back through the inbox's records
// (`inboxRecords`): only the session's own conversation, only messages whose delivery row is
// `stored` (inbound) or `sent`, `delivered`, `read` (outbound), only the authors `customer`,
// `member` and `ai`, and only their body, author kind and time.
//
// Ported from the owner's repository (`packages/channels/widget/src/server/service.ts`, see
// THIRD_PARTY.md) without its realtime, config, pre-chat and photo parts: sessions in
// `tenant.inbox_widget_sessions` through `commitChange`, the channel through the channel store and
// the route claim, the secret from the channel's box, the counters of `countRequest`, the message
// through `stageInbound` and the history through `inboxRecords`, all reused (docs/DECISIONS.md,
// TINB2S09).
//
// A visitor's file (TINB2S18) takes the signed direct upload of `files.uploadStart` and
// `files.uploadComplete`, not the source's multipart photo: `{ uploadStart }` is judged by
// `checkUploadStart`, writes a `tenant.file_objects` row `uploading` with `uploaded_by` null and
// lists its id in the session's `pending_files` (at most 3) in one `commitChange`, and answers the
// object store's signed link; no byte passes through the API. Sending the `fileId` runs
// `completeUpload` (size, hash and first bytes, then `scanning` with `files.scan` queued in one
// change, or `failed` with the bytes removed) only for a file of the session's `pending_files`, and
// stages the message with the file as a `storage` attachment, which `inbox.media.fetch` attaches.
// An upload start counts as a message for the per-session limit, and is refused like anything else
// when the workspace has no room for the file under its storage limit (`visitorRoom`, TINB4S08g).
import { randomBytes } from 'node:crypto';
import { type Actor, commitChange, getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { type ObjectStore, objectStore } from '../../adapters/object-store.ts';
import { checkUploadStart, completeUpload } from '../../files/complete.ts';
import { tenantAllowance } from '../../middleware/allowance.ts';
import { UPLOAD_LINK_SECONDS } from '../../procedures/files.ts';
import { defaultUsageWriter, UsageCounters, writeUsage } from '../../usage.ts';
import type { InboundAttachment, NormalizedInbound } from '../channels/contract.ts';
import { type ChannelRow, readChannel } from '../channels/store.ts';
import { InboxBindingError, inboxRecords } from '../records.ts';
import { checkSignature, DUMMY_SIGNING_SECRET, openInboxBox } from '../refusal.ts';
import { stageInbound } from '../stage.ts';
import { visitorLimits, visitorRoom, type WorkspaceRow } from '../storage.ts';
import {
  isWidgetKey,
  readWidgetSettings,
  WIDGET_ROUTE_KIND,
  type WidgetChannelSettings,
  widgetGreeting,
  widgetSigningSecret,
} from './connection.ts';
import {
  WIDGET_CLOSED,
  WIDGET_LIMITED,
  WIDGET_LIST_LIMIT,
  WIDGET_REFUSED,
  WIDGET_VISIBLE_AUTHORS,
  type WidgetListedMessage,
  WidgetListQuery,
  WidgetMessageBody,
  type WidgetMessagesAnswer,
  type WidgetOutcome,
  type WidgetPostAnswer,
  WidgetPostRequest,
  type WidgetSessionAnswer,
  WidgetSessionBody,
  type WidgetUploadAnswer,
  type WidgetUploadStartBody,
} from './contract.ts';
import { countWidgetMessage, countWidgetSession } from './limits.ts';
import { isOriginAllowed, normalizeOrigin } from './origins.ts';
import {
  hashIp,
  peekWidgetToken,
  signWidgetToken,
  verifyWidgetToken,
  WIDGET_TOKEN_TTL_SECONDS,
  type WidgetTokenClaims,
} from './token.ts';

/** The most started uploads one session holds (`pending_files`, TINB2S01). */
export const WIDGET_MAX_PENDING_FILES = 3;

/** The features a tenant needs for its widget channels to take visitors. */
export const WIDGET_FEATURES = ['inbox.core', 'inbox.widget'] as const;

/** `startSession`: the body the visitor sent, with the request's `Origin` and client address. */
export interface StartSessionInput {
  key: unknown;
  origin: string | null;
  /** The client address (`clientIp` of `middleware/client-ip.ts`); only its keyed hash is kept. */
  address: string | null;
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  /** The token of an earlier session on this site, to resume it. */
  token?: unknown;
}

/** `postMessage`: the token, the request's `Origin` and the body. */
export interface PostMessageInput {
  token: unknown;
  origin: string | null;
  text?: unknown;
  fileId?: unknown;
}

/** `post`: the token, the request's `Origin` and the body as sent (a message or an upload start). */
export interface PostInput {
  token: unknown;
  origin: string | null;
  body: unknown;
}

/** `listMessages`: the token, the request's `Origin` and the cursor of the answer before. */
export interface ListMessagesInput {
  token: unknown;
  origin: string | null;
  after?: unknown;
}

export interface WidgetService {
  startSession(input: StartSessionInput): Promise<WidgetOutcome<WidgetSessionAnswer>>;
  postMessage(input: PostMessageInput): Promise<WidgetOutcome<WidgetPostAnswer>>;
  /** `POST /api/inbox/widget/messages`: an upload start or a message (with a started upload). */
  post(input: PostInput): Promise<WidgetOutcome<WidgetPostAnswer | WidgetUploadAnswer>>;
  listMessages(input: ListMessagesInput): Promise<WidgetOutcome<WidgetMessagesAnswer>>;
}

export interface WidgetServiceOptions {
  /** The clock of tokens and session expiry; default the real time. */
  now?: () => Date;
  /** The object store of uploads; default the active one (`objectStore`). */
  store?: () => ObjectStore | null;
}

const REFUSED = { ok: false, code: WIDGET_REFUSED } as const;
const CLOSED = { ok: false, code: WIDGET_CLOSED } as const;
const limited = (retryAfter: number | null): WidgetOutcome<never> => ({
  ok: false,
  code: WIDGET_LIMITED,
  retryAfter: Math.max(1, retryAfter ?? 1),
});
const ok = <T>(value: T): WidgetOutcome<T> => ({ ok: true, value });

const actorOf = (requestId: string): Actor => ({ userId: null, staffId: null, requestId });

/** A widget channel of an active tenant with the widget's features. */
interface FoundChannel {
  tenantId: string;
  db: TenantDb;
  channel: ChannelRow;
  settings: WidgetChannelSettings;
  /** The tenant's runtime row, for the limits of an upload. */
  runtime: WorkspaceRow;
  /** The billing state takes one of the widget's features away: the chat takes nobody for now. */
  closed: boolean;
}

type SessionRow = {
  id: string;
  channel_id: string;
  visitor_id: string;
  origin: string;
  profile: Record<string, unknown> | null;
  expires_at: Date;
  revoked_at: Date | null;
  pending_files: string[];
};

interface Authed extends FoundChannel {
  session: SessionRow;
}

/** Thrown inside a change to roll it back with nothing written. */
class Unchanged extends Error {
  constructor() {
    super('inbox widget: unchanged');
    this.name = 'Unchanged';
  }
}

const VISIBLE_AT = `to_char(%s at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const atKey = (column: string): string => VISIBLE_AT.replace('%s', column);
const CURSOR =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)\|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

/** A place in a conversation: the time a message became visible and its id. */
interface Position {
  at: string;
  id: string;
}

const encodeCursor = (p: Position): string => Buffer.from(`${p.at}|${p.id}`).toString('base64url');

function decodeCursor(cursor: string | undefined): Position | null {
  if (cursor === undefined || cursor === '' || !/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
  const match = CURSOR.exec(Buffer.from(cursor, 'base64url').toString('utf8'));
  return match ? { at: match[1] as string, id: match[2] as string } : null;
}

/** Orders two positions: the time (fixed-width UTC text), then the id. */
function compare(a: Position, b: Position): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
}

/** The website chat's service. */
export function createWidgetService(options: WidgetServiceOptions = {}): WidgetService {
  const clock = options.now ?? (() => new Date());
  const storeOf = options.store ?? objectStore;

  /**
   * The widget channel `channelId` of `tenantId`, when both may take visitors; else null. `closed`
   * when only the billing state keeps them from it.
   */
  async function loadChannel(tenantId: string, channelId: string): Promise<FoundChannel | null> {
    const runtime = await platformApi().tenant_runtime(tenantId);
    if (runtime?.status !== 'active') return null;
    if (!WIDGET_FEATURES.every((key) => runtime.features.includes(key))) return null;
    const db = getTenantDb(tenantId);
    const [channel, { features }] = await Promise.all([
      readChannel(db, channelId),
      tenantAllowance(tenantId, runtime),
    ]);
    if (channel?.kind !== 'widget' || channel.status !== 'active') return null;
    const closed = !WIDGET_FEATURES.every((key) => features.includes(key));
    const settings = readWidgetSettings(channel.settings);
    return { tenantId, db, channel, settings, runtime, closed };
  }

  /** The channel's signing secret, opening exactly one box (the dummy one when none is known). */
  function secretOf(found: FoundChannel | null): string | null {
    const secrets = openInboxBox(
      found?.tenantId ?? null,
      found === null
        ? null
        : {
            id: found.channel.id,
            kind: 'widget',
            externalId: found.channel.externalId,
            settings: found.channel.settings,
            secretBox: found.channel.secretBox,
          },
    );
    return found === null ? null : widgetSigningSecret(secrets);
  }

  /** One signature check, with the channel's secret or a dummy one; null without a secret. */
  async function proveToken(
    secret: string | null,
    token: unknown,
    now: Date,
  ): Promise<WidgetTokenClaims | null> {
    const claims = await checkSignature(() =>
      verifyWidgetToken(secret ?? DUMMY_SIGNING_SECRET, token, now),
    );
    // The dummy secret is no secret: nothing it "proves" counts.
    return secret === null ? null : claims;
  }

  function issue(found: FoundChannel, secret: string, sessionId: string, expiresAt: Date): string {
    return signWidgetToken(secret, {
      sid: sessionId,
      cid: found.channel.id,
      tid: found.tenantId,
      exp: Math.floor(expiresAt.getTime() / 1000),
    });
  }

  async function readSession(db: TenantDb, sessionId: string): Promise<SessionRow | null> {
    const [row] = await db.read((tx) =>
      tx.query<SessionRow>(
        `select id::text, channel_id::text, visitor_id, origin, profile, expires_at, revoked_at,
                pending_files::text[] as pending_files
           from tenant.inbox_widget_sessions where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, sessionId],
      ),
    );
    return row ?? null;
  }

  /** Whether `session` is live for `found`'s channel and the request's origin at `now`. */
  const isLive = (
    session: SessionRow | null,
    found: FoundChannel,
    origin: string,
    now: Date,
  ): session is SessionRow =>
    session !== null &&
    session.channel_id === found.channel.id &&
    session.revoked_at === null &&
    new Date(session.expires_at).getTime() > now.getTime() &&
    session.origin === origin;

  /**
   * The channel and the live session a token names, from an allowed origin; null for anything
   * else. Opens one box and checks one signature on every path.
   */
  async function authed(token: unknown, origin: string | null, now: Date): Promise<Authed | null> {
    const named = peekWidgetToken(token);
    let found = named === null ? null : await loadChannel(named.tid, named.cid);
    if (found !== null && named !== null) {
      // The channel's key must still route to this very tenant and channel.
      const route = await platformApi().inbox_route_find(
        WIDGET_ROUTE_KIND,
        found.channel.externalId,
      );
      if (route?.tenantId !== named.tid || route.channelId !== named.cid) found = null;
    }
    const secret = secretOf(found);
    const claims = await proveToken(secret, token, now);
    if (found === null || claims === null) return null;
    if (claims.tid !== found.tenantId || claims.cid !== found.channel.id) return null;
    const requestOrigin = normalizeOrigin(origin);
    if (requestOrigin === null || !isOriginAllowed(requestOrigin, found.settings.allowedOrigins)) {
      return null;
    }
    const session = await readSession(found.db, claims.sid);
    if (!isLive(session, found, requestOrigin, now)) return null;
    return { ...found, session };
  }

  /** The profile of a session: the name, email and phone the visitor gave, as text. */
  function profileOf(session: SessionRow): { name?: string; email?: string; phone?: string } {
    const stored = session.profile ?? {};
    const text = (key: string): string | undefined => {
      const value = stored[key];
      return typeof value === 'string' && value.length > 0 ? value : undefined;
    };
    const out: { name?: string; email?: string; phone?: string } = {};
    const name = text('name');
    const email = text('email');
    const phone = text('phone');
    if (name !== undefined) out.name = name;
    if (email !== undefined) out.email = email;
    if (phone !== undefined) out.phone = phone;
    return out;
  }

  /** Resumes `sessionId` when it is live for the channel and origin; its expiry slides. */
  async function resume(
    found: FoundChannel,
    sessionId: string,
    origin: string,
    now: Date,
    expiresAt: Date,
  ): Promise<boolean> {
    const session = await readSession(found.db, sessionId);
    if (!isLive(session, found, origin, now)) return false;
    try {
      await commitChange(found.db, {
        actor: actorOf('inbox.widget.session'),
        action: 'inbox.widget.session.resume',
        object: { kind: 'inbox_widget_session', id: sessionId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const updated = await tx.query(
            `update tenant.inbox_widget_sessions
                set expires_at = $5::timestamptz, last_seen_at = $4::timestamptz
              where tenant_id = $1::uuid and id = $2::uuid and channel_id = $3::uuid
                and origin = $6 and revoked_at is null and expires_at > $4::timestamptz
              returning id`,
            [tx.tenantId, sessionId, found.channel.id, now, expiresAt, origin],
          );
          // Revoked or expired meanwhile: nothing is written, a new session starts.
          if (updated.length === 0) throw new Unchanged();
        },
        audit: () => ({ channelId: found.channel.id }),
        events: () => [
          {
            topic: 'inbox.widget.session.resume',
            payload: { channelId: found.channel.id, sessionId },
          },
        ],
      });
      return true;
    } catch (error) {
      if (error instanceof Unchanged) return false;
      throw error;
    }
  }

  async function startSession(
    input: StartSessionInput,
  ): Promise<WidgetOutcome<WidgetSessionAnswer>> {
    const now = clock();
    const body = WidgetSessionBody.safeParse(
      definedOf({
        key: input.key,
        token: input.token,
        name: input.name,
        email: input.email,
        phone: input.phone,
      }),
    );
    let found: FoundChannel | null = null;
    if (body.success && isWidgetKey(body.data.key)) {
      const route = await platformApi().inbox_route_find(WIDGET_ROUTE_KIND, body.data.key);
      if (route !== null) {
        found = await loadChannel(route.tenantId, route.channelId);
        if (found !== null && found.channel.externalId !== body.data.key) found = null;
      }
    }
    const secret = secretOf(found);
    const claims = await proveToken(secret, body.success ? body.data.token : undefined, now);
    if (!body.success || found === null || secret === null) return REFUSED;
    const target: FoundChannel = found;
    const origin = normalizeOrigin(input.origin);
    if (origin === null || !isOriginAllowed(origin, target.settings.allowedOrigins)) return REFUSED;
    if (target.closed) return CLOSED;
    const expiresAt = new Date(now.getTime() + WIDGET_TOKEN_TTL_SECONDS * 1000);
    const greeting = widgetGreeting(target.settings);

    // A token of this very channel whose session is live on this site resumes it. Any other
    // token (another channel's, a forged, expired or revoked one) starts a new session.
    if (
      claims !== null &&
      claims.tid === target.tenantId &&
      claims.cid === target.channel.id &&
      (await resume(target, claims.sid, origin, now, expiresAt))
    ) {
      return ok({
        token: issue(target, secret, claims.sid, expiresAt),
        greeting,
        expiresAt: expiresAt.toISOString(),
        resumed: true,
      });
    }

    // A request without an address is not counted, as the sign-in and the open routes' limiter do
    // (`routeLimiter`): one bucket for all of them would let ten visitors lock out the rest.
    const address = normalizeAddress(input.address);
    const ipHash = address === null ? null : hashIp(secret, address);
    if (ipHash !== null) {
      const decision = await countWidgetSession(body.data.key, ipHash);
      if (!decision.allowed) return limited(decision.retryAfter);
    }

    const sessionId = newId();
    const visitorId = `v_${randomBytes(16).toString('base64url')}`;
    const profile = definedOf({
      name: body.data.name,
      email: body.data.email,
      phone: body.data.phone,
    });
    await commitChange(target.db, {
      actor: actorOf('inbox.widget.session'),
      action: 'inbox.widget.session.start',
      object: { kind: 'inbox_widget_session', id: sessionId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(
          `insert into tenant.inbox_widget_sessions
             (tenant_id, id, channel_id, visitor_id, origin, ip_hash, profile, expires_at,
              last_seen_at)
           values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::jsonb, $8::timestamptz,
                   $9::timestamptz)`,
          [
            tx.tenantId,
            sessionId,
            target.channel.id,
            visitorId,
            origin,
            ipHash,
            JSON.stringify(profile),
            expiresAt,
            now,
          ],
        );
      },
      // Never the address, the origin or what the visitor gave: the field names only.
      audit: () => ({ channelId: target.channel.id, profile: Object.keys(profile).sort() }),
      events: () => [
        {
          topic: 'inbox.widget.session.start',
          payload: { channelId: target.channel.id, sessionId },
        },
      ],
    });
    return ok({
      token: issue(target, secret, sessionId, expiresAt),
      greeting,
      expiresAt: expiresAt.toISOString(),
      resumed: false,
    });
  }

  /** The stored upload `fileId` of the tenant as an attachment, when it passed its checks. */
  async function attachmentOf(db: TenantDb, fileId: string): Promise<InboundAttachment | null> {
    const [file] = await db.read((tx) =>
      tx.query<{ name: string; content_type: string; size: string | number }>(
        `select name, content_type, size from tenant.file_objects
          where tenant_id = $1::uuid and id = $2::uuid and deleted_at is null
            and status in ('scanning', 'clean')`,
        [tx.tenantId, fileId],
      ),
    );
    if (!file) return null;
    return {
      kind: file.content_type.startsWith('image/') ? 'image' : 'file',
      mimeType: file.content_type,
      fileName: file.name,
      sizeBytes: Number(file.size),
      source: { type: 'storage', fileId },
    };
  }

  /**
   * Completes the session's started upload `fileId` when it is still `uploading`: the checks of
   * `files.uploadComplete`, in a change that also requires the session to be live and to hold the
   * file; bytes that are not what was announced make it `failed`, removed from `pending_files`.
   * True when the file is (or already was) past its upload.
   */
  async function completeSessionUpload(auth: Authed, fileId: string, now: Date): Promise<boolean> {
    const [file] = await auth.db.read((tx) =>
      tx.query<{ id: string; size: string | number; content_type: string; sha256: string | null }>(
        `select id::text as id, size, content_type, sha256 from tenant.file_objects
          where tenant_id = $1::uuid and id = $2::uuid and kind = 'attachment'
            and uploaded_by is null and status = 'uploading' and deleted_at is null`,
        [tx.tenantId, fileId],
      ),
    );
    // Not unfinished: `attachmentOf` decides whether it can be sent.
    if (!file) return true;
    const store = storeOf();
    if (store === null) return false;
    const sessionId = auth.session.id;
    const completed = await completeUpload(auth.db, actorOf('inbox.widget.upload'), store, file, {
      uploadedBy: null,
      guard: async (tx) => {
        const held = await tx.query(
          `select id from tenant.inbox_widget_sessions
              where tenant_id = $1::uuid and id = $2::uuid and revoked_at is null
                and expires_at > $3::timestamptz and $4::uuid = any(pending_files)`,
          [tx.tenantId, sessionId, now, fileId],
        );
        return held.length > 0;
      },
      onFailed: async (tx) => {
        await tx.query(
          `update tenant.inbox_widget_sessions
                set pending_files = array_remove(pending_files, $3::uuid)
              where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, sessionId, fileId],
        );
      },
    });
    return completed.ok;
  }

  /** Starts the upload of a file for the session: the row, the session's hold, the signed link. */
  async function startUpload(
    auth: Authed,
    upload: WidgetUploadStartBody['uploadStart'],
    now: Date,
  ): Promise<WidgetOutcome<WidgetUploadAnswer>> {
    const decision = await countWidgetMessage(auth.tenantId, auth.session.id);
    if (!decision.allowed) return limited(decision.retryAfter);
    const checked = checkUploadStart({
      name: upload.name,
      contentType: upload.type,
      size: upload.size,
    });
    const store = storeOf();
    if ('refused' in checked || store === null) return REFUSED;
    const { name, contentType } = checked;
    const sha256 = upload.sha256.toLowerCase();
    const sessionId = auth.session.id;
    const fileId = newId();
    const limits = await visitorLimits(auth.tenantId, auth.runtime);
    const usage = new UsageCounters();
    try {
      await commitChange(auth.db, {
        actor: actorOf('inbox.widget.upload'),
        action: 'inbox.widget.upload.start',
        object: { kind: 'file', id: fileId },
        authorize: async () => {},
        validate: async (tx) => {
          if (!(await visitorRoom(tx, limits, upload.size, usage))) throw new Unchanged();
        },
        apply: async (tx) => {
          // The live session holds at most `WIDGET_MAX_PENDING_FILES` started uploads.
          const held = await tx.query(
            `update tenant.inbox_widget_sessions
                set pending_files = array_append(pending_files, $3::uuid),
                    last_seen_at = $4::timestamptz
              where tenant_id = $1::uuid and id = $2::uuid and revoked_at is null
                and expires_at > $4::timestamptz and cardinality(pending_files) < $5
              returning id`,
            [tx.tenantId, sessionId, fileId, now, WIDGET_MAX_PENDING_FILES],
          );
          if (held.length === 0) throw new Unchanged();
          // The announced hash is kept to be compared with what the store holds on sending.
          await tx.query(
            `insert into tenant.file_objects
               (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by)
             values ($1::uuid, $2::uuid, 'attachment', $3, $4, $5::bigint, $6, 'uploading',
                     null)`,
            [tx.tenantId, fileId, name, contentType, upload.size, sha256],
          );
        },
        audit: () => ({
          fileId,
          channelId: auth.channel.id,
          sessionId,
          size: upload.size,
          contentType,
        }),
        events: () => [{ topic: 'files.upload.started', payload: { fileId } }],
      });
    } catch (error) {
      if (error instanceof Unchanged) return REFUSED;
      throw error;
    }
    // What the limits only observed; a failed write is logged and refuses nothing.
    await writeUsage(defaultUsageWriter, auth.tenantId, usage);
    const signed = await store.signUpload({
      tenantId: auth.tenantId,
      fileId,
      contentType,
      size: upload.size,
      sha256,
      expiresInS: UPLOAD_LINK_SECONDS,
    });
    return ok({
      fileId,
      upload: { url: signed.url, method: signed.method, headers: signed.headers },
      expiresAt: signed.expiresAt,
    });
  }

  async function postMessage(input: PostMessageInput): Promise<WidgetOutcome<WidgetPostAnswer>> {
    const now = clock();
    const auth = await authed(input.token, input.origin, now);
    const body = WidgetMessageBody.safeParse(definedOf({ text: input.text, fileId: input.fileId }));
    if (auth === null || !body.success) return REFUSED;
    if (auth.closed) return CLOSED;
    return sendMessage(auth, body.data, now);
  }

  async function post(
    input: PostInput,
  ): Promise<WidgetOutcome<WidgetPostAnswer | WidgetUploadAnswer>> {
    const now = clock();
    const auth = await authed(input.token, input.origin, now);
    const body = WidgetPostRequest.safeParse(input.body);
    if (auth === null || !body.success) return REFUSED;
    if (auth.closed) return CLOSED;
    if ('uploadStart' in body.data) return startUpload(auth, body.data.uploadStart, now);
    return sendMessage(auth, body.data, now);
  }

  /** Stages the visitor's message (text, a started upload, or both) after the limit. */
  async function sendMessage(
    auth: Authed,
    data: WidgetMessageBody,
    now: Date,
  ): Promise<WidgetOutcome<WidgetPostAnswer>> {
    const decision = await countWidgetMessage(auth.tenantId, auth.session.id);
    if (!decision.allowed) return limited(decision.retryAfter);

    const fileId = data.fileId ?? null;
    const attachments: InboundAttachment[] = [];
    if (fileId !== null) {
      // Only a file this session started; another session's or tenant's id is refused.
      if (!auth.session.pending_files.includes(fileId)) return REFUSED;
      if (!(await completeSessionUpload(auth, fileId, now))) return REFUSED;
      const attachment = await attachmentOf(auth.db, fileId);
      if (attachment === null) return REFUSED;
      attachments.push(attachment);
    }
    const text = data.text && data.text.length > 0 ? data.text : null;
    const profile = profileOf(auth.session);
    const message: NormalizedInbound = {
      channel: 'widget',
      externalAccountId: auth.channel.externalId,
      externalMessageId: `${auth.session.id}:${newId()}`,
      externalThreadId: null,
      // The visitor's details from the start form only, never from the text.
      sender: {
        externalId: auth.session.visitor_id,
        displayName: profile.name ?? null,
        email: profile.email ?? null,
        phone: profile.phone ?? null,
      },
      sentAt: now.toISOString(),
      kind: text === null ? 'media' : 'text',
      text,
      attachments,
      location: null,
      interactiveReply: null,
      reaction: null,
      replyToExternalMessageId: null,
      email: null,
      metadata: {},
    };
    try {
      const staged = await stageInbound(auth.db, { id: auth.channel.id, kind: 'widget' }, message, {
        requestId: 'inbox.widget.message',
        // In the staging's transaction: the session is still live and holds the upload, so
        // a rotation or revocation at the same moment stages nothing.
        alsoApply: async (tx) => {
          const updated = await tx.query(
            `update tenant.inbox_widget_sessions
                  set last_message_at = $3::timestamptz, last_seen_at = $3::timestamptz,
                      pending_files = case when $4::uuid is null then pending_files
                                           else array_remove(pending_files, $4::uuid) end
                where tenant_id = $1::uuid and id = $2::uuid and revoked_at is null
                  and expires_at > $3::timestamptz
                  and ($4::uuid is null or $4::uuid = any(pending_files))
                returning id`,
            [tx.tenantId, auth.session.id, now, fileId],
          );
          if (updated.length === 0) throw new Unchanged();
        },
      });
      return ok({ messageId: staged.messageId });
    } catch (error) {
      if (error instanceof Unchanged || error instanceof InboxBindingError) return REFUSED;
      throw error;
    }
  }

  /** The visitor's conversation on the channel: the open one, else the newest. */
  async function conversationOf(found: Authed): Promise<string | null> {
    const [row] = await found.db.read((tx) =>
      tx.query<{ conversation_id: string }>(
        `select t.conversation_id::text from tenant.inbox_identities i
           join tenant.inbox_threads t
             on t.tenant_id = i.tenant_id and t.identity_id = i.id and t.channel_id = i.channel_id
          where i.tenant_id = $1::uuid and i.channel_id = $2::uuid and i.external_id = $3
          order by (t.state = 'open') desc, t.created_at desc limit 1`,
        [tx.tenantId, found.channel.id, found.session.visitor_id],
      ),
    );
    return row?.conversation_id ?? null;
  }

  async function listMessages(
    input: ListMessagesInput,
  ): Promise<WidgetOutcome<WidgetMessagesAnswer>> {
    const now = clock();
    const auth = await authed(input.token, input.origin, now);
    const query = WidgetListQuery.safeParse(definedOf({ after: input.after }));
    if (auth === null || !query.success) return REFUSED;
    if (auth.closed) return CLOSED;
    const after = decodeCursor(query.data.after);
    const unchangedCursor = after === null ? '' : encodeCursor(after);
    const conversationId = await conversationOf(auth);
    if (conversationId === null) return ok({ items: [], cursor: unchangedCursor });

    const { rows, pending } = await auth.db.read(async (tx) => {
      // Visible: an inbound message once stored, an outbound one once sent; at the time it
      // became visible (received, sent), in that order.
      const rows = await tx.query<{ message_id: string; at: string }>(
        `select message_id::text, ${atKey('vis')} as at from (
           select message_id,
                  case when direction = 'in' then received_at else sent_at end as vis
             from tenant.inbox_messages
            where tenant_id = $1::uuid and conversation_id = $2::uuid
              and ((direction = 'in' and state = 'stored')
                or (direction = 'out' and state in ('sent', 'delivered', 'read')))) m
          where vis is not null
            and ($3::timestamptz is null or (vis, message_id) > ($3::timestamptz, $4::uuid))
          order by vis, message_id limit $5`,
        [tx.tenantId, conversationId, after?.at ?? null, after?.id ?? null, WIDGET_LIST_LIMIT],
      );
      // On its way: a reply queued or being sent, a message of the visitor staged and not yet
      // stored. The cursor never passes the earliest, so none is skipped once it is visible.
      const [pending] = await tx.query<{ at: string | null }>(
        `select ${atKey('min(t)')} as at from (
           select created_at as t from tenant.inbox_messages
            where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
              and state in ('queued', 'sending')
           union all
           select received_at from tenant.inbox_messages
            where tenant_id = $1::uuid and channel_id = $3::uuid and direction = 'in'
              and state = 'staged' and payload -> 'sender' ->> 'externalId' = $4) p`,
        [tx.tenantId, conversationId, auth.channel.id, auth.session.visitor_id],
      );
      return { rows, pending: pending?.at ?? null };
    });

    let items: WidgetListedMessage[] = [];
    if (rows.length > 0) {
      let records: Awaited<ReturnType<typeof inboxRecords>>;
      try {
        records = await inboxRecords(auth.tenantId);
      } catch (error) {
        if (error instanceof InboxBindingError) return REFUSED;
        throw error;
      }
      const binding = records.bindings.inbox_message;
      const f = binding.fields;
      const found = await records.store.getMany(
        binding.typeId,
        rows.map((row) => row.message_id),
      );
      const byId = new Map(found.map((record) => [record.id, record]));
      items = rows.flatMap((row): WidgetListedMessage[] => {
        const record = byId.get(row.message_id);
        if (!record || record.values[f.conversation] !== conversationId) return [];
        const author = record.values[f.author];
        if (!(WIDGET_VISIBLE_AUTHORS as readonly unknown[]).includes(author)) return [];
        const body = record.values[f.body];
        const sentAt = record.values[f.sent_at];
        return [
          {
            id: record.id,
            author: author as WidgetListedMessage['author'],
            body: typeof body === 'string' ? body : '',
            at: typeof sentAt === 'string' && sentAt.length > 0 ? sentAt : row.at,
          },
        ];
      });
    }

    const last = rows.at(-1);
    let cursor: Position | null = last ? { at: last.at, id: last.message_id } : after;
    if (pending !== null && cursor !== null) {
      const bound = { at: pending, id: NIL_UUID };
      if (compare(cursor, bound) > 0) {
        cursor = after !== null && compare(after, bound) > 0 ? after : bound;
      }
    }
    return ok({ items, cursor: cursor === null ? '' : encodeCursor(cursor) });
  }

  return { startSession, postMessage, post, listMessages };
}

/** The client address as kept for its hash: trimmed, at most 64 characters, or null. */
function normalizeAddress(address: string | null): string | null {
  if (typeof address !== 'string') return null;
  const trimmed = address.trim();
  return trimmed === '' ? null : trimmed.slice(0, 64);
}

/** `value` without its `undefined` members, so a strict shape reads only what was given. */
function definedOf(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined));
}
