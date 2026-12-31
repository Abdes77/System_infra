<!-- Title: Final build, TUI08: plans, trials, billing, limits and module settings (part 59) -->
Branch `claude/final-build-tui08`. Lands when GitHub's nine jobs and the whole `pnpm verify` are green on its head; the state of both is under "Verified on the merged code".

**Merged with main 287ac68c80** (with 295, track TUI05) and before it 79c123d8e2 (with 234 and 292): both sides kept; no code file of this track changed. The pages of this track use none of TUI05's new blocks.
**Before it, with main ddccbcf63d** (93286a7dd0 joins main 4117a99956, f0cb8465d5 the rest). Chain F's repairs of the payment events were in main and met this code in 17 files. The join stands on chain F's own hand join (39d638f83c), whose commits come with it. Its decisions: docs/DECISIONS.md, "Track TUI08: the merge of main 4117a99956". What ran on the merged code is under "Verified on the merged code"; the figures after it are of older code (33c48b7f0, 25 December).

**Not in this pull request: the owner's answers of 26 December.** The owner wants access to end on the last paid day when a customer cancels, and the data of a closed workspace kept 90 days. This code still leaves a workspace open after its subscription ended without a debt, and keeps a closed one 30 days. Both become a small track of their own after this lands; the free version is a separate piece later.

## What it is
**For staff:** pages for plans (content, price key, limits), billing policies, trial offers, a workspace's plan and billing tabs, extending a trial with a reason, the limits report, presets of module settings; opening a closed workspace again; closing a payment alert with a note (procedures; its page is TUI19's).
**For customers:** usage, billing (plan, seats, a preview the server computes, confirm), days left of a trial and "Add payment", one settings form for every module that shows where each value comes from, signup with an offer's terms and a code step.
**Repairs on the server that main needs:**
- A workspace or signup is charged once for one checkout; a second payment is cancelled, with an alert for staff.
- A payment event is recorded as done only after it took effect, so a failed one is applied when Stripe sends it again. On main it is lost.
- An older state from Stripe is never written over a newer one; a plan change never overwrites what happened meanwhile.
- A subscription belongs to the buyer it names or to nobody. On main, that of a deleted workspace can become another one's with the same Stripe customer.
- The overdue clock stops when nothing is owed, and only then; the draft of a subscription that Stripe gave up on holds it no longer once the workspace bought and paid another.
- Limits of trial offers and descriptions of plans, stored as a string by older code, are read and repaired (5984).
- Signup asks for the second step and the terms like `/login`, shows whose session it is, and lets nothing of the person before stay on the page.

## Deploy (the numbered steps: docs/RUNBOOK.md, "The whole release of track TUI08 in its order")
0. Before: in Stripe's test mode, check 9.TUI08-1 (10) of docs/HUMAN_TODO.md: `payment_link` is empty on a payment page of our own. Needs a test key.
1. All open migrations first, main's `0646_limits_text` to `0670` and this track's platform migrations 5980 to 5989 among them (`pnpm db:migrate`, PostgreSQL 16 or later). Without 5989 nobody gets from the list of workspaces into one.
2. Add `invoice.voided` to the events of the webhook endpoint in the Stripe dashboard.
3. New code everywhere, the job worker too. No price change at Stripe from here until one day after step 4.
   - Beside old servers that do not know `platform.tenant_operations`: delete no workspace and open no closed one until step 4 is done.
   - Automatic deletion of closed workspaces is off for every account until staff switch it on for one (chain F, in main): docs/RUNBOOK.md, "Automatic deletion of closed tenants, and how to hold it".
4. Stop every server of the old version. Do not go back to the old code.
5. `pnpm db:repair-5984`, with `MIGRATOR_PLATFORM_DATABASE_URL` and `MIGRATOR_TENANT_DATABASE_URL` set to the hosted database as for the migrations; without an address it refuses (`--target` is for local databases only).
6. The two read-only queries ("Look yourself"); the next day step 5 and these again, and the queries for "one day after the release". Failed deliveries at Stripe up to the stop: "Events an old server lost".
7. From that day, every working day: the query for open payment alerts ("Every working day"). Nobody is told of them otherwise until TUI19.
8. When both queries of step 6 give no row: ask Claude Code for the migration that keeps it so.

**A workspace whose trial ended without payment:** 30 days read-only, then closed. Where staff switched automatic deletion on for the account: a notice from day 23 after closing, deletion from day 30.
**No real customer pays before this is in main.** No bank debit at Stripe (1.TUI08-2); no yearly plan beside a monthly one before check 9.TUI08-1 (1.TUI08-5); refunds are made by hand.

## For the owner
docs/HUMAN_TODO.md 1.TUI08-1 to 1.TUI08-8 and 9.TUI08-1. Questions, each with its default built: C59P-1 (a plan that is not public), C59P-2 (a customer who owes money and buys again), C59P-3 (opening a closed workspace again). C6-1 (access after a subscription ended) is answered; see above.

