// What the door reads of a request before it looks at a ticket (Q45.1801): the method, the
// content type, the origin, and the body with hard limits on bytes, time and fields. Everything
// here is a stranger's input; nothing here touches the database.

/** The typed fields of a sending: null prototype, without the door's own fields. */
export type FormValues = Readonly<Record<string, readonly string[]>>;

/** The door's own hidden fields; they never reach the caller. */
export const DOOR_FIELDS = {
  ticket: '_ticket',
  proof: '_proof',
  trap: '_more',
  version: '_version',
  page: '_page',
  section: '_section',
} as const;

export type DoorField = keyof typeof DOOR_FIELDS;

/** A form as sent: the typed fields, and every value of each door field. */
export interface SentForm {
  body: FormValues;
  door: Record<DoorField, readonly string[]>;
}

const MAX_BODY_BYTES = 65_536;
const MAX_FIELDS = 200;
const MAX_NAME_CHARACTERS = 100;
/** What the buffer for a body starts with; it doubles as bytes arrive. */
const FIRST_BYTES = 1024;
/** How long the whole body may take to arrive. */
export const BODY_MS = 10_000;

/** A `POST` of an ordinary form in UTF-8, not compressed. */
export function isFormPost(request: Request): boolean {
  if (request.method !== 'POST') return false;
  const encoding = (request.headers.get('content-encoding') ?? '').trim().toLowerCase();
  if (encoding !== '' && encoding !== 'identity') return false;
  const [type, ...parameters] = (request.headers.get('content-type') ?? '')
    .toLowerCase()
    .split(';')
    .map((part) => part.trim());
  if (type !== 'application/x-www-form-urlencoded') return false;
  return parameters
    .filter((parameter) => /^charset\s*(=|$)/.test(parameter))
    .every((parameter) => /^charset="?utf-?8"?$/.test(parameter));
}

/** The host name of a URL text (with its port, the scheme's own when it names none), or null. */
function hostOf(text: string, withPort: boolean): string | null {
  let url: URL;
  try {
    // Not `URL.canParse`: in Node 22 it answers false for good for a text with an umlaut, after
    // some thousand calls in one process.
    url = new URL(text);
  } catch {
    return null;
  }
  const { protocol, hostname, port } = url;
  if (protocol !== 'https:' && protocol !== 'http:') return null;
  return withPort ? `${hostname}:${port || (protocol === 'https:' ? '443' : '80')}` : hostname;
}

/**
 * Whether the page that sent the request lies on `host`: by `Origin` when one is sent that is not
 * `null`, else by `Referer`. The request's own `Host` and URL are the sender's words and are not
 * read. Ports count only when `host` names one.
 */
export function isFromHost(request: Request, host: string): boolean {
  const origin = request.headers.get('origin');
  const page = origin === null || origin === 'null' ? request.headers.get('referer') : origin;
  if (page === null) return false;
  const withPort = /:\d+$/.test(host);
  const want = hostOf(`https://${host}`, withPort);
  return want !== null && hostOf(page, withPort) === want;
}

/**
 * The body as bytes. The limit is counted on what arrives, whatever `Content-Length` says, and
 * the stream is cancelled at the first byte too many or when `ms` are over.
 */
async function readBytes(request: Request, ms: number): Promise<Buffer | 'too_large' | null> {
  if (request.bodyUsed) throw new TypeError('openDoor: the body of the request was already read');
  if (request.body === null) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const cancel = (): void => {
    reader.cancel().catch(() => {});
  };
  // One buffer: many tiny chunks would each hold memory of their own. It grows with what arrives:
  // a sender that then waits holds at most twice what it sent.
  let bytes = Buffer.alloc(FIRST_BYTES);
  const end = performance.now() + ms;
  let size = 0;
  let late = false;
  // Cancelling ends a read that waits.
  const timer = setTimeout(() => {
    late = true;
    cancel();
  }, ms);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (late) return null;
      if (done) return bytes.subarray(0, size);
      // The clock too: a stream that always has a chunk ready never lets the timer run.
      if (!(value instanceof Uint8Array) || performance.now() > end) {
        cancel();
        return null;
      }
      if (size + value.byteLength > MAX_BODY_BYTES) {
        cancel();
        return 'too_large';
      }
      const needed = size + value.byteLength;
      if (needed > bytes.length) {
        const larger = Buffer.alloc(Math.min(MAX_BODY_BYTES, Math.max(needed, 2 * bytes.length)));
        larger.set(bytes.subarray(0, size));
        bytes = larger;
      }
      bytes.set(value, size);
      size = needed;
    }
  } catch {
    // The sender broke off.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The fields of a form body, or null for wrong UTF-8 (as sent or behind `%`), a broken `%`, a
 * NUL, too many fields, a name that is too long or the name `__proto__`, which would become the
 * prototype of a caller's copy. `URLSearchParams` would replace wrong bytes without a word.
 */
function parseForm(bytes: Buffer): SentForm | null {
  const all: Record<string, string[]> = Object.create(null);
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const decode = (part: string): string => decodeURIComponent(part.replaceAll('+', ' '));
    let fields = 0;
    for (const pair of text.split('&')) {
      if (pair === '') continue;
      fields += 1;
      if (fields > MAX_FIELDS) return null;
      const cut = pair.indexOf('=');
      const name = decode(cut < 0 ? pair : pair.slice(0, cut));
      const value = cut < 0 ? '' : decode(pair.slice(cut + 1));
      if (name.length > MAX_NAME_CHARACTERS || `${name}${value}`.includes('\0')) return null;
      if (name === '__proto__') return null;
      all[name] ??= [];
      all[name].push(value);
    }
  } catch {
    return null;
  }
  const door = {} as Record<DoorField, readonly string[]>;
  for (const field of Object.keys(DOOR_FIELDS) as DoorField[]) {
    door[field] = all[DOOR_FIELDS[field]] ?? [];
    delete all[DOOR_FIELDS[field]];
  }
  return { body: all, door };
}

/** Reads the form within the limits; a refusal's code otherwise. */
export async function readForm(
  request: Request,
  ms: number = BODY_MS,
): Promise<SentForm | 'too_large' | 'bad_request'> {
  const bytes = await readBytes(request, ms);
  if (bytes === 'too_large') return bytes;
  return (bytes === null ? null : parseForm(bytes)) ?? 'bad_request';
}
