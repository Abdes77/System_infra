// The email poll (docs/design/part-36.md D8, D9; autobuild/SPEC.md QINB.9 and the
// `inbox.channel.error` half of QINB.16): the schedule `inbox.email.poll` runs every 60 seconds for
// every tenant with `inbox.email` and reads, per email channel that is `active` (or `error`, to
// recover), the mail that arrived after its cursor:
//   - the channel's password is opened here, inside the job, with `openChannelSecrets` (D8), and
//     goes nowhere but the mailbox's sign-in;
//   - at most 50 messages and 15 seconds of work per run (`ctx.signal` watched); `again` when more
//     wait;
//   - each message is parsed, classified (auto-replies, bulk mail, bounces, no-reply senders, our
//     own sends, the business's own mail: written `skipped`, never ingested), normalized and
//     staged with `stageInbound`; the cursor (`uidvalidity`, `last_uid`) moves in the same
//     `commitChange` that stages or skips the message, so a run cut off anywhere loses nothing and
//     stores nothing twice (a message already staged, found by its Message-ID, moves the cursor
//     with the next change or the run's end);
//   - a new UIDVALIDITY (the server renumbered the folder) starts again from the messages of the
//     last 7 days; the Message-ID dedupe keeps them from being stored twice;
//   - a sign-in or connection failure sets the channel `error` with `last_error_code` (a code,
//     never a server's text); the change of state, and only the change, notifies the tenant's
//     administrators (`inbox.channel.error`) in the same change; the next good run sets `active`
//     and `last_ok_at`.
// The intermediate writes are `commitChange(ctx.db, …)`; the run ends with at most one
// `ctx.commit` (the channels' state, the cursors not yet written), none when nothing changed.
//
// The mailbox proof (TINB2S16; autobuild/SPEC.md QINB.36): a channel that is `unverified` holds no
// route and nothing of its mailbox is staged. While its token is valid, `proveMailbox` reads only
// the messages that arrived since the verification message was sent (from `verify_sent_at`, found
// by the Date search of a new UIDVALIDITY, at most the run's slice; the position is kept in the
// cursor) and looks for one from the platform's sender (`platformFrom()`) whose subject holds a
// token with the stored SHA-256 (compared in constant time). Found and not expired: the route is
// claimed (`inbox_route_claim`), then one change sets the channel `active`, clears the token and
// puts the cursor after that message, so nothing older is ever staged and the verification message
// is never staged. `ROUTE_TAKEN` keeps it `unverified` with `inbox_route_taken`. A channel that
// turns `unverified` while a run reads it stages nothing more (`ChannelUnverifiedError`).
//
// Ported from the owner's customer-support repository (THIRD_PARTY.md):
// `packages/channels/email/src/server/sync.ts` (`imapBatch`, `syncBatch`, `saveState`, `load`;
// Gmail and Graph left out) and `process.ts` (`processEmail`, `resolveThread`, `storedMessageId`,
// `uuidFrom`, `ownSentCopy`). The kept attachments of a customer's email (TINB2S08b) are written
// with `storeSystemAttachment` (`keepAttachments`) before the message is staged, and staged as
// references `{ type: 'storage', fileId }`; a message staged before stores nothing again.
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  type Actor,
  commitChange,
  type Json,
  type OutboxEvent,
  PlatformApiError,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { EgressError } from '@erp/egress';
import type { JobContext, JobResult } from '@erp/jobs';
import { platformFrom } from '../../adapters/email.ts';
import { MailSocketError } from '../../adapters/mail-socket.ts';
import { scrubError } from '../../adapters/scrub.ts';
import { SecretsUnavailableError } from '../../connectors/secret-box.ts';
import { INBOX_CHANNEL_ERROR } from '../../notifications/kinds.ts';
import { notifyAll } from '../../notifications/notify.ts';
import { tenantAdmins } from '../../tenant-admins.ts';
import { readBinding } from '../binding.ts';
import type { NormalizedInbound } from '../channels/contract.ts';
import { openChannelSecrets } from '../channels/secrets.ts';
import { ROUTE_TAKEN_CODE } from '../routes.ts';
import { stageInbound } from '../stage.ts';
import { channelLoopToken } from './adapter.ts';
import { domainOf, normalizeAddress } from './addresses.ts';
import { cleanBody } from './body/clean.ts';
import { classifyEmail, failedDmarc, replyAddressOf } from './classify.ts';
import { type EmailChannelSettings, emailChannelSettingsSchema } from './config.ts';
import {
  EmailChannelSecrets,
  type MailboxEntry,
  type MailboxPort,
  type MailboxState,
  openChannelMailbox,
} from './mailbox.ts';
import { type ParsedEmail, parseEmail } from './mime/parse.ts';
import { keepAttachments, selectAttachments, toInboundMessage } from './normalize.ts';
import { senderProven } from './sender-proof.ts';
import { threadKeyOf } from './thread.ts';

export const INBOX_EMAIL_POLL_JOB = 'inbox.email.poll';
/** How often the schedule runs. */
export const POLL_EVERY_SECONDS = 60;
/** The most messages one run reads (all channels of the tenant together). */
export const POLL_BATCH = 50;
/** The most time one run starts new work in. */
export const POLL_BUDGET_MS = 15_000;
/** How far back a folder with a new UIDVALIDITY is read again. */
export const RESTART_WINDOW_MS = 7 * 24 * 3600_000;
/** A good run writes `last_ok_at` when it is older than this (or something changed). */
export const LAST_OK_REFRESH_MS = 5 * 60_000;
/** When a run that left mail waiting runs again. */
export const AGAIN_AFTER_SECONDS = 1;
/** The messages listed (and downloaded) at a time, so the time budget is watched between them. */
const LIST_CHUNK = 10;
/** The messages without a usable date a probe of the 7-day restart looks past. */
const DATE_PROBE = 5;
/**
 * The longest Message-ID (In-Reply-To, References) kept as written, in UTF-8 bytes; a longer one
 * is kept as a digest of it. The ids are keys of unique btree indexes (`inbox_messages`,
 * `inbox_threads`), whose entries hold at most about 2.7 kB: a longer key fails the insert, and
 * so the message would hold the mailbox up for good.
 */
export const MAX_ID_BYTES = 900;

