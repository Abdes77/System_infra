# TS7D contract: @erp/regions

The one contract the steps of track TS7D build against (design part 31, 2.21, 2.29, 4.2, 5.2;
autobuild/SPEC.md Q31.20 to Q31.24). `autobuild/steps/ts7d-checks.mjs` checks it at every gate.
Sections 1 to 7 and 11 are TS7DS01's; 8 to 10 are TS7DS02's.

## 1. Package and wiring

- `packages/regions/package.json`: name `@erp/regions`, version `0.0.0`, `private`, `type: module`, `sideEffects: false`,
  `exports` exactly `{ ".": "./src/index.ts" }`, script `typecheck: tsc --noEmit`, `dependencies` exactly
  `{ "@erp/db": "workspace:*" }`, `devDependencies` `@types/node`, `typescript`, `vitest` (`catalog:`). `tsconfig.json` as
  packages/print's, `include` `["src", "test"]` (TS7DS02 adds `"scripts"`). Lockfile by `pnpm install` (not `--offline`).
- `src` imports only relative `.ts` files, `node:crypto` and `@erp/db/id`. `src/index.ts` re-exports every name of section 2.
- Tests: every file starts with `// @vitest-environment node` (the package stays out of `nodePackages` of vitest.config.ts,
  like `@erp/tax` and `@erp/einvoice`); each case under 5 s; all of `pnpm test packages/regions` under 15 s (its acceptance
  suite has a 20 s limit).
- `.dependency-cruiser.cjs`: `'packages/regions'` in `folders` after `packages/records`; `'packages/regions': [T('db', { subs:
  idOnly })]` in `allowed`; `T('regions')` appended to the lists of `packages/server` and `packages/server-admin`;
  `'packages/regions'` added to `serverOnly`. tools/checks/layout.mjs: `'regions'` appended to `expected.packages`.
- A JSON file edited by hand (tools/checks/egress-allow.json, tools/accept/suites.json) gets the keys and values given, in
  that order, then `pnpm exec biome format --write <file>` (biome checks those files inside `pnpm verify`).

## 2. API

```ts
// src/envelope.ts
export type RegionEnvelope<B = unknown> = { v: 1; id: string; from: string; to: string; kind: string; tenantId: string | null; issuedAt: string; body: B };
export const ENVELOPE_KEYS: readonly string[];   // frozen: v, id, from, to, kind, tenantId, issuedAt, body (this order)
export function createEnvelope<B>(input: { from: string; to: string; kind: string; tenantId: string | null; body: B }, now?: Date): RegionEnvelope<B>;
export function isEnvelope(value: unknown): value is RegionEnvelope;
// src/keys.ts
export const KEY_ID: RegExp;                      // /^[a-z0-9-]{1,32}$/, also the pattern of `from` and `to`
export class RegionKeyError extends Error { readonly variable: string }   // name 'RegionKeyError'
export interface RegionKeyPair { kid: string; privateKey: string; publicKey: string }   // '<kid>:<base64url DER>'
export interface RegionPrivateKey { readonly kid: string; readonly key: KeyObject }
export type RegionPublicKeys = ReadonlyMap<string, KeyObject>;
export function generateKeyPair(options: { kid: string }): RegionKeyPair;
export function loadPrivateKey(text: string | undefined, variable?: string): RegionPrivateKey;   // default 'private key'
export function loadPublicKeys(text: string | undefined, variable?: string): RegionPublicKeys;   // default 'public keys'
// src/sign.ts
export const SIGNATURE_HEADER = 'x-erp-region-signature'; export const SIGNED_PREFIX = 'erp-region-v1\n';
export const MAX_SIGNATURE_HEADER = 256; export const DEFAULT_MAX_SKEW_SECONDS = 300; export const DEFAULT_MAX_BYTES = 1_048_576;
export const REGION_MESSAGE_CODES: readonly ['malformed', 'too_large', 'unknown_key', 'bad_signature', 'stale', 'wrong_recipient', 'wrong_sender']; // frozen
export type RegionMessageCode = (typeof REGION_MESSAGE_CODES)[number];
export class RegionMessageError extends Error { readonly code: RegionMessageCode }   // name 'RegionMessageError', message 'region message refused: <code>'
export interface SignedEnvelope { body: string; headers: { 'content-type': 'application/json'; 'x-erp-region-signature': string } }
export function signEnvelope(envelope: RegionEnvelope, privateKey: RegionPrivateKey): SignedEnvelope;
export interface VerifyOptions { expectTo: string; expectFrom?: string; now?: Date; maxSkewSeconds?: number; maxBytes?: number }
export function verifyEnvelope(rawBody: string | Uint8Array, header: string | null | undefined, publicKeys: RegionPublicKeys, options: VerifyOptions): RegionEnvelope;
// src/read.ts (TS7DS02)
export function readLimited(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<Uint8Array | null>;
// src/send.ts (TS7DS02)
export type SendReason = 'invalid_url' | 'timeout' | 'network' | 'redirect' | 'too_large';
export interface SendResult { ok: boolean; status: number; body: string; reason?: SendReason }
export const DEFAULT_SEND_TIMEOUT_MS = 10_000; export const MAX_SEND_TIMEOUT_MS = 60_000; export const MAX_ANSWER_BYTES = 1_048_576;
export function sendEnvelope(url: string, envelope: RegionEnvelope, privateKey: RegionPrivateKey, options?: { timeoutMs?: number }): Promise<SendResult>;
// src/seen.ts (TS7DS02)
export interface SeenStore { seen(id: string): Promise<boolean> }   // true when seen before; records it either way; atomic per id
export class MemorySeenStore implements SeenStore {}
```

