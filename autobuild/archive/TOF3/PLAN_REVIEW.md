# TOF3: review of the plan

**The independent review of the plan is `autobuild/specs/TOF3/REVIEW.md` (31 December 2026); its corrections are in the briefs. The check of the briefs against the merged code is still owed.** What stands here is the author's own reading of the plan as a critic, once, against `docs/design/part-42.md` (the text of `claude/final-build-tof2-f`), its review, and the code of the three branches. Before S01 starts, an agent that did not write the plan reads it against the merged code (Opus, high; Fable, high for S03, S04, S06, S07, S09 and S10), and its findings are added below.

## What the author's reading changed

| # | Finding | Change |
| --- | --- | --- |
| 1 | A place held by an open payment page was not counted when a company takes the same offer by `billing.takeOffer` | S03 also replaces `tenant_take_offer`; a test |
| 2 | S04 gave an offer's price only to companies that never had a subscription, while S10 promised it to those that take the offer after their plan | `tenant_held_price` gets that case in S09, in `6190`; tests in S09 and S10 |
| 3 | A company without a subscription would have got another price without a mail, against Q42.304 | S07: the same mail, "from the day you buy" |
| 4 | Another price put on a subscription in the middle of a period changes what an added user costs for the rest of it | Written down in the spec; the preview says the amount before anybody confirms; a higher price goes on in the last 48 hours only |
| 5 | `platform-api` rows, lists of procedures and texts of alerts were missing in the files some steps may touch | Added to S01, S06 and S07 |
| 6 | All tests of `packages/server` in four parts could pass the limit of 900 s (TOF1 measured about 2,600 to 3,300 s for all of them) | Six parts |
| 7 | The design lets `signup_set_price` take an offer's price; that would let it take a line that is not in use for any signup | A function of its own that checks the version; the old one keeps its rule |

## Open until the merged code is there

- Names of TOF1S06 to S10, TOF2S02 to S10 and TUI26's second part are those of their specs. The check before the start corrects the briefs.
- `6190` to `6199` is a proposal. The chain session confirms it on the board before S09.
- Whether a purchase with a card already counts a use on every row of a family (S03 begins with that test).
- No limit in minutes was measured: nothing was built or run for this plan.

## Warning of `validate`

"No step of kind harden": the review of S12 on the strongest tier reads the whole diff for money and access, and is that pass.
