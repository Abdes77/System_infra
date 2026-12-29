# TIMPSS13 · Acceptance

## Outcome

The server half of the track is ready to merge: one whole verify on the final tree with `main` in it, the documents complete with undo, and a message the chain session can act on.

> **The session merges `main` into the branch and makes the clone whole (`git fetch --unshallow origin`) before this step.** A shallow clone or a missing merge is `STATUS: BLOCKED`, not yours to repair.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, "Requirements" and "Two pull requests"; reports/TIMPSS13a.md, TIMPSS11.md, TIMPSS12a.md; autobuild/CHAIN.md, "ready"; autobuild/CHAIN_C.md difference 9

## Owns

- The documents of S13a (what undo adds); autobuild/reports/TIMPSS13.md. No code.

## Do not change

- Code. A red run goes back as `STATUS: BLOCKED` with its cause.

## Interfaces

- **One** full `pnpm verify` on the final tree. It covers S10b to S11 and is the closing run too: no second local one follows. If `main` moves afterwards, CHAIN_C difference 9 says what runs. Its seconds against the 1,000 s of the rule stand in DECISIONS (difference 8). Then the whole browser suite.
- `Ready:` the message for the chain session: branch and head, steps, KPIs, `Deploy:` (`nothing`), `Deleted files:` (must be none), **that this is part A and what part B still brings** (`autobuild/specs/TIMPSB/`: the page `/settings/data-imports`; until then an import runs only through the API and the key `intake.core` stays off),
  what goes on the board (`Screens owed:` of S13a; the tracks that may start), `Not verified:`.
- Requirements Q40.130 to Q40.145, one line each: where it is proved.

## Done when

- typecheck, lint, check, and `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` pass in a full checkout
- The gate's `untouched` and `deleted` pass
- The report has `Requirements:`, `Ready:`, `Deploy:`, `Deleted files:`, `Screens owed:`, `Not verified:`
- Report first, then `node autobuild/steps/timps-gate.mjs run TIMPSS13 verify E2E --detach`, and end. The gate then asks `… verify TIMPSS13 --final` and `… e2e TIMPSS13`: the code must be exactly what ran
- The reviewer reads the claims and changes no code: a fault in the code is written down as a MUST and the step goes back. It never runs the full verify

## Out of scope

- Repeating S13a's KPIs.
