Contract review before the gate; the full review of the step replaces this file.

Changed frozen file: `docs/contracts/tenancy.md` (sha256 `2462014beba8f1ac7ead6682b7a70150d6bdc69ddd6eb5cc61765aea38ad65d5`, the same in `tools/contract-frozen.json` and in the record line; before: `1e698245…`). No file under `packages/*/test/contract/` changed.

Read only: the code, SQL and tests were read; no test and no database command was run. What is said of a test's result is concluded from the code.

## Verdict by clause

| Clause | Verdict |
| --- | --- |
| §1.4, `EXECUTE` on `jobs.readiness_figures` for `erp_client` | **SOUND.** One function, no argument, three integers, `erp_client` alone. Two details the text leaves out: the dead jobs leave out queue `staff`; the lag covers the pointers and four queues (not `webhooks`, `staff`, `dead`) |
| §1.7, `EXECUTE` on the six `jobs.staff_*` for `erp_admin` | **The grant is SOUND, the wording is not exact** (S1). The list of six, the one role and the one write are right |
| §5.5 (b), who reads pointers | **NOT SOUND as worded** (M1). The code is sound; the sentence "Only `erp_dispatch` reads … pointers" is no longer true |

Nothing that stood in the three clauses was taken out.

## The questions

- **Isolation between tenants.** No guarantee about a table of schema `tenant` changes. `erp_client` and `erp_admin` still have no `select` on `jobs.due`, `jobs.workers`, `jobs.failures` or `pgboss.job`. Two things are wider than before: `erp_migrator` reads every pointer (M1), and `erp_admin` by its own login reads the failed jobs of all tenants of a database at once (S1; before, that took the login of `erp_dispatch`). The brief accepts both; the contract does not say either plainly.
- **What `erp_client` can learn.** Three totals of the tenant database it is connected to, as the brief accepts: not which tenant, and not of another database.
  - Arguments: there are none.
  - Errors: a planted infinite time makes the function fail (S2); the error names no row. `row_security = off` set by the caller gives an error, no rows.
  - Timing: a call takes longer with more pointers and jobs. The catalog already shows every role a table's estimated size, so this is nothing new.
  - `search_path` and temporary tables: the path is `pg_catalog, pg_temp`, every table and named type has its schema, there is no dynamic SQL, and the app roles have no `TEMP` (§1.1). No way in found.
  - `PUBLIC`: migration 0001 takes the default `EXECUTE` from `PUBLIC` for functions of `erp_migrator`; 3011 revokes it again by name for all seven. There are no default privileges for functions of schema `jobs`.
  - Region: the function knows its own database only. The reader goes through `openTenantPool`, whose `guardRegion` refuses a database of another region to role `client`; readiness asks shared databases of its own region only, and none when a regional deployment cannot read the list.
  - A tenant's request does not reach the figures: `/api/health/ready` gives `ready` or `not_ready`, and codes and notes only to the holder of `CRON_SECRET`.
- **Can `erp_admin` read a pointer's payload?** No. A pointer has no payload (it is in the tenant's outbox, §4), and no function returns a row of `jobs.due` or `pgboss.job.data`. `staff_queue_figures` gives the count and age of pointers. `staff_failures` and `staff_failure` do give the tenant id, outbox id and job name of a job that failed (S1).
- **Is the record line's reason true?** Yes, but not complete. The functions, their roles and the hash are right. "On a host only the workers need the login" holds once workers run; until then both cron routes use it, as the brief says. It leaves out the rows of failed jobs, the one write and the policy for `erp_migrator`.

## Findings

