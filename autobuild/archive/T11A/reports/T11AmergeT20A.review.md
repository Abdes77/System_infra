REVIEW: PASS

# Independent review: T11A merge of main (T20A), merge commit a79863142

Reviewer: a Claude that did not see the merge work (docs/REQUIREMENTS.md section 12). Branch
`claude/final-build-t11a`. Parent 1 = 1ab8e10d (T11A), parent 2 = a4b11da4 (main, T20A), merge base
b1021351c. Nothing was changed, staged or committed by this review except this report.

## Findings

1. **None (High/Medium).** No defect found; no fix made.
2. **Low (test coverage, no change).** No test plants `portal.user.invited` events in both outbox
   tables at once (the 24 hours after a database's flag moves from `legacy` to `v2`). The code is
   right for that state by construction (`OUTBOX_SOURCE` is a `union all` of both tables, and the
   switch, `packages/db/src/logs-switch.ts` / online step `1150_logs_switch`, copies audit rows only,
   never outbox rows, so an event is in one table only), and each single-table state is proven by
   the existing tests on each flag (see mutation checks below). Optional follow-up, not a defect.

## 1. `resendInvitation` (packages/server/src/procedures/portal-users.ts)

- Against main (a4b11da4) the only code change is the `from` clause: `tenant.outbox` became
  `${OUTBOX_SOURCE} o`, with the same predicates (`tenant_id = $1::uuid`, `topic = $2` =
  `portal.user.invited`, `payload ->> 'portalUserId' = $3`, `created_at > now() - interval '24
  hours'`), same parameters `[tx.tenantId, INVITED_EVENT, id]`, same limit
  `PORTAL_INVITATIONS_PER_DAY = 5` with `>=`, still inside `commitChange` `apply` after
  `lockedRow(tx, id)` (the row lock that serialises concurrent resends).
- Double counting: none. `OUTBOX_SOURCE` (packages/db/src/logs.ts) is `outbox_v2 union all outbox`
  with no twin test, which is correct because outbox rows are never copied between the tables
  (only `insert into tenant.outbox_v2` outside tests is `commitChange` via `logTables`; the switch
  copies audit rows only).
- Tenant binding: the outer `o.tenant_id = $1::uuid` is bound to `tx.tenantId`, applies to both
  arms of the union, and both tables are `tenant_fn.protect`ed (forced RLS on
  `app.tenant_id`; 1122_outbox_v2.sql protects the parent and the default part). `erp_client`
  holds `SELECT` on `outbox_v2` through the schema `tenant` default grants, as on `outbox`. No
  platform/tenant join; satisfies CLAUDE.md "Data".
- Mutation checks (temporary edits, reverted with `git checkout`): count from `tenant.outbox` only
  with `LOGS_TEST_FLAG=v2` -> 2 tests of portal-users.test.ts fail (`resendInvitation` limit and
  the concurrent case); count from `tenant.outbox_v2` only with the default `legacy` flag -> the
  same 2 fail. So the tests prove the count on each flag.

## 2. T20A tests now reading AUDIT_LOG_SOURCE / OUTBOX_SOURCE

`git diff a4b11da4 a79863142` of packages/server/test/portal/{containment,session,signin}.test.ts and
packages/server/test/procedures/portal-{settings,users}.test.ts changes only imports and the `from`
of 11 queries (`tenant.audit_log` -> `${AUDIT_LOG_SOURCE} a`, `tenant.outbox` -> `${OUTBOX_SOURCE}
o`); every `where`, `order by`, selected column and `expect` is unchanged. Reading a superset makes
absence assertions stronger and exact-equality assertions no looser; with the flag of the run all
rows are in one table, so the tests prove on each flag what main's proved on `legacy`. No raw log
table name is left in those files.

## 3. docs/contracts/tenancy.md (frozen)

- The merged file (sha256 7f98873b…) equals the conflict-free `git merge-file` of T11A's 4316446a…
  and main's 1ccc94d9… over the merge base 763a7c4e….
- Checked mechanically: the changed lines merge-vs-T11A equal exactly base->main (T20A's §6.4, §7.4
  and the three §9 helpers), and merge-vs-main equal exactly base->T11A (§1.4, §1.5, §1.7 part 11
  sentences, the §2.3 paragraph on `audit_log_v2`/`outbox_v2`, §5.1-§5.4 part 11 text). Both sides
  word for word; no text written by the merge.
- Consistent with code: §5.1/§5.2 (`logTables`) match logs.ts and the write path; §1.4 grants match
  1122; the portal clauses are untouched by T11A code.

## 4. docs/DECISIONS.md

- New merge line `7f98873b… | merge of: 4316446a…, 1ccc94d9…` follows HOWTO "How to change a
  frozen contract" 3 (real git merge, parents hold the two recorded hashes, neither hash a parent
  elsewhere).
- df6f6567… (merge of 997d572f…, 763a7c4e…) and 4316446a… (merge of df6f6567…, c87a38a0…) are now
  change records with clause, reason and this review, because main's 82798dd0… and 1ccc94d9… name
  763a7c4e… and c87a38a0… as parents (a hash is a merge parent once). Same treatment as the
  reviewed precedents (T11A merge of T06A, T20AM5); `tools/checks/frozen.mjs` unchanged.
- Verified their "text unchanged" claims: 4316446a… is the clean three-way merge of df6f6567… and
  c87a38a0… (merge-file, 0 conflicts, same hash); df6f6567…'s one conflict (§5.1) was resolved as
  T11A's §5.1 with T06A's change-log/feed.ticks sentences inserted unchanged, as its reason says.
  Clauses (§1.9, §5.1; §3 rows and §5.1) name the merged-in clauses correctly.
- The "T11A merge of main (T20A, …)" lines (conflicts, suites, frozen, log tables, verify)
  describe what the diffs show.

## 5. Acceptance suites

- tools/accept/suites.json: all 79 suites of both parents present; every limit equals its parent's
  value (T11A's `kpi:logs` 370, `logs:slow` 45, `test:logs-v2` 40, lowered `kpi:k4` 340, `kpi:k6`
  220; main's `portal:signin` 60, `portal:containment` 60, lowered `rehearse:recovery` 60,
  `billing-stage:matrix` 60); no limit above the lower of the two parents; `kpiSteps` identical.
- docs/acceptance/suites.json: main's readings plus fresh passing readings of the five suites,
  each inside its limit (230.2/370, 10.8/45, 18.4/40, 12.1/60, 7.2/60).

## Commands and results

- `pg_ctlcluster 16 main start` (already running); `pnpm db:setup`: ok.
- `pnpm test packages/server/test/portal packages/server/test/procedures/portal-settings.test.ts packages/server/test/procedures/portal-users.test.ts`: 10 files, 149 tests passed.
- Same with `LOGS_TEST_FLAG=v2` (honoured by tools/db/global-setup.mjs `setTestLogsFlag`): 10 files, 149 tests passed.
- `pnpm test:logs-v2`: 11 files, 83 tests passed.
- Mutation runs described in 1: each failed 2 tests as expected; source restored, tree clean.
- `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest`.
- `node tools/checks/log-tables.mjs`: `log-tables ok: 3166 files`.
- `node tools/accept/run.mjs --check` and `--check --extras`: `accept: suites.json ok` (both).

## Changed frozen files

- `docs/contracts/tenancy.md` (merge line 7f98873b…; change records df6f6567… and 4316446a…)
