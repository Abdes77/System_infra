VERDICT: APPROVED

Independent review of the join of `9751f78ce8` into track T12H: merge `e3a96c6884`, repairs `73e24f84eb`, `97e67fcdf5`, `992b243d26`, `e7b56290bb`. I did not see the work, read the author's report last, and changed no product file, test or check. No MUST.

## Findings

**SHOULD**

1. `autobuild/FABLE_OWED.md:459`: the row `TWS1 | TWS1S12` is back. Main took it off the list, and line 22 of the same file says so ("Done on Fable on 2027-01-01 and taken off the list"). "Both sides whole" was the wrong rule for a list from which main removes rows. Repair: delete the row.

**LATER**

2. `staff.sites.giveMainDomain` in state B is not refused before any effect, unlike the other calls of the seven (`packages/server-admin/src/procedures/sites.ts:178`). Tried in an own database in state B: `on: false` took both names off the website and wrote the staff audit row, then answered 500, because `staffTenantDb` comes after it. The company's own log never gets its row, and a repeat answers 500 again and mends nothing. The report's "they answer `42501` there" leaves this out. No database is in state B, and the draft `autobuild/steps/T12HS11c.md` (point 4) covers it: it has to be closed before the first flip.
3. `packages/db/migrations/tenant/4589_sites_guard_staff_side.sql:59`: "who may end a stop" asks `= 'erp_client'`, so a role nobody thought of counts as staff there; main's `<> 'erp_admin'` gave it the stricter side. Tried with `erp_dispatch` after granting it the tables by hand: it ends a stop, as `paused` only. It can put nothing online and write no yes: those two tests are the strict way round. Today only `erp_client`, `erp_admin`, `erp_ops` and the owner hold a right on these tables, so nothing is open. Who next makes the function: refuse unless the role is `erp_admin` or `erp_ops`.
4. On a database that had main's files first, 4586 takes the three rules of 4509 away until 4589 runs, three files later in the same run. A run that stops between them leaves staff able to put a website online until the next run. T12HS17's order of release should say that a run that ended between 4586 and 4589 is repeated at once.
5. `docs/THREAT_MODEL.md:2642` still says that `erp_admin` alone ends a stop. For T12HS19.
6. `restore/rule.test.ts` in the split run: the author's own note (3.2 s of 5 s, growing with each table) is right. It needs a time of its own before the whole split run of T12HS16b.

## What was judged

1. **Conflicts.** Own script over all 92 files both sides changed, and over every path only one side changed. Each added line of either side that is not in the merge was read: signatures, imports, comments and contract sentences that were joined, expected numbers, cases of procedures that are staff tasks since T12HS08a to 08c, and one old record line (below). No behaviour, guard or test of either side is lost or weakened. The run's four files are ours byte for byte; `ab.mjs`, `tools/autobuild` and `autobuild/archive` are main's. `role-safety.ts` holds both: the hearer, the databases found unsafe and the use of the process from main; the three kinds and the staff side from the track.
2. **4588 and 4589.** 4588 differs from 3818 only in asking `staff_role()`, 4589 from 4509 only in the two tests of the role. Four own databases: new; main's files first; the track's first; the track's first and then flipped to state B before main's files came. Their whole schema dumps (functions, owners, `search_path`, grants, policies) are equal in state A, equal in state B, and equal to state A again after a give-back. Each step was tried as `erp_client`, `erp_admin`, `erp_ops` and `erp_dispatch`: a person's yes, a website made live at once, live, "back", the end of a stop in each form, a deletion. Only `erp_client` gives a yes or puts online, and it cannot end a stop. With the body of 4586 both staff roles could put a website online, with that of 4509 `erp_ops` could: the repair was needed and closes both. The migrator passes first, as before; the security definer functions that reach these tables (purge, restore) run as it, and the restore rule refuses them. `staff_role()` would be wrong here: only the owner may run it, and in state A it names one of two staff roles. `site_consents` and `site_beacons` are `refuse`, as main meant; the other four new tables `replace`, as in 3818.
3. **Registry, region sweep, isolation probe, migrate, queue, lane:** not touched by the merge or the repairs; they are the track's files as reviewed before. In `role-safety.ts` a list that cannot be read is still an error or `unseen`, never "safe"; a line of the log holds the id and a reason, no address. `erp_ops` holds its six functions of `platform_api` and no table of the platform; `site_domain_give_main` is `erp_admin`'s alone.
4. **Openings.** The list of seven is complete. Searched: every opening by `getTenantDb`, `staffTenantDb`, `openTenantPool` and `withConn` in the staff packages, `apps/admin`, `packages/jobs` and `tools`, and what the new staff code calls in `@erp/server` (prices, offers, figures, the part `sites`, the alert rules, the mail of written alerts: platform only). `tools/kpi/sites/kws11-world.ts` is the one new tool, named for T12HS15. In state B `get`, `endStop`, `look` and `clear` were tried: 500 and nothing changed. `stop` and `build` open the company before any change too (read, not tried). `giveMainDomain`: finding 2. The repair of the role check is right: use as either staff role counts for both staff checks, the client's check is as main has it, and a dedicated database nobody used for five minutes is not woken (its test asks for no connection there).
5. **Contract.** §1.7, §2.5 and §3 were compared word by word with both parents: both sides' clauses stand, nothing is looser. The old merge line of 1 January became a change record with the same hash and with its reason; that is needed, because the check allows a parent version once.
6. **Reds.** The causes are right. None of the four of `server-admin` and none of the other timed ones was red here. The changed tests ask for as much as before: `audit-log` still holds an exact list (now three), `stack.slow` asks for exactly one row and one event before it leaves them out and for the same three tables at the end, `reopen` holds the opening at another row and expects the same, `export-log` got the time its own wait needs, the two older slow files plant what the code asks for since T12HS15c and T12HS16a.

## Run on the final code (at most two vitest processes)

| Command | Exit | Result |
|---|---|---|
| `packages/db`, whole | 0 | 316 files, 7,347 passed (1 file skipped) |
| `packages/server-admin`, `--shard=1/2`, then `2/2` | 0, 0 | 171 + 171 files, 3,014 + 3,051 passed (3 live files without a key skipped) |
| slow: `lifecycle/stack`, `registry/no-leak-commands`, `standby/migrate-seeds` | 0 | 3 files, 38 passed |
| split: `packages/db/test/restore`, `ops-role/{guards,narrowed}`, `consent/back-races` | 0 | 7 files, 126 passed |
| `migrations-roles`, `isolation/{audit-log,client-functions}` | 0 | 3 files, 40 passed |
| checks `migrations`, `ops-role`, `db-access`, `blocks-first`, `frozen` | 0 each | |

My four databases are dropped.

## Not verified

- `packages/server` beyond the files above, `apps`, `tools`, the browser suites, typecheck and lint: left to the whole GitHub run. I found no run for the head commit when I asked, so its result is not part of this verdict.
- The whole split run, the KPIs, a hosted database, a whole restore of a company with visitors in state B, `staff.sites.stop` and `build` in state B by trial.

Frozen files the merge changed: `docs/contracts/tenancy.md` (joined); `docs/contracts/configuration.md`, `docs/contracts/permissions.md`, `docs/contracts/records.md` (each taken whole from one side).
