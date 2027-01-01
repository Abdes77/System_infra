# TUP1: the review of the plan

Three critics read the plan at 8d0e0440a6 (A architecture, B design of the steps, C cost and measures); the coordinating session ruled on what they found. One line for each finding.

## A · Architecture

- A1 MUST: applied. TUP1S02, S03, S06 and S09 use the numbers of design section 9; rows 2 and 5 have cases through the request path; the cases that stood under wrong numbers stay as `guard`.
- A2 MUST: applied in TUP1S06, by ruling 12: optional `sameAnswer` in rows/types.ts and matrix.test.ts, and a new seed after `changesOwner`; the reviewer checks that no row that was there is proved less.
- A3 MUST: applied in TUP1S05, by ruling 5: what counts is the sum over a user's rows of the larger of `layout` and `previous`; `limits` has cases for undo and for the critic's sequence.
- A4 MUST: applied, by ruling 4: `placesBehindLater` in packages/config/src/personal/ops.ts, refused by the input schema, left out by the generator; the critic's example is `repeat 1`.
- A5 MUST: applied in TUP1S03: a literal default counts only in a form that creates, for a type that takes one, with a value that fits.
- A6 MUST: applied in TUP1S05: the `forget` statement marks nobody; two cases.
- A7 SHOULD: applied in TUP1S07, by ruling 8, but "menu.ts needs no change" is not so: `standsIn` is filled only by items that are drawn, so a hidden item **inside a group** would still bring a locked module's entry back. Hence one named option, `laid`.
- A8 SHOULD: applied in TUP1S07: layouts, fields and pages each by their own key and `can`; one client case.
- A9 SHOULD: applied in TUP1S07: optional `rootOf` of `PageSource`; `openable` stays on `config`; three cases.
- A10 SHOULD: applied in TUP1S01, by ruling 7: `read` gives null whenever `viewId` is set, since the functions are not given the views. None of the 16 lists of templates/crm has one.
- A11 SHOULD: applied in TUP1S05: `dropLayouts` sends the same writing statements with and without an arrangement.
- A12 SHOULD: applied in TUP1S05, by ruling 6: `keep` is the whole set. A half sentence of docs/contracts/configuration.md §5.14 says otherwise and changes with a record line and the reviewer's eye.
- A13 SHOULD: applied in TUP1S09, by ruling 14: repaired for a member who changes something; what stays open is written down.
- A14 SHOULD: applied in TUP1S10, by ruling 15: the line `Screens owed:`. No new row in UI_DEFERRED.md, since autobuild/CHAIN_D.md point 5 allows none; the own home page stands in the row of "Arrange".
- A15 SHOULD: applied: a DECISIONS line in TUP1S08, and `client 8` of TUP1S07 draws page and drawer from a stored answer that `path 4` holds against the server.

## B · Design of the steps

- B1 MUST: solved another way, by ruling 2: the check starts nothing and waits for nothing; the session gets the proof before it calls the gate (autobuild/steps/TRACK_SESSION.md).
- B2 MUST: applied: `whole` stands right after `reviewed`, and no longer runs beside the gate's tests.
- B3 MUST: applied in every brief, by ruling 17.
- B4 MUST: applied in every brief, by ruling 3; the line of autobuild/SPEC.md is corrected; the DECISIONS line is TUP1S10's.
- B5 MUST: applied: titles `attack row <number of the design> <n>: ..`, and the check asks for these.
- B6 MUST: applied, with A11.
- B7 MUST: applied, by ruling 16: nothing is stashed or measured by hand; the helper builds both sides.
- B8 MUST: applied, with A7.
- B9 SHOULD: applied: the test files are under "Owns" of TUP1S03 and TUP1S04 and in the helper.
- B10 SHOULD: applied: card.test.ts is in Owns, checks and "Done when" of TUP1S06 and TUP1S06a.
- B11 SHOULD: applied: `own` 9, `undo` 6 and `reset` 5 are named one by one.
- B12 SHOULD: applied, by ruling 13: TUP1S06 and TUP1S06a. TUP1S05 stays one step.
- B13 SHOULD: applied: packages/server/src/procedures/personal/admin.ts; the second look throws, the transaction goes back.
- B14 SHOULD: applied, by ruling 18: the reviewer of TUP1S10 repairs; TUP1S07's `protect` has the paths, but for nav/menu.ts and nav/prefetch.ts.

## C · Cost and measures

- C1 MUST: applied in TUP1S08: `crmWorkspace('standard', extra)`, the same `extra` on the other side, a least size.
- C2 MUST: applied: the stronger setting, one step, twelve named cases counted by the gate.
- C3 MUST: applied: one page of 2,000 blocks, only leaves and entries hidden, at least 1,900 blocks in the result.
- C4 MUST: applied, by ruling 16: compared with 44b7b2e62c, after the merge with that `main`; in TUP1S07 and TUP1S10.
- C5 MUST: applied, with B3.
- C6 MUST: applied: K2 "unchanged, 100 %"; KUP3 is a KPI of the plan and measured at TUP1S10.
- C7 SHOULD: applied, by ruling 2: no run after TUP1S04.
- C8 SHOULD: applied, with B4.
- C9 SHOULD: applied, by ruling 2: the long runs stand outside the gate; no check has the limit of 10,800 s any more.
- C10 SHOULD: applied in part: `cost` 3 counts statements and calls, and TUP1S08 may repair. Not applied: "no call of `mustStay` without a layout", since `keep` is now the whole set for everybody (ruling 6); it is one call in an answer.
- C11 SHOULD: applied in TUP1S08: the largest side is made after `statementsOf`, only `config.resolved` is asked, the rounds stay 2,000. The brief lets the new three-sided call name its own `withinMs` (a time the tool waits, 300 s by default); no target and no limit of a check moves.
- C12 SHOULD: applied in TUP1S04: at least 2,000 cases and 1,000 pairs through `resolveConfig`, asserted; one `beforeAll` may have its own time.
- C13 SHOULD: applied in part: KUP1, KUP3 and KUP9 are recorded once at TUP1S10 and asked for by `readings`; the separate test run is gone. Not applied: dropping typecheck and lint there. The reviewer of that step may now repair code (ruling 18), and the check reads the documents.
- C14 SHOULD: not applied, by ruling 1: the outline of the spec decides, all steps on the stronger setting.
- C15 SHOULD: applied in TUP1S06 and TUP1S10.

## What stays

- `ab.mjs validate` warns that TUP1S06a protects two files that do not exist yet (procedures/personal/layout.ts, personal/layout-change.ts). It stays: TUP1S06 creates them.
- `ab.mjs validate` warns that milestone M1 has steps but no "integrate" step. It stays: the steps of M1 are one package of pure functions, TUP1S04 judges all of them together, and TUP1S08 goes the whole path.
- Whole runs, corrected by the track session after this review: one for each step on GitHub (order 1031), shared only by neighbours that change different files (order 159): TUP1S04 with TUP1S05, TUP1S06a with TUP1S07, TUP1S09 with TUP1S10. The proof stands in the last gate of the next step, so a fault that only the whole run shows is found while the next step is built. Lines above that name three groups are the earlier state.