## Verified on the merged code
- ad649035e0 (main 79c123d8e2 in it): typecheck, lint, `pnpm check`, the frozen contracts and `e2e-gate --reviewed` pass. **K1 `--gate` passes: 0 leaks in 4,732 cases**, all 157 tenant tables, 355 procedures and 79 jobs covered. The tests the merge touches 2,050 passed; component tests of both apps and i18n 2,835 passed.
- The merge of main 287ac68c80: typecheck, lint, `pnpm check`, the frozen contracts and `e2e-gate --reviewed` pass; all component tests of apps and packages 77,891 passed; the touched server and tool tests 1,001 passed. **First load 349.98 kB of 350**: 348.26 is main's, 1.72 this track's. The next track that adds to it must first take something out.
- On the head: K1 `--gate`, GitHub's jobs and the whole `pnpm verify` have no result yet. GitHub's jobs on 8b6d000a02 had one red, a date in `tenant-billing.test.tsx`, repaired in 00057bdb23.
- 6266d89d95: typecheck and `pnpm check` pass; component tests of both apps and i18n 2,834 passed; browser journeys of plans, signup, non-payment, limits and the staff's list of workspaces 21 passed. First load 346.58 kB of 350.
- Money, on 5283e669c8 and again in part on 00823a1270: the billing tests pass, with the slow table of the clock's model; each repair taken out turns its test red.
- The server's tests over all four node projects, on the older e87bde4a4f: 37,768 passed, 5 failed, 75 skipped. Three were this track's (`export-delete`, `fixed-dates` twice), repaired and passing alone on 83e9e7ec08; `lifecycle/writer.test.ts` s3 (its 5 s limit) and `voice/harden-bill.test.ts` "the month" (three calls at once) pass alone, in files this track does not touch. No whole run on the present code yet.
- What companies paid (KTB10), on ae60a0398d: 0 of 1,000 histories differ, 200 deliveries cut off among them.
- Pictures of ten screens at two widths and in the test language, one sentence each: `autobuild/archive/TUI08/reports/TUI08S16c.md`. What they showed was repaired, but for the two things under "Known, owed".

## Not verified on the merged code
- Run on 33c48b7f0's code on 25 December: `test:a11y` passes (30 of 30, 473 s). The browser journeys of this track's pages and of signup pass (7 of 7, the longest 18.1 s). K6 passes twice: p95 135.9 and 99.9 ms against 150 (main's last readings were 56 to 69 ms, perhaps on another machine: compare the two on one machine). First load 322.24 kB, main f4948a84c 320.82: 1.42 more, 2 allowed. `kpi:billing` meets every target (586 of 586 cases; 176 notices, none twice, none lost).
- K2: 23,830 of 23,830 cases pass, 100 %, with `pnpm kpi:k2 --gate`. **Not met on time: kpi:k2, 166 s against 100 s**; `accept:run` stopped it, so it stays recorded as failed.
- The whole browser suite passes on this code, in three parts one after the other: 74, 69 and 70 of 213 (12.7, 20.5 and 10.6 minutes), none failed, skipped or repeated. `test:e2e: not run whole locally`: it does not fit one local run of 2,400 s, so its row in `docs/acceptance/suites.json` stays main's. GitHub's own jobs have not run on this pull request (cancelled, board order 675). New journeys: `e2e/admin/plans-billing.spec.ts`, `plans-offers.spec.ts`, `e2e/plan-and-settings.spec.ts`; run by themselves they pass (above).
- The slow tests did not run on this tree. `packages/server-admin/test/lifecycle/stack.slow.test.ts:478` is red on plain main too.
- Nothing was checked against the real Stripe, only against its written pages and `tools/stripe-mock`.

## Known, owed
- The badge of a customer in the staff console says "Active" also while the workspace is read-only. Signup does not name the plan of a link, since the client has its key only.
- A subscription cancelled to a day other than the period's end still reads as paid (needs a migration). Its other ends are said truly.
- After a subscription has ended, access stays as it was, and seats and trial limits become "no limit": the owner answered C6-1 differently, not built here (above). The pages say that there is no subscription.
- A second subscription bought for a workspace that another region serves is cancelled and staff are alerted, but its audit row is only logged.
- `autobuild/FABLE_OWED.md` lists the money and sign-in parts for a reading on a stronger model.

## Repairs made during the merge
- A save of a subscription could end in a deadlock with staff code for a workspace whose AI use is billed (5981 now locks in main's order; proven by a test that failed before).
- An old 0 in limits stored as text would have become "allows none"; 5984 takes it out, as main's `0646_limits_zero` does.
- The customer's pages stand in the shell's registry (S16b).

## Reviews
Every step S06 to S16 and every later repair was read by an agent that did not build it: `autobuild/archive/TUI08/reports/TUI08*.review.md`. The sign-in parts have an independent security review (`TUI08-signin-repairs.review.md`), the merge with main one of its own (`TUI08-merge.review.md`) and two more, of the money and of sign-in, permissions and isolation, whose findings are repaired (docs/DECISIONS.md, "Track TUI08: the merge of main 4117a99956"). The repairs of the screens (6266d89d95) were read by the session that ordered them, not by a separate review.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01Mqro97SAawujznrhY568RP
