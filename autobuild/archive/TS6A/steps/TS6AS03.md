# TS6AS03 · Sealing of database credentials

## Outcome

A database URL can be stored in the platform database so that a copy of that database (a backup,
a support query) reveals nothing, and a sealed value moved to another row does not open.
`packages/db/src/seal.ts` provides, as design part 30, 2.2 says:

- `loadSecretKeys(env)`: the key list of `DATABASE_SECRET_KEYS`, `<id>:<base64 of 32 bytes>`
  comma-separated; the first key seals, every key opens. Unset or empty: an empty list (the
  environment then has no sealed credentials; the registry throws only when it needs one). A
  malformed list throws `DbEnvError` (packages/db/src/env.ts) naming the variable and the entry
  number, never any part of its value.
- `sealSecret(text, aad, keys)`: AES-256-GCM, a fresh 12-byte IV, 16-byte tag, text
  `v1.<key id>.<iv>.<ciphertext>.<tag>`, each part base64url without padding.
- `openSecret(sealed, aad, keys)`: the text, or `SealError` (one message for every failure: wrong
  AAD, a changed byte, an unknown or removed key, a malformed text; never partial text, never key
  material, never the sealed value in the message).
- `credentialAad(databaseId, role)` = `erp-db-credential:v1:<database id>:<role>`.
- `SealError` (class, code `SEAL_FAILED`) in packages/db/src/contract.ts with the other errors;
  `index.ts` exports the new names.

**Existing code first.** The key-list rules already exist in
`packages/server/src/connectors/secret-box.ts` (`masterKeys`, `decodeBase64`: comma list,
trimmed, numbered entries, kid `[a-z0-9]{1,16}`, strict canonical base64 of exactly 32 bytes, no
repeated kid, no value in a message). Do not write a second copy: put one parser in seal.ts,
`parseKeyRing(variable, raw, fail)` (and the strict base64 decoder), and make secret-box.ts call
it with `'TENANT_SECRETS_KEYS'` and its own `SecretsUnavailableError`, so its messages and
behaviour stay exactly as they are (its tests, packages/server/test/connectors/secret-box.test.ts,
pass unchanged). `@erp/server` already depends on `@erp/db`. Leave
packages/server/src/device/key.ts alone (docs/DECISIONS.md, TS6A plan). Builder rule 14 of
autobuild/RULES.md applies to this step (a generic cipher format): use `node:crypto`; one short
look at the installed packages is enough, no search beyond that; write in the report what you
looked at.

## Read

- docs/design/part-30.md 2.2, 5.1 case 8
- packages/server/src/connectors/secret-box.ts (whole), packages/server/test/connectors/secret-box.test.ts (the messages it pins)
- packages/db/src/env.ts (`DbEnvError`, `Env`), packages/db/src/contract.ts (errors section), packages/db/src/index.ts
- autobuild/RULES.md builder rule 14

## Owns

- packages/db/src/seal.ts (new), packages/db/test/registry/seal.test.ts (new)
- packages/db/src/contract.ts (`SealError`), packages/db/src/index.ts (exports)
- packages/server/src/connectors/secret-box.ts (only the switch to the shared parser and decoder)
- .env.example: one line `DATABASE_SECRET_KEYS=` with a comment (empty value; never a key)

## Do not change

- packages/server/test/connectors/secret-box.test.ts (it proves secret-box.ts behaves as before)
- packages/server/src/device/**

## Interfaces

- Provides `loadSecretKeys`, `sealSecret`, `openSecret`, `credentialAad`, `parseKeyRing`,
  `SealError`. TS6AS04a opens credentials with them; TS6AS08 seals and reseals.

## Tests (packages/db/test/registry/seal.test.ts; pure, no database, fast)

Keys are generated in the test (`randomBytes(32)`), never committed. Round trip; the format
(five dot-separated parts, `v1`, base64url); a value sealed for `(b, client)` does not open for
`(b, admin)` or `(c, client)` (title prefix `hosting: 8.`); one flipped byte in each of iv,
ciphertext and tag fails; a value sealed under a key removed from the list fails (`hosting: 8.`);
a rotated list (new key first, old key second) opens old values and seals with the new key;
malformed lists (no colon, bad kid, not base64, 31 or 33 bytes, repeated kid, empty entry) throw
`DbEnvError` whose message names `DATABASE_SECRET_KEYS` and contains no part of the value; no
`SealError` message contains the plaintext, the sealed text or a key.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/db/test/registry/seal.test.ts` passes
- `pnpm test packages/server/test/connectors/secret-box.test.ts` passes unchanged
- `grep -n "TENANT_SECRETS_KEYS entry\|base64 of exactly 32" packages/server/src/connectors/secret-box.ts` finds no parser left there (the rules live in seal.ts only)
- `node autobuild/steps/ts6a-checks.mjs nosecret` exits 0

## Out of scope

Reading credentials from the database (TS6AS04a) and pools (TS6AS04b), the operator command and `reseal`
(TS6AS08).

## Review (Opus at high)

Check: AAD bound in seal and open; IV fresh per seal; tag checked before any text is returned;
key ids and lengths validated; one error message for every failure; no key, plaintext or sealed
value in any message; secret-box.ts behaves exactly as before (same messages, same error class).
A duplicate of existing code is a MUST finding (the key-list parser must exist once).
