# TWS12S14b · After the merge of main

## Outcome

`main` with TWS1's code in it (a068347301, which holds 5a021f0f7d) is in this branch, nothing of either side was lost, what the two sides made untrue in each other is right, and everything `main` now asks of a track is there. The merge is read by an independent eye. This step starts only after the orchestrator has merged (autobuild/handoff/TWS12/HANDOVER.md, "The merge of `main`").

## Read

- autobuild/handoff/TWS12/ HANDOVER.md, MERGE.md (each conflict and how it was resolved, what was changed beyond both sides, what is doubtful); the merge itself: `git show --stat <merge>`, `git show <merge>`
- in the merged `main`: docs/HOWTO.md, "After merging main" and "Blocks first"; tools/checks/blocks-first.mjs (its head), blocks-first-allow.json; autobuild/handoff/TWS1/run/README.md (TWS1's run files: its archive is not in `main` yet), autobuild/reports/TWS1S*.md; docs/design/part-60.md section 11
- autobuild/reports/ TWS12S11.md (the lines in TWS1's files), TWS12S13.md (`For the chain session:` on `cache.mjs`) and TWS12S13.review.md, TWS12S14.md, TWS12S14.review.md (`Guard code read:`)
- packages/server/src/domain-release.ts, packages/db/migrations/platform/4503_hostnames_leaving_sites.sql, packages/server-admin/src/lifecycle/names.ts with packages/server-admin/test/lifecycle/names.test.ts; packages/server-admin/src/sites/main-domain.ts

## Owns

- every file that the merge or a check of the merged `main` makes necessary; with a case where behaviour changes
- tools/checks/blocks-first-allow.json (lines of this track), tools/contract-frozen.json and record lines, packages/server/test/isolation-inputs and isolation-jobs, tools/accept/suites.json (`minPassed`, upwards only)
- tools/kpi/sites/kws23-case.ts, kws23.mjs, tools/kpi/test/kws23.test.ts; tools/kpi/sites/kws23-cache.mjs goes (point 7)
- packages/server/src/domain-release.ts: **the one condition** of point 8, with its case in packages/server-admin/test/lifecycle/names.test.ts
- docs/ARCHITECTURE.md (rows of this track), docs/THREAT_MODEL.md (sentences about our part), docs/HUMAN_TODO.md (12.TWS12-2 only), docs/DECISIONS.md (end)

## Do not change

What `main` brought stays as `main` has it, beyond this track's own lines: a conflict in a file of TWS1 is `main`'s text with our one line put in again. TWS1's run files (autobuild/steps, reports, handoff/TWS1, specs/TWS1, later archive/TWS1) are byte for byte `main`'s; the copies in autobuild/handoff/TWS1/run/ stay until its archive is in `main`. No migration that exists is changed. No limit, no check and no test of `main` is loosened. You do not merge, commit or push.

## Interfaces

1. **The merge**: the report has the line `Merge: <the 40 characters of the merge commit>`. `node autobuild/handoff/TWS12/gate.mjs merged TWS12S14b` checks it: a real merge, an ancestor of HEAD, whose second parent is in `origin/main` and holds 5a021f0f7d; TWS1's code is whole in it; no run file of another track was taken out of `main`; our plan, spec and state are still ours.
2. **Nothing lost**: for each of the lines S11 listed in TWS1's files, and for each file in MERGE.md: what `main` had, what we had, what stands now. Did `merge.sh` name files beyond the rehearsal: read them the same way. What TWS1 built after 213ab6694f (measuring, hardening) is there and its tests pass; its kept times, kpi files and tests are not ours to change. The two numbers of alert rules are **33** (`fleet/alert-rules.test.ts`) and **48** (`lifecycle/alert-rules.test.ts`): count them in the code, not in the tests.
3. **Duties after a merge** (HOWTO "After merging main"): `pnpm install` changes nothing; `pnpm db:migrate` on a database that stood at `main` and on one that stood at this branch; no migration number twice; `pnpm contract:record` has nothing to print; new checks of `main` pass for our files. `deploy-build`, which the rehearsal left out, runs inside `pnpm check`.
4. **Blocks first**: the two lines for `/sites` and `/sites/$tenantId/$siteId` of apps/admin in tools/checks/blocks-first-allow.json are in the merge (ceiling of `route` 74): are their reasons true? Are the makers of staff views in `main` by now (docs/design/part-60.md puts them in packages/server-admin/src/module-views)? Then say in the report what it would take to build the pages from them; do not rebuild them here.
5. **Guard code since S14**: compare what changed since S14's review with its list: the line `Guard code changed after S14: none`, or the files (sign-in, permissions, isolation, definer functions, the door, the look, the main domain, stopping). `packages/server/src/sites/register.ts` and `store.ts` are among them already; point 8 adds `domain-release.ts`. If there are any, the orchestrator has them read once more on Fable (HANDOVER.md, point 8) before S15.
6. **GitHub**: from here on pull request runs start. After the push the orchestrator adds `Browser jobs: green, run <number> on <commit>` to this report; the whole verify may come from the same run (`gate.mjs github`). The browser suites are as good as full (MERGE.md, "Doubtful" 4; `test:a11y` 565.6 of its 566 s in `main`): no limit is raised; what the jobs take stands in the report.
7. **KWS23 behind TWS1's stand-in of the network**, as TWS12S13 asks: `startCache(defer, { ports })` and `askOver(agent, port, { host, path })` of tools/kpi/sites/cache.mjs take the place of `startNetwork` and `getFrom`; `kws23-cache.mjs` and the describe block "the stand-in of the network" of kws23.test.ts go, and no other case. Then KWS23 is measured once as a whole, alone. A missed target is a finding, not a reason for the old stand-in. S15 measures it again.
8. **The main domain when its company is deleted.** `hostnames_leaving` names every `custom` name of a company that is being deleted, the two of `site_domain_give_main` too, and the job `domain-release` takes them off the hosting: the platform's own main domain would then lead nowhere until somebody connects it again. First a case that shows what happens today. Then, by default, the smallest seam in packages/server/src/domain-release.ts: for a name of the kind `site` that is exactly `appDomain()` or `www.` before it, and only when `appDomain()` is a hostname (it is empty where APP_DOMAIN is not set), the job asks neither the hosting nor `holdName`, it ends the row; the two names stay connected to the project `site`, a visitor gets the plain 404, and staff can give them to another website of the owner at once. Proven: the deletion ends, no row of the company is left, the hosting was not asked, no note holds the names, `staff.sites.giveMainDomain` works for the next company with the right; any other name is taken off as before: a name under the main domain, one that only ends like it, the main domain as a name of the kind `workspace` or `portal`, and every name while APP_DOMAIN is not set. That no company can ask for the two names itself (`reserved()` refuses them) is why no hold is needed: say where that is proven. Connecting them was a step by hand, so disconnecting is one too: one sentence in docs/HUMAN_TODO.md, 12.TWS12-2. Is there a reason in the code against the seam: no change there, but that sentence and what the alert `sites_main_domain` says meanwhile, with the reason in the report.
9. **Two sentences of TWS1 in docs/THREAT_MODEL.md** are no longer true: "The look at suspicious websites is not built here. Until it is, no website goes online" and WS-8's "six routes under `/_s/`, `GET` only". The look and the report are our part: the smallest change that makes each true, and both under `For the chain session:`.
10. **Two limits, one code**: 30 saves a minute (TWS1, in each process) and 60 looks an hour (ours, over all) both answer `VALIDATION` `rate_limited`. No text of a website's screen exists yet. By default the code stays one, the comments of packages/api-contract/src/contract/sites.ts name both waits, and `For the chain session:` tells TWS3 that its text has to be true for both ("Wait a while and try again", never "a minute").
11. **`packages/server/test/sites/risk-look.test.ts`** was changed in the rehearsal (three cases go through `saveMany`, which moves the clock of the process on by a minute): say case by case that what it expects is unchanged, and that the limit of S05 is still what is counted. The reviewer reads it too.

## Done when

- `node autobuild/handoff/TWS12/gate.mjs merged TWS12S14b` exits 0; tools/kpi/sites/ kws4.mjs, kws6.mjs and cache.mjs are there, kws23-cache.mjs is gone, and `KWS_STEP=TWS12S14b node tools/kpi/sites.mjs --only KWS23 --gate` exits 0, alone.
- The seven groups of tests under "Proving it", which hold the list "To run after the real merge" of MERGE.md, pass; the two alert-rule files with 33 and 48.
- `pnpm kpi:k1 --gate` exits 0, alone: the K1 of `main`, with the functions, tables and jobs of both sides.
- `pnpm test:e2e` passes for e2e/sites.spec.ts, e2e/a11y/staff-care.spec.ts and e2e/admin/signin.spec.ts, each alone, with their times in the report.
- `pnpm db:migrate` passes on a database that stood at `main` and on one that stood at this branch; a second run applies nothing.
- The cases of point 8 pass; before the seam the first of them shows the names taken off.
- `node tools/checks/frozen.mjs`, `node tools/checks/blocks-first.mjs` and `node tools/checks/e2e-gate.mjs` exit 0.
- The report has the table of point 2, an answer to each of points 7 to 11, and the lines `Merge:`, `Guard code changed after S14:`, `Plan changes needed:`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report's first line is `STATUS: DONE`.

## Lines for docs/DECISIONS.md

- the main domain and a deletion: what the job does with the two names, and why.
- the two limits of saving and looking keep one code; the text for a person is TWS3's and is true for both.
- KWS23 is measured behind TWS1's stand-in of the network.

## For the reviewer

You did not see the work, neither the steps nor the merge. Read the resolution of **every** conflict (`git show <merge>`, `git diff <merge>^1 <merge>`, `git diff <merge>^2 <merge>`) before the repairs: was a line of `main` or of TWS1 lost, a test of theirs weakened, a check quietened? Did Git move or drop a file without a word (`git diff --name-status --diff-filter=D <merge>^2 <merge>` has to be empty)? **Read `packages/server/test/sites/risk-look.test.ts` against our side and say in your report, by its name, whether it still proves what it did**; the same for apps/admin/test/sites-one.test.tsx. Try point 8 with a name that only looks like the main domain. Is the line `Guard code changed after S14:` complete? **List each changed frozen file by its full path.** Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You run no whole verify and no package tests: they come after you, on your code. What you change in the code you prove with a case.

## Proving it

- `pg_ctlcluster 16 main start` before any database command; experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member of the client ends with `afterAll(removeSupportStaff)`. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run tests.
- **The last proof in one command**: `bash autobuild/handoff/TWS12/side.sh <test paths>` runs the tests as one vitest run with typecheck, lint and check beside it, as the gate does; it takes the place of the single commands under "Done when".
- **The groups**, one after the other; by the times GitHub keeps each takes three to ten minutes here (not measured here; does one take longer, split it with `--shard` and say so):
  - 1, with typecheck, lint and check beside it: `bash autobuild/handoff/TWS12/side.sh packages/server-admin/test/fleet packages/server-admin/test/lifecycle/alert-rules.test.ts packages/server-admin/test/sites packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server-admin/test/overrides packages/server-admin/test/staff-roles packages/server-admin/test/tenant-access packages/server-admin/test/playbooks packages/server-admin/test/automations/part.test.ts packages/server-admin/test/revenue/daily.test.ts packages/server-admin/test/experiments/tick.test.ts packages/server-admin/test/payments-cancel.test.ts packages/api-contract/test packages/api-contract-admin/test`
  - 2 and 3, the websites in two halves: `pnpm test packages/server/test/sites packages/server/test/procedures/sites.test.ts --shard=1/2`, then the same with `--shard=2/2`
  - 4, database, jobs, notices: `pnpm test packages/db/test tools/seed/platform.test.ts packages/jobs/test/sleep.test.ts packages/server/test/domains packages/server/test/notifications packages/server/test/email/union.test.ts packages/server/test/background packages/server/test/jobs`
  - 5, deletion, export, restore: `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/lifecycle packages/server-admin/test/restore`
  - 6, isolation, alone: `pnpm test packages/server/test/isolation`
  - 7, pages, tools: `pnpm test apps/admin/test packages/site/test packages/i18n/test tools/kpi/test tools/checks/test`
- **Commands side by side** (4 CPUs, 15 GB, one PostgreSQL): split what is slow and does not depend on each other and run at most two heavy parts at once: nothing that uses the database: each group is one vitest run, and two would share the test databases. Typecheck, lint and check stand beside the first group. What measures time runs alone. Nothing is dropped, shortened or run less often for it.
- **The large run is not yours.** After the review the orchestrator runs, alone on the machine and on exactly the reviewed code, a whole `pnpm verify` (due at this step; it takes the place of the package tests) (`autobuild/handoff/TWS12/package-tests.sh`); the gate asks for it by the hash of the code. Builder and reviewer run neither, and write no line `Package tests:` or `Verify:`. A test elsewhere that your change may turn red you find by following your names (`git grep`) and run by itself.
- Red now and then in a loaded run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, sites/images.test.ts (`picture_broken`, finding TWS1-F3), packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts and inbox/ai/kpi.test.ts KINB9 (by time). Run such a file alone and name it with both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS12S14b: ` (the `- CONTRACT` lines that `pnpm contract:record` prints keep their own form). The report says under `Used:` which existing code or package each thing rests on, and under `For the chain session:` what other tracks must know. No row in autobuild/UI_DEFERRED.md. The repository is public: a weakness of `main` in sign-in, permissions, isolation or money goes into the final message only, never into a file.

## Out of scope

New behaviour, the slow measurements (S15), documents (S16), making the merge.
