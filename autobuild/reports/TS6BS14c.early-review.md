Early review of step TS6BS14c, before its full `pnpm verify` (that run is the orchestrator's; it was not made here).

Changed frozen file: `docs/contracts/tenancy.md` (sha256 `96ca4522eafa0be61c478ceee3875e6cd92f215312c390ebfabb04609eec9ade`, the same in `tools/contract-frozen.json` and in its record line of `docs/DECISIONS.md`). This review did not change it. No file under `packages/*/test/contract/` changed.

## Verdict by clause of `docs/contracts/tenancy.md`

| Clause | Verdict |
| --- | --- |
| §1.4, `jobs.readiness_figures` for `erp_client` | **SOUND.** No argument, three integers, granted to `erp_client` alone; the text now says what the lag covers and that queue `staff` is left out of the failures. No tenant, id or text leaves |
| §1.7, the six `jobs.staff_*` for `erp_admin` | **SOUND.** It says plainly that the failed jobs of every tenant of the database are read at once, with which columns, and names the one write. This matches functions 2 to 7 column for column |
| §5.5 (b), who reads pointers | **SOUND.** "Only `erp_dispatch`", the one exception (a definer function of `erp_migrator` in a session of the two app roles) and the two functions with what each gives are what the policy and the functions do |

The points M1, M2, S1 and S2 of `autobuild/reports/TS6BS14c.contract-review.md` (read after my own findings) are settled in the text, the policy and the functions.

## The policy that tests `session_user` (`packages/db/migrations/tenant/3011_queue_figures.sql`)

- **Behind a connection pool:** holds, by reading; no pooler was run here. A pooler opens its server connections per login, so `session_user` is the login of the client; an app role cannot change it (`set session authorization` needs a superuser).
- **Every process that needs it:** the client and staff processes, whose logins are `erp_client` and `erp_admin` on every server (`packages/db/src/hosts/roles.ts`; sealed credentials are checked by `registry-write.ts`). A URL in a variable is not checked for its name. The workers read by the policy `due_dispatch`.
- **A login that inherits or sets a role:** not matched. The functions run for it and count 0 pointers without an error. That is finding 1.

## Findings

1. **SHOULD, repaired. A missing match read as healthy.** For a connection that became `erp_client` or `erp_admin` without signing in as it, `readiness_figures` gave lag 0 and `staff_queue_figures` 0 pointers: an empty queue on Operations and in readiness. The reader now looks at `session_user` in the same statement and rejects with `QUEUE_FIGURES_LOGIN`: readiness then has the facts as not known (logged), Operations leaves the database out with a log line, or fails when it is the only one. As for any database that cannot be read, a fact not known gives no readiness code. No deployed login is known to be affected.
2. **SHOULD, repaired (older fault). `nextWork()` with an infinite time.** One pointer with `run_at = 'infinity'`, when nothing else was due sooner, or `-infinity` at any time, made the statement fail ("cannot subtract infinite timestamps"), so a dedicated database would not go to sleep. It now counts in seconds; `infinity` is no work (null) and hides no other work, `-infinity` is due.
3. **SHOULD, not repaired: it is the rule the brief fixes. `worker_down` ends after 24 hours of silence.** A worker that died is no longer "seen in 24 hours", and without a fresh note of another worker nothing is raised, so the critical alert resolves although nobody runs the jobs. Not new, but until now the cron stood in. For kind `worker` readiness then answers `configuration-missing`; for `staff` nothing speaks. The runbook now says so. For FINDINGS: keep the alert open until a heartbeat or a drain pass is seen.
4. **Looked at, no fault: the rest of `worker_down` and `jobs_failing`.** The note is read for the region that serves the database; one that leaves a database out is judged together with heartbeats and drain passes; `updated_at` is not moved by touches or size measurements, so the 5 minutes of grace end. A database behind on migrations opens nothing and ends nothing. `jobs_failing` ends no alert while one database is missing, so one that stays unreachable keeps an open alert open, as the brief asks.

## What was changed

- `packages/db/src/queue-figures.ts`: the check of the login (finding 1); `packages/db/test/queue-figures.test.ts`: "a login the policy on the pointers does not name".
- `packages/db/src/queue.ts`, `nextWork` (finding 2); `packages/db/test/queue-next-work.test.ts`: "next-infinite".
- `docs/RUNBOOK.md` (`worker_down`), `docs/THREAT_MODEL.md` (row CF-TS6B-3), `docs/DECISIONS.md` (two lines).
- Not touched: migration 3011, the contract, `ts6b-checks.mjs`, the contract tests, the other review files.

## Tests run

- 26 files, 384 tests passed: the queue, figures, roles, security and client-role contract tests of `packages/db`; health, dispatch-role, client-functions, fleet and health-ready of `packages/server`; jobs, alert-rules, asleep, health and rollout gate of `packages/server-admin`; `packages/jobs/test/sleep.test.ts`; `tools/standby/test/tables.test.ts`.
- `ts6b-checks.mjs tests` on 13 files (the slow registry rows, the ticks, cron, logged access, definer-temp-types, exports, guard and both changed files): 243 passed, none skipped.
- `ts6b-checks.mjs static` (typecheck, lint, `pnpm check`) and `frozen`: ok; `pnpm check` once more after the runbook's sentence.
- Not run: `pnpm verify`, `pnpm kpi:k1 --gate`, the browser suites. The new cases were not run against the old code; PostgreSQL's error on an infinite time was seen by a direct query.
