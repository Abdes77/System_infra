# TOF2, second part (S02 to S05) and third part (S06 to S10): review of the plan

One independent review by an agent that did not write the plan; it read the plan against the code and ran no tests. The chain session decided on each finding. The third part is checked once more against the merged code before it starts.

| # | Finding | Decision |
| --- | --- | --- |
| A | A price that was only made would stop the sale of a plan | Applied: only a line that was ever in use replaces today's price (S02, S03a, S03b, S04, S05, Q42.211) |
| 1 MUST | A trial begun before the first line would not keep the price it was shown | Applied: taking over gives the line to those signups in its own transaction; no other price can be used before the takeover; S06 asks once more after the signup is written; tests in S03b and S06 |
| 2 MUST | (part of 1) A takeover between comparison and storing | Applied with 1: stored at equal terms, else `terms_changed` |
| 3 MUST | The start of a signup could compare one read of the price and store another | Applied: one read gives both, used for all three purposes; a test with a hook |
| 4 MUST | A change of the tax alone was not noticed | Applied: optional `tax` in `seen`; TOF1 is asked to build it, else S06 does |
| 5 MUST | Which plan a held price is of was asked in two ways | Applied: our line, then the lookup key, then `tenant_own_plan`; `planOfPrice` moves to S03a |
| 6 MUST | "Finish" after a takeover could look on the wrong product | Applied: it looks on the products of all the plan's lines first; two tests |
| 7 MUST | A payment without a stored price was compared without our lines | Applied in S07, with a test |
| 8 MUST | The changes to the stand-in were not named | Applied: named one by one in S03a |
| 9 MUST | S06 to S10 cannot be checked against code that is not there yet | Applied: this plan holds S02 to S05; the others wait in a plan of their own |
| 10 SHOULD | The sale currency could name one without a price in use | Applied: one rule for use and stop, and `salePrice` has a second choice |
| 11 SHOULD | A trial without a card depended on the payment service although the line is known | Applied: the line answers |
| 12 SHOULD | A refused start could leave a count or a used offer | Applied: the price is stored before both |
| 13 SHOULD | An amount could stand beside a button that refuses, or slow the page | Applied: only what would be sold; one second at most |
| 14 SHOULD | Who may read what a company pays on a locked module's page | Applied: the billing user; null for others |
| 15 SHOULD | The measurement of KOF3 could pass without meeting a change | Applied: 20 changes are placed between terms and start |
| 16 SHOULD | When a making is written to the log | Applied: once per request that ends well; a repeat says so; the names of the actions go into `docs/DECISIONS.md` |
| 17 SHOULD | Gates ran suites a step cannot affect | Applied where the step changes no source of the package; users of a changed package stay in (board order 1263) |
| 18 SHOULD | S03's reviews could be done by Opus | Not applied: the reviews of the specification stay |
| 19 SHOULD | The acceptance did not run two groups its steps change, and the review comes after the builder's verify | Applied: both groups in the gate; GitHub's run on the head after the review is the proof |
| 20 SHOULD | The search for a named seller read no catalogue | Applied |

Warnings of `validate`: no `harden` step, because the review of S10 on the strongest tier reads the whole diff; the last step of the second plan is not of kind `accept` and M2 has no `integrate` step, because GitHub's run closes it and the acceptance is S10.
