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

## Round 2 (24 December 2026, on `03f27a6fb`, the design with all twenty specs)

Two fresh reviewers side by side: A read the tracks of the sale (TSAL1, 2, 5, 8, 9, 10, 12, 13, 14, 16, 17), B those of agreements, customers and campaigns (TSAL3, 4, 6, 7, 11, 12, 15, 18, 19, 20). Verdict of both: **not ready to build, the structure can stay.** A: 9 MUST, 16 SHOULD, 7 NOTE. B: 10 MUST, 17 SHOULD, 8 NOTE. All were accepted.

| No. | Weight | Finding | Repair |
| --- | --- | --- | --- |
| A1 | MUST | A refused yes left half its writes | A savepoint; only the refusal and the notice stay (6.3) |
| A2 | MUST | The check got the units' prices, not the total | `decideSale` takes `amount`: the total of the accepted offer (6.2) |
| A3 | MUST | The undo could not give a sold unit back | The undo moves it itself with `onlyFrom` (6.7) |
| A4 | MUST | A sale with an advance could not be credited | Lines of the advance count with ours; `advance_on_invoice` for a part (6.7) |
| A5 | MUST | A price with tax that no net price in cents reaches could not be invoiced | The nearest total that can be reached (TSAL10) |
| A6 | MUST | A lost sale opened again was a dead end, or won by itself | Opening empties the answer and the prices (6.2) |
| A7 | MUST | A part-payment case stayed tied to a lost sale | Let go of when taken off or lost (TSAL9) |
| A8 | MUST | The steps of TSAL10 could not be built in their order | New order |
| A9 | MUST | An approved online order of a new buyer who needs a check could never go through | `customerFromBuyerInChange`, then the check, then the sale (6.3, A56-52-6) |
| A10 to A17 | SHOULD | Second receipt of a deposit, order of steps, price 0, handover while called off or out with a renter, end of a hold at sending, rows of a set, two cores for followers | 6.5, 6.7, 6.9, 5.1, A54-52-3 and the specs |
| A18 to A23 | SHOULD | Foundations of erasure not in `main`, origin of an order taken by a person, two owners of `others`, lock order, a check's outcome seen from traces, settings without a screen | A00-52-3, 6.3, 6.2, screen 2a and the specs |
| A24, A25, B27, B34 | SHOULD | Steps too large, closing steps on the wrong tier | Six more steps, 236 in all; closing steps build on opus |
| B1 | MUST | *Sign* was refused by the trigger of TSAL3 | The trigger lets `sign_wanted` change (TSAL4) |
| B2, B3 | MUST | An amendment replaced the version in force too early, or could never be signed | Only a signature replaces the signed version, found by its number (6.8) |
| B4 | MUST | A fully signed agreement could be cancelled as if it had never bound | `already_signed` also for a completed request (6.8) |
| B5 | MUST | `signedDocumentsOf` was built by nobody | TSAL11 (5.3) |
| B6 | MUST | The nightly work did not run without sales | `defineNightly`, each part for its own feature (6.11) |
| B7 | MUST | Nobody registered the proof that somebody is a customer | `sales.won`, by the later of TSAL8 and TSAL15 (6.10) |
| B8 | MUST | A reminder recorded its contact after the letter had left | In the change that claims it (TSAL17) |
| B9 | MUST | The stop page could not take the lock of a refusal | The lock is over the keyed hash (TSAL15) |
| B10 | MUST | A customer of the portal could see more after a merge | Said in the preview and confirmed (6.10) |
| B11 to B15 | SHOULD | Restore of a held file, end after the last signature, two letters at once, file of an open request swept away, code gone round by the tablet | TSAL11 |
| B16 to B20 | SHOULD | Receipt without a source, sale with an agreement deleted, calls parts 49 and 55 must make, stop without an event, losing a sale blocked | TSAL5, 8, 4; 6.8; A49-52-2, A55-52-2 |
| B21 to B26 | SHOULD | Calls and enquiries after a restore, answered call shown as missed, service reminder never counted, history parts without a builder, refusals of a merge not asked again, names of settings | 4, 6.10, A54-52-1, A54-52-2 and the specs |

Of the notes, all were taken over. Not checked by the reviewers: laws, licences, the rules of providers and marketplaces, the figures of the KPIs. Nothing was run.

## Round 3 (25 December 2026, on `d3b154189`): the one design review of the whole

A fresh reviewer judged the whole: does it give what the owner asked for, is the core right, do the invariants hold across tracks, is the cut right. Verdict: **not ready to build until findings 1 to 3 are repaired and the cut is decided; the structure can stay.** 3 MUST, 6 SHOULD, 2 NOTE.

