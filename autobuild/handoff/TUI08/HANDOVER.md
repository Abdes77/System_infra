# TUI08: hand-over (24 December 2026, 09:15 UTC)

Track "Plans, trials, billing, limits and module settings". Branch `claude/final-build-tui08`; chain session D
gives the word for merging main at the end and for the pull request. Rules: `autobuild/CHAIN.md`, `CHAIN_D.md`.

## Where it stands
- Closed, reviewed, pushed: S01 to S04. S05: built and reviewed; its review's repairs wait for a full verify and the closing gate.
- **Written, not closed: S06, S07a, S07b, S08, S09, S10, S11, S12a, S12c, S12d, S12, S14, S12b, S13a, S13b, S13c, S13, S15, S16.** All of it is in
  `unfinished.patch.gz` beside this file: the whole tree of the track against main `cc4631227`.
  To get it: `git checkout -B tui08-joined cc4631227 && gunzip -c unfinished.patch.gz | git apply --index`.
  (The patch holds this branch's S01 to S05 too. Copy the file out of the tree first.)
- Not written: S16b, S16c, S17, S18. S13b and S13c are not in `plan.json` yet: `add-s13bc.mjs.txt` puts them in (repository
  root, build paused, then `ab.mjs replan`).

## What was run, what not
- S06 to S09, S11, S14: reviewed early, component tests green. First full verify with main cc4631227: 84,719 passed, 3 failed. One was a
  real fault, `settings.module.list` (S04) did not check its own context; repaired in the patch, reviewed (PASS), its tests green. The two
  others are time limits (`inbox/ai/kpi`, `intake/decide/speed`: ruling in `notes.md`, S05). A second full verify runs since 09:01 UTC.
- S12a, S12c: independent review with runs (1,206 tests green), three money faults repaired. OPEN: about 20 parts not yet taken
  out one by one to see a test go red (list in `notes.md`, S12c).
- S13a: reviewed twice, 41 parts taken out. Written after it, NOT RUN: a plan in another currency is refused (STRIPE-DEC-6).
- **NEVER RUN: S10, S12d (database part), S12's last part (one main button per state, `billing.status.portal`), S13b, S13c, S16.**
  S12d, S13b, S13c were read by independent reviewers (repairs in the patch), who still have to RUN the tests and take parts out.
- Nothing was ever checked against the real Stripe: only against Stripe's written pages and the stand-in `tools/stripe-mock`.

## Next, in this order
1. Full verify green (only time limits may be red), close S05. The repair of `settings.module.list` lands with the merge of main,
   as a named change (S05's guard forbids `packages/server/src` before).
2. At the pause: merge main (real merge commit, rules in `notes.md`, MERGE), cherry-pick 6517794421 (dialog right to left) unless
   main has it, put S13b and S13c into the plan, measure first load (`autobuild/specs/TUI08/first-load.json`: main's plus 2 kB, never above 350).
3. Run the joined tree: typecheck, lint, check, `packages/db`, billing, billing-stage, signup, isolation, fleet, stripe-mock, the
   browser project, then the two journeys (`e2e/admin/plans-billing.spec.ts`, `e2e/plan-and-settings.spec.ts`; at most 30 s each).
4. Independent reviews by agents that did not see the work, by `review-rule.md`: rest of S12a and S12c, S12d, S13a's last part,
   S13b with S13c. One shared full verify for them, then land the steps one by one in the plan's order.
5. S16b, S16c, S17, S18, closing.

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
**Migrations 5980, 5981, 5982 and 5983 first, then the new code; once they are applied, no old server keeps running.** What an
old one can still do wrong and the three queries for the day after: `docs/RUNBOOK.md`, "Release migrations 5980 and 5981" (in the patch).
**No real customer may pay through signup or subscribe before these repairs are in main and read on the stronger model.**
No bank debit at Stripe (1.TUI08-2); refunds are made by hand (1.TUI08-1, 1.TUI08-3, 1.TUI08-4).

## Traps
- `ab.mjs`: `pause` BEFORE the closing gate, else the next step is issued at once and `replan` refuses. Plan, briefs and `protect` paths
  are guarded while a step is open. Nothing heavy beside a gate.
- Test databases that saw an earlier 5980 to 5983 must be dropped and rebuilt (`pnpm db:setup`, `pnpm db:migrate`).
- `docs/DECISIONS.md` conflicts: keep both sides. `world.ts` and `whole.ts` in `packages/server/test/isolation` are main's, whole.
- Commands: `pg_ctlcluster 16 main start`; `node autobuild/ab.mjs status`; `next`; `gate --wait 540`; `pnpm verify`.
