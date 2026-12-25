<!-- Title: Final build, TUI08: plans, trials, billing, limits and module settings (part 59) -->
Branch `claude/final-build-tui08`. **NOT READY TO LAND: owed are a full verify with exit 0 on the merge with main, and the pictures (S16c).**
K1 `--gate` on 33c48b7f0 (chain session's machine): exit 0 in 490 s, 0 leaks in 3,920 cases, tables 130 of 130, procedures 307 of 307, jobs 69 of 69.
`pnpm verify` on the same commit: exit 1 in 4,736 s: 112,741 passed, 2 failed, 63 skipped; typecheck, lint and check ok. Both reds are one time limit in a file this track does not touch, `packages/ads-text/test/hardening.test.ts` ("100,000 characters within 200 ms": 212 and 233 ms). Repeated alone: 16 of 18 runs green here (12 of them that block alone), 17 of 18 on plain main f4948a84c (its red: 203 ms). The package imports nothing this track changed. **So there is no true `exit 0` yet**. It is a known case of main (board order 673). The full verify on the merge with the main of its turn in the lane must be exit 0.

**Merged with main 3709b473e since (1b81aec79)**: three small conflicts in the customer app, the rest documents; typecheck, lint, `pnpm check` and 8,484 tests at the seams pass (`packages/db`, isolation, staff gate, overrides, page data). The full verify on that merge ended with exit 1 in 5,454 s: 116,121 passed, 3 failed, 63 skipped. All three are time limits in files this track does not touch: `packages/ads-text/test/hardening.test.ts` twice (204 and 237 ms of 200; repaired in main 8a8fd3a7b) and `packages/server/test/intake/decide/speed.test.ts` (2,078 ms of CPU of 2,000; alone 6 of 6 green here and 6 of 6 on plain main). **Main 8a8fd3a7b is merged since (71c6bda77)**: typecheck, `pnpm check` and 2,457 tests pass; the full verify on it runs since 08:15 UTC; no result here means: not known to be green. The figures below are of 33c48b7f0, before that merge, except where they say otherwise. The owner questions of this track are now C59P-1 to C59P-3, because C59-1 in main is the inbox track's; review reports still say C59-1 to C59-3.

## What it is
**For staff:** pages for plans (content, price key, limits), billing policies, trial offers, a workspace's plan and billing tabs, extending a trial with a reason, the limits report, presets of module settings; opening a closed workspace again; closing a payment alert with a note (procedures; its page is TUI19's).
**For customers:** usage, billing (plan, seats, a preview the server computes, confirm), days left of a trial and "Add payment", one settings form for every module that shows where each value comes from, signup with an offer's terms and a code step.
**Repairs on the server that main needs:**
- A workspace or signup is charged once for one checkout; a second payment is cancelled, with an alert for staff.
- A payment event is recorded as done only after it took effect, so a failed one is applied when Stripe sends it again. On main it is lost.
- An older state from Stripe is never written over a newer one; a plan change never overwrites what happened meanwhile.
- A subscription belongs to the buyer it names or to nobody. On main, that of a deleted workspace can become another one's with the same Stripe customer.
- The overdue clock stops when nothing is owed, and only then.
- Limits of trial offers and descriptions of plans, stored as a string by older code, are read and repaired (5984).
- Signup asks for the second step and the terms like `/login`, shows whose session it is, and lets nothing of the person before stay on the page.

## Deploy (the numbered steps: docs/RUNBOOK.md, "The whole release of track TUI08 in its order")
0. Before: in Stripe's test mode, check 9.TUI08-1 (10) of docs/HUMAN_TODO.md: `payment_link` is empty on a payment page of our own. Needs a test key.
1. Platform migrations 5980 to 5989 FIRST (`pnpm db:migrate`, PostgreSQL 16 or later). Without 5989 nobody gets from the list of workspaces into one.
2. Add `invoice.voided` to the events of the webhook endpoint in the Stripe dashboard.
3. New code everywhere, the job worker too. No price change at Stripe from here until one day after step 4.
   - Beside old servers that do not know `platform.tenant_operations`: delete no workspace and open no closed one until step 4 is done.
   - **Do not set OPS_S3_BUCKET on any hosted app before chain F's lifecycle repairs are in main and the closed accounts were looked through: within the hour every account closed 23 days ago or longer gets its notice.**
