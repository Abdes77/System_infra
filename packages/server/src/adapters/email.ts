// Email adapter: Resend over HTTP when RESEND_API_KEY is set, otherwise one JSON file per
// message in FAKE_INBOX_DIR (default .tmp/inbox). A message sent with an idempotency key is sent
// once per key: Resend gets the key as the header `Idempotency-Key`, the fake inbox keeps at most
// one file per key. A message sent for a tenant adds `emails_sent` 1 to that tenant's UTC day
// (design part 11, 2.19); that write never fails a send.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultUsageWriter, type UsageWriter } from '../usage.ts';
import { scrubError } from './scrub.ts';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** The tenant the message is sent for; counted as `emails_sent`, never sent to the provider. */
  tenantId?: string;
}

export interface StoredEmail extends EmailMessage {
  id: string;
  sentAt: string;
}

export interface SendEmailOptions {
  /** The same key sends the message once, also when a rerun calls again (a job's key). */
  idempotencyKey?: string;
  /** Writes the `emails_sent` item; default `platform_api.usage_add`. */
  usage?: UsageWriter;
}

const RESEND_URL = 'https://api.resend.com/emails';

const inboxDir = (): string => process.env.FAKE_INBOX_DIR || '.tmp/inbox';

/** Sends one message; the sender is `EMAIL_FROM` or a Resend test address. */
export async function sendEmail(
  message: EmailMessage,
  options: SendEmailOptions = {},
): Promise<void> {
  const sent = await deliver(message, options.idempotencyKey);
  // A second send with a key the fake inbox already holds sent nothing and counts nothing.
  if (sent && message.tenantId) {
    await countSent(message.tenantId, options.usage ?? defaultUsageWriter);
  }
}

/** One `emails_sent` item for the tenant's UTC day; a failed write is logged and swallowed. */
async function countSent(tenantId: string, write: UsageWriter): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  try {
    await write([{ tenantId, day, metric: 'emails_sent', value: 1 }]);
  } catch (error) {
    console.error(`email: usage.write_failed ${scrubError(error)}`);
  }
}

/** Sends the message; false when the fake inbox already holds the message of this key. */
async function deliver(message: EmailMessage, idempotencyKey?: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (key) {
    const headers: Record<string, string> = {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    };
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const response = await fetch(RESEND_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'onboarding@resend.dev',
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    });
    if (!response.ok) throw new Error(`email: Resend answered ${response.status}`);
    return true;
  }
  const dir = inboxDir();
  await mkdir(dir, { recursive: true });
  const id = randomUUID();
  const stored: StoredEmail = { ...message, id, sentAt: new Date().toISOString() };
  if (idempotencyKey) {
    // One message per key: a marker named after the key alone is created first, exclusively; a
    // send that finds it sends nothing. The message file keeps the time-ordered name every
    // reader of the inbox sorts by.
    const marker = `key-${createHash('sha256').update(idempotencyKey).digest('hex')}.sent`;
    try {
      await writeFile(join(dir, marker), id, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw error;
    }
  }
  await writeFile(join(dir, `${Date.now()}-${id}.json`), JSON.stringify(stored), 'utf8');
  return true;
}

/** The messages written for one address, oldest first (tests only). */
export async function readFakeInbox(to: string): Promise<StoredEmail[]> {
  const dir = inboxDir();
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith('.json')).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const out: StoredEmail[] = [];
  for (const name of names) {
    let text: string;
    try {
      text = await readFile(join(dir, name), 'utf8');
    } catch (error) {
      // Another test run's prune of old messages removed it after the listing.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    const message = JSON.parse(text) as StoredEmail;
    if (message.to.toLowerCase() === to.toLowerCase()) out.push(message);
  }
  return out.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}
