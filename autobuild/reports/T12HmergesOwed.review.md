VERDICT: APPROVED

Owed review on Fable of the five earlier joins of main into track T12H, judged as the code stands at head
`c1534cfb0c`. Reading only: no test suite ran, no database was asked or written, no file but this one changed. For
each join I read `git show --remerge-diff`, the repair commits behind it and the code at head, and only then the
join's report and its earlier review. No MUST. One SHOULD of the track's own (finding 1), five LATER, two faults
that main has too (by number, area and severity only).

## The joins

**Main 5067f0a71 (`3f606898a7`, review `1f0ebe1598`).** The eight conflicts are resolved with both sides kept.
`purge.ts`: main's new `closeTenantToChanges`, `closeTenantUnless` and `tenantRowsLeft` go by `reachStatement` and
`reachTransaction` (`tenant-db.ts:548`, `:574`), never by `openTenantPool(..., 'admin')`; `keep` is asked once
(`ran = () => asked`), and a `TenantReachOffError` passes `provedOpen` as "not proven" and reaches the tick
(`purge.ts:216-221`, `lifecycle/tick.ts:419`). `migrate.ts`: main's lock holder and the track's rights are joined,
`requireLock` now comes before `lockReach` in `applyFile` (`migrate.ts:447-451`), and `ensureMetaTables`,
`readyInStateB` and `reachPass` take the holder in the files' run, the generated phase and the replay. `fence.mjs`
keeps `erp_ops` among the roles the fence names (`tools/standby/fence.mjs:14`). Main's openings that came as
`getTenantDb(id, 'admin')` in tick code (`postedDocuments`, `documents.ts` reads, `restore/deleted.ts`,
`signin-rules.ts`) are bare handles at head and run inside `withTickReach`; the one left with the role named,
`lifecycle/documents.ts:243` `countPosted`, serves the request `tenants.delete` only (step T12HS09a). §2.5 "the same
two roles" for `close_tenant_writes` fits `1136_deletion_mark.sql:50` and the follow of `erp_ops`. All 54 hashes of
`tools/contract-frozen.json` match (`node tools/checks/frozen.mjs`, run now).

**Main 13d894911 (`b1a85b39d0`, repairs `08459bfcbf`).** The check of `erp_ops` moved from `role-safety.ts` to
main's new `role-check.ts`; I compared `CHECK`, `MEMBERS`, `OPS_CHECK`, `opsReason`, `reasonOver`, `ORDER` and the
`wrong-role` rule of the track's file before the join with the head: nothing is lost, and main's time limit and
side-by-side look are kept. `env.ts`: `commandEnv` counts both the `OPS_*` names and main's regional names, as §4.1
words it; `loadOpsEnv`, `tenantUrlOf` and `platformUrlOf` never read a plain name for `ops`. Regions: `isStaffSide`
(`region-sweep.ts:43`) lets `admin` and `ops` past every list, the guard asks `client` alone (`tenant-db.ts:250`),
and `erp_ops` never calls `database_region`, so the six functions of §1.7 are enough (`grants.test.ts` `LEFT_OUT`
is honest). The questions of a deletion that main added (`openRefundsOf`, `sealedByDeletion`, `standingOf`) open by
the reach and let `TenantReachOffError` through. `purgeTenant` of the test helpers tries the other role only after
a 42501.

**Main e7da8fba17 (`e944db08f0`, review `872ccf32ea`).** Four small conflicts (two list entries of
`exports.test.ts`, an import, two counts). The one change in product code is `procedures/reopen.ts:98`,
`topics: 'staff'`, which the track's split of role and topics needs. The counts of the alert rules were added up
again, not loosened. What the request `tenants.reopen` does in a tenant database is findings 3 and 4.

