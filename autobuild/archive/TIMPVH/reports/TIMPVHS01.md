STATUS: DONE

Tests and helpers only. New: `packages/server/test/connectors/account-cases.ts`, `account-support.ts`, `account-today.test.ts`, `account-today.json`; a section in `docs/DECISIONS.md`. No product code and no existing test changed.

## Done when

1. **`pnpm test packages/server/test/connectors` passes; all 67 ids.** `Test Files 21 passed (21)`, `Tests 720 passed (720)`. The id script of the gate: `ids 67 missing []`; the test also asserts 67 entries, none twice.
2. **All seven fixtures exist and are used once**, in "the fixtures of the track, each on the code of today" of `account-today.test.ts`, one numbered test each (49 tests in the file, 49 pass):
   1. `startAccountVendor`: several API and sign-in hosts; `seen` (host, path, secret names, client) and `asked` (what the gate was asked for, refused calls too)
   2. `vendor.hold()`: `reached`, `release()`
   3. `stopBeforeClaim(connectionId)`
   4. `vendor.addClient`, `vendor.clientOf(token)`
   5. `/json/token`, `/json/revoke` (`TOKEN_PATHS.json`)
   6. `accountWorkspace()`, two at once, with `types()`, `create`, `update`, `startSignIn`, `finishSignIn`, `changeRow`, `oauthRow`; `staffConnectorTypes()`
   7. `HOSTILE_NAMES`, `GOOD_NAMES`, `settingsFrom(seed, n)`; `.each` names seed, place and settings at a failure
3. **Type check and the three phases.** `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`: exit 0. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
4. **No `src` file and no existing test changed.** Both git checks of the gate against `b069e2035` print nothing. No `.skip`, `.only`, `.todo`, `.fails`.
5. **The four lines and the DECISIONS section** are there (four lines `- TIMPVHS01:`).

Does the pin bite? With the JSON changed by hand, then restored: a connector that is gone, an operation that is gone, a changed policy and a changed "kept" list each failed; a connector without an entry and an operation without an entry did not.

No full `pnpm verify` was run, as the brief says.

## What is there

Existing code used:
- server, gate, tokens alive, `/api/me`, the platform's client: `startFakeVendor` (`test/connectors/oauth-fake.ts`)
- finding a secret in any encoding: `formsOf`, `foundIn` (`test/connectors/needles.ts`)
- seeded numbers: `random`, `int`, `pick` (`test/intake/decide/fixtures/random.ts`)
- the stop before the claim: `registerPreCommitCheck` (`@erp/db`), used the same way in `test/webhooks/*.test.ts`
- workspace: `seedTenant`, `signInAs`, `testApp` (`src/testing.ts`), `grantTenantFeature`, `withConn` (`@erp/db/testing`), `commitVersion` (`@erp/config/server`), `setUserRoles` (`@erp/permissions/server`)
- staff list: `adminTestApp` (`packages/server-admin/src/testing.ts`), imported as `test/isolation/limits.test.ts` does
- No search on npm or GitHub: these are fixtures of this platform, no generic format or protocol library.

Already there:
- `updateConnection` drops tokens and the OAuth row and asks for the secrets on a changed host, `auth` or `authHeader`; any other setting (`tenantId`) keeps them. Pinned in the JSON.
- A token request already has a policy of its own host only (`policyOf`, `oauth/flow.ts`), read from the URL.
- One JSON token request exists: TikTok's dialect (`tiktokTokenRequest`, `oauth/flow.ts`).
- `readError` and `raw` (TINB2) are in `registry.ts` and `call.ts`.
- The refresh reads the row again under its lease, but takes the client before the claim.

Differences from the design:
- 6.2 says `oauthClient(def)` is asked in five places. It is nine, in eight files: also `src/advertising/transport/{secrets,connected,managers}.ts` (`managers.ts` twice, and it calls `tokenRequest(def, client, grant)`). The plan freezes that folder, so S03 to S05 must keep both signatures working as they are; new parameters are optional.
- 6.1: today the policy of an API call names every fixed host, the sign-in host too. That stays for old connectors (pinned); `api` only is for account hosts.
- `test/connectors/oauth-fake.ts` (frozen) passes `clientIdEnv` and `clientSecretEnv` to `vi.stubEnv` as `string`. If S04a makes them `?: string` on `ConnectorOAuth`, the type check of the gate, which reads that file through `account-support.ts`, fails. A way out that keeps it: leave the two members typed `string` and give `client: 'connection'` a form of its own that the registry narrows. Not tried.
- `account-today.test.ts` calls `storeTokens` without a host: S03's new member must be optional in its type.

Today already covered by: the table of `autobuild/reviews/TIMPVH-security-reading.md` (not run apart; its files in `test/connectors` are in the run above, those in `test/procedures` and `test/isolation` were not run). In short:
- kept secret and new host: `test/procedures/connections.test.ts`, `test/connectors/leak.test.ts`
- move drops tokens: `test/procedures/connections.test.ts`
- row changed in the database, box copied: `test/isolation/connectors.test.ts`, `test/isolation/oauth.test.ts`
- lease lost, 15 minutes: `test/connectors/oauth-refresh.test.ts`, `oauth-store.test.ts`, `oauth-job.test.ts`
- Of the three gaps that table names, fixture 3 now has a test on today's code (a refresh by another caller between read and claim). A connection made again under its id, and a redirect from a token address, stay open.

Deviations:
- The stop before the claim is not a wrapper of `TenantDb`: `commitChange` refuses a handle `getTenantDb` did not make. It is a pre-commit check of the claim's own change. The claim's transaction is open while it waits, so a test must release it within 10 s (`TENANT_TX_LIMIT_MS`).
- The token and revoke endpoints of the vendor are written in `account-support.ts`; `startFakeVendor` knows one client and the form only.
- The JSON is written with the existing switch `WRITE_GOLDEN`, only while the file is missing: a new variable would need a line in `.env.example`, which this step may not change. The comment there names `oauth-golden.json` only.
- A setting or secret added to a connector that has an entry fails the pin (DECISIONS); only new connectors and operations are free.
- `constructor` is a good account name before a fixed ending, so in `HOSTILE_NAMES` it is marked `only: 'choices'`.

Skipped: none.