/** The event of a message written `skipped` (as the ingest writes it for its own skips). */
export const INBOX_MESSAGE_SKIPPED = 'inbox.message.skipped';
/** The event of the run's last change: the channels whose state was written. */
export const INBOX_EMAIL_POLLED = 'inbox.email.polled';

/** Why a message was written `skipped` (the row's `error_code`). */
export type SkipCode =
  | 'auto_reply'
  | 'bulk'
  | 'no_reply_sender'
  | 'read_receipt'
  | 'bounce'
  | 'own_send'
  | 'loop'
  | 'internal'
  | 'ignored_sender'
  | 'unreadable'
  | 'too_large'
  | 'rejected';

/** The position of a channel in its folder (`tenant.inbox_channels.cursor`). */
export interface EmailCursor {
  uidvalidity: string;
  last_uid: number;
}

/**
 * Test seam: `afterMessage`, when set, is called after each message's change (or after a message
 * that needed none) with the channel and the UID; a test sets it to throw to cut a run off there.
 */
export const pollHooks: { afterMessage: ((channelId: string, uid: number) => unknown) | null } = {
  afterMessage: null,
};

export interface PollOptions {
  /** The time of receipt and of the 7-day window; default the system clock. */
  clock?: () => Date;
  /** The most messages of the run; default POLL_BATCH. */
  batch?: number;
  /** The time budget in milliseconds; default POLL_BUDGET_MS. */
  budgetMs?: number;
}

/** A row of `tenant.inbox_channels` as the poll reads it. */
interface ChannelRow extends ProofChannel {
  status: string;
  lastOkAt: string | null;
}

interface Counts {
  staged: number;
  skipped: number;
  read: number;
}

/** What one channel's poll came to. `cursor` is a position no change of the run has written. */
type ChannelOutcome =
  | ({ channel: ChannelRow; ok: true; more: boolean; cursor: EmailCursor | null } & Counts)
  | ({ channel: ChannelRow; ok: false; code: string; cursor: EmailCursor | null } & Counts);

/** The handler of `inbox.email.poll`. */
export async function pollEmail(ctx: JobContext, options: PollOptions = {}): Promise<JobResult> {
  const clock = options.clock ?? (() => new Date());
  const budget = options.budgetMs ?? POLL_BUDGET_MS;
  const started = Date.now();
  const outOfTime = () => ctx.signal.aborted || Date.now() - started >= budget;
  // A tenant that never bound its inbox stages nothing: its mail waits in the mailbox.
  const binding = await readBinding(ctx.db);
  const typeId = binding.stored?.inbox_message.typeId;
  if (!typeId) return;
  const channels = await loadChannels(ctx.db);
  if (channels.length === 0) return;

  const outcomes: ChannelOutcome[] = [];
  let left = Math.max(1, options.batch ?? POLL_BATCH);
  let more = false;
  for (const channel of channels) {
    if (outOfTime() || left <= 0) {
      more = true;
      break;
    }
    // A mailbox not proven yet: only the verification message is looked for, nothing is staged.
    if (channel.status === 'unverified') {
      const proof = await proveMailbox(ctx.db, ctx.actor, channel, {
        clock,
        outOfTime,
        batch: left,
      });
      left -= proof.read;
      if (proof.more) more = true;
      continue;
    }
    const outcome = await pollChannel(ctx, channel, typeId, {
      clock,
      outOfTime,
      batch: left,
    });
    outcomes.push(outcome);
    left -= outcome.read;
    if (outcome.ok && outcome.more) more = true;
  }
  await finishRun(ctx, outcomes, clock());
  return more ? { again: { afterSeconds: AGAIN_AFTER_SECONDS } } : undefined;
}

async function loadChannels(db: TenantDb): Promise<ChannelRow[]> {
  const rows = await db.read((tx) =>
    tx.query<{
      id: string;
      status: string;
      external_id: string;
      settings: unknown;
      secret_box: unknown;
      cursor: unknown;
      last_ok_at: string | null;
      last_error_code: string | null;
      verify_hash: string | null;
      verify_sent_at: Date | null;
      verify_expires_at: Date | null;
    }>(
      `select id, status, external_id, settings, secret_box, cursor,
              to_json(last_ok_at) #>> '{}' as last_ok_at, last_error_code,
              verify_hash, verify_sent_at, verify_expires_at
         from tenant.inbox_channels
        where tenant_id = $1::uuid and kind = 'email'
          and status in ('active', 'error', 'unverified')
        order by created_at, id`,
      [tx.tenantId],
    ),
  );
  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    externalId: row.external_id,
    settings: row.settings,
    secretBox: row.secret_box,
    cursor: row.cursor,
    lastOkAt: row.last_ok_at,
    lastErrorCode: row.last_error_code,
    verifyHash: row.verify_hash,
    verifySentAt: row.verify_sent_at,
    verifyExpiresAt: row.verify_expires_at,
  }));
}

/** The stored cursor, or null when the channel has none yet (or it is not one of ours). */
export function parseCursor(value: unknown): EmailCursor | null {
  if (typeof value !== 'object' || value === null) return null;
  const { uidvalidity, last_uid: lastUid } = value as Record<string, unknown>;
  if (typeof uidvalidity !== 'string' || uidvalidity.length === 0) return null;
  if (typeof lastUid !== 'number' || !Number.isSafeInteger(lastUid) || lastUid < 0) return null;
  return { uidvalidity, last_uid: lastUid };
}

/**
 * The code a mail failure is stored with, or null when the error is not one (a database error
 * fails the run instead). Never the error's text.
 */
export function mailErrorCode(error: unknown): string | null {
  if (error instanceof MailSocketError) return `${error.protocol}_${error.code}`;
  if (error instanceof EgressError) return `mail_host_${error.code}`;
  if (error instanceof SecretsUnavailableError) return 'secrets_unavailable';
  return null;
}

interface PollDeps {
  clock: () => Date;
  outOfTime: () => boolean;
  batch: number;
}