4. Stop every server of the old version. Do not go back to the old code.
5. `pnpm db:repair-5984`, with `MIGRATOR_PLATFORM_DATABASE_URL` and `MIGRATOR_TENANT_DATABASE_URL` set to the hosted database as for the migrations; without an address it refuses (`--target` is for local databases only).
6. The two read-only queries ("Look yourself"); the next day step 5 and these again, and the queries for "one day after the release". Failed deliveries at Stripe up to the stop: "Events an old server lost".
7. From that day, every working day: the query for open payment alerts ("Every working day"). Nobody is told of them otherwise until TUI19.
8. When both queries of step 6 give no row: ask Claude Code for the migration that keeps it so.

**A workspace whose trial ended without payment:** 30 days read-only, then closed; a notice from day 23 after closing, deletion from day 30.
**No real customer pays before this is in main.** No bank debit at Stripe (1.TUI08-2); no yearly plan beside a monthly one before check 9.TUI08-1 (1.TUI08-5); refunds are made by hand.

## For the owner
docs/HUMAN_TODO.md 1.TUI08-1 to 1.TUI08-8 and 9.TUI08-1. Questions, each with its default built: C59P-1 (a plan that is not public), C59P-2 (a customer who owes money and buys again), C59P-3 (opening a closed workspace again). Also C6-1 (access after a subscription ended), which stands in chain F's pull request 214.

## Not verified
- Run on 33c48b7f0's code on 25 December: `test:a11y` passes (30 of 30, 473 s). The browser journeys of this track's pages and of signup pass (7 of 7, the longest 18.1 s). K6 passes twice: p95 135.9 and 99.9 ms against 150 (main's last readings were 56 to 69 ms, perhaps on another machine: compare the two on one machine). First load 322.24 kB, main f4948a84c 320.82: 1.42 more, 2 allowed. `kpi:billing` meets every target (586 of 586 cases; 176 notices, none twice, none lost).
- K2: 23,830 of 23,830 cases pass, 100 %, with `pnpm kpi:k2 --gate`. **Not met on time: kpi:k2, 166 s against 100 s**; `accept:run` stopped it, so it stays recorded as failed.
- The whole browser suite passes on this code, in three parts one after the other: 74, 69 and 70 of 213 (12.7, 20.5 and 10.6 minutes), none failed, skipped or repeated. `test:e2e: not run whole locally`: it does not fit one local run of 2,400 s, so its row in `docs/acceptance/suites.json` stays main's. GitHub's own jobs have not run on this pull request (cancelled, board order 675). New journeys: `e2e/admin/plans-billing.spec.ts`, `plans-offers.spec.ts`, `e2e/plan-and-settings.spec.ts`; run by themselves they pass (above).
- The slow tests did not run on this tree. `packages/server-admin/test/lifecycle/stack.slow.test.ts:478` is red on plain main too.
- Nothing was checked against the real Stripe, only against its written pages and `tools/stripe-mock`.
- No set of pictures of the screens yet (step S16c).

## Known, owed
- A subscription cancelled to a day other than the period's end still reads as paid (needs a migration). Its other ends are said truly.
- After a subscription has ended, access stays as it was, and seats and trial limits become "no limit": question C6-1, nothing built. The pages say that there is no subscription.
- `removalBegun` in `procedures/reopen.ts` is replaced by the one of chain F's lifecycle branch when that lands.
- The entries of the customer's pages move to the shell's registry when TUI01 brings it (S16b).
- `autobuild/FABLE_OWED.md` lists the money and sign-in parts for a reading on a stronger model.

## Reviews
Every step S06 to S16 and every later repair was read by an agent that did not build it: `autobuild/reports/TUI08*.review.md`. The sign-in parts have an independent security review (`TUI08-signin-repairs.review.md`), the merge with main one of its own (`TUI08-merge.review.md`).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01Mqro97SAawujznrhY568RP
