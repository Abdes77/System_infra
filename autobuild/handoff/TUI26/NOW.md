# TUI26: where it stands (31 December 2026, chain F)

Track session session_016RdqYjaFaoxa3yjkrVBDZH, chain session F session_016RdqYhGuzd8qWTWriut11c. Branch `claude/final-build-tui26-f`, a copy of chain D's
branch at 70b5259672 (draft pull request 311, which ours takes the place of). Check-in: trig_01RqWn4YJ6BkK6UvesJ7Useb, `50 * * * *`.

- Closed, 13 of 18 steps (S05 and S04a too): S01a, S01b, S02a, S02c, S02b, S02d, S02e, S03, S02f, S03a, S03b, each with its own review. Main ebb138158a is merged (T15D's S5b with it).
- The briefs of S04a, S04c, S04b, S05, S06 are corrected against the code. Order: S05, S04a, S06, S04c, S04b.
- The whole run of group 2 (52997157858 on a73bc6e856, draft pull request 346) was RED by two test files of ours, both given to the builder of S03b: packages/server/test/procedures/email.test.ts (its list lacks `billing.resume`) and packages/server-admin/test/overrides/fixed-dates.test.ts (invoices without facts). A NEW whole run on the head that holds "TUI26S03b: review" covers groups 2 and S03b; its line is `TUI26S03: ...`, needed before the gate of S04a.
- First pull request: its code is complete at dc1d3a6d59 (S04a closed, D19 and migration 5996 in it). The build is PAUSED. Running since 22:40 UTC on 31 December: the one Fable review (worktree scratchpad/wt-review, report autobuild/reports/TUI26-part1.money-access.review.md) and the browser walk (main checkout, report TUI26-part1.acceptance.md, S07's walk 1 done early).
- The Fable review is DONE (31 December): may be merged, nothing above LOW. Conditions: the database suites green on the head (GitHub's run); `lifecycle.auto_delete` off for everybody until S04b is merged; until S06 staff delete by hand only from `deleteAt` of `lifecycle.retention` on; the Stripe test-account trial of `cancel_at` on an `unpaid` subscription. Its two LOW findings are in S04b's brief.
- NEXT (chain session, 22:27 UTC): do not merge main 76bcacd23a alone. Bundle 22 (TS6B, TUI10, TUI04) enters main about 02:00 UTC on 1 January: merge once with it, have the meeting places read (5996 against TS6B's platform 3010 to 3115; billing/change.ts and stripe.ts of bundle 21), then K1, K2, K4, the e2e and the closing on that tree. GitHub's one whole run is that of the head that lands: bundle 23 (about 05:30 UTC) or 24.
- T15D's S5b is in main and merged: S04a (`.tmp/s04a-part1.patch`) and S04b meet it in delete.ts, operations.ts, the staff contract and their tests.
- For the money and access review and S08: who buys again after the older subscription has ended is open though its debt was not paid (D18 c, repairs 24); an end taken back that Stripe refuses gives error reports, no alert; docs/contracts/tenancy.md has no rows for S03a's five functions.

## Two pull requests (chain session, 31 December 17:05 UTC: TUI26 is the narrowest place of the go-live)

- FIRST, alone and early: S01 to S03b, S04a, S05. S05 is in it because the mails promise the button on the billing page. Then its acceptance (K1, K2, K4, the e2e of billing, a whole run) and the one Fable review (money, closing of workspaces), asked of the chain session.
- SECOND: S06, S04c, S04b, S07, S08.
- Agreed by the chain session (17:06 UTC). The one Fable review (high) is started by us the moment the head is ready, no asking; then "ready", and the pull request goes to the head of the lane. Conditions, for the acceptance and for that review: (a) every mail, button and text the first part can reach leads to something that is there; (b) no text promises that data is kept longer: 90 days means at least 90, "after that it can be deleted".
- Main's run puts nothing online today (its migrate and deploy jobs are skipped); going online belongs to the owner's conversation (993).
- S05 is BUILT AND REVIEWED beside S03b in a worktree (scratchpad/wt-s05), not pushed: `.tmp/s05-build.patch`, then `.tmp/s05-review.patch`, brought over when `ab.mjs` issues S05 (each before its gate). First load 341.93 kB before it, 342.11 after. Open for the acceptance: axe, phone width, keyboard and focus in the running app.
- Migration 5998 belongs to part 42. Ours: 5996, 5997, 5999.

## Rules that are easy to forget

- Orders 1263 and 1264: GO-LIVE FIRST, TUI26 is on list 1; nothing extra. After each step's review: push, GitHub's whole run on 346, one at a time; the next step builds meanwhile and its gate, which pushes, waits until that run is over.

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
