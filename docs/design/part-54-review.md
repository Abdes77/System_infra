# Part 54: the independent reviews of the design

Each round: a fresh reviewer that did not see the writing attacks the design, the specs and the plan and changes nothing. Every MUST and SHOULD is repaired, or one line says why not. Section and step numbers are those after the repair.

## Round 1 (24 December 2026, on `bc3feecf5`)

Verdict: **not ready to build as written**. 14 MUST, 9 SHOULD, 3 NOTE. All 26 were accepted.

| No. | Weight | Finding | Repair |
| --- | --- | --- | --- |
| 1 | MUST | Editing a line locks the line and then, through the guard, the order; billing locks the order first: a deadlock nobody repeats | The record store locks the owner first: new member `owner` of the typed-table registry (design 4.3, TWRK1S02, A48-54-10) |
| 2 | MUST | Posting a credit note holds the units and then asks us, who lock the order | Nothing called from an invoice's change locks an order; it only asks for the follower `billing` (4.4, 6.3, A53-54-1) |
| 3 | MUST | Lines billed the ordinary way were never freed when the invoice was credited or deleted | `settle` works from the invoices as they are, in the follower and before every billing (6.3, TWRK2) |
| 4 | MUST | Giving back a part of a taken quantity was impossible: an issue leaves at today's average, and a reversed move keeps its source key | A return is a receipt of its own at the cost the part left with (D15, 6.6, TWRK4) |
| 5 | MUST | Part lines went to the invoice as services, and lost the product's account | `supply` on every line; the loss of the account is stated on the settings page until A16-54-2 (6.3, 6.6) |
| 6 | MUST | The right to put someone on an order was judged by the slot's maker, not by who changed it last | Slots are written by one procedure that asks the caller's rights on both orders (section 7, TWRK3S03) |
| 7 | MUST | A worker who sees an order only through the plan could not see its lines | A store for one order, made only after the caller's own store read it (section 7, TWRK1S11) |
| 8 | MUST | The eraser had no way past the guard and left old text in history, audit and search | A path of its own with its own setting; history and audit asked of T12I (4.5, A12-54-2) |
| 9 | MUST | Erased staff data came back with a restore | Kind `member` in `work_erasures`, done again in the restore (4.5, 4.6, TWRK3, TWRK8) |
| 10 | MUST | The guard stopped the platform's own recompute and reference rules on closed orders | It compares only what a person can write; references are `block` (4.3, TWRK1S08) |
| 11 | MUST | Rows of features that are off filled the sweep's 500 | Only followers that are on, oldest first (4.4, TWRK1S10) |
| 12 | MUST | The functions for part 57 asked again for rights a file's store does not have | TFIG3's form; one owner of `figures.people`; `month` added (5.3) |
| 13 | MUST | `done = wanted` could swallow a wish that came meanwhile | `done` is the value seen before the run (4.4) |
| 14 | MUST | Followers did not say for whom they act, nor undo half a refusal | A table for whom, and a savepoint (4.4, A50-54-3) |
| 15 | SHOULD | The guard's codes were not turned into readable answers | Added to `GUARD_CODES` (4.3, TWRK1S02) |
| 16 | SHOULD | The month was checked for the order's company only | Also for the holding's (6.7) |
| 17 | SHOULD | *Book it today* and an entry changed by hand had no exact rule | New amount = target less the other rows; *Leave it as it is* (6.7) |
| 18 | SHOULD | Steps said to be buildable before part 48 needed its system writes | TWRK1S02 brings them if TIP2S01 has not (section 15) |
| 19 | SHOULD | It was not said with whose rights a stock move is made | System store for stock types after our own checks (6.6) |
| 20 | SHOULD | A job for every saved record of every company | Only deleted records and posted documents; measured in KWRK10 (6.9) |
| 21 | SHOULD | K1 has no time left | A00-54-1, and TWRK1 measures |
| 22 | SHOULD | An order billed early never closed | A move to `done` asks for `billing` too (6.3) |
| 23 | SHOULD | Nothing carried approved hours onto the bill | `work.time.toLine` and the warning `hours_not_billed` (6.4) |
| 24 | NOTE | `unitsJobChange` is only on the board | Said so; TWRK5S02 looks first (section 5) |
| 25 | NOTE | The answer to an estimate must run from a link's change | A core with `tx` and an actor (TWRK2, TWRK7) |
| 26 | NOTE | Browser time per track is not measured | Each track's measuring step measures it; no figure is promised |

Looked at beside the findings, asked for by the chain session: what is caught up when a feature comes back after months, and what is not (table in 4.4); a restore while a feature is off (section 13, KWRK11); the list of replays in `guards.test.ts` (TWRK1S14).

Not looked at in this round, by the reviewer's own word: the mock-ups and the wording of the screens; parts 52 and 55 in their own designs; the scripts that measure; the code of T12I; the classes of part 46; every line of `docs/REQUIREMENTS.md` section 24; TWRK6 and TWRK9 in depth; an invoice credited in part and billed again through TFIN9; fractions; units on consignment on a customer's order.
