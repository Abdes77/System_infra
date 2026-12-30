// @vitest-environment node
// TIMPSCS03: the hash of a file and its way to the store: progress in order, a cancel, a refusal
// and a broken line, none of which tells the address, a header or the hash.
import { createHash } from 'node:crypto';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { putFile, SendError, sha256Hex } from '../../src/files/send.ts';
import { loadFileSending } from '../../src/index.ts';

const URL_OF_STORE = 'https://store.example/key?signature=secret';
const HASH = 'c0ffee'.repeat(10);
const upload = {
  url: URL_OF_STORE,
  method: 'PUT',
  headers: { 'content-type': 'text/csv', 'x-checksum': HASH },
};
const body = new Blob(['0123456789']);

/** The browser's request, moved by the test. */
class FakeRequest {
  static last: FakeRequest;
  static failing: Error | undefined;
  readonly upload: { onprogress?: (event: { loaded: number }) => void } = {};
  readonly calls: unknown[][] = [];
  status = 0;
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  constructor() {
    FakeRequest.last = this;
  }
  open(...args: unknown[]) {
    if (FakeRequest.failing) throw FakeRequest.failing;
    this.calls.push(['open', ...args]);
  }
  setRequestHeader(...args: unknown[]) {
    this.calls.push(['header', ...args]);
  }
  send(...args: unknown[]) {
    this.calls.push(['send', ...args]);
  }
  abort() {
    this.calls.push(['abort']);
    // As a browser does: a last progress event, then the abort.
    this.upload.onprogress?.({ loaded: 0 });
    this.upload.onprogress?.({ loaded: 9 });
    this.onabort?.();
  }
  answer(status: number) {
    this.status = status;
    this.onload?.();
  }
}

const logged = vi.fn();

