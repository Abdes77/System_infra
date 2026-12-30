# TUI08: hand-over

**Wake rule (chain D, 25 December 05:19 UTC).** At the first wake after any stop of more than two hours, BEFORE ANY WORK: (1) `git fetch origin`;
`node autobuild/coord.mjs board` and `node autobuild/coord.mjs orders --chain d`; (2) if the track is claimed by another chain, or the branch or a copy
of it (a name ending -b, -e or -f) holds commits that are not this session's: do NOTHING, push nothing; send the chain session two lines and wait;
(3) only if the track is still chain D's and the branch is as it was left: go on from here, first merging main.

Track "Plans, trials, billing, limits and module settings". Branch `claude/final-build-tui08`; chain session D
gives the word for merging main at the end and for the pull request. Rules: `autobuild/CHAIN.md`, `CHAIN_D.md`.

## Where it stands (30 December 2026, 04:50 UTC)
- **In main**: pull request 232, e7da8fba17, head f31e1ecc05, all of GitHub's jobs green, K1 0 leaks in 4,732 cases. The run is archived:
  `autobuild/archive/TUI08/`; what its state file does not say: `NOTES.md` there. After it: one pull request for the first load (docs/DECISIONS.md, "TUI08, first load").
- Merged with main 4117a99956 (93286a7dd0) and ddccbcf63d (f0cb8465d5). What was decided: docs/DECISIONS.md, last section.
- The two reviews of the merge are closed, both by agents of the chain session: sign-in, permissions and isolation (repairs e87bde4a4f), money (repairs 5283e669c8, 00823a1270).
  **From now on any change in `packages/server/src/billing/events.ts` or migrations 5980 to 5989 needs a new look: tell the chain session.**
- Migrations 5981 and 5985 were changed in place; a local database that ran the old text is made anew.
- `--project node` alone runs less than half of the server's tests: always pass `node`, `node-fresh`, `node-isolated` and `node-alone`.
- The last whole verify was on main 8a8fd3a7b (71c6bda77, 25 December): exit 1 in 5,886 s, 116,140 passed, 1 failed: `packages/server/test/procedures/publish-delegation-rows.test.ts`,
  its 5 s limit, a file this track does not touch. Before it: 1b81aec79 three time limits, 33c48b7f0 one.
- Reviews of the steps: `autobuild/archive/TUI08/reports/TUI08*.review.md`; S06: `S06-review-report.md` here.

## Owed and known
- The complete local verify of 5cc3702deb (30 December 2026): exit 0 in 4,537 s, 153,986 passed, 0 failed, 89 skipped. PostgreSQL was down when it was started, so the
  test databases were those of the runs before, not made anew. It counted 154,075 tests in 3,548 files. The baseline in main then (148,053 in 3,367) had 226 names
  that this run had not, all accounted for: 179 isolation cases stand in the other of the two `procedures` files, 47 were renamed or replaced by cases that check the same or more.
  `tools/test/count-baseline.json` itself is still main's: it is made anew from a complete run on the tree that holds pull request 312 and the repair of the change of user.
  **Never merge `tools/test/count-baseline.json` by hand.** At a conflict take main's (in a merge of main: `git checkout --theirs tools/test/count-baseline.json`), then make it anew from one
  complete run on the merged tree, committed and clean: `pnpm verify` (exit 0; its report is `.tmp/verify/vitest.json`);
  `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` (account for every "test lost" first);
  `node tools/test/count.mjs --write tools/test/count-baseline.json .tmp/verify`.
- Another user who became known right behind the drawing was drawn one task late; repaired, and read by two agents: `autobuild/archive/TUI08/reports/TUI08-owner-gap.review.md`.
- "Days left" is the same formula in three places (server `billing/grace.ts` daysLeft, staff `billing-facts.tsx` daysLeftOf, customer `trial.tsx` daysLeftOf); the two pages
  count by the reader's own clock, so a clock behind the server's shows one day more. For TUI26.

Known, not repaired: the badge of a customer says "Active" also while the workspace is read-only; signup does not name the plan of a link (the client has its key only); a cancellation to a day other than the period's end still reads as paid (needs a migration). Nothing was checked against the real Stripe.

## The owner's answers of 26 December: a track of their own, after 232 (chain D)
Orders 974 and 976: access ends on the last paid day, no read-only time; a closed workspace is kept 90 days; later a very limited free version to fall to. Where it has to change:
- `platform_api.billing_state` (0641, 0645): its last rule answers `active`/`ok` when a subscription ended and nothing is owed. It needs a state for "ended", from the end of the period, that is shut.
  Whoever never had a subscription (staff's own, a trial) must not fall under it. Tests: `packages/server/test/billing-stage/state-rules.test.ts`, `packages/server-admin/test/**/subscription-end.test.ts`.
- Readers of that state: `packages/server/src/middleware/{tenant-state,runtime,context}.ts`, `billing/events.ts`, `procedures/billing.ts`, the job `jobs/billing-notice.ts` (its notices say what happens and when),
  `packages/server-admin/src/procedures/{tenants,overrides,trials,reopen}.ts`.
- 90 days: `DEFAULT_CLOSED_KEEP_DAYS` (30) in `packages/server-admin/src/lifecycle/operations.ts`, the notice before the deletion, the texts that say 30 days, REQUIREMENTS section 9. Only for a cancelled one, or for all: board 976 says the older rule "gives way for it".
- Pages: `/billing` stays open for a shut workspace, so that a customer can buy again; its words for an ended subscription; the staff's plan tab.
- A customer who cancels sees his last day before he confirms. Who pays again gets in at once (C59P-2, default built).
Size as judged by the builder of the join: one step of medium size. The free version is separate.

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

- Chain F's repairs 3 add `staffId` to staff inputs with a typed reason: `credits.waive` (`routes/credits/month.tsx`) has only the page's own check here.

## The pull request's Deploy line (the numbered steps: docs/RUNBOOK.md, "The whole release of track TUI08 in its order")
Before: the check 9.TUI08-1 (10) in Stripe's test mode (needs a key). Then: migrations 5980 to 5989 first (without 5989 nobody gets from the list of
workspaces into one); add `invoice.voided` to the events of the Stripe endpoint; new code everywhere; no price change at Stripe until one day
AFTER the old servers are stopped; no deletion and no reopening of a workspace until then; stop every old server; `pnpm db:repair-5984`
(address by the two MIGRATOR_ variables as for the migrations; `--target` is for local databases only); the two read-only queries, again the next day; failed deliveries at Stripe up to the stop; from that day every working day the
query for open payment alerts. Automatic deletion is off for every account until staff switch it on (chain F, in main).
**No real customer may pay through signup or subscribe before these repairs are in main.** No bank debit at Stripe (1.TUI08-2).
Owner's work: `docs/HUMAN_TODO.md` 1.TUI08-1 to -8, 9.TUI08-1. Owner's questions: C59P-1 to C59P-3 (`docs/OPEN_QUESTIONS.md`); C6-1 is answered (above).

## Traps
- `ab.mjs`: `pause` BEFORE the closing gate, else the next step is issued at once and `replan` refuses. Plan, briefs and `protect` paths
  are guarded while a step is open. Nothing heavy beside a gate.
- Test databases that saw an earlier 5980 to 5983 must be dropped and rebuilt (`pnpm db:setup`, `pnpm db:migrate`).
- `docs/DECISIONS.md` conflicts: keep both sides. After merging main: `pnpm db:setup` (new role).
- Commands: `pg_ctlcluster 16 main start`; `node autobuild/ab.mjs status`; `next`; `gate --wait 540`; `pnpm verify`.