async function pollChannel(
  ctx: JobContext,
  channel: ChannelRow,
  typeId: string,
  deps: PollDeps,
): Promise<ChannelOutcome> {
  const counts: Counts = { staged: 0, skipped: 0, read: 0 };
  const failed = (code: string, cursor: EmailCursor | null = null): ChannelOutcome => ({
    channel,
    ok: false,
    code,
    cursor,
    ...counts,
  });
  const settings = emailChannelSettingsSchema.safeParse(channel.settings);
  if (!settings.success) return failed('settings_invalid');
  let secrets: EmailChannelSecrets;
  try {
    const opened = EmailChannelSecrets.safeParse(
      openChannelSecrets(ctx.tenantId, {
        id: channel.id,
        kind: 'email',
        externalId: channel.externalId,
        settings: channel.settings,
        secretBox: channel.secretBox,
      }),
    );
    if (!opened.success) return failed('secrets_invalid');
    secrets = opened.data;
  } catch (error) {
    const code = mailErrorCode(error);
    if (code === null) throw error;
    return failed(code);
  }
  let mailbox: MailboxPort;
  try {
    mailbox = await openChannelMailbox(settings.data, secrets);
  } catch (error) {
    const code = mailErrorCode(error);
    if (code === null) throw error;
    return failed(code);
  }
  const progress: { cursor: EmailCursor | null } = { cursor: null };
  try {
    const { more } = await readMailbox(ctx, channel, settings.data, mailbox, typeId, deps, {
      counts,
      progress,
    });
    return { channel, ok: true, more, cursor: progress.cursor, ...counts };
  } catch (error) {
    // The channel turned `unverified` (a new mail server) while this run read it: nothing more
    // of it is staged, and its state is the proof's.
    if (error instanceof ChannelUnverifiedError) {
      return { channel, ok: true, more: false, cursor: null, ...counts };
    }
    const code = mailErrorCode(error);
    if (code === null) throw error;
    return failed(code, progress.cursor);
  } finally {
    await mailbox.close().catch(() => {});
  }
}

/** The inbox address of a channel: its external id, else its IMAP user. */
function inboxOf(channel: ChannelRow, settings: EmailChannelSettings): string {
  return (
    normalizeAddress(channel.externalId) ??
    normalizeAddress(settings.imap.username) ??
    channel.externalId.toLowerCase()
  );
}

/**
 * Reads the new mail of the open mailbox (the source's `imapBatch`): from the stored cursor; a new
 * channel starts at the folder's next message (old mail is never answered); a new UIDVALIDITY
 * starts at the messages of the last 7 days. `run.progress.cursor` is the position reached that
 * no change has written yet.
 */
async function readMailbox(
  ctx: JobContext,
  channel: ChannelRow,
  settings: EmailChannelSettings,
  mailbox: MailboxPort,
  typeId: string,
  deps: PollDeps,
  run: { counts: Counts; progress: { cursor: EmailCursor | null } },
): Promise<{ more: boolean }> {
  const state = await mailbox.open(settings.folder);
  const stored = parseCursor(channel.cursor);
  if (stored === null) {
    run.progress.cursor = {
      uidvalidity: state.uidValidity,
      last_uid: Math.max(0, state.uidNext - 1),
    };
    return { more: false };
  }
  let cursor = stored;
  if (stored.uidvalidity !== state.uidValidity) {
    const since = deps.clock().getTime() - RESTART_WINDOW_MS;
    cursor = {
      uidvalidity: state.uidValidity,
      last_uid: await restartAfter(mailbox, state, since, deps.outOfTime),
    };
    run.progress.cursor = cursor;
  }
  const context: ProcessContext = {
    db: ctx.db,
    actor: ctx.actor,
    channelId: channel.id,
    inbox: inboxOf(channel, settings),
    imapHost: settings.imap.host,
    loopToken: channelLoopToken({ channelId: channel.id, settings: channel.settings }),
  };
  while (run.counts.read < deps.batch) {
    if (deps.outOfTime()) return { more: true };
    const entries = await mailbox.listAfter(
      cursor.last_uid,
      Math.min(LIST_CHUNK, deps.batch - run.counts.read),
    );
    if (entries.length === 0) return { more: false };
    for (const entry of entries) {
      if (deps.outOfTime()) return { more: true };
      const next: EmailCursor = { uidvalidity: cursor.uidvalidity, last_uid: entry.uid };
      const wrote = await takeMessage(ctx, channel.id, typeId, mailbox, entry, next, {
        context,
        counts: run.counts,
        receivedAt: deps.clock(),
      });
      cursor = next;
      run.progress.cursor = wrote ? null : next;
      run.counts.read += 1;
      pollHooks.afterMessage?.(channel.id, entry.uid);
    }
  }
  return { more: cursor.last_uid < state.uidNext - 1 };
}

/** The time of a raw message's Date header (its header section only), or null. */
function dateOfRaw(raw: Uint8Array): number | null {
  const text = Buffer.from(raw.subarray(0, Math.min(raw.byteLength, 256 * 1024))).toString(
    'latin1',
  );
  const end = text.search(/\r?\n\r?\n/);
  const head = (end < 0 ? text : text.slice(0, end)).replace(/\r?\n[ \t]+/g, ' ');
  for (const line of head.split(/\r?\n/)) {
    const match = /^date\s*:\s*(.*)$/i.exec(line);
    if (match) {
      const time = Date.parse(match[1] ?? '');
      return Number.isNaN(time) ? null : time;
    }
  }
  return null;
}

/**
 * The UID to read on from after a new UIDVALIDITY: the last message older than `since`, found by
 * a binary search over the UIDs (UIDs follow arrival, so dates rise with them); 0 when the first
 * dated message is recent. A probe looks past up to DATE_PROBE messages without a usable date
 * (over 10 MiB, no or an unreadable Date header) to the next dated one, so one such message at
 * the start of the folder does not make the poll read the whole folder again; when none of them
 * has a date the probe counts as recent, so the search errs towards reading more (the Message-ID
 * dedupe drops what was stored before).
 */
async function restartAfter(
  mailbox: MailboxPort,
  state: MailboxState,
  since: number,
  outOfTime: () => boolean,
): Promise<number> {
  // The UID of the first dated message with a UID of `from` or more, when it is older than `since`.
  const oldFrom = async (from: number): Promise<number | null> => {
    let after = Math.max(0, from - 1);
    for (let probe = 0; probe < DATE_PROBE; probe += 1) {
      const [next] = await mailbox.listAfter(after, 1);
      if (next === undefined) return null;
      after = next.uid;
      if (next.tooLarge) continue;
      const message = await mailbox.fetch(next.uid);
      if (message?.raw == null) continue;
      const date = dateOfRaw(message.raw);
      if (date === null) continue;
      return date < since ? next.uid : null;
    }
    return null;
  };
  const first = await oldFrom(1);
  if (first === null) return 0;
  // Invariant: `lo` is an old message; every message above `hi` is recent.
  let lo = first;
  let hi = Math.max(first, state.uidNext - 1);
  for (let step = 0; lo < hi && step < 64 && !outOfTime(); step += 1) {
    const mid = Math.floor((lo + hi + 1) / 2);
    const found = await oldFrom(mid);
    if (found === null) hi = mid - 1;
    else lo = Math.min(Math.max(found, mid), hi);
  }
  return lo;
}

