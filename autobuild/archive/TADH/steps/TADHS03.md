# TADHS03 · Sign-in dialects

## Outcome

A connector named in `OAUTH_DIALECTS` signs in the way its vendor wants: another name for the client id,
no PKCE, extra query members from the environment, the code under `auth_code`. Every other connector
behaves byte for byte as before.

## Read

- docs/research/advertising-sign-in.md (its list "Differs from the spec" wins over addresses, scopes and members)
- packages/server/src/connectors/oauth/flow.ts, callback.ts, start.ts (all); routes/oauth-callback.ts
- packages/server/src/connectors/registry.ts lines 47 to 80 and `RESERVED_PARAMS`; connectors/index.ts
- autobuild/SPEC.md Q41.405, lines 160 to 185 (hosts, addresses, scopes for `ads-fake.ts`); autobuild/SPEC.md Q41.406, lines 186 to 197 (variable names)
- packages/server/test/connectors/oauth-golden.test.ts, oauth-fake.ts, oauth.test.ts lines 1 to 335
- packages/server/test/isolation/oauth.test.ts lines 1 to 80 (the attacks already pinned)

## Owns

- packages/server/src/connectors/oauth/dialects.ts (new), flow.ts, callback.ts
- packages/server/test/connectors/oauth-dialects.test.ts, ads-fake.ts (new); oauth-fake.ts (added options
  only, defaults unchanged)
- docs/DECISIONS.md: one line per choice, `- TADHS03: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- packages/server/test/connectors/oauth-flow.test.ts, oauth.test.ts, oauth-refresh.test.ts,
  oauth-store.test.ts, oauth-job.test.ts (they "pass unedited").
- `start.ts`, `state.ts`, `pkce.ts`, `refresh.ts`, `store.ts` of `oauth/`.
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Read autobuild/SPEC.md Q41.402, lines 99 to 139: the two code blocks, the table and the rules there are normative, word for word.**

**Q41.403 The callback's code.** `readOAuthQuery` reads `code` and `auth_code`; more than one
`code` answers as today. TikTok sends **both, with different values**, so "exactly one" of the
design cannot hold. The rule: hop one forwards `auth_code` only when the peeked state belongs to a
connector whose dialect has `codeParam: 'auth_code'`, and then forwards no `code`;
`finishOAuthFlow` uses the dialect's name only. A TikTok callback without `auth_code`, or with
two, is `oauth_bad_code`. For every other connector `auth_code` is ignored however often it
occurs, and a callback with only `auth_code` is `oauth_bad_code`. State check, the two hops, the
session binding and one-time use do not change; the existing tests of them pass unedited.

Settled here:

- `callback.ts`: `OAuthQuery` gets one optional member that carries every `auth_code` found (so "two" can
  be told from "one"). `oauthForward` reads the connection of the peeked row
  (`readConnection(getTenantDb(row.tenantId), row.connectionId)`) **only when the query has an
  `auth_code`**; with a dialect `codeParam: 'auth_code'` it forwards `auth_code` when there is exactly one
  and it passes `codeOk`, and never `code`; else it forwards as today, without `auth_code`.
  `finishOAuthFlow` picks the code by the dialect of the connection's connector. An unusable code is
  found at the same place as today (after the take, step 3), so one-time use does not change.
- The dialect's client id name stands where `client_id` stands today; members of `paramsFromEnv` come
  after `extraParams`. An unknown connector, `__proto__` or `constructor` as key has no dialect.
- `token: 'tiktok'` is in the type and the table now; the exchange is TADHS04's. Until then
  `tokenRequest` throws a `TypeError` for it. **No test may reach or pin that throw**: for TikTok, test
  here only hop one and the finishes that end in `oauth_bad_code` (no `auth_code`, or two).
- `ads-fake.ts` gives tests the connectors of Q41.405: the registered one when it exists, else one made
  with `defineConnector` from the spec's table (real hosts and addresses, feature `connectors.oauth`).
  The test gate maps those hosts to the local server, so TADHS05 changes nothing here but the
  feature. Every test turns on `connectors.core`, `connectors.oauth` and `def.feature`, never a fixed list.

Attack cases, each with a test: `auth_code` beside, instead of and twice beside `code` for a connector
without a dialect; hop one for TikTok with each, never forwarding `code`; a TikTok finish without and with two
`auth_code`; a state of tenant A with `auth_code` on the host of tenant B; a finish by another member and by a
session of another tenant; for Meta and LinkedIn the finish repeated and twice at once; a dialect connector whose environment value is missing or
blank (`oauth_not_configured`, no address and no value in the answer); a `paramsFromEnv` value with `&`
and `#` (encoded); `OAUTH_DIALECTS` frozen, its keys the five advertising keys at most, no reserved name.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS03.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS03.log`.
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
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS03.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS03.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `packages/server/test/connectors/oauth-dialects.test.ts` holds the cases above
- `pnpm test packages/server/test/connectors packages/server/test/procedures/connections-oauth.test.ts packages/server/test/isolation/oauth.test.ts`
  passes, the golden test in it, no protected file changed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- TikTok's token exchange (TADHS04); the connectors, keys and variables (TADHS05).
