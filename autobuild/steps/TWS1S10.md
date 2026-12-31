# TWS1S10 · The skeleton end to end, and the seams put right

## Outcome

One browser test drives a website from the first procedure to the last switch against the real local stack, everything that did not fit between S03 and S09 is repaired.

## Needs from TWS7 and TWS18

In the branch: `EXAMPLE_SITES` of `@erp/site/examples` as the document. Its picture ids are made-up words, which `sites.saveVersion` refuses (`image_unknown`): take the consultancy (languages en and sv) or put ids of pictures added by `siteImages.add` in their place. Nothing else.

## Read

- autobuild/SPEC.md, Q45.113; the `Deviations:` and `For the chain session:` parts of autobuild/reports/TWS1S03.md to TWS1S09.md, S03b, S08a1 to S08d among them
- `git diff --stat` of the track against its merge base, then the files of packages/server/src/sites and apps/site/server
- e2e/README.md, e2e/helpers.ts, e2e/db.ts (`setFeatureOverride`), e2e/extras/domains.spec.ts; tools/dev/stack.mjs (it starts the site app at port 3103 and the risk check's stand-in; a site is `<name>.sites.localhost:3103`); tools/accept/suites.json (`test:e2e`); docs/HOWTO.md, "After merging main", point 3

## Owns

- e2e/sites.spec.ts (new), e2e/helpers.ts (an addition); tools/accept/suites.json (item 3 only)
- repairs in the files S01 to S09 own, tools/dev/lib.mjs among them, each with a case that failed before, where a case can show it
- docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

1. **`e2e/sites.spec.ts`, one test.** `sites.core` and `sites.edit` on for one seeded tenant; the admin, signed in from Node (`apiSignIn`), creates a site and saves an example document; the browser opens the preview link and sees its `noindex`; before the yes the public address is 404; `approve` with `go_live`: the page is there, in both of its languages, the menu works, the browser reports **no refused style, script, font or picture** (Content-Security-Policy) and no cookie; `pause`: 404; `resume`; the feature off: 404. Wait for the answers, with the kept times in mind (switch and pointer 10 s, feature 20 s, host 30 s; the client API keeps a tenant's features up to 30 s), never by a fixed pause. No screen of the app is opened: this track builds none (order 79).
2. It uses names of its own (`unique()`) and leaves the seeded tenants as they were, also after a failure. The rules of e2e/README.md hold; no retry, no skip, no part of an axe scan left out. GitHub runs the suite in three parts and a new file moves their borders: the test needs nothing of another file.
3. **Room.** There is next to none, and that is not this track's doing. The last recorded run took 2,331 s of its 2,400 s for 266 tests (30 December 2026); main's later tests (`minPassed` 269 in main ac70546eec) are by main's own estimate over the limit already. The test is a file of `test:e2e` and needs no entry and no second of its own in the list; the limits of all suites add up to 15,849 of 16,200 s, those of the core to 12,594 of 12,600 s, and a track raises neither (tools/accept/run.mjs).
   - Measure what this test adds: three runs of it alone. Keep it short: do its waits side by side where the order allows it. Its own time is the only one you may shorten.
   - Then the whole suite once, alone on the machine. **Ended in time:** the seconds and the number passed go into the report. **Stopped by its 2,400 s with nothing failed:** do not run it again; GitHub's jobs `browser` (1) to (3) green on the same head prove every test, and the local reading is written down as "missed on time", never as a pass (order 1186). A test that failed is a failure either way.
   - `minPassed` rises by this one test: from main's number as it stands in the branch when you begin (269) to one more, after a run that shows it, here or in GitHub's three parts together. No number is lowered, no limit raised, no other test shortened, no entry added.
   - The report gives the chain session the numbers: the suite's time, what this test adds, what is missing.
4. **The combined diff.** Read S01 to S09 as one: two functions that do the same, a code that is thrown and never translated, a type written twice (`SiteRef`, `SiteSectionRef`), an export nobody uses, a text not from the catalog, a comment that is no longer true (the head of register.ts still says "once it exists, apps/site" and does not name `apps/workspace`). Look on purpose at what S08d changed for the others: `siteMode` has the third value `pages`, `goesOn` stands on routes that only end or give back, the payments' address question asks the gate of the process (`SiteGate.live(hostname, within)`). From the last review of S08b (autobuild/reports/TWS1S08b.review.md, "For later"): `siteEnv` in tools/dev/lib.mjs gets a case in tools/dev that puts its result through `foreignSecrets`, and says when it takes out the address of a second tenant database, which then has no website; register.test.ts gives `apps/workspace` made-up `WORKSPACE_HOST` and `WORKSPACE_TENANT_HOST`, so that its own `createApp` is tested. Repair what is wrong. The report has `Plan changes needed:` for S11a to S13b.

## Done when

- `pnpm test:e2e e2e/sites.spec.ts` passes three times in a row; the report has the three times.
- The whole `pnpm test:e2e` was run once in the background, with the outcome of item 3 in the report: the seconds, the number passed, 0 failed, and for a run that missed on time the number of GitHub's run.
- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/db/test/sites-yes.test.ts` passes.
- `node tools/checks/e2e-gate.mjs` exits 0; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.
- Every server that was started is stopped; the report has `Verify: exit 0` and `Plan changes needed:`.

## For the reviewer

You did not see the work and try to break it. Would the browser test be red if the headers refused our own script, if the 404 were a 200, if the page came without a yes? Try each. Then read the combined diff yourself and name what two steps do in two ways. Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You never run a full verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report: the orchestrator then has the whole verify made again and puts the new `Verify:` line into your report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts). A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run touched tests: `--project node` alone leaves out most isolation and permission files.
- **What may run side by side** (4 CPUs, at most two heavy ones at once). The server tests of packages/server/test/sites beside typecheck or lint, while nothing of the browser runs. The three runs of the new test and the whole browser suite run alone: they are timed.
- **The whole verify.** This step needs one that ended with exit 0 on its final code. Two ways count: a full `pnpm verify` here, or GitHub's run with every job green on the pushed head of the track's draft pull request (order 1031). Steps of this track that stand on each other may share one on the last commit that holds them, each with its own review and its own checks green (order 1214); each gate stays as it is and is passed after that run.
  - The builder makes everything else green first (typecheck, lint, check, the step's own tests), writes the report without the `Verify:` line, starts the run detached as the last thing, writes when it started and where its log is, and ends. Nobody asks for it every few minutes. Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red), then `vacuum analyze` on `erp_test`. Then: `mkdir -p .tmp; nohup setsid sh -c 'S=$(date +%s); pnpm verify; echo "VERIFY EXIT $? in $(($(date +%s)-S)) s"' > .tmp/verify-TWS1S10.out 2>&1 &`. It lasts 65 to 75 minutes; nothing runs beside it (no test, build, server or browser), and it does not run across midnight UTC.
  - The orchestrator waits with one background command, or starts the run itself with `bash autobuild/handoff/TWS1/verify-run.sh TWS1S10`, which prepares the database too. After exit 0 it puts `Verify: exit 0 in <n> s` at the start of a line of the report (for GitHub's run: `Verify: exit 0, GitHub run <number>, every job green on <commit>`), only when it is true: the gate asks for it. Code changed afterwards: a new run.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts (two messages in the other order), the row-version test of server-admin (the plan `standard` is missing in a new database), prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns" (these four by time alone), and inbox/ai/kpi.test.ts KINB9 (note the line: 215 is time, 166 a missing answer; keep that log). Run such a file alone, name it with both results in the report; the full run is made again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S10: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Measuring (S11a, S11b), the attack review (S12), every document but docs/DECISIONS.md (S13b).
