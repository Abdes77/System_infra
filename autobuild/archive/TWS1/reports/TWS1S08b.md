STATUS: DONE

TWS1S08b "The app apps/site: entry, build, health, local stack".

Verify: exit 0 in 4248 s

(Written by the coordinator, 30 December 2026, 20:20 UTC. The builder handed the step back as BLOCKED because its four full verifies were red; their account stands unchanged below. Afterwards two reviewers changed code, a third read health.ts without a change (TWS1S08b.reading-3.md), and main 2f26226093, ce3475a2dd and 9a262aa7a4 were merged during the step (TWS1-merge-7.md to -9.md). The full verify of that tree, with all of it in, ran from 19:08 to 20:19 UTC with nothing beside it: exit 0, 173,907 passed, 92 skipped, the code unchanged while it ran; autobuild/handoff/TWS1/verify-S08b-m9.txt. Before it: a fifth run, 13:22 to 14:49 UTC, was red on three time limits in packages/market/test/hostile.test.ts and packages/posts/test/text.test.ts (verify-S08b-m7.txt); a sixth, 15:25 to 16:35 UTC, was green, exit 0 in 4,181 s (verify-S08b-m8.txt), but its gate could not be run before the build tool was repaired in main. The merge of 9a262aa7a4 also added two lines to tools/dev/workspace.mjs, outside "Owns": the staff's workspace needs the settings S08b gives the local stack.)

## The full verify, four runs

Typecheck, lint and check were green in all four; `pnpm test` was red. Of 3,577 test files 3,533 to 3,535 passed. No test of this step and no test of the websites was red in any run. Runs 2, 3 and 4 are on the final code; run 1 differs from it by the wrapping of one comment in `health.test.ts`.

| Run | Exit | Seconds | Red |
|---|---|---|---|
| 1 | 1 | 3629.7 | `server-admin/test/plans/row-version.test.ts` (the cleanup of the file; its 19 tests passed), `server-admin/test/trials/lock-order.test.ts` "an extension, a saved subscription and a plan change go on after it", `server/test/billing/ended-debt.test.ts` "goes the whole way" |
| 2 | 1 | 3839.4 | `server/test/assistant/permit.test.ts` "F-91: nor does a message that fits no form at its last word" |
| 3 | 1 | 3952.2 | `ended-debt.test.ts` "goes the whole way", `posts/test/signs.test.ts` "for "+": ten times the signs, at most 40 times the time" |
| 4 | 1 | 4403.9 | `server/test/adapters/fake-inbox.test.ts` "opens another address's message once, and finds what each address got since" |

Logs: `.tmp/verify-TWS1S08b.run1.out` to `run4.out`. I changed none of these tests and no limit.

Does the diff touch what a red file uses? Measured with the import graph of each file (esbuild), against every changed file:

| File | Failure | Changed files it loads | Alone |
|---|---|---|---|
| `permit.test.ts` | 200.4 ms, limit 200 | none | 3 of 3 green |
| `signs.test.ts` | 95.2 ms, limit 90.4 | none | 2 of 2 green |
| `fake-inbox.test.ts` | "Second" before "First" | `packages/db/src/env.ts`, `index.ts` | 3 of 3 green |
| `ended-debt.test.ts` | `[]` in place of the notice "Payment failed" | those two, `server/src/domain.ts`, `routes/health.ts`, `sites/headers.ts` | green each time (5) |
| `lock-order.test.ts` | 422 in place of 200 | the same five | green each time (5) |
| `row-version.test.ts` | foreign key `tenants_plan_key_fkey` | the same five | red until `erp_test` has the plan `standard`, then green |

What changed in those five: `env.ts` and `index.ts` have one new function, `foreignDbUrls`, which only the website's health answer calls; `domain.ts` got `databaseKeysMissing` from `routes/health.ts`, word for word; `headers.ts` sends `Permissions-Policy` with an answer of a website. I see no way from there to these failures, but the proof that they fail without this diff was not made: that would be a full run of the branch before it.

- `ended-debt` and `lock-order`: main has repairs (a831a084de, d460ba0d34), not on this branch. By its title and files, a831a084de is about test files that sweep at the same time, which fits what was seen.
- `row-version`: its cleanup moves tenants to the plan `standard`, which on a new `erp_test` exists only after some other file made it. In run 1 it was among the first files. For runs 2 to 4 `lock-order.test.ts` ran alone before, which makes that plan. **On a new database without that the file can be red again, also for the gate.** I know of no repair in main.
- `fake-inbox`: two messages written one after the other were read in the other order. The reader sorts by file name, and the name begins with the millisecond. Two in the same millisecond would do this; that is likely, not shown.

## Done when

1. `pnpm test packages/server/test/sites/health.test.ts packages/server/test/sites/register.test.ts tools/build/test/functions.test.ts tools/build/test/picture-worker.test.ts`, on the final code after run 4: `Test Files 4 passed (4)`, `Tests 54 passed (54)`. `register.test.ts` has the line `apps/site`. The case of item 9 is in `health.test.ts`.
2. `node tools/verify.mjs --only check`: exit 0, also in each full run. `deploy-build ok: 4 function(s) built, scanned and served under plain node from a copy outside the repository (admin 26.5 MB, client 25.1 MB, portal 9.2 MB, site 5.2 MB ...)`, `deploy-config ok: the four vercel.json files and their builds are complete`, `layout ok: 5 apps, 54 packages`, `imports ok`. The self-test is part of it: `selftest ok: 294 fixtures of 48 checks`; 19 of the fixtures are new (14 deploy-config, 2 deploy-build, 3 imports).
3. `pnpm dev:stack`: the site was made with `createSite`, `saveVersion` and `approveVersion` in the seeded workspace `acme`. Request and answer on the final code:

   ```
   curl -i http://example-consulting.sites.localhost:3103/legal
   HTTP/1.1 200 OK
   cache-control: public, max-age=0, must-revalidate
   content-security-policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'
   content-type: text/html; charset=utf-8
   etag: "b1fa9448b2479cfa6f36f7530a3c9432"
   permissions-policy: camera=(), microphone=(), geolocation=()
   referrer-policy: strict-origin-when-cross-origin
   strict-transport-security: max-age=31536000; includeSubDomains
   vercel-cdn-cache-control: max-age=60, stale-if-error=600
   x-content-type-options: nosniff
   ```

   `/` is a 200 too, with `no-store`: it has a part whose loader another track still has to register. Its script and style are 200; an unknown host is 404; `/api/health` is `{"ok":true,"door":"open","assets":{"missing":[]}}`. Everything was stopped again.
4. `node tools/verify.mjs --only typecheck` and `--only lint`: exit 0. `docs/DECISIONS.md` has the three lines of the brief and six more. **`Verify: exit 0`: not reached, see above.**

## Item 9: pages while the door holds both connections of the platform

Over four single runs, the door's calls ending after 1,501 ms with `DoorUnavailable`:

- a page whose host and switch are kept: 200 after 5 to 11 ms, while both were held;
- a page of a host never seen: 200 after 1,461 to 1,475 ms;
- an unknown host: 404 after 1,455 to 1,460 ms.

No answer was an error or later than 2 s. Nothing was changed in the door and no limit.

## Requests nobody's browser sends, on the built function

Raw sockets against the bundle under plain node, against `erp_test`: two `Host` headers, an empty one, no host with HTTP/1.0, `/_s/../legal`, `/_s/%2E%2e/legal`, a backslash, and a second host in the address (`GET http://other/ HTTP/1.1`) are a 400 with `no-store` and `noindex, nofollow`. HTTP/1.1 without a host is a 400 of Node itself, without our headers. One host is served as usual.

What the network is asked to do with `.` and `..`: hand on the address as it was sent, or refuse it, but never keep an answer under an address other than the one it asked us for. Our answer to such an address is a 400 that nobody keeps. What Vercel does with them was not tried: there is no hosting project.

A website cannot show a page of its own at exactly `/api/health`; the health answer stands there on every host.

## Deviations:

- **Experiments reached `erp_dev` by accident.** The first two runs of `health.test.ts` blanked the addresses of the migrator and the dispatcher; without those and without a plain name `commandEnv` of `@erp/db` takes the database of the target `dev`. That left two test tenants with their rows, the plan `testing` and two feature rows in `erp_dev`, which was empty but for its migrations. I removed exactly those, by id, in one transaction. The test, the stack and the check now give the plain names, as a hosted project does; `erp_dev` had no new row in later test runs.
- `erp_dev` now holds the seed of `pnpm dev:stack`, and in `acme` the features `sites.core` and `sites.domains` and the site "Example Consulting", left from the proof.
- The list of secrets is `packages/server/src/sites/secrets.json`, read by `health.ts`, the stack and deploy-build, and not a list in `health.ts`.
- Outside "Owns": `packages/db/src/env.ts` and `index.ts` (`foreignDbUrls`, with a test and its line in the list of `exports.test.ts`), because `db-access` lets no other package name an address. It refuses the addresses of admin, migrator and dispatcher besides the finder's import. `packages/server/src/domain.ts` and `routes/health.ts`: `databaseKeysMissing` moved, unchanged. `sites/app.ts` (`WrongRegionError` is the plain 404) and `sites/headers.ts` (`Permissions-Policy`), as the brief says, with the two header lists of their tests.
- Two more problems in the health answer: `app_region_invalid` (every address 503) and `database_keys_missing`.
- The package is `@erp/site-app`; `@erp/site` is the package of the pages.
- `pnpm dev:stack` builds the browser script of the websites first; without it `site.js` was missing.
- For runs 2 to 4 `erp_test` was built anew as the brief says, and `health`, `lock-order` and `page-data-settings` (before run 2 also `row-version` and `ended-debt`) ran on it before `vacuum analyze`. `page-data-settings.test.tsx` alone does not migrate it: it uses no database.

## Skipped:

None. Nothing was tried on a hosting project: there is none (out of scope of the brief).

## Used:

`@hono/node-server` (`getRequestListener`, `createAdaptorServer`) and `hono`, as in the portal; `esbuild` through `functions.mjs`; `buildSiteScripts`; `ttlCache`, `sealAnswer`, `stopOnSignals`, `API_SERVER_OPTIONS`; the seeds of the website tests for deploy-build. No new package. Nothing was searched for: the step is this platform's own glue (rule 14).

## For the chain session:

- The two repairs in main (a831a084de, d460ba0d34) are needed here for a dependable full verify. `row-version` (plan `standard` on a new database) has none that I know of; `permit` F-91, `signs` "+" and `fake-inbox` missed by 0.4 ms, by 4.8 ms and by an order.
- `commandEnv` of `@erp/db` falls back to `erp_dev` without a word when a process has `CLIENT_` addresses but neither a plain platform address nor one of the migrator or dispatcher. On a hosted project use the plain names only.
- S11b and TWS18: the numbers of item 9. A page of a host never seen waits as long as the door holds both connections. Only one pair of calls was tried, not a stream of them.
- A new secret in `.env.example` needs a line in `packages/server/src/sites/secrets.json`; `health.test.ts` is red without it.
- Hosting: one project for each region; variables `SITES_DOMAIN`, `APP_ENV`, `APP_REGION`, the plain database addresses of `erp_client`, `DATABASE_SECRET_KEYS`, `FILES_S3_*`, `SITES_SIGNING_KEY`. `vercel.json` names `fra1`.
- Screens owed: none built, none owed by this step.

## The check of board 1162

Made by script on 30 December 2026, after merge 8.

**The 19 conflict files of merge 7** (main 2f26226093, commit 28cb76f035):

- `autobuild/FINDINGS.md`
- `docs/DECISIONS.md`
- `docs/RUNBOOK.md`
- `packages/api-contract/test/contract.test.ts`
- `packages/config/src/feature-keys.ts`
- `packages/config/src/features.ts`
- `packages/db/src/schema/tenant.ts`
- `packages/db/test/client-role.extras.json`
- `packages/db/test/tenant-rows.ts`
- `packages/db/test/tenant-tables.test.ts`
- `packages/i18n/locales/ar-XB.json`
- `packages/i18n/locales/en.json`
- `packages/server-admin/test/export-delete/export-delete.test.ts`
- `packages/server/src/automations/exceptions.json`
- `packages/server/src/settings-module/modules.ts`
- `packages/server/src/testing.ts`
- `packages/server/test/billing/support.ts`
- `packages/server/test/settings-module/registry.test.ts`
- `tools/test/count-baseline.json`

**S08b's protected list** (`protect` in `autobuild/plan.json`):

- `apps/client`
- `packages/egress`
- `packages/knowledge`
- `packages/server/src/knowledge`
- `packages/server/src/middleware/stage.ts`
- `packages/site/src`
- `packages/site/test`
- `packages/server/src/sites/door`
- `packages/server/test/sites/door`
- `packages/server/src/images`
- `packages/server/test/images`
- `tools/build/site-script.mjs`
- `tools/kpi/sites.mjs`
- `tools/kpi/sites/lib.mjs`

**Their common part:** none. No conflict file of merge 7 is a protected path or lies under one.

**The conflict files of merge 8** (main ce3475a2dd, commit 5a52953d37):

- `autobuild/FINDINGS.md`
- `docs/DECISIONS.md`
- `tools/test/count-baseline.json`

None of these is protected either.

Besides conflicts: the merges brought main's own changes to 116 (merge 7) and 2 (merge 8) files under `apps/client`, which is protected. They are part of the merge commits, not of the step's work, and every file under a protected path equals main's byte for byte. The step's work itself changes no protected path. When it was put back after the merges, `packages/server/test/assistant/setting-card.test.ts` (merge 7) and a comment of `tools/checks/deploy-config.mjs` (merge 8) had to be joined by hand; neither is protected.

**The conflict files of merge 9** (main 9a262aa7a4, commit 15f700bed7): `.env.example`, `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `packages/i18n/locales/ar-XB.json`, `packages/i18n/locales/en.json`, `tools/test/count-baseline.json`; common part with the protected list: none.
