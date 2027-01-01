# TWS1S13a · Acceptance: the suites, once


**Since 1 January 2027, 14:03 UTC (ruling of the chain session, order 1186):** `test:e2e` was missed on time twice in this step's gate (2,400 s, 13:34 and 14:14 UTC, no failed test known). It is no longer in the gate and is not run again here; its record stays `fail`, "missed on time". The browser tests are proven by GitHub's run 53133594869, browser (1) to (3), on de0a27dde6, the same product code. Every other check of the gate stays.

## Outcome

The whole track is measured on its final code. The one full verify is on record; **the gate of this step runs the slow suites, once, and you do not**. The readings land in files, from which S13b writes the documents.

## Needs from TWS7 and TWS18

Nothing new: both are whole in main. The report says which commit of main is in the branch (`git merge-base HEAD origin/main`), whether tenant migrations 3811 to 3814 are in it (`ls packages/db/migrations/tenant/381*`) and whether platform migration 5990 is: the chain session has to know what comes before this track.

## Read

- autobuild/kpi.json (`K1`, `K2`, `K4`, `KWS4` to `KWS7`), tools/accept/suites.json (`test:e2e`), docs/acceptance/suites.json (the last reading of `test:e2e`)
- `grep -nE -A6 '^[-*# ]*(Verify|Left open|For the chain session)' autobuild/reports/TWS1S*.md`; "Room" in the report of S10

## Owns

- autobuild/reports/TWS1S13a.md; what the gate's commands write themselves: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/**

## Do not change

Everything else. A failure is `STATUS: BLOCKED` with the command and its last thirty lines, not a repair here: nobody would review it.

## Interfaces

1. `git rev-parse --is-shallow-repository`: if `true`, `git fetch --unshallow origin` (the frozen check needs the history).
2. **The whole verify**, exit 0, on the head this step measures. Either way counts: a full `pnpm verify` here, or GitHub's run with every job green on that pushed head of the track's draft pull request (order 1031); the one that S12 or a step after it ended with counts too when nothing under packages, apps, tools, templates or e2e changed since its commit (order 1214): say which, with the commits and `git diff --stat` between them. Is a run needed, you prepare and start it and end; the orchestrator waits for it and puts the line `Verify: exit 0 in <n> s` (or `Verify: exit 0, GitHub run <number>, every job green on <commit>`) at the start of a line of the report, only when it is true.
   Preparing: `pg_ctlcluster 16 main start`; drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red), `vacuum analyze` on `erp_test`. Then, with nothing beside it and not across midnight UTC: `mkdir -p .tmp; nohup setsid sh -c 'S=$(date +%s); pnpm verify; echo "VERIFY EXIT $? in $(($(date +%s)-S)) s"' > .tmp/verify-TWS1S13a.out 2>&1 &`; or the orchestrator runs `bash autobuild/handoff/TWS1/verify-run.sh TWS1S13a`, which prepares too. It lasts 65 to 75 minutes; the time is no failure when every test passed.
   Known to be red now and then under load and not ours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts (two messages in the other order), the row-version test of server-admin (the plan `standard` is missing in a new database), prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns" (these four by time alone), and inbox/ai/kpi.test.ts KINB9 (note the line: 215 is time, 166 a missing answer; keep that log). Run such a file alone, name it, repeat the full run once.
3. Short checks, side by side: `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`; `git fetch origin main` and `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`.
4. Copy the readings of K1, K2, K4 and KWS4 to KWS7 as they stand now into the report (**KWS7's timing is missed** and is said so, with both counted runs, the control and docs/HUMAN_TODO.md 12.TWS1-3; the gate runs only its bundle half, decided by the chain session on 1 January 2027), and the last reading of `test:e2e`.
5. Stop every server and browser you started. **Do not run** `pnpm test:e2e`, `pnpm accept:run` or any `kpi:` command or `tools/kpi/sites.mjs`: the gate does, one after the other, right after your report, alone on the machine: KWS5, KWS6 and KWS7 measure time.
6. **What the orchestrator has to know of the gate**, copied into the report under `For the gate:`.
   - K1 and K2 run with `--gate` to their end; 0 leaks and every case passed is what counts. A run that is ended by time alone is noted as that and reported, never written down as a pass (orders 327 and 402).
   - `pnpm accept:run --only test:e2e --strict` has 2,400 s. The last recorded run took 2,331 s before main's newest browser tests, so it can stop on time with nothing failed. Then it is **not** run again: the record says `fail`, the report says "missed on time", GitHub's jobs `browser` (1) to (3) green on the same head prove the tests (order 1186), and the gate stays red until the chain session has said how it is passed. Nobody raises the limit, edits docs/acceptance/suites.json or changes this check on their own.
   - The number asked for is `minPassed` as S10 left it (269 in main ac70546eec, one more with S10's test). `test:a11y` is not in this gate: it asks for 67 in main ac70546eec and has 566 s, its last run took 536.7 s with 64; this track adds nothing to it, and GitHub's run covers it.

## Done when

- one whole verify ended with exit 0 and the report has its line `Verify: exit 0 …` at the start of a line
- `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0
- the report has the lines `Frozen:`, `E2E gate:`, `Deleted files:` (none, or each with its reason), `Before:` with the readings of item 4, and `For the gate:`
- `git status --short` shows nothing but the report (autobuild/state.json is the orchestrator's); no server or browser is left running

## Out of scope

The slow suites (the gate), the documents (S13b), repairs, merging `main`.
