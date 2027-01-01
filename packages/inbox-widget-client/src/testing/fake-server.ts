// The three routes of the website chat as the server has them, and the store its signed addresses
// lead to, held in memory, for tests. The cases
// of contract-cases.ts run against it here, and against the real routes in
// packages/server/test/inbox/widget/client-contract.test.ts. What may be sent is checked by
// src/input.ts and src/files.ts, the client's copy of the server's rules.

import { checkFile } from '../files.ts';
import { checkProfile, checkText, isWidgetKey, lengthOf } from '../input.ts';
import {
  AFTER_MAX,
  FILE_NAME_MAX,
  LIST_LIMIT,
  MAX_FILE_BYTES,
  MESSAGES_PATH,
  MESSAGES_PER_MINUTE,
  NAME_MAX,
  NEW_SESSIONS_PER_HOUR,
  SESSION_PATH,
  SESSION_PATH_CALLS_PER_MINUTE,
  TOKEN_MAX_LENGTH,
  TOKEN_TTL_MS,
  UNFINISHED_FILES_MAX,
  UPLOAD_TTL_MS,
  type WidgetAuthor,
  type WidgetListItem,
} from '../wire.ts';
import type { ContractTarget } from './contract-cases.ts';

export interface FakeMessage {
  id: string;
  author: WidgetAuthor;
  body: string;
  /** The name of the file it came with; the list tells nothing of it. */
  file?: string;
}

/** An upload the server started. */
export interface FakeUpload {
  fileId: string;
  name: string;
  /** `waiting` for its bytes or its message, `sent` with one, or `failed` its checks. */
  state: 'waiting' | 'sent' | 'failed';
  /** The bytes are there. */
  stored: boolean;
}

export interface FakeWidgetServer extends ContractTarget {
  /** The two origins the widget is allowed on; `site` and `otherSite` are these. */
  sites: [string, string];
  /** Every request that reached the server, preflights included, with its body unread. */
  calls: Request[];
  /** Every message accepted or written, in the order it came, whether it is visible or not. */
  messages(): FakeMessage[];
  /** While offline every call fails as a lost connection does and nothing happens. */
  setOffline(offline: boolean): void;
  /** The next accepted message is stored and visible, but its answer never arrives. */
  loseNextPostAnswer(): void;
  /** Every call but a preflight is answered with this status and no CORS header; null ends it. */
  answerWith(status: 500 | 502 | 503 | null): void;
  /** Every upload started, in order. */
  uploads(): FakeUpload[];
  /** The next message with a file finds that its bytes are not of the type announced. */
  failNextContent(): void;
  /** Ends the session of this token, as the server does when it revokes one. */
  revoke(token: string): void;
}

export interface FakeWidgetServerOptions {
  /** The server's time in milliseconds. `advance` moves tokens and sessions further on. */
  now?: () => number;
  /**
   * Where the signed addresses lead: a bucket on an origin of its own, which answers a second `PUT`
   * with 412, or the API's own host as with the local store, 409 and an address without an origin.
   */
  store?: 'bucket' | 'local';
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const BEARER = /^Bearer\s+([A-Za-z0-9._-]{1,2000})$/;
const SESSION_MEMBERS = new Set(['key', 'token', 'name', 'email', 'phone']);
const GREETING = 'greeting';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const UPLOAD_MEMBERS = new Set(['name', 'size', 'type', 'sha256']);
const BUCKET = 'https://bucket.files.example';
const LOCAL_UPLOAD_PATH = '/api/files/local/upload/';

interface Message extends FakeMessage {
  at: string;
  /** Its place among everything that happened: when it was accepted or written. */
  createdSeq: number;
  /** Its place in the list; undefined while it is on its way. */
  visibleSeq: number | undefined;
}

interface Conversation {
  messages: Message[];
  closed: boolean;
}

interface Session {
  origin: string;
  revoked: boolean;
  /** Accepted messages of the visitor that are not stored yet. */
  pending: Message[];
  /** Uploads started and neither sent nor failed. */
  files: Set<Upload>;
  conversations: Conversation[];
}

interface Upload extends FakeUpload {
  size: number;
  type: string;
  sha256: string;
  expiresAt: number;
}

/** A fixed-window counter per key, like the server's limiters. */
function counter(windowMs: number, now: () => number) {
  const windows = new Map<string, { start: number; count: number }>();
  return (key: string, add = 1) => {
    const at = now();
    const start = Math.floor(at / windowMs) * windowMs;
    let entry = windows.get(key);
    if (entry?.start !== start) {
      entry = { start, count: 0 };
      windows.set(key, entry);
    }
    entry.count += add;
    return {
      count: entry.count,
      retryAfter: Math.max(1, Math.ceil((start + windowMs - at) / 1000)),
    };
  };
}

function random(bytes: number): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...values))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function errorBody(code: string, status: number) {
  return JSON.stringify({ json: { defined: false, code, status, message: code }, meta: [] });
}

