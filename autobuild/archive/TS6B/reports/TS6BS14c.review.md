No changes needed.

Review of step TS6BS14c in the tree joined with main (39c2d1e772). I read the step's own diff first, then what the two joins did to its files, then the early review and the contract review. No code, test or document was changed. My run of K1 wrote its reading into `autobuild/kpi.json`; no file was edited by hand but this one.

Verify: not run here (chain rule of 29 December). GitHub's run on ff09caad0 was green for this code, as the orchestrator's notes say; from there to HEAD only files under `autobuild/` differ.

## Changed frozen file: `docs/contracts/tenancy.md`

sha256 `12b93039cb653df43d8919fcceca0efd9ae9df3ebc8a351fa6e5e14eb1b28588`, the same in `tools/contract-frozen.json`. The step's record line is that of `96ca4522…`; the merge line joins it with main's `14235770…`. No file under `packages/*/test/contract/` was changed by the step.

| Clause | Verdict |
| --- | --- |
| §1.4, `EXECUTE` on `jobs.readiness_figures` for `erp_client` | **SOUND.** No argument, three integers, that one role. The text says what the lag covers and that queue `staff` is left out of the failures; the SQL does the same. No id, tenant or text leaves |
| §1.7, `EXECUTE` on the six `jobs.staff_*` for `erp_admin` | **SOUND.** The columns named are those of functions 2 to 7. That the failed jobs of every tenant of a database are read at once, and the one write, are said plainly. "Those failed jobs apart" keeps the next sentence true |
| §5.5 (b), who reads pointers | **SOUND.** The one exception (a definer function of `erp_migrator` in a session of the two app roles) is what the policy `due_figures` lets through. The two functions give an age, and a count with an age |

Main's text in these clauses is still there.

## Findings, all minor, none repaired

1. **LOW, by reading. A region that has only dedicated databases would never be ready after go-live.** Readiness asks shared databases only (the brief's rule), so it has no heartbeat to look at. `jobQueueState` takes an empty list as "nobody runs jobs": without the login, `/api/health/ready` answers 503 `configuration-missing` although workers live; with it, the note is always `jobs-by-cron`. A test states the answer for an empty list on purpose, and it is right for a region without any database. It cannot happen on the documented path: the EU has `main`, and the runbook opens North America with the shared `na1`. Repair before a region without a shared database exists: tell "no database" from "dedicated ones only" in `queueDatabaseIds`, and treat the second as not known.
2. **LOW, ends with the next step.** A regional client project with `DATABASE_SECRET_KEYS`, a sealed `dispatch` credential, no variable and no worker is called "job queue missing", while its cron pass could still open the queue by that credential. The runbook says that no such credential is stored for a hosted database, and TS6BS14d closes that way. So the join's change in `dispatchLogin` (`packages/server/src/health/facts.ts`) is right for the state meant.
3. **Known, agreed with the early review:** `worker_down` ends after 24 hours of silence, and for kind `staff` nothing else speaks. The brief fixes the rule and the runbook says it. `autobuild/FINDINGS.md` has no line for it that I found; the builder's report asks for one.

## What was checked

- **Every reader of the queue's figures in the joined tree.** In `packages/server` and `packages/server-admin` only the two cron routes use the login; `facts.ts` only looks whether the variable is set. Main brought no new caller: no other file of the packages or apps reads `jobs.*` or `pgboss.*` by its own SQL, and the other importers of `@erp/db/queue` are `@erp/jobs` and the two workers.
- **The functions, called on the local database** as `erp_client`, `erp_admin` and `erp_dispatch`, with odd arguments (an infinite window, a negative and a very large page, a cursor without an id, times without tenants, the state `open`). Each is refused (42501) to the two other roles. The tables stay closed to both app roles. `row_security = off` gives an error, not a 0. Neither app role can `set role erp_dispatch`.
- **Without the login:** pages, alerts, tenant health, gate and facts. A database that is behind or does not answer is nowhere a 0 or a green: health says `unreadable`, the gate throws, `jobs_failing` ends nothing, readiness gives no code.
- **`worker_down`:** the note is read for the region that serves the database, heartbeats and a drain pass are asked beside it, and a changed row gets 5 minutes. A failing platform is not taken for the database's fault.
- **A slow count** holds a connection for 5 seconds at most, by the database's own limit; one that waited too long for a connection is not begun.
- **The joins in the step's files:** `queueDatabases` and `dispatchConfigured` (main's key ring rule) reach only the workers, the cron routes and the readiness look. The pages and rules take their list from the registry, so main's rule by region does not hide a database from staff.

## The two repairs nobody had read

- **f2511aa475, right.** `pools.test.ts`: the login that rotates there is a member of `erp_client`, so the refusal by name is the correct end. The name comes from the function's answer, so the case still proves the second try on the new credential; the refetch line and the new pool are still asserted. `export-delete.test.ts`: the case makes two operations itself at the end of its first round, so a fixed 0 was wrong in the second. It now counts both kinds before the call, and again after the refused deletion and the refused export; nothing is loosened.
- **a5024994a3, right.** `registry-databases.test.ts`: main's rule is that `main` alone is known without a list to be the control plane's own (`databaseRegion` in `packages/db/src/registry.ts`). The case is stronger than before: the job of `main` runs at its first try, a tenant of another database is refused with 42501 until a list answers, and no job fails. The longer waiting time went out.

## Runs

- `ts6b-checks.mjs tests` on the 30 files of the gate and `registry/pools`, `queue-next-work`, `registry-databases` and `regions/database-loops`: `ok, 539 test(s) of 34 file(s) passed, none skipped`.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (4650 cases, 0 failed)`. The builder had not run it again after the repairs of the contract review.
- Not run here: `pnpm verify`; the browser suites; `pnpm db:migrate` twice; `ts6b-checks.mjs frozen`, which needs this file to exist and is the gate's first check.