interface TakeRun {
  context: ProcessContext;
  counts: Counts;
  receivedAt: Date;
}

/**
 * Stages or skips one listed message with the cursor at its UID in the same change. Returns
 * whether a change was written (false: the message was staged before, or is gone).
 */
async function takeMessage(
  ctx: JobContext,
  channelId: string,
  typeId: string,
  mailbox: MailboxPort,
  entry: MailboxEntry,
  next: EmailCursor,
  run: TakeRun,
): Promise<boolean> {
  const moveCursor = async (tx: TenantWriteTx) => {
    await refuseUnverified(tx, channelId);
    await writeCursor(tx, channelId, next);
  };
  const skip = (externalId: string, code: SkipCode) =>
    stageSkipped(ctx, { channelId, typeId, externalId, code, alsoApply: moveCursor }, run.counts);
  const inbox = run.context.inbox;
  if (entry.tooLarge) {
    return skip(
      fallbackMessageId(`${next.uidvalidity}:${entry.uid}:${entry.size}`, inbox),
      'too_large',
    );
  }
  const fetched = await mailbox.fetch(entry.uid);
  if (fetched === null) return false;
  if (fetched.raw === null) {
    return skip(
      fallbackMessageId(`${next.uidvalidity}:${entry.uid}:${entry.size}`, inbox),
      'too_large',
    );
  }
  const outcome = await processEmail(run.context, {
    raw: fetched.raw,
    uidValidity: next.uidvalidity,
    uid: entry.uid,
    receivedAt: run.receivedAt,
  });
  if (outcome.kind === 'skip') return skip(outcome.externalId, outcome.code);
  if (outcome.kind === 'seen') return false;
  try {
    const staged = await stageInbound(ctx.db, { id: channelId, kind: 'email' }, outcome.message, {
      requestId: ctx.actor.requestId,
      alsoApply: moveCursor,
    });
    if (staged.duplicate) return false;
    run.counts.staged += 1;
    return true;
  } catch (error) {
    // A message the contract refuses for good (an address that is not one, too large to keep)
    // is kept as skipped, so it never holds the mailbox up.
    if (error instanceof ValidationError && !isUnknownChannel(error)) {
      return skip(outcome.message.externalMessageId, 'rejected');
    }
    throw error;
  }
}

function isUnknownChannel(error: ValidationError): boolean {
  return error.issues.some((issue) => issue.code === 'unknown_channel');
}

/** A channel the poll was staging for is `unverified` now: the change is rolled back. */
export class ChannelUnverifiedError extends Error {
  constructor() {
    super('inbox channel is unverified');
    this.name = 'ChannelUnverifiedError';
  }
}

/**
 * Throws `ChannelUnverifiedError` when the channel is `unverified`, inside the change that stages
 * one of its messages. The row is read `for share`, so an update that makes it `unverified` either
 * commits first (and this refuses) or waits for this change.
 */
async function refuseUnverified(tx: TenantWriteTx, channelId: string): Promise<void> {
  const [row] = await tx.query<{ status: string }>(
    `select status from tenant.inbox_channels
      where tenant_id = $1::uuid and id = $2::uuid for share`,
    [tx.tenantId, channelId],
  );
  if (row?.status === 'unverified') throw new ChannelUnverifiedError();
}

/** Moves the channel's cursor forward (never back within one UIDVALIDITY). */
async function writeCursor(tx: TenantWriteTx, channelId: string, cursor: EmailCursor) {
  await tx.query(
    `update tenant.inbox_channels
        set cursor = jsonb_build_object('uidvalidity', $3::text, 'last_uid', $4::bigint)
      where tenant_id = $1::uuid and id = $2::uuid and kind = 'email'
        and (cursor ->> 'uidvalidity' is distinct from $3::text
             or coalesce((cursor ->> 'last_uid')::bigint, -1) < $4::bigint)`,
    [tx.tenantId, channelId, cursor.uidvalidity, cursor.last_uid],
  );
}

/** The message id staged (or skipped) before for the provider id on the channel, if any. */
async function stagedBefore(db: TenantDb, channelId: string, externalId: string): Promise<boolean> {
  const [row] = await db.read((tx) =>
    tx.query<{ message_id: string }>(
      `select message_id from tenant.inbox_messages
        where tenant_id = $1::uuid and channel_id = $2::uuid and direction = 'in'
          and external_id = $3`,
      [tx.tenantId, channelId, externalId],
    ),
  );
  return row !== undefined;
}

/**
 * Writes a message that is not ingested: a row `skipped` with the reason in `error_code`, no
 * payload, no record, and the caller's cursor in the same change. A provider id written before
 * writes nothing (false).
 */
async function stageSkipped(
  ctx: JobContext,
  input: {
    channelId: string;
    typeId: string;
    externalId: string;
    code: SkipCode;
    alsoApply: (tx: TenantWriteTx) => Promise<void>;
  },
  counts: Counts,
): Promise<boolean> {
  if (await stagedBefore(ctx.db, input.channelId, input.externalId)) return false;
  const messageId = newId();
  const inserted = await commitChange(ctx.db, {
    actor: { userId: null, staffId: null, requestId: ctx.actor.requestId },
    action: 'inbox.message.skip',
    object: { kind: 'inbox_message', id: messageId },
    authorize: async () => {},
    validate: async (tx) => {
      const [row] = await tx.query<{ kind: string }>(
        'select kind from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, input.channelId],
      );
      if (row?.kind !== 'email') {
        throw new ValidationError([{ path: 'channel', code: 'unknown_channel' }]);
      }
    },
    apply: async (tx) => {
      const rows = await tx.query(
        `insert into tenant.inbox_messages
           (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
            external_id, command_id, error_code, received_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'in', 'skipped',
                 $6, $7::uuid, $8, now())
         on conflict (tenant_id, channel_id, direction, external_id)
           where external_id is not null do nothing
         returning message_id`,
        [
          tx.tenantId,
          messageId,
          input.typeId,
          newId(),
          input.channelId,
          input.externalId,
          newId(),
          input.code,
        ],
      );
      await input.alsoApply(tx);
      return rows.length > 0;
    },
    audit: (fresh) => ({ channelId: input.channelId, kind: 'email', code: input.code, fresh }),
    events: (fresh): OutboxEvent[] =>
      fresh
        ? [{ topic: INBOX_MESSAGE_SKIPPED, payload: { messageId } }]
        : [{ topic: INBOX_EMAIL_POLLED, payload: { channels: [input.channelId] } }],
  });
  if (inserted) counts.skipped += 1;
  return true;
}

