// Sending one signed envelope (docs/design/part-31.md 2.21; contract section 8): one POST, never a
// throw for an HTTP answer, a clean result for a network failure or a timeout. Retries are the
// caller's (TS7E). No result or error holds the URL, its query, a credential or a key, and nothing
// is logged. The one timeout covers connecting and reading the answer.

import type { RegionEnvelope } from './envelope.ts';
import type { RegionPrivateKey } from './keys.ts';
import { readLimited } from './read.ts';
import { DEFAULT_MAX_BYTES, RegionMessageError, signEnvelope } from './sign.ts';

export type SendReason = 'invalid_url' | 'timeout' | 'network' | 'redirect' | 'too_large';
export interface SendResult {
  ok: boolean;
  status: number;
  body: string;
  reason?: SendReason;
}

export const DEFAULT_SEND_TIMEOUT_MS = 10_000;
export const MAX_SEND_TIMEOUT_MS = 60_000;
export const MAX_ANSWER_BYTES = 1_048_576;

const fail = (status: number, reason: SendReason): SendResult => ({
  ok: false,
  status,
  body: '',
  reason,
});

const isLoopback = (hostname: string): boolean =>
  hostname === 'localhost' ||
  hostname.endsWith('.localhost') ||
  /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
  hostname === '[::1]';

/** The URL when it may be called: https, or http for a loopback host; no user or password. */
function usable(url: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '') return null;
  if (parsed.protocol === 'https:') return parsed;
  if (parsed.protocol === 'http:' && isLoopback(parsed.hostname)) return parsed;
  return null;
}

const timedOut = (error: unknown, signal: AbortSignal): boolean =>
  signal.aborted ||
  (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'));

/** Signs `envelope` and POSTs it once to `url`; see the contract's section 8 for every result. */
export async function sendEnvelope(
  url: string,
  envelope: RegionEnvelope,
  privateKey: RegionPrivateKey,
  options?: { timeoutMs?: number },
): Promise<SendResult> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_SEND_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_SEND_TIMEOUT_MS) {
    throw new RangeError(`timeoutMs must be an integer from 1 to ${MAX_SEND_TIMEOUT_MS}`);
  }
  const target = usable(url);
  if (target === null) return fail(0, 'invalid_url');

  const signed = signEnvelope(envelope, privateKey);
  if (Buffer.byteLength(signed.body, 'utf8') > DEFAULT_MAX_BYTES) {
    throw new RegionMessageError('too_large');
  }

  const signal = AbortSignal.timeout(timeoutMs);
  let status = 0;
  try {
    // The URL is the operator's (environment), https or a loopback http; a redirect is not followed.
    const response = await fetch(target, {
      method: 'POST',
      headers: signed.headers,
      body: signed.body,
      redirect: 'manual',
      signal,
    });
    status = response.status;
    if (response.type === 'opaqueredirect' || (status >= 300 && status < 400)) {
      await response.body?.cancel().catch(() => undefined);
      return fail(status, 'redirect');
    }
    const bytes = await readLimited(response.body, MAX_ANSWER_BYTES);
    if (bytes === null) return fail(status, 'too_large');
    return {
      ok: status >= 200 && status <= 299,
      status,
      body: new TextDecoder().decode(bytes),
    };
  } catch (error) {
    // The caught error is dropped: its text can hold the URL.
    return fail(0, timedOut(error, signal) ? 'timeout' : 'network');
  }
}
