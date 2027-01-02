# TOF3S12 · Acceptance, documents and measurements

Depends on: all steps before. Every requirement of `autobuild/SPEC.md`.

**Touches:** nothing new; its review reads the whole diff for money and access. **An independent review that did not see the work is required.**

## Outcome

It is proven that the track can go into `main` as one pull request, the documents say what is there, and what only a person or Stripe's test mode can show stands on the release list.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: once each, detached, on the final tree: the whole `pnpm verify`, `pnpm kpi:k4 --gate`, `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate`, typecheck, lint, check. The gate runs the tests of the touched packages.
- **This is a third step: the whole `pnpm verify` runs once, detached, on your final tree**, and the report has the line `Verify: exit 0 in <seconds> s`. When the track session has GitHub run it instead, it writes `Whole run: GitHub run <number>, every job green at <commit>`. The reviewer does not repeat it.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`; `docs/design/part-42.md` 8 (TOF3), 9 (TOF3); the reports and reviews of S01 to S11; `git diff --stat origin/main...HEAD`
- `autobuild/CHAIN.md`, "A track is finished when"; `docs/HOWTO.md`, "How to change a frozen contract"
- `docs/HUMAN_TODO.md` 1.TUI08-7, 5.3 and the release list; `docs/RUNBOOK.md`: the parts of TOF1, TOF2 and TUI26

## Owns

- `docs/ARCHITECTURE.md`: `### Offers with a price, a price for one company, an offer after a plan (track TOF3)`
- `docs/RUNBOOK.md`: `## Trials, an offer's price and a company's price (track TOF3)`: how to read the figures; give an offer a price; give one company another price and take it back; the two alerts; set what follows a cancellation and switch it off; a company on the offer that writes "we were deleted"
- `docs/HUMAN_TODO.md`: items `1.TOF3-1` and `5.TOF3-1` below; `docs/THREAT_MODEL.md`, `docs/BUILD_REPORT.md` (`## Final build, track TOF3`), `docs/DECISIONS.md` (`- TOF3S12: ...`)
- `docs/KPI_LOG.md`, `autobuild/kpi.json` by the KPI commands
- a fault the acceptance finds: the code of S01 to S11 that causes it, with a test that is red without the repair

## Do not change

- Checks, limits, floors, tests of other tracks, this step's own checks. No price, offer or plan in any hosted place.

## Interfaces

- **`5.TOF3-1`, for the release list, in Stripe's test mode, before staff use these pages:** a price changed on a subscription with `none`: the bill of the present period stays, the next one has the new amount, also after a user was added in between; a place whose page ran out; a payment at an offer's price; a subscription that is `unpaid` beside an offer after the plan.
- **`1.TOF3-1`, in plain words for the owner:** what staff can do now, that nothing of it is switched on, and the two values they may change (14 days before a higher price; what follows a cancellation).
- `KPIs:` K4, K5, K6 with their readings, and `KOF4, KOF5, KOF6, K1, K2: by the gate`.
- **The browser suite and the proof before the merge** are GitHub's run on the last head, after the review (board order 1031): `Browser suite: GitHub's run on the pull request`. Nothing is called ready before it is green.
- `Deploy:` the six migrations before the new code, in the order of their numbers, no variable, no online step. `Deleted files:` each, or none. `For the chain session:` the text of the pull request in plain words; that `6190` to `6199` are taken; that the column of the links belongs to TIP5 when it was not in `main`; that no price was changed anywhere.

## Done when

- a table in the report names for each clause of "The clauses of the design, and their steps" the test that proves it, by file and title, each opened and read
- `pnpm verify` ran to its end with exit 0 on the final tree; K4, K5 and K6 pass, each run once
- KOF4, KOF5, KOF6, K1 and K2 pass in the gate; the browser time this track adds is at most 50 s: `Browser time: <seconds> s`
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` pass
- a search shows: no price shown or charged past `prices.ts`; no seller, amount or offer's name in code or a text outside the seed; no lookup key set or moved; no feature key added; the commands and results are in the report
- the walk in the running app, with the stand-in: an offer with a price, another price for one company over a period, a cancellation and the offer after it; at 360 px and by keyboard
- every document has its part, and each command and name in it was tried, except what is marked as for Stripe
- the report `autobuild/reports/TOF3S12.md` holds the lines named above, `Verify:`, `Not verified:` and `## Closing block`; no server is left running
- every short command of this step in the plan exits 0

## For the reviewer

This is the one required review of the whole before the merge. You did not see the work. **Read `git diff origin/main...HEAD` completely**, the specification first. Is anybody charged an amount they were not shown or told? Is a company opened that should be shut, shut that should be open, or deleted that goes on? Is a place, a price or an offer given twice? Did the merges lose a line of TUI26, TOF1 or TOF2? What is left when the process dies at each step? Repair with a test, run the checks that cover it, and name every changed frozen file by its full path, or write that none changed.

## Out of scope

- The pull request, merges and the release (the chain session); anything at Stripe; TAB5 and TIP5.
