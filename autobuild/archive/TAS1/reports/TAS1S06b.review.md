# TAS1S06b: review

Three findings, one of them security. All are fixed.

1. **Medium (security, S13/H18): a press could run what the switch began without its card.** The check of `cardHash` was left out for every row that had been begun, because "what was begun was confirmed with its card". That is not true with `decided_by = 'switch'`: no person has seen that card. After a killed call, a press 40 seconds later without any hash ran the action with `confirmed`. Such a press now needs the hash of the card (`card_changed` otherwise, the row stays `running`). When the card cannot be shown any more the answer is `expired`, and the row ends as every refused repeat does: `confirmed` by its evidence, else `unknown` (a record or a workflow start: `failed`). The next call of the turn is as before. `packages/server/src/ai/actions.ts`, `confirmProposal`. Test: "H18: what the switch began was seen by nobody".
2. **Low: a false "being saved".** When a press found another card and another press had meanwhile ended the row as `failed` or `unknown`, the answer was `running`. It is `not_open` now; `running` only while it runs. Test: "H18: another card, and another press has ended it meanwhile".
3. **Low (test): `turn-end.test.ts`, "a save that is under way at the cancel"** said that the call that began the save finishes it, but it pressed without a hash on a row of the switch, which finding 1 refuses. It now uses the call it speaks of (`carryOut`: the lease and `begun: 'now'`). No assertion was changed.

`docs/ARCHITECTURE.md` and `docs/DECISIONS.md` (one line, `TAS1S06b (review)`) say the rule of finding 1.

Checked by reading, and found right:

- Each `repeat` kind, killed between every two statements (begin, run, commit, mark) and pressed again or gone on with. A `once` action has one first run; a second caller never reaches `runAction`. Opening again happens only after a stop that came before the handler.
- `failed` although something was saved: `markFailed`, `markUnknown` and `reopenProposal` look for the evidence under the row's lock, and a late first run still makes the row `confirmed`.
- Ways into `runAction` with `confirmed`: only `runProposed`. A row of the switch gets `permit` in its own call and in the next call of the turn.
- The evidence of the 12 `command` rows against the code that claims the ids. A booking, a cancelled booking or a message that was saved but whose last step was lost is finished by its sweep.
- The mode: asked after the evidence and before `running`; not asked for the old chat or for a dismiss. Input schema, error mapping, audit rows and events hold no value, name or field id.
- No second implementation of something the repository has, no stub, no copied file (no row for `THIRD_PARTY.md`).

Not changed, for TAS1S08: a proposal begun by the switch keeps `decidedBy: 'switch'` in its row and its audit row, also when a person's press finishes it.

Ran:

- `packages/server/test/assistant/action-confirm.test.ts`, all `turn-*` files beside it and `packages/server/test/ai`: 2093 of 2094 passed; the one that failed is finding 3. After its correction `action-confirm` and `turn-end` were run again: 160 passed. The other files were not run again: only that test and documents changed after them.
- On the final code: `node tools/verify.mjs --only typecheck` (ok in 55.4 s), `--only lint` (ok in 24.9 s), `--only check` (ok in 143.5 s).
- No full `pnpm verify` (order 1031); the open verify line of the builder's report is left as it is.

Changed frozen contract files: none, by the step or by this review.
