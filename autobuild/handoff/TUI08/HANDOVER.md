# TUI08: hand-over

Track "Plans, trials, billing, limits and module settings". Branch `claude/final-build-tui08`; chain session D
gives the word for merging main at the end and for the pull request. Rules: `autobuild/CHAIN.md`, `CHAIN_D.md`.

## Where it stands (25 December 2026, 03:20 UTC)
- **ALL CODE IS ON THE BRANCH, READ AND REVIEWED, merged with main fccd63fb6.** S01 to S05 are closed by their gates; S06 to S16c, the
  sign-in repairs, the texts for a cancelled subscription, and opening a closed workspace again are written and reviewed (reports in
  `autobuild/reports`, the last ones `TUI08-{signin-repairs,ended,reopen,merge}.review.md`), but their gates have not run: the plan
  shows 5 of 28. The run is PAUSED. Not written: S17, S18 (closing).
- The one full verify on this head starts at 03:20. Its result is in the newest commit of this folder; no line about it here means: not known to be green.

## Owed
1. A green `pnpm verify`, then `pnpm kpi:k1 --gate`, each alone on a quiet machine; then K1 on the chain's machine and the pull request.
2. The steps through their gates in the plan's order, or the chain session's ruling to land the branch as one.
3. Not run on this tree: the whole browser suite, `test:a11y`, `bundle:report` (main 318.81 kB, at most 2 kB more), `kpi:billing`, slow tests
   (`stack.slow.test.ts` "drops the old month" is red on plain main too). Nothing was checked against the real Stripe.
4. Known, not repaired: a cancellation to a day other than the period's end still reads as paid (needs a migration); in `reopen.ts`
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
- Owed by the chain session, on the stronger model, BEFORE the pull request lands: reading S12a, S12c, S12d, S13a, S13b, S13c (send it
  the commit range when they are closed). `autobuild/FABLE_OWED.md` has the lines.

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
AFTER the old servers are stopped; no deletion and no reopening of a workspace until then; stop every old server; `pnpm db:repair-5984
--target ...`; the two read-only queries, again the next day; failed deliveries at Stripe up to the stop; from that day every working day the
query for open payment alerts. **Do not set OPS_S3_BUCKET on any hosted app before chain F's lifecycle repairs are in main and the closed
accounts were looked through: within the hour every account closed 23 days ago or longer gets its notice.**
**No real customer may pay through signup or subscribe before these repairs are in main.** No bank debit at Stripe (1.TUI08-2).
Owner's work: `docs/HUMAN_TODO.md` 1.TUI08-1 to -8, 9.TUI08-1. Owner's questions: C59-1 to C59-3 and C6-1 (`docs/OPEN_QUESTIONS.md`).

## Traps
- `ab.mjs`: `pause` BEFORE the closing gate, else the next step is issued at once and `replan` refuses. Plan, briefs and `protect` paths
  are guarded while a step is open. Nothing heavy beside a gate.
- Test databases that saw an earlier 5980 to 5983 must be dropped and rebuilt (`pnpm db:setup`, `pnpm db:migrate`).
- `docs/DECISIONS.md` conflicts: keep both sides. After merging main: `pnpm db:setup` (new role).
- Commands: `pg_ctlcluster 16 main start`; `node autobuild/ab.mjs status`; `next`; `gate --wait 540`; `pnpm verify`.
