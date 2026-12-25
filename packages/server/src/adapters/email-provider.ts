// Email provider adapter (design part 9, 4.4): one interface to the email vendor with two
// drivers. Resend over HTTP when RESEND_API_KEY is set; otherwise a fake that writes one JSON
// file per message to FAKE_INBOX_DIR (default .tmp/inbox), answers domains from
// EMAIL_FAKE_VERIFIED and signs its own delivery events. Delivery events are verified in the
// Svix scheme (design 2.30): `svix-id`, `svix-timestamp` and `svix-signature` holding
// `v1,<base64 HMAC-SHA256 of "<id>.<timestamp>.<body>">` values, with 5 minutes of tolerance.
//
// A provider keeps an idempotency key for a day. The same message under it again is a repeat;
// another message under it is refused with 409 `invalid_idempotent_request` by both drivers.
//
// Nothing here logs: a key, a message body or an address never reaches the console, and an
// error carries the provider's status and, for a 409, the name of its error only.
import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { SVIX_HEADERS, secretKey, signWebhook, verifySignature } from '../webhooks/sign.ts';

export interface EmailAttachment {
  filename: string;
  contentType: string;
  content: Uint8Array;
}

export interface ProviderDomainRecord {
  type: string;
  /** The full host name the record is created at. */
  name: string;
  value: string;
  priority?: number;
  status: string;
}

export interface ProviderMessage {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
  headers: Record<string, string>;
  idempotencyKey: string;
  tags: Record<string, string>;
}

export type ProviderDomainStatus = 'pending' | 'verified' | 'failed';
export type ProviderEventStatus = 'sent' | 'delayed' | 'delivered' | 'bounced' | 'complained';

export interface EmailProvider {
  name: 'resend' | 'fake';
  /**
   * `providerId` is null when the provider answered without an id. `repeated` is true when the
   * provider is known to have sent nothing because it already holds the message of this key (the
   * fake; Resend answers a repeat as it answered the first call and never sets it). A key that
   * comes again with another message throws `EmailProviderError` 409 `KEY_USED_OTHERWISE`.
   */
  send(m: ProviderMessage): Promise<{ providerId: string | null; repeated?: boolean }>;
  createDomain(
    domain: string,
    opts: { region: string },
  ): Promise<{ providerId: string; records: ProviderDomainRecord[] }>;
  verifyDomain(providerId: string): Promise<void>;
  getDomain(
    providerId: string,
  ): Promise<{ status: ProviderDomainStatus; records: ProviderDomainRecord[] }>;
  removeDomain(providerId: string): Promise<void>;
  /** Every domain the provider holds (for `pnpm email:orphans`). */
  listDomains(): Promise<{ providerId: string; domain: string }[]>;
  verifyEvent(headers: Record<string, string>, body: string, nowSeconds: number): boolean;
  parseEvent(body: string): { providerId: string; status: ProviderEventStatus } | null;
}

/** Resend's error name (409) for a key that was used with another message. */
export const KEY_USED_OTHERWISE = 'invalid_idempotent_request';
/** Resend's error name (409) for a key whose first request is still running. */
export const KEY_STILL_RUNNING = 'concurrent_idempotent_requests';

/**
 * A failed provider call: the message names the provider's status, never a body or a key.
 * `reason` is the provider's own name of the error, given for a 409 only.
 */
export class EmailProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason?: string,
  ) {
    super(message);
    this.name = 'EmailProviderError';
  }
}

/** The region new sending domains are created in: EMAIL_REGION, default eu-west-1. */
export function emailRegion(): string {
  return process.env.EMAIL_REGION?.trim() || 'eu-west-1';
}

/** Resend when RESEND_API_KEY is set, else the fake. */
export function emailProvider(): EmailProvider {
  const apiKey = process.env.RESEND_API_KEY;
  return apiKey ? resendEmailProvider({ apiKey }) : fakeEmailProvider();
}

// ---------- the signature scheme (Svix), shared in ../webhooks/sign.ts ----------

/** The public secret the fake signs and verifies with when EMAIL_WEBHOOK_SECRET is unset. */
export const FAKE_WEBHOOK_SECRET = 'whsec_ZXJwX2xvY2FsX2VtYWlsX3dlYmhvb2s=';

