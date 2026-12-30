# TUI26: where it stands (30 December 2026, 18:30 UTC)

Resting for the usage of the account until Tuesday 5 January 2027, 21:03 UTC, or until the chain session wakes the track. Nothing is half done.

- Closed, 7 of 15 steps: S01a, S01b, S02a, S02c, S02b, S02d, S02e, each with its own review. No agent runs, no step is open, the loop is paused.
- The newest main is merged. A whole run on GitHub was started on that head at draft pull request 311: READ ITS RESULT FIRST. Red by our work: a repair before S03. It is not the run of group 2 yet: the line `TUI26S03` needs one after the review of S03.
- To go on: merge main if it moved (between two steps only, see below), `node autobuild/ab.mjs resume`, `next`: S03.
- Pause BEFORE the last gate of S03 (end of group 2) and of S04b (end of group 3).
- Each push without `[skip ci]` starts a run at 311, those of the gates too: cancel our own that nobody needs.
- Order 1199: until ab.mjs is repaired a merge inside an open step makes the gate delete `autobuild/plan.json`. If it happened: `git checkout HEAD -- autobuild/plan.json`, no second gate, tell the chain session.

## Open for S03 or a repair step

- `paid_at` can count a period nobody paid for: a smaller or older invoice is paid while a yearly subscription is `unpaid`, or two subscriptions are left behind and one is paid. The database is not told which invoice or subscription was paid; the repair is in `packages/server/src/billing/events.ts` (review of S02e). It gives days away and shuts nobody. The chain session was told on 30 December.

## To remember

- Rulings of 30 December, all in the spec: D13 (website), D14 (advertising money, `gone_at` alone), D15 with the rulings S02d and S02e build. Name in the brief of the money and access review: the two cases of S02d, the three of S02e, the trigger on `billing_notices` and `billing_clock_save`, whose body of 5981 is replaced in 5990.
- S01b, S02b, S03 and S05 go live together: the mails promise that a cancellation can be taken back on the billing page.
- Left open by the reviews, both rare: staff give an earlier date after a held notice reached only one of two people; a second mail about the same day when the process dies and the subscription ends in that hour (needs a change of the claim in 5991).
- `trials/lock-order.test.ts` ("an extension, a saved subscription and a plan change go on after it") starts three calls in no fixed order; 422 is right if the cancelled one is saved first. An older fault that may turn a whole run red; belongs to S04a or a repair step.
- `advance-notices.test.ts` failed once in the review of S01a, cause not proven: watch it in the whole run.
- `erp_dev` and `erp_test_platform` of the container of 30 December hold an older 5990: look at what is in them, then make them anew before S07. A new container does not have this.
- S08 writes: HOWTO (kinds of notices), THREAT_MODEL CF-8, ARCHITECTURE, RUNBOOK (the cursor `billing.ends_pass` can read `<place> again:<subscription id>`).
- S04b: `settleFunds` runs for a shut ended workspace too; a deletion that `endWritesUnless` keeps for `advertising` takes our closing back to active.
