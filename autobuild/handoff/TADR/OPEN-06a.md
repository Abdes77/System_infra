# Resting since 30 December 2026, 20:25 UTC, until Tuesday 5 January 2027, 21:03 UTC

- **Closed:** 01a to 01e, 02a to 02f (12 of 39 steps in the list of `state.json`).
- **Half built: TADRS06a**, attempt 1, no gate run. The run is paused with the step open. The work is `open.patch` beside this file.
- **Owed after it:** 12a, 07a, 03, 05a, in this order. 02g waits for the word "proven" about the cap rule.

## TADRS06a

Built: the third argument `FakeAt` in `transport/fake.ts` (a new frozen object for each request); `page.ts` passes the Page id; `transport/index.ts` and `packages/server/src/index.ts` export `ADS_APP_RATE` and the type `FakeAt`; new cases in `fake.test.ts`, one expectation in `managed.test.ts`. `connected.ts` is not edited (the default gives `asPage: null`), so there is nothing to join with TADS.

Tested by the builder: `quick transport connectors` ok, 2,406 tests with typecheck, lint and check. An earlier run of it was red (lint killed for memory, 14 timeouts, the disk stood still for 276 s); the three files passed alone and the second run was green.

Still to do: `scope TADRS06a`, `free`; the line in `docs/DECISIONS.md` (why `connected.ts` is not edited); the report with `Diff:`, `Rule 14:`, `Provides:`, `Beside TADS:`; the full verify; the gate; the review.

## Going on

1. The step is open, so **do not merge `main` first** (order 1199): finish 06a, then merge while paused between two steps.
2. In a new container: `git apply autobuild/handoff/TADR/open.patch`, then `node autobuild/ab.mjs takeover --lean`, `resume`, `next`. In the old one the tree already holds the work: `resume`, `next`.
3. Tell the builder to read this file and to go on from the files as they are.
4. Once 06a is closed, remove this file and `open.patch`.