/** The state of each polled channel, in the run's one `ctx.commit` (none when nothing changed). */
async function finishRun(ctx: JobContext, outcomes: ChannelOutcome[], now: Date): Promise<void> {
  const writes = outcomes.filter((o) => needsWrite(o, now));
  if (writes.length === 0) return;
  // The administrators are read before the change, only when a channel may turn `error` now (its
  // state as read inside the change decides; the reconcile may have set it meanwhile).
  const turning = writes.some((o) => !o.ok);
  const admins = turning ? (await tenantAdmins(ctx.tenantId)).map((a) => a.userId) : [];
  await ctx.commit({
    actor: ctx.actor,
    action: 'inbox.email.poll',
    object: { kind: 'inbox_email_poll', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const changed: { channelId: string; status: string; code: string | null }[] = [];
      for (const outcome of writes) {
        const channelId = outcome.channel.id;
        const [row] = await tx.query<{ status: string; last_error_code: string | null }>(
          `select status, last_error_code from tenant.inbox_channels
            where tenant_id = $1::uuid and id = $2::uuid and kind = 'email' for update`,
          [tx.tenantId, channelId],
        );
        if (!row) continue;
        // It turned `unverified` (a new mail server) during the run: its cursor and state are
        // the proof's now.
        if (row.status === 'unverified') continue;
        if (outcome.cursor) await writeCursor(tx, channelId, outcome.cursor);
        // An administrator paused or disabled it meanwhile: its state stays theirs.
        if (row.status !== 'active' && row.status !== 'error') continue;
        // Another tenant holds its address (the reconcile set `inbox_route_taken`): its state
        // stays the reconcile's, whose successful claim alone sets it `active` again (TINB2S15b).
        if (isRouteTaken(row.status, row.last_error_code)) continue;
        if (outcome.ok) {
          await tx.query(
            `update tenant.inbox_channels
                set status = 'active', last_ok_at = now(), last_error_code = null,
                    updated_at = case when status <> 'active' then now() else updated_at end
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, channelId],
          );
          changed.push({ channelId, status: 'active', code: null });
          continue;
        }
        await tx.query(
          `update tenant.inbox_channels
              set status = 'error', last_error_code = $3,
                  updated_at = case when status <> 'error' then now() else updated_at end
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, channelId, outcome.code],
        );
        changed.push({ channelId, status: 'error', code: outcome.code });
        if (row.status !== 'error') {
          await notifyAll(tx, {
            kind: INBOX_CHANNEL_ERROR.key,
            userIds: admins,
            subject: { channelId, code: outcome.code },
          });
        }
      }
      return changed;
    },
    audit: (changed) => ({ channels: changed as unknown as Json }),
    events: (changed) => [
      { topic: INBOX_EMAIL_POLLED, payload: { channels: changed.map((c) => c.channelId) } },
    ],
  });
}

/** Whether the reconcile found the channel's address held by another tenant. */
function isRouteTaken(status: string, lastErrorCode: string | null): boolean {
  return status === 'error' && lastErrorCode === ROUTE_TAKEN_CODE;
}

function needsWrite(outcome: ChannelOutcome, now: Date): boolean {
  if (outcome.cursor !== null) return true;
  const { channel } = outcome;
  // Only the cursor of a channel whose route is taken is the poll's to write.
  if (isRouteTaken(channel.status, channel.lastErrorCode)) return false;
  if (!outcome.ok) return channel.status !== 'error' || channel.lastErrorCode !== outcome.code;
  if (channel.status !== 'active' || channel.lastOkAt === null) return true;
  if (outcome.staged + outcome.skipped > 0) return true;
  const lastOk = Date.parse(channel.lastOkAt);
  return Number.isNaN(lastOk) || now.getTime() - lastOk >= LAST_OK_REFRESH_MS;
}

// ---- the mailbox proof (TINB2S16) ----

/** How long a verification token is valid. */
export const VERIFY_TTL_MS = 24 * 3600_000;
/** How far before `verify_sent_at` the search for the verification message starts (clock skew). */
export const VERIFY_SKEW_MS = 10 * 60_000;
/** A token in a subject: 128 random bits in base64url, in square brackets. */
const TOKEN_IN_SUBJECT = /\[([A-Za-z0-9_-]{22})\]/g;

