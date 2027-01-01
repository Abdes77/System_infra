# TUI26: where it stands after S04b (1 January 2027)

Written for whoever builds S07 and S08: order 1420 gave them to chain E; at 10:17 UTC chain session F wrote that this session perhaps goes on with them. Chain session F says which. Until then the build is paused, the check-in is off, the servers are off. Branch `claude/final-build-tui26-f`, draft pull request 346.

## Where it stands: 16 of 18 steps

- **In main since bundle 23 (a41261b5da):** S01a to S03b, S04a, S05. A cancelled workspace stays open until its last paid day, is then shut, its data is kept at least 90 days.
- **In main since bundle 24 (954aa3f539):** S06 (f471ebc91d, f2fc7483cc), S04c (4ce197c642, 3603d379db), the repair of `ended-unpaid.test.ts` (d8c0d02d40).
- **Waits for a bundle:** S04b (b8ac8a7aa3, 027d4fe838), its repairs (c9c8db4633) and the staff pages' "Kept until", left out while a running deletion has removed something (f0550ce432, narrowed by the last commit of product code on this branch). Main with bundle 24 is merged in. The narrowing has its tests and no second reader; it changes only what staff read.
- **Left: S07, S08.** Their briefs are up to date but for the lists below. `node autobuild/ab.mjs resume` issues S07. Another session takes the run over with `ab.mjs takeover`.
- The plan (`autobuild/plan.json`) opens `docs/contracts/tenancy.md` and `tools/contract-frozen.json` for S08, for the contract rows below. If a walk of S07 needs a repair in SQL, or a server change is done in S07, its `protect` list has to be opened in the same way BEFORE the step is issued; a list that contradicts the brief ends the step `BLOCKED`.

- **The money and access review of the whole track** read the first part only (TUI26part1.review.md, on `dayStands` again later). S04c and S04b have their steps' independent reviews, not that one. Ask for it with the head of S08, before the key is spoken of.

## Before `lifecycle.auto_delete` may ever go on

The list is in docs/RUNBOOK.md, section "Automatic deletion of closed tenants, and how to hold it". Nobody switches it on with this track. Besides what stands there:

- **Migration 6000, chain E's** (order 1418; number given by chain session F at 09:37 UTC). `billing_deletion_begun` (last body 5991) and the two functions of `4534_tenant_settles.sql` (lines 29 and 58) name the phases `purge` and `platform` as begun, not `names`, which stands between the two: the rows are gone and only the names at the hosting are waited for. By its phase alone a deletion that waits there does not count as begun: a mail could say `closed` again, and money could be settled as if nothing was deleted. Name it in all three, each with a test.
- The rest of the join with `names` is done in this branch (merge 7cf5fa11cc). `PHASES_BEFORE_REMOVAL` (lifecycle/operations.ts) lists the phases in which nothing is removed; every other one counts as begun, so a new phase after the removal needs no entry there, only its own `case` in delete.ts. NEVER put a phase in that list in which something is gone: its workspace could be opened again.
- **A subscription left `unpaid` is cancelled only after the wait for the names** (last reading of the join): `check` cancels nothing for a workspace that is only shut, `deleteTenant` does it in `platform`, and `names` may hold for hours before that. Who pays the old invoice meanwhile pays for a workspace that is gone. Cancel what is left before the deletion holds (delete.ts, `case 'platform'`, before `enter('names')`), with a test.

## For S07 (besides its brief)

- The mail link `/billing` through `sharedNext` (sign-in code: a constant, never a pattern; the review reads it for open redirects).
- S06 in the running app: axe, phone width, keyboard, both languages. Nobody has seen those pages in a browser yet; tests with jsdom only.
- **Three points the review of S06 left open**, server side: (1) where a debt decides and nobody asked for the end, `tenants.get` sends no `subscription`, so the reopening dialog cannot say beforehand that a new plan is needed; if Stripe is silent too, the answer afterwards still says "set to end". (2) A workspace opened again while Stripe was silent: until the hourly part has taken the end back, overview and Billing tab say "Cancelled, open until <day>", although only the closing set that end. (3) When the answer of an opening is lost and the subscription was set to end, the page says only that it is open again.
- Main's `packages/db/test/platform/ended-*.test.ts` are split on `claude/chain-f-keeper-57`: no transaction open for longer than about 5 s (`storedFor`, `undone`), since a long one makes the change-feed tests of other files red.

## For S08 (besides its brief)

- docs/contracts/tenancy.md has no rows for the five functions of S03a. In the row `billing_notices_claim` write "is `billing.closing_end`" for "is the first".
- `packages/server/src/experiments/goals/revenue.ts`: the comment beside the 30 days.
- HOWTO (kinds of notices), THREAT_MODEL CF-8, ARCHITECTURE, RUNBOOK (the cursor `billing.ends_pass` can read `<place> again:<subscription id>`).
- For the release list: an end taken back that Stripe refuses gives error reports, no alert; whether an `unpaid` subscription takes a `cancel_at` is not proven at the real Stripe, and nothing of this track is: every test uses the stand-in.
- Who buys again after the older subscription ended is open though the old debt was not paid (D18 c, repairs 24).

## Accepted as low, by the reviews

- First part: he goes on within the seconds in which the hourly part works and an end comes back that he can take back; with two running subscriptions the audit row of a cancellation names the day of one of them; his mail up to an hour late; a cancellation in Stripe's own portal while a closing waits is mailed once that is settled; staff give an earlier date after a held notice reached only one of two people; a second mail about the same day when the process dies and the subscription ends in that hour.
- S04c: a purchase in the middle of the daily run still gets its unused prepaid money back after 7 days unless a new budget is set; a refused closing with a silent Stripe; the 30-day rule of one's own stop.
- `trials/lock-order.test.ts` was repaired in main (4e1e80ea59). `lifecycle/ended-days.test.ts` had a like fault (it took a neighbour that locks `tenant_operations` whole for the one it waited for); repaired on this branch, shown red and green with such a neighbour.

## Rules that are easy to forget

- Go-live first (1263, 1264): TUI26 is on list 1, nothing extra, no review smaller.
- No text promises that data is kept longer: 90 days means at least 90. Every mail, button and text leads to something that is there.
- Migration 5998 belongs to part 42. 5999 is S04b's. A new one needs a number of the chain session.
- `erp_test` fills up: make it anew between two steps (`dropdb erp_test`, `pnpm db:setup`, `pnpm db:migrate`). Nothing heavy beside database tests: the machine has 15 GB.
- The whole run of the second part comes with its bundle (chain session, 07:26 UTC). `autobuild/reports/TUI26-whole-runs.md` has no line for it; `WHOLE_RUNS.md` says how it is written, and the last group needs one before `finish`.
- Closing of the track: CHAIN.md, "A track session, step by step", step 6.
