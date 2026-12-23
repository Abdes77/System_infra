STATUS: DONE

# TADHS17: licences and the acceptance run

This step measured and reported; it repaired nothing. The only file it wrote is this report.

Before (main):
`autobuild/kpi.json` at the merge base `869ea4c4d`:
- K1: value 0, pass true. "2510 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49"
- K2: value 100, pass true. "13003 of 13003 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, views resolve 165, matrix folder 5223)"
- K4: value 0, pass true. "0 failed of 5111 requests (60/s over 85 s; A 1073, B 4038; latency p50 1964 ms, p95 5800 ms); old browser session kept working after the switch (edited a record, opened the deals board); migration under load, A drained 128 open request(s) in 1164 ms; jobs: 1534 events counted, 0 lost, 0 run twice; online steps under load: 0300_record_versions 270 rows, 0301_record_links 398 rows; migrations held to step 4 and applied under load: platform/1115_rollouts.sql (release before: main at 94e5a6a55d8c)"
- K6: value navP95Ms 80.3, shellKb 319.71, pass true. "navigation p95 80.3 ms (visited 80.3 ms over 60, hovered 46.9 ms over 20, 7 pages); shell 319.71 kB gzip (production build)"

Verify: exit 0

(One full run, `.tmp/verify-TADHS17.log`, nothing beside it: 1,608 test files passed and 26 skipped, 64,304 tests passed and 48 skipped, `verify: ok in 1500.2 s`, last line `exit 0`. No seeding or repeat was needed. It changed no file in `docs/acceptance/` and not `docs/KPI_LOG.md`.)

Licences:
No file was copied by any step of the track, so `THIRD_PARTY.md` has no new row (`git diff origin/main...HEAD -- THIRD_PARTY.md` is empty, and every step report says nothing was copied). No new package: `jose` 6.3.0, already in the catalog, is now a runtime dependency of `packages/server` (TADHS09, moved from devDependencies) and of `packages/server-admin` (TADHS08). Some vendor or third-party packages were downloaded to read only (TADHS01, TADHS04, TADHS12a); none is used. `pnpm check:licences` is the gate's run; it also ran in TADHS07/08/09 with 808 packages ok.

