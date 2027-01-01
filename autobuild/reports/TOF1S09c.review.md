# TOF1S09c · Independent review

Done on 1 January 2027 by an agent that did not see the work, at high effort: the diff from `7546124d51`, the brief, design part 42, the server side for what it answers. Most points were proved with a component test of its own, which is gone again. A last review of this half is owed (`autobuild/FABLE_OWED.md`).

## First look, at `a075837c3e`

| | Finding | What was done |
|---|---|---|
| MUST 1 | Going on early ends the running offer at once, and nothing said so | Said in the section and in the question while an offer runs |
| MUST 2 | What is lost was one line, "Another feature of the plan", however much it was | `left-out.ts`: single features, whole areas by name, and how many more; the question points to it |
| MUST 3 | "You can buy a paid plan at any time" does not hold where the next offer's plan lets nobody choose a plan | Said only where it does; else "For a paid plan later, write to us." That choosing a plan oneself is lost is named. The button "Add payment" on a plan without a price: see "Open" |
| MUST 4 | After a refusal or a lost answer the keyboard fell to the page body when the status came a moment later | One place decides where it goes, whatever comes first; tests with a late status |
| MUST 5 | "3 people, 2 allowed" stayed in red after room was made | Said once, by the part that keeps the numbers |
| MUST 6 | The question before a removal left out that the person's public links end | As on the page of the members |
| SHOULD 7, 8 | The keyboard after a revoked invitation, and after success when a further offer follows | Repaired, with tests |
| SHOULD 9 | Other refusals outlived their state | Gone once the status moves |
| SHOULD 10 | A service that is away for a moment counted as a refusal | A lost answer now: everything is read anew |
| SHOULD 11 | The banner could stay for minutes | The shell is read again with each reading of the status while it lags behind |
| SHOULD 12 | Kinds of record the payer does not see were passed over | "of those you see" |
| SHOULD 13 | Losses understated where a read-only workspace has fewer features | What staff left out of the next offer is always named too |
| NOTE 14 to 19 | The configuration asked for without need; "Try again" without a sentence; Check access; the keyboard after Cancel; what follows an offer with days; `billing.*` on an endless offer | Repaired |
| NOTE 20 | The report's open places | Filled with the gate |

Found right: one press, one call, for the version that was read; another person in the same browser; every number is the server's; no offer beside a debt or a subscription; the rights are those of the page of the members; the shared keys; no offer is special in code.

## Open, not of this step

On a plan without a price "Add payment" is there and ends in "This plan cannot be paid for at the moment. Write to us." The start values of `pnpm seed:platform --start-values` hold such a plan. Nobody is left without a way, but the button promises more than it does: for the chain's session to decide (a plan for the free version that can be changed by the customer, or a page that knows of it).
