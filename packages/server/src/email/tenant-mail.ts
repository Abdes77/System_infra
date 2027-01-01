// The tenant path of `sendEmail` (design part 9, 2.24, 2.25, 2.29, 2.32, 2.33 and 4.4): every
// message sent for a tenant leaves exactly one `tenant.email_messages` row, goes only from the
// tenant's own verified sender or the fixed fallback, and is refused, with its row, when its
// shape, a suppression, the trial rule, the pause or the daily limit forbids it.
//
// One read (the row of the idempotency key, the suppression, the senders, today's external
// count, the reply setting; on the platform side the tenant's name and pause, its domains and its
// limits), then the send with no transaction open, then one `commitChange` writing the row with
// its outcome. A repeat of a key answers the first outcome and sends nothing; a crash between
// the send and the row makes the retry send again with the same key, which the provider answers
// with the message it sent before, as long as the payload is the same (the caller's `messageId`);
// for another payload it answers 409 (`keyTaken`). The row keeps the recipient, never a subject or
// a body.
import {
  type Actor,
  commitChange,
  getTenantDb,
  PlatformApiError,
  platformApi,
  type TenantDb,
  type TenantReadTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  countSent,
  type EmailMessage,
  type EmailResult,
  EmailSendError,
  sendError,
  type TenantMail,
} from '../adapters/email.ts';
import { EmailProviderError, emailProvider } from '../adapters/email-provider.ts';
import { scrubError } from '../adapters/scrub.ts';
import { tenantAllowance } from '../middleware/allowance.ts';
import { defaultUsageWriter, type UsageWriter } from '../usage.ts';
import { addressHash } from './hash.ts';
import { emailLimit, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS } from './limits.ts';
import { chooseSender, plausibleAddress, type SenderRow } from './sender.ts';

/** A message for a tenant: what `sendEmail` hands to the tenant path. */
export type TenantMessage = EmailMessage & { tenant: TenantMail };

export interface SendTenantMailOptions {
  /** Writes the `emails_sent` item of a sent message; default `platform_api.usage_add`. */
  usage?: UsageWriter;
}

/** The statuses of a row whose message went to the provider (design 3.3). */
export const SENT_STATUSES = ['sent', 'delayed', 'delivered', 'bounced', 'complained'] as const;
type Refusal = 'held' | 'suppressed' | 'limited' | 'paused' | 'invalid';
type RowStatus = Refusal | 'sent' | 'failed';

