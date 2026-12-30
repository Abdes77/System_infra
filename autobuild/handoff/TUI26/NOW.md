# TUI26: where it stands (30 December 2026, 12:35 UTC)

Resting for the usage of the account until the chain session wakes the track (planned Tuesday 5 January, 21:00 UTC). Nothing is half done.

- Closed: S01a, S01b, S02a, S02c, S02b. Next: S02d, then S03. No agent runs, no step is open, the loop is paused.
- `7f14199a5b` merges main `37dc321c4c` (TADY). Checked here on `7e3426152a`: install, typecheck, lint, check, `frozen.mjs --reviewed` exit 0; 179 test files, 7,034 tests passed (billing, platform, advertising, credits, revenue, trials, the stand-in of Stripe). A whole run of group 2 is owed.
- To go on: `node autobuild/ab.mjs resume`, `replan` (takes S02d and S04c in), `next`. If main moved a lot meanwhile, merge it BEFORE `replan` and check our four run files (WHOLE_RUNS.md).
- Draft pull request 311 has no conflict with main any more, so from now on each push without `[skip ci]` starts a run, those of the gates too. None is allowed until the chain session says that chain A's bundle 15 has its machines: look after each push and cancel our own.
- Pause BEFORE the last gate of S03 (end of group 2) and of S04b (end of group 3).

## To remember

- Rulings of 30 December, all in the spec: D13 (website), D14 (advertising money, `gone_at` alone), D15 with the two rulings S02d builds. Name both cases of S02d in the brief of the money and access review.
- S01b, S02b, S03 and S05 go live together: the mails promise that a cancellation can be taken back on the billing page.
- Left open by the reviews, both rare: staff give an earlier date after a held notice reached only one of two people; a second mail about the same day when the process dies and the subscription ends in that hour (needs a change of the claim in 5991).
- `trials/lock-order.test.ts` ("an extension, a saved subscription and a plan change go on after it") starts three calls in no fixed order; 422 is right if the cancelled one is saved first. An older fault that may turn a whole run red; belongs to S04a or a repair step.
- `advance-notices.test.ts` failed once in the review of S01a, cause not proven: watch it in the whole run.
- `erp_dev` and `erp_test_platform` of the container of 30 December hold an older 5990: look at what is in them, then make them anew before S07. A new container does not have this.
- S08 writes: HOWTO (kinds of notices), THREAT_MODEL CF-8, ARCHITECTURE, RUNBOOK (the cursor `billing.ends_pass` can read `<place> again:<subscription id>`).
- S04b: `settleFunds` runs for a shut ended workspace too; a deletion that `endWritesUnless` keeps for `advertising` takes our closing back to active.
