# Bundle 24: review of the joins (head 76b8d6f6cf on main a41261b5da)

Read only: no test, build, database or server was run. All nine branch heads are in the bundle.

Verdict: nothing must be fixed before landing. The join lost no product code.

## Findings

1. SHOULD. `packages/server/test/billing/ended-unpaid.test.ts:327-345`. Keeper-58's own case was dropped
   for TUI26's. Keeper-58's let one day pass between the debt and the end, then 13.1 days, so it proved
   that the days run from the debt. TUI26's lets 0.01 day pass and then 14: it is green whether the days
   run from the debt or from the end. `docs/DECISIONS.md:22363` and F-KEEPER58-2 in
   `autobuild/FINDINGS.md` still say that a case of its own proves the former.
   Repair: in TUI26's case line 334 `passes(1)`, and line 343 `passes(paid ? 14 : 13.1)`.
2. NOTE. `autobuild/FINDINGS.md:1284`: TOF1-F2 is OPEN, but keeper-55 repaired that very test
   (`ended-sweep.test.ts`, the row `billing.ends_pass`) in this bundle. Repair: mark it closed.
3. NOTE. `autobuild/archive/TOF1A/plan.json` and `autobuild/handoff/TOF1/second/plan.json` carry a
   `commit_trailer` that names an AI model with its version, and the plan files name model tiers. Files on
   main already do so, and CLAUDE.md does not forbid it. Repair only if the rule is meant for plan files.

## The picker's repair (276fdda865), read in full

Correct; no loss of access control found. The press asks the server anew; the note of the sign-in is no
longer kept in the history; a change of person is noticed before the way on; the address still passes
the one guard for outgoing addresses. Without an answer the company's page opens without the note, so a
later sign-out there does not end the platform's session: written down and tested.
The network page's removed sign-out button leaves no use of its text.

## What was compared

- Every file changed by more than one branch: FINDINGS, KEEPER52.review, ARCHITECTURE, DECISIONS,
  KPI_LOG, RUNBOOK, contracts/permissions.md, config delegation-check.ts and its test, db contract.ts,
  en.json, ar-XB.json, permissions delegation.ts, index.ts and placed-change test, publishing.ts,
  ended-unpaid test, publish-delegation-places and publish-ordinary-admin tests, contract-frozen.json.
- Files changed by one branch only are the same as in that branch. No file changed that no branch changed.
- Keeper-54 contains keeper-52; the files both changed are keeper-54's, apart from DECISIONS.
- Catalogs compared key by key three ways: 112 changes each, no clash, none lost, no doubled key. The four
  removed keys have no use left.
- All 54 frozen hashes match their files.
- One new migration (4200). It replaces no function and no other file has its number.
- Invitation, sign-in and roles: TOF1's joining asks keeper-54's wider rule at both looks, and uses main's
  `recordJoining`. TOF1's merge of main was read for `instance.ts` and the signup pages.
- TUI26's `isOver` beside TOF1's billing changes; keeper-47's store beside all others; keeper-56's removed
  helper has no importer left. `signup.terms` has its assistant rule and stands in the lists of procedures.
- CLAUDE.md: no secret found, no skipped test, no raw tenant connection in product code found.
- `export-columns.ts` was changed by none of the branches.

# Second reading: 76b8d6f6cf to 824674e6d6, and the merge 6be1d716a3

Read only: nothing was run. Verdict: one point must be fixed before landing. The joins lost nothing.

1. MUST. `tools/checks/test/ci-workflow/ci-workflow.test.ts:599` still expects `'timeout-minutes': '30'` for
   the job `tests`; both copies of `ci.yml` say 40. That test compares every key of the workflow, so it will
   be red. Repair: `'40'` on that line. Nothing else of the workflow changed: no right, secret, command or part.
2. SHOULD. `docs/HOWTO.md:1930` still says that a part has 30 minutes. Repair: 40.

- Main b5cbac3672: every file both sides changed keeps both sides. Every caller of `createHook`, `rotateHook`
  and `rotateEndpointSecret` passes the check; the renamed cookies have no reader left under the old name
  outside a local http site. TUI01's picker and TOF1's signup read no cookie name. TOF1's joining and its
  undoing call `clearLeftRoles`, whose arguments are unchanged and which now closes open approval tasks too.
- Keeper-57: assertions are the same; waits and limits are longer. The generated lives are others, as many.
  `throwaway.mjs` changes only what the local server logs, behind the unchanged guard (this machine, port
  5432, `erp_*` only). `testing.ts` changes a waiting time. The new emptying of tables runs only in a scratch
  database. Statement text is logged, parameter values are not; GitHub's test jobs hold no secret.
- Finding 1 and finding 2 of the first reading are closed.
- fdfe273a72 was merged meanwhile (6be1d716a3): besides documents it brings one number in
  `autobuild/steps/tui02-checks.mjs`. TUI26's plan, spec, review, state and kpi files were kept, rightly.
  That merge commit also rewords the comment in both copies of `ci.yml`.