/** The system actor of the row's `commitChange`. */
const ACTOR: Actor = { userId: null, staffId: null, requestId: 'email-send' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KIND = /^[a-z][a-z0-9_.]{0,39}$/;
const MAX_KEY = 200;
/**
 * A caller's key travels in the provider's `Idempotency-Key` header and is stored in the row:
 * printable ASCII only. Any other character would fail the header locally at every retry.
 */
const KEY = /^[\x20-\x7e]+$/;
/** A control character: the row's text columns cannot hold U+0000, and a reference has none. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are refused
const CONTROL = /[\u0000-\u001f\u007f]/;
/** The provider's answer to a key it already holds: in flight, or used with another payload. */
const KEY_IN_USE = 409;

/** A row of `tenant.email_messages` as the tenant path reads it back. */
interface KeyRow {
  id: string;
  status: string;
  provider_id: string | null;
  error_code: string | null;
}

/** What the one tenant read answers. */
interface TenantState {
  existing: KeyRow | null;
  /** True when the candidate message id is held by a row of another key. */
  idTaken: boolean;
  suppressed: boolean;
  senders: SenderRow[];
  externalToday: number;
  settingsReplyTo: string | null;
}

/** What the row of one message holds besides its status. */
interface RowInput {
  id: string;
  key: string;
  tenant: TenantMail;
  recipient: string;
  hash: string;
  attachments: number;
  bytes: number;
}

/** The row's outcome as `commitChange` wrote it, or the row of the same key written first. */
type Recorded = { inserted: true } | { inserted: false; row: KeyRow };

/** Thrown inside `apply` when another call wrote the row of the key first: rolls back. */
class KeyTaken extends Error {}

/**
 * A message whose shape no row can hold (a kind, reference or key the table refuses): a
 * permanent failure before anything is read or sent. A caller's mistake, not a message outcome.
 */
function checkShape(message: TenantMessage): void {
  const { tenant } = message;
  const bad = (what: string) =>
    new EmailSendError(`email: the message's ${what} is not valid`, false, 'invalid_message');
  if (typeof tenant.id !== 'string' || !UUID.test(tenant.id)) throw bad('tenant id');
  if (tenant.audience !== 'member' && tenant.audience !== 'external') throw bad('audience');
  if (typeof tenant.kind !== 'string' || !KIND.test(tenant.kind)) throw bad('kind');
  if (tenant.ref) {
    const { kind, id } = tenant.ref;
    if (typeof kind !== 'string' || kind.length === 0 || kind.length > 40 || CONTROL.test(kind))
      throw bad('ref kind');
    if (typeof id !== 'string' || id.length === 0 || id.length > 100 || CONTROL.test(id))
      throw bad('ref id');
  }
  const { messageId } = message;
  if (messageId !== undefined && (typeof messageId !== 'string' || !UUID.test(messageId)))
    throw bad('message id');
  const key = message.idempotencyKey;
  if (
    key !== undefined &&
    (typeof key !== 'string' || key.length === 0 || key.length > MAX_KEY || !KEY.test(key))
  ) {
    throw bad('idempotency key');
  }
}

/** The count and total size of the attachments; `ok` false when one is not bytes or a limit is passed. */
function measure(attachments: EmailMessage['attachments']): {
  count: number;
  bytes: number;
  ok: boolean;
} {
  const list = attachments ?? [];
  let bytes = 0;
  let ok = Array.isArray(list);
  for (const a of ok ? list : []) {
    if (!(a?.content instanceof Uint8Array) || typeof a.filename !== 'string') ok = false;
    else bytes += a.content.byteLength;
  }
  const count = Array.isArray(list) ? list.length : 0;
  if (count > MAX_ATTACHMENTS || bytes > MAX_ATTACHMENT_BYTES) ok = false;
  // The row's columns: smallint and int.
  return { count: Math.min(count, 32767), bytes: Math.min(bytes, 2147483647), ok };
}

/** The start of today in UTC. */
function utcDayStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** The one tenant read of design 2.24. */
async function readState(
  tx: TenantReadTx,
  key: string,
  candidateId: string,
  hash: string,
  senderId: string | null,
): Promise<TenantState> {
  const t = tx.tenantId;
  const [existing] = await tx.query<KeyRow & Record<string, unknown>>(
    `select id::text as id, status, provider_id, error_code from tenant.email_messages
      where tenant_id = $1::uuid and idempotency_key = $2`,
    [t, key],
  );
  const taken = existing
    ? []
    : await tx.query(
        `select 1 from tenant.email_messages where tenant_id = $1::uuid and id = $2::uuid`,
        [t, candidateId],
      );
  const suppressed = await tx.query(
    `select 1 from tenant.email_suppressions where tenant_id = $1::uuid and address_hash = $2`,
    [t, hash],
  );
  const senders = await tx.query<{
    id: string;
    local_part: string;
    domain: string;
    display_name: string;
    reply_to: string | null;
    is_default: boolean;
  }>(
    `select id::text as id, local_part, domain, display_name, reply_to, is_default
       from tenant.email_senders
      where tenant_id = $1::uuid and (is_default or id = $2::uuid)`,
    [t, senderId],
  );
  const [count] = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.email_messages
      where tenant_id = $1::uuid and audience = 'external' and created_at >= $2
        and status = any($3::text[])`,
    [t, utcDayStart(), [...SENT_STATUSES]],
  );
  const [settings] = await tx.query<{ reply_to: string | null }>(
    `select reply_to from tenant.email_settings where tenant_id = $1::uuid`,
    [t],
  );
  return {
    existing: existing ?? null,
    idTaken: taken.length > 0,
    suppressed: suppressed.length > 0,
    senders: senders.map((s) => ({
      id: s.id,
      localPart: s.local_part,
      domain: s.domain,
      displayName: s.display_name,
      replyTo: s.reply_to,
      isDefault: s.is_default,
    })),
    externalToday: Number(count?.n ?? 0),
    settingsReplyTo: settings?.reply_to ?? null,
  };
}

/** The first outcome of a row, answered to a repeat of its key; a `failed` row is thrown again. */
async function answer(tenantId: string, row: KeyRow): Promise<EmailResult> {
  if (row.status === 'failed') {
    throw new EmailSendError(
      'email: the provider refused this message before',
      false,
      row.error_code ?? 'failed',
    );
  }
  if ((SENT_STATUSES as readonly string[]).includes(row.status)) {
    // The note may have been lost after the row (it is written after the commit); a repeated
    // provider id is ignored, so writing it again is safe.
    if (row.provider_id) await note(tenantId, row.id, row.provider_id);
    return { status: 'sent', messageId: row.id, providerId: row.provider_id };
  }
  return { status: row.status as Refusal, messageId: row.id };
}

/** `platform.email_sends`: the provider id of a sent message, for the delivery events. */
async function note(tenantId: string, messageId: string, providerId: string): Promise<void> {
  try {
    await platformApi().email_send_note(tenantId, messageId, providerId);
  } catch (error) {
    console.error(
      `email: send_note_failed tenant=${tenantId} message=${messageId} ${scrubError(error)}`,
    );
  }
}

/** Writes the message's row in one `commitChange`; another call's row of the same key wins. */
async function record(
  db: TenantDb,
  input: RowInput,
  outcome: {
    status: RowStatus;
    sender?: string | null;
    via?: 'own' | 'fallback' | null;
    providerId?: string | null;
    errorCode?: string | null;
  },
): Promise<Recorded> {
  const { tenant } = input;
  const ref = tenant.ref ? { kind: tenant.ref.kind, id: tenant.ref.id } : null;
  try {
    await commitChange(db, {
      actor: ACTOR,
      action: 'email.send',
      object: { kind: 'email_message', id: input.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const rows = await tx.query(
          `insert into tenant.email_messages
             (tenant_id, id, idempotency_key, kind, audience, ref_kind, ref_id, recipient,
              recipient_hash, sender, via, status, provider_id, error_code, attachments, bytes)
           values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                   $15::smallint, $16::int)
           on conflict do nothing
           returning id`,
          [
            tx.tenantId,
            input.id,
            input.key,
            tenant.kind,
            tenant.audience,
            ref?.kind ?? null,
            ref?.id ?? null,
            input.recipient,
            input.hash,
            outcome.sender ?? null,
            outcome.via ?? null,
            outcome.status,
            outcome.providerId ?? null,
            outcome.errorCode ?? null,
            input.attachments,
            input.bytes,
          ],
        );
        if (rows.length === 0) throw new KeyTaken();
      },
      audit: () => ({
        messageId: input.id,
        status: outcome.status,
        kind: tenant.kind,
        audience: tenant.audience,
        via: outcome.via ?? null,
        attachments: input.attachments,
        bytes: input.bytes,
        ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
      }),
      events: () => [
        {
          topic: 'email.status',
          payload: { messageId: input.id, status: outcome.status, kind: tenant.kind, ref },
        },
      ],
    });
    return { inserted: true };
  } catch (error) {
    if (!(error instanceof KeyTaken)) throw error;
    const row = await db.read(async (tx) => {
      const [found] = await tx.query<KeyRow & Record<string, unknown>>(
        `select id::text as id, status, provider_id, error_code from tenant.email_messages
          where tenant_id = $1::uuid and idempotency_key = $2`,
        [tx.tenantId, input.key],
      );
      return found;
    });
    // `on conflict do nothing` also covers the message id; a row of another key there is a
    // conflict this call cannot resolve.
    if (!row)
      throw new EmailSendError('email: the message row could not be written', true, 'row_conflict');
    return { inserted: false, row };
  }
}

/** The platform's view of the tenant; an unknown tenant is a permanent failure. */
async function platformState(tenantId: string) {
  const api = platformApi();
  try {
    const [info, domains, runtime] = await Promise.all([
      api.email_tenant_info(tenantId),
      api.email_domains_of(tenantId),
      api.tenant_runtime(tenantId),
    ]);
    if (!runtime) throw new PlatformApiError('TENANT_NOT_FOUND');
    // A trial's offer limits count here as in the request path (`email.external` 0 holds).
    return { info, domains, limits: (await tenantAllowance(tenantId, runtime, api)).limits };
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'TENANT_NOT_FOUND') {
      throw new EmailSendError('email: no such tenant', false, 'tenant_not_found', {
        cause: error,
      });
    }
    throw error;
  }
}

/**
 * Sends one message for `message.tenant.id`, or refuses it, and writes its one row. Resolves the
 * outcome (a repeat of a key: the first outcome); throws `EmailSendError` when the provider
 * failed (`transient`: retry with the same key, no row written; a call ended by the message's
 * `signal` and a key the provider holds are such failures) or refused it for good (its
 * `failed` row is written), and for a repeat of a key whose row is `failed`. Anything else that
 * fails on the way (a database or platform read, the row's write) is thrown as a transient
 * `EmailSendError` (`unavailable`), so every exit is a row, a transient error with no row, or one
 * of the permanent refusals of a message no row can name (`invalid_message`, `tenant_not_found`).
 */
export async function sendTenantMail(
  message: TenantMessage,
  options: SendTenantMailOptions = {},
): Promise<EmailResult> {
  try {
    return await sendOrRefuse(message, options);
  } catch (error) {
    if (error instanceof EmailSendError) throw error;
    console.error(`email: tenant_path_failed ${scrubError(error)}`);
    throw new EmailSendError('email: the tenant path could not finish', true, 'unavailable', {
      cause: error,
    });
  }
}

/** The tenant path itself; `sendTenantMail` gives its unexpected failures one shape. */
async function sendOrRefuse(
  message: TenantMessage,
  options: SendTenantMailOptions,
): Promise<EmailResult> {
  checkShape(message);
  const { tenant } = message;
  const callerKey = message.idempotencyKey;
  // A caller's key that is an id (a job's, say) is the message's id too, so a retry after a
  // crash sends the provider the same `x-erp-message` header and tag as the first attempt. With
  // any other key the caller's `messageId` does that.
  let messageId = callerKey && UUID.test(callerKey) ? callerKey : (message.messageId ?? newId());
  const key = callerKey ?? messageId;
  // An address that is not text is `invalid` like any other that is not an address.
  const to: string = typeof message.to === 'string' ? message.to : '';
  const hash = addressHash(tenant.id, to);
  const senderId = tenant.senderId && UUID.test(tenant.senderId) ? tenant.senderId : null;
  const db = getTenantDb(tenant.id);
  const platform = await platformState(tenant.id);
  const state = await db.read((tx) => readState(tx, key, messageId, hash, senderId));
  if (state.existing) return answer(tenant.id, state.existing);
  if (state.idTaken) messageId = newId();

  const size = measure(message.attachments);
  const input: RowInput = {
    id: messageId,
    key,
    tenant,
    // The column cannot hold U+0000; such an address is `invalid` and never sent.
    recipient: to.replaceAll('\u0000', ''),
    hash,
    attachments: size.count,
    bytes: size.bytes,
  };

  const refuse = async (status: Refusal): Promise<EmailResult> => {
    const done = await record(db, input, { status });
    if (!done.inserted) return answer(tenant.id, done.row);
    console.info(`email: ${status} tenant=${tenant.id} message=${messageId}`);
    return { status, messageId };
  };

  const replyOk = message.replyTo === undefined || plausibleAddress(message.replyTo);
  if (!plausibleAddress(to) || !size.ok || !replyOk) return refuse('invalid');
  if (state.suppressed) return refuse('suppressed');
  if (tenant.audience === 'external') {
    if (emailLimit(platform.limits, 'email.external') === 0) return refuse('held');
    if (platform.info.pausedAt) return refuse('paused');
    if (state.externalToday >= emailLimit(platform.limits, 'email.perDay'))
      return refuse('limited');
  }

  const sender = chooseSender({
    tenantId: tenant.id,
    tenantName: platform.info.name,
    subdomain: platform.info.subdomain,
    senders: state.senders,
    domains: platform.domains,
    senderId,
    replyTo: message.replyTo ?? null,
    settingsReplyTo: state.settingsReplyTo,
  });

  let providerId: string | null;
  try {
    message.signal?.throwIfAborted();
    ({ providerId } = await emailProvider().send({
      from: sender.from,
      to,
      ...(sender.replyTo ? { replyTo: sender.replyTo } : {}),
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.attachments?.length ? { attachments: message.attachments } : {}),
      headers: { 'x-erp-message': messageId },
      // The provider keeps keys for the whole account and the row's key is unique per tenant
      // only: the tenant id in front keeps one tenant's key from answering for another's message.
      idempotencyKey: `${tenant.id}:${key}`,
      tags: { erp_tenant: tenant.id, erp_message: messageId },
      signal: message.signal,
    }));
  } catch (error) {
    const failure = sendError(error);
    // Transient: no row, so the retry sends again with the same key.
    if (failure.transient) throw failure;
    // The provider already holds this key: another call of it is in flight and writes the row,
    // or an earlier attempt was accepted. Not a refusal of the message, so no `failed` row
    // (it would win over the `sent` row of the call that did send); the retry answers the row.
    if (error instanceof EmailProviderError && error.status === KEY_IN_USE) {
      // Unless the key was used with another payload and the caller knows that this was its own
      // attempt, now dead: that mail is out and nobody else writes its row (`keyTaken`).
      if (message.keyTaken !== 'sent' || failure.keyConflict !== 'other_payload') {
        throw new EmailSendError(failure.message, true, failure.code, {
          cause: error,
          keyConflict: failure.keyConflict,
        });
      }
      providerId = null;
    } else {
      const done = await record(db, input, { status: 'failed', errorCode: failure.code });
      if (!done.inserted && done.row.status !== 'failed') return answer(tenant.id, done.row);
      throw failure;
    }
  }

  const done = await record(db, input, {
    status: 'sent',
    sender: sender.address,
    via: sender.via,
    providerId,
  });
  if (!done.inserted) return answer(tenant.id, done.row);
  if (providerId) await note(tenant.id, messageId, providerId);
  // Only a message whose row this call wrote as `sent` is counted.
  await countSent(tenant.id, options.usage ?? defaultUsageWriter);
  return { status: 'sent', messageId, providerId };
}

/** One message of the tenant's log (design 10.1); null for an unknown id. */
export async function emailMessage(
  db: TenantDb,
  messageId: string,
): Promise<{
  status: string;
  statusAt: Date;
  sender: string | null;
  via: 'own' | 'fallback' | null;
  recipient: string;
} | null> {
  if (typeof messageId !== 'string' || !UUID.test(messageId.toLowerCase())) return null;
  const [row] = await db.read((tx) =>
    tx.query<{
      status: string;
      status_at: Date;
      sender: string | null;
      via: 'own' | 'fallback' | null;
      recipient: string;
    }>(
      `select status, status_at, sender, via, recipient from tenant.email_messages
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, messageId],
    ),
  );
  return row
    ? {
        status: row.status,
        statusAt: new Date(row.status_at),
        sender: row.sender,
        via: row.via,
        recipient: row.recipient,
      }
    : null;
}
