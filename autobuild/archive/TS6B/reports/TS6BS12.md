STATUS: DONE

New: `packages/db/test/hosts/like-main.slow.test.ts` (19 tests: 9 for the host `local`, the same 9 for the Neon stand-in, 1 for the comparison itself) and `packages/db/test/registry/no-leak-commands.slow.test.ts` (13 tests). One repair in `packages/db/src/migrate.ts`. Three lines in `docs/DECISIONS.md`.

Done when:

1. `pnpm verify` exits 0 (one full run to its end, in the background, output in `.tmp/ts6bs12-verify.log`, `NEON_API_KEY` unset; 1812 files and 72636 tests passed). No code, test or document changed after it.

Verify: exit 0 in 1891 s

2. `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/like-main.slow.test.ts:14 packages/db/test/registry/no-leak-commands.slow.test.ts:9 packages/db/test/registry/no-leak.test.ts packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts`
   -> `ts6b tests: ok, 1083 test(s) of 5 file(s) passed, none skipped`

3. `pnpm kpi:k1 --gate` exits 0
   -> `K1: 0 leaks (2809 cases, 0 failed; tenant tables covered 105 of 105; tenant procedures covered 246 of 246; tenant jobs covered 54 of 54)` (it rewrote `autobuild/kpi.json`)

4. `node autobuild/steps/ts6b-checks.mjs frozen`
   -> `ts6b frozen: ok, every frozen contract file is reviewed; 2 record line(s) by autobuild/reports/T11FS01.review.md of b230194b2, which comes with T11F's archive`

5. Differences between a created database and `main`: none that needed a repair, for either host. Two that are no fault, and how the test treats them:
   - The names of the dated parts (`tenant_time.*`, `pgboss.queue_stats_*`) hold dates, and each database began on its own day. The comparison replaces the date; a check of its own proves that every part of `tenant_time` that `main` has from today on is in the created database.
   - `lifecycle.settings` `logs` is `legacy` in `erp_multi_a`, because the global setup sets the run's flag there. It is not compared; a created database must say `v2`, and does.
   `docs/DECISIONS.md` has the line `- TS6BS12: KDB10 stands in two files: ...`.

Leak found and repaired (KDB10):
- `pnpm db:migrate --all --target <a database URL>` (also `--target=<URL>`) ended with `migrate: unknown target "<the URL>"; use one of ...`, password included. The command now takes database URLs out of its last line (`scrubUrlText`). `db:create` and `db:versions` already refused such an argument without repeating it. The case failed before the repair and passes after it.
- That the file finds leaks was also tried with a leak put into `create.ts` for one run (the error, the log line and a printed URL): 7 of its 13 tests failed. The change was taken back.

Deviations:
- The contract test exports neither its `PRIVILEGES` query nor its `REFUSED` list, and importing the file would run its tests. The new test reads both from the text of that frozen file and stops when it cannot read a line whole, so there is no second copy.
- The comparison covers more than the brief lists: columns, constraints, indexes, policies, triggers and function bodies of every schema, not of `standby` and `meta` only.
- What other files of a run make in `erp_multi_a` and take away again (schemas `meta_t_...`, tables `tenant.rt_m_...`) is left out of the comparison. That a created database has no `rt_m_...` table is a case of its own.
- `db:migrate` has no function for its command line, so it runs as a child process, and `migrate()` in the test's own process for the errors.
- A 5xx of Neon is waited for during two minutes, so that case runs through `createDatabase` with a shorter limit and not through the command.

Seen, not changed:
- `pnpm db:create` prints `the owner URL must start with <url> or <url>` for an owner URL of another scheme, because the command scrubs the fixed sentence as well. No leak, only an unclear line.
- `db:create` and `db:migrate` still repeat a `--target` value that is no URL (`unknown target "prod"`); a test of TS6BS11 expects that sentence.

Not provable here, for docs/HUMAN_TODO.md (TS6BS16):
- `erp_backup` and `erp_replicator` do not exist on this server, so their part of the comparison did not run; the test includes them where they exist.
- Only a hosted database can show Neon's or RDS's own roles and extensions, and whether `TEMP` is revoked where the host's own role owns the database.

Skipped: none. No live check belongs to this step.

Existing code: no search, as the brief says (rule 14). Used: `openScene`, `hostAnswering`, `superuserUrl` (hosts/support.ts), `register`, `createEmpty`, `newRing` (migrate/databases.ts), `createScratch` (registry/scratch.ts), `scrubUrlText`. No dependency added, no file copied. No UI.
