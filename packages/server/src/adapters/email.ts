// Email adapter: Resend over HTTP when RESEND_API_KEY is set, otherwise one JSON file per
// message in FAKE_INBOX_DIR (default .tmp/inbox).
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface StoredEmail extends EmailMessage {
  id: string;
  sentAt: string;
}

const RESEND_URL = 'https://api.resend.com/emails';

const inboxDir = (): string => process.env.FAKE_INBOX_DIR || '.tmp/inbox';

/** Sends one message; the sender is `EMAIL_FROM` or a Resend test address. */
export async function sendEmail(message: EmailMessage): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (key) {
    const response = await fetch(RESEND_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'onboarding@resend.dev',
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    });
    if (!response.ok) throw new Error(`email: Resend answered ${response.status}`);
    return;
  }
  const dir = inboxDir();
  await mkdir(dir, { recursive: true });
  const id = randomUUID();
  const stored: StoredEmail = { ...message, id, sentAt: new Date().toISOString() };
  await writeFile(join(dir, `${Date.now()}-${id}.json`), JSON.stringify(stored), 'utf8');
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
      // Removed after the listing: the test setup of another run prunes old messages.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    const message = JSON.parse(text) as StoredEmail;
    if (message.to.toLowerCase() === to.toLowerCase()) out.push(message);
  }
  return out.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}
