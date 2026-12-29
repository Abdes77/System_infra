STATUS: DONE

# TPO1, fifth merge of main (4117a9995)

29 December 2026. The merge commit has the two parents 18080cd05 (this track) and 4117a9995 (main); the
common commit before it is 44bf6a0d12. Follow-up commits hold the repairs. Nothing was pushed.

## The conflicts

| File | How |
| --- | --- |
| `docs/BUILD_REPORT.md` | main's text; our one word in it (the connector is `google_social`) kept. The security line was written anew: 121 findings, as main says |
| `docs/DECISIONS.md` | main's lines, then this track's section, then the lines of this merge |
| `packages/api-contract/test/contract.test.ts` | main's list and title, then our eight keys |
| `packages/config/src/features.ts` | main's entries, then our eight. The same eight at the end of the new `feature-keys.ts`; all start off |
| `packages/db/src/schema/tenant.ts` | main's three tables, then `postChannels` |
| `packages/db/test/tenant-tables.test.ts` | main's counts and one `keep` more: 75, and 70 without the feed and the payments; `restore`, `counter`, `transient` and `guard` as in main |
| `packages/server-admin/src/lifecycle/export-columns.ts` | `integration_oauth` names both new columns, `refresh_away_since` (main) and `refresh_ends_at` (ours) |
| `packages/server/src/connectors/oauth/{flow,refresh,store}.ts` | below |
| `packages/server/src/connectors/uses.ts` | both uses: `intake_project` (main), `post_channel` (ours, a removed channel is none) |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | both filters: `finance.periods` and `posts.*` are off unless granted |
| `packages/server/test/connectors/uses.test.ts` | both cases |
| `tools/contract-frozen.json` | made anew by `pnpm contract:record` |

`pnpm-lock.yaml` is main's: `pnpm install` had nothing to add for this track. `versions.ts` and `VERSIONED` get no
line: `post_channels` is `keep`, so a restore never replaces its rows. There is no rule row for the assistant to add:
the track has no procedure yet.

## The sign-in: what each side had, and where it stands now

Main's code is the frame, whole. The dialect of a connector goes into it at two places (`readTokenAnswer`,
`storeTokens`).

**Main's**

| Behaviour | Where |
| --- | --- |
| Account hosts: the addresses filled in from the settings, one place, a URL on another host makes no request | `flow.ts` `addressOf`, unchanged |
| The hosts and the connector sealed in the state, compared at the finish | `start.ts`, `callback.ts` `targetFits`, unchanged (no conflict) |
| Host and connector checked again under the row lock, for new tokens, a mark, a pause and a wait | `store.ts` `checkApiHost`, `checkRefused`, unchanged; `storeTokens` checks connector, flow, lease, host in main's order |
| A client per connection; only the client read under the lease is sent | `store.ts` `clientOf`, `refresh.ts`, unchanged |
| Pauses of refused renewals, the mark after a day, a mark that heals, the staff notes | `refresh.ts` `saidNo`, `stillMarked`, `store.ts` `pauseRefresh`, `markRefreshFailed`, unchanged |
| A vendor that is away: no mark, waits from the third on, `refresh_away_since`, `Retry-After` | `refresh.ts` `passed`, `store.ts` `releaseRefreshLease`, unchanged |
| One lease before the vendor call, renewed when too little is left; new tokens stored again when the database fails | `refresh.ts` step 8, `storeSurely`, unchanged |
| Token requests as JSON, the lifetime a vendor does not name | `flow.ts` `clientPost`, `defaultLifetimeSeconds`, unchanged |
| A renewal keeps its new tokens whatever else is odd (type, lifetime, scope, refresh token) | `flow.ts` `readTokenAnswer`, unchanged; it holds with a dialect too (new cases) |
| No secret in a scope or an error: platform values first, then the rest, with a bound on the work | `flow.ts` `scopesWithout`, `cleanTokenAnswer`, unchanged; what `onlyAsked` keeps goes through both |

**Ours**

| Behaviour | Where |
| --- | --- |
| The dialects of `meta_social`, `linkedin_social`, `google_social` | `dialects.ts`, unchanged (no conflict) |
| `onlyAsked`: of the scopes an answer names only our own words, parted by blanks or commas | `flow.ts`, a branch before main's reading of `scope`; new: main's cleaning runs over it |
| `asked`: a renewal compares with the connector's scopes, not with those of the row | `TokenAnswerContext.asked`; `refresh.ts` gives `def.oauth.scopes` |
| A renewal reads the answer with the dialect | `refresh.ts`; main passes `undefined` there, we pass `oauthDialect(def.key)` again. For a connector without a dialect nothing changes |
| `refreshEnd`: the end of the refresh token; one that cannot be read refuses nothing | `flow.ts` `refreshEndOf`, `OAuthTokens.refreshEndsAt` |
| `refresh_ends_at` (5803): a renewal that names none keeps it, a sign-in replaces it | `store.ts` `storeTokens`, in main's statement |
| The log line `connections.oauth.refresh_end_unreadable` with the connector | `store.ts`; the name comes from the locked row, in a variable of its own, because main's input is called `connector` now |

