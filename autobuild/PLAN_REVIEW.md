# Plan review, track TADI

22 December 2026. Three critics read the plan of 39 steps: A completeness and architecture (14 findings), B step design
(15), C model, effort and cost (15). The planning agent checked each against the spec and the code. None is refused; the
ones marked "in another way" reach the same end by another change. The plan has 40 steps now, 12 of them free.
`node autobuild/ab.mjs validate`: no errors, no warnings.

## Decisions of the track session

- `models` is haiku, sonnet, opus; `max_attempts` stays 4. The Fable reviews are orders in `autobuild/PLAN_NOTES.md`.
- Closing check of later changes (C3); TADIS08 on the Fable list (C7); C4, C5, C6, C8, C9, C10, C14, C15 as written.
- C11: 02a, 02b and 20 make no full run; the next full run covers them.
- C12, C13: independent steps in worktrees, one joined full run per batch; the batches stand in the notes.
- B14: TADIS06b keeps its place and is moved up with `replan` when pull requests 117 and 124 are in `main`.

## A. Completeness and architecture

- A1 applied. 10c calls `notePageAnswer` before `proofsOf`; 11b calls `lookForPage` on `auth` and `permission`, again after 60 minutes. The proof has the instant the request was sent.
- A2 applied in another way. `writeOrigin` counts with the row from 05a on (`origins/count.ts`), so `recordOrigin` has it for every source and no caller counts; 12a never had to lose a call. Hole 1 of the notes.
- A3 applied. 05b: every receipt not at its end; 12a: the finish checks its `record_id`; the parked case is a test. Hole 2.
- A4 applied. `rereadFromHold` in 10b, used by 08 and 09b; `endRead` has the guard of `storePage`. Hole 5.
- A5 applied in another way. `linkForm` stands in 08, not 09b, because the read-back needs it first; it links only within the scope and never a row that has an id. The marker row is written when the change waits. Hole 4.
- A6 applied. 03: `narrow`, `hold_since`; 10b: `to`, `deep`, `holdSince` in `takeRead`; 11a: the state is JSON and keeps both ends.
- A7 applied in another way. With all of it 11b was two steps: 11b is one read, the new 11c the job, discovery, subscribing, missed bells and the 24-hour rule.
- A8 applied. 07b does not call `bindByKeys`; one change of its own writes binding and role. Read in `by-keys.ts`: it opens its own `commitChange` and stores `bindings` alone.
- A9 applied (with B9). The loop of 11b never imports `storePage`; 10c states what `askLeads` answers.
- A10 applied. `not_taken` counts only from the previous `last_complete_at`; "only our own forms" with `signedFrom` null is in 10c and 11c.
- A11 applied in another way. A receipt that names a record never expires, and one with a `left_box` is not deleted by age. But `new` and `writing` without a record still expire after 60 days, by design section 7: else a tenant that switched off keeps strangers' data for ever. Hole 3.
- A12 applied. 09c seeds at once from the places in `accounts/` and at `advertising.started`, and adds the sentence to the notification; 15b lets waiting receipts go on at once.
- A13 applied, in 11c: order of the forms, stop when nothing is expected, a count of requests with 50 forms.
- A14 applied. 12b never asks `leadsOff`, the stop switch or `sealed_at`; a test with leads off for all.

## B. Step design

- B1 applied. 05a owns the exact list in `packages/i18n/test/i18n.test.ts`.
- B2 applied. 04b owns the list in `packages/api-contract/test/contract.test.ts` and runs that package's tests.
- B3 applied. 14a owns `alert-rules.test.ts`: two rows and the unit count.
- B4 applied. 15b: `src/audit.ts` in place of the wrong path, `procedures/index.ts`, `no-record-data.test.ts`.
- B5 applied. 15a owns docs/ARCHITECTURE.md for its row in section 10.
- B6 applied. The reader takes `attacks-added/` too; the gate of 16 counts 12 cases there.
- B7 applied. Two cases with two ids, 10a and 09a.
- B8 applied. `report` takes headings, blank lines and lists, and refuses a label followed by another label; the briefs name the format and the command.
- B9 applied, see A9.
- B10 applied. 02a names a kind of case for the seven steps; `attacks --complete` fails for a step that asks and has none.
- B11 applied. `scope <step>` compares the open work with that step's own "Owns" or its `Deviations:`.
- B12 applied. The rule for phones and joined names; `expect` keeps long values and control characters.
- B13 applied. At most 40 requests for each skipped place.
- B14 applied as decided: notes, order 5.
- B15 applied. The backtick is out of both commands, 00 and 20.

## C. Model, effort, cost

- C1 applied as decided: no `fable` in `models`, `max_attempts` 4 (the critic asked for 2), orders 1 and 2.
- C2 applied. Order 2, and the helper's check `fable <step>`.
- C3 applied. Order 3, `since-review`, TADIS19.
- C4 applied. The files are listed in 10c's brief; of TADS's files only this track's diff.
- C5 applied. Five files and the question in 15b.
- C6 applied. `4150`, `4151`, `4153` and the lines of `tenant-tables.ts` in 12b.
- C7 applied. 08's review is on the Fable list, limited to the diff in TADS's files and the form's own files.
- C8 applied. Every Review section says that it wins over the prompt and over rule 4 for reviewers.
- C9 applied. 17a, 17b, 18 and 10d: small size for builder and reviewer, full size in the gate only.
- C10 applied. 19 quotes; K1, K2, K4 and K6 run in its gate only; KAD18 again only after 10d, in 10d's gate (10d therefore depends on 17b now); after 14b none.
- C11 applied. `report --no-verify` for 02a, 02b, 20.
- C12 applied. Order 4; the briefs say what to do by the place the builder works in.
- C13 applied. The table of batches after TADS; with 11b split, the pair never built together is 11c and 12b.
- C14 applied. The reviewer of 11a writes a generator and a reference of its own first.
- C15 applied. 14b has no review and runs the tests of `reach/`; 00's reviewer reads its own diff and the seams.

## The helper, tried on a copy of the repository

`scope`, `free`, `report`, `attacks`, `fable`, `since-review` and `needs` were run on planted faults in a scratch clone:
each fault was found, and each right state passed.