## 3. Envelope shape (`isEnvelope`)

Exactly the eight own keys; `v === 1`; `id` and a non-null `tenantId` lower-case UUID text
(`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`); `tenantId` may be `null` (a region-wide message such as
design 2.29's `usage`); `from`, `to` match `KEY_ID`; `kind` `/^[a-z][a-z0-9_.-]{0,63}$/`; `issuedAt`
`/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/` and `new Date(x).toISOString() === x`; `body` present. `createEnvelope` sets
`v: 1`, `id: newId()` (`@erp/db/id`), `issuedAt: now.toISOString()`, keys in `ENVELOPE_KEYS` order, and throws
`RegionMessageError('malformed')` when the result fails the shape.

## 4. Sign

A failing shape, or a body `JSON.stringify` cannot write, throws `RegionMessageError('malformed')`. The body text is
`JSON.stringify` of a new object with the keys in `ENVELOPE_KEYS` order; the signature is `crypto.sign(null, SIGNED_PREFIX
bytes + body UTF-8 bytes, key)`; the header `v1;kid=<kid>;sig=<unpadded base64url>`. Deterministic (Ed25519, RFC 8032).
`signEnvelope` never caps the size: the sender (section 8) and the receiver (section 5) do.

## 5. Verify, in this order

Options wrong (`expectTo` or a given `expectFrom` not matching `KEY_ID`, `maxSkewSeconds` not finite or negative, `maxBytes`
not a positive integer, `now` an invalid date) is a `TypeError`, not a refusal. Then each refusal is a `RegionMessageError`:

1. A string whose `length` is over `maxBytes` → `too_large` before it is encoded (UTF-8 never has fewer bytes than UTF-16
   units); then the bytes (the string's UTF-8, or the given bytes) over `maxBytes` → `too_large`. Nothing parsed before.
2. Header not a string, longer than `MAX_SIGNATURE_HEADER`, not exactly `/^v1;kid=([a-z0-9-]{1,32});sig=([A-Za-z0-9_-]{86})$/`,
   or a signature whose decoding is not canonical (re-encoding gives other text) or not 64 bytes → `malformed` (two
   signatures, headers joined with `, `, spaces, `v2`: all `malformed`).
3. Kid not in `publicKeys` → `unknown_key` (the only data-dependent early exit before the signature).
4. `crypto.verify(null, prefix + bytes, key, signature)` false → `bad_signature`. `crypto.verify` is the only signature check:
   no comparison of signature or header text, no other check of the bytes before it.
5. Bytes not UTF-8 (`new TextDecoder('utf-8', { fatal: true })`), not JSON, or not the shape → `malformed`.
6. `to !== expectTo` → `wrong_recipient`.
7. `expectFrom` given and `from !== expectFrom` → `wrong_sender` (design 2.29: the control plane verifies a region's message
   with that region's keys and says which region it expects; a code added to the spec's list for that).
8. `|now − issuedAt| > maxSkewSeconds` → `stale` (exactly the skew is accepted, both directions).

Returns the parsed envelope. No error message carries the header, the body, a key or a value.

## 6. Keys

`text` unset or blank → `RegionKeyError` ("<variable> is not set"). An entry is `<kid>:<base64url>`, trimmed; kid matches
`KEY_ID`; base64url unpadded and canonical (`/^[A-Za-z0-9_-]+$/` and a `Buffer` round trip: one helper in `keys.ts`, also used by
`sign.ts` for the signature); DER loads with `createPrivateKey({ format: 'der', type: 'pkcs8' })` / `createPublicKey({ format:
'der', type: 'spki' })` and `asymmetricKeyType === 'ed25519'`. A private key is exactly one entry; public keys are
comma-separated, in order, no empty entry, no repeated kid. Messages: `<variable>: entry <n> …` naming the rule that failed,
fixed text, never any part of the value and never the text of a caught error; `error.variable` is the variable.
`generateKeyPair` refuses a bad kid with variable `kid`.

## 7. Test vector `packages/regions/test/vector.json`

Made once by a throwaway script in the scratchpad (not committed) with `node:crypto` only (`generateKeyPairSync('ed25519')`,
`sign(null, …)`), independent of `src`. Fields: `comment` (starts `TEST VECTOR ONLY:` and says the pair was generated for this
vector alone, signs nothing outside `packages/regions/test`, and is never a deployment key or a value of
`CONTROL_PLANE_SIGNING_KEY` / `REGION_SIGNING_KEY`), `kid` `test-vector-1`, `privateKey`, `publicKey`, `envelope` (`v` 1,
`from` `eu`, `to` `na`, `kind` `tenant`, UUID `id` and `tenantId`, `issuedAt` `2026-12-17T12:00:00.000Z`, a `body` object holding
a nested object and a non-ASCII letter), `body` (`JSON.stringify(envelope)`), `header`. No other key is committed. `pnpm verify`
has no secret scanner (tools/checks/index.json); packages/egress/src/testing/key.pem is the precedent for a committed test key.

## 8. Send (TS7DS02)

- `timeoutMs` not an integer from 1 to `MAX_SEND_TIMEOUT_MS`: `RangeError` (the promise rejects; no URL in the message).
- `new URL(url)` fails; the protocol is neither `https:` nor `http:` with a loopback host (`localhost`, `*.localhost`,
  `127.0.0.0/8`, `[::1]`); or the URL has a user or password → `{ ok: false, status: 0, body: '', reason: 'invalid_url' }`,
  nothing sent.
- `signEnvelope` (a malformed envelope throws as it does); a signed body over `DEFAULT_MAX_BYTES` bytes throws
  `RegionMessageError('too_large')` before any request (a caller's mistake, like a malformed envelope).
- Exactly one `fetch(url, { method: 'POST', headers: signed.headers, body: signed.body, redirect: 'manual', signal:
  AbortSignal.timeout(timeoutMs) })`; no retry, no other header. The same signal covers reading the answer.
- A 3xx (or `response.type === 'opaqueredirect'`): body cancelled, `{ ok: false, status, body: '', reason: 'redirect' }`.
  Otherwise `readLimited(response.body, MAX_ANSWER_BYTES)`; `null` → `{ ok: false, status, body: '', reason: 'too_large' }`;
  else `{ ok: status 200 to 299, status, body: UTF-8 text }`. Never a throw for an HTTP answer.
- The timeout while connecting or reading (`TimeoutError` / `AbortError`) → `{ ok: false, status: 0, body: '', reason:
  'timeout' }`; any other failure → `reason: 'network'`. No error text, URL, query or key in a result; nothing is logged.
- tools/checks/egress-allow.json, appended (keys in this order): `{ "file": "packages/regions/src/send.ts", "reason":
  "Signed messages between the control plane and the regions (TS7D, design part 31 2.21): one POST of a signed envelope to a
  URL the caller reads from the operator's environment (REGION_ENDPOINTS, CONTROL_PLANE_URL; TS7E), never a host a tenant
  setting chooses; https only, http only for a loopback host (the local stand-in); redirects are not followed; the gate would
  refuse the loopback stand-in and a region host under the platform's own domain" }`.

## 9. Seen store and readLimited (TS7DS02)

- `MemorySeenStore`: one process, for tests; `seen` records and answers atomically per id (two concurrent calls for one id: one
  `false`, one `true`). TS7E's store is a table.
- `readLimited(body, maxBytes)`: `null` body → empty bytes; reads chunks keeping at most `maxBytes + 1` bytes; over `maxBytes` →
  cancels the reader and returns `null`. Exported so TS7E's receiving route reads its request with it.

## 10. `pnpm regions:keygen` (TS7DS02)

Root script `"regions:keygen": "tsx packages/regions/scripts/keygen.ts"`. Arguments: nothing, or exactly `--kid <id>`;
anything else: usage on stderr, exit 2, empty stdout. Default kid `key-<yyyymmdd>` (UTC). A bad kid: the `RegionKeyError`
message on stderr, exit 2, empty stdout. Success: stdout exactly `private=<kid>:<base64url PKCS#8>` and
`public=<kid>:<base64url SPKI>` from `generateKeyPair`; one stderr line saying the private key is a secret for the hosting
environment and a password manager, never a file (stderr holds no part of the key). Writes nothing to disk. The pure part
(arguments and date in, lines or an error out) is exported; `main` runs only when the file is the entry point (as
tools/push/keys.mjs).

## 11. Receiver duties (header comment of src/sign.ts; src/seen.ts repeats the store's)

The package cannot enforce these; TS7E's routes must: read at most `maxBytes + 1` bytes of the request (`readLimited`) before
`verifyEnvelope`; pass the key list of the expected sender and `expectFrom`, and never put a region's public key into
`CONTROL_PLANE_PUBLIC_KEYS`; keep seen ids for at least `2 × maxSkewSeconds`; record the id in the same transaction that applies
the envelope.