## Frozen files, goldens, counts

- `docs/contracts/tenancy.md`: merged by git, each side's words unchanged; a merge record line. This track's older
  line (`ef8ba1f3…`, merge of main 44bf6a0d12) became a change record: main's own merge line names `9017299c…` as a
  parent too, and a hash is one only once (`docs/HOWTO.md`). The text it stands for is unchanged. **It asks for
  `autobuild/reports/TPO1merge5.review.md`, which must name the full path `docs/contracts/tenancy.md`.**
- No other frozen file differs from both sides. No golden file changed (`moved-golden.json`, `social-golden.json`,
  `account-today.json` pass as they were).
- `packages/server-admin/test/fleet/alert-rules.test.ts`: main's new alert `oauth_vendor_away` lists every OAuth
  connector of the registry, so our three join its list, as in the two alerts beside it.
- `tools/test/count-baseline.json`: main's, with the entries of the test files run here that differ from it (see
  the end of the next section). Names that are gone are titles this track or this merge changed: the two counts of
  `tenant-tables`, the key list of `contract.test.ts`, "the six platforms" of `ads-pace`, five of `oauth-dialects`
  and one of `registry` that name posting now.
- `BEFORE` in `autobuild/steps/tpo1-e2e.mjs`: 235 (`npx playwright test --list`: 235 tests in 80 files, none of this
  track, `e2e/second-factor` not listed; new since 234 is `a11y/shared-screens`). `tpo1-parts.mjs` still finds the
  shards of `ci.yml`: 3 for the browser, 8 for the tests.
- Five test files of this track start and end with fresh modules (undo block): `post-channels-table`,
  `social-connectors`, `send/hooks`, `send/moved`, `send/vendors`.
- New cases in `social-connectors.test.ts` (6): LinkedIn and Google while the vendor is away; an answer with nothing
  but a good access token; LinkedIn's words of a dead token; a scope that repeats a secret under `onlyAsked`.

## Checks

On the merged tree with the repairs in it. Two vitest groups were red at first; both are named below.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | 0 | 26 migrations of main applied here, ours stand |
| `pnpm typecheck` | 0 | |
| `pnpm lint` | 0 | warnings and infos, no error |
| `pnpm check` | 0 | 46 checks, 255 fixtures of the selftest |
| `vitest run packages/server/test/connectors`, `post-channels-table`, `fleet/alert-rules` | 0 | 1,444 passed, 38 files |
| `vitest run packages/server/test/procedures/connections` | 0 | 75 passed, 2 files |
| `vitest run packages/{config,db,api-contract,posts,jobs,i18n}` | 0 | 13,659 passed, 3 skipped, 369 files |
| `vitest run packages/server/test/advertising packages/ads packages/ads-wire-*` | 0 | 27,866 passed, 277 files |
| `vitest run packages/server-admin/test/{lifecycle,restore,fleet,trials,export-delete,advertising,connector-types,contract,plans,overrides}` | 0 | 1,002 passed, 84 files |
| `vitest run packages/server/test/{billing,export,assistant,jobs,regions}` | 0 | 2,295 passed, 74 files |
| `vitest run packages/server/test/isolation` | 0 | 4,681 passed, 88 files |
| `vitest run packages/server/test/{intake,schedule,workflows}` | 0 | 6,716 passed, 2 skipped, 167 files |
| `vitest run packages/permissions packages/server/test/{permissions,notifications,request-path,contract,routes,secrets,security}` | 0 | 20,136 passed, 112 files |
| `vitest run tools/checks tools/test tools/accept tools/kpi` | 1 | 2,221 of 2,222: see 2 below |
| `vitest run tools/test tools/checks/test/frozen`, afterwards | 0 | 331 passed, 15 files |
| `node tools/checks/frozen.mjs` | 0 | |
| `node tools/checks/frozen.mjs --reviewed` | 1 | the review report named above is missing; and 33 merge lines, all in main's part of `docs/DECISIONS.md`, whose merge commits this shallow clone does not hold. Our new merge line is accepted |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | |

1. `fleet/alert-rules.test.ts` was red until our three connectors joined main's new alert; the group is green since.
2. `tools/test/vitest-projects.test.ts`, "isolates the files that mock, stub ...", ran out of its 5 s once (5.6 s) with
   other work beside it on this machine. It reads all 2,212 test files of the node side; its work is spread evenly
   over them. It passed alone and in the last run. No limit was changed.

`tools/test/count-baseline.json`: 20 files differ from main's; now 3,327 files, 145,955 tests (86 skipped). It is not
from one whole run. A check called `neutral-words` does not exist at this commit (only specs name it).

## Not run

- The whole `pnpm verify` and the browser suite (by order).
- An independent review of this merge. It touches sign-in, so it needs one before it ships.

## For the briefs

