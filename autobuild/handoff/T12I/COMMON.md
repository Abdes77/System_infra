# T12I: what holds for every step

Every brief of this track lists this file under "Read". It adds to `autobuild/RULES.md`.

**Short paths in the briefs:** `DB` = packages/db/src, `REC` = packages/records/src, `S` = packages/server/src, `SA` = packages/server-admin/src, `MT`/`MP` = packages/db/migrations/tenant and platform.

## Building

- The design is `docs/design/part-12-t12i.md`; it goes before `part-12.md`. Where the code says something else than the design, do the closest right thing and write it under `Deviations:`. Where the difference would leave a person behind, let a tenant reach another's data, or weaken the chain: `STATUS: BLOCKED`, with what you found.
- Tenant data through `getTenantDb`, writes through `commitChange` (the one exception is T12IS04's function), record data through the record store. Ids from `newId()`. A job that an event starts counts as done with its first `ctx.commit`: every slice before the last uses `commitChange(ctx.db, ...)`.
- A definer function: the recipe "How to add a definer function" in docs/HOWTO.md; `set search_path = pg_catalog, tenant, pg_temp`, types with schema, revoke from public, grants by name; the lists: packages/server/test/isolation-inputs/platform-api.ts or definer-functions.ts, packages/db/test/client-role.extras.json, docs/contracts/tenancy.md section 3.
- A tenant migration names neither `erp_admin` nor `erp_ops`: `execute format('grant ... to %I', staff_reach.staff_role())`. Default privileges give a new table all four rights to both roles: revoke first, then grant.
- A new tenant table needs: `TENANT_TABLES`, `PERSON_TABLES`, the Drizzle definition, `TENANT_COLUMNS` or `COLUMNS_LEFT_OUT` in SA/lifecycle/export-columns.ts, packages/db/test/tenant-rows.ts, and the restore rule's test (packages/db/test/restore/rule.test.ts). If that test asks for a new version of `tenant_fn.rule_of_restore`, stop: the number comes from the chain session. Write the rights of each role on each new table into the migration as the design names them: the default gives both roles everything.
- A migration numbered 124x names only tables made in files with a lower number: files run in the order of their names, and a new database would stop at it while yours passes.
- A new job: packages/server/test/isolation-jobs/<group>.ts, `S/jobs/accounts.ts` (`records`; a closed workspace has no jobs, `settles` is a closed list), tools/checks/job-account-listed.json if the check asks for it.
- A new procedure: a feature key, a row in S/assistant/rules (`never` for everything of `privacy.*` and for `retention.lengthen`), the permission matrix.
- No personal value, no address and no name in a log line, an error, an audit row, an event, a job's payload, a progress field or a report. Ids, counts and codes only.
- No model name in any file. Lists that many tracks add to (TENANT_TABLES, catalogs, DECISIONS.md, export-columns.ts): add lines, move nothing.

## Proving

- `pg_ctlcluster 16 main start` before any database command. Your experiments use `erp_test`, never `erp_dev`. People and companies in fixtures are invented and end in `.example.test`. Nothing is sent, bought or put online.
- Run every test you wrote, every test that names a file you changed (`git grep -l <name> -- '*.test.ts*'`), typecheck, lint and check. The gate runs the package tests in parts; you run only the part in which you expect something red. At most two heavy commands at once; a command over ten minutes runs detached with its output in a file under `.tmp/`.
- A red test that is not yours: run it alone on a pruned database and write both results. Never loosen, skip or raise a test, a check or a limit.
- A frozen contract (docs/contracts, test/contract) changes only where the brief says so: the clause, the hash and the reason in docs/DECISIONS.md, read by the step's reviewer.
- docs/DECISIONS.md: new lines at the end only, each beginning `- <step id>: `.
- A command the permission control refuses: stop, do not try another way, write it under `Refused:`.
- The report begins `STATUS: DONE` or `STATUS: BLOCKED` and has the lines `Used:` (what existing code each thing rests on), `Deviations:`, `Refused:` and `For the chain session:` ("none" when there is nothing).
- **The repository is public.** A way past something that is open in `main` never goes into a file, a test name or a commit message. Write `One point for the track session, told in the final message`, and tell it there.
- Do not commit or push. Stop every server you started. Take every planted fault out again.

## For every reviewer

You did not see the work, and you try to break it. Run the step's tests, follow each new function to all its callers, and say what you ran and what you only read. You never run a whole verify. Ask of every step: does a person stay behind somewhere; can one tenant reach, change or count another's; can what the chain proves be changed unseen; is anything deleted that must be kept. If you change something outside autobuild/ and docs/, say so in the first lines of your review.
