No changes needed.

What was checked (diff 67af4f9d..d756642d, brief autobuild/steps/TS6AS03.md, design part 30 section 2.2):

- AAD is bound in both directions: `sealSecret` calls `setAAD` before encrypting and `openSecret` calls
  `setAAD` before `final()`. `credentialAad` builds `erp-db-credential:v1:<id>:<role>` and refuses
  an empty part or a part with a colon, so two rows cannot share one AAD. Database ids and the role
  names of design 2.2 (`client`, `admin`, `<name>` of `erp_<name>`) never hold a colon.
- The IV is fresh on every seal (`randomBytes(12)`), and a test proves it. The tag length is pinned
  (`authTagLength: 16`, and the decoded tag must be 16 bytes, so a truncated tag is refused). The
  tag is checked by `final()` inside the try block before any text leaves the function. Every
  part is strict, canonical, unpadded base64url.
- Every failure in `openSecret` (wrong AAD, a flipped byte in the iv, ciphertext or tag, an unknown
  or removed kid, the same kid with another key, a malformed or non-string text, an empty ring)
  throws the one `SealError` (`SEAL_FAILED`, fixed message). A bad key length throws inside the
  try block and also becomes `SealError`. No message holds the plaintext, the sealed text or a key,
  and the tests check this.
- The key ring: one parser, `parseKeyRing` in packages/db/src/seal.ts, with the same rules as the
  old secret-box code (trimmed, numbered entries, kid `[a-z0-9]{1,16}`, strict canonical base64 of
  exactly 32 bytes, no repeated kid). Messages name only the variable and the entry number.
  `loadSecretKeys` maps an unset or blank variable to `[]` and a malformed entry to `DbEnvError`.
  secret-box.ts keeps its own "not set" check and passes `SecretsUnavailableError`. Its messages
  and behaviour are the same as before: a double trim changes nothing, and the entry numbering is
  the same. Its test file is untouched and passes. No second copy of the parser is left.
  packages/regions/src/keys.ts has its own parser for a different format (Ed25519 DER, kid
  `[a-z0-9-]{1,32}`). That code was there before this step, so it is not a duplicate this step
  created.
- `SealError` is in contract.ts and reaches the entry point through `export * from './contract.ts'`.
  The new functions are exported from index.ts. exports.test.ts lists the new pure functions; that
  file is not a frozen contract, and its check is no weaker than before.
- .env.example has one commented line, `DATABASE_SECRET_KEYS=`, with an empty value.
  The DECISIONS lines were added at the end of the file, and include the "reuse existing" line.
- Tests: they cover every case the brief names, including both `hosting: 8.` titles, the
  31- and 33-byte keys and the empty entry. Keys are made with `randomBytes(32)`. The tests use no
  database and no mocks, and none of them is weakened.
- Licences: nothing was copied, so no THIRD_PARTY.md row is needed. The cipher is `node:crypto`.
  No frozen contract file changed (`packages/*/test/contract/**` and `docs/contracts/**` are not
  in the diff).

Commands run:
- `pnpm test packages/db/test/registry/seal.test.ts packages/server/test/connectors/secret-box.test.ts packages/db/test/write-path/exports.test.ts`:
  3 files, 40 tests passed.
- `grep -n "TENANT_SECRETS_KEYS entry\|base64 of exactly 32" packages/server/src/connectors/secret-box.ts`:
  no match (exit 1).
- `node autobuild/steps/ts6a-checks.mjs nosecret`: `ts6a-checks nosecret: ok`, exit 0.
- `pnpm verify`: `verify: ok in 675.5 s`, exit 0 (899 test files passed, 17 skipped).
