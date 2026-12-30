# Hand-over note, track TAS12

Kept true on the branch. A session that continues: read CHAIN.md ("A track session, step by step") and CHAIN_C.md (differences 5 to 9), then this note.

- Branch from main 261b64f3a. Spec copied to `autobuild/SPEC.md`. Check-in at minute 19 exists.
- Plan and briefs are written (8 steps, helper scripts in `autobuild/checks/`) and went through round 1 of the plan review (`autobuild/PLAN_REVIEW.md`). Next: `ab.mjs init` and `ORCHESTRATOR.md`, with the differences below.
- At the end: close as CHAIN.md step 6 a to c, no pull request, one message to `@parent`.

## REST until Tuesday 5 January 2027, 21:00 UTC (95 percent of the week, chain session, 30 December 20:17 UTC)

- Start no builder, reviewer, step or whole run before then. The chain session calls; the hourly check-in is off, one single wake-up is set for 5 January 21:19 UTC (after it: set the check-in to hourly at minute 19 again).
- **Where it stands**: S01a, S01b, S01c, S02 closed, each covered by a green whole run. S03 built and reviewed, all pushed (main 9a262aa7a4 merged); its whole run `verify-TAS12S03-20261230T185330351` was going at 20:17 UTC and may
  end, and S03 may close by its gate after it. The end of this file ("Runs") says how it ended; no line there means: not known, so not proven.
- **Next command**: `node autobuild/ab.mjs status`. S03 still in review: `V wait TAS12S03` (container gone: `V start TAS12S03`, then `wait`), at exit 0 `bash autobuild/checks/gate.sh` in the background (it asks the gate until it has a result; `autobuild/checks/finish-merge.sh` ends a merge of main), or `node autobuild/ab.mjs gate --wait 540`
  until it no longer says "running". S03 done: the step may already be issued as S04 build; start its agent as `ab.mjs next` prints it, after a merge of main.
- **Not proven yet**: S03's whole run; S04 (review and attacks), S05 (acceptance: K1, K2, browser suite, KTAS12A), S06 (documents), the close. KTAS12A read by S03's builder and reviewer: 112 of 112, hidden text in 0.
- Main may be merged inside an open step again: main 9a262aa7a4 holds the repaired `ab.mjs` (orders 1199, 1216).

## The orchestrator's sequence (differs from ORCHESTRATOR.md step 3)

A full `pnpm verify` takes 30 to 60 minutes on this machine. No agent waits for it, and **the gate comes after it, never before**: both use the test databases, and the first check of the gate refuses while it runs.
`V` is `bash autobuild/checks/verify-apart.sh`, `A` is `bash autobuild/checks/accept-apart.sh`. Run each `wait` as one background command with a time limit of 7,200,000 ms, and end the turn.

**Steps S01a, S01b, S01c, S02, S03, S04** (`<step>` is `TAS12S01a` and so on). One whole run per step, on the reviewed code (order 1031 of the board; it takes 60 to 90 minutes):