/** `verifySignature` under Svix's header names (`svix-id`, `svix-timestamp`, `svix-signature`). */
export function verifySvixSignature(
  secret: string | undefined,
  headers: Record<string, string>,
  body: string,
  nowSeconds: number,
): boolean {
  return verifySignature(SVIX_HEADERS, secret, headers, body, nowSeconds);
}

/**
 * The three Svix headers for `body`, signed with `secret` (default EMAIL_WEBHOOK_SECRET, else
 * the public test secret) at `nowSeconds` (default now). Tests drive the events route with it.
 */
export function signFakeEvent(
  body: string,
  secret: string = process.env.EMAIL_WEBHOOK_SECRET || FAKE_WEBHOOK_SECRET,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Record<string, string> {
  if (!secretKey(secret)) throw new Error('email: the webhook secret is not a whsec_ base64 key');
  const id = `msg_${randomUUID().replaceAll('-', '')}`;
  const timestamp = Math.floor(nowSeconds);
  return {
    [SVIX_HEADERS.id]: id,
    [SVIX_HEADERS.timestamp]: String(timestamp),
    [SVIX_HEADERS.signature]: signWebhook([secret], id, timestamp, body),
  };
}

const EVENT_STATUS: Readonly<Record<string, ProviderEventStatus>> = {
  'email.sent': 'sent',
  'email.delivery_delayed': 'delayed',
  'email.delivered': 'delivered',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
};

/** The provider id and status of a delivery event; null for another type or a bad body. */
function parseResendEvent(
  body: string,
): { providerId: string; status: ProviderEventStatus } | null {
  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    return null;
  }
  if (!event || typeof event !== 'object') return null;
  const { type, data } = event as { type?: unknown; data?: unknown };
  if (typeof type !== 'string' || !Object.hasOwn(EVENT_STATUS, type)) return null;
  const providerId = (data as { email_id?: unknown } | null | undefined)?.email_id;
  if (typeof providerId !== 'string' || providerId === '') return null;
  return { providerId, status: EVENT_STATUS[type] as ProviderEventStatus };
}

// ---------- Resend ----------

export interface ResendProviderOptions {
  apiKey: string;
  /** Default: `globalThis.fetch`, read at each call. */
  fetch?: typeof fetch;
  /** Default: https://api.resend.com */
  baseUrl?: string;
}

const RESEND_URL = 'https://api.resend.com';
const LIST_PAGE_SIZE = 100;
const MAX_LIST_PAGES = 1000;

/** Resend's domain status in the three the platform keeps. */
function domainStatus(status: unknown): ProviderDomainStatus {
  if (status === 'verified') return 'verified';
  if (status === 'failed' || status === 'partially_failed') return 'failed';
  return 'pending';
}

/** A record name as the full host name: Resend answers names relative to the domain. */
function fullName(name: string, domain: string | undefined): string {
  const trimmed = name.replace(/\.$/, '');
  if (!domain) return trimmed;
  const lower = trimmed.toLowerCase();
  const root = domain.toLowerCase();
  if (lower === '' || lower === '@') return domain;
  if (lower === root || lower.endsWith(`.${root}`)) return trimmed;
  return `${trimmed}.${domain}`;
}

function domainRecords(records: unknown, domain: string | undefined): ProviderDomainRecord[] {
  if (!Array.isArray(records)) return [];
  const out: ProviderDomainRecord[] = [];
  for (const r of records as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object') continue;
    if (typeof r.type !== 'string' || typeof r.name !== 'string' || typeof r.value !== 'string') {
      continue;
    }
    const record: ProviderDomainRecord = {
      type: r.type,
      name: fullName(r.name, domain),
      value: r.value,
      status: typeof r.status === 'string' ? r.status : 'pending',
    };
    if (typeof r.priority === 'number') record.priority = r.priority;
    out.push(record);
  }
  return out;
}

const ERROR_NAME = /^[a-z_]{1,60}$/;

/** The error name in the body of a refusal; undefined without a readable one. */
async function errorName(response: Response): Promise<string | undefined> {
  const body = (await response.json().catch(() => null)) as { name?: unknown } | null;
  const name = body?.name;
  return typeof name === 'string' && ERROR_NAME.test(name) ? name : undefined;
}