/** The SHA-256 of a verification token, as `verify_hash` stores it (hex). */
export function verifyTokenHash(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Whether a token's hash is the stored one, compared in constant time. */
function sameHash(candidate: string, stored: string): boolean {
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(stored, 'hex');
  return a.byteLength === 32 && b.byteLength === 32 && timingSafeEqual(a, b);
}

/** The address of the platform's sender (EMAIL_FROM), lower case. */
export function platformSenderAddress(): string {
  const from = platformFrom().trim();
  const bracketed = /<([^<>]+)>\s*$/.exec(from);
  return (bracketed?.[1] ?? from).trim().toLowerCase();
}

/** What the proof reads of a channel row. */
export interface ProofChannel {
  id: string;
  externalId: string;
  settings: unknown;
  secretBox: unknown;
  cursor: unknown;
  lastErrorCode: string | null;
  verifyHash: string | null;
  verifySentAt: Date | null;
  verifyExpiresAt: Date | null;
}

/**
 * What a proof came to: `verified` (the route is claimed and the channel `active`), `taken` (the
 * token was found but another tenant or channel holds the address), `pending` (not found yet, or
 * the mailbox failed), `expired` (no valid token: nothing was read). `read` counts the messages
 * listed, `more` says messages wait beyond the slice.
 */
export interface ProofOutcome {
  state: 'verified' | 'taken' | 'pending' | 'expired';
  read: number;
  more: boolean;
}

export interface ProofDeps {
  clock: () => Date;
  outOfTime: () => boolean;
  batch: number;
}

/** Whether the channel has a token that is valid at `now`. */
export function hasValidToken(channel: ProofChannel, now: Date): boolean {
  return (
    channel.verifyHash !== null &&
    channel.verifySentAt !== null &&
    channel.verifyExpiresAt !== null &&
    now.getTime() < channel.verifyExpiresAt.getTime()
  );
}

/**
 * Looks for the channel's verification message in its own mailbox and, found while the token is
 * valid, claims the route and sets the channel `active` (see the head of this file). Talks to the
 * mail server with no transaction open; the writes come after the mailbox is closed.
 */
export async function proveMailbox(
  db: TenantDb,
  actor: Actor,
  channel: ProofChannel,
  deps: ProofDeps,
): Promise<ProofOutcome> {
  const none: ProofOutcome = { state: 'expired', read: 0, more: false };
  if (!hasValidToken(channel, deps.clock())) return none;
  const hash = channel.verifyHash as string;
  const sentAt = (channel.verifySentAt as Date).getTime();
  const pending = (read: number, more: boolean): ProofOutcome => ({
    state: 'pending',
    read,
    more,
  });

  const settings = emailChannelSettingsSchema.safeParse(channel.settings);
  if (!settings.success) {
    await recordProof(db, actor, channel, hash, { code: 'settings_invalid' });
    return pending(0, false);
  }
  let mailbox: MailboxPort;
  try {
    const opened = EmailChannelSecrets.safeParse(
      openChannelSecrets(db.tenantId, {
        id: channel.id,
        kind: 'email',
        externalId: channel.externalId,
        settings: channel.settings,
        secretBox: channel.secretBox,
      }),
    );
    if (!opened.success) {
      await recordProof(db, actor, channel, hash, { code: 'secrets_invalid' });
      return pending(0, false);
    }
    mailbox = await openChannelMailbox(settings.data, opened.data);
  } catch (error) {
    const code = mailErrorCode(error);
    if (code === null) throw error;
    await recordProof(db, actor, channel, hash, { code });
    return pending(0, false);
  }

  let read = 0;
  let more = false;
  let found: number | null = null;
  let position: EmailCursor;
  try {
    const state = await mailbox.open(settings.data.folder);
    const stored = parseCursor(channel.cursor);
    position =
      stored !== null && stored.uidvalidity === state.uidValidity
        ? stored
        : {
            uidvalidity: state.uidValidity,
            last_uid: await restartAfter(mailbox, state, sentAt - VERIFY_SKEW_MS, deps.outOfTime),
          };
    scan: while (read < deps.batch) {
      if (deps.outOfTime()) {
        more = true;
        break;
      }
      const entries = await mailbox.listAfter(
        position.last_uid,
        Math.min(LIST_CHUNK, deps.batch - read),
      );
      if (entries.length === 0) break;
      for (const entry of entries) {
        if (deps.outOfTime()) {
          more = true;
          break scan;
        }
        read += 1;
        if (!entry.tooLarge && (await holdsToken(mailbox, entry.uid, hash))) {
          found = entry.uid;
          break scan;
        }
        position = { uidvalidity: position.uidvalidity, last_uid: entry.uid };
      }
    }
    if (found === null && read >= deps.batch) more = position.last_uid < state.uidNext - 1;
  } catch (error) {
    const code = mailErrorCode(error);
    if (code === null) throw error;
    await recordProof(db, actor, channel, hash, { code });
    return pending(read, false);
  } finally {
    await mailbox.close().catch(() => {});
  }

  if (found === null) {
    await recordProof(db, actor, channel, hash, { code: null, cursor: position });
    return pending(read, more);
  }
  // The token proves the mailbox only while it is valid.
  if (!hasValidToken(channel, deps.clock())) return { state: 'expired', read, more: false };
  try {
    await platformApi().inbox_route_claim(db.tenantId, 'email', channel.externalId, channel.id);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'ROUTE_TAKEN') {
      // The message stays ahead of the cursor: the next run (or a check) claims again.
      await recordProof(db, actor, channel, hash, {
        code: ROUTE_TAKEN_CODE,
        cursor: { uidvalidity: position.uidvalidity, last_uid: found - 1 },
      });
      return { state: 'taken', read, more: false };
    }
    throw error;
  }
  const after: EmailCursor = { uidvalidity: position.uidvalidity, last_uid: found };
  let outcome: { activated: boolean; status: string | null };
  try {
    outcome = await commitChange(db, {
      actor,
      action: 'inbox.channels.verify',
      object: { kind: 'inbox_channel', id: channel.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const updated = await tx.query(
          `update tenant.inbox_channels
              set status = 'active', verify_hash = null, verify_sent_at = null,
                  verify_expires_at = null, last_error_code = null, last_ok_at = now(),
                  cursor = jsonb_build_object('uidvalidity', $4::text, 'last_uid', $5::bigint),
                  updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid and kind = 'email'
              and status = 'unverified' and verify_hash = $3
              and settings -> 'imap' = $6::jsonb
            returning id`,
          [
            tx.tenantId,
            channel.id,
            hash,
            after.uidvalidity,
            after.last_uid,
            // Only the mailbox this proof read: an IMAP change meanwhile proves nothing here.
            JSON.stringify((channel.settings as { imap?: unknown }).imap ?? null),
          ],
        );
        if (updated.length > 0) return { activated: true, status: 'active' };
        const [row] = await tx.query<{ status: string }>(
          'select status from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid',
          [tx.tenantId, channel.id],
        );
        return { activated: false, status: row?.status ?? null };
      },
      audit: (o) => ({ state: o.activated ? 'verified' : 'stale' }),
      events: (o) => [
        {
          topic: 'inbox.channels.verify',
          payload: { channelId: channel.id, state: o.activated ? 'verified' : 'stale' },
        },
      ],
    });
  } catch (error) {
    await releaseClaim(db.tenantId, channel);
    throw error;
  }
  if (outcome.activated) {
    // Claimed again (a no-op while it is ours): the daily reconcile releases the route of a
    // channel it still reads as `unverified`, which may fall between the claim and the change.
    try {
      await platformApi().inbox_route_claim(db.tenantId, 'email', channel.externalId, channel.id);
    } catch (error) {
      // The reconcile claims for an active channel without its route, or says who holds it.
      console.error(`inbox: route_claim_failed kind=email ${scrubError(error)}`);
    }
    return { state: 'verified', read, more: false };
  }
  // Another proof activated it meanwhile: the route is its. Otherwise (a new token, a new server,
  // the row removed) the claim of this stale proof goes again.
  if (outcome.status !== null && outcome.status !== 'unverified') {
    return { state: 'verified', read, more: false };
  }
  await releaseClaim(db.tenantId, channel);
  return pending(read, false);
}

