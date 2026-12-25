# Review of the plan of track TUI05

23 December 2026. Three critics who had not written the plan read `autobuild/SPEC.md`, `autobuild/plan.json` and the briefs: architecture and completeness (A), design of the steps (S), model, cost and time (C). The chain session ruled on the order (R). "Done" names where the change stands. The plan went from
30 to 34 steps. The ids are those of the first plan, except S02b, now S00, and S02, now part of S01.

## Rulings of the chain session

| # | Ruling | What was done |
| --- | --- | --- |
| R1 | The step for browser time comes first, alone, measured per spec file, every assertion kept | Done. `TUI05S00` depends on nothing, touches only existing specs and the seed, may be a pull request of its own; its review compares assertion by assertion. The seed of this track's features moved to S01 |
| R2 | TUI09 goes first in `form/Component.tsx` and `detail/Component.tsx`; our calls are a late small step | Done. Both files are protected until S30. S03, S05 and S07 build and test the parts with a small form and detail in the tests. S30 adds the calls after the merge of the commit the chain session names, S31 proves them in the browser. Everything else comes before. Starting value: typed, copied, block's `defaults`, formula default (SPEC section 3) |

## Architecture

| # | Finding | What was done |
| --- | --- | --- |
| A1 | The form refuses saves the store accepts | Done. SPEC A3.1: `createRow` with every default, shown or not, locked or not, and `open`; a failed rule over an open field is left to the server; no live value over one. Cases in S03. KU5d now feeds the store with what the form sends |
| A2 | Formula tab offered to people the server refuses | Done. `useFormulaTools()` is null without `config.edit.data` (A3.4); tests in S06 and S10, QU05.28 and .32 |
| A3 | A proposal can widen who sees something | Done. `uncovers` and `changedParts` (C4), QU05.78 and .89, 23 new texts, cases in S21, shown in S22b, tick in S24 |
| A4 | An AI apply gets around QU05.49 | Done. `raiseOps` before `applyProposal` (C4), test in S24 |
| A5 | A chart by a system field is "not available", ids are printed | Done. B3.1 "Chart, what it groups by"; S12b, `groups.test.tsx` |
| A6 | `resolveProposed` can bring back a hidden field | Done. Rule 1 leaves out every id and key known anywhere, tombstones included; oracle fixture with `restore`; a second named difference, in which the answer shows less |
| A7 | Choosing another proposed page does nothing; the client can loop | Done. C4: `key` and memoised proxy; tests in S24 |
| A8 | A proposed theme is never shown | Done. Colours of the proposal; a theme alone draws the home page; QU05.85, test in S24 |
| A9 | Chart and figure do not say "being calculated" | Done. `<Filling>` of S07 used in S12b, tests there |
| A10 | The staff's Views tab is untested and can make dead blocks | Done. `viewsNote` (SPEC section 2, item 15), flow and scan in S26 |
| A11 | Two contradictions in the spec | Done. `viewId` at the end of the settings; `raiseNode(def, node)` in B4 |

## Steps

| # | Finding | What was done |
| --- | --- | --- |
| S1 | S02b protects the files it must edit | Done. Cause: the generator protected every spec whatever the step may change. All 34 lists were made again |
| S2 | S27, S19, S25 protect what they may repair | Done. Their lists are the common one without every path of the steps they repair; `autobuild/kpi.json` is free where K6 runs; `K6_STEP` set |
| S3 | The "good fixture" makes the gate red | Done. Only a bad case with `expect.txt`; the good one is shown by `pnpm check:imports` |
| S4 | One red under load blocks a step | Done. `tui05-checks.mjs verified`, SPEC section 5, line in `docs/DECISIONS.md`. Two points tighter than proposed: a red of the scope matrix or of the plain SQL must say that a time limit was reached; the step's report must name the files. "The step changed the package" means product code: tests and the generated catalogue do not count |
| S5 | `verified` passes on an old log | Done, by content and not by time: the state of every changed file at the start of the run is compared. File times would fail for a partner step that is brought in as a patch |
| S6 | 170 s of browser time, about 100 s free, no check | Done. 100 s; all three functions on globex, none on acme; one accessibility file; 3,000 records on the server (QU05.37 amended, S11); checks `budget` and `won 260`; whole suite at most 2,300 s. Since then 60 s, see the end |
| S7 | Pairs cannot run on one machine | Answered by `tui05-iso.sh`; procedure in SPEC section 5 |
| S8 | Screens not proven at both widths and in both languages | Done. SPEC section 4 "How a screen is scanned"; a board, a record page and the staff's tab added |
| S9 | A missing test file passes | Done. `titles <file> <numbers>` in every step with new tests |
| S10 | An assertion would be lost in S02b | Done. Each of the six tests first expects the exact list of features; `withPlan`'s own assertions are counted |
| S11 | S12 lacks two files in "Owns" | Done |
| S12 | S22 is too big | Done. S22 drawer, S22b proposal |
| S13 | Pictures come after hardening and are not looked at | Done. Taken in S11, S19, S25, S26 and S31; the script reads the width and refuses the same picture twice |
| S14 | A known red inside the gate of S19 | Done. `builder-many-roles` is a check of its own |
| S15 | S29's check is true too early; S13 lacks a dependency | Done. Counts `- TUI05:` lines and nine `Built: TUI05`; S13 depends on S01, which holds the stylesheet now |