beforeEach(() => {
  FakeRequest.failing = undefined;
  vi.stubGlobal('XMLHttpRequest', FakeRequest);
  logged.mockClear();
  for (const way of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, way).mockImplementation(logged);
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const errorOf = async (sending: Promise<unknown>): Promise<SendError> => {
  const error = await sending.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SendError);
  return error as SendError;
};

/** Nothing of the upload in the message, the stack, any member of the error, or a log. */
function tellsNothing(error: Error) {
  const told = [error.message, error.stack, inspect(error, { showHidden: true, depth: 9 })];
  for (const secret of [URL_OF_STORE, 'store.example', 'signature', HASH, 'x-checksum']) {
    for (const text of told) expect(text).not.toContain(secret);
  }
  expect(logged).not.toHaveBeenCalled();
}

describe('sha256Hex', () => {
  it('is the hex hash of the bytes', async () => {
    expect(await sha256Hex(body)).toBe(createHash('sha256').update('0123456789').digest('hex'));
  });

  it('stops when it is cancelled, before and while the bytes are read', async () => {
    const read = vi.fn(async () => new ArrayBuffer(1));
    const blob = { arrayBuffer: read } as unknown as Blob;
    expect((await errorOf(sha256Hex(blob, AbortSignal.abort()))).code).toBe('cancelled');
    expect(read).not.toHaveBeenCalled();

    const digest = vi.spyOn(crypto.subtle, 'digest');
    const cancel = new AbortController();
    const hashing = sha256Hex(blob, cancel.signal);
    cancel.abort();
    expect((await errorOf(hashing)).code).toBe('cancelled');
    expect(digest).not.toHaveBeenCalled();
  });
});

describe('putFile with progress', () => {
  it('sends exactly what it is given and tells the bytes in order, each once', async () => {
    const sent: number[] = [];
    const sending = putFile({ ...upload, body, onProgress: (n) => sent.push(n) });
    const request = FakeRequest.last;
    expect(request.calls).toEqual([
      ['open', 'PUT', URL_OF_STORE],
      ['header', 'content-type', 'text/csv'],
      ['header', 'x-checksum', HASH],
      ['send', body],
    ]);
    for (const loaded of [0, 3, 3, 2, 7]) request.upload.onprogress?.({ loaded });
    expect(sent).toEqual([3, 7]);
    request.answer(200);
    await expect(sending).resolves.toBeUndefined();
    expect(sent).toEqual([3, 7, 10]);
    request.upload.onprogress?.({ loaded: 10 });
    expect(sent).toEqual([3, 7, 10]);
  });

  it('cancelled in the middle stops the request and tells no more progress', async () => {
    const sent: number[] = [];
    const cancel = new AbortController();
    const sending = putFile({
      ...upload,
      body,
      onProgress: (n) => sent.push(n),
      signal: cancel.signal,
    });
    const request = FakeRequest.last;
    request.upload.onprogress?.({ loaded: 4 });
    cancel.abort();
    request.upload.onprogress?.({ loaded: 8 });
    request.answer(200);
    const error = await errorOf(sending);
    expect(error).toMatchObject({ code: 'cancelled', status: undefined });
    expect(request.calls.filter(([call]) => call === 'abort')).toHaveLength(1);
    expect(sent).toEqual([4]);
    tellsNothing(error);
  });

  it('cancelled before it starts makes no request, and after it ended does nothing', async () => {
    const onProgress = vi.fn();
    const before = FakeRequest.last;
    const signal = AbortSignal.abort();
    expect((await errorOf(putFile({ ...upload, body, onProgress, signal }))).code).toBe(
      'cancelled',
    );
    expect(FakeRequest.last).toBe(before);

    const cancel = new AbortController();
    const sending = putFile({ ...upload, body, onProgress, signal: cancel.signal });
    FakeRequest.last.answer(204);
    await sending;
    cancel.abort();
    expect(FakeRequest.last.calls).not.toContainEqual(['abort']);
  });

  it.each([403, 500, 302])('a refusal (%i) gives its status and nothing else', async (status) => {
    const sent: number[] = [];
    const sending = putFile({ ...upload, body, onProgress: (n) => sent.push(n) });
    FakeRequest.last.answer(status);
    const error = await errorOf(sending);
    expect(error).toMatchObject({
      name: 'SendError',
      code: 'refused',
      status,
      message: `The upload was refused (${status})`,
    });
    expect(sent).toEqual([]);
    tellsNothing(error);
  });

  it('a broken line is network', async () => {
    const sending = putFile({ ...upload, body, onProgress: () => {} });
    FakeRequest.last.onerror?.();
    const error = await errorOf(sending);
    expect(error).toMatchObject({ code: 'network', status: undefined });
    tellsNothing(error);
  });

  it('an address the browser does not take is network, without its words', async () => {
    FakeRequest.failing = new Error(`Failed to open '${URL_OF_STORE}'`);
    const error = await errorOf(putFile({ ...upload, body, onProgress: () => {} }));
    expect(error.code).toBe('network');
    tellsNothing(error);
  });
});

describe('putFile without progress', () => {
  it('is one plain request, cancelled by the signal', async () => {
    const put = vi.fn(async (_url: string, _init: RequestInit) => new Response(null));
    vi.stubGlobal('fetch', put);
    const cancel = new AbortController();
    await putFile({ ...upload, body, signal: cancel.signal });
    expect(put.mock.calls).toEqual([
      [URL_OF_STORE, { method: 'PUT', headers: upload.headers, body, signal: cancel.signal }],
    ]);

    put.mockImplementationOnce(async () => {
      cancel.abort();
      throw cancel.signal.reason;
    });
    const error = await errorOf(putFile({ ...upload, body, signal: cancel.signal }));
    expect(error.code).toBe('cancelled');
    tellsNothing(error);
  });

  it('a refusal and a failure tell nothing of the upload', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 403 }));
    const refused = await errorOf(putFile({ ...upload, body }));
    expect(refused).toMatchObject({ code: 'refused', status: 403 });
    tellsNothing(refused);

    for (const secret of [URL_OF_STORE, HASH]) {
      vi.stubGlobal('fetch', async () => {
        throw new TypeError(`Failed to parse ${secret}`);
      });
      const failed = await errorOf(putFile({ ...upload, body }));
      expect(failed).toMatchObject({ code: 'network', status: undefined });
      expect(failed.cause).toBeUndefined();
      tellsNothing(failed);
    }
  });

  it('keeps the cause of a failure that names nothing', async () => {
    const cause = new TypeError('Failed to fetch');
    vi.stubGlobal('fetch', async () => {
      throw cause;
    });
    const failed = await errorOf(putFile({ ...upload, body }));
    expect(failed).toMatchObject({ code: 'network', cause });
    tellsNothing(failed);
  });
});

it('is reached through its loader', async () => {
  expect(await loadFileSending()).toMatchObject({ putFile, sha256Hex, SendError });
});
