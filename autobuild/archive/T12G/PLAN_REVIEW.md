# Plan review notes, track T12G

Answers to the warnings of `node autobuild/ab.mjs validate`:

- No step of kind "harden": T12GS05 is the security pass of this track (kind `integrate` because it
  also joins the pieces and writes "Plan changes needed"); it reads every review report, repairs
  what is open with a test each and writes the threat-model section. Every build step that changes
  sign-in, permissions or isolation also has its own independent opus-high review.
- The last step is "docs", not "accept": the documents (Q12.88) need the readings that the
  acceptance gate of T12GS06 writes, so they come after it (as in tracks T12A and T20A).

Planner's notes:

- Fable is not used in this chain. Every review the spec marks "Fable" (T12GS01, T12GS02, T12GS03,
  T12GS05) runs on opus at high by an agent that did not see the work; T12GS03 was split into
  T12GS03a (the grant and the frozen clauses, sonnet) and T12GS03b (the reader, opus), both so
  reviewed. Each writes its `Fable owed:` line.
- Requirements dropped by the owner on 9 December 2026 (Q12.74, Q12.75, Q12.76, Q12.79, Q12.80,
  Q12.81, Q12.82, Q12.83) are left out of `plan.requirements`: nothing builds them, and the plan
  check requires a covering step for every listed id. Q12.85 (the page) is listed as deferred and
  covered by T12GS07's check that its rows are in `autobuild/UI_DEFERRED.md`.

## Round 1

Applied:
1. S03a: the isolation probe (`packages/db/src/isolation-probe.ts`, `forbiddenBy`) allows exactly SELECT and INSERT on both audit tables; its test expects only UPDATE from the planted `grant select, update` and gets a SELECT-only case. Both files are in Owns, the probe, fleet and isolation tests are in the checks, and the brief asks for a DECISIONS line.
2. S03a gains `pnpm test:logs-v2` and the two `*.slow.test.ts` dated tests; S03b gains `pnpm test:logs-v2`; S06's `--only` gains `test:split,test:logs-v2,logs:slow`. All three suite ids exist in `tools/accept/suites.json`, and the script and test files exist.
3. S03a now runs at sonnet medium; its opus-high review stays.
4. S02: `jobs.retry` always goes through `staffTenantDb(…,'job_retry')`. The five moved files must not name a tenant opener even in comments, and the grep does not skip comments. Only `requestRun` and `cancelRun` (`tenant.restore.cancelled`) log through their own change, and both rows are proven. Every exempt entry is a file plus an exact expression. The request paths through background folders are named (`isolation.run`, `fleet.health`, `tenantRestore.*`). The default opener of `applyUpgrade` is listed with its reason. `tools/seed` is protected and `applyUpgrade` stays call-compatible.
5. S02: `TenantNotFoundError` is rethrown unchanged, so tenant_gone and discard answer as today. `test/jobs.test.ts` is protected and unchanged.
6. S02: `staffTenantDb` takes a role parameter, and each site keeps today's role (client: tenantConfig, upgrades, applyUpgrade; admin: export, audit, jobs, recordStorage). `logged.test.ts` asserts the role.
7. S03b: `staffName` is resolved per staff id across the page (the newest `staff_access.*` row with a name, else the newest `tenant.staff_access` name). A test checks that a staff-written config change row carries the name.
8. S03b depends on T12GS02 and T12GS03a.
9. S03c (split from S03b, see 11): `authorizeProcedure` is extracted from `rpcStage`. `/api/audit/export` is mounted in `app.ts` with the same deps, after `/api/auth/*` and before the `/api/*` fallback. `app.ts` is in Owns and the plan check greps it.
10. S03b: `audit.log` is added to the exclusions in `packages/server/src/testing.ts` and in `ensureStandardPlan` of `packages/server/test/billing/support.ts`; both files are in Owns and checked.
11. Split: S03b keeps the reader, the feature key, `audit.list`, the masking and the isolation input. The new S03c (opus high, opus-high review, depends on S03b) holds the gate extraction, the export route and `audit-export.test.ts` with the 365/366/367 cases, formats, the `audit.export` row and neutralising. S04 and S05 depend on S03c.
12. S01: the redeem asks `handoff_staff_allowed` again after `createSupportSession`; on false it deletes that session and answers 404 without a cookie. A seam test covers it, and the check requires two calls in `handoff.ts`.
13. S01: a `- T12GS01:` DECISIONS line records that the function has no tenant argument and why that is safe; the check greps for it. S04 asserts that B's support hand-off id, asked from A, gives a single boolean.
14. S01 lock test: `setRole` is raced in both orders. The two-starts case is asserted through `pg_locks` by pid (both ShareLocks granted at once, retried), not by timing. The signature is `createSupportHandoff(tx, context, input, token)` and it writes the `staff_audit` row.
15. S05: the builder does not run `test:e2e` (it stays a gate check). The flow uses `tenants.write`. The disabled refusal comes from `endSupportAccess`. The THREAT_MODEL line states the window after item 12. No ARCHITECTURE line is removed (checked). `kpi:k2` and `kpi:k4` checks are added (1800 s). The review is scoped to the S04 and S05 diffs and the seams, reading but not redoing the earlier reviews.
16. S07: the false ARCHITECTURE lines (~145, ~5818-5819) are rewritten in place under a capped-removal check (at most 4 lines), with `! grep -q 'may only insert into .audit_log_v2'` and a grep for the old roles-table wording. Verdict cells use the words of `docs/acceptance/suites.json`, with seconds in another cell. The step has `skip_verify: true`, a `pnpm check` check and review null.
17. S04 has review null. S05's builder checks S04's diff (B's rows proven before each "no B row" assertion, a test for every repair; a report line `S04 check:`), and S05's review covers S04's repairs.
18. S06 runs on haiku at medium.
19. S03b gains `pnpm kpi:k2 --gate` (S03c too).
20. Every step that adds a test file reports `Wall times:` (target at most 20 s, 30 s for `start-lock.test.ts`); the S01-S05 checks grep that line. No check caps the verify total.
21. Every brief says that each choice the builder makes is one DECISIONS line.

Declined:
- S02 to sonnet: it stays at opus high, because it is a tenant-access seam with many call sites, each with its own role and error answers.
- A check capping verify at 950 s: it would tighten a limit, and the owner's rule of 18 December says verify time limits never pause a track.
