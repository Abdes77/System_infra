# TUI26: where it stands (30 December 2026, 20:05 UTC)

Building until the chain session says that 95 percent of the week's usage is reached; then close or save the open step, push, rest until Tuesday 5 January, 21:03 UTC.

- Closed, 8 of 16 steps: S01a, S01b, S02a, S02c, S02b, S02d, S02e, S03, each with its own review. Next: S02f (D16, the paid invoice), then ONE whole run of group 2 at draft pull request 311, then group 3 with S04c before S04b.
- Pause BEFORE the last gate of S02f (the whole run) and of S04b (end of group 3).
- The last whole run, 52812814087 at `9bb8bb0e55`, was red by two tests: `trials/lock-order.test.ts` (ours since S02d, repaired after S03) and a time limit of `packages/market/test/hostile.test.ts` (not ours; the keeper repairs it on main; the chain session tells when, before our group run).
- While a step is open its work is saved as `wip.patch` beside this file every half hour (`[skip ci]`); it goes away before the step's gate.
- Each push without `[skip ci]` starts a run at 311, those of the gates too: cancel our own that nobody needs.
- Order 1199: until ab.mjs is repaired a merge inside an open step makes the gate delete `autobuild/plan.json`. If it happened: `git checkout HEAD -- autobuild/plan.json`, no second gate, tell the chain session.
- Local: `erp_test` fills up (4,900 workspaces made `advance-notices.test.ts` slower than its 5 s). Make it anew between two steps.

## Not proven at the real Stripe

- Whether an `unpaid` subscription takes a `cancel_at` (review of S03). If Stripe refuses, the main cancellation is done, the press answers with an error and the older one stays. For the release list of S08.

## To remember

- Rulings of 30 December, all in the spec: D13 (website), D14 (advertising money, `gone_at` alone), D15 with the rulings S02d and S02e build. Name in the brief of the money and access review: the two cases of S02d, the three of S02e, the trigger on `billing_notices` and `billing_clock_save`, whose body of 5981 is replaced in 5990.
- S01b, S02b, S03 and S05 go live together: the mails promise that a cancellation can be taken back on the billing page.
- Left open by the reviews, both rare: staff give an earlier date after a held notice reached only one of two people; a second mail about the same day when the process dies and the subscription ends in that hour (needs a change of the claim in 5991).
- `trials/lock-order.test.ts` ("an extension, a saved subscription and a plan change go on after it") starts three calls in no fixed order; 422 is right if the cancelled one is saved first. An older fault that may turn a whole run red; belongs to S04a or a repair step.
- `advance-notices.test.ts` failed once in the review of S01a, cause not proven: watch it in the whole run.
- `erp_dev` and `erp_test_platform` of the container of 30 December hold an older 5990: look at what is in them, then make them anew before S07. A new container does not have this.
- S08 writes: HOWTO (kinds of notices), THREAT_MODEL CF-8, ARCHITECTURE, RUNBOOK (the cursor `billing.ends_pass` can read `<place> again:<subscription id>`).
- S04b: `settleFunds` runs for a shut ended workspace too; a deletion that `endWritesUnless` keeps for `advertising` takes our closing back to active.
