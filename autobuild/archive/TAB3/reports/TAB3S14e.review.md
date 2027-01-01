# TAB3S14e: review of the join with bundle 23 (83cd60b8db)

Model: opus
Since TAB3S14d: commit 2da5dc0f9b joined the track (8c99771f26) with bundle 23 (83cd60b8db). In the product code both sides are whole and right: tick.ts, the alert rules, the tables, the deletion, the migrations and the contract. One test of the track no longer fits the bundle: packages/db/test/experiment-policy-tables.test.ts empties a tenant as `erp_admin` without closing it, which tenant migration 3002 refuses (TAB3-R9). That has to be changed before the merge.

I did not see the work. I read code and git; no test, typecheck, database command or server was run. The one tool I ran is `tools/checks/frozen.mjs`, which only reads files. TAB3-R9 is therefore read, not seen failing.

**How I compared.** I replayed the merge with `git merge-tree` and compared it with the tree. 44 files were changed by both sides. 30 of them are the plain merge, byte for byte. The other 14 had a conflict: FABLE_OWED.md, kpi.json, ARCHITECTURE.md, BUILD_REPORT.md, DECISIONS.md, HOWTO.md, KPI_LOG.md, RUNBOOK.md, tenant-rows.ts, tenant-tables.test.ts, tick.ts, both alert-rules.test.ts and contract-frozen.json. Outside these only autobuild/handoff/TAB3/HANDOVER.md differs from the plain merge (its counts, which are right). For the conflicted files, except contract-frozen.json, I looked for every line that a side had added: none is missing but the lines that had to change (counts, two comments, one contract line) and the track's figures of K1, K2 and K4 (TAB3-R12).

## 1. The fleet tick

Verdict: right, neither side is lost, no rule of design 5.7 is broken.

- packages/server-admin/src/fleet/tick.ts: `startPart(elapsed)` gives each part its own `now` (the bundle) and `tenantIds` and `kinds` (the track). One look at the clock decides both whether a part starts and when. `kinds` stands in `FleetContext`, in `FleetTickOptions` and in the context that is built.
- With `now` and no `clock` the time stands still, so tools/kpi/experiments-child.ts:1633 measures as before. pace.test.ts gives both, but has one part, which starts at 0 ms.
- No file of packages/server-admin/src/experiments or packages/server/src/experiments was changed by the join.

| What uses `now` | What the later time means |
| --- | --- |
| Lease of the part (`takeLease`, 120 s) | It counts from the start of the part. Before, the time of `isolation` and `rules` came off it. Whether another lease has run out is judged by the true time too. |
| One `now` inside the part | `experimentsPart` hands one `ctx` to all steps, so they still agree on the time, and `pace.ts`, whose `WeakMap` is keyed by that `ctx`, still sees one tick. |
| `pace.ts`, `left()` | Counts milliseconds of the budget, not `now`. Unchanged. |
| `watched_until` (now + 60 min) | Later by what the earlier parts took, at most the 20 s of a tick. The looks happen after that moment, so it never promises more than was looked at. |
| `duePass` of `closing` (300 s) and `upkeep` (a day) | The start of a pass is the start of the part. As that moves by some seconds, a pass can come one tick later. `ROUND_TICKS` of the watch counts ticks, not time. |
| Cursors of `watch`, `verdicts`, `recheck`, `due-units` | They hold ids, or the start of a pass; none compares with the `now` of another part. |
| Rule intervals (`ruleSlot`) | The slot is that of the start of `rulesPart`. `claimSlot` refuses an older slot, so no rule runs twice in one. |
| `experiments` gets a later `now` than `rules` in the same tick | `experiment_watch_silent` compares an older `now` with `watched_until`, which can only make it later, never false. `experiment_worse` compares `v.at` with `watch_from`; both now lie nearer to the true time. |

- Rules 1, 3, 4, 5, 6 and 8 hang on the guard, the apply, the `rev` and the triggers; none reads the tick's `now` of another part. Rules 2 and 7 hang on `watched_until`, see above.
- TAB3-R7 stands as it was. The new rules of the bundle ask the platform database only, so they add no wait for a silent tenant database.

## 2. Alert rules

Verdict: right, nothing lost.

