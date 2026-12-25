# TUI08: hand-over

**Wake rule (chain D, 25 December 05:19 UTC).** At the first wake after any stop of more than two hours, BEFORE ANY WORK: (1) `git fetch origin`;
`node autobuild/coord.mjs board` and `node autobuild/coord.mjs orders --chain d`; (2) if the track is claimed by another chain, or the branch or a copy
of it (a name ending -b, -e or -f) holds commits that are not this session's: do NOTHING, push nothing; send the chain session two lines and wait;
(3) only if the track is still chain D's and the branch is as it was left: go on from here, first merging main (8bd90d915 or later).

Track "Plans, trials, billing, limits and module settings". Branch `claude/final-build-tui08`; chain session D
gives the word for merging main at the end and for the pull request. Rules: `autobuild/CHAIN.md`, `CHAIN_D.md`.

## Where it stands (25 December 2026, 06:30 UTC)
- S01 to S05 are closed by their gates. **19 steps are built and reviewed, all on the branch, merged with main f4948a84c**; their gates have not run and the
  run is PAUSED (plan: 5 of 28). By the chain session's ruling the branch lands AS ONE pull request; its text is `PR_BODY.md` beside this file.
- Reviews in `autobuild/reports`: S06 `S06-review-report.md` here and `TUI08-trial-limits.review.md`; S07a `TUI08S07a.review.md`; S07b `TUI08S07b.review.md`; S08 `TUI08S08.review.md`; S09 `TUI08S09.review.md`; S10 `TUI08S10.review.md`; S11 `TUI08S11.review.md`; S12a `TUI08S12a.review.md`; S12c `TUI08S12c.review.md`; S12d `TUI08S12d.review.md`; S12 `TUI08S12.review.md`; S14 `TUI08S14.review.md`; S12b `TUI08S12b.review.md`; S13a `TUI08S13a.review.md`; S13b `TUI08S13b.review.md`; S13c `TUI08S13c.review.md`; S13 `TUI08S13.review.md`; S15 `TUI08S15.review.md`; S16 `TUI08S16.review.md`.
  Later repairs: `TUI08-{chain-f-money,debt-settled,fixed-dates,signup-plan,second-reading-*,signin-repairs,ended,reopen,merge}.review.md`.
- **Not done:** S16b (main has no shell registry: nothing to change; the three lines for it are in `shell-lines.md` beside this file), S16c (pictures of every screen), S17 (acceptance:
  only the verify and K1 below). S18 (documents) is written; its gate has not run. Commit e6aefe5a1 says "S06 to S16c"; right is S06 to S16.
- **Merged with main 3709b473e since (1b81aec79)**: three small conflicts in the customer app, the rest documents; typecheck, lint, `pnpm check` and 8,484 tests at the seams pass (`packages/db`, isolation, staff gate, overrides, page data). The full verify on that merge ended with exit 1 in 5,454 s: 116,121 passed, 3 failed, 63 skipped. All three are time limits in files this track does not touch: `packages/ads-text/test/hardening.test.ts` twice (204 and 237 ms of 200; repaired in main 8a8fd3a7b) and `packages/server/test/intake/decide/speed.test.ts` (2,078 ms of CPU of 2,000; alone 6 of 6 green here and 6 of 6 on plain main). **Main 8a8fd3a7b is merged since (71c6bda77)**: typecheck, `pnpm check` and 2,457 tests pass; the full verify on it runs since 08:15 UTC; no result here means: not known to be green. The figures below are of 33c48b7f0, before that merge, except where they say otherwise. The owner questions of this track are now C59P-1 to C59P-3, because C59-1 in main is the inbox track's; review reports still say C59-1 to C59-3.
- The whole browser suite passes on 33c48b7f0's code, in three parts one after the other: 74, 69 and 70 of 213 (12.7, 20.5 and 10.6 minutes), none failed, skipped or repeated. `test:e2e: not run whole locally`: it does not fit one local run of 2,400 s, so its row in `docs/acceptance/suites.json` stays main's.
- `pnpm verify` on 33c48b7f0 (the code of this head): exit 1 in 4,736 s: 112,741 passed, 2 failed, 63 skipped; typecheck, lint and check ok. Both reds are one time limit in a file this track does not touch, `packages/ads-text/test/hardening.test.ts` ("100,000 characters within 200 ms": 212 and 233 ms). Repeated alone: 16 of 18 runs green here (12 of them that block alone), 17 of 18 on plain main f4948a84c (its red: 203 ms). The package imports nothing this track changed. **So there is no true `exit 0` yet**.

