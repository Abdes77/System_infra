# TADHS09 · Manager credentials on the client side: open, seal, refresh, check

## Outcome

The client API or the worker turns a handed-over credential into a sealed box, keeps an access token fresh
with one refresher at a time, runs asked checks and renews weekly, from one cron entry that does nothing
while no row exists.

## Read

- packages/db/migrations/platform/4101_ads_managers.sql and the typed methods in packages/db/src/contract.ts;
  packages/db/test/ads-managers-lock.ts
- packages/server/src/connectors/secret-box.ts; oauth/flow.ts (`oauthClient`, `tokenRequest`, `readTokenAnswer`);
  oauth/refresh.ts (the discipline: lease, call with no transaction open, store; `TRANSIENT_CODES`)
- packages/server/src/feed/expire-job.ts and cron.ts (the pattern of a platform-wide entry: it ignores the
  tenant id, keeps a memory, uses `job_cursor_get`/`job_cursor_set`); packages/server/test/feed/expire-job.test.ts
- packages/server/src/advertising/transport/platforms.ts; packages/server-admin/src/procedures/advertising/managers.ts
  (the JWE); packages/server/test/connectors/ads-fake.ts, needles.ts
- docs/research/advertising-sign-in.md: refresh and rotation per platform

## Owns

- packages/server/src/advertising/transport/managers.ts, packages/server/src/advertising/transport/managers-job.ts,
  packages/server/test/advertising/transport/managers.test.ts (new)
- packages/server/src/cron.ts (import and one entry before `fxFetchJob()`, which stays last)
- packages/server/package.json (`jose` from devDependencies to dependencies), pnpm-lock.yaml by `pnpm install`
- docs/DECISIONS.md: one line per choice, `- TADHS09: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- `flow.ts`, `refresh.ts`, `secret-box.ts`, both migrations.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.411 The client side opens, seals, refreshes, checks.**
`packages/server/src/advertising/transport/managers.ts`. Under the lease it decrypts `inbox`
(the protected header must name the row's platform and external id, else state `failed`,
`last_error` `inbox_mismatch`), seals with
`sealSecrets('platform', 'ads_manager:<platform>', …)` and empties `inbox`. For Google, Microsoft
and LinkedIn it gets an access token at the connector's token endpoint, with `tokenRequest`
and `readTokenAnswer` of the existing flow; a rotated refresh token is stored in the same write.
It refreshes when the token ends within 5 minutes or once after a `401`. One process refreshes at
a time; a second waits for the stored result at most 5 seconds, then `paced`. A definite refusal
(`invalid_grant`; LinkedIn answers `invalid_request` for a dead refresh token, see the research document) sets `failed`, `sign_in_again`; a temporary failure keeps the state.
`check` on the staff side only sets `check_requested_at` and returns the row as `list` does. The
platform-wide cron entry `adsManagersJob` does the work: open waiting inboxes, run asked checks,
refresh each refreshable credential once a week (Google drops one unused for six months), seal
again when the box's `kid` is no longer the first key. For Meta and TikTok a check opens the box
and looks at its shape; `verified_at` is set by the first accepted request. With no row it does
nothing. `managerOf(platform)` returns `externalId` and `billingId` only when `state` is `ready`.

Settled here:

- `managers.ts` gives later steps: `managerOf(platform)` (Q41.415), `managerAccess(platform, opts?)` that answers
  `{ ok: true, externalId, accessToken, expiresAt }` or `{ ok: false, reason, retryAfterMs }` with the reasons
  `no_manager`, `sign_in_again`, `not_available`, `paced`; `opts.not` names a token the platform just refused
  (`401`): a newer stored one is used, else one refresh is forced; and `noteManagerVerified(platform)`.
- The box holds the long-lived credential and, for the refreshable three, the access token. `state` is `ready`
  after the box is sealed and, for those three, a token was issued.
- The lease (60 s) outlives the call (10 s) by 40 s or the call is not made, as `REFRESH_CALL_LEASE_SECONDS` does.
  A rotated refresh token whose store finds the lease lost is not logged and not used: the new credential won.
- Without `ADS_MANAGER_PRIVATE_KEY` or `TENANT_SECRETS_KEYS` nothing is opened, the state stays `received`, the
  answer is `not_available`, one log line per process and hour names the variable; the app and the cron run on.
  Without `ADS_MANAGER_PRIVATE_KEY` the cron entry returns before any database call (so other test files that run
  the default cron list never touch a row of this file).
- **A refused credential is not asked again**: in state `failed` with `sign_in_again` neither the job nor `managerAccess`
  calls the vendor until there is a new inbox or a `check_requested_at`. After a temporary failure the lease is given
  back with `ads_manager_release` (inbox and state stay) and the platform waits 15 minutes before the job tries again;
  `managerAccess` may try once a minute. `p_verified` is true only when a token was issued.
- The weekly renewal counts from `verified_at`. `adsManagersJob` looks at most once a minute, starts nothing with
  under 8 s of budget, and one platform's failure does not stop the others. A tenant id given to `run` reaches
  no query and no log line.
- The clock, the platform functions, the gate and the memory are options, as in `expire-job.ts`.

Attack cases, each with a test: an inbox made for another platform or external id, or moved to another row
(`inbox_mismatch`); an inbox for another key, cut short, with `alg` `dir`; a box copied to another platform's row
does not open; two processes (two instances with their own memory and database connections) at once: one token
request; a new credential set between the vendor's answer and the store; rotation; `invalid_grant` against
`503`, timeout and `429`; a `kid` that is no longer first is sealed again; marked values searched in logs,
errors, rows and answers; no row: no call, no write; the number of
token requests over 60 runs of the job after `invalid_grant` (one) and during an outage; after a `503` the row
holds no lease and still its inbox.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS09.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS09.log`.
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
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS09.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS09.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts packages/server/test/money/fx-fetch.test.ts packages/server/test/jobs/registry.test.ts packages/server/test/background/cron.test.ts packages/server/test/background/cron-drain-default.test.ts` passes
- `pnpm check:licences` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Sending a request with the credential (TADHS15); the fake's `managerOf` (TADHS15).
