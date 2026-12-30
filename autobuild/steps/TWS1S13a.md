# TWS1S13a · Acceptance: the suites, once

## Outcome

The whole track is measured on its final code. You run the one full `pnpm verify`; **the gate of this step runs the slow suites, once, and you do not**. The readings land in files, from which S13b writes the documents.

**Corrected on 25 December 2026, after the merge of main 9d38f8b310 and TWS18 ef5a4e4d43; this wins over what stands below:** TWS18 goes on at `origin/claude/final-build-tws18-e`, not `claude/final-build-tws18`; its head ef5a4e4d43 is in the branch and only its acceptance TWS18S16c was open there. Ask that branch.

**Corrected on 30 December 2026, after the merge of main 4117a99956 (autobuild/reports/TWS1-merge-4.md); this wins over everything else here:** No branch of TWS18 has to be asked any more; it is whole in main. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). A reviewer never runs a full verify (order 1007). `test:a11y` asks for 59 now.

## Needs from TWS7 and TWS18

Nothing new. TWS7 is complete in `main`. The report says which commit of TWS18 is in the branch (`git merge-base HEAD origin/claude/final-build-tws18`) and which of its steps were open there (at 18d94bb5c: TWS18S13b, S13c, S14, S14b, S15, S16), and whether tenant migrations 3811 to 3814 are in the branch: the chain session has to know what comes before this track.

## Read

- autobuild/kpi.json (`K1`, `K2`, `K4`, `KWS4` to `KWS7`), tools/accept/suites.json (`test:e2e`)
- `grep -nE -A6 '^[-*# ]*(Verify|Left open|For the chain session)' autobuild/reports/TWS1S*.md`

## Owns

- autobuild/reports/TWS1S13a.md; what the gate's commands write themselves: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/**

## Do not change

Everything else. A failure is `STATUS: BLOCKED` with the command and its last thirty lines, not a repair here: nobody would review it.

## Interfaces

1. `git rev-parse --is-shallow-repository`: if `true`, `git fetch --unshallow origin` (the frozen check needs the history).
2. `pg_ctlcluster 16 main start`; drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then the full `pnpm verify` to its end, in the background and with nothing beside it: `mkdir -p .tmp; nohup setsid sh -c 'S=$(date +%s); pnpm verify; echo "VERIFY EXIT $? in $(($(date +%s)-S)) s"' > .tmp/verify-TWS1S13a.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S13a.out; do sleep 10; done'; tail -n 3 .tmp/verify-TWS1S13a.out`. It lasts about 65 minutes; the time is no failure when every test passed. Known to be red now and then under load and not ours: hosting.test.ts case 1, billing/ended-debt.test.ts "goes the whole way", request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10'. Run such a file alone, name it, repeat the full run once.
3. Short checks: `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`; `git fetch origin main` and `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`.
4. Copy the readings of K1, K2, K4 and KWS4 to KWS7 as they stand now into the report.
5. Stop every server and browser you started. **Do not run** `pnpm test:e2e`, `pnpm accept:run` or any `kpi:` command or `tools/kpi/sites.mjs`: the gate does, one after the other, right after your report, and KWS5 and KWS7 measure time. K1 may end on its 240 s alone and not on a leak: that is repaired elsewhere, the orchestrator notes it and goes on.

## Done when

- one full `pnpm verify` ended with exit 0 and the report has, at the start of a line, `Verify: exit 0 in <seconds> s`
- `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0
- the report has the lines `Frozen:`, `E2E gate:`, `Deleted files:` (none, or each with its reason) and `Before:` with the readings of item 4
- `git status --short` shows nothing but the report; no server or browser is left running

## Out of scope

The slow suites (the gate), the documents (S13b), repairs, merging `main`.
