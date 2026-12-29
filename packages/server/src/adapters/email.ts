// Email adapter (design part 9, 2.23 and 4.4): every send says whose mail it is. Platform mail
// (`platform: true`: sign-in codes, staff mail, alerts) goes from EMAIL_FROM; tenant mail
// (`tenant: {...}`: invitations, notifications, workflow emails) takes the tenant path of
// `email/tenant-mail.ts` (its log row, sender and refusals). Both go through `emailProvider()`:
// Resend when RESEND_API_KEY is set, otherwise one JSON file per message in FAKE_INBOX_DIR
// (default .tmp/inbox). A message sent for a tenant adds `emails_sent` 1 to that tenant's UTC day
// (design part 11, 2.19); that write never fails a send.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { sendTenantMail } from '../email/tenant-mail.ts';
import { defaultUsageWriter, type UsageWriter } from '../usage.ts';
import {
  type EmailAttachment,
  type EmailKeyConflict,
  EmailProviderError,
  emailProvider,
} from './email-provider.ts';
import { scrubError } from './scrub.ts';

export type { EmailAttachment };

/** What a message says and to whom. */
export interface EmailContent {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Whose tenant mail it is, to whom it goes (a member or someone outside) and what it is about. */
export interface TenantMail {
  id: string;
  audience: 'member' | 'external';
  kind: string;
  ref?: { kind: string; id: string };
  senderId?: string;
}

/**
 * One message. It is platform mail or tenant mail, never neither and never both: TypeScript
 * refuses a call that does not choose (`email.type-cases.ts`).
 */
export type EmailMessage = EmailContent & {
  replyTo?: string;
  attachments?: EmailAttachment[];
  idempotencyKey?: string;
  /** The tenant the message is counted for as `emails_sent`; never sent to the provider. */
  tenantId?: string;
  /**
   * Tenant mail only (platform mail has no id): the id of the message, a lower-case UUID, for its
   * row, its `x-erp-message` header and its tag. A caller that may send again with the same
   * `idempotencyKey` gives the same id each time; with a new one the payload differs and the
   * provider answers 409 to the retry of an unchanged mail. A key that is itself a UUID wins, and
   * without a key this id is the key.
   */
  messageId?: string;
  /**
   * Ends the provider call: a transient `EmailSendError` `network_error`, after which the
   * provider may have the mail. Aborted before the call, no call is made. Once the provider
   * accepted the mail an abort changes nothing: its row is written.
   */
  signal?: AbortSignal;
  /**
   * Tenant mail only: when the provider answers that the key was used with another payload, the
   * message counts as sent (row `sent` with no provider id, counted, answered `sent`) instead of
   * a transient failure. Only for a caller that knows that an earlier attempt of its own used
   * this key and is dead: that attempt's mail is out and nobody else will write its row. Without
   * a provider id later delivery events (a bounce, a complaint) cannot find the row, so it stays
   * `sent`; and its sender is the one of this attempt.
   */
  keyTaken?: 'sent';
} & ({ platform: true; tenant?: never } | { tenant: TenantMail; platform?: never });

export type EmailResult =
  /** `messageId` is null for platform mail (it has no log row). */
  | { status: 'sent'; messageId: string | null; providerId: string | null }
  | { status: 'held' | 'suppressed' | 'limited' | 'paused' | 'invalid'; messageId: string };

/**
 * A send that failed. `transient` (the provider was not reached, or answered 429 or 5xx) means
 * "retry with the same idempotency key"; otherwise the provider refused the message for good.
 * `keyConflict` says what the provider told of a key it already holds (`provider_409`), if it did.
 */
export class EmailSendError extends Error {
  readonly keyConflict?: EmailKeyConflict | undefined;

  constructor(
    message: string,
    readonly transient: boolean,
    readonly code: string,
    options?: { cause?: unknown; keyConflict?: EmailKeyConflict | undefined },
  ) {
    super(message, options);
    this.name = 'EmailSendError';
    this.keyConflict = options?.keyConflict;
  }
}

export interface SendEmailOptions {
  /** Writes the `emails_sent` item; default `platform_api.usage_add`. */
  usage?: UsageWriter;
}

/** A message in the fake inbox (tests only). */
export interface StoredEmail extends EmailContent {
  id: string;
  sentAt: string;
  from: string;
  replyTo: string | null;
  /** The attachments' file names. */
  attachments: string[];
  /** The tag `erp_tenant` of tenant mail; null for platform mail. */
  tenantId: string | null;
}

const DEFAULT_FROM = 'onboarding@resend.dev';

/** The sender of platform mail: EMAIL_FROM (`Name <address>` or an address), else the default. */
export function platformFrom(): string {
  return process.env.EMAIL_FROM || DEFAULT_FROM;
}

/**
 * The settings `env` lacks to bring platform mail (a sign-in code) to anybody: the provider's key,
 * without which a message only lands in a folder, and a sender of our own; the default one, on
 * the provider's test domain, reaches nobody but the owner of the provider's account.
 */
export function missingMailSettings(env: NodeJS.ProcessEnv = process.env): string[] {
  const out: string[] = [];
  if ((env.RESEND_API_KEY ?? '').trim() === '') out.push('RESEND_API_KEY');
  const from = (env.EMAIL_FROM ?? '').trim();
  if (from === '' || /@resend\.dev>?$/i.test(from)) out.push('EMAIL_FROM');
  return out;
}

const inboxDir = (): string => process.env.FAKE_INBOX_DIR || '.tmp/inbox';

/** Sends one message through `emailProvider()`; resolves its result or throws `EmailSendError`. */
export async function sendEmail(
  message: EmailMessage,
  options: SendEmailOptions = {},
): Promise<EmailResult> {
  // The type refuses a message that chooses neither or both; a caller that got past it (a cast,
  // a plain JavaScript caller, a message built from request input) is refused here too, before
  // anything is sent, so tenant mail can never go as platform mail by default.
  const chooses = Boolean(message.tenant) !== (message.platform === true);
  if (!chooses || (message.tenant && message.platform !== undefined)) {
    throw new EmailSendError(
      'email: a message must be platform mail or tenant mail',
      false,
      'invalid_message',
    );
  }
  // Tenant mail takes the tenant path: its row, its sender, its refusals, and its meter only
  // for a message it sent (design 2.24, 2.25, 2.29).
  if (message.tenant) {
    return sendTenantMail(message, options.usage ? { usage: options.usage } : {});
  }
  const { providerId, repeated } = await deliver(message);
  // A repeat of a key the provider already sent sends nothing and counts nothing.
  if (message.tenantId && !repeated) {
    await countSent(message.tenantId, options.usage ?? defaultUsageWriter);
  }
  return { status: 'sent', messageId: null, providerId };
}

/** One `emails_sent` item for the tenant's UTC day; a failed write is logged and swallowed. */
export async function countSent(tenantId: string, write: UsageWriter): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  try {
    await write([{ tenantId, day, metric: 'emails_sent', value: 1 }]);
  } catch (error) {
    console.error(`email: usage.write_failed ${scrubError(error)}`);
  }
}

