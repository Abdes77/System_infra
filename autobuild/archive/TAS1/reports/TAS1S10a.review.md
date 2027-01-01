# TAS1S10a review: killed and repeated (KAS7)

Problems were found and repaired: one in the product, made by this step, and four in the measure. After the repairs KAS7 still reads 0 lost, 0 double.

## Found and changed

1. **MUST, product: a point changed behaviour.** `atPoint('read')` stood in `answerCall` (`turns/tools.ts`) between `settled`, which counts what is kept so far, and the lines that keep the answer. An `await` there lets the reads of one model step pass each other. The new test read eight at once and none was refused, where two must be (at most six parts). The bounds on bytes and on records behind an answer are counted in the same place. The point now stands before the count, and before the check that the run has ended. Test: `turn-tools.test.ts`, "keep to six also when all of them are read in the same moment" (red before, green now).
2. **SHOULD, product: the same kind of gap at `proposed`.** The point stood between the stored proposal and the lines that take the stored entries out of memory (`turns/proposals.ts`), so a call beside it could see them half done. It now stands after them. By reading only; it has no test of its own.
3. **MUST, measure: a clean-up that ends nothing was not seen.** With `endTurn` taken out of the job the run said 0 lost, 0 double: the user then sent the message again, and that ends the turn too. What the clean-up or a second cancel had to end is now read from the database before the user comes back. Test: `kas7-run.test.ts`, "with a clean-up that ends nothing, every turn it was to end is lost".
4. **MUST, measure: point 12 was not in the middle of a batch.** Each turn was aged before the next message was sent, and that message ended it, so one turn was left for the job. The three are now aged together after the last one, and the run is no reading when fewer than three are open as the job starts.
5. **SHOULD, measure: a save after a cancel could not be seen.** The turns cancelled at points 1 to 4 asked a question and could never save. They now order a change that must not be saved. Test: "with a cancel that is not written, the save after it is one too many".
6. **SHOULD, measure: hits that may be hollow, and a late read.**
   - A cancel, a press or a take-over beside a paused process that is refused, or that does not cancel, now makes the run no reading.
   - The state of the turns is read before the cards are asked for, because asking sends the message again.
   - The sweep at the end only runs the clean-up for turns whose job is in the outbox.

`docs/ARCHITECTURE.md` says where a point may stand; `docs/DECISIONS.md` has one line more.

## The changed count (`running`)

It is right and hides no fault. A row stays `running` when a press dies between the save and the mark, and `showParts` (`ai/shown.ts`) is written for that: it finds the version by its command id, shows `confirmed`, and leaves the row for the next confirm. The user is told the truth, and the brief names only `failed`, which stays lost whatever the card says. Only `confirmed` on a card made afresh counts as told.

One limit stays: a card that wrongly said `running` would be pressed again by the driver, which marks the row, so KAS7 would not report it. Nothing is lost or double then, but it is no test of the card.

## Also checked, no change needed

- Kill and pause fall at the point: the child signals itself inside the listener and blocks there; the driver waits until the system says a paused one is stopped.
- Saves are counted from `tenant.record_versions` against the plan, by turn and value and by command id; a save nobody ordered is a double. With a new command id at each press the script reported lost and double saves (tried, not kept).
- Production cannot reach the hook: the setter throws unless `APP_ENV` is `test`, and no file of the product names it.
- The other points stand where the code waited already. No protected path and no frozen contract file was changed. No duplicate of something that exists; nothing copied.

## Run on the final code

- `pnpm kpi:assistant --only KAS7 --gate`, once: exit 0 in 361 s. 0 lost, 0 double; 200 turns, 60 of 60 saves (28 unasked), 182 kills, 26 pauses, 26 cancels; every cell hit, with the same numbers as the builder's table. It added a second row to `docs/KPI_LOG.md`.
- KAS7 tests, `kill-points`, and the turn, yes and action tests of the assistant: 22 files, 914 of 914 passed.
- `node tools/verify.mjs --only lint`, `--only typecheck`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify` (GitHub's run, order 1031); the verify line of the builder's report is left open.
- No process of mine is running and no database `erp_assistant_kpi*` is left.