/** Releases the route this channel holds; a failure is logged (codes only), never thrown. */
async function releaseClaim(tenantId: string, channel: ProofChannel): Promise<void> {
  try {
    await platformApi().inbox_route_release_channel(
      tenantId,
      'email',
      channel.externalId,
      channel.id,
    );
  } catch (error) {
    console.error(`inbox: route_release_failed kind=email ${scrubError(error)}`);
  }
}

/** Whether the message is from the platform's sender with a token of the stored hash. */
async function holdsToken(mailbox: MailboxPort, uid: number, hash: string): Promise<boolean> {
  const message = await mailbox.fetch(uid);
  if (message?.raw == null) return false;
  let email: ParsedEmail;
  try {
    email = await parseEmail(message.raw);
  } catch {
    return false;
  }
  if (email.from?.address.trim().toLowerCase() !== platformSenderAddress()) return false;
  let match = false;
  for (const [, token] of email.subject.matchAll(TOKEN_IN_SUBJECT)) {
    // Every candidate is compared, so the time does not tell which one matched.
    if (token !== undefined && sameHash(verifyTokenHash(token), hash)) match = true;
  }
  return match;
}

/**
 * Writes what a proof run found that the row does not say yet: the error code (`null` clears a
 * mail failure) and the position of the search. Only while the row still waits for this token.
 */
async function recordProof(
  db: TenantDb,
  actor: Actor,
  channel: ProofChannel,
  hash: string,
  found: { code: string | null; cursor?: EmailCursor },
): Promise<void> {
  const stored = parseCursor(channel.cursor);
  const cursorMoved =
    found.cursor !== undefined &&
    (stored === null ||
      stored.uidvalidity !== found.cursor.uidvalidity ||
      stored.last_uid !== found.cursor.last_uid);
  if (!cursorMoved && channel.lastErrorCode === found.code) return;
  await commitChange(db, {
    actor,
    action: 'inbox.channels.verify',
    object: { kind: 'inbox_channel', id: channel.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `update tenant.inbox_channels
            set last_error_code = $4,
                cursor = case when $5::text is null then cursor
                              else jsonb_build_object('uidvalidity', $5::text,
                                                      'last_uid', $6::bigint) end
          where tenant_id = $1::uuid and id = $2::uuid and kind = 'email'
            and status = 'unverified' and verify_hash = $3`,
        [
          tx.tenantId,
          channel.id,
          hash,
          found.code,
          found.cursor?.uidvalidity ?? null,
          found.cursor?.last_uid ?? null,
        ],
      );
    },
    audit: () => ({
      state: found.code === ROUTE_TAKEN_CODE ? 'taken' : 'pending',
      code: found.code,
    }),
    events: () => [
      {
        topic: 'inbox.channels.verify',
        payload: {
          channelId: channel.id,
          state: found.code === ROUTE_TAKEN_CODE ? 'taken' : 'pending',
        },
      },
    ],
  });
}

// ---- one message: read, classify, thread (the source's `process.ts`) ----

export interface ProcessContext {
  readonly db: TenantDb;
  /** Who writes the email's attachments (`keepAttachments`): the run's system actor. */
  readonly actor: Actor;
  readonly channelId: string;
  /** The inbox address, lower case. */
  readonly inbox: string;
  /** The mailbox's server: whose word on a sender's proof is believed (`senderProven`). */
  readonly imapHost: string;
  /** The channel's loop token (`channelLoopToken`). */
  readonly loopToken: string;
}

export interface FetchedEmail {
  readonly raw: Uint8Array;
  readonly uidValidity: string;
  readonly uid: number;
  /** When the poll read it; the time of a message without a usable Date header. */
  readonly receivedAt: Date;
}

export type ProcessOutcome =
  | { readonly kind: 'stage'; readonly message: NormalizedInbound }
  | { readonly kind: 'skip'; readonly externalId: string; readonly code: SkipCode }
  /** Staged (or skipped) before: nothing is stored or staged again. */
  | { readonly kind: 'seen'; readonly externalId: string };