function plain(code: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(errorBody(code, status), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const refusal = () => plain('UNAUTHENTICATED', 401);

const readableHeaders = (origin: string): Record<string, string> => ({
  'access-control-allow-origin': origin,
  vary: 'Origin',
  'cache-control': 'no-store',
});

function ok(body: unknown, origin: string): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...readableHeaders(origin) },
  });
}

const limited = (origin: string, retryAfter: number) =>
  plain('TOO_MANY_REQUESTS', 429, {
    ...readableHeaders(origin),
    'access-control-expose-headers': 'retry-after',
    'retry-after': String(retryAfter),
  });

/** The chat takes nobody for now: told only to a page that would else be answered. */
const closed = (origin: string) => plain('FORBIDDEN', 403, readableHeaders(origin));

const base64 = (hex: string): string =>
  btoa(String.fromCharCode(...(hex.match(/../g) ?? []).map((byte) => Number.parseInt(byte, 16))));

/** The SHA-256 of the bytes in hex, as a page's `crypto.subtle` gives it. */
export async function sha256Hex(bytes: Uint8Array | ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as ArrayBuffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The body, whatever its `content-type` says: the server does not look at that. */
function jsonObject(bytes: ArrayBuffer): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function createFakeWidgetServer(options: FakeWidgetServerOptions = {}): FakeWidgetServer {
  const now = options.now ?? Date.now;
  let offset = 0;
  /** The time of tokens, sessions and messages; the counters stay on `now`. */
  const time = () => now() + offset;

  const key = 'wpk_FakeWidgetKeyForTests000';
  const sites: [string, string] = ['https://shop.example.com', 'https://blog.example.org'];
  const calls: Request[] = [];
  const tokens = new Map<string, { session: Session; expiresAt: number }>();
  const all: Message[] = [];
  const sessions: Session[] = [];
  const pathCalls = counter(MINUTE_MS, now);
  const newSessions = counter(HOUR_MS, now);
  const sent = counter(MINUTE_MS, now);
  let seq = 0;
  let offline = false;
  let loseAnswer = false;
  let failContent = false;
  const uploads: Upload[] = [];
  let fault: number | null = null;
  let shut = false;

  const live = (token: string, origin: string): Session | null => {
    const found = tokens.get(token);
    if (!found || found.session.revoked || found.expiresAt <= time()) return null;
    return found.session.origin === origin ? found.session : null;
  };

  const write = (author: WidgetAuthor, body: string, file?: string): Message => {
    const message: Message = {
      id: crypto.randomUUID(),
      author,
      body,
      at: new Date(time()).toISOString(),
      createdSeq: ++seq,
      visibleSeq: undefined,
      ...(file === undefined ? {} : { file }),
    };
    all.push(message);
    return message;
  };

  /** The conversation the list shows: the open one, else the newest. */
  const shown = (session: Session): Conversation | undefined =>
    session.conversations.find((c) => !c.closed) ?? session.conversations.at(-1);

  const holding = (messageId: string): { session: Session; conversation: Conversation } => {
    for (const session of sessions) {
      for (const conversation of session.conversations) {
        if (conversation.messages.some((m) => m.id === messageId)) {
          return { session, conversation };
        }
      }
    }
    throw new Error(`no conversation holds the message ${messageId}`);
  };

  /** The job that files a visitor's message into the open conversation, or a new one. */
  const storeNow = (messageId: string) => {
    for (const session of sessions) {
      const index = session.pending.findIndex((m) => m.id === messageId);
      if (index < 0) continue;
      const [message] = session.pending.splice(index, 1) as [Message];
      let conversation = session.conversations.find((c) => !c.closed);
      if (!conversation) {
        conversation = { messages: [], closed: false };
        session.conversations.push(conversation);
      }
      message.visibleSeq = ++seq;
      conversation.messages.push(message);
      return;
    }
    throw new Error(`no message ${messageId} is waiting to be stored`);
  };

  function startSession(bytes: ArrayBuffer, origin: string, address: string | null): Response {
    const body = jsonObject(bytes);
    if (!body || Object.keys(body).some((member) => !SESSION_MEMBERS.has(member))) return refusal();
    const { key: given, token, name, email, phone } = body;
    if (!isWidgetKey(given) || given !== key || !sites.includes(origin)) return refusal();
    // Any text of a token's length may be offered; one that proves nothing starts a new session.
    if (
      token !== undefined &&
      (typeof token !== 'string' || token === '' || lengthOf(token) > TOKEN_MAX_LENGTH)
    ) {
      return refusal();
    }
    // The server measures a name before it joins the spaces; the client sends it joined.
    if (typeof name === 'string' && lengthOf(name.trim()) > NAME_MAX) return refusal();
    try {
      checkProfile({ name, email, phone } as { name?: string });
    } catch {
      return refusal();
    }
    if (shut) return closed(origin);
    let session = token === undefined ? null : live(token, origin);
    const resumed = session !== null;
    if (!session) {
      // Without an address nothing is counted: such visitors must not share one count.
      if (address !== null) {
        const { count, retryAfter } = newSessions(`${address}|${key}`);
        if (count > NEW_SESSIONS_PER_HOUR) return limited(origin, retryAfter);
      }
      session = { origin, revoked: false, pending: [], files: new Set(), conversations: [] };
      sessions.push(session);
    }
    const next = `${random(12)}.${random(24)}`;
    const expiresAt = time() + TOKEN_TTL_MS;
    tokens.set(next, { session, expiresAt });
    return ok(
      { token: next, greeting: GREETING, expiresAt: new Date(expiresAt).toISOString(), resumed },
      origin,
    );
  }

  function post(bytes: ArrayBuffer, session: Session, token: string): Response {
    const body = jsonObject(bytes);
    if (!body) return refusal();
    if ('uploadStart' in body) return startUpload(body, session, token);
    const { text: words, fileId, ...others } = body;
    if (Object.keys(others).length > 0) return refusal();
    if (fileId !== undefined && !(typeof fileId === 'string' && UUID.test(fileId))) {
      return refusal();
    }
    let text = '';
    const blank = typeof words === 'string' && words.trim() === '';
    if (fileId === undefined || !(words === undefined || blank)) {
      try {
        text = checkText(words as string);
      } catch {
        return refusal();
      }
    }
    if (shut) return closed(session.origin);
    const { count, retryAfter } = sent(tokenId(token));
    if (count > MESSAGES_PER_MINUTE) return limited(session.origin, retryAfter);
    const upload = [...session.files].find((file) => file.fileId === fileId);
    if (fileId !== undefined) {
      if (!upload) return refusal();
      session.files.delete(upload);
      const good = upload.stored && !failContent;
      failContent = false;
      upload.state = good ? 'sent' : 'failed';
      if (!good) return refusal();
    }
    const message = write('customer', text, upload?.name);
    session.pending.push(message);
    if (loseAnswer) {
      loseAnswer = false;
      storeNow(message.id);
      throw new TypeError('the answer was lost');
    }
    return ok({ messageId: message.id }, session.origin);
  }

  function startUpload(body: Record<string, unknown>, session: Session, token: string): Response {
    const given = body.uploadStart;
    if (Object.keys(body).length > 1 || typeof given !== 'object' || given === null) {
      return refusal();
    }
    if (Object.keys(given).some((member) => !UPLOAD_MEMBERS.has(member))) return refusal();
    const { name, size, type, sha256 } = given as Record<string, unknown>;
    if (typeof name !== 'string' || name === '' || lengthOf(name) > FILE_NAME_MAX) return refusal();
    if (!(Number.isInteger(size) && (size as number) >= 1 && (size as number) <= MAX_FILE_BYTES)) {
      return refusal();
    }
    if (typeof type !== 'string' || type === '' || lengthOf(type) > 255) return refusal();
    if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256)) return refusal();
    if (shut) return closed(session.origin);
    const { count, retryAfter } = sent(tokenId(token));
    if (count > MESSAGES_PER_MINUTE) return limited(session.origin, retryAfter);
    let taken: string;
    try {
      taken = checkFile({ name, type, size: size as number }).type;
    } catch {
      return refusal();
    }
    if (session.files.size >= UNFINISHED_FILES_MAX) return refusal();
    const upload: Upload = {
      fileId: crypto.randomUUID(),
      name,
      state: 'waiting',
      stored: false,
      size: size as number,
      type: taken,
      sha256: sha256.toLowerCase(),
      expiresAt: time() + UPLOAD_TTL_MS,
    };
    uploads.push(upload);
    session.files.add(upload);
    const signed = {
      url: options.store === 'local' ? `${LOCAL_UPLOAD_PATH}${upload.fileId}` : addressOf(upload),
      method: 'PUT',
      headers: headersOf(upload),
    };
    const expiresAt = new Date(upload.expiresAt).toISOString();
    return ok({ fileId: upload.fileId, upload: signed, expiresAt }, session.origin);
  }

  const addressOf = ({ fileId }: Upload) =>
    `${BUCKET}/t/${fileId}?X-Amz-Signature=signed-${fileId}`;

  /** What the `PUT` has to carry. */
  const headersOf = ({ type, sha256 }: Upload): Record<string, string> => ({
    'content-type': type,
    ...(options.store === 'local'
      ? {}
      : { 'if-none-match': '*', 'x-amz-checksum-sha256': base64(sha256) }),
  });

  /** The store behind the signed addresses. Like a bucket it lets every site read its answers. */
  async function putFile(request: Request, bytes: ArrayBuffer): Promise<Response> {
    const origin = request.headers.get('origin');
    const cors: Record<string, string> =
      origin === null ? {} : { 'access-control-allow-origin': origin };
    const answer = (status: number) => new Response(null, { status, headers: cors });
    if (request.method === 'OPTIONS') {
      const names = request.headers.get('access-control-request-headers') ?? '';
      cors['access-control-allow-methods'] = 'PUT';
      cors['access-control-allow-headers'] = names;
      return answer(204);
    }
    const upload = uploads.find((u) => request.url.includes(u.fileId));
    if (request.method !== 'PUT' || !upload || upload.expiresAt <= time()) return answer(403);
    for (const [name, value] of Object.entries(headersOf(upload))) {
      if (request.headers.get(name) !== value) return answer(403);
    }
    if (upload.stored) return answer(options.store === 'local' ? 409 : 412);
    if (bytes.byteLength !== upload.size) return answer(400);
    if ((await sha256Hex(bytes)) !== upload.sha256) return answer(400);
    upload.stored = true;
    return answer(200);
  }

  /** The counters are per session, whichever of its tokens is used. */
  const tokenId = (token: string): string => {
    const found = tokens.get(token);
    if (!found) throw new Error('no session has this token');
    return String(sessions.indexOf(found.session));
  };

  function listMessages(url: URL, session: Session): Response {
    const names = [...url.searchParams.keys()];
    const given = url.searchParams.get('after') ?? '';
    if (names.some((n) => n !== 'after') || names.length > 1 || lengthOf(given) > AFTER_MAX) {
      return refusal();
    }
    if (shut) return closed(session.origin);
    const read = /^c(\d{1,15})$/.exec(given);
    const after = read ? Number(read[1]) : 0;
    const conversation = shown(session);
    const inConversation = conversation?.messages ?? [];
    const page = inConversation
      .filter((m) => m.visibleSeq !== undefined && m.visibleSeq > after)
      .sort((a, b) => (a.visibleSeq as number) - (b.visibleSeq as number))
      .slice(0, LIST_LIMIT);
    // The cursor stops before the oldest message that is still on its way.
    const onTheWay = [
      ...session.pending,
      ...inConversation.filter((m) => m.visibleSeq === undefined),
    ];
    const hold = Math.min(...onTheWay.map((m) => m.createdSeq - 1));
    const last = page.at(-1)?.visibleSeq ?? after;
    const next = Math.max(after, Math.min(last, hold));
    const items: WidgetListItem[] = page.map(({ id, author, body, at }) => ({
      id,
      author,
      body,
      at,
    }));
    const unchanged = read ? given : '';
    // Without a conversation a cursor it can read comes back too.
    const cursor = !conversation || next === after ? unchanged : `c${next}`;
    return ok({ items, cursor }, session.origin);
  }

  async function handle(request: Request): Promise<Response> {
    if (offline) throw new TypeError('offline');
    calls.push(request.clone());
    const bytes = await request.arrayBuffer();
    const toStore =
      request.url.startsWith(`${BUCKET}/`) ||
      (options.store === 'local' && request.url.includes(LOCAL_UPLOAD_PATH));
    if (toStore) return putFile(request, bytes);
    if (bytes.byteLength > MAX_BODY_BYTES) return plain('PAYLOAD_TOO_LARGE', 413);
    const url = new URL(request.url);
    const { method } = request;
    const address = request.headers.get('x-forwarded-for');
    const onSession = url.pathname === SESSION_PATH;
    if (!onSession && url.pathname !== MESSAGES_PATH) return plain('NOT_FOUND', 404);
    if (onSession && address !== null) {
      const { count, retryAfter } = pathCalls(address);
      if (count > SESSION_PATH_CALLS_PER_MINUTE) {
        return plain('TOO_MANY_REQUESTS', 429, { 'retry-after': String(retryAfter) });
      }
    }
    const origin = request.headers.get('origin');
    if (method === 'OPTIONS') {
      const headers: Record<string, string> = { vary: 'Origin' };
      if (origin !== null && origin !== 'null') {
        headers['access-control-allow-origin'] = origin;
        headers['access-control-allow-methods'] = 'GET,POST,OPTIONS';
        headers['access-control-allow-headers'] = 'authorization,content-type';
        headers['access-control-max-age'] = '600';
      }
      return new Response(null, { status: 204, headers });
    }
    if (fault !== null) return plain('INTERNAL_SERVER_ERROR', fault);
    if (origin === null || origin === 'null') return refusal();
    if (onSession) {
      return method === 'POST' ? startSession(bytes, origin, address) : plain('NOT_FOUND', 404);
    }
    const token = BEARER.exec(request.headers.get('authorization') ?? '')?.[1];
    const session = token === undefined ? null : live(token, origin);
    if (token === undefined || !session) return refusal();
    if (method === 'GET') return listMessages(url, session);
    if (method === 'POST') return post(bytes, session, token);
    return plain('NOT_FOUND', 404);
  }

  return {
    handle,
    base: 'https://api.widget.example',
    key,
    sites,
    site: sites[0],
    otherSite: sites[1],
    strangerSite: 'https://stranger.example.net',
    calls,
    advance(ms) {
      offset += ms;
    },
    async store(messageId) {
      storeNow(messageId);
    },
    async reply(messageId, text, author, state) {
      const { conversation } = holding(messageId);
      const message = write(author, text);
      conversation.messages.push(message);
      const settle = async () => {
        message.visibleSeq ??= ++seq;
      };
      if (state === 'sent') await settle();
      return { id: message.id, settle };
    },
    async fillMessages(token, count) {
      sent(tokenId(token), count);
    },
    async closeConversation(messageId) {
      holding(messageId).conversation.closed = true;
    },
    sessions: async () => sessions.length,
    async setOpen(open) {
      shut = !open;
    },
    messages: () =>
      all.map(({ id, author, body, file }) => ({
        id,
        author,
        body,
        ...(file === undefined ? {} : { file }),
      })),
    uploads: () =>
      uploads.map(({ fileId, name, state, stored }) => ({ fileId, name, state, stored })),
    failNextContent() {
      failContent = true;
    },
    setOffline(value) {
      offline = value;
    },
    loseNextPostAnswer() {
      loseAnswer = true;
    },
    answerWith(status) {
      fault = status;
    },
    revoke(token) {
      const found = tokens.get(token);
      if (found) found.session.revoked = true;
    },
  };
}