| No. | Weight | Finding | Repair |
| --- | --- | --- | --- |
| 1 | MUST | An agreement could be signed for terms nobody accepted, or other terms than those accepted | Only from what was agreed; `terms_changed` at sending; the follower counts only an agreement with these terms (6.8, 4.4). Differently: a sale won by hand without an offer has terms too, its units with their prices |
| 2 | MUST | Who wrote "stop" was told so and still got the next campaign | It is a refusal at once (6.10) |
| 3 | MUST | The text of a purchase agreement showed a unit's cost to who may not see it | Every tag a value names is asked (6.8, A49-52-2, A55-52-2) |
| 4 | SHOULD | A draft invoice changed by hand went round the limit for discounts | A notice that stays until confirmed, a refusal where posting can check (before 6.6) |
| 5 | SHOULD | The customer never got what binds them | A letter after a yes and after the last signature (6.3, 6.8) |
| 6 | SHOULD | Sale and offer beside deal and quote, neither asked nor bridged | C52-7, section 22, a workflow as data of the template (TSAL8) |
| 7 | SHOULD | Three wishes without a place | A44-52-1; A56-52-11 with `askVisitInChange`; filling in PDF forms named in section 22 and in 52-6 |
| 8 | SHOULD | "Nothing at all any more" did not reach every letter | `refusedAll`, purposes registered, no letter without TSAL15 (6.10, A00-52-4) |
| 9 | SHOULD | Seven shared files made by "whoever is first"; TSAL2 a bottleneck; TSAL7 waits for units | TSAL0, the ground; TSAL2 without TFIN1; TSAL17 needs TSAL11; A48-52-5, decided on 25 December: TSAL7 starts early on TIP2S01; the order in section 15 |
| 10 | NOTE | What the owner should know about C52-1, 4 and 6; paid by a lender | Said in the questions; beside the setting (TSAL5) |
| 11 | NOTE | Every sale of two years after a restore; `expandMerged`; a unit sold twice by hand while the feature was off | 4.4; TSAL8. **`expandMerged` stays**: a list of invoices filtered by a customer must show the papers of the merged record too, and a panel on the customer would not do that |

Not checked by the reviewer: laws, licences, rules of providers, figures of the KPIs; TSAL7, 9, 12, 14, 16, 18, 19, 20 only by search. Nothing was run.

## Round 4 (25 December 2026, on `3e5dd5760`): the repairs of round 3 alone

A fresh reviewer read only what round 3 changed. Verdict: ten of the eleven repairs stand, finding 10 in part; **`agreedTermsOf` broke for a sale without units.** 1 MUST, 7 SHOULD, 1 NOTE with four small points. All repaired; nothing was built or run.

| No. | Weight | Finding | Repair |
| --- | --- | --- | --- |
| 1 | MUST | A sale won by hand without a unit had "agreed terms" over an empty list, and lines written down later never counted | Nothing is agreed until the lines are written down; that yes sets the terms, unless a paper is signed already (5.3, TSAL8, TSAL10) |
| 2 | SHOULD | A sale that was lost or called off could still get an agreement | `nothing_agreed`; the lines of a part called off are left out (TSAL3) |
| 3 | SHOULD | A follower had no place for a call that opens a change of its own | `after` (4.4, TSAL0) |
| 4 | SHOULD | `below_offer` could leave a draft nobody may post | Confirmed on the draft, up to that sum (6.5, TSAL10) |
| 5 | SHOULD | Letters people wait for would have stopped, and the exception could not be set | Differently: a setting of `contacts` lists these workflows; their definition does not change (TSAL15) |
| 6 | SHOULD | Calling off a sale whose unit went to somebody else could never end | A row of its own in the table (6.7, TSAL10) |
| 7 | SHOULD | TSAL2 named another source for the hash | `agreedTermsOf` everywhere |
| 8 | SHOULD | The owner was told of a number of years per country that nobody read | TSAL11 reads it |
| 9 | NOTE | Signature of `askVisitInChange`, name of a function, maker of a file, entry for the restore | Taken over |

## Round 5 (25 December 2026, on `57458c705..74646d6ad`): the repairs of round 4 alone

Asked for by the chain session. Verdict: not yet; five of the nine repairs hold. 2 MUST, 6 SHOULD, 1 NOTE. All repaired.

| No. | Weight | Finding | Repair |
| --- | --- | --- | --- |
| 1 | MUST | A return that was refused could end as `undone` without anybody's decision | The undo itself releases only a row that waited for a person before it; the follower never does (6.7, TSAL10) |
| 2 | MUST | A paper for a sale, or a unit, that was called off could still go out | `termsStand` asks `termsNow` and the units; a signed paper is judged by its hash alone (TSAL3, TSAL4) |
| 3 | SHOULD | Setting the terms anew: by the rights of the caller, without a lock, never again | `agreementHolds` for the system, the sale locked first, the follower sets them again (TSAL4, TSAL8) |
| 4, 5 | SHOULD | `after` was missing in `defineOther`, and its failing was not described | 4.4, TSAL0, TSAL5, TSAL9 |
| 6, 7 | SHOULD | A sum confirmed on the draft: told again after posting, not what the person saw, no currency | The input carries net and currency; four columns together; a hand-typed negative line is taken out (TSAL10) |
| 8 | SHOULD | Letters people wait for stopped before an admin had seen the list | No workflow asks until the list was saved once; `contacts.settings.workflows` (6.12, TSAL15) |
| 9 | NOTE | Closed schema of the country package, several legal entities, a test that could not be written | Taken over (TSAL11, TSAL10) |

The same reviewer then read these repairs: 1 MUST, 4 SHOULD, all repaired in the reviewer's words. The MUST: asking for units that are `sold` stopped every sale that is won by the signature; `reserved` is right while the sale is open. The others: subjects without the units called off, no write of terms that are the same, every way of `below_at` empties the confirmation, and letters to people who refused said openly to the admins. Locks, cancelling by both and an amendment being signed were looked at and found right. These last five repairs were read by nobody else.

## The adversarial reading D1 (25 December 2026)

A reader who did not see the writing read both designs and all 39 specs. Every finding on this part, its verdict and the places changed stand in `autobuild/reviews/chain-f/D1-answers.md`. The repairs have not been read by anybody else yet.