- `FLEET_RULES`: 14 before the figures (the new one is `STAFF_NOT_ENROLLED_RULE`, after `SIGNIN_RULE_UNMET_RULE`), `figuresMissingRule`, the seven of the track in their order, three of advertising: 25.
- `LIFECYCLE_RULES`: eleven and the two of `closing.ts` (`BILLING_CLOSED_CHARGED_RULE`, `BILLING_END_LEFT_RULE`): 13. Together 38.
- test/fleet/alert-rules.test.ts asks for 25, test/lifecycle/alert-rules.test.ts for 38. The first holds both seams of the bundle (billing events, staff) and the track's filter of its own rules.
- The comment in the second says "these thirteen rules", so the first half of TAB3-R8 is repaired.

## 3. The tables

Verdict: right.

I counted packages/db/src/tenant-tables.ts at all four commits:

| Commit | keep | restore | transient | guard | counter | all |
| --- | --- | --- | --- | --- | --- | --- |
| 20ffb91152 | 81 | 69 | 9 | 7 | 2 | 168 |
| 8c99771f26 | 82 | 69 | 9 | 7 | 2 | 169 |
| 83cd60b8db | 81 | 70 | 10 | 8 | 2 | 171 |
| 2da5dc0f9b | 82 | 70 | 10 | 8 | 2 | 172 |

- No table changed its kind. The second count is 82 without the two of `FEED_KEEP` and the three of `PAYMENTS_KEEP`: 77. The test says the same numbers, and its eight guard tables end with `invoicing_payments`.
- tenant-rows.ts has 166 row factories: exactly those of both sides, none twice. `experiment_applies` and `assistant_turns` both stand there whole.

## 4. The deletion

Verdict: the code is right; one test of the track is broken by it (TAB3-R9).

- delete.ts is the plain merge. `lockTenant` comes first in the platform transaction, then the tenant's row goes, then `experiment_index`, `experiment_switches` and `experiment_touches` in the same transaction. A late `experiment_touch` or `experiment_index_put` waits for that lock and then finds no tenant.
- `deleteTenant` now ends the tenant's writes (`endWrites`) before the objects and the purge. So no move of a test can write a row between the purge and the last look (`tenantRowsLeft`).
- 3002 changes who may ask, not who deletes. `purge_tenant` and `purge_tenant_batch` still run as their owner, so the missing `DELETE` of `erp_admin` on `tenant.experiment_applies` (4322) does not stop them. They take every table of schema `tenant` from the catalog; the five tables of the engine are among them.
- **Endings on a tenant that takes no writes.** `hosting.enter` lets reads of a `read_only` tenant pass and refuses a write with `TENANT_MOVING`. In close.ts `tenantWork` and `resendIndexRows` only read there; `tellBlockedEnds` (tenant-watch.ts:192) reads there and counts on the platform. So telling staff and the index rows still work. Only `stopTenantTest` is refused. `closeAndLook` keeps that error, does the rest and throws it at the end; `walkTenants` reports it and goes on with the next tenant.
- An open test then stays open until its row goes with the tenant. No version is given out meanwhile: the workspace is closed, so its feature is off. A workspace is closed before its deletion begins, and `closing` comes every 300 s, so its tests have normally ended by then. No test covers the other case, and it is reported in each pass (TAB3-R11).

**TAB3-R9.** packages/db/test/experiment-policy-tables.test.ts:609 to 612:

```ts
const purge = (tenant: string) =>
  withConn('admin', target, (c) =>
    c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]),
  );
```

Nobody closed these tenants. `tenant_fn.assert_purgeable` (3002) passes only a session of the owner or a tenant with `closed_for = 'deletion'`; here it raises `not_closed_for_deletion`. The case "a second tenant sees and changes nothing; purge_tenant removes one tenant's rows alone" fails at `purge(a)`, and again in `finally`, so its rows also stay in the database. The bundle changed its own tests of this sort (ads-funds-tables, base-tables, placements, `purgeTenant` of testing.ts); it could not know this one. Repair: `'migrator'` in place of `'admin'`, or `tenant_fn.close_tenant_writes` before the purge, as ads-funds-tables.test.ts does. The product is right; the check is not to be weakened. I looked through every file the track changed for other direct calls: client-functions.test.ts:1595 asks as the client role and expects a refusal; all others go through `deleteTenant`.

## 5. Migrations

