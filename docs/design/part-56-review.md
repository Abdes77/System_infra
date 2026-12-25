# Part 56: the independent reviews of the design

Each round: reviewers that did not see the writing attack the design, the specs and the tracks, and change nothing. Every MUST and SHOULD is repaired, or one line says why not.

## Round 1: the showroom half (24 December 2026, state `4b4747900`)

Read: design without 2.4, specs of TSHO1 to TSHO5 and TSHO8 to TSHO13. Verdict: can be built and the joins mostly hold, but TSHO5 not before findings 1 to 4. 4 MUST, 10 SHOULD, 5 NOTE.

| No. | Finding | Repair |
| --- | --- | --- |
| 1 MUST | An order without payment closed every channel at once; one address could take unit after unit off the market | One open order per address, guarded by the database; without payment no channel closes before the yes (D17, Q56.505, Q56.508) |
| 2 MUST | A deposit was always booked as money held, so tax due at receipt was missing | The kind follows part 53's table: `advance` with its tax, else `security` (D18, Q56.513, Q56.526); the day of the tax is a question to the tax adviser (12.TSHO-3) |
| 3 MUST | "A job goes on" after a kill while paying back: the function of TWS9 asks for the member and cannot be called by a job | `refundInChange`: the held advance, the refund's row and the order's event are one change (Q56.514) |
| 4 MUST | Four ways a refund ends reached the order by no event; it would have stood at "on its way back" for ever | The check reads the refund's rows; two more events (Q56.510, Q56.516) |
| 5 | No way to record money given back outside the provider | `onlineOrders.paidBackOtherwise` |
| 6 | One order per address had no guard against two presses at once | A unique partial index |
| 7 | The company's own page went on saying "for sale" under a claim that changes no state | `registerShowroomClaims` (TSHO1), filled by TSHO5 |
| 8 | An open customer check would leave the money booked and the sale not won | Agreed with part 52: the whole change is refused (`check_open`) |
| 9 | Paying back asked only for the order's right, not for the right to pay | `decide` and `pay` |
| 10 | The invoice was missing in the order of locks | Added |
| 11 | "Stock and forms embedded" (19.07) had become stock only | The enquiry form and *Offer us yours* work inside the frame (D11, TSHO9, TSHO3) |
| 12 | A booking stood with an unproven address; a stranger could fill a workshop's days | Held for 30 minutes until the address is confirmed (D15, TSHO11) |
| 13 | The one-way refund would have imported the provider into the website | The row helpers get a file without the provider |
| 14 | Four restore kinds differed between design and specs | Design section 3 takes the specs' kinds |
| 15 to 19 | Names and words: a fifth reason of `holdUnit`, `claimCommand`, 3 days against 15, a file of TWS1 that is not there yet, part 54's old words | Corrected; the last is A56-54-2 |

Not checked by it: nothing was run; parts 48, 49 and 52 to 55 have no code in `main`, so their joins were compared design against design; TSHO3's way of estimating; the law.

**State of this round:** the repairs of the specs were made by their writers. The designer then searched the specs for the names each repair brings and read the clauses of TSHO5 named above; no fresh reviewer has read them yet. While repairing, the writers reported two more holes: an advance can be used only after its own bill is posted, which part 52's draft may miss (A56-52-10, agreed with part 52), and a refund made by hand at the provider could have been paid twice (Q56.514 looks at the provider first).

## Round 1: the market half (24 December 2026, state `4b4747900`)

Read: design 2.4, 3, 4.6 to 4.9, 5, 6, specs of TSHO6, TSHO7, TSHO14 to TSHO18, the track file; four claims tried on PostgreSQL 16. Verdict: the core holds, but it is not ready to be cut into tracks. 11 MUST, 17 SHOULD, 6 NOTE.

**State of this round:** all findings are accepted and their writers report the repairs in the specs as made; no fresh reviewer had read them when this was written. Three were repaired in another way than proposed: 9 (news rows are written without a number and numbered last), 20 (part 52 refuses the whole change), 31 (a site-wide count only marked enquiries as suspect; the limits are now per listing and per company).

| No. | Finding | What was decided |
| --- | --- | --- |
| 1 MUST | "Same unit" told a company that another one has that unit | First: the same words for every such reason. Then further, because being held at all still tells it: the listing goes live and only staff get a report (D42) |
| 2 MUST | A fixed id of the membership stood beside hidden names and in auctions | No `ref` without the name beside it (D27) |
| 3 MUST | A unit on consignment could be sold below its owner's lowest price at a fixed price | Asked at publishing and accepting (D34) |
| 4 MUST | Offers to private persons went round the buying limit, and the limit came with a track nobody waited for | The gate is asked there too; TSHO15 is needed before any plan (D41) |
| 5 MUST | One person could bind the company and approve it alone | Another person releases, unless part 49's setting allows it (D34) |
| 6 MUST | `openSaleInChange` was quoted without its total and way of entering prices | To be written out for the three kinds of tax (TSHO15) |
| 7 MUST | A winner could step out after the end: during a stop, by closing the account, by terms that ran out | Auctions that are over are finished first in every case (D35) |
| 8 MUST | Off and on again within minutes could publish something from before, or turn the market off again | Off closes open moves; on waits for off to be finished (D31) |
| 9 MUST | News heads were locked in different orders: a deadlock, shown on a database | News are collected and written last, in one order (TSHO7) |
| 10 MUST | The check `market-door` refused what later tracks must build | Two closed lists, for visitors and for platform tasks (TSHO7) |
| 11 MUST | News could not carry the ids of later tracks without breaking old servers | One column `refs` from the start (TSHO7) |
| 12 to 28 SHOULD | Books filled from an unchecked number; contact details to a company stopped meanwhile; a day without holds after a restore; no limit on low sale prices; a stop set twice; a hidden second key; a lost key against a running auction; a class of another industry; an open customer check (20, settled with part 52); amounts in different currencies; two tracks replacing the same functions; no notice of new terms; disputed deals missing in the yearly figures; missing moves in a state table; acceptance without the suite `market`; files left behind; the own name in a text with a hidden name | As the reviewer proposed |
| 29 to 34 NOTE | Bids that scare and then vanish; portions; a limit for enquiries per listing; words | As the reviewer proposed |

Not checked by it: law and tax; whether the time targets can be reached; part 53's own page.
