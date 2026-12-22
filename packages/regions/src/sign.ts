// Signing and verifying envelopes between the control plane and the regions
// (docs/design/part-31.md 2.21, 5.2). The signature is Ed25519 over the exact bytes sent:
//
//   signed bytes  "erp-region-v1\n" + <the request body, as received>
//   header        x-erp-region-signature: v1;kid=<key id>;sig=<unpadded base64url of 64 bytes>
//
// `verifyEnvelope` refuses in a fixed order: the size (before anything is parsed), the header,
// the key id, the signature (`crypto.verify`, the only signature check: no comparison of
// signature or header text), and only then the content of the body (UTF-8, JSON, shape,
// recipient, sender, time). Each refusal is a `RegionMessageError` whose message names its code
// and nothing else: never the header, the body, a key or a value. The conventions (a header cap
// before parsing, 300 s of skew, refusals by code) follow packages/server/src/workflows/
// hook-signature.ts; its HMAC code is not used (design 2.21 needs key pairs).
//
// Receiver duties, which this package cannot enforce (TS7E's routes must):
// - read at most `maxBytes + 1` bytes of the request (`readLimited`) before `verifyEnvelope`;
// - pass the key list of the expected sender and `expectFrom`, and never put a region's public
//   key into CONTROL_PLANE_PUBLIC_KEYS;
// - keep seen ids for at least 2 × `maxSkewSeconds`, so a replay inside the skew is refused;
// - record the id in the same transaction that applies the envelope.
import { sign, verify } from 'node:crypto';
import { ENVELOPE_KEYS, isEnvelope, type RegionEnvelope } from './envelope.ts';
import { decodeBase64url, KEY_ID, type RegionPrivateKey, type RegionPublicKeys } from './keys.ts';

export const SIGNATURE_HEADER = 'x-erp-region-signature';
export const SIGNED_PREFIX = 'erp-region-v1\n';
/** The longest signature header read; a longer one is `malformed` without being parsed. */
export const MAX_SIGNATURE_HEADER = 256;
export const DEFAULT_MAX_SKEW_SECONDS = 300;
export const DEFAULT_MAX_BYTES = 1_048_576;

export const REGION_MESSAGE_CODES = Object.freeze([
  'malformed',
  'too_large',
  'unknown_key',
  'bad_signature',
  'stale',
  'wrong_recipient',
  'wrong_sender',
] as const);
export type RegionMessageCode = (typeof REGION_MESSAGE_CODES)[number];

/** A message refused (or an envelope that cannot be signed); the message is the code only. */
export class RegionMessageError extends Error {
  readonly code: RegionMessageCode;

  constructor(code: RegionMessageCode) {
    super(`region message refused: ${code}`);
    this.name = 'RegionMessageError';
    this.code = code;
  }
}

export interface SignedEnvelope {
  body: string;
  headers: { 'content-type': 'application/json'; 'x-erp-region-signature': string };
}

export interface VerifyOptions {
  expectTo: string;
  expectFrom?: string;
  now?: Date;
  maxSkewSeconds?: number;
  maxBytes?: number;
}

const HEADER = /^v1;kid=([a-z0-9-]{1,32});sig=([A-Za-z0-9_-]{86})$/;
const SIGNATURE_BYTES = 64;
const PREFIX_BYTES = Buffer.from(SIGNED_PREFIX, 'utf8');

const signedBytes = (body: Uint8Array): Buffer => Buffer.concat([PREFIX_BYTES, body]);

/** The body text and signature header of `envelope`; never capped in size (sender and receiver cap). */
export function signEnvelope(
  envelope: RegionEnvelope,
  privateKey: RegionPrivateKey,
): SignedEnvelope {
  const key = privateKey?.key;
  if (
    typeof privateKey?.kid !== 'string' ||
    !KEY_ID.test(privateKey.kid) ||
    key?.type !== 'private' ||
    key.asymmetricKeyType !== 'ed25519'
  ) {
    throw new TypeError('signEnvelope needs a private key of loadPrivateKey');
  }
  if (!isEnvelope(envelope)) throw new RegionMessageError('malformed');
  const ordered = Object.fromEntries(
    ENVELOPE_KEYS.map((k) => [k, (envelope as Record<string, unknown>)[k]]),
  );
  let body: string;
  try {
    body = JSON.stringify(ordered);
    // What the receiver will parse must be an envelope too (a body JSON cannot write is dropped
    // or changed by JSON.stringify).
    if (!isEnvelope(JSON.parse(body))) throw new RegionMessageError('malformed');
  } catch {
    throw new RegionMessageError('malformed');
  }
  const sig = sign(null, signedBytes(Buffer.from(body, 'utf8')), key);
  return {
    body,
    headers: {
      'content-type': 'application/json',
      [SIGNATURE_HEADER]: `v1;kid=${privateKey.kid};sig=${sig.toString('base64url')}`,
    } as SignedEnvelope['headers'],
  };
}

