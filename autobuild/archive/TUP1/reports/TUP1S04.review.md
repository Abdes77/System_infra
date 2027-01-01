# Review of TUP1S04

No mistake was found in `packages/config/src/personal/`; its sources are unchanged. Five gaps were found in the proofs, by faults that stayed green, and each is closed. No protected path and no frozen contract file was touched.

## Found and repaired

1. **Medium. The place of a new thing was judged only with nothing hidden.** `follows 1` read the places from a drawing without hidden marks. A fault that let a hidden item or block lose its place, so that what is new behind it moved elsewhere on screen, stayed green in both proofs. `follows 1` now also holds what is really drawn to that order, for every container.
2. **Medium. The limit of 500 hidden marks was never reached.** `heavy` filled `order` and `hidden` together. That passes half of the bytes, so the ids that are gone were cut and nothing was full any more. It now fills one or the other, and 5 % of the layers are heavy (was 3 %). A limit of 501 is red. New count `too many marks`: 82, at least 50 asserted.
3. **Medium. The room of a hidden own field was not judged.** `never wider 6` passed over an own field that was placed while hidden. It now shows it, and demands that it is drawn and that nothing drawn before went for it. New count `a hidden own field placed`: 196, at least 50 asserted.
4. **Low. The limit of bytes could be 40 too high.** `filledUp` now fills a layout until not one more mark fits, and in part of the cases asks for one more. An exact case (65,536 bytes pass, 65,537 do not) is in `issues 7`. The count `too many bytes` is 36, and its floor went from 5 to 20.
5. **Low. The fixed case `cut 1` could not tell "goes along with its neighbour" from "goes to the end".** In its only example the two are the same. A second example tells them apart.

Changed: `personal-follows.test.ts`, `personal-never-widens.test.ts`, `personal-gen.ts`, `personal-ops.test.ts`, all in `packages/config/test/`. The never wider column in the builder's report describes the generator before this review; its other counts moved by a few per cent at most, except `too many ids` (170 to 101).

## Evidence

Ran: `cases` never wider=6 passed (6 cases) and follows=5 passed (5 cases); the four fixed files 103 passed; `node tools/verify.mjs --only typecheck`, `lint` and `check` ok; `surface TUP1S04` ok (before this file was written); `lines TUP1S04` with the four labels ok; `whole TUP1S03 TUP1S04` green (GitHub, d1ccbdb368), so nothing of TUP1S03 was left to repair. Other seeds on the changed proofs: never wider 0x5201 to 0x5204, follows 0x6301 to 0x6303, all green with every count reached. `pnpm verify` was not run, as the brief says.

Planted: each fault alone, in a copy of `packages/config` outside the repository, so the working tree never held one. Faults of the brief, on the final tests: own field of the other type in `columns` (never wider 5, follows 5); new thing put last, without a predecessor or with one (follows 1); emptied section that upsets the order of the next (follows 1, 3, 5, never wider 6); last tab left out (never wider 2, 4), and a tab with a feature taken for the last one (never wider 4); hidden mark lost when the cut drops or renames its container (follows 2, 5, never wider 6); largest number one too high, 31 columns or 61 fields (never wider 2, 6), one too low, 29 or 59 (follows 4), 501 ids in `order` or in `hidden` (never wider 6). My own that were green before and are red now: a hidden item or block loses its place when drawn (follows 1), 501 marks, 40 bytes too many, room of a hidden own field (all never wider 6). About 40 more of my own, run before the last changes to the tests: all red in the proofs but those in the next list.

Held by a fixed case only, not by a generated one:

- The mark of what is drawn as the last one is not settled: `stay 15`, `stay 16`.
- `hide` of an own thing does nothing: `ops 10`.
- Which one stays when all are hidden: `hostile 4`, `sections 4`.
- The order of own things without a place: `own 1`, `own 6`.
- A `list` with a saved view taken as one to arrange: `lists 7`.
- An id that is gone goes to the end of the order: `cut 1`, since this review.
- The limit of bytes too high by exactly one: `issues 7`, since this review.

No rule of KUP1 or KUP9 speaks of the first six, so no generated rule was added for them.

Callers: no exported function of `packages/config/src` changed in this step or this review. `applyPersonalNav`, `applyPersonalPage`, `applyPersonalOps`, `reconcileLayout`, `mustStay` and `placesBehindLater` have no caller yet outside `packages/config` (grep over `packages` and `apps`). The changed `filledUp` and `heavy` are called by `personal-never-widens.test.ts` alone. The helpers the step added to `personal-support.ts` are used by the two proofs and `personal-gen.ts`; what was exported there before is unchanged.

Read: whole: `personal-gen.ts`, `personal-support.ts`, `personal-never-widens.test.ts`, `personal-follows.test.ts`, and `apply.ts`, `places.ts`, `lists.ts`, `ops.ts`, `stay.ts`, `layout.ts`, `limits.ts` of `packages/config/src/personal/`; the brief and the builder's report. In part: `personal-ops.test.ts`, sections 5 and 12 of `docs/design/part-47.md`, Q47.101 to Q47.111 of `autobuild/SPEC.md`.

## The three questions of the brief

- **Could the generator never make the case?** Yes, for the 500 marks (2), and hardly for the bytes (4). Both are repaired, and their counts are asserted.
- **Does the oracle call the judged code?** `readBase`, `ownIn`, `neededIn` and `mustShow` do not. The proofs call `mustStay` only to hand `keep` to the judged functions, and compare with `mustShow`, which reads it independently.
- **Is a condition so wide that it is always true?** Not found. The widest is in `follows 4`: an own field may be missing when any section of its block is full. Two faults planted there (room shared between sections; none for unplaced fields once a section is full) went red.
