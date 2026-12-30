# TUI26: where it stands (30 December 2026, 20:30 UTC)

Resting for the usage of the account until Tuesday 5 January 2027, 21:03 UTC, when the chain session wakes the track with main's newest id.

- Closed, 8 of 16 steps: S01a, S01b, S02a, S02c, S02b, S02d, S02e, S03, each with its own review.
- HALF BUILT and open: S02f (D16, the paid invoice), attempt 1. What is there and what is missing: `S02f-wip.md`. The work itself: uncommitted in the container of 30 December, and as `wip.patch` beside this file. In a new container: `git apply --index autobuild/handoff/TUI26/wip.patch`, then `git reset -q`. No typecheck ran on it.
- Owed: the rest of S02f, its gate and its review; S03a with its review; ONE whole run of group 2 (none is running). The last one, 52812814087 at `9bb8bb0e55`, was red by `trials/lock-order.test.ts` (ours, repaired since) and by a time limit of `packages/market` (not ours, pull request 332).

## The first work on Tuesday

1. Do not merge main yet: S02f is open (order 1199, below). Take over the working tree or the patch, and give the step to a builder with its brief and `S02f-wip.md`; `node autobuild/ab.mjs next` prints the action (the loop is paused: `resume` first, and pause again before the last gate). Remove `wip.patch` and `S02f-wip.md` before the gate.
2. Gate, review, gate. Paused then: merge main, look at our run files, run `add-s03a.py.txt` with python3 from the root (it adds S03a, D17: what happens when Stripe refuses the later end), delete that file, `validate`, `replan`.
3. S03a with its review; pause before its last gate; the whole run of group 2 at draft pull request 311, when 332 is in main and merged here; the line `TUI26S03`; then S04a.

## Rules that are easy to forget

- Each push without `[skip ci]` starts a run at 311, those of the gates too: cancel our own that nobody needs.
- Order 1199: until ab.mjs is repaired a merge inside an open step makes the gate delete `autobuild/plan.json`. If it happened: `git checkout HEAD -- autobuild/plan.json`, no second gate, tell the chain session.
- Pause BEFORE the last gate of S04b too (end of group 3).
- Local: `erp_test` fills up (4,900 workspaces made `advance-notices.test.ts` slower than its 5 s). Make it anew between two steps.
- The hourly check-in is on hold; set it back to `36 * * * *` when the work goes on.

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