1. The build agent ends. `node autobuild/ab.mjs gate --wait 540` (the step's own checks, typecheck, lint, check). Then the review agent.
2. The review agent ends. `V start <step>`, then `V wait <step>` in the background: it prints `VERIFY-END … exit <n>` and writes the line `Verify: …` into the step's report.
3. The gate again: it demands that run, on the code as it is. Only then the next step.
4. A review that `ab.mjs` drops after three tries does not close the step for this track: the next step does not start before a whole run on that code ended with 0.

**Step S05**, after the review of S04 is through its gate and committed:

1. `A start`, then `A wait`. One to three hours. Everything that is code must be committed.
2. It ends with 0: start the agent of S05 as `next` printed it. Not with 0: do not start it; see "Red".
3. The agent ends: the gate. **Step S06** goes by ORCHESTRATOR.md as it stands; no full verify.

`ab.mjs` prints the action of S05 as soon as S04 is closed: hold it until the acceptance has ended. Between two steps never run `pnpm test`, K1 or K2 while `V` or `A` runs.

## Red

- **A red full verify is a failed attempt of its step.** Run the gate: it fails at its first check, names the failed tests, and the script goes on to the next attempt. Do not start the run again.
  It comes after the review, so the gate gives it back to a reviewer.
- **Only when the cause is shown to lie outside the track** may the same content run again: `V start <step> --again "<cause>"` (or `A start --again "<cause>"`). Shown means: the failing test fails in the same way on the commit of main
  the branch stands on, or the log names the machine (disk full, killed, no connection to the database). "It passed the second time" shows nothing. Write it down as a finding first: a line here under "Runs", and
  one on the board for the track that owns the test. Never pass over it.
- **A red suite of the acceptance**: the run stops there. A fault of the track goes to `rescue` or a repair step; the repair is code, so K1, K2, verify and the browser suite run anew on it. Outside the track: as above;
  then only the suites that did not end well run again, and S05 lists both runs.
- **`died without an end`** (the machine restarted): `--again "machine restarted at <time>"`. **`stopped`**: the same with its cause.
- **"missed on time" is not red.** The suite ran to its end without a failure, over its limit. It is written so, never as "pass" or "met".
- After a red acceptance `autobuild/kpi.json` holds the readings of that run; `git checkout -- autobuild/kpi.json` before a repair step.

## What stays open after S05

GitHub's `e2e` and `verify` on the head of the pull request are the remaining proof. They must be green before the merge; the chain session sees to it.

## Settled since the plan

- The document reader outside the server is track TIMPUR's (orders 1022, 1026): its runner is `adapters/document-runner.ts`, `adapters/document-reader.ts` is ours. Only drawn pages with `hiddenText` `none` go to the model.
- Known reds by order in main 13d894911d (orders 1033, 1035 to 1038; repair is pull request 292): `packages/server/test/sites/door/review-order41.test.ts`, `packages/server-admin/test/restore/imports.test.ts`;
  seen by chance: `server-admin/test/revenue/deletion.test.ts`, `ads-text/test/hardening.test.ts`. A red run is never counted as green for them: take main with the repair, then run again.
- **Whole runs on GitHub** (order 1031 and the chain session, 30 December): local runs stay red until main has the repair of `revenue/deletion.test.ts`. So: the review gate without a local run closes the step in `ab.mjs`
  as "owes its whole run"; the draft pull request ("Final build, TAS12: ...", first line "draft, not for the lane") gives it on the closing commit; the next step is built meanwhile, and its review gate refuses until the
  step before has it (`node autobuild/checks/whole-runs.mjs all` shows what is owed). One run at a time, cancel own older ones, push for none while a pull request of the lane waits for a machine. Before S05 starts nothing is owed.
  Main 79c123d8e has the repair and is merged here since S01b's build: a local run counts again and is the usual way. S01a and S01b (small, one package) share one whole run, that of S01b after its review (point 2 of the order). A red on GitHub: repair it, or name its cause outside the track as under "Red"; never pass over it.

- **Every merge of main** (last: 5656e4d24a): git can delete our `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, or take another track's move into its archive for a rename and write ours over that archive (it did, for TUI08; put back since). Merge with `--no-commit`; `git checkout HEAD -- <the four files> autobuild/HANDOVER.md autobuild/steps/TAS12* autobuild/reports/TAS12* autobuild/checks`; `git checkout origin/main -- autobuild/archive`; then `git diff --cached --name-status origin/main` may name nothing outside our own files. A push of documents only carries `[skip ci]` once a draft pull request is open.
- Push at least once an hour, also in the middle of a review (a WIP commit); the review gate of `ab.mjs` takes it.
- Slowest hostile workbook 0.66 s alone after S01b's review. A whole run that is red only in `intake-files/test/attack/{ods,shown}.test.ts` by time: give the two files a place in `ALONE_FILES` of `vitest.config.ts`, with the figures; never a higher limit.
- **Shared whole runs** (orders 159 and 1123): reviewed steps that own different files may share one run on the commit that holds them all; the gate stays as it is and nothing else runs beside a verify. Here only S01b
  (`packages/intake-files`) and S01c (`packages/server`) own different files; S01c, S02 and S03 share `assistant/files` and its tests, so each has its own run. If run 5 of S01b (30 December, 09:46 UTC) is green: S01b closes by it.
  If it is red only by a named cause of main: merge the main that holds pull request 315 (it repairs `lock-order.test.ts`), close S01b as owing its run, build S01c, and let S01c's run count for both
  (`SHARED` in `autobuild/checks/whole-runs.mjs`: add `TAS12S01b: 'TAS12S01c'` and let S01a follow it). The random addresses of F-03 and C-1 go to the keeper's repairs 21.
- **For TAS1, to be told at the end and written by S06** (review of S02): `attachmentForModel` reads a good document anew at each call, and both functions draw its pages anew each time (up to 8 s to read and 8 s to draw in one call).
  No API procedure reaches them yet, so the assistant's turns must bound this. The bound on failed readings (`assistant/files/asked.ts`) holds per API process.

## Runs

- `verify-TAS12S01a-20261229T225948205`, exit 1 in 5,764 s, 8 failed of 144,849; both causes outside the step:
  1. `packages/server-admin/test/revenue/deletion.test.ts` (4 cases, foreign key from `funnel_events` to `signups`): main's, orders 1037, 1040, 1041; the repair waits for the keeper. Green alone here.
  2. `packages/server/test/money/fx-fetch-hardening.test.ts` (4 cases): the helper's own folder name. The log cleaner replaced the long name of the worktree in a stack by `[secret]`, and the test forbids the word.
     Repaired in `verify-apart.sh` (folder `tas12-copy`); green in the main tree.
- `verify-TAS12S01b-20261230T052643131`, exit 1 in 5,732 s, 2 failed of 146,980; both outside the track:
  1. `packages/ads-wire-google/test/media.test.ts` (stack overflow under load in the test's own helper): main's, orders 1040, 1043; repaired in main b7b7de539b, merged here since.
  2. `packages/server/test/security/C-1-client-address.test.ts`, "an address the library refuses" (429 for one of six requests from new addresses): the test draws its addresses at random from 65,536 (`fresh()`), so one can be
     an address the file has already used up. Written in `autobuild/FINDINGS.md`; the next run shows the same cause proven.
  The next run is on new content: main b7b7de539b and the six repairs of order 1092 (cherry-picked unchanged).
- `verify-TAS12S01b-20261230T070428066` (main b7b7de539b, the six repairs, S01b after its review), exit 1 in 4,426 s, 1 failed of 154,174; outside the track:
  1. `packages/server/test/security/F-03-rate-limit.test.ts`, "the 6th code requested from one address": the test drew an address `C-1-client-address.test.ts` had used four minutes and 39 seconds before. Proven by the
     row of that address in `auth.verification` (count 7, not 6). The limiter is right, the random draw of the tests is at fault. In `autobuild/FINDINGS.md` with the repair; not repaired here (not the track's files).
  The next run is on new content: main 5656e4d24a or later.
- `verify-TAS12S01b-20261230T082118727` (main 5656e4d24a merged), exit 1 in 4,982 s, 1 failed of 162,324; outside the track:
  1. `packages/server-admin/test/trials/lock-order.test.ts`, "... an extension, a saved subscription ..." (422 for 200): the test accepts one of two right orders. Shown on main's code by forcing the other order: the same failure
     (`autobuild/FINDINGS.md`, last TAS12 line). Main has no newer commit, so the same content runs again with `--again` and this cause.
- `verify-TAS12S01b-20261230T094618963` (the same content, `--again` with the cause above): exit 0. S01a and S01b close by it.
- `verify-TAS12S01c-20261230T114248017` (main c504fa1d67, S01c after its review), exit 1 in 5,074 s, 1 failed of 162,411; outside the track:
  1. `packages/ads-text/test/speed-growth.test.ts`, "the work for twice the length is twice the work" (memory 2.22 of 2.2): the sample of the memory was too coarse, so chance alone reached the bound. Named and repaired in main by
     04890970f2 (keeper). Main 2f26226093 holds it, and the repair of the shared random addresses (a435dd6f8b, 8ea7b7e620). Merged before the next run, which is on new content.
- `verify-TAS12S01c-20261230T130823112` (main 2f26226093 merged), exit 1 in 5,338 s, 1 failed of 165,807; outside the track:
  1. `apps/admin/test/request-id.test.tsx`, "sends the id a call was given" (a real `fetch` to localhost:3000, refused): the test took the client another file of the same worker had made. Named and repaired in main by c2ef16b748,
     held by main ce3475a2dd. Merged before the next run, which is on new content.
- `verify-TAS12S01c-20261230T143815609` (main ce3475a2dd merged): exit 0. S01c closes by it.
- `verify-TAS12S02-20261230T164142565` (main 44b7b2e62c, S02 after its review): exit 0. S02 closes by it.
- `verify-TAS12S03-20261230T185330351` (main 9a262aa7a4, S03 after its review): exit 0. S03 closes by it, if its gate passes (`ab.mjs status` says so).
