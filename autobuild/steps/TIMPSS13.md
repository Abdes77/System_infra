# TIMPSS13 · Acceptance

## Outcome

The server half of the track is ready to merge: one whole verify on the final tree with `main` in it, the documents complete but for undo, and a message the chain session can act on.

> **The session merges `main` into the branch and makes the clone whole (`git fetch --unshallow origin`) before this step.** A shallow clone or a missing merge is `STATUS: BLOCKED`, not yours to repair.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, "Requirements" and "Two pull requests"; reports/TIMPSS13a.md, TIMPSS12a.md, TIMPS-after-S12a.md; autobuild/CHAIN.md, "ready"; autobuild/CHAIN_C.md difference 9

## Owns

- The documents of S13a; autobuild/reports/TIMPSS13.md. No code.

## Do not change

- Code. A red run goes back as `STATUS: BLOCKED` with its cause.

## Interfaces

- **One** full `pnpm verify` on the final tree. It covers S10b to S13a and is the closing run too: no second local one follows. If `main` moves afterwards, CHAIN_C difference 9 says what runs. Its seconds against the 1,000 s of the rule stand in DECISIONS (difference 8). Then the whole browser suite.
- `Ready:` the message for the chain session: branch and head, steps, KPIs, `Deploy:` (`nothing`), `Deleted files:` (must be none), **that this is part A and what part B still brings** (`autobuild/specs/TIMPSB/`: the page `/settings/data-imports`; until then an import runs only through the API and the key `intake.core` stays off),
  what goes on the board (`Screens owed:` of S13a; the tracks that may start), `Not verified:`.
- Requirements Q40.130 to Q40.145, one line each: where it is proved. Q40.143 and KIMP6 (undo over a real load) are NOT met here: they went to TIMPS2's closing, with the condition of `autobuild/handoff/TIMPS2/S11-undo-over-a-real-load.md`. `Ready:` says so.
- `packages/server/test/intake/zz-review.test.ts`: if it is still there, `Ready:` names it (a scratch file of a reviewer, four tests that print; a safety check refused its deletion, so it waits for a person).
- The whole run may be GitHub's (board orders 1031, 1214): the session says which, and how the gate's record is then replaced.

## Done when

- typecheck, lint, check, and `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` pass in a full checkout
- The gate's `untouched` and `deleted` pass
- The report has `Requirements:`, `Ready:`, `Deploy:`, `Deleted files:`, `Screens owed:`, `Not verified:`
- Report first, then `node autobuild/steps/timps-gate.mjs run TIMPSS13 verify E2E --detach`, and end. The gate then asks `… verify TIMPSS13 --final` and `… e2e TIMPSS13`: the code must be exactly what ran
- The reviewer reads the claims and changes no code: a fault in the code is written down as a MUST and the step goes back. It never runs the full verify

## Out of scope

- Repeating S13a's KPIs.
