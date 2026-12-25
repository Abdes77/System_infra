# Hand-over of track TIMPU2: closing, not ready yet

State of 25 December 2026, 20:45 UTC. Chain F, branch `claude/final-build-timpu2-f`, session `session_016RdqYk7t7NTR2h1juE6eRR`. The account's weekly limit stops the work until Thursday 31 December, 13:00 UTC. The track's own check-in (minute 33) goes on from here.

## Where it stands

- **All 14 steps are done and reviewed**, none blocked or skipped. The run is finished (`ab.mjs finish`) and archived in `autobuild/archive/TIMPU2/`. No unreviewed work lies on the branch.
- **`main` 4cdcc83448 is merged** (b5cbb9d592). Nine conflicts, all additions on both sides; none in sign-in, permissions or isolation code.
- No pull request is open. "ready" was not sent.

## What ran on the merged branch

- Typecheck, lint and check exit 0; `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0.
- **`pnpm verify`: exit 1** (19:00 to 20:06 UTC): 1 test failed, 137,701 passed. The failed one is TIMPU2-F2 of `autobuild/FINDINGS.md`; its file passes alone, 3 of 3. **A full run with exit 0 on the merged branch is still owed.**
- `pnpm test:e2e` was running when this was written: see "Browser suite" below.
- K6 was not measured again after the merge (`autobuild/kpi.json` holds main's reading; the step's own is in `docs/KPI_LOG.md`).

## Browser suite

Not finished when this was written: no result. Run it again in full unless a line under this one says how it ended.

## To go on

1. `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. If `main` has moved, merge it first, so that the long runs count for the head that is reported.
2. `pnpm verify` in full with nothing beside it (66 minutes here); then `pnpm test:e2e` if owed; then `K6_STEP=TIMPU2S09a pnpm kpi:k6 --gate` (first delete this step's own earlier K6 row of `docs/KPI_LOG.md`).
3. Delete this file, open the draft pull request `Final build, TIMPU2: ...` (`autobuild/CHAIN.md` 6 d), and send the chain session "ready" with the head, `Deploy: nothing`, and the reading of deleted files (`CHAIN_C.md`, difference 9). Do not merge.

## Open findings

TIMPU2-F1, TIMPU2-F2 (`autobuild/FINDINGS.md`, both in code of `main`, for the keeper).

For the pull request and the message, from `autobuild/archive/TIMPU2/reports/TIMPU2S09a.md`: "For the chain session" and "Open risks". One more, from the brief of TIMPU2S08C: the plain body of an e-mail whose HTML body has no table is sent to the model without a mark; the person is only told that the two bodies differ. Nothing is measured with a real model (no key), and no screen is built.