## Owed
1. **At its turn in the lane the branch merges the main of that moment, and the full `pnpm verify` on THAT merge must be `exit 0`.** The red above is ruled a
   known case of main (order 673; chain E repairs the code), named and not counted against the track; the milliseconds of the green runs were not kept.
   K1 `--gate` on 33c48b7f0 (chain session's machine): exit 0 in 490 s, 0 leaks in 3,920 cases, tables 130 of 130, procedures 307 of 307, jobs 69 of 69.
2. GitHub's own jobs have not run on pull request 232 (cancelled, order 675).
   Slow tests (`stack.slow.test.ts` "drops the old month" is red on plain main too). Nothing was checked against the real Stripe. Then S16c by its brief.
   Run on 33c48b7f0's code on 25 December: `test:a11y` passes (30 of 30, 473 s). The browser journeys of this track's pages and of signup pass (7 of 7, the longest 18.1 s). K6 passes twice: p95 135.9 and 99.9 ms against 150 (main's last readings were 56 to 69 ms, perhaps on another machine: compare the two on one machine). First load 322.24 kB, main f4948a84c 320.82: 1.42 more, 2 allowed. `kpi:billing` meets every target (586 of 586 cases; 176 notices, none twice, none lost).
   K2: 23,830 of 23,830 cases pass, 100 %, with `pnpm kpi:k2 --gate`. **Not met on time: kpi:k2, 166 s against 100 s**; `accept:run` stopped it, so it stays recorded as failed.
   Chain F reads pull request 232 independently (order 726): take its findings from the board.
3. Known, not repaired: a cancellation to a day other than the period's end still reads as paid (needs a migration); in `reopen.ts`
   `removalBegun` is to be replaced by the one of chain F's lifecycle branch; a deadlock is possible between `billing_subscription_save` and a
   deletion (one of the two fails and is repeated; by reading only).

## Rulings of the chain session, still to be kept
- S12a, S12c, S12d in ONE pull request; S12 never reaches main without S12a.
- S13b: a state from Stripe is never written over a newer one. A newer event is not saved from its own content: Stripe is asked
  once, its answer saved. Read fails: not 2xx, nothing applied. "No such subscription" ends the row only when certain. Saves in the
  same instant never cross. An end of subscription A never touches a newer B.
- S13b, the one older test that may change: `packages/server/test/billing/webhooks.test.ts`, "customer.subscription.updated changes the
  seat count": set-up only, its three assertions word for word; the OLD set-up lives on as a new test (200, 3 seats, `older`). The
  reviewer judges exactly this change.
- S13c: `billing.change` saves only over the state it read; else "changed meanwhile"; nothing sent to Stripe twice; both orders tested.
- S13a: `always_invoice` for every change of interval; hosted check 9.TUI08-1 and 1.TUI08-5 in `docs/HUMAN_TODO.md` stay until done.
- Never raise a time limit, never loosen a test. The dialog, the shell and `MoneyControl` belong to other tracks (no page here uses it).
- The two payment signatures and permissions are unchanged; that must stay so.
- The reading of S12a to S13c on the stronger model is done by the chain session: `autobuild/handoff/reviews/tui08-fable-server.md` on `claude/youthful-faraday-hk8jed`
  (verdict B; its MUST-1 is repaired here). The repairs made after it were not read on the stronger model.

## Owed to others
- TUI19 (alerts page): `alerts-resolve-contract.md`; tell it any change. Platform migrations 5980 to 5989 are TUI08's.
- `packages/server/src/adapters/stripe-decimals.ts` and its test are copied byte for byte elsewhere: change only for a real fault, say so;
  keep one export line at the merge.
- Reported, not ours: calls through Stripe's own library do not pass `@erp/egress`, and the check does not look at them.

- T06D (chain E, order 643) adds triggers on `platform.tenants`, `plans`, `tenant_overrides`, `tenant_billing` and `auth.subscription` and changes
  `server-admin/src/procedures/trials.ts` and `server/src/billing/change.ts`: this track writes ALL of these tables and both files.
- Chain F's repairs 3 add `staffId` to staff inputs with a typed reason: `credits.waive` (`routes/credits/month.tsx`) has only the page's own check here.

## The pull request's Deploy line (the numbered steps: docs/RUNBOOK.md, "The whole release of track TUI08 in its order")
Before: the check 9.TUI08-1 (10) in Stripe's test mode (needs a key). Then: migrations 5980 to 5989 first (without 5989 nobody gets from the list of
workspaces into one); add `invoice.voided` to the events of the Stripe endpoint; new code everywhere; no price change at Stripe until one day
AFTER the old servers are stopped; no deletion and no reopening of a workspace until then; stop every old server; `pnpm db:repair-5984`
(address by the two MIGRATOR_ variables as for the migrations; `--target` is for local databases only); the two read-only queries, again the next day; failed deliveries at Stripe up to the stop; from that day every working day the
query for open payment alerts. **Do not set OPS_S3_BUCKET on any hosted app before chain F's lifecycle repairs are in main and the closed
accounts were looked through: within the hour every account closed 23 days ago or longer gets its notice.**
**No real customer may pay through signup or subscribe before these repairs are in main.** No bank debit at Stripe (1.TUI08-2).
Owner's work: `docs/HUMAN_TODO.md` 1.TUI08-1 to -8, 9.TUI08-1. Owner's questions: C59P-1 to C59P-3 (`docs/OPEN_QUESTIONS.md`), and C6-1, which comes with chain F's pull request 214.

## Traps
- `ab.mjs`: `pause` BEFORE the closing gate, else the next step is issued at once and `replan` refuses. Plan, briefs and `protect` paths
  are guarded while a step is open. Nothing heavy beside a gate.
- Test databases that saw an earlier 5980 to 5983 must be dropped and rebuilt (`pnpm db:setup`, `pnpm db:migrate`).
- `docs/DECISIONS.md` conflicts: keep both sides. After merging main: `pnpm db:setup` (new role).
- Commands: `pg_ctlcluster 16 main start`; `node autobuild/ab.mjs status`; `next`; `gate --wait 540`; `pnpm verify`.
