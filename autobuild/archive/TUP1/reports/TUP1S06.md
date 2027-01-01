STATUS: DONE

# TUP1S06: the procedures of the user: change, undo, reset

`personal.layout.change`, `.undo` and `.reset` are in the contract and on the server. No input names a user, and what a change leaves behind holds the user alone.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout.test.ts 'change=8' 'undo=6' 'reset=5' 'race=2' 'guard=4' 'attack row 1=2' 'attack row 2=1' 'attack row 4=2' 'attack row 5=3' 'attack row 7=2' 'attack row 13=1'`: exit 0, `tup1 cases: 38 cases of packages/server/test/personal/layout.test.ts passed; change=8, undo=6, reset=5, race=2, guard=4, attack row 1=2, attack row 2=1, attack row 4=2, attack row 5=3, attack row 7=2, attack row 13=1` (two more are `caller 1` and `caller 2`, below).
- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/matrix.test.ts 'matrix other tenant:=1' 'matrix colleague:=1' 'matrix support session:=2' 'matrix preview:=3' 'matrix part off:=4' 'matrix offFor:=2' 'matrix stop:=4' 'matrix coverage:=5'`: exit 0, `tup1 cases: 23 cases of packages/server/test/personal/matrix.test.ts passed`.
- `pnpm test packages/server/test/personal/audit-quiet.test.ts packages/server/test/personal/makers.test.ts packages/server/test/personal/layout-part.test.ts packages/api-contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts packages/server/test/assistant/rules.test.ts packages/server/test/assistant/card.test.ts packages/server/test/assistant/texts.test.ts packages/i18n/test/i18n.test.ts`: exit 0, `Test Files 24 passed (24)`, `Tests 1874 passed (1874)`.
- `node tools/verify.mjs --only typecheck`: exit 0, `verify: ok in 73.0 s`.
- `node tools/verify.mjs --only lint`: exit 0, `verify: ok in 19.7 s`.
- `node tools/verify.mjs --only check`: exit 0, `verify: ok in 126.8 s`. The first run was red (`no-crm-code`: the word "company" in the `about` text of `layout.reset`). I reworded that one string to "workspace's" and ran check again, with rules, card, texts and i18n tests (`Tests 90 passed (90)`). The other commands above ran before the rewording and were not repeated for it.
- `node autobuild/steps/tup1-checks.mjs surface TUP1S06` and `lines TUP1S06 'Rule 14:' 'Interfaces kept:' 'Attack rows:'`: run on this report right after it was written; the result is in the hand-over message.
- The type test of the operations (`PersonalOp`, both directions) is `personal ops: the shape is that of the configuration, in both directions` in packages/api-contract/test/personal-schema.test.ts; the typecheck holds it.

Rule 14: `loadOwn`, the store of TUP1S05 (`lockLayout`, `writeLayout`, `swapLayout`, `dropLayouts`), `mustStay` through `stayingIds`, `applyPersonalOps`, `reconcileLayout` and `placesBehindLater` are reused; nothing in this step is generic, so no package was searched, none was added and no file was copied.

Interfaces kept: the three procedures, their inputs and answers, the first line of each handler, the action, object, detail, event and feed row are as the brief names them; layouts.ts only gained `hasLayout` (the look before an undo); caller.ts, makers.ts and parts.ts are untouched.

Attack rows: 1: `attack row 1 1`, `attack row 1 2`; 2: `attack row 2 1`; 4: `attack row 4 1`, `attack row 4 2`; 5: `attack row 5 1`, `attack row 5 2`, `attack row 5 3`; 7: `attack row 7 1`, `attack row 7 2`; 13: `attack row 13 1`; 16: `matrix colleague` with the three rows of rows/TUP1.ts.

## Faults planted, each restored

I ran layout.test.ts, matrix.test.ts and personal-schema.test.ts against each.

| Fault | Red |
| --- | --- |
| `personalCaller` as the second line | `caller 1` |
| an id in an issue | nine cases, `change 6` among them |
| the target in the event | `guard 4` |
| an undo that commits its mark without a row | `undo 4` |
| the refusal of a repeated anchor taken out | `change 8` and a `personal ops` case |
| `effect: 'read'` on undo | `matrix coverage: every procedure of the group ..` |
| a `holds` that is always true | `caller 2` |
| a reset that deletes nothing | 19 cases, `matrix colleague` among them |
| a page that is not in the app taken for another one | six cases, `change 5`, `attack row 1 1` and `1 2` among them |
| an undo that does not cut to the app | `undo 6`, `attack row 4 2` |
| `mustStay` left out | `attack row 7 1`, `7 2` |
| an undo that does not look first | `undo 3` |

`holds` always true and the undo without a look stayed green at first; `caller 2` and an addition to `undo 3` were written for them. `caller 1` was written before planting, because nothing else could see that fault. The first fault of the brief, the base from the published configuration, was **not** planted literally: the fault on pages above stands near it, and `change 5`, `attack row 1 2` and `attack row 4 1` name pages and entries that only another role has.

Deviations:

- An input the schema refuses (51 operations, a repeated anchor, a text too long) is answered `BAD_REQUEST` (400), as for every procedure here, not `VALIDATION` as the brief says. In docs/DECISIONS.md.
- card.ts is untouched: the assistant's card has its own function, which names each entry, instead of ids in `IDS_SHOWN`. When an entry has no name for the caller, a block without a title for example, the card is hidden, so the assistant cannot save that change; the user can still make it themselves.
- The matrix asks a little more than the brief of a row with `sameAnswer`: its `control` must hold for a wrong id too, and it must be a change. Rows without the member run as before.
- A reset where nothing is arranged still writes its audit row and its event, so the log does not tell the difference.
- The valid `change` of the isolation suite is answered 422, because its page is one text on which nothing can be arranged.
- Two cases beyond the named ones (`caller 1`, `caller 2`), and three on the assistant's card in card.test.ts.
- As the brief says, `pnpm verify` was not run whole.

Also changed: packages/api-contract/test/personal-schema.test.ts: the type test that holds the operations equal to `PersonalOp`, and the cases on the limits of the input, belong beside the other cases of this schema.

Skipped: none; no live check belongs to this step.
