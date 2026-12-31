# TOF2, first part (S01): review of the plan

One independent review (Opus, high) by an agent that did not write the plan; it read the plan against the code and ran no tests. All eight findings are applied in the brief or the plan.

| # | Finding | Applied as |
| --- | --- | --- |
| 1 MUST | What a change of seats saves could name an older plan than the platform has | `keep` passes `bought` only when the price changes; a test of the overlap; the remainder for S07 is named |
| 2 MUST | Not said what happens when the platform's plan and the held price's plan differ | The held price stays, the plan ends as Stripe has it, and answer and audit name that plan; three tests |
| 3 MUST | The four test shards had too little time | Eight shards of 1,200 s, as on GitHub |
| 4 MUST | The text for `docs/HUMAN_TODO.md` contradicted two lines there | Worded for the price per user, from the first sale on; the metered price is named as another one |
| 5 SHOULD | A test of `change-race.test.ts` would stay green without testing its case | One named edit, every assertion kept |
| 6 SHOULD | The price may change at Stripe after the last look | A test: `changed_meanwhile`, asked once |
| 7 SHOULD | The five minutes a price is kept can disturb a test | Said in the brief |
| 8 SHOULD | Helpers and limits of the stand-in were not named | Named in the brief |

Warnings of `validate`: the many "Done when" items are cases of one rule and one test file; no `harden` step, because the review on the strongest tier reads the whole first part; the last step is not of kind `accept`, because S01 lands as a piece and the acceptance is S10.
