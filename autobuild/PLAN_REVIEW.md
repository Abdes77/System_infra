# Review of the plan of track TIMPSC

29 December 2026. Three critics read the first plan (ten steps): A architecture, S steps, V screens. Each finding was held against the code; none was wrong. "Decided" means decided by the session that ordered the plan. Where a line names a step, its brief has it; the spec was corrected with it.

## A: completeness and architecture

- **A1 MUST, applied.** "Do not import" for a table without a type: `checked` takes `column: null`, the table is settled and leaves the list to ask (S01, Q40.738); the page sends it (S06a, S06b).
- **A2 MUST, applied.** `settled` has `withType`. Checked in `savePlan`: one save stamps all its entries with one time, so nothing is stored anew. Known limit: when TIMPC's settling turns a new type into a real one, every column of that table is stamped anew and becomes `withType` (named in S01).
- **A3 MUST, applied.** Circles of references: `suggest` knows the plan's references and asks (S02); a shared new field and a circle are cases of `changes.ts` (S06a).
- **A4 MUST, applied.** The queue holds changes, never plans; test and reviewer's fault (S06b, Q40.730).
- **A5 MUST, applied.** Another try after `not_finished`: an item that is open already may be named again without a change (S01); "Try again" sends it (S07).
- **A6 MUST, applied.** Not every row read: no new source id, a reference is asked, an answered one is taken as said, `isWhole` in every answer; KIMP62 asks with an answered reference (S02).
- **A7 MUST, applied.** Joined and split columns: shown, two cases of `changes.ts` (S06a, S06b).
- **A8 MUST, applied.** A table of a new type: target without fields in `suggest` (S02), "new: <name>" on the page (S06b).
- **A9 SHOULD, applied, decided.** `newFieldKey` is exported from `@erp/intake` in S02 and used by the page.
- **A10 SHOULD, applied.** Tables without a type are counted from `tables` (S06a, S07).
- **A11 SHOULD, applied, decided.** One member with V2: `locked` with three values (S04, section 3).
- **A12 SHOULD, applied, decided.** With V3: `runKinds`, `run`, `runs.get` for an older run (S04, section 3).
- **A13 SHOULD, applied.** The cases of Q40.720 and Q40.742 stand by name in S04.
- **A14 SHOULD, applied.** `type: true` when the new plan has no object for the table; the test runs a turn (S01).

## S: steps and gate

- **S1 MUST, applied.** The gate counts only open steps of the same shared run. Tried in a throw-away clone: after a review commit on `store.ts`, S02 may change it.
- **S2 MUST, applied, decided.** S02 has its own full run. Tried: a red run of S02 is repaired by S02 and closed by the next one.
- **S3 MUST, applied.** `codes.ts` and its test are S02's too, and run in its first check; the words built from templates are named (S01); KIMP61 covers every list.
- **S4 MUST, applied, decided.** `wait` is the first check of each step with a full run (3 hours; S10 6 hours) and ends well when only the record is there. S09 has no run and no `wait`.
- **S5 MUST, applied, decided.** Navigation: only 150 ms is judged, the difference is said. First load: under 350 kB and at most 0.3 kB above the base. A second reading needs the line `K6 again:` with its reason.
- **S6 SHOULD, applied, decided.** The attack cases mount as soon as the contract has the procedure; the switch goes in S02; `cases` is a check of S02 and S10 and looks in `.env.example` too.
- **S7 SHOULD, applied.** The command of KIMP62 is right now; what can be counted is in the fast test; S10 says that nobody runs the time afterwards.
- **S8 SHOULD, applied.** `chunks` compares the first load in every step that builds the page.
- **S9 SHOULD, applied, decided.** Nothing runs beside anything.
- **S10 SHOULD, applied, decided.** S06 is S06a and S06b; eleven steps, also in `tracks/part-40.json`.
- **S11 SHOULD, applied.** The gate's `room` runs and compares the two old specs and the walk; the walk stops itself after 25 s.
- **S12 SHOULD, applied.** The server's rule for the AI's tick stands in S07, with the test of a cancelled collect.
- **S13 SHOULD, applied.** KIMP60 counts by itself what it has to ask.

## V: model, cost, screens

- **V1 MUST, replaced, decided.** S02 and S03 share no run any more (S2). Its idea holds for S09 and S10: the holder may repair the other's files.
- **V2 MUST, applied, decided.** See A11.
- **V3 MUST, applied, decided.** See A12; the walk's helper for TIMPSB is made in S08.
- **V4 MUST, applied.** The drawer is the one exception to saving at once (Q40.728, S07, section 9).
- **V5 MUST, applied.** Saves go between two turns of the AI; "Saving…"; leaving asks; "Go on" waits (S06b, S07).
- **V6 MUST, applied, decided.** List of tables, then columns; `&table=<n>`; three counts as buttons; one searchable choice; cards on a phone; focus (S06b, S07).
- **V7 MUST, applied.** One `useActiveRun` in the frame (S04); the rules start by themselves only without a proposal since the newest collect (S06b).
- **V8 MUST, applied.** Closing asks and is final; the open ones are looked for through all pages (S04). Checked: a closed import can be renamed.
- **V9 SHOULD, applied.** `LeaveGuard` moves to `parts/`; scheduling keeps its tests; uploads belong to the frame (S05).
- **V10 SHOULD, applied.** The sentence on changed options is right now, with its two tests (S04, S07).
- **V11 SHOULD, applied in part, decided.** "Beside" is gone. The order stays S01, S02, S03: with a run of its own S02 need not come after S03.
- **V12 SHOULD, applied, decided.** S09 and S10 share one full run, held by S10 on the final tree. S10 repairs S09's files itself, for a finished step cannot be given back.
- **V13 SHOULD, applied.** Pictures from S04 on, looked at by builder and reviewer; S08 compares and may correct the whole page.
- **V14 SHOULD, applied.** Word list in `_common.md`; the AI's mark is `Badge` `signal` with a word.
- **V15 SHOULD, applied.** S04 at high; `FileDrop` without `maxFiles`.