/** Sends from EMAIL_FROM with no tags; the provider's id, and whether it was a repeat of the key. */
async function deliver(
  message: EmailMessage,
): Promise<{ providerId: string | null; repeated: boolean }> {
  try {
    message.signal?.throwIfAborted();
    const { providerId, repeated } = await emailProvider().send({
      from: platformFrom(),
      to: message.to,
      ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.attachments?.length ? { attachments: message.attachments } : {}),
      headers: {},
      idempotencyKey: message.idempotencyKey || newId(),
      tags: {},
      signal: message.signal,
    });
    return { providerId, repeated: repeated === true };
  } catch (error) {
    throw sendError(error);
  }
}

/** The provider's error as `EmailSendError`; its message names the status, never a body. */
export function sendError(error: unknown): EmailSendError {
  if (error instanceof EmailProviderError) {
    const transient = error.status === 429 || error.status >= 500;
    return new EmailSendError(error.message, transient, `provider_${error.status}`, {
      cause: error,
      keyConflict: error.keyConflict,
    });
  }
  return new EmailSendError('email: the provider was not reached', true, 'network_error', {
    cause: error,
  });
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

/** One fake inbox file as a `StoredEmail`. */
function stored(raw: Record<string, unknown>): StoredEmail {
  const tags = (raw.tags && typeof raw.tags === 'object' ? raw.tags : {}) as Record<
    string,
    unknown
  >;
  return {
    id: String(raw.id ?? ''),
    to: String(raw.to ?? ''),
    subject: String(raw.subject ?? ''),
    html: String(raw.html ?? ''),
    text: String(raw.text ?? ''),
    sentAt: String(raw.sentAt ?? ''),
    from: String(raw.from ?? ''),
    replyTo: text(raw.replyTo),
    attachments: Array.isArray(raw.attachments) ? raw.attachments.map(String) : [],
    tenantId: text(tags.erp_tenant),
  };
}

/** The messages written for one address, oldest first (tests only). */
export async function readFakeInbox(to: string): Promise<StoredEmail[]> {
  return readInbox(to, () => true);
}

/** The `Date.now()` a fake-inbox file was written at: its name starts with it (the fake provider). */
function writtenAt(name: string): number {
  const found = /^(\d+)-/.exec(name);
  return found ? Number(found[1]) : Number.NaN;
}

/**
 * The messages written for one address at or after `since` (a `Date.now()` of this process, taken
 * before the send), oldest first (tests only). Only the files written since are opened, so the
 * time it takes does not grow with the mail other tests leave in the shared inbox; a file whose
 * name does not tell when it was written is read.
 */
export async function readFakeInboxSince(to: string, since: number): Promise<StoredEmail[]> {
  return readInbox(to, (name) => !(writtenAt(name) < since));
}

/**
 * The address of every message this process has read, by path: a message is written once, under a name
 * of its own, so the next read opens only the new ones and those of its own address. Without it each
 * read opens the mail of every test of the run, seconds late in a full one.
 */
const addressees = new Map<string, string>();

async function readInbox(to: string, wanted: (name: string) => boolean): Promise<StoredEmail[]> {
  const dir = inboxDir();
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith('.json') && wanted(n)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const address = to.toLowerCase();
  const out: StoredEmail[] = [];
  for (const name of names) {
    const path = join(dir, name);
    if ((addressees.get(path) ?? address) !== address) continue;
    let content: string;
    try {
      content = await readFile(path, 'utf8');
    } catch (error) {
      // Another test run's prune of old messages removed it after the listing.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    const message = stored(JSON.parse(content) as Record<string, unknown>);
    addressees.set(path, message.to.toLowerCase());
    if (message.to.toLowerCase() === address) out.push(message);
  }
  return out.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}
