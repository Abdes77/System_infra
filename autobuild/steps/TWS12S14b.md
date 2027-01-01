# TWS12S14b · After the merge of main

## Outcome

`main`, with TWS1 whole in it, is in this branch, nothing of either side was lost, and everything `main` now asks of a track is there. The merge is read by an independent eye. This step starts only after the orchestrator has merged (autobuild/handoff/TWS12/HANDOVER.md, "The merge of `main`").

## Read

- autobuild/handoff/TWS12/ HANDOVER.md, MERGE.md (each conflict and how it was resolved; written with the merge); the merge itself: `git show --stat <merge>`, `git show <merge>`
- in the merged `main`: docs/HOWTO.md, "After merging main" and "Blocks first"; tools/checks/blocks-first.mjs (its head), blocks-first-allow.json; autobuild/archive/TWS1/ (reports, handoff); docs/design/part-60.md section 11
- autobuild/reports/ TWS12S11.md (the lines in TWS1's files), TWS12S14.md, TWS12S14.review.md (`Guard code read:`)

## Owns

- every file that the merge or a check of the merged `main` makes necessary; with a case where behaviour changes
- tools/checks/blocks-first-allow.json (lines of this track), tools/contract-frozen.json and record lines, packages/server/test/isolation-inputs and isolation-jobs, tools/accept/suites.json (`minPassed`, upwards only)
- docs/ARCHITECTURE.md (rows of this track), docs/DECISIONS.md (end)

## Do not change

What `main` brought stays as `main` has it, beyond this track's own lines: a conflict in a file of TWS1 is `main`'s text with our one line put in again. autobuild/archive/TWS1 is byte for byte `main`'s. No migration that exists is changed. No limit, no check and no test of `main` is loosened. You do not merge, commit or push.

## Interfaces

1. **The merge**: the report has the line `Merge: <the 40 characters of the merge commit>`. `node autobuild/handoff/TWS12/gate.mjs merged TWS12S14b` checks it: a real merge, an ancestor of HEAD, whose second parent is in `origin/main` and holds TWS1's archive; our plan, spec and state are still ours.
2. **Nothing lost**: for each of the lines S11 listed in TWS1's files, and for each file in MERGE.md: what `main` had, what we had, what stands now. What TWS1 built after 213ab6694f (measuring, hardening) is there and its tests pass; its kept times, kpi files and tests are not ours to change.
3. **Duties after a merge** (HOWTO "After merging main"): `pnpm install` changes nothing; `pnpm db:migrate` on a database that stood at `main` and on one that stood at this branch; no migration number twice (`main` has tenant 3811 to 3815); `pnpm contract:record` with its lines; new checks of `main` pass for our files; reports, briefs and handoff of TWS1 lie in the archive only.
4. **Blocks first**: `/sites` and `/sites/$tenantId/$siteId` of apps/admin each get a line in tools/checks/blocks-first-allow.json: `"kind": "route"`, the reason, `"track": "TBLK12"`, `"added": "TWS12"`, the ceiling raised by as many. Are the makers of staff views in `main` by now (docs/design/part-60.md puts them in packages/server-admin/src/module-views)? Then say in the report what it would take to build the pages from them; do not rebuild them here.
5. **Guard code since S14**: compare what changed since S14's review with its list: the line `Guard code changed after S14: none`, or the files (sign-in, permissions, isolation, definer functions, the door, the look, the main domain, stopping). If there are any, the orchestrator has them read once more on Fable (HANDOVER.md, point 8) before S15.
6. **GitHub**: from here on pull request runs start. After the push the orchestrator adds `Browser jobs: green, run <number> on <commit>` to this report; the whole verify may come from the same run (`gate.mjs github`).

## Done when

- `node autobuild/handoff/TWS12/gate.mjs merged TWS12S14b` exits 0; `test -f` finds tools/kpi/sites/kws4.mjs, tools/kpi/sites/kws6.mjs and autobuild/archive/TWS1/plan.json.
- `pnpm test packages/server/test/sites packages/server/test/procedures/sites.test.ts packages/server-admin/test/sites packages/server-admin/test/fleet packages/api-contract-admin/test apps/admin/test packages/db/test packages/site/test` passes.
- `pnpm test packages/server/test/isolation` passes, alone; `pnpm kpi:k1 --gate` exits 0, alone.
- `node tools/checks/frozen.mjs` and `node tools/checks/blocks-first.mjs` exit 0.
- The browser file of S11 and e2e/sites.spec.ts pass.
- The report has a table of the files of point 2, and the lines `Merge:`, `Guard code changed after S14:`, `Plan changes needed:`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report's first line is `STATUS: DONE`.

## For the reviewer

You did not see the work, neither the steps nor the merge. Read the resolution of **every** conflict (`git show <merge>`, `git diff <merge>^1 <merge>`, `git diff <merge>^2 <merge>`) before the repairs: was a line of `main` or of TWS1 lost, a test of theirs weakened, a check quietened? Did Git move a file without a word (autobuild/archive/TWS1 against ours)? Is the line `Guard code changed after S14:` complete? **List each changed frozen file by its full path.** Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You run no whole verify and no package tests: they come after you, on your code. What you change in the code you prove with a case.

## Proving it

- `pg_ctlcluster 16 main start` before any database command; experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member of the client ends with `afterAll(removeSupportStaff)`. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run tests.
- **The last proof in one command**: `bash autobuild/handoff/TWS12/side.sh <test paths>` runs the tests as one vitest run with typecheck, lint and check beside it, as the gate does; it takes the place of the single commands under "Done when".
- **Commands side by side** (4 CPUs, 15 GB, one PostgreSQL): split what is slow and does not depend on each other and run at most two heavy parts at once: typecheck beside lint; the staff tests beside those of the sites; isolation, K1 and the browser files each alone. What measures time runs alone. Nothing is dropped, shortened or run less often for it.
- **The large run is not yours.** After the review the orchestrator runs, alone on the machine and on exactly the reviewed code, a whole `pnpm verify` (due at this step; it takes the place of the package tests) (`autobuild/handoff/TWS12/package-tests.sh`); the gate asks for it by the hash of the code. Builder and reviewer run neither, and write no line `Package tests:` or `Verify:`. A test elsewhere that your change may turn red you find by following your names (`git grep`) and run by itself.
- Red now and then in a loaded run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, sites/images.test.ts (`picture_broken`, finding TWS1-F3), packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts and inbox/ai/kpi.test.ts KINB9 (by time). Run such a file alone and name it with both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS12S14b: ` (the `- CONTRACT` lines that `pnpm contract:record` prints keep their own form). The report says under `Used:` which existing code or package each thing rests on, and under `For the chain session:` what other tracks must know. No row in autobuild/UI_DEFERRED.md. The repository is public: a weakness of `main` in sign-in, permissions, isolation or money goes into the final message only, never into a file.

## Out of scope

New behaviour, the slow measurements (S15), documents (S16), making the merge.