## Model, cost, time

| # | Finding | What was done |
| --- | --- | --- |
| C1, C2 | Protect lists of S02b and S27 | Done, as S1 and S2; `shell` is a check of S11, S19, S27 and S28 |
| C3 | Pairs need a lock | Done. Two machine-wide places by `flock`: `heavy`, `heavy --alone`, and `verify` by itself |
| C4 | The partner's proof is lost | Done. SPEC section 5, "How a pair is built" |
| C5 | A second full verify in every review | Done. A line in each brief; always in S12, S18, S20, S23, S24, S27 |
| C6 | Fable review of S20, S23, S24 | **Not applied**: this track has no Fable, by the chain's order. The independent Opus review and the row in `autobuild/FABLE_OWED.md` stay (S23) |
| C7 | Pictures in the acceptance step | Done, as S13 |
| C8 | S27 reads too much | Done. SPEC 1 to 4 and the risks; a diff without tests, texts, generated files; two lines of each report |
| C9 | One full verify per pair | **Not applied**: one full verify per step stays, no run is dropped |
| C10 | Documents after acceptance | Done. S29 before S28. Its own full verify stays, as C9 |
| C11 | Merge S01 and S02 | Done. The seed and stylesheet lines are read by the review of S03, because the browser-time step now comes before them |
| C12 | K6 measured too late | Done. In S11 and S19 too |
| C13 | S22, S07 and S12 too big | Done. S22 and S22b; S07 (list, shared part) and S07b (board), the record page in S30; S12 (helper, list, prefetching; Opus) and S12b (board, chart, figure; Sonnet) |
| C14 | No target for the reviews of S12, S18, S20 | Done. A "Review" section in each |
| C15 | Reading lists and doubled checks | Done. Named files in S03, S04, S16; the `check:*` commands and the second `Verify:` search are gone |
| Order | S23 early | Done. Right after S03 and S04 |

## Found while revising

- `pg_ctlcluster` inside `tui05-iso.sh` would reach for the data folder of the machine's own cluster: SPEC and briefs forbid it, and `verify` leaves it out there.
- TUI09's plan let the block's `defaults` win over `copyFrom`, against ruling R2. Settled: TUI09's S03 has our order (SPEC section 3).
- TUI06's spec can be read now (`97c397975`): more meeting places than the first plan knew, all in SPEC section 3; `convertMoney` raises no block version.

## Change while the build runs (board order 112)

| # | Order | What was done |
| --- | --- | --- |
| N1 | At most 60 s of added browser time, not counting what S00 saves | S11 19, S25 10, S31 8, S19 15, S26 8, all from the one constant `BUDGET`. One journey per area that scans as it goes, all four files under `e2e/a11y/`, so that `test:a11y` runs them too; `e2e/a11y/builder-editors.spec.ts` is gone. What is scanned first if the room becomes 85 s: SPEC section 4. KU5b is now 580 s of 600, because the journeys and the suites of TUI09 and TUI02 count there. 11 states are scanned on every run. The others are scanned once with their pictures (`Scanned once:`), their names, roles and keys are proven in component tests (table in SPEC section 4). QU05.38, .66 and .95 say so. What earlier steps leave unused later ones may use |
| N2 | No projects or shards, `ci.yml` untouched | In SPEC section 4 and the five briefs |
| N4 | The condition editor exists once, at TUI02 (board order 119) | SPEC section 3 "Boundary with TUI02": who uses which editor, how `ExprEditor.tsx` meets, what the interface lacks (L1 to L3). S13 is new; S17 has no JSON panel; the formula tab is a wrapper of our own (S10), and role conditions get none, because the role editor is TUI02's. `previewApi` moved from S18 to S22, so that the AI help does not wait. Order: S30 and S31 (TUI09's commit), then S13, S16, S17, S18, S19, S26 (TUI02's commit), then S27, S29, S28 |
| N5 | `fc.assert` awaited or returned (order 118) | Part of `verified`, so of every gate; a line in every brief but S00, S01 and S03 |
| N6 | The formula editor goes to main early (order 131) | S01 keeps the 30 texts of the editor, the stylesheet and the seed; the new step S01b adds the other 267 and the namespace `views`. S04 and S06 follow S01 at once; S01b, S03 and the rest come after. S06 says what makes the cut whole, scans the editor once on a temporary page, and its review reads the whole cut. S08 got a `bundle:report`, because the editor is first opened there |
| N7 | `org-units` belongs to TUI02 | Both files out of S00, into its `protect`; least that must be won 260 - (60 + 59 + 60) = 81 s; `navigation` and `design-pickers` are in it for good |
| N8 | GitHub runs the browser suite on three machines (orders 132, 139) | Each spec file stands alone (five briefs, SPEC section 4). S28: `suites` in place of `--floor` and `seconds`: whole inside 2,400 s, or "not run whole locally" in the report and the row; the four journeys run again in its gate. The target of 2,300 s is gone |
| N3 | S30 adds the formula default in TUI09's `form/copy.ts` and joins nothing itself | SPEC section 3 and A3.1, S05, S30; checks for the test of the order and for the import in `live.tsx` |

`docs/DECISIONS.md`, line "- TUI05 plan: `views.core`, …": "because the browser suite has room for 100 s from this track" becomes "because the browser suite has room for 60 s from this track (board order 112)".
