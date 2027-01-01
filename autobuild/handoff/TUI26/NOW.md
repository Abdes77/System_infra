# TUI26: where it stands (1 January 2027, chain F)

Track session session_016RdqYjaFaoxa3yjkrVBDZH, chain session F session_016RdqYhGuzd8qWTWriut11c. Branch `claude/final-build-tui26-f`, a copy of chain D's
branch at 70b5259672 (draft pull request 311, which ours takes the place of). Check-in: trig_01RqWn4YJ6BkK6UvesJ7Useb, `50 * * * *`.

- Closed, 13 of 18 steps (S05 and S04a too): S01a, S01b, S02a, S02c, S02b, S02d, S02e, S03, S02f, S03a, S03b, each with its own review. Main ebb138158a is merged (T15D's S5b with it).
- **First pull request (346): complete.** Code S01 to S03b, S04a, S05, with the browser walk (TUI26part1Walk.md), the Fable review (TUI26part1.review.md) and the reading of the joins with bundle 22 (TUI26bundle22.review.md). Main 20ffb91152 is merged (fd791e73ef). It goes into bundle 23 (about 05:30 UTC on 1 January), whose GitHub run is the proof: no run of our own (chain session, 00:49 UTC). Do not change the branch after the head is named, unless the chain session asks.
- **S06 is built and reviewed** in a worktree and not in the branch: `.tmp/s06.patch` against d92b137a27, and the files in scratchpad/wt-s05. Bring it over when the first pull request is in main and `ab.mjs` issues S06 (only docs/DECISIONS.md joins by hand).
- **Order of the second pull request:** S06, S04c, S04b, S07, S08. The build is PAUSED until the first is in main.
- **Chain E's repairs 18 are joined** (0b3d77875e, 2d3c716221; orders 1326, 1342), with main a2562ec47d. What the join broke between the two tracks is repaired (TUI26repairs18.md; migration 5997 in two files, so 5999 alone is free). The first readers' findings, all repaired: TUI26repairs18.review.md, which stays OPEN as written at 561b948cea. The same Opus reader read twice more: f0937c12f4, not yet (six findings repaired); 525aa82635, may land, five low ones; 402187aa4c, with two of those repaired: may land. The changed clause of tenancy.md has its own fresh reader (TUI26clause.review.md).
- Accepted as low: he goes on within the seconds in which the hourly part works, and an end comes back that he can take back (up to 16 seconds when Stripe is silent at the first try: `end_pressed` could be looked at before the second, and going on could empty it also where it finds no end); with two running subscriptions the audit row of a cancellation names the day of one of them; his mail up to an hour late; a cancellation in Stripe's own portal while a closing waits is mailed once that is settled. When the row `billing_notices_claim` changes next: write "is `billing.closing_end`" for "is the first".
- S04b has only the workspaces closed BEFORE repairs 18 to end at Stripe; those closed since are ended by the closing. S04b's migration must be 5999 or a new number asked of the chain session.
- T15D's S5b is in main and merged: S04a (`.tmp/s04a-part1.patch`) and S04b meet it in delete.ts, operations.ts, the staff contract and their tests.
- For the money and access review and S08: who buys again after the older subscription has ended is open though its debt was not paid (D18 c, repairs 24); an end taken back that Stripe refuses gives error reports, no alert; docs/contracts/tenancy.md has no rows for S03a's five functions.

## Two pull requests (chain session, 31 December 17:05 UTC: TUI26 is the narrowest place of the go-live)

- FIRST, alone and early: S01 to S03b, S04a, S05. S05 is in it because the mails promise the button on the billing page. Then its acceptance (K1, K2, K4, the e2e of billing, a whole run) and the one Fable review (money, closing of workspaces), asked of the chain session.
- SECOND: S06, S04c, S04b, S07, S08.
- Agreed by the chain session (17:06 UTC). The one Fable review (high) is started by us the moment the head is ready, no asking; then "ready", and the pull request goes to the head of the lane. Conditions, for the acceptance and for that review: (a) every mail, button and text the first part can reach leads to something that is there; (b) no text promises that data is kept longer: 90 days means at least 90, "after that it can be deleted".
- Main's run puts nothing online today (its migrate and deploy jobs are skipped); going online belongs to the owner's conversation (993).
- S05 is BUILT AND REVIEWED beside S03b in a worktree (scratchpad/wt-s05), not pushed: `.tmp/s05-build.patch`, then `.tmp/s05-review.patch`, brought over when `ab.mjs` issues S05 (each before its gate). First load 341.93 kB before it, 342.11 after. Open for the acceptance: axe, phone width, keyboard and focus in the running app.
- Migration 5998 belongs to part 42. Ours and free: 5999.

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