Verdict: right.

- The bundle adds platform 1290, 4175, 5940 and tenant 1520, 1521, 3002, 3816, 4610 to 4613, 5941. The track has platform 4320, 4321, 4323, 4325 to 4327, 4329, 4380 and tenant 4322, 4324, 4328. No number is used twice by them.
- None of the bundle's files names an experiment table, changes default privileges or a right on one. Each works whether it runs before or after the track's.
- client-role.extras.json holds the track's four lines and the bundle's three. `experiment_applies` keeps `SELECT, INSERT, UPDATE`, as 4322 grants it.
- 3816 is the function of 3815 with `invoicing_payments` among the compared tables. `experiment_applies` is in none of its lists, so point 4 decides when it is called: `erp_admin` has no `DELETE` there, so the answer is `refuse`, whichever of 3816 and 4322 ran first.

## 6. The frozen contract

File: `docs/contracts/tenancy.md`. All hashes are `sha256sum` of `git show <commit>:docs/contracts/tenancy.md`.

| Commit | Hash | What |
| --- | --- | --- |
| 20ffb91152 | 15fb0c21cf76ef482a8ecf4da5a4fa4d41ba5f5489c1e02224a85297c2375355 | main |
| 8c99771f26 | c876889f9e970e70b787dee552e2a4bb4f64e8cc58419f03c6af9363f9ce666e | the track's rows on it |
| 83cd60b8db | 2a787316b01707a2e1abdae8657a2f59d5ad0d19dcef221024073409c0fd2907 | bundle 23 |
| 2da5dc0f9b | 66303afbf8355c356b8efcf63cf71488a974eb65de9318d1c998f0ac443ed6eb | the joined file |

**Approved:** the change of `docs/contracts/tenancy.md` to c876889f9e970e70b787dee552e2a4bb4f64e8cc58419f03c6af9363f9ce666e, on top of 15fb0c21cf76ef482a8ecf4da5a4fa4d41ba5f5489c1e02224a85297c2375355.

- The difference is line 131 changed and lines 135 to 137 added, all in section 3 (lines 63 to 146). Line 131: `experiments_open()` also answers `return_wanted text`. The new rows are `experiment_policy`, `experiment_touch_counts` and `experiment_touch`.
- They are the same changed lines as between 057e429eb8f69e8983ccf55cb464960f6c3675c7ac0c6555f949e3a47a238df3 and 996d9a9d7dc0a175bc6f681b7e488746fe1b15527ff9f6310c0de875e295f6de, as the record says.
- No rule of main is removed or weakened; nothing is less strict.
- The reason for the change record is true: the merge line of 1d5528dfc81334c8a820911323633cba6f968f7b294efa32468902636972e5d0 (docs/DECISIONS.md:21331) also names 15fb0c21cf76ef482a8ecf4da5a4fa4d41ba5f5489c1e02224a85297c2375355, and a hash can be a merge parent once.

**The joined file holds both sides whole.** The changed lines from 83cd60b8db to the join have the same digest as those from main to the track, and the changed lines from 8c99771f26 to the join the same digest as those from main to the bundle (five lines: sections 1.3, 1.4, 1.7, 2.5 and the row `purgeTenant`). Its merge line names the two right parents. `tools/checks/frozen.mjs` passes. With `--reviewed` it missed only this report.

Section 1.4 says that `erp_client` has all four verbs on the data tables but for a list. The bundle put `tenant.invoicing_payments` on that list; `tenant.experiment_applies`, which has no `DELETE`, is not there (TAB3-R10). The database is stricter than the text. This gap was there before the join.

## 7. The record in docs/DECISIONS.md

"Joined with bundle 23" agrees with the code: both seams of the tick, 25 and 38 rules, 82, 70, ten and eight tables, and the merge line. It does not name the two counters, which did not change, nor TAB3-R9.

## Findings

