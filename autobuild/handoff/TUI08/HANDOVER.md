# TUI08: hand-over (24 December 2026, 21:40 UTC)

Track "Plans, trials, billing, limits and module settings". Branch `claude/final-build-tui08`; chain session D
gives the word for merging main at the end and for the pull request. Rules: `autobuild/CHAIN.md`, `CHAIN_D.md`.

## Where it stands
- Closed, reviewed, pushed: S01 to S05. Main cc4631227 is merged, with the repair of `settings.module.list` (reviewed) and chain A's dialog
  commit. S06: built, gate passed, reviewed; its review changed product code (`S06-review-report.md`), so it WAITS for a new full verify.
- **Written, not closed: S07a, S07b, S08, S09, S10, S11, S12a, S12c, S12d, S12, S14, S12b, S13a, S13b, S13c, S13, S15, S16.** All of it, with
  S06's review, is in `unfinished.patch.gz` beside this file: the whole tree of the track against main `cc4631227`. To get it:
  `git checkout -B tui08-joined cc4631227 && gunzip -c unfinished.patch.gz | git apply --index` (copy the file out of the tree first).
- Not written: S16b, S16c, S17, S18.

## What was run, what not
- Joined tree, 24 December: migrations 5980 to 5983 on an empty database, typecheck, lint, check, 1,353 component tests, 1,035 tests of
  billing, signup, contracts, alerts, platform tables: green. NOT RUN there: isolation, sign-in, restore, the two browser journeys.
- Shared full verify on ed3991837 (S05 to S09, S11, S14): one red, main's own speed test; the chain session's ruling is in
  `autobuild/reports/TUI08S05.review.md`. It does not cover S06's repairs.
- Reviews with real runs, by agents that did not build, their repairs in the patch, their reports in the patch's `autobuild/reports`:
  DONE for every step. Reviews running when a session ended are lost: start them again by `review-rule.md`.
- In the patch, ALL built and independently reviewed: every step, 5984, 5985, 5986 (signup), the overdue clock (`nothingOwed`),
  nothing sent for another user, both browser journeys (alone 28 to 30 s; first cold run 39). No review is owed before the full verify.
- The patch (tree 6ca554416) had a GREEN full verify (85,818 passed) and a green K1 on the chain's machine; K1 is red on ours by time only.
- The stronger model read it (STRONG-screens.md, STRONG-server.md). ALL its repairs are built: customer pages (reviewed twice, a third
  reading of the sign-up page running), staff pages, server (5988) are IN `unfinished.patch.gz` now; payments (5987) in
  `second-reading-payments.patch.gz` (against the green tree 0429074ed: join by hand, DECISIONS and the lists of functions conflict).
  Reviews of staff pages, server and payments RUNNING at 21:40; BRIEF-E (reopen a closed workspace, 5989 if needed) being built.
  Then join, release steps 5980 to 5988/5989 in RUNBOOK, one more full verify, land the steps in plan order.
- **Repair of the trial limits (server, found by S06's review):** `trials.offers.save` and `plans.save` stored JSON as a string, so limits of an
  offer never held; now stored readably, missing guards filled by the server, migration 5984 repairs stored rows. It lands as a named change
  at a pause (S06's guard forbids server code). Running trials on a repaired offer get their limits at the migration.
- Nothing was ever checked against the real Stripe: only against Stripe's written pages and the stand-in `tools/stripe-mock`.

## Next, in this order
1. Finish the reviews in the joined tree (one worktree each), join their repairs.
2. Run what never ran, the journeys too (`e2e/admin/plans-billing.spec.ts`, `e2e/plan-and-settings.spec.ts`; at most 30 s each).
3. ONE full verify on the joined, reviewed commit. Product code changed after it needs a new one.
4. Land the steps one by one in the plan's order (`ab.mjs next`, place the step's files, report with the Verify line, `gate --wait 540`,
   review report, gate). S06 first.
5. S16b, S16c, S17, S18, closing. First load: main 318.81 kB, at most 2 kB more.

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

## Release rule (for the pull request's Deploy line, word for word)
**Migrations 5980 to 5986 first (and 5984 again after the last old server stopped), then the new code; once they are applied, no old server keeps running.** What an
old one can still do wrong and the three queries for the day after: `docs/RUNBOOK.md`, "Release migrations 5980 and 5981" (in the patch).
**No real customer may pay through signup or subscribe before these repairs are in main and read on the stronger model.**
No bank debit at Stripe (1.TUI08-2); refunds are made by hand (1.TUI08-1, 1.TUI08-3, 1.TUI08-4).

## Traps
- `ab.mjs`: `pause` BEFORE the closing gate, else the next step is issued at once and `replan` refuses. Plan, briefs and `protect` paths
  are guarded while a step is open. Nothing heavy beside a gate.
- Test databases that saw an earlier 5980 to 5983 must be dropped and rebuilt (`pnpm db:setup`, `pnpm db:migrate`).
- `docs/DECISIONS.md` conflicts: keep both sides. `world.ts` and `whole.ts` in `packages/server/test/isolation` are main's, whole.
- Commands: `pg_ctlcluster 16 main start`; `node autobuild/ab.mjs status`; `next`; `gate --wait 540`; `pnpm verify`.