type Checked = {
  expectTo: string;
  expectFrom: string | undefined;
  now: Date;
  maxSkewSeconds: number;
  maxBytes: number;
};

/** The options, or a TypeError (a caller's mistake, not a refusal); no value in the message. */
function checkOptions(publicKeys: RegionPublicKeys, options: VerifyOptions): Checked {
  if (typeof publicKeys?.get !== 'function')
    throw new TypeError('verifyEnvelope needs the public keys of loadPublicKeys');
  if (typeof options !== 'object' || options === null)
    throw new TypeError('verifyEnvelope needs options');
  const {
    expectTo,
    expectFrom,
    now = new Date(),
    maxSkewSeconds = DEFAULT_MAX_SKEW_SECONDS,
    maxBytes = DEFAULT_MAX_BYTES,
  } = options;
  if (typeof expectTo !== 'string' || !KEY_ID.test(expectTo))
    throw new TypeError('expectTo is not a key id');
  if (expectFrom !== undefined && (typeof expectFrom !== 'string' || !KEY_ID.test(expectFrom))) {
    throw new TypeError('expectFrom is not a key id');
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()))
    throw new TypeError('now is not a valid date');
  if (
    typeof maxSkewSeconds !== 'number' ||
    !Number.isFinite(maxSkewSeconds) ||
    maxSkewSeconds < 0
  ) {
    throw new TypeError('maxSkewSeconds is not a finite number of 0 or more');
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0)
    throw new TypeError('maxBytes is not a positive integer');
  return { expectTo, expectFrom, now, maxSkewSeconds, maxBytes };
}

/** The envelope of `rawBody` when its signature, recipient, sender and time are right. */
export function verifyEnvelope(
  rawBody: string | Uint8Array,
  header: string | null | undefined,
  publicKeys: RegionPublicKeys,
  options: VerifyOptions,
): RegionEnvelope {
  const o = checkOptions(publicKeys, options);

  // 1. The size, before anything is parsed. UTF-8 never has fewer bytes than UTF-16 units, so a
  //    string longer than the limit is refused before it is encoded.
  let bytes: Uint8Array;
  if (typeof rawBody === 'string') {
    if (rawBody.length > o.maxBytes) throw new RegionMessageError('too_large');
    bytes = Buffer.from(rawBody, 'utf8');
  } else if (rawBody instanceof Uint8Array) {
    bytes = rawBody;
  } else {
    throw new RegionMessageError('malformed');
  }
  if (bytes.byteLength > o.maxBytes) throw new RegionMessageError('too_large');

  // 2. The header: its length, its grammar, a canonical signature of 64 bytes.
  if (typeof header !== 'string' || header.length > MAX_SIGNATURE_HEADER)
    throw new RegionMessageError('malformed');
  const match = HEADER.exec(header);
  if (match === null) throw new RegionMessageError('malformed');
  const kid = match[1] as string;
  const signature = decodeBase64url(match[2] as string);
  if (signature === null || signature.length !== SIGNATURE_BYTES)
    throw new RegionMessageError('malformed');

  // 3. The key id: the only data-dependent exit before the signature.
  const key = publicKeys.get(kid);
  if (key === undefined) throw new RegionMessageError('unknown_key');

  // 4. The signature over the prefix and the exact bytes received.
  if (!verify(null, signedBytes(bytes), key, signature))
    throw new RegionMessageError('bad_signature');

  // 5. Only now is the body read: UTF-8 (a byte order mark is kept, so JSON refuses it), JSON, shape.
  let envelope: unknown;
  try {
    envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch {
    throw new RegionMessageError('malformed');
  }
  if (!isEnvelope(envelope)) throw new RegionMessageError('malformed');

  // 6 to 8. Recipient, sender, time (exactly the skew is accepted, both directions).
  if (envelope.to !== o.expectTo) throw new RegionMessageError('wrong_recipient');
  if (o.expectFrom !== undefined && envelope.from !== o.expectFrom)
    throw new RegionMessageError('wrong_sender');
  if (Math.abs(o.now.getTime() - Date.parse(envelope.issuedAt)) > o.maxSkewSeconds * 1000) {
    throw new RegionMessageError('stale');
  }
  return envelope;
}
