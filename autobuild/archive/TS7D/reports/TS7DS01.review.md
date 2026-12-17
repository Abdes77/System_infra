# TS7DS01 review (independent review of design 5.2, Opus at high in place of Fable)

No correctness, security or contract problems found. One test added for a brief care point; no source change.

## Change made

- packages/regions/test/sign.test.ts: added "a byte view into a larger buffer, as given". The brief says a `Uint8Array` body
  is verified as given, but every byte case used a view at offset 0. The new case passes a `subarray` view at byteOffset 4
  of a larger, space-padded buffer: it verifies and returns the envelope, and a view one byte wider is `bad_signature`.
  This shows that `Buffer.concat` and `TextDecoder` read only the view. Severity: low, a missing test only; the code was
  already right.

## Review items of design 5.2

1. Signed bytes: PASS. `signedBytes` = `PREFIX_BYTES` + the bytes exactly as received (a string becomes its UTF-8, a
   `Uint8Array` is used unchanged). Nothing is re-serialised before `crypto.verify`. Proved by: sign.test.ts "writes the
   body in key order and signs prefix plus body bytes" (checked against a signature made with `node:crypto` alone);
   "a changed byte in the body, or a byte added"; the new byte-view case; vector.test.ts "agrees with plain crypto.verify".
2. Header parsing: PASS. Checks, in order: `typeof` is string, length ≤ 256, then the anchored regex with no `g` flag
   (`v1;kid=[a-z0-9-]{1,32};sig=[A-Za-z0-9_-]{86}`). The signature must decode canonically (`decodeBase64url` of keys.ts,
   the same helper the keys use) to 64 bytes. Two signatures, joined headers (`, ` and `,`), spaces, `v2`, reordered fields,
   padding, `+`, a trailing newline and a non-canonical last character are all `malformed`. Proved by: "malformed headers",
   "a header with two signatures, or two headers joined", "a signature whose last character is not canonical".
3. Constant-time behaviour and order: PASS. `crypto.verify` is the only signature check. No signature or header text is
   compared anywhere. Before the signature, the only data-dependent exits are the size, the header grammar or canonical
   form (both required by the contract) and the kid lookup. The order matches contract section 5: options TypeError, size
   (string length, then bytes), header, kid, signature, then UTF-8/JSON/shape, recipient, sender, skew. Proved by:
   "the order of the checks" (stale, other recipient and other sender, each with a changed byte, give `bad_signature`; an
   unknown kid gives `unknown_key`; size comes before header and header before kid); a `JSON.parse` spy shows nothing is
   parsed before the signature; a `Buffer.from` spy shows a string over the limit by length is never encoded; "from another
   sender (design 2.29), recipient checked first".
4. Key loading: PASS. Covered: unset or blank; trimmed entries; kid matches `KEY_ID`; canonical unpadded base64url; DER
   pkcs8/spki loading with the caught error dropped; `asymmetricKeyType === 'ed25519'` (P-256, X25519 and RSA refused); a
   public key as private and a private key as public refused; exactly one private entry; no empty entry; no repeated kid;
   `error.variable` set and no 8-character piece of the value in the message. Proved by: keys.test.ts (every `describe`).

## Also checked

- No error, log or test output carries a key, a value or the body. `RegionMessageError` messages are
  `region message refused: <code>`, and their own keys are only `code` and `name` (test "a refusal carries the code only").
  TypeErrors name only the option. `RegionKeyError` uses fixed text. Nothing is logged.
- The vector is independent of `src`: I read the throwaway generator in the scratchpad, which uses only `node:crypto`. The
  file is marked `TEST VECTOR ONLY:`. `grep -rl 'test-vector-1:' packages` lists only packages/regions/test/vector.json.
  `ts7d-checks.mjs vector` prints `vector: ok`.
- The dependency rules allow exactly contract section 1: `regions -> db (/id only)`, `T('regions')` for server and
  server-admin, `serverOnly`, and the layout entry. `ts7d-checks.mjs rules` prints `rules: ok`. Nothing changed under
  packages/server, packages/server-admin, apps, vitest.config.ts or THIRD_PARTY.md.
- Duplicates (builder rule 15): none. `newId` is imported from `@erp/db/id`. hook-signature.ts and secret-box.ts are
  followed only as conventions, and so are the device base64url helpers, which are private or browser-only; each has its
  DECISIONS line. The package may import only `@erp/db/id`, so no importable helper was re-implemented.
- Rule 14: Node's built-in `crypto`, no npm package, nothing copied, so no THIRD_PARTY.md row is needed.
- The builder's reported deviations are acceptable:
  - The envelope.ts/sign.ts import cycle is safe, because neither file uses the other's bindings at load time.
  - `ignoreBOM: true` refuses a signed body that starts with a byte order mark. This is stricter than the contract's plain
    decoder, and the sender never writes one.
  - The extra TypeErrors carry no value.
- `signEnvelope` re-parses its own output and checks the shape, so getters, `toJSON` and dropped values cannot produce an
  unverifiable body. `isEnvelope` refuses symbol keys, inherited prototypes and `__proto__` keys.
- DECISIONS ends with `## Final build, track TS7D` and the seven `- TS7DS01:` lines. No frozen contract file
  (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step.

## Commands run

- `pnpm test packages/regions`: 3 files, 56 tests passed, 239 ms.
- `node autobuild/steps/ts7d-checks.mjs rules` gives `rules: ok`; `node autobuild/steps/ts7d-checks.mjs vector` gives
  `vector: ok`.
- `node --import tsx autobuild/steps/ts7d-checks.mjs krg1` gives `KRG1: 59 of 59 tampering, replay and key cases refused
  with their code`.
- `pnpm exec biome check packages/regions`: clean. `tsc --noEmit` in packages/regions: clean.
- `pnpm verify`: exit 0 (`verify: ok in 808.0 s`).
