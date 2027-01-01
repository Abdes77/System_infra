# TUP1S03, review

One fault found and repaired. The step does what the brief says otherwise.

## Found

1. **Medium, wrong behaviour (repaired).** Showing or moving one thing could make another one vanish. When every column, field or tab that is left is marked as hidden (the user hid two of three columns, then the admin removed the third), the first one is drawn all the same. Its mark stayed in the layout. `show` of the other column then left that mark standing with an effect, so the drawn column went. `place` of the drawn column behind the hidden one swapped the two. A menu group that must stay did the same with the item it was opened by. A generator showed all four. Now a change that has an effect takes such a mark: in its own container for a list, anywhere in the menu for a group. Marks of what the company keeps, and ids that are gone, stay stored. Changed: `packages/config/src/personal/ops.ts`; new case `stay 16`; a `- TUP1S03: (review)` line in `docs/DECISIONS.md`.

My first form of the repair (only at `show` and `place`) broke "the same request twice" for `show` of something visible followed by `hide` of it. The generator found that, so `hide` settles the marks too, and `stay 16` holds the case.

## Asked by the brief

- Can a request hide what must stay in two steps, or by hiding what holds it? Not in the cases tried: every holder is in the set (`stay 2`, `stay 4`), and `keptGroups` refuses the last thing in a kept group (`stay 15`). In the generated menus everything kept was still drawn after each request that went through. My generator checked this for menus only; for pages it rests on the cases and on reading.
- Can two operations bring a list below its least number? No: each `hide` is judged on the result of the one before (`stay 13`, `stay 14`).
- Can a layout stored before the admin kept something still hide it (row 7)? Not once it is cut (`cut 4`, `cut 7`). `applyPersonalNav` and `applyPersonalPage` do not know `keep`, so TUP1S05 has to answer with the layout from `reconcileLayout`, never the stored one.

## Proof

Ran: `cases .. 'ops=12' 'repeat=5' 'issues=8' 'stay=14' 'cut=6'`: 49 cases passed; `pnpm test` of personal-apply, personal-ops and the blocks' personal-lists: 3 files, 94 tests passed; `verify.mjs --only typecheck`, `lint` and `check`, one after the other: each ok; `surface TUP1S03`: ok (run before this report was written). All on the repaired code. `pnpm verify` was not run, as the brief says.
Planted: 25 faults in the repaired code, each alone, with personal-ops and personal-apply run and the source restored (checksums compared); all 25 went red, in the table below.
Callers: `applyPersonalOps`, `reconcileLayout`, `placesBehindLater`, `mustStay` and `PERSONAL_ORDER_IDS` are exported from `packages/config/src/index.ts`, and outside `packages/config/src/personal/` only the test file calls them. `hiddenOf` and `lastingOf` are called by `shownOf` (apply.ts) and ops.ts; `laidOut` by apply.ts, ops.ts and stay.ts; `around` by apply.ts and ops.ts; `knownIds` and `isClosedList` by ops.ts; `keptGroups` by ops.ts, twice; `stayId` by ops.ts and stay.ts. Functions of the same names in other packages are their own.
Read: whole: ops.ts, stay.ts, apply.ts, places.ts, layout.ts, lists.ts, own.ts and limits.ts of `packages/config/src/personal/`, `packages/config/test/personal-ops.test.ts`, `packages/config/test/personal-support.ts`, `packages/blocks/src/blocks/form/model.ts` and `settings.ts`. In part: form/Component.tsx, form/copy.ts, `packages/records/src/model/values.ts`, `packages/server/src/personal/load.ts`, section 5 of `docs/design/part-47.md`, `autobuild/SPEC.md`.

| Fault | Cases that went red |
| --- | --- |
| the tab above a kept block not kept (brief) | stay 4 |
| `unknown_id` answered as `not_here` (brief) | issues 1, 8 |
| the check of the last column left out (brief) | repeat 5, issues 8, stay 13, 14 |
| a variable counts as a default (brief) | stay 11 |
| an edit fills in defaults (brief) | stay 7 |
| `placesBehindLater` blind to the container (brief): one set for all | repeat 2 |
| the same, only its reading or only its writing (two faults) | repeat 1 (each) |
| a cut at every change (brief) | ops 1, 2, stay 16, cut 1, 2 |
| `place` leaves hidden ids out of the order (brief) | ops 6, stay 16, cut 1, 7 |
| `place` drops the hidden marks | ops 6, stay 16, cut 1, 7 |
| an issue in the second operation after the first was kept (brief) | ops 8, issues 7, 8, stay 13, 14, 15, cut 7 |
| the mark of the last one kept at a change (the fault repaired) | stay 16 |
| the marks of a kept group not settled (the fault repaired) | stay 15, 16 |
| the marks of what the company keeps dropped at a change | stay 16 |
| an item a kept group was opened by judged as hidden | stay 15, 16 |
| a kept group may be emptied | stay 15, cut 7 |
| the cut leaves the marks of kept things; of a kept group's item | cut 4; stay 15, 16, cut 7 |
| an entry that says nothing stays | ops 2, repeat 5 |
| `hide` of a kept thing allowed | stay 1 to 11 |
| a tab with a feature does as the last one | hostile 5, stay 14, 16 |
| the menu groups above a kept item not kept | stay 2 |
| a company with a literal can go | stay 6 |
| `show` not told to the kept groups | stay 15 |

Two scripts outside the repository, not kept:

- Generated menus and pages with kept, own and gone ids, 1 to 6 operations, 1,400,000 requests on the repaired code, no fault. Checked: twice is equal or an issue; cutting twice is once; a single `show` or `place` takes nothing away, and a `hide` shows nothing; the answer is the same from the stored layout and from its cut; what is kept in a menu is drawn.
- 25,857 pairs of a field type and a literal, `mustStay` against the form's own `resolveDefaults`. Never does a field go that the form would leave empty. Only the other way round do 35 differ; the 12 I looked at are times with four digits of a second, which `docs/DECISIONS.md` names.

## Not repaired

- `place.max` has no case that shows it is there, as the builder says. I did not plant it.
- The whole run of TUP1S02 (commit d18d81612f) is green on GitHub in every job that ran (`deploy` and `migrate` are skipped there), so nothing red was left to this review. `autobuild/reports/TUP1S02.verify.md` was not there yet; the track session writes it.
- No file was copied from elsewhere, no frozen contract file and no protected path was changed. `autobuild/state.json` differs in the working tree by the orchestrator's own lines, not by mine.
