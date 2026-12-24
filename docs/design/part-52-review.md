# Part 52: the independent reviews of the design

Each round: a fresh reviewer that did not see the writing attacks the design and changes nothing. Every MUST and SHOULD is repaired, or one line says why not. Section numbers are those of `docs/design/part-52.md`.

## Round 1 (24 December 2026, on `234dc47ba`, the design without the specs)

Verdict: **do not cut specs from this text yet; the structure can stay.** 17 MUST, 23 SHOULD, 6 NOTE. All were accepted; where the repair differs from the one proposed, the line says so.

| No. | Weight | Finding | Repair |
| --- | --- | --- | --- |
| 1 | MUST | A use that was out had no end, so nothing could be booked behind a running rental | It reaches to its end or to now, whichever is later (4.1) |
| 2 | MUST | The buyer's own hold blocked the buyer's yes | Claims of the same sale replace each other; `sale_id` on the hold (4.1, A55-52-1) |
| 3 | MUST | Reserve, then a yes with other times was refused | The yes uses `changeHold` for what the sale holds (6.3); `other_times` in the list |
| 4 | MUST | A unique index on `sale_units` broke the lapse by reading | Differently: the index stands on `unit_bookings`, where lapsed rows are ended first; who ends a hold calls its owner (6.1) |
| 5 | MUST | The follower made a unit `sold` again after part 49 had given it back | Only `decideSale` makes a unit `sold` (4.4, 5.1, 6.2, 6.6) |
| 6 | MUST | The follower for links and the customer's answer blocked each other | Nobody holding a row of ours touches a link; `links` runs without a lock (4.4) |
| 7 | MUST | Combining drafts was refused | `owns` reads where our lines stand now, `moved` writes at once (A53-52-2) |
| 8 | MUST | An invoice with two sales was credited whole | Lines of this sale only; `saleOf` answers a list (5.3, 6.6, 6.7) |
| 9 | MUST | A draft could be posted after the sale was called off | Drafts are removed first; a posted one is reported (6.7) |
| 10 | MUST | `applyAdvances` does not run inside our change | The follower calls it (6.5, A53-52-3) |
| 11 | MUST | Handing over by the simple button went round the checks | The gate stands in `deliverSale`; what happens at an open check is written (6.2, 6.9) |
| 12 | MUST | The guard on signed files would have broken every restore | It refuses changes only; a replay hook writes the file's row back (4.3) |
| 13 | MUST | A link of part 50 cannot be a stop page without an end | A route of its own (6.10, 6.12) |
| 14 | MUST | `TSAL3` and `TSAL7` could not start without typed tables | Both need `TIP2` (15) |
| 15 | MUST | A sale between own companies lost the unit from stock | `receiveUnit` follows (6.2) |
| 16 | MUST | `openCase` would have made a second case | `linkCaseToSale` is asked (A49-52-1) |
| 17 | MUST | Parts 49 and 55 could not sign or cancel in their own change | Three functions and two events (5.3, `TSAL4`) |
| 18, 19 | SHOULD | A viewing refused the buyer; company and contact were two parties | Planned visits give way; the party is sale, company or contact (4.1) |
| 20 to 23 | SHOULD | The delivery day changed behind the hold; units locked one by one; a foreign key that locks; ignored refusals | 4.2, 6, 4.4, 6.2 |
| 24 to 28 | SHOULD | Lowest price seen too late; `files` was taken; no function to add a line; `into` on a customer's unit; the price only after credits | 6.1, 6.3, A50-52-1, 5.3, 5.1, 6.6, `lineTotalsWithTax` |
| 29, 30 | SHOULD | Who wakes the follower; undoing without units, in parts, or with the credit open | 6.5, 6.7 |
| 31 | SHOULD | Watchers had no table | `unit_watchers` |
| 32 | SHOULD | Merging changed the frozen format of a type | Differently: a named action and the ordinary deletion, so only the clause on filters changes (6.10, 20); A00-52-2 tells the other parts |
| 33 to 37 | SHOULD | Company of a hook; route for clicks; margin for sellers; what sellers see of a check; people not forgotten | 6.12, 6.10, A53-52-4, D23, 4.5 |
| 38 to 40 | SHOULD | No measure at 5,000 companies; `TSAL20` without `TUI01`; checks forgotten by a restore | KSAL11, 16, 17; 15; 4 |
| 41 to 46 | NOTE | Input of panels, place `deal`, quoted clause, set-off in the way, logo and joined facts, tasks, metering, rules of the code, keyed hash | 5.1, 5.4, 20, 6.7, 6.8, 16, 4.5 |

Not checked by the reviewer: any law, the licences of the PDF libraries, the inbox code for `TSAL18`, the mail provider's rules. Nothing was run; the races were found by reading.
