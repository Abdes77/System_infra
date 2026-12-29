STATUS: DONE

# TADHS08: staff procedures, a manager credential goes in and never out

## What was built

- Contract `packages/api-contract-admin/src/advertising/managers.ts`, handlers
  `packages/server-admin/src/procedures/advertising/managers.ts`: `advertisingManagers.list` (`advertising.read`),
  `.setCredential` and `.check` (`advertising.money`).
- The credential is encrypted with `jose` (`ECDH-ES+A256KW`, `A256GCM`, protected header `alg`, `enc`, `platform`,
  `externalId`, and the `epk` jose adds) for `ADS_MANAGER_PUBLIC_KEY`. Upsert and audit row are one transaction.
- `REDACTED_INPUT` and `READ_ONLY_PROCEDURES` lines; `adminKeysProblem` also refuses `ADS_MANAGER_PRIVATE_KEY`, in
  `start()` and in the hosted function, which both already call it.
- `tools/ads/manager-key.mjs`. One sentence more in `.env.example`. The pinned lists the brief names.

Attack cases, in `packages/server-admin/test/advertising/managers.test.ts` (16 tests): no session, `support`, every
permission but the one named; 8,193 characters, line break, number and other bad values (the answer names the field);
another key and a changed header do not open the inbox; `list` holds no part of `box` or `inbox`; a second
`setCredential` ends a running lease and the old holder stores nothing; the admin app does not start with the private key
set and starts without either key; a failing audit row leaves no credential row. After every case the answers, console
lines, reported errors and audit rows are searched for the marked value (plain, base64, base64url, percent-encoded, hex).

## Done when

1. `pnpm test packages/server-admin packages/api-contract-admin tools/test/ads-manager-key.test.ts packages/server/test/connectors/oauth-golden.test.ts`:
   exit 0, `Test Files  100 passed | 2 skipped (102)`, `Tests  1314 passed | 7 skipped (1321)`. This step adds no skip.
2. `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (12974 of 12974 matrix cases pass, 0 fail ...)`.
   `pnpm check:licences`: `licences ok: 808 packages`.
3. `node tools/ads/manager-key.mjs`: prints `ADS_MANAGER_PUBLIC_KEY=` and `ADS_MANAGER_PRIVATE_KEY=` lines;
   `git status` was the same before and after, and the test finds no file in its working, home or temporary folder.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
5. Full `pnpm verify` into `.tmp/verify-TADHS08.log`, one run, no code change after it:
   `Tests  51028 passed | 46 skipped (51074)`, `verify: ok in 1501.1 s`, last line `exit 0`.

Verify: exit 0

## Deviations

Each has its line in `docs/DECISIONS.md`.

- `refreshToken` takes printable ASCII only, narrower than the brief's "no control character": RFC 6749 allows nothing
  else in a token, and 8,192 characters of three bytes each would not fit the 32,768 of the column `inbox`.
- `setCredential` and `check` refuse unknown fields, because the audit row would keep a credential sent under a wrong name.
- A private JWK in `ADS_MANAGER_PUBLIC_KEY` answers `not_configured`.
- `manager-key.mjs` exits 1 when given an argument.
- Bad input that the contract itself refuses answers 400 `BAD_REQUEST` with the field's issues, as in every staff
  procedure; 422 `VALIDATION` is `not_configured` only.

Files outside "Owns": added exports in `packages/api-contract-admin/src/index.ts` (the handler and TADHS10 import
them) and added cases in `packages/server-admin/test/connector-types/keys-problem.test.ts`. `autobuild/kpi.json` was
written by the K2 measurement.

Existing code used (rule 14): `jose` 6.3.0, already in the catalog and named by the brief, so nothing was searched and
nothing copied.

## Skipped

No live check was skipped. The two keys are not set on any project; the owner's lines are TADHS18.

## For autobuild/UI_DEFERRED.md

- TADH, TADHS08: advertising managers. Per platform the state, the last error, expiry, who set the credential and
  when; a form that sets a credential (the field never shows a stored value) and a button that asks for a check.
  Calls `advertisingManagers.list`, `.setCredential`, `.check`.
