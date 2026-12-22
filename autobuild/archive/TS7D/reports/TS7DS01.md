STATUS: DONE

# TS7DS01 · Package @erp/regions: envelope, keys, sign and verify, KRG1 tests and test vector

## Done when

- `pnpm verify` exits 0
  - Ran it in full (in the background): `verify: pnpm typecheck ok in 54.4 s`, `verify: pnpm lint ok in 4.5 s`,
    `check ok: layout, pins, licences, imports, … selftest`, `verify: pnpm test ok in 737.3 s`, `verify: ok in 737.4 s`, exit 0.
    `@erp/regions:typecheck` ran in the turbo typecheck.
- `pnpm test packages/regions` passes, with the cases of the brief, in under 10 s
  - `Test Files 3 passed (3)`, `Tests 55 passed (55)`, `Duration 277ms` (wall time 0.9 s).
  - sign.test.ts: changed byte in the body (text, added byte, bytes) and in the signature; unknown key; kid that names
    another key; another recipient; another sender (`wrong_sender`, recipient checked first); skew both ways, 300.001 s, a
    smaller skew both ways, skew 0; signed body over 1 MiB (text and bytes), garbage over 1 MiB with a bad or no header;
    over a smaller `maxBytes`; a string over the limit by length (a spy shows `Buffer.from` is never called); a string within
    it in characters but over it in UTF-8 bytes; two signatures and joined headers; 16 malformed headers plus a non-string;
    a non-canonical last signature character; 13 bad signed shapes (not JSON, array, null, v 2, extra key, no body, bad id,
    bad tenantId, issuedAt without ms or with offset, upper-case `to`, empty kind, a BOM) and invalid UTF-8; the order cases
    (another recipient plus a changed byte, stale plus a changed byte, another sender plus a changed byte, a bad shape not
    signed → `bad_signature`; another recipient under an unknown kid → `unknown_key`; size before header, header before kid;
    a `JSON.parse` spy shows nothing is parsed before the signature); the rotated list; the exact skew boundary; a null
    `tenantId`; `createEnvelope` and `isEnvelope` rules; `signEnvelope` order, determinism, malformed bodies (BigInt,
    function, circular), never capped; options TypeErrors; refusal messages carry the code only.
  - keys.test.ts: unset and blank, default variable names, trimming, two private entries, no colon, bad kid, non-canonical
    and padded base64url, a public key as private, P-256, X25519, garbage DER, empty entries anywhere, repeated kid, private
    key as public, RSA, bad kid and padding in a list, `generateKeyPair` bad kids; every message has the variable and no
    8-character piece of the value.
  - vector.test.ts: `verifyEnvelope` of `body` and `header` returns `envelope` (text and bytes); `signEnvelope` of
    `envelope` gives exactly `body` and `header`; plain `crypto.verify` agrees.
- `node autobuild/steps/ts7d-checks.mjs rules` → `rules: ok`; `node autobuild/steps/ts7d-checks.mjs vector` → `vector: ok`
- `node --import tsx autobuild/steps/ts7d-checks.mjs krg1` → `KRG1: 59 of 59 tampering, replay and key cases refused with their code`
- `grep -rl --exclude-dir=node_modules 'test-vector-1:' packages` → `packages/regions/test/vector.json` only
- docs/DECISIONS.md ends with `## Final build, track TS7D` and the seven `- TS7DS01:` lines (`tail -9 docs/DECISIONS.md`).

## What was built

- packages/regions: package.json, tsconfig.json, src/envelope.ts, src/keys.ts, src/sign.ts, src/index.ts,
  test/sign.test.ts, test/keys.test.ts, test/vector.test.ts, test/vector.json.
- .dependency-cruiser.cjs: `packages/regions` in `folders` after records, `allowed` `[T('db', { subs: idOnly })]`,
  `T('regions')` for server and server-admin, in `serverOnly`. tools/checks/layout.mjs: `'regions'` appended.
- pnpm-lock.yaml by `pnpm install`.
- The vector was made once by /tmp/claude-0/s/284262994987/scratchpad/make-vector.mjs (node:crypto only, not committed),
  then `pnpm exec biome format --write`.

## Rule 14 and 15 searches

Ed25519 through Node's built-in `crypto` is the standard; no npm package added, nothing copied, nothing from n8n, no
THIRD_PARTY.md row. Reuse on main: `newId` of `@erp/db/id` imported; hook-signature.ts, secret-box.ts and the device
base64url helpers followed as conventions only (private to `@erp/server` or browser-only), each with its DECISIONS line.

Deviations:
- `src/envelope.ts` imports `RegionMessageError` from `src/sign.ts` (createEnvelope throws `malformed`), and sign.ts imports
  envelope.ts: a module cycle. Neither file uses the other's bindings at load time, and the repository has no circular-import
  rule. I kept it so every name stays in the file the contract gives.
- Three small additions the contract leaves open. `signEnvelope` throws a `TypeError` for a key that is not a private Ed25519
  key with a valid kid. `verifyEnvelope` throws a `TypeError` for `publicKeys` without `get`, and refuses a raw body that is
  neither string nor `Uint8Array` as `malformed`. The UTF-8 decoder keeps a byte order mark (`ignoreBOM: true`), so a signed
  body that starts with one fails JSON parsing as `malformed` rather than having the mark removed without notice.
- `keys.ts` also exports `decodeBase64url`, the single canonical base64url helper of contract section 6 that sign.ts uses.
  index.ts does not re-export it.

Skipped: none (no live check in this step).

UI deferred: none (no screen in this step).
