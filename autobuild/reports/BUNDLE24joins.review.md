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


# Third reading: the merge 76bd87f353 (chain E's bundle 6, 5ce7e44a1a)

Read by commit, parents 7b9de80783 and 5ce7e44a1a, base b5cbac3672. Nothing was run.

**Verdict: nothing must be fixed before landing.**

Findings of the second reading: both closed in 7b9de80783 (`ci-workflow.test.ts` expects 40, `docs/HOWTO.md` says 40 minutes).

## The join
- 22 files were changed by both sides. No line of either side is lost except one pair in `autobuild/steps/tui02-checks.mjs`, where the two readings of the same commit (327.82 and 327.83 kB) became one. No conflict marker is left.
- Files changed by one side only equal that side.
- Catalogs, by key: 112 keys of our side and 138 of theirs in each language; no clash, loss or duplicate.
- All frozen hashes match their files; `tenancy.md` has its CONTRACT line of the merge.

## Who may give, take or publish a role
- Bundle 6 changes no rule: nothing of it is in `packages/permissions`, `packages/config/src`, `packages/server/src/delegation.ts`, `procedures/` or `auth/`. Those files equal our side, so members, invitations, joining, directory sign-in, portal users, publish and rollback ask the same rule as at the second reading.
- Its changes here are two texts (`exceeds`, `exceedsRole`), a link and a refresh of "Check access" in `members.tsx`, and the version a rollback expects.
- A rollback of a stale version is answered before the texts of refusals; any other refusal still goes through `refusedRoles` with the names of fields. `exceeds_own_rights`, `field_opened` with and without a field, and `role_still_held` each have a text and a screen.

## Functions and migrations
- `offer_get` (4200) and `hostnames_leaving` (2091) are both in `contract.ts`, `platform-api.ts`, the client role's list, the isolation inputs and both isolation tests. Each is a new function and replaces none; neither needs the other, so both orders work, on an empty database and on one that is past 5997.

## Findings
1. **Should** (`packages/server-admin/src/auth/subscription-end.ts:58-71`; shown by `apps/admin/src/views/tenants/overview.tsx:268-271` and `billing-facts.tsx:77-89`): a workspace that staff delete before its last day, and whose deletion holds in the phase `names`, is shown as "Kept until <a day to come>" in the overview, the billing tab and the delete dialog, while its data is gone. The window existed before for the length of the last phases; with 2091 it lasts until the hosting has given the names up, which can be hours or longer. Only the words are wrong: reopening is refused and its sentence is right. Repair: `endOf` leaves `keep` out once the removal has begun (`removalBegun`), with one test in the phase `names`.
2. **Note** (`packages/i18n/locales/en.json`, `builder.roles.refused.exceeds_own_rights`): a publish can now be refused because of where the holders of a role are, and this text does not say so, while the members' texts do since bundle 6. Repair: the same half sentence there.
3. **Note** (`docs/DECISIONS.md:22401`): it says that `MEASURED` has 327.82; after the merge it has 327.83.

## The phase `names` beside the end of a workspace
- `removalBegunSql`, `removalSealedSql`, `reopen.ts` and `pastLine` name it. 4534 and 5991 do not, but also read `filesRemoved`, which is set before the phase; no effect, as known.
- The days of a deletion and the alert about a stuck one look at `queued` deletions only, and this one stays `running`; it has an alert of its own after 6 hours.
