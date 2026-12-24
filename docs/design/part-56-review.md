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