| Id | Severity | Where | What to do |
| --- | --- | --- | --- |
| TAB3-R9 | medium, blocks the merge | packages/db/test/experiment-policy-tables.test.ts:609 | The test purges as `erp_admin` a tenant that no deletion closed; 3002 refuses it. Purge as `migrator`, or close the tenant first. |
| TAB3-R10 | low | docs/contracts/tenancy.md, 1.4 | Name `tenant.experiment_applies` (no `DELETE`) in the list of exceptions at the next change of this file, with its own record. |
| TAB3-R11 | low | packages/server-admin/src/experiments/close.ts | While a deletion holds a tenant closed, a test still open there is reported in each pass as a failure (`TENANT_MOVING`), without end when the deletion stays failed. Pass it by quietly, and add a test of a tenant that takes no writes. |
| TAB3-R12 | low | autobuild/kpi.json, K1, K2, K4 | These are the bundle's figures: K1 says 170 of 170 tenant tables, the joined tree has 172. Measure them on the joined tree before the release (as TAB3-R6). |

I found no way to attack code that is live in main, so .tmp/tab3/review-open-points-e.md was not written.

First verdict: changes needed

## After the repair of TAB3-R9

I read the change of packages/db/test/experiment-policy-tables.test.ts in the working tree (not committed). I did not run it; the session reports 134 of 134 for the file alone.

- **Right.** `purge` calls `tenant_fn.close_tenant_writes`, then `tenant_fn.purge_tenant`, both as `erp_admin`. This is the order of a real deletion. The two statements commit one after the other, so the purge finds the closed row.
- **No check is weaker.** Only the helper changed; every `expect` is as it was. The purge still runs as `erp_admin`, which has no `DELETE` on `tenant.experiment_applies`, so the case still proves that the purge removes those rows all the same. With `migrator`, my other proposal, that proof would be gone; this repair is the better one.
- **The case still proves its title.** Closing removes no row, and `seen` reads the table directly, without `hosting.enter`, so an empty answer for A comes from the purge alone. B is neither closed nor purged when its rows are compared, so "one tenant's rows alone" still holds. The refusals for B are asked before any tenant is closed.
- **`finally` works.** For A, closed already, `close_tenant_writes` answers false and raises nothing, and the purge finds no row. After a failure before the first purge it closes and empties both tenants.
- Each run leaves the rows of its two random tenants in `hosting.tenants`, without any tenant data. They touch no other case.

TAB3-R9 is repaired. TAB3-R10 and TAB3-R11 stand in autobuild/FINDINGS.md as I meant them. TAB3-R12 is open until K1, K2 and K4 are measured on the joined tree; it is low and does not hold up this verdict.

Second verdict: pass

## The bundle's next head 523eda7cf8

Commit 1b6b288cdd joins it into 2077f1e613 (base 83cd60b8db). I read the code and git; I ran no test. I replayed the merge: only docs/DECISIONS.md, packages/server-admin/test/lifecycle/alert-rules.test.ts and the counts line of autobuild/handoff/TAB3/HANDOVER.md differ from the plain merge.

- **The count is right.** `FLEET_RULES` has 25 entries, unchanged. `LIFECYCLE_RULES` has 14: the 13 of before and `RESTORE_SOURCE_REFUSED_RULE`, after `DELETION_UNDONE_RULE`. Together 39, as the test asks; its "fourteen" and the seven of this track in the comment are right. The new rule reads `platform.tenant_restore_runs` only, so it adds no wait for a tenant database before the engine's part (TAB3-R7).
- **Nothing is lost in docs/DECISIONS.md.** Every line either side added is there, no conflict mark is left, and the eight new lines of the bundle stand before the track's sections. The one line that changed is the track's own count of alert rules, now 39 with the reason.
- **The engine relies on nothing that changed.** The bundle touches no file under `experiments`, no migration, no frozen file, and neither `fleet/tick.ts` nor the cursors.

| Change of the bundle | What it means for the engine |
| --- | --- |
| packages/db/src/queue.ts | Which jobs a claim takes is the same; only those of one millisecond are now handed over in the order of their events. The engine's hourly job does not depend on the order within a claim. |
| restore (engine, stage, swap, source) | The run's own lock and claim, and a check that the swap put every row back. That check looks only at tables of kind `restore`; the five tables of the engine are `keep`, so a swap neither replaces nor counts them. |
| lifecycle (branch, export) | An export reads only from a copy of its own. `deleteTenant` and the ending of writes are unchanged, so point 4 stands. |
| sign-out (client, staff, portal) | Sessions and pages only. The engine's jobs and its tick have no session. |

No new finding. TAB3-R10, TAB3-R11 and TAB3-R12 stand as before.

Verdict: pass
