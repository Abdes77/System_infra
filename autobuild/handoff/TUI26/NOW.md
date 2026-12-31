# TUI26: where it stands (31 December 2026, chain F)

Track session session_016RdqYjaFaoxa3yjkrVBDZH, chain session F session_016RdqYhGuzd8qWTWriut11c. Branch `claude/final-build-tui26-f`, a copy of chain D's
branch at 70b5259672 (draft pull request 311, which ours takes the place of). Check-in: trig_01RqWn4YJ6BkK6UvesJ7Useb, `50 * * * *`.

- Closed, 10 of 18 steps: S01a, S01b, S02a, S02c, S02b, S02d, S02e, S03, S02f, S03a, each with its own review. Main 3156157e46 is merged.
- The briefs of S04a, S04c, S04b, S05, S06 are corrected against the code. Order: S03b, S04a, S05, S06, S04c, S04b.
- The whole run of group 2 is GitHub's run 52997157858 on a73bc6e856, draft pull request 346. Green: the line `TUI26S03: GitHub run ...` in `autobuild/reports/TUI26-whole-runs.md` before the gate of S04a. NO push and NO gate (it pushes) before that run is over: a push stops its browser jobs.
- S03b (D18, group 3) is being built: four faults between the steps, found by reading them together; its brief names them. Then S04a.
- T15D changes `packages/server-admin/src/lifecycle/delete.ts` (S5b, claude/final-build-t15d-f): merge main before S04b if it has landed.
- For the money and access review and S08: who buys again after the older subscription has ended is open though its debt was not paid (D18 c, repairs 24); an end taken back that Stripe refuses gives error reports, no alert; docs/contracts/tenancy.md has no rows for S03a's five functions.

## Rules that are easy to forget

- Each push without `[skip ci]` starts a run once a pull request is open, those of the gates too: cancel our own that nobody needs.
- Pause BEFORE the last gate of S04b too (end of group 3).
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