Files beyond the table:
Existing files that differ from main (`git diff --name-status origin/main...HEAD`, status M) and are not in the spec's table. New files are not listed. "list test" means a test that lists connectors, keys, functions or permissions, which the sentence under the table allows.
- `apps/admin/src/routes/connectors.tsx` (TADHS05: long host names broke the accessibility scan)
- `packages/api-contract-admin/src/index.ts` (TADHS08: exports)
- `packages/db/src/schema/platform.ts` (TADHS06, TADHS07, the merge review: Drizzle tables of 4100 and 4101)
- `packages/server-admin/src/procedures/delete.ts` (TADHS06: delete the advertising rows of a deleted tenant)
- `packages/server-admin/package.json` (TADHS08), `packages/server/package.json` (TADHS09), `pnpm-lock.yaml` (both, and merges of main)
- `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` (TADHS05: test plans leave `advertising.*` off)
- `tools/dev/lib.mjs`, `tools/dev/stack.mjs` (review of TADHS08: the stack starts with the private key in the shell)
- `vitest.config.ts`, `tools/test/vitest-projects.test.ts` (TADHS14b: a file that sets the fake gets its own context)
- `tools/kpi/test/kpi.test.ts` (no step: the track session's commit `0f9e49e9b`, a hook limit under load; with the new `tools/kpi/test/sample.vitest.config.mjs`)
- `packages/server/test/connectors/oauth-fake.ts` (TADHS03, TADHS04)
- list tests: `packages/api-contract-admin/test/contract.test.ts` (TADHS07, 08), `packages/api-contract/test/contract.test.ts` (TADHS05), `packages/db/test/platform/staff-roles.test.ts` (TADHS07), `packages/server-admin/test/connector-types/connector-types.test.ts` (TADHS05), `.../connector-types/keys-problem.test.ts` (TADHS08), `.../coverage.test.ts`, `.../gate/gate.test.ts`, `.../overrides/no-record-data.test.ts` (TADHS08), `.../export-delete/export-delete.test.ts` (TADHS06), `.../fleet/alert-rules.test.ts` (TADHS13), `packages/server/test/connectors/registry.test.ts` (TADHS05), `packages/server/test/isolation/client-functions.test.ts` (TADHS06, 07), `tools/seed/platform.test.ts` (TADHS07)
- documents and build records: `docs/DECISIONS.md` (most steps), `docs/HUMAN_TODO.md` (TADHS01), `docs/THREAT_MODEL.md` (TADHS06, 07), `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (TADHS16: F-38), `autobuild/FINDINGS.md`, `autobuild/kpi.json` (track session and KPI runs)

Planned reviews: present for TADHS02 to 13 (without 12a), 14a, 14b, 15 and 16, and the `Verdict:` of 16b ("repaired: packages/server/test/isolation/advertising-transport.test.ts, docs/DECISIONS.md"). The added steps 16c, 16d and 16e have their reviews too. None is missing. `pnpm db:migrate` twice: exit 0 both, `0 file(s) applied`. The clone is not shallow.

Open findings:
The reviews rated few of these; where they gave no rating, the severity is mine and says "(my rating)".
- medium (my rating): TADH-F8, TADHS16e. A connected account whose token has run out cannot be paused once the plan has no advertising, because the refresh asks for the features (`connectors/oauth/refresh.ts`; the folder was frozen for that step). Its ads go on until someone stops them at the platform. The schedule `connections.oauth.refresh` does not renew it either (read in the code, not tested).
- low: F-38 (accepted). A tenant's own refresh token that an earlier refresh replaced is not cleaned from a later answer.
- low (my rating): `POST /rest/adAccounts/<own>/%20` setting the status of the tenant's own LinkedIn account passes for a connected account (16d; read, not run).
- low (my rating): `friends_of_connections` in Meta `targeting`, and `offsite_pixel`, `object`, bare `creative` in `tracking_specs`, are neither compared nor refused (16b). No wire sends them.
- low (my rating): TikTok names `rate` in a 200, so its stop streak does not double (Q41.422; TADHS13).
- low (my rating): a LinkedIn connection whose token has an end and no refresh token is marked failed on any 401; the door does not look at the tenant's status (TADHS14a).
- low: a "check" asked during a mere re-seal is lost; after a temporary failure a new manager credential waits up to 15 minutes for the job (TADHS09).
- low: on test hosting `APP_DOMAIN` alone gives the sign-in tool a wrong redirect address for Meta, TikTok and LinkedIn; a bare code pasted at Meta's prompt would be stored as a token (TADHS10).
- low (my rating): a TikTok person with about 2,900 or more ad accounts cannot sign in (answer over 64 KiB; TADHS04). Microsoft may change its report download domain, and reports then stop (TADHS05).
- low (my rating): the identity rule of TikTok refuses our present Business Center only, not one we had before (16d). Token-address calls (a refresh under way, job `ads-managers`) do not ask the platform stop (TADHS16 review).
- low, tests that failed by chance, none repaired outside the track: TADH-F1 `storage-state.test.ts`; TADH-F2 `kpi:k1` one failed case twice, name unknown; TADH-F3 `signin-social.test.ts`; TADH-F4 and F7 `prune-test-tenants.test.ts` over 120 s; TADH-F5 `billing-policies.test.ts`; TADH-F6 `signin-second-factor.test.ts`. None failed in this run.

Not verified:
No call was made to any advertising platform; no platform application exists.
- 41-TADH-1: TikTok's authorize address `https://business-api.tiktok.com/portal/auth` and its parameters.
- 41-TADH-2: Meta takes the code by POST at the token address (its page shows GET only), and accepts `override_default_response_type=true` with `config_id`.
- 41-TADH-3: Meta's configuration (system-user token, expiry never, `pages_read_engagement`); the answer has no `expires_in`; the token may read a Page's token; how access is ended.
- 41-TADH-4: whether Meta and TikTok accept a loopback redirect address.
- 41-TADH-5: Microsoft's token answer without `scope`, for the code and for a refresh.
- 41-TADH-6: Microsoft calls for an account made with `SignupCustomer` take the new customer's id in `CustomerId`, and whether ours is refused.
- 41-TADH-7: LinkedIn's `scope` separator, and `invalid_request` with HTTP 400 for a dead refresh token.
- 41-TADH-8: method overrides no page names (Meta `method`; any at Microsoft and TikTok). All are refused.
- 41-TADH-9: the HTTP status of a dead token at Google, Meta and Microsoft.
- Without a `41-TADH-` line, from memory, specs or wires: what TikTok's identity list of our center holds; that Meta adds Page tokens to `owned_pages` and `promote_pages`; Google's query system parameters; the member names of Microsoft insertion orders (TADB2 Q41.1558); the forms of pauses and removals (the wires' fixtures).
- The wire fixtures of Google, TikTok, Microsoft and LinkedIn are not on this branch; some were copied in for one run by TADHS16 and 16e. `reach.test.ts` and `reduces.test.ts` read them once merged.
- Browser suites: not run here (`pnpm test:e2e` is the track session's). K1, K2, K4 and K6 after the track: the gate's runs, not repeated here.

For the chain session:
Deploy: nothing new runs until a feature key is on and the platform's variables are set; migrations 4100 and 4101; no variable is needed to start; the admin API refuses to start while ADS_MANAGER_PRIVATE_KEY is set on it.
- Decide TADH-F8 (a track that may change `packages/server/src/connectors`): let a refresh through for a request that only reduces. Until then TADS pauses a connected account before or as the plan loses the features, and treats `feature_off` on a pause as "not stopped".
- TADS: stop with `setStatus` `paused` and nothing else in the request (not an amount, an end day or a Google keyword). Unpaid, locked and closed workspaces keep their features today, so stopping a start there is TADS's. Pass `objects` for every request of a managed row, for every identity, upload, Microsoft request and Microsoft `Poll`; never send Microsoft `findTargets` or LinkedIn `sendResults` without an element. `sign_in_again` on a managed row means our credential is dead (staff work). After discovery, `noteRate` takes `connection:<id>`. Do not pass Meta's one-object limits (613/1487632, 613/4841018) to `noteRate`; give `retryAfterMs` for TikTok 40100. `registerPlatformStop`'s check runs at least twice per request.
- TADS: the reserve for pauses is a fifth on every platform; TikTok ad creation is 3 a second, while Q41.422 still says 4.
- TADM: its `identity/get/` row needs `shared: true` in `MANAGER_CALLS` and an entry in `DISCOVERY_SHARED` (TADHS16d); give `target` exactly when the call names an id beside our manager; TikTok markers must not hold five digits in a row; only `advertising/managed/` imports `sendManager`; `sendManager` answers can name every tenant's account.
- Bindings: a new path, table, header or id for managed accounts goes into `reach.ts` or `accounts.ts`, else it is `wrong_account` with an alarm. TikTok `/creative/portfolio/create/` is refused for managed rows until TADT2S06 adds it. `adinsight.api.bingads.microsoft.com` is not built. The wire reviews must look for Meta `fields` and for ways out at TikTok, Google and Microsoft's campaign service. TADF2 passes the Page's and form's ids in `objects.ids`.
- TADHS18: new `41-TADH-` lines start at 10 (1 to 9 are taken); redirect addresses `http://127.0.0.1:28741/callback` (Google) and `http://localhost/callback` (Microsoft), and the staff machine's variables; `maxRequestBytes` in `docs/ARCHITECTURE.md`; `ads_wrong_account` in `docs/RUNBOOK.md`, "What each alert means and what to do"; the `UI_DEFERRED` lines of TADHS05 (Microsoft second factor text) and TADHS08 (advertising managers).
- `origin/main` (`507155d4f`) is ahead of the merge base; the merge is the track session's.

Deviations: none. The full run was started before the reading and the report, not after, as the launching prompt asked; no code or test changed during or after it.

Skipped: none. The step has no live check.

Rule 14: nothing was built, so nothing was searched. No UI.
