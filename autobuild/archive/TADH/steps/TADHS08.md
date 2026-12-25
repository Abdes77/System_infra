# TADHS08 · Staff procedures: put a manager credential in, never out

## Outcome

Staff with `advertising.money` can hand over a platform's long-lived credential and ask for a check; staff
with `advertising.read` see the state. The credential is encrypted for a key the staff side does not hold,
and appears in no answer, audit row, log or error.

## Read

- packages/server-admin/src/procedures/design.ts (pattern: transaction with `context.audit.record`),
  base.ts, index.ts; packages/server-admin/src/audit.ts; src/auth/secret.ts
- packages/api-contract-admin/src/contract.ts lines 1 to 20 and from `const design` to the end, meta.ts, index.ts
- packages/api-contract/src/errors.ts (`ERRORS`: `VALIDATION`, `NOT_FOUND`)
- packages/db/migrations/platform/4101_ads_managers.sql; packages/db/test/ads-managers-lock.ts
- packages/server-admin/test/coverage.test.ts, test/staff-roles/matrix.test.ts lines 1 to 80 (both walk the
  contract), test/connector-types/keys-problem.test.ts, src/testing.ts
- tools/push/keys.mjs (a key tool); docs/research/advertising-sign-in.md, "Reuse"; `jose` 6: its own types
  under node_modules/.pnpm/jose@6.3.0 (`CompactEncrypt`, `compactDecrypt`, `importJWK`)

## Owns

- packages/api-contract-admin/src/advertising/managers.ts, packages/server-admin/src/procedures/advertising/managers.ts,
  packages/server-admin/test/advertising/managers.test.ts, tools/ads/manager-key.mjs (new), tools/test/ads-manager-key.test.ts (new)
- added lines: contract.ts (`advertisingManagers`), procedures/index.ts, audit.ts (`READ_ONLY_PROCEDURES`:
  `advertisingManagers.list`; `REDACTED_INPUT`), .env.example (one sentence more if needed)
- packages/server-admin/src/auth/secret.ts (`adminKeysProblem`), packages/server-admin/package.json (`jose`:
  `catalog:`), pnpm-lock.yaml (by `pnpm install`; `jose` is in the catalog and in `allowedMajor` of tools/checks/pins.mjs already)
- pinned lists, added lines: packages/server-admin/test/gate/gate.test.ts (procedures with a handler),
  packages/server-admin/test/coverage.test.ts (permissions support lacks), packages/api-contract-admin/test/contract.test.ts
  (groups), packages/server-admin/test/overrides/no-record-data.test.ts (an input per procedure, called as owner: use
  **refused inputs**, an unknown platform, for `setCredential` and `check`, else it writes the shared row)