**T12HS06 and main 5656e4d24 (`acd75e9c33`, `bc04843d8a`, repairs `9d7263cd55`, `ee31ed9343`).** Both error codes
and both import groups are kept. The four archived files of TUI08 that the earlier review found overwritten are
main's again: `git diff --no-renames 2efc83bb8f HEAD -- autobuild/archive autobuild/specs autobuild/kit docs/design
docs/plan` is empty. `2001_portal_links.sql` names no role; `restore/links.ts` writes through the handle of the swap.

**Main 44b7b2e62 (`d250216231`, joined by `7c11b0711d`, repairs `750d11c39c`).** `apps/admin/src/api.ts` sends the
request id and the staff task together and keeps the page's id over every repeat. The money of a deletion:
`mayHaveFunds` and `settleFunds` (`lifecycle/open-funds.ts:44`, `:60`) pass `TenantReachOffError` on, `isFailure`
takes Stripe's errors only, and the closing transaction asks `fundsUnsettled` again as the role of the reach.
`4580_ads_funds_narrowed.sql` is right for state B (see finding 1 for state A). `own-tenants.ts` is rightly gone
with the query it narrowed.

Across all five: 23 files differ from main 2efc83bb8 without a commit of the track outside a merge having touched
them; I read each difference and each is the reach, `erp_ops` in a list of roles, or a test of it. `tools/checks`
`ops-role`, `migrations`, `region-sweeps` and `db-access` pass (run now, they ask no database). Every tenant
migration that names a staff role is in `namedStaffRole`.

## Findings

### 1. SHOULD (track's own): in state A a role `erp_ops` that is not safe keeps what a file narrows

`packages/db/src/ops-reach.ts:577` (`followInFile`) and `:634-648` (`passOnce`). When `reasonNotToGive` answers a
reason (`erp_ops` has a member, a setting of its own or may create; or `erp_admin` is not a plain role), both
return before `writeRights`: nothing is given, and nothing is taken either. The same at `:578` when `erp_admin`
lost usage.

Sequence, by reading: (1) a database in state A where `erp_ops` passed the check once, so `erp_migrator`'s default
privileges name it (`:408`); (2) `erp_ops` stops passing, for instance a console makes a login a member of it;
(3) a file arrives that makes a table and narrows it for the staff role, `4105_ads_funds.sql:36` by name or, as
every new file must, through `staff_reach.staff_role()`, which is `erp_admin` in state A. The default privileges
give `erp_ops` all four verbs on the new table, the file takes `UPDATE` and `DELETE` from `erp_admin`, and the
follow that would take them from `erp_ops` is skipped. `4535` and `4580` take from `staff_role()`, so in state A
they do not reach `erp_ops` either. Result: the role that the run itself calls unsafe holds `UPDATE` and `DELETE`
on the insert-only ledger `tenant.ads_funds` (and, for a database migrated in that condition, `DELETE` on
`payments`, `payment_refunds`, `rt_invoice*`, `period_locks`) beyond `erp_admin`, against §1.7 "no less and no
more". The warning says "nothing was given to it" and does not name what it holds beyond. This process does not
use the role then (`reach.ts:253`, `holdsAll`), so the harm needs somebody who signs in as `erp_ops`; row security
still binds it.

Not covered: `packages/db/test/ops-role/reach.test.ts:349-367` (`getsNothing`) migrates a database in which the
role never was safe, so it has no default privileges; `narrowed.test.ts` runs with a safe role.

Repair wanted: a refusal to give must not be a refusal to take. In both places, when the reason is not null, still
run the statements for the rows of `compare` whose change is `beyond` (a revoke is safe whoever the role is), or
at the least name each of them in the warning. A case beside `narrowed.test.ts`: role safe, then given a setting,
then `4105` applied; `erp_ops` holds `SELECT, INSERT` on `tenant.ads_funds` and no more. A step of the track that
is still open should own it (T12HS14 or T12HS15b).

### 2. LATER: the audit entry of a rebuild names `admin` for a write made as `erp_ops`

`packages/jobs/src/rebuild.ts:114-115`. With `tenantRole: 'reach'` (`restore/engine.ts:716-721`,
`tools/jobs/rebuild.ts:140`) the change is committed as the role of the database's reach, and its audit detail and
the event `jobs.rebuilt` say `role: 'admin'`. Repair: write `reach` there, or the role the database answered.

### 3. LATER, open and assigned: a running deletion without its mark keeps staff from opening the workspace

`packages/server-admin/src/procedures/reopen.ts:39-42` (`BEGUN`, `o.state = 'running'`). Unchanged since the review
of the join of e7da8fba17; the repair (count it as begun only while a lease holds it) is in
`autobuild/steps/T12HS09b.md:76-79`.

### 4. LATER, open and assigned: one failed call of `sendWaitingEvents` keeps the other from being sent

`packages/server-admin/src/procedures/reopen.ts:96-99`; in state B the second call fails with 42501 and is only
logged. In `autobuild/steps/T12HS09a.md:68-70`.

### 5. LATER, open and assigned: an online run gives `ensureMetaTables` no lock holder

`packages/db/src/online.ts:110`. The rights are still written under `lockReach`, so two runs cannot interleave; in
`autobuild/steps/T12HS16a.md:26`.

### 6. LATER, order of release: main's requests that open a tenant database as `erp_admin`

`procedures/advertising/funds.ts` (six procedures), `procedures/audit.ts:96`, `procedures/export.ts:54`,
`lifecycle/documents.ts:243` through `procedures/delete.ts:134`, `restore/engine.ts:309` (`asRequest`). In a
database in state B each fails with 42501 at `writeAccessRow` (`tenant-access.ts:82`), before Stripe or any other
effect, so nothing is half done. Each has its step (T12HS08b to T12HS11); no hosted database may change its state
before them, which is what T12HS16a and T12HS17 have to hold.

### Faults that main has too (details in the final message)

- M1: the staff worker and the alarms of advertising money. Low.
- M2: a deletion's question whether an earlier deletion sealed the tenant. Low, by reading only.

## Contract wording against the code

- **§1.7.** The six platform functions equal `PLATFORM_FUNCTIONS` (`ops-reach.ts:37-44`). `USAGE` on
  `staff_reach` and `EXECUTE` on `state()` alone equal `0000_staff_reach.sql`. "Every migrate run makes it so, in
  the transaction of each file and once more at its end" holds while the role is safe; finding 1 is where
  "no more" fails. "(every database is)" in state A is true of hosted databases; a local target flips by itself
  when `OPS_REACH_GATE` is `open` (`migrate.ts`, `flipsByItself`), which T12HS16b is to write into the clause.
- **§2.5.** `EXECUTE` for the two roles on the purge, restore and closing functions fits the migrations and the
  follow. The sentence on `staff_reach.staff_role()` is the other reviewer's (merge 8, `4581`); I read only that
  the function exists and is the migrator's alone.
- **§4.1.** Fits `env.ts:60-62`, `:124-128`, `:236-266` and `:323-343` word for word: the five names, the regional
  three, the local `dev` target, `opsConfigured()` on the environment as it is. `reach.ts:128-136` (`opsAddressed`)
  is stricter than the clause in one place and rightly so: the local address of `erp_ops` counts only when every
  address that is set leads to this machine.

## Not verified

- No test ran: the cases the repairs added (`narrowed.test.ts` for 4580, `left-out.test.ts`, `signal.test.ts`,
  `task-pending.test.ts`) are unproven by me. Finding 1 is by reading and was not reproduced on a database.
- State B on a real database, the standby switch with `OPS_*` addresses (T12HS15c) and the browser suites.
- Merge 8 (`d139ddcc9e`, `c1534cfb0c`) and step T12HS08b (`e1872c0eaf`): not mine. Where the head's text is
  theirs (`4581`, the restore rule, `procedures/payments.ts`) I did not judge it.
- `docs/DECISIONS.md` line by line, the plan files and KPI files of the joins.
- Whether `git merge-tree` gives the same automatic merge as the earlier reviews found: I relied on
  `--remerge-diff` and on the comparison of the head with main.
