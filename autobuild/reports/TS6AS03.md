STATUS: DONE

# TS6AS03 · Sealing of database credentials (shared key-ring parser)

## Done when

- `pnpm verify` exits 0. Ran it in full in the background: `verify: ok in 665.6 s`, exit 0
  (Test Files 899 passed | 17 skipped, Tests 32535 passed | 30 skipped).
- `pnpm test packages/db/test/registry/seal.test.ts` passes. Ran it together with the secret-box
  file: `Test Files 2 passed (2), Tests 34 passed (34)`.
- `pnpm test packages/server/test/connectors/secret-box.test.ts` passes unchanged. Same run as
  above; `git status --short packages/server/test` is empty (the file is untouched).
- `grep -n "TENANT_SECRETS_KEYS entry\|base64 of exactly 32" packages/server/src/connectors/secret-box.ts`
  prints nothing (grep exit 1). The parser and the strict decoder exist only in
  `packages/db/src/seal.ts`.
- `node autobuild/steps/ts6a-checks.mjs nosecret` prints `ts6a-checks nosecret: ok`, exit 0.

## What was built

- `packages/db/src/seal.ts` (new) has `parseKeyRing(variable, raw, fail)`, `decodeBase64Strict`,
  `loadSecretKeys(env)`, `sealSecret`, `openSecret`, `credentialAad` and the type `RingKey`.
  Sealing uses AES-256-GCM from `node:crypto` with a fresh 12-byte IV and a 16-byte tag. The text
  form is `v1.<kid>.<iv>.<ct>.<tag>` in strict base64url with no padding. The additional data is
  set when sealing and when opening, and `final()` checks the tag before any text is returned.
- `packages/db/src/contract.ts` now has `SealError` (code `SEAL_FAILED`). It has one fixed message
  for every failure and holds no value, key or plaintext.
- `packages/db/src/index.ts` exports all the new names.
- `packages/server/src/connectors/secret-box.ts`: `masterKeys()` now calls
  `parseKeyRing('TENANT_SECRETS_KEYS', raw, m => new SecretsUnavailableError(m))`, and the box's
  iv, tag and data are decoded with the shared `decodeBase64Strict`. Its own "not set" check and
  all its messages are unchanged.
- `.env.example` has one commented line, `DATABASE_SECRET_KEYS=`, with an empty value.
- `packages/db/test/registry/seal.test.ts` (new) is pure and creates its keys with
  `randomBytes(32)`. It covers:
  - the round trip and the format;
  - a fresh IV on every seal;
  - the two `hosting: 8.` cases (another `(database, role)` row; a removed key);
  - flipped bytes in the iv, ciphertext and tag;
  - rotation;
  - every malformed list from the brief, plus the 31- and 33-byte keys and an empty entry: each
    throws `DbEnvError`, names `DATABASE_SECRET_KEYS` and holds no part of the value;
  - one message for every `SealError`;
  - no plaintext, sealed text or key in any message.

## Deviations

- `packages/db/test/write-path/exports.test.ts` lists every function the `@erp/db` entry point
  exports ("a new one must be reviewed here"). I added the six new pure functions to that list,
  each with a comment saying it reaches no database. This was needed to wire the exports in; the
  test checks nothing less than before.
- `decodeBase64Strict` is exported from `@erp/db` so secret-box.ts can use the one copy (the brief
  asked for the strict base64 decoder to move too).
- Two choices not covered by the brief are recorded in docs/DECISIONS.md:
  - `sealSecret` with an empty key list throws `DbEnvError('DATABASE_SECRET_KEYS is not set')`.
  - `credentialAad` throws `TypeError` for an empty part, or a part that contains a colon, so
    two rows can never share one additional data.
- docs/DECISIONS.md also has the "reuse existing key-ring parser instead of a second copy" line.

## Rule 14 (existing code)

I looked only at the installed packages. `node_modules/.pnpm` has `jose@6.3.0`, but JWE does not
fit the fixed text form in design 2.2. As the brief asks, the cipher is `node:crypto`. No registry
search was done and nothing was copied, so there is no `THIRD_PARTY.md` row. The key-ring rules
are the existing ones from secret-box.ts, moved rather than copied.

## Skipped

None. This step has no live checks.
