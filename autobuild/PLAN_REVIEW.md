# TADR: review of the plan

Round 1, 25 December 2026: three critics (A architecture, S step design, C models and cost). Each finding was checked against the code of this checkout before it was worked in; what rests on TADS, TADM or a binding was checked against their specs and briefs. Before: 34 steps, 14 free. After: 36 steps, 15 free. The choices between overlapping findings are the track session's.

## A: architecture

| Id | | What was done |
| --- | --- | --- |
| A1 | MUST | Applied, 05b: `mayRegister` false skips the entry and the process starts; a test with `APP_ENV=production` |
| A2 | MUST | Applied, 06b: `runWith` puts `withPlaces(entry)` in the place of what is registered; 13 runs `withPlaces(entry).nextStep`; a plan abroad through `runWith` sends nothing |
| A3 | MUST | Confirmed in `packages/ads-wire-microsoft/src/targeting.ts` (`rowsOf`). Applied, 05a: excluded places alone, in a step that is no create, are not judged |
| A4 | MUST | Applied, 04 point 5, 05a, 05b: the label is the platform's stored answer looked up by the id, else `''`, which refuses |
| A5 | MUST | Confirmed, `managed.test.ts` line 1133. Applied, 06a owns it for that expectation |
| A6 | MUST | Applied: 14 owns 4197 and `ads-capacity.test.ts`, K1 and K4 again when used; 17 also reads the attacks left `open` |
| A7 | MUST | Applied, 06b: row and `objectIds` from the journal or the procedure, never from the request; planted fault |
| A8 | SHOULD | Applied, 05b, in the precise form of the chain session (N5): the inner null is returned; a refusal keeps the step's key and way of reading back, and replaces only `build` |
| A9 | SHOULD | Settled otherwise: `asksForPlaces` takes the kernel's word as an argument and reads no amount or day, so the handed-over `fromMinor` is not needed. Null asks. The test in both directions is in 05a |
| A10 | SHOULD | Applied, 08a: simulated platform and its one speaker in the parent |
| A11 | SHOULD | Applied, 05b: `stepOrderProblems`, one function for all bindings |
| A12 | SHOULD | Applied, 09: watchdog, stop switch and `endPlan` through their real entry points |
| A13 | SHOULD | Applied, 03 and the case in 01e: status read after each create |

## S: step design

| Id | | What was done |
| --- | --- | --- |
| S1 | MUST | Confirmed in `emit()` and `nextAction()`. Applied: notes of `plan.json`, "how to stop between two steps", for the four places |
| S2 | MUST | Confirmed. Applied: 11a names `advertising`, `boundary`, `contract`; `tests` still refuses skipped tests |
| S3 | MUST | Confirmed in `whole.ts` and `world.ts`. Applied, 10 |
| S4 | MUST | Applied: 05b exports `registeredAdsPlatforms` and `moneyFactsHold` from `@erp/server` |
| S5 | MUST | Applied, 07a and 07b: a planted run keeps its histories in `.tmp/ads-bindings/` |
| S6 | MUST | Applied with C5: `start` takes names of long commands; `kpis` asks for exit 0 over the code that stands there; `wait` fails when the run died |
| S7 | SHOULD | Applied: the session corrects `NEEDS` in the pause; 04 ends DONE with `Missing behaviour:` |
| S8 | SHOULD | Confirmed by a planted text. Applied: `free` parses imports; the option in 01a is gone |
| S9 | SHOULD | Applied: in a review `scope` accepts the step's protected cases, never the script or the specs |
| S10 | SHOULD | Applied with C3: the phase comes from `state.json` |
| S11 | SHOULD | Applied: note on TADRS04b |
| S12 | SHOULD | Applied: 06c and 06d; 01c split into 01c and 01e |
| S13 | SHOULD | Applied: 10 checks the plan of the query and prints the time; KAD48 in 12b asserts the 20 ms, because its file exists only there |
| S14 | SHOULD | Applied: both `--plant all` in the gate of 08a |
| S15 | SHOULD | As A6 |

## C: models and cost

| Id | | What was done |
| --- | --- | --- |
| C1 | MUST | **Declined by the track session**: every step keeps its own full verify, run alone |
| C2 | MUST | **Declined** with C1. Its better comparison is used all the same: a mark of the code in place of a time |
| C3 | MUST | Applied for single steps: a reviewer who changed any code file runs it again, and the gate asks for the record |
| C4 | MUST | Applied: `apart` in the gates of 04, 05b, 07c, 09, 10, 11a, 12a, 12b, 14, 17 |
| C5 | MUST | As S6, in 07b, 07c, 08a, 08b, 09, 10, 11b, 12b, 14, 17, 19 |
| C6 | MUST | First half applied, 07a: a planted run ends at the first history that finds the fault; one not found plays all. **Second half not**: the KPI gates run as often as planned |
| C7 | MUST | As S13 |
| C8 | SHOULD | **Declined**: the two files are taken only when their time-outs are met, as the chain session said |
| C9 | SHOULD | Applied: `main` is merged directly before 19; the closing runs stay as well |
| C10 | SHOULD | Applied: 18 has its own full verify; not merged with 19 |
| C11 | SHOULD | Applied: the export stands in 06a |
| C12 | SHOULD | Applied: 08b on Opus at high |
| C13 | SHOULD | Applied: 15 reads 4196, 16 reads `run.mjs` |
| C14 | SHOULD | **Not possible in the plan**: `ladder` and `reviewer` take the top of `plan.models`, and `validate` refuses a review on a tier that is not in it. The note stays, as an order to the session |
| C15 | SHOULD | Applied: 04 greps the later briefs, 14 reads a diff |

## The nine conditions of the United States rule

N1 to N3, N7, N8 in 05a; N1 to N9 checked in 05b, with planted faults both ways; both reviews on Fable at high effort. None is left out. N4 is held by a test over all callers, because a refusal inside `registerAdsBinding` would be a change of TADS's file.