/** The Resend driver. Every non-ok answer throws `EmailProviderError` with the status. */
export function resendEmailProvider(options: ResendProviderOptions): EmailProvider {
  const base = (options.baseUrl ?? RESEND_URL).replace(/\/+$/, '');

  async function call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    init: { body?: unknown; headers?: Record<string, string>; allow404?: boolean } = {},
  ): Promise<Record<string, unknown> | null> {
    const doFetch = options.fetch ?? globalThis.fetch;
    const response = await doFetch(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${options.apiKey}`,
        ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...init.headers,
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    if (init.allow404 && response.status === 404) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    if (!response.ok) {
      const reason = response.status === 409 ? await errorName(response) : undefined;
      if (response.status !== 409) await response.body?.cancel().catch(() => {});
      throw new EmailProviderError(
        `email: Resend answered ${response.status}`,
        response.status,
        reason,
      );
    }
    const json = (await response.json().catch(() => null)) as unknown;
    return json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  }

  const domainPath = (providerId: string): string => `/domains/${encodeURIComponent(providerId)}`;

  return {
    name: 'resend',

    async send(m) {
      const body: Record<string, unknown> = {
        from: m.from,
        to: [m.to],
        subject: m.subject,
        html: m.html,
        text: m.text,
      };
      if (m.replyTo) body.reply_to = m.replyTo;
      if (m.attachments && m.attachments.length > 0) {
        body.attachments = m.attachments.map((a) => ({
          filename: a.filename,
          content: Buffer.from(
            a.content.buffer,
            a.content.byteOffset,
            a.content.byteLength,
          ).toString('base64'),
          content_type: a.contentType,
        }));
      }
      if (m.headers && Object.keys(m.headers).length > 0) body.headers = m.headers;
      const tags = Object.entries(m.tags ?? {});
      if (tags.length > 0) body.tags = tags.map(([name, value]) => ({ name, value }));
      const answer = await call('POST', '/emails', {
        body,
        headers: m.idempotencyKey ? { 'Idempotency-Key': m.idempotencyKey } : {},
      });
      const id = answer?.id;
      return { providerId: typeof id === 'string' && id !== '' ? id : null };
    },

    async createDomain(domain, opts) {
      const answer = await call('POST', '/domains', {
        body: { name: domain, region: opts.region || emailRegion() },
      });
      const id = answer?.id;
      if (typeof id !== 'string' || id === '') {
        throw new EmailProviderError('email: Resend answered without a domain id', 502);
      }
      return { providerId: id, records: domainRecords(answer?.records, domain) };
    },

    async verifyDomain(providerId) {
      await call('POST', `${domainPath(providerId)}/verify`);
    },

    async getDomain(providerId) {
      const answer = await call('GET', domainPath(providerId));
      const domain = typeof answer?.name === 'string' ? answer.name : undefined;
      return {
        status: domainStatus(answer?.status),
        records: domainRecords(answer?.records, domain),
      };
    },

    async removeDomain(providerId) {
      // A domain the provider no longer holds is removed already.
      await call('DELETE', domainPath(providerId), { allow404: true });
    },

    async listDomains() {
      const out: { providerId: string; domain: string }[] = [];
      let after: string | undefined;
      for (let page = 0; page < MAX_LIST_PAGES; page++) {
        const query = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
        if (after) query.set('after', after);
        const answer = await call('GET', `/domains?${query}`);
        const data = Array.isArray(answer?.data) ? (answer.data as Record<string, unknown>[]) : [];
        for (const d of data) {
          if (d && typeof d.id === 'string' && typeof d.name === 'string') {
            out.push({ providerId: d.id, domain: d.name });
          }
        }
        const last = data.at(-1)?.id;
        if (answer?.has_more !== true || typeof last !== 'string' || last === after) return out;
        after = last;
      }
      throw new EmailProviderError('email: Resend listed more domain pages than expected', 502);
    },

    verifyEvent(headers, body, nowSeconds) {
      // Never the public test secret: without EMAIL_WEBHOOK_SECRET every event is refused.
      // The key is compared, not the text: the public key without its `whsec_` prefix is refused too.
      const secret = process.env.EMAIL_WEBHOOK_SECRET;
      const key = secret ? secretKey(secret) : null;
      if (!key || key.equals(secretKey(FAKE_WEBHOOK_SECRET) as Buffer)) return false;
      return verifySvixSignature(secret, headers, body, nowSeconds);
    },

    parseEvent: parseResendEvent,
  };
}

// ---------- the fake ----------

export interface FakeProviderOptions {
  /** Domains `listDomains` answers (tests); `removeDomain` takes them off this instance's list. */
  domains?: readonly string[];
}

const FAKE_DKIM_KEY = 'p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDfakeEmailProviderKeyForLocalUse';
const FAKE_MAIL_HOST = 'feedback-smtp.fake-email.test';
const KEY_DIR = '.keys';
/** Resend keeps an idempotency key 24 hours; the fake forgets its markers after the same time. */
const KEY_TTL_MS = 24 * 60 * 60 * 1000;
const LOCAL_ENVS = new Set(['development', 'test']);

const inboxDir = (): string => process.env.FAKE_INBOX_DIR || '.tmp/inbox';

const fakeDomainId = (domain: string): string => `fake_${domain}`;

function fakeVerified(domain: string): boolean {
  return (process.env.EMAIL_FAKE_VERIFIED ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .includes(domain.toLowerCase());
}

function fakeRecords(domain: string, status: string): ProviderDomainRecord[] {
  return [
    { type: 'TXT', name: `resend._domainkey.${domain}`, value: FAKE_DKIM_KEY, status },
    { type: 'MX', name: `send.${domain}`, value: FAKE_MAIL_HOST, priority: 10, status },
    { type: 'TXT', name: `send.${domain}`, value: 'v=spf1 include:fake-email.test ~all', status },
  ];
}

function fakeDomainOf(providerId: string): string {
  if (!providerId.startsWith('fake_') || providerId.length <= 'fake_'.length) {
    throw new EmailProviderError('email: the fake provider holds no such domain', 404);
  }
  return providerId.slice('fake_'.length);
}

let keysPruned = false;
/** Once per process: removes idempotency markers older than a day. */
async function pruneKeys(dir: string): Promise<void> {
  if (keysPruned) return;
  keysPruned = true;
  const cutoff = Date.now() - KEY_TTL_MS;
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const file = join(dir, name);
    try {
      if ((await stat(file)).mtimeMs < cutoff) await rm(file, { force: true });
    } catch {
      // another process removed it first
    }
  }
}

/** The inbox file name of a stored message: the `Date.now()` it was sent at, then its id. */
const messageName = (id: string, sentAt: string): string => `${Date.parse(sentAt)}-${id}.json`;

/** Puts `file` (a whole message) into the inbox under `name`; one that is there already stays. */
async function place(file: string, dir: string, name: string): Promise<void> {
  try {
    await link(file, join(dir, name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}

/** A message as the fake stores it: the inbox file, and the marker of its key. */
interface StoredMessage {
  id: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  sentAt: string;
  from: string;
  replyTo: string | null;
  /** The attachments' file names. */
  attachments: string[];
  tags: Record<string, string>;
}

/** Whether two stored messages say the same; `id` and `sentAt` differ at every try. */
function samePayload(a: Partial<StoredMessage>, b: StoredMessage): boolean {
  const payload = ({ from, to, subject, html, text, replyTo, attachments, tags }: typeof a) =>
    // As JSON holds it, so that a tag without a value counts as the absent one it was stored as.
    JSON.parse(JSON.stringify({ from, to, subject, html, text, replyTo, attachments, tags }));
  return isDeepStrictEqual(payload(a), payload(b));
}

/**
 * Claims an idempotency key for the whole message in `temporary`, crash-safe: the marker of the
 * key is the message itself, hard-linked into place, which fails when the marker exists, so two
 * sends with one key claim it once. Null after the claim; otherwise the earlier send's provider
 * id, once that send's message is in the inbox: a process killed between its claim and its rename
 * left the marker with its message, and the marker is linked into the inbox under the name it
 * alone decides (an existing file stays). Whatever moment a send dies at, the key ends with
 * exactly one message, also when retries race. When `message` is not the one the marker holds, the
 * claim is refused as Resend refuses it (409 `KEY_USED_OTHERWISE`), after the earlier message was
 * put back.
 */
async function claimKey(
  dir: string,
  key: string,
  temporary: string,
  message: StoredMessage,
): Promise<string | null> {
  const keys = join(dir, KEY_DIR);
  await mkdir(keys, { recursive: true });
  await pruneKeys(keys);
  const file = join(keys, createHash('sha256').update(key, 'utf8').digest('hex'));
  try {
    await link(temporary, file);
    return null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const content = (await readFile(file, 'utf8')).trim();
  let earlier: Partial<StoredMessage>;
  try {
    earlier = JSON.parse(content) as Partial<StoredMessage>;
  } catch {
    // A marker of an older fake, holding the provider id alone: no message to put back.
    return content || null;
  }
  if (typeof earlier?.id !== 'string' || typeof earlier.sentAt !== 'string') return content || null;
  await place(file, dir, messageName(earlier.id, earlier.sentAt));
  if (!samePayload(earlier, message)) {
    throw new EmailProviderError('email: the fake provider answered 409', 409, KEY_USED_OTHERWISE);
  }
  return earlier.id;
}

/** The fake driver: no network, no account. Domains are stateless across processes. */
export function fakeEmailProvider(options: FakeProviderOptions = {}): EmailProvider {
  const injected = options.domains ? [...options.domains] : [];

  return {
    name: 'fake',

    async send(m) {
      const dir = inboxDir();
      await mkdir(dir, { recursive: true });
      const id = randomUUID();
      const stored: StoredMessage = {
        id,
        to: m.to,
        subject: m.subject,
        html: m.html,
        text: m.text,
        sentAt: new Date().toISOString(),
        from: m.from,
        replyTo: m.replyTo ?? null,
        attachments: (m.attachments ?? []).map((a) => a.filename),
        tags: { ...m.tags },
      };
      // Written whole under a name no reader lists (it does not end in `.json`), then renamed
      // into place: a reader listing the shared inbox meanwhile never opens half a message. With
      // an idempotency key, the whole file claims the key before the rename (`claimKey`).
      const name = messageName(id, stored.sentAt);
      const temporary = join(dir, `.${name}.tmp`);
      await writeFile(temporary, JSON.stringify(stored), 'utf8');
      if (m.idempotencyKey) {
        let earlier: string | null;
        try {
          earlier = await claimKey(dir, m.idempotencyKey, temporary, stored);
        } catch (error) {
          await rm(temporary, { force: true });
          throw error;
        }
        if (earlier) {
          await rm(temporary, { force: true });
          return { providerId: earlier, repeated: true };
        }
      }
      await rename(temporary, join(dir, name));
      // A retry that found this send's marker may have linked the message in first: a rename
      // between two links of one file leaves the temporary name behind.
      await rm(temporary, { force: true });
      return { providerId: id };
    },

    async createDomain(domain) {
      return {
        providerId: fakeDomainId(domain),
        records: fakeRecords(domain, fakeVerified(domain) ? 'verified' : 'pending'),
      };
    },

    async verifyDomain() {
      // Nothing to ask: `getDomain` reads EMAIL_FAKE_VERIFIED.
    },

    async getDomain(providerId) {
      const domain = fakeDomainOf(providerId);
      const status = fakeVerified(domain) ? 'verified' : 'pending';
      return { status, records: fakeRecords(domain, status) };
    },

    async removeDomain(providerId) {
      const at = injected.findIndex((d) => fakeDomainId(d) === providerId);
      if (at >= 0) injected.splice(at, 1);
    },

    async listDomains() {
      return injected.map((domain) => ({ providerId: fakeDomainId(domain), domain }));
    },

    verifyEvent(headers, body, nowSeconds) {
      const configured = process.env.EMAIL_WEBHOOK_SECRET;
      // The public test secret only where nothing real runs (APP_ENV development or test).
      const local = LOCAL_ENVS.has((process.env.APP_ENV ?? '').trim().toLowerCase());
      const secret = configured || (local ? FAKE_WEBHOOK_SECRET : undefined);
      return verifySvixSignature(secret, headers, body, nowSeconds);
    },

    parseEvent: parseResendEvent,
  };
}
