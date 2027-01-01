# TIMPSS13 · Acceptance

## Outcome

The server half of the track is ready to merge: one whole verify on the final tree with `main` in it, the documents complete but for undo, and a message the chain session can act on.

> **The whole run is GitHub's** (ruling of the chain session, 1 January 2027; board orders 1031, 1214, 1420). Run 53125293797, on commit 9adaaa8442 with main 954aa3f539 in it: 12 of 14 jobs green, among them static, all three browser jobs, portal and second-factor. Red: `tests (4)`, only `packages/permissions/test/opened-fields.test.ts` (over its 5 s limit; red in main's own run 53124444360 too; repaired by 2e026384a0, which the chain session joins); `tests (8)`, `apps/client/test/chat.test.tsx` ("the plan has no AI chat …") and `packages/server/test/health/queue-lag.test.ts` ("stays 200 with a pointer due tomorrow", the database had too many clients). The chain session knows both as chance and repairs or passes them on; a second attempt of job 8 was begun and cancelled at its word, so nothing proves here that they pass. **So there is no whole green run yet**: the run of bundle 7, in which TIMPS lands, is that run, and its number comes from the chain session. Say exactly this on a line `Whole run:`.
> Start no whole run, no browser suite and no merge of main: the chain session joins main. The gate checks that the code is that of 9adaaa8442, byte for byte.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, "Requirements" and "Two pull requests"; reports/TIMPSS13a.md, TIMPSS12a.md, TIMPS-after-S12a.md; autobuild/CHAIN.md, "ready"; autobuild/CHAIN_C.md difference 9

## Owns

- The documents of S13a; autobuild/reports/TIMPSS13.md. No code.

## Do not change

- Code. A red run goes back as `STATUS: BLOCKED` with its cause.

## Interfaces

- The runs of tests of this step are its local checks only: those of `Done when` below.
- `Ready:` the message for the chain session: branch and head, steps, KPIs, `Deploy:` (no migration, no variable, no start-up check of this track: confirm it from `git diff --stat 954aa3f539...HEAD`), `Deleted files:` (must be none), **that this is part A and what part B still brings** (`autobuild/specs/TIMPSB/`: the page `/settings/data-imports`; until then an import runs only through the API and the key `intake.core` stays off),
  what goes on the board (`Screens owed:` of S13a; the tracks that may start), `Not verified:`.
- Requirements Q40.130 to Q40.145, one line each: where it is proved. Q40.143 and KIMP6 (undo over a real load) are NOT met here: they went to TIMPS2's closing, with the condition of `autobuild/handoff/TIMPS2/S11-undo-over-a-real-load.md`. `Ready:` says so.
- `packages/server/test/intake/zz-review.test.ts`: if it is still there, `Ready:` names it (a scratch file of a reviewer, four tests that print; a safety check refused its deletion, so it waits for a person).

## Done when

- typecheck, lint, check, and `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` pass in a full checkout
- The gate's `untouched` and `deleted` pass
- The report has `Requirements:`, `Ready:`, `Deploy:`, `Deleted files:`, `Screens owed:`, `Not verified:`
- The report has `Whole run:` as above, and `Condition for undo:` (the two sentences of `autobuild/handoff/TIMPS2/S11-undo-over-a-real-load.md`)
- The reviewer reads the claims and changes no code: a fault in the code is written down as a MUST and the step goes back. It never runs the full verify

## Out of scope

- Repeating S13a's KPIs.