**M1, MUST (text). `docs/contracts/tenancy.md:161`, §5.5 (b); `packages/db/migrations/tenant/3011_queue_figures.sql:14`.**
The clause says that only `erp_dispatch` reads pointers. The migration adds `create policy due_figures on jobs.due for select to erp_migrator using (true)`. Scenario: whoever signs in as `erp_migrator` (release job, operator's shell) reads tenant id, outbox id, topic and times of every tenant's pointers; before 3011 the forced row-level security gave that login 0 rows. `docs/THREAT_MODEL.md` row CF-TS6B-3 says so, the contract and its record line do not. The policy itself is needed, and the owner of the table could always have removed the protection, so this is a small loss, but an earlier guarantee is loosened without being named.
The next sentence is loose too: "Their count and age alone leave through `jobs.readiness_figures` and …" reads as if the client got the count. It gets one age, the larger of the oldest pointer's and the oldest ready job's.
Repair: "Of the login roles only `erp_dispatch` claims and deletes pointers, and only it and, since migration `3011`, `erp_migrator` (policy `due_figures`, for the functions it owns) read them; … To the app roles leave only their age, within the lag of `jobs.readiness_figures`, and their count and age through `jobs.staff_queue_figures`." Then `pnpm contract:record`, and a record line with the new hash that names the policy.

**M2, MUST (test, outside the contract). `tools/standby/test/tables.test.ts:333-339`.**
The case "reads the tenant rows that forced row security hides from the table owner" inserts a pointer and expects the owner `erp_migrator` to count 0 rows of `jobs.due`; its comment says "has no policy for erp_migrator". With `due_figures` the owner counts 1. The scratch database is fully migrated and the file is in the ordinary run (`vitest.config.ts` walks `tools`), so `pnpm verify` should fail there. Neither the step's gate nor its report names the file. I did not run it.
Repair: keep the claim and move it to a table that still hides its rows from the owner, for instance one of schema `tenant` with a row of a tenant that is not set; do not turn the expectation into 1. The comment at `tools/kpi/payments.mjs:2586` ("`jobs.due` nothing at all") is out of date as well.

**S1, SHOULD (text). `docs/contracts/tenancy.md:42`, §1.7; `3011_queue_figures.sql`, functions 5 and 6.**
"No pointer and no job data" stands beside "the failed jobs". §5.5 (c) defines a job's data as `{ v, job, tenantId, ref, n }`, and the functions return three of these for a failed job (`job`, `tenant_id`, `outbox_id`), with the cleaned code and message. They do so for all tenants of the database in one call, while the clause goes on "It reaches tenant data one tenant at a time through §4". A later reader could take either sentence as a promise that the code does not keep.
Repair: "… the heartbeats and, for every tenant of the database at once, the failed jobs (ids of job, tenant and outbox row, queue, job name, attempts, cleaned code and message, times, state, who resolved it), and one write, …; no row of `jobs.due` and nothing of `pgboss.job` but counts and ages." The same hash and record line as M1.

**S2, SHOULD (small, not new in kind). `3011_queue_figures.sql:32-34` and `:81-83`.**
`erp_client` may insert any `run_at` and `created_at` into `jobs.due` for its own tenant. With `run_at = 'infinity'` the pointer is never claimed; while it is the only one, `now() - min(…)` raises "cannot subtract infinite timestamps" on PostgreSQL 16. Then `readiness_figures` and `staff_queue_figures` fail for the whole database: readiness knows neither lag, dead jobs nor worker, and gives no code. It takes SQL typed as `erp_client`; `commitChange` cannot write such a time. Nothing leaks. `stats()` of `packages/db/src/queue.ts` has the same fault.
Repair: count finite times only for the age (`filter (where pg_catalog.isfinite(…))`) in both places and in `stats()`, with a case in `packages/db/test/queue-figures.test.ts`.

**Known and accepted, no repair asked.** SQL typed as `erp_admin` can resolve an open failure in any staff member's name without an audit row (row CF-TS6B-2). Both app roles can still read the sealed `dispatch` credential (§1.7, last sentence); without `DATABASE_SECRET_KEYS` it does not open, and the next step, TS6BS14d, deals with it.

## Conclusion

The functions, grants and callers keep tenants apart. The contract text should not be recorded as it stands: repair M1, take S1 with it, and record the file once more. M2 is needed for a green verify.

Added by the orchestrator, after the repairs of this review and of the early review (TS6BS14c.early-review.md):
Verify: exit 0 by GitHub's run 52673042810 in place of the local run (order 1031): every job green on head ff09caad0 of draft pull request 303 (static, 8 test parts, second-factor, browser, verify, e2e), joined with main 287ac68c8. `browser (3)` was red once on main's own case e2e/a11y/template-assist.spec.ts:85 and green at its one re-run.
