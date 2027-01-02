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

## Second look, at `2698c83f95`

The repairs of the first look hold, apart from these, two of them new with the repairs:

| | Finding | What was done |
|---|---|---|
| MUST 1 | On an offer without an end an area was named as missing although the company has it, when only a part of it is left out | Compared with what the company has; with a test |
| MUST 2 | After success the page could take the keyboard from somebody who works elsewhere on it | It moves only a keyboard that was lost; with a test |
| SHOULD 3 | An area was named for the loss of a small part of it | Named only when the feature it stands on is lost; the rest is counted |
| SHOULD 4 | "until you go on" left out that the workspace closes later | In other words |
| NOTE 5, 6, 8, 9 | The question changed while it was open; "You are now on" outlived its state; a slow reading was started over; a test that asked too little | Repaired |
| NOTE 7 | A click on empty space counts as a lost keyboard | Mostly repaired: this part forgets it once the keyboard goes elsewhere on purpose |

## The commit after it: a plan without a price

Chain E's session decided the point that was open here (1 January 2027): no button that can only fail, and a free version that leads to a paid plan. The start values are the first machine's. Here `billing.status` says `noPrice: true` to the billing user of a plan without a price, and `/billing` has the choice of plans, or whom to write to, in place of "Add payment". A short look at `0bd06248f8`: no MUST. The mark is never said of a plan that can be paid for, nor to anybody else; `toPay` is as it was; no failure reaches `billing.status`.

| | Finding | What was done |
|---|---|---|
| SHOULD 1 | "No price" cost two requests to the payment service at every reading | One, and the answer is kept for 30 seconds for the page alone; a sale always asks anew |
| SHOULD 2 | The form or the button that goes took the keyboard with it | On to the heading, with a test |
| NOTE 3, 4, 6, 7 | Words of the contract; two sentences that named a button or a purchase that is not there; tests for one state only | Repaired |
| NOTE 5 | With the choice of plans and no plan to choose, "Continue to payment" stays and says so when pressed | Left: as before this step |

In a browser, once, against the stand-in: a trial that ended, on to an offer without an end on a plan without a price, from there to a paid plan. Passed.

Run on `cb67e55495d3c094089bf759f327283ac43ad0e1`, every one exit 0: billing, offers, isolation, shell and signup of the server with `packages/api-contract` and `packages/i18n` (209 passed (209) files; 8019 passed (8019) tests); `apps/` (236 passed (236) files; 7556 passed (7556) tests); the five browser files of the step (16 passed); typecheck, lint and check. After it only reports and the hand-over changed.
