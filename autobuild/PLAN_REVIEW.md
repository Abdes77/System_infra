# Plan review, track TADP

Written by the planning agent on 22 December 2026. Three critics read the first plan (`d2a16d3e`, 33 steps, 12 free): A architecture, D step design,
C cost. The plan has 32 steps now, 12 free. `node autobuild/ab.mjs validate`: no errors, no warnings.

## A. Architecture

- A1 applied. `runningMinor` of `paceState` holds confirmed state only (TADP-types 2); cases in 02a, changes that fail in 05a's generator with a fourth planted fault, the case through the real record in 05b.
- A2 applied. An end day in flight counts like a start; cases in `pace-state.json` and `pace-verdict.json`, 05c's Done-when, the DECISIONS line in 02a.
- A3 applied. `proof KAD2-planted` in 05c, 15, 16a; 05c counts guard and pace refusals apart, the 50 % is the guard's.
- A4 applied. `overtaken` covers starts in three ways (types 2); cases in 02a, the claim in 05c, `endPlan` and `launchPlan` in 01.
- A5 applied. 06b: `rulesInUse` (platform side, own connection) and `rulesIn(tx, …)`; `rulesFor` is the two; 05c names `rulesIn`. Two functions and not one, because platform and tenant tables may lie in two databases.
- A6 applied, with D7. The key and `on` as three conditions in 06b; both switches in 05c's Done-when.
- A7 applied, in 05b (04b was merged into it).
- A8 applied, with D1: PLAN_NOTES, point 1.
- A9 applied. `pace-state.ts`, pure, inside 05a: its input is ours. 05b keeps a thin reader. 13b: 1,000 histories and all planted faults through the real pipeline; for that 05b adds `parts.ts`, a seam that throws outside `APP_ENV=test`, or no fault could be planted in the real claim.
- A10 applied. TADP-types 5 point 12, 09, a Monday case in 02b.
- A11 applied. `dailyMinor` null (types 3 and 5 point 15), a case in 02b, 07c never writes 0 for it.
- A12 applied. `loadPace` is the one reader; the order of connect, read and claim is a test of 05b.
- A13 applied. 13b.
- A14 applied, with D6. `tenant.ads_term_sums` in 03b, class `keep` (its rows belong to a cursor that is `keep`; `transient` is the restore's own table only); 11b empties it.

## D. Step design

- D1 applied: see A8. 13a, 01 and 14 are of kind `integrate`, so their gates print no next build. Found beside it: `replan` issues the next step at once unless the run is paused, so the notes say pause first.
- D2 applied. Every step after 02a protects the cases; `frozen` in all their checks, review phase included.
- D3 applied, with C8. Contract section 4, PLAN_NOTES point 6. The partial work is kept as `autobuild/failed/<id>.patch`, and the brief says to apply it.
- D4 applied. 02b: complete `Finding[]` for 08a, 09 and 11a, asserted; 07b alone compares parts.
- D5 applied, with C8. 08b may mend; `touched` finds files a Fable review has read and asks for the line. It holds for every step, not only 08b.
- D6, D7 applied: see A14, A6.
- D8 applied. `docs/HUMAN_TODO.md` in `PAPERS`.
- D9 applied. First word only, marks stripped, reason required, comments stripped in `free`; `reviewed --all` in 15 and 16a. Added: a third review does not accept the report file of an earlier one whose changes were taken out.
- D10 applied. `--complete` asks for a case per step, `--step` reads only the files the gate names, without comments.
- D11 applied. 02a, 02c, 02b; `total` in every budget case.
- D12 applied. 02a (types, reader, pace), 02c (rule sets, attacks). 05a waits for both, because it runs attack cases.
- D13 applied. `needs` in 01; `needs files` from 03a; `needs main` for the orchestrator before the merge.
- D14 applied. `scope` proves it; `isolation-jobs/advertising-tadp.ts` is made in 10b and added to in 14.

## C. Model, effort, cost

- C1 applied. Titles; PLAN_NOTES point 2. Added: a third review is a whole review, so it is on Fable.
- C2 applied: see D9.
- C3 applied. PLAN_NOTES point 5; 15's builder starts no agent.
- C4 applied. 04b is part of 05b, `fullDaily` stands first in its Fable review.
- C5 applied. 15 names the list; `touched --list` gives the changes after a Fable review.
- C6 applied. PLAN_NOTES point 3.
- C7 applied. 08b on sonnet, medium; the reason for 05a and 09 in their `why` and in PLAN_NOTES.
- C8 applied: see D3, D5.
- C9 applied. PLAN_NOTES point 4.
- C10 applied. 07a is part of 07b.
- C11 not applied, as decided: every step keeps its Opus review.
- C12 applied. K1 in 03a, 03b, 10b, 12b, 14, 16a; package suites only where the spec's outline names them (03, 10, 12); K1, K2, K4, K6 through `proof`.
- C13 applied in part. Tests and `attacks.json` are left out of the hash for our own measures, but **not for K1, K2, K4 and K6**: there the test files are the measure, and a weakened isolation test would else keep its old proof. KAD6a is out of 14.
- C14 applied. Cheap checks first. The order works: the gate starts after the report is finished, so the line `Verify:` is there; the builder's own list in "Done when" keeps `save` last.
- C15 applied. 01 gives files and line ranges per brief and reads declarations, not files; the contract stands once in 03a and 03b.

## Added after the critics

- The list for Q41.1320 (part 39, `HANDOVER.md`, commit `6ff2da947`) applied. 11c divides min(budget, ceiling) less `claimedMinor` of TADS's port, with its lock order and
  four tests; it is `[after TADS]` and stands before the measures, so that KAD6a sees it. The line `List:`, the subcommand `list` and the stop before 11c are gone; one stop
  is left, before 01. 01 checks `share-port.ts` and `shareMonths`.