/** A stable UUID from text (the id of a message without a Message-ID). */
export function uuidFrom(text: string): string {
  const hash = createHash('sha256').update(text).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function fallbackMessageId(key: string, inbox: string): string {
  return `<missing-${uuidFrom(key)}@${domainOf(inbox) ?? 'localhost'}>`;
}

/** A Message-ID that fits the indexes as written, else a stable id made from a digest of it. */
function indexableId(id: string, inbox: string): string {
  if (Buffer.byteLength(id, 'utf8') <= MAX_ID_BYTES) return id;
  return `<long-${uuidFrom(id)}@${domainOf(inbox) ?? 'localhost'}>`;
}

/**
 * The email with every Message-ID it names (its own, In-Reply-To, References) short enough to be
 * stored and indexed (MAX_ID_BYTES). The digest is stable, so the message read again and the
 * replies that name it still find it.
 */
export function withIndexableIds(email: ParsedEmail, inbox: string): ParsedEmail {
  const fits = (id: string | null) => id === null || Buffer.byteLength(id, 'utf8') <= MAX_ID_BYTES;
  if (fits(email.messageId) && fits(email.inReplyTo) && email.references.every(fits)) return email;
  const references: string[] = [];
  for (const id of email.references) {
    const kept = indexableId(id, inbox);
    if (!references.includes(kept)) references.push(kept);
  }
  return {
    ...email,
    messageId: email.messageId === null ? null : indexableId(email.messageId, inbox),
    inReplyTo: email.inReplyTo === null ? null : indexableId(email.inReplyTo, inbox),
    references,
  };
}

/**
 * The id a message is stored under: its Message-ID, or one made from a digest of its bytes (not
 * from its UID, so a message without a Message-ID read again after a new UIDVALIDITY is still the
 * same message).
 */
export function storedMessageId(email: ParsedEmail, fetched: FetchedEmail, inbox: string): string {
  if (email.messageId !== null) return email.messageId;
  return fallbackMessageId(createHash('sha256').update(fetched.raw).digest('hex'), inbox);
}

/** The thread an email belongs to, and whether a conversation of the channel already has it. */
export interface ResolvedThread {
  readonly key: string | null;
  readonly known: boolean;
}

/**
 * The thread of a message: that of the newest message it answers that the channel holds (its
 * In-Reply-To, then its References from newest to oldest; our sends are held under their
 * Message-ID), else `threadKeyOf` (the root of its References, or its own id).
 */
export async function resolveThread(
  db: TenantDb,
  channelId: string,
  email: ParsedEmail,
): Promise<ResolvedThread> {
  const candidates: string[] = [];
  for (const id of [email.inReplyTo, ...[...email.references].reverse()]) {
    if (id !== null && !candidates.includes(id) && candidates.length < 30) candidates.push(id);
  }
  if (candidates.length > 0) {
    const rows = await db.read((tx) =>
      tx.query<{ external_id: string; thread: string | null }>(
        `select m.external_id, t.external_thread_id as thread
           from tenant.inbox_messages m
           join tenant.inbox_threads t
             on t.tenant_id = m.tenant_id and t.conversation_id = m.conversation_id
          where m.tenant_id = $1::uuid and m.channel_id = $2::uuid
            and m.external_id = any($3::text[])`,
        [tx.tenantId, channelId, candidates],
      ),
    );
    for (const id of candidates) {
      const row = rows.find((item) => item.external_id === id);
      if (row?.thread) return { key: row.thread, known: true };
    }
  }
  const key = threadKeyOf({
    providerThreadId: null,
    messageId: email.messageId,
    inReplyTo: email.inReplyTo,
    references: email.references,
  });
  if (key === null) return { key, known: false };
  const [existing] = await db.read((tx) =>
    tx.query<{ conversation_id: string }>(
      `select conversation_id from tenant.inbox_threads
        where tenant_id = $1::uuid and channel_id = $2::uuid and external_thread_id = $3
        limit 1`,
      [tx.tenantId, channelId, key],
    ),
  );
  return { key, known: existing !== undefined };
}

/**
 * Whether a message in the mailbox is a copy of one this channel sent, by its Message-ID: one of
 * our outbound messages or of their parts. (The source also matched the provider's id and the
 * words of a reply for its Sent folder, which this poll does not read.)
 */
export async function ownSentCopy(
  db: TenantDb,
  channelId: string,
  messageId: string,
): Promise<'message_id' | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ found: number }>(
      `select 1 as found from tenant.inbox_messages
        where tenant_id = $1::uuid and channel_id = $2::uuid and direction = 'out'
          and external_id = $3
       union all
       select 1 from tenant.inbox_message_parts p
         join tenant.inbox_messages m
           on m.tenant_id = p.tenant_id and m.message_id = p.message_id
        where p.tenant_id = $1::uuid and m.channel_id = $2::uuid and p.external_id = $3
       limit 1`,
      [tx.tenantId, channelId, messageId],
    ),
  );
  return row ? 'message_id' : null;
}

const skipOf = (externalId: string, code: SkipCode): ProcessOutcome => ({
  kind: 'skip',
  externalId,
  code,
});

/**
 * Reads and classifies one fetched email: a person writing to the business is normalized for
 * staging, everything else is a skip with its reason. Database failures are thrown (the run
 * fails and the cursor stays); an email that can never be read is a skip, so it cannot hold the
 * mailbox up.
 */
export async function processEmail(
  context: ProcessContext,
  fetched: FetchedEmail,
): Promise<ProcessOutcome> {
  let email: ParsedEmail;
  try {
    email = withIndexableIds(await parseEmail(fetched.raw), context.inbox);
  } catch {
    const digest = createHash('sha256').update(fetched.raw).digest('hex');
    return skipOf(fallbackMessageId(digest, context.inbox), 'unreadable');
  }
  const messageId = storedMessageId(email, fetched, context.inbox);
  const kind = classifyEmail(email, {
    inboxAddresses: [context.inbox],
    internalDomains: [],
    ignoredSenders: [],
    loopToken: context.loopToken,
  });
  switch (kind.kind) {
    case 'own_send':
    case 'loop':
    case 'ignored_sender':
      return skipOf(messageId, kind.kind);
    case 'bounce':
      return skipOf(messageId, 'bounce');
    // Mail from the business's own address or domain is never a customer's (From is not proven).
    case 'business':
      return skipOf(messageId, 'internal');
    case 'automatic':
      return skipOf(messageId, kind.reason);
    case 'customer':
      break;
  }
  // Our own send, back in the inbox with its headers rewritten (no loop marker).
  if ((await ownSentCopy(context.db, context.channelId, messageId)) !== null) {
    return skipOf(messageId, 'own_send');
  }
  const sender = replyAddressOf(email);
  if (sender === null) return skipOf(messageId, 'no_reply_sender');
  const thread = await resolveThread(context.db, context.channelId, email);
  // A message read again (a restart, a new UIDVALIDITY) writes no second copy of its files.
  if (await stagedBefore(context.db, context.channelId, messageId)) {
    return { kind: 'seen', externalId: messageId };
  }
  const kept = await keepAttachments(context.db, context.actor, selectAttachments(email));
  const message = toInboundMessage({
    email,
    inboxAddress: context.inbox,
    externalMessageId: messageId,
    threadKey: thread.key,
    sender,
    body: cleanBody(email),
    attachments: kept.attachments,
    notStored: kept.notStored,
    receivedAt: fetched.receivedAt,
    metadata: {
      uid: `${fetched.uidValidity}:${fetched.uid}`,
      // The receiving server says From is forged (DMARC failed): kept for the team, flagged so
      // nothing answers it automatically (`inbox_messages.automated`, read by the gate of a turn).
      ...(failedDmarc(email) ? { automated: 'dmarc_fail' } : {}),
      senderProven: senderProven(email, context.imapHost),
    },
  });
  return { kind: 'stage', message };
}