What later steps meet in `packages/server/src/connectors/` that was not there before:

1. **`oauth/store.ts` grew**: line numbers in the briefs of S06, S08 and S08c no longer fit. `lockLeased` is at about
   557, `markRefreshFailed` 587, `pauseRefresh` 663, `releaseRefreshLease` 730.
2. **`markRefreshFailed(db, actor, id, code, leaseId, vendorCode?, refusedBy?)`**: the new last argument is what the
   refused request was built for (`signInTarget(row, def)`); another connector or account host under the row lock
   throws `OAuthHostChangedError` and writes nothing. It is also called again for a connection that is marked
   already when the vendor's code is another one: `turned` is false then. `pauseRefresh` has it after `anew`. So a
   hook in `markRefreshFailed` (S08) stands after `checkRefused`, and runs only when `turned`.
3. **A mark can heal without a new sign-in.** `refresh_failed_code = 'oauth_refresh_refused'` (a day of refusals nobody
   listed) is asked again every 6 hours, after 14 days once a day, after 60 days only for a person (`REFUSED_CODE`,
   `REFUSED_OFTEN_DAYS`, `REFUSED_LAST_DAYS`). A yes clears `refresh_failed_at`. S06 ("only a new sign-in does"),
   S08 and S09d ("not due until a new sign-in") hold only for `DEAD_TOKEN_CODES` (`oauth_invalid_grant`,
   `oauth_no_refresh_token`); decide there what turns such a channel back. `pauseRefresh` clears a mark too.
4. **LinkedIn's dead token is known by its words.** `invalid_request` with the sentence "The provided authorization
   grant or refresh token is invalid, expired or revoked" is marked `oauth_invalid_grant` at once, by the host of the
   token address, so for `linkedin_social` too. Any other text of `invalid_request` still pauses. The long way round
   in S09 (a 401 whose renewal is paused) and S09d (20 hours of refusals) stays needed only for that rest.
5. **Migration 3744**: `integration_oauth.refresh_away_since`, since when in a row the vendor could not be reached;
   `OAuthStatus.refreshAwaySince` (null when it was not asked for 3 hours). While a vendor is away
   `refreshRefusedSince`, `refreshTries` and `refreshRefusedCode` are used for the waits too, with a code that
   `passesByItself(code)` is true for (`http_503`, `timeout`, ...). S09d reads them with LinkedIn's code beside them, so
   an outage turns nothing; keep that condition. After a refusal its code and time stay while the vendor is away.
6. **Answers of `refreshConnection`**: `oauth_refresh_paused` (transient) for a refusal, also for `response_too_large`
   and `too_many_redirects`; `oauth_refresh_unavailable` (transient) for a wait after failures that pass, and for 408,
   `temporarily_unavailable` and `server_error`; `timeout`, `connect_failed`, `dns_failed`, `tls` and `http_5xx` are
   transient. `secrets_unavailable` also when the row no longer gives its host. No new code that is not transient, so
   `REFUSALS` of `connectors/send/outcome.ts` is still complete.
7. **`storeTokens`** takes `connector` and `apiHost` (spread `signInTarget(row, def)`); both are optional for
   connectors with fixed hosts, but without `connector` nobody checks that it is still the same one.
8. **Client and secrets**: `oauthClient(def)` is null for a client of the connection; `clientOf(row, def)` of
   `store.ts` gives either. `clientSecretValues(def, client?)`. `authorizeUrl`, `tokenRequest` and `revokeRequest` take
   `settings` last (needed for account hosts only). `readTokenAnswer` is followed by `cleanTokenAnswer(def, answer,
   { client, refreshToken? })` before anything is stored; a new caller must do both.
9. **`def.hosts`** has a third form, account hosts: ask `hostsForm(def)`, not `'fixed' in def.hosts`.
10. **The state** has a second sealed box under its own owner (`connection`: connection, connector, hosts); the first
    one still has `host`, `userId` and `verifier`, so S14's key goes into the first as planned. A finish for a
    connection that was made anew with another connector answers `oauth_state_invalid`, after the take or from the
    write of the tokens: a row more for S14's table. The callback on the app host does not read a tenant of another region.
11. **New alert** `oauth_vendor_away` for staff (six hours away), beside `oauth_client_refused` and
    `oauth_refusal_unlisted`; all three name our connectors by themselves.
12. **Feature keys** are in two files: the key in `packages/config/src/feature-keys.ts`, its text in `features.ts`, in
    the same order. Client code imports only the first.
13. **`callConnector`** cleans its output with one search and knows `Retry-After` through `connectors/retry-after.ts`
    (`retryAfterOf`); the one sender of `connectors/send/` does not use it and is unchanged.
14. **`tenant-tables.test.ts`**: the next `keep` table of this track makes 76 and 71.
15. A new test file that mocks, stubs, spies or changes module state gets the undo block of
    `social-connectors.test.ts`.

Deviations: none beyond what is said above.

Skipped: nothing that needs an account.
