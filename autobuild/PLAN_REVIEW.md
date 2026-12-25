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

# Round 2: after TADRS01a, 25 December 2026

Before: 36 steps, 15 free. After: 38 steps, 17 free. TADRS01a is untouched. What rests on TADS rests on its plan at `cd34e15db` alone: nothing of it is built, and TADRS04 compares.

## The plan of TADS (contract sections 12, 13, 15)

| Point | | What was done |
| --- | --- | --- |
| `spendEffect`, `effectOfChange`, `facts.effect` | Applied | 01d, 02a, 05a, 05b, 09, 16: one of four words in place of true, false, null; null strict; `neither` settled for each rule in the notes |
| a cap that lowers is never asked | Open | 02g, from the confirmed text (below) |
| `bare_binding`, `markWrapped`, `bareOf` | Applied | 05b (N4 held twice); our `isHeld` is gone |
| read-back asks the bare binding, no `build` | Applied | 05b (N5), 04 point 6; the refusal as a step of its own stays |
| `setAdsBindingForTests`, `setSendObserverForTests` | Applied | 05b (N6), 06b; our `setPlacesRuleForTests` is gone |
| `facts.foundPlaces`, `facts.places` | Applied | 05b: label by the id, a foreign country refuses, every standing ad group is judged; 01c, 07a, 07c: case and fault `group_abroad_ignored` |
| `capCounter`, `facts.cap`, `limitMinor` | Applied | 02g (cases, fault `cap_from_live_counter`), 06b, 06d, 07c, 04 |
| `objectIds` with 19 kinds | Applied | 01f, 01b, 02c, 03, 04, 06b |
| `changes/checks.ts` | Applied | 09, 14, 16, 17 own or read it in place of `claim.ts` |

## The 20 points of TADF2 (report of its S04b)

| Point | | What was done |
| --- | --- | --- |
| 1, 9, 11, 12 | There already | 01a: the look, `refusalOf`, `now`, an absent member is unknown |
| 2 | Applied in part | 01f, 02c: a speaker refuses what it cannot pass on. **Not taken: `limit` in `Heard`**, no run needs it |
| 3, 5, 14, 15 | Applied | 01f, as sentences of the contract; 06b |
| 4, 7 | Applied | 01f: `clientPages`, `isVideo`, in Meta's own form |
| 6 | Applied | 01f: `AccountFacts.spentMinor` |
| 8 | Applied | 01f, 02d: `retryAfterMs`, `field`; message, field and wait compared; 01e |
| 10 | Applied in part | 01a: `received`. An error for some results only is said by the value itself where a platform has one; Meta has none |
| 13 | Applied | 01f (sentence), 02c (`changed`), 06b (a cap is set, not added) |
| 16 | Nothing to do | Meta's own |
| 17 | There already | 02c hears what the wire builds now, too |
| 18 | Applied | 02d (`given`), 02f (an operation nobody probed is a finding) |
| 19 | Applied | 02f, a step of its own: every member, and every error |
| 20 | Applied | 02f says what it cannot see; 07b (`marker_not_compared`), 06b and 07b (two tenants in one world) |

## The review of TADRS01a

| Point | | What was done |
| --- | --- | --- |
| Bare names of extras at LinkedIn and Meta | Applied | 01f: `withContractNames`; 02b: `names` for folders, which Meta's and Microsoft's manager operations need as well |
| Members Meta's look and `say` have and ours lacked | Applied | 01f |
| Limits of the import rule | Left | named in the report; `TADRS05b`'s test over callers and the reviews read past a single file |

## Rules of the board

| Point | | What was done |
| --- | --- | --- |
| No `URL.canParse` | Applied | common file; no brief named it |
| The repository is public | Applied | common file; 14, 15, 16 write how a fault is used outside the repository, 17 reads it there and stops when a named file is missing; 18 |
| Known reds of `main` | Applied | common file; `packages/server/test/knowledge/profile.test.ts` is not on this branch yet; kept under that name |
| New form of `defineJob` | Checked | no brief adds a job |

## The chain session's answers

| Point | | What was done |
| --- | --- | --- |
| Not taken: `limit`, `capCounter` in the kit, Meta's point 10 in part | Agreed | nothing changes |
| `neither` as settled for each rule; `isUsPlace` beside `foundPlaces[id].country` | Agreed | nothing changes |
| How a change of an account's cap is judged | Open again: TADS changes its text | all of it moved into 02g, which waits; taken out of 01c, 01d, 02a, 05a, 07a; marked in 04, 05b, 06b, 06d, 07c, 09, 14, 16. Stands: `registerCapUnits`, filled by 05b |
| The live check of the units at Meta is a person's task | Applied | 18, a line for `docs/HUMAN_TODO.md` |
| The K1 gate can go red by chance in `lifecycle.test.ts` | Applied | common file |
| Steps that only add tests may lean on the next full run | Not used | every step keeps its own |
| Four more known reds; the two files of `9bd16328a` are in the branch (TADRS01f) | Applied | common file |
| No suite of a track in the core list of `tools/accept/suites.json` | Applied | common file, 19 (`Not in the acceptance run yet:`) |