- docs/DECISIONS.md: one line per choice, `- TADHS08: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- packages/db/test/contract/**; migrations 4100 and 4101; the walks of coverage.test.ts and matrix.test.ts
  (they cover the new procedures by themselves; only the pinned list of permissions support lacks grows).
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.410 Staff put a credential in and nobody gets it out.** Contract
`packages/api-contract-admin/src/advertising/managers.ts`, handlers
`packages/server-admin/src/procedures/advertising/managers.ts`, router `advertisingManagers`:
- `list` (`advertising.read`): per platform `platform`, `externalId`, `billingId`,
  `credentialSet: boolean`, `state`, `lastError`, `expiresAt`, `verifiedAt`, `setBy`, `setAt`.
  Never `box`, `inbox` or a part of them.
- `setCredential { platform, externalId, billingId, refreshToken }` (`advertising.money`):
  `billingId` may be null. `refreshToken` is the platform's long-lived credential: a refresh token
  for Google, Microsoft and LinkedIn; the token without an end for Meta and TikTok; 1 to 8,192
  characters. Answer: `{ ok: true }`.
- `check { platform }` (`advertising.money`): Q41.411.

The staff side cannot seal (see "Where the track starts") and that rule stays. So
`setCredential` encrypts the value for a public key: JWE compact form of `jose` (MIT, in the
catalog), `ECDH-ES+A256KW` with `A256GCM`, key `ADS_MANAGER_PUBLIC_KEY` (a P-256 JWK in
base64url), with the platform and the external id in the protected header. It writes `inbox`, sets
`state` `received`, clears `box`, `expires_at`, `lease_until` and `last_error`. Without the key it
answers `not_configured` and writes nothing. The private key lives on the client side only;
`adminKeysProblem` also refuses to run while `ADS_MANAGER_PRIVATE_KEY` is set.
`node tools/ads/manager-key.mjs` prints a new pair, once, and writes no file.
`REDACTED_INPUT['advertisingManagers.setCredential'] = ['refreshToken']`; without it the audit row
would keep the first 200 characters. Validation errors name the field and never its value.

(The first lines of Q41.411 on `check`: "`check` on the staff side only sets `check_requested_at` and returns the
row as `list` does.")

Settled here:

- `platform` is one of `google`, `meta`, `microsoft`, `tiktok`, `linkedin`. `externalId`: 1 to 100 characters of
  `[A-Za-z0-9_-]`; `billingId` the same or null; `refreshToken`: no control character. `list` answers all five
  platforms, with nulls where no row is.
- `not_configured` is `VALIDATION` with the issue `{ path: 'platform', code: 'not_configured' }`; an unreadable
  `ADS_MANAGER_PUBLIC_KEY` is the same answer, never the key's text. `check` without a row: `NOT_FOUND`.
- **The old box goes at once** (Q41.410): a replaced credential may be a leaked one. The effect, a DECISIONS line: until
  the new one is opened and proven, managed requests of that platform, safety pauses included, are not sent.
- `setCredential` clears `lease_id`, `verified_at` and `check_requested_at` too (they belong to the old credential) and sets
  `set_by`, `set_at`. Upsert and audit row in one transaction; the audit target is `advertising:<platform>`.
- `credentialSet` is true when `box` or `inbox` is not null; the query never selects either column.
- `adminKeysProblem` names the variable that must not be set, never a value. A **missing** key stops nothing.
- The payload of the JWE is the credential as UTF-8; protected header `alg`, `enc`, `platform`, `externalId`.
- `manager-key.mjs` prints the two `.env` lines (JWK in base64url) with `node:crypto`; no file, no argument.

Attack cases, each with a test: each procedure without its permission, with `support`, without a session; a
credential of 8,193 characters, with a line break, as a number (the answer names the field, not the value);
the audit row, every console line, the error reporter and each answer searched for the marked value (plain,
base64, base64url, percent-encoded); the stored `inbox` does not open with another key; `list` holds no part
of `box` or `inbox`; a second `setCredential` during a lease ends it; the admin app does not start with
`ADS_MANAGER_PRIVATE_KEY` set and does start without either key.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS08.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS08.log`.
Wait with foreground commands under ten minutes until the log's last line starts with `exit`. Only when it
is `exit 0`, write the line `Verify: exit 0` (alone on its line) into your report; the gate reads both.
A failing test this step can have caused is repaired in the code. One in a file this step cannot
touch, which passes when run alone, is named in the report and the full run is repeated.
Known cause: `packages/server/test/limits/import-start.test.ts` fails on a fresh `erp_test` (the plan row
`records.csv` is missing). After a rebuild run `pnpm test tools/seed/platform.test.ts` once before any other test; when that file fails
for this reason, seed and repeat the run. No limit raised, no test loosened, no skip, no retry. Leave no
process of yours running.

**For the reviewer** (independent review: you must not have seen the work; this review was owed to Fable and runs on Opus at high). Read the step's diff against this brief. If you changed something, run
every command of "Done when" and `pnpm test` for the packages you touched, and write
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS08.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS08.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server-admin packages/api-contract-admin tools/test/ads-manager-key.test.ts packages/server/test/connectors/oauth-golden.test.ts` passes
- `pnpm kpi:k2 --gate` exits 0; `pnpm check:licences` exits 0
- `node tools/ads/manager-key.mjs` prints `ADS_MANAGER_PUBLIC_KEY=` and `ADS_MANAGER_PRIVATE_KEY=` lines and leaves no file
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Opening the hand-over (TADHS09); the sign-in tool (TADHS10); a screen (`autobuild/UI_DEFERRED.md`, TADHS18).
