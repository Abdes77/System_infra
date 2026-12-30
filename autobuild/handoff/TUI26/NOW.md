# TUI26: where it stands (30 December 2026, 14:50 UTC)

Awake again by the word of the chain session (14:47 UTC). Order: S02d, S03, one whole run on GitHub, then group 3 with S04c before S04b.

- Closed: S01a, S01b, S02a, S02c, S02b. Main `ce3475a2dd` is merged.
- GitHub run 52751583824 is green on its second attempt at `b8fe4837bd` (S02a, S02c, S02b; the first attempt was red by a time limit of `packages/market`). The line `TUI26S03` still needs a run after the review of S03.
- Each push without `[skip ci]` starts a run at draft pull request 311, those of the gates too: cancel our own that nobody needs.
- Pause BEFORE the last gate of S03 (end of group 2) and of S04b (end of group 3).
- At 90 percent of the week's usage, or on the chain session's word: close or save the open step, push, rest.

## To remember

- Rulings of 30 December, all in the spec: D13 (website), D14 (advertising money, `gone_at` alone), D15 with the two rulings S02d builds. Name both cases of S02d in the brief of the money and access review.
- S01b, S02b, S03 and S05 go live together: the mails promise that a cancellation can be taken back on the billing page.
- Left open by the reviews, both rare: staff give an earlier date after a held notice reached only one of two people; a second mail about the same day when the process dies and the subscription ends in that hour (needs a change of the claim in 5991).
- `trials/lock-order.test.ts` ("an extension, a saved subscription and a plan change go on after it") starts three calls in no fixed order; 422 is right if the cancelled one is saved first. An older fault that may turn a whole run red; belongs to S04a or a repair step.
- `advance-notices.test.ts` failed once in the review of S01a, cause not proven: watch it in the whole run.
- `erp_dev` and `erp_test_platform` of the container of 30 December hold an older 5990: look at what is in them, then make them anew before S07. A new container does not have this.
- S08 writes: HOWTO (kinds of notices), THREAT_MODEL CF-8, ARCHITECTURE, RUNBOOK (the cursor `billing.ends_pass` can read `<place> again:<subscription id>`).
- S04b: `settleFunds` runs for a shut ended workspace too; a deletion that `endWritesUnless` keeps for `advertising` takes our closing back to active.
