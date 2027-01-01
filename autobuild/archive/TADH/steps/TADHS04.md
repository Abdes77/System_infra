# TADHS04 · TikTok's token exchange

## Outcome

A sign-in with the TikTok dialect runs through both hops and stores a token without an end and the first
60 account ids, and the app secret stands in exactly one place: the body of that one request.

## Read

- docs/research/advertising-sign-in.md, "TikTok" and "Differs from the spec"
- packages/server/src/connectors/oauth/flow.ts, dialects.ts, callback.ts (from `finishOAuthFlow` on),
  store.ts lines 40 to 120 (`MAX_SCOPES` 100, `checkTokens`), refresh.ts (`fresh`: `expiresAt` null never refreshes)
- packages/server/test/connectors/oauth-dialects.test.ts, ads-fake.ts, oauth-fake.ts, needles.ts

## Owns

- packages/server/src/connectors/oauth/flow.ts, callback.ts (the one call of `readTokenAnswer`)
- packages/server/test/connectors/oauth-tiktok.test.ts, fixtures/tiktok-token.json (new), oauth-fake.ts and
  ads-fake.ts (added options only); oauth-dialects.test.ts (added cases only)
- docs/DECISIONS.md: one line per choice, `- TADHS04: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- packages/server/test/connectors/oauth-flow.test.ts, oauth.test.ts, oauth-refresh.test.ts,
  oauth-store.test.ts, oauth-job.test.ts; `store.ts`, `refresh.ts`, `start.ts`.
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.404 TikTok's token exchange.** With `token: 'tiktok'`: POST to the connector's `tokenUrl`,
`content-type: application/json`, body exactly `{ "app_id", "secret", "auth_code" }`. The answer
is `{ code, message, data: { access_token, scope, advertiser_ids }, request_id }`. `code` other
than 0 is `oauth_vendor_error`, with the numeric code as the vendor's code and never the message.
`access_token` must be a non-empty string. `scope` is a list of numbers; it is stored as strings.
No refresh token, `expiresAt: null`. The first 60 of `advertiser_ids` (digits only) are kept
beside the scopes as `advertiser:<id>`, because the wire cannot list accounts outside a Business
Center (that call needs the app secret); `signedInAccounts` reads them (Q41.415). No refresh
request is ever built for this dialect. Revoking: no `revokeUrl` (the vendor's revoke call wants
the token in the body and in a header); `docs/HUMAN_TODO.md` says how access is ended at the
vendor. As for `clientAuth: 'body'` today, the app secret is in this one body because the vendor
takes it nowhere else; it is in no record, log, error or answer (Q41.421).

Settled here:

- **Fixtures first**: `tiktok-token.json` holds the vendor's answers (success, wrong code, used code,
  missing permission), each with the documentation page and the date read. Then the code.
- `readTokenAnswer(res, now, requested, dialect?)`: the fourth argument is optional; without it nothing
  changes. `TokenAnswer`'s failure gets an optional `vendorCode?: string`, digits only, at most 10; the
  finish answers `oauth_vendor_error` as today and shows nothing of the vendor's text.
- The scopes column takes at most 100 entries (`MAX_SCOPES`), so at most 40 scope numbers are kept beside
  at most 60 `advertiser:<id>`; more are dropped, never an error. An id that is not 1 to 30 digits is
  dropped; repeats are kept once; the vendor's order stays.
- `tokenRequest` with a `refresh_token` or `client_credentials` grant for this dialect throws a
  `TypeError`; the policy is the one of every token call (own host, 443, no redirect, 10 s, 64 KiB).
- A numeric `access_token`, `data` missing, null or a list, `code` missing or a text, a body that is not
  JSON, and an HTTP status outside 200 to 299 without a readable `code` are `oauth_bad_answer`.
- Every test turns on `connectors.core`, `connectors.oauth` and `def.feature`, never a fixed list.

Attack cases, each with a test: `code` and `auth_code` with different values (only `auth_code` is exchanged); the
finish repeated and twice at once (one exchange); `code` 0 with an error `message` that names the secret; an answer that
sends the app secret and the auth code back; `advertiser_ids` with 10,000 entries, nested lists and
texts; a scope list of 500; the code used twice; the search of `needles.ts` over answer, location, log,
audit rows and outbox rows for secret, code, verifier and token.

**The reviewer also** opens TikTok's page of the token call and compares method, address, body members and
answer members with code and fixture; page and date go into the review.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS04.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS04.log`.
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
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS04.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS04.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `packages/server/test/connectors/oauth-tiktok.test.ts` holds a whole sign-in through both hops
  against the fake vendor, which checks method, content type and the body's exact members
- `pnpm test packages/server/test/connectors packages/server/test/isolation/oauth.test.ts` passes (golden test in it)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- The registered connector (TADHS05); reading the kept ids (`signedInAccounts`, TADHS14b).
