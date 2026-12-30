// The hash of a file and its way to the store, with progress and a cancel. Loaded only when used
// (`loadFileSending` in ../index.ts).
//
// The address of an upload is a key to it, and so are its headers: no error made here holds the
// address, a header or the hash, and nothing is logged.

export type SendErrorCode = 'cancelled' | 'refused' | 'network';

const messageOf = (code: SendErrorCode, status?: number): string => {
  if (code === 'refused') return `The upload was refused (${status})`;
  return code === 'cancelled' ? 'The upload was cancelled' : 'The upload did not get through';
};

/** Why a file was not sent. `status` is the store's answer, only with `refused`. */
export class SendError extends Error {
  readonly code: SendErrorCode;
  readonly status: number | undefined;
  constructor(code: SendErrorCode, more: { status?: number; cause?: unknown } = {}) {
    super(messageOf(code, more.status), more.cause === undefined ? {} : { cause: more.cause });
    this.name = 'SendError';
    this.code = code;
    this.status = more.status;
  }
}

export interface PutFileOptions {
  url: string;
  method: string;
  headers: Readonly<Record<string, string>>;
  body: Blob;
  /** The bytes sent so far: only ever more, all of them once the store took the file. */
  onProgress?: (sentBytes: number) => void;
  /** Aborted: `SendError` `cancelled`, and no progress after it. */
  signal?: AbortSignal;
}

const stopIfCancelled = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw new SendError('cancelled');
};

/** Hex SHA-256 of the bytes of `blob`; the whole of it is in memory meanwhile. */
export async function sha256Hex(blob: Blob, signal?: AbortSignal): Promise<string> {
  stopIfCancelled(signal);
  const bytes = await blob.arrayBuffer();
  stopIfCancelled(signal);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  stopIfCancelled(signal);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Sends the bytes to the address the server gave; `SendError` when they did not arrive. */
export async function putFile(options: PutFileOptions): Promise<void> {
  stopIfCancelled(options.signal);
  // `fetch` tells no progress; who does not ask for it needs nothing else.
  await (options.onProgress ? putWithProgress(options, options.onProgress) : putPlainly(options));
}

async function putPlainly({ url, method, headers, body, signal }: PutFileOptions): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, { method, headers, body, ...(signal && { signal }) });
  } catch (cause) {
    stopIfCancelled(signal);
    // A browser quotes an address or a header it cannot read: such a cause is left out.
    const words = cause instanceof Error ? cause.message : String(cause);
    const tells = [url, ...Object.values(headers)].some((secret) => words.includes(secret));
    throw new SendError('network', tells ? {} : { cause });
  }
  if (!response.ok) throw new SendError('refused', { status: response.status });
}

function putWithProgress(
  { url, method, headers, body, signal }: PutFileOptions,
  onProgress: (sentBytes: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    let ended = false;
    let told = 0;
    const end = (error?: SendError): void => {
      if (ended) return;
      ended = true;
      signal?.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve();
    };
    const cancel = (): void => {
      // First the end, then the abort: aborting fires events of its own.
      end(new SendError('cancelled'));
      request.abort();
    };
    const tell = (sent: number): void => {
      if (ended || sent <= told) return;
      told = sent;
      onProgress(sent);
    };
    request.upload.onprogress = (event) => tell(Math.min(event.loaded, body.size));
    request.onload = () => {
      if (request.status < 200 || request.status > 299) {
        end(new SendError('refused', { status: request.status }));
        return;
      }
      tell(body.size);
      end();
    };
    request.onerror = () => end(new SendError('network'));
    request.onabort = () => end(new SendError('network'));
    signal?.addEventListener('abort', cancel);
    try {
      request.open(method, url);
      for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
      request.send(body);
    } catch {
      // The browser's own error quotes the address or the header it did not take.
      end(new SendError('network'));
    }
  });
}
