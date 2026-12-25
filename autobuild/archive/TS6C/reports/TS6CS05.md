STATUS: DONE

# TS6CS05 · Integrate the first four steps on the merged code

Verify: exit 0

One full `pnpm verify` in attempt 2 (23 December 2026, 06:41, nothing beside it), all work in place: `verify: ok in 1589.5 s`, 1,529 files passed, 26 skipped;
57,869 tests passed, 0 failed, 48 skipped; typecheck, lint and check ok in it. The full run of attempt 1 was red (5 tests, see "The repair of the setup").

## Done when

| Item | Command | Result |
| --- | --- | --- |
| merged | `node autobuild/steps/ts6c-checks.mjs merged` | `ts6c-checks merged : ok`, exit 0 |
| names | `node autobuild/steps/ts6c-checks.mjs names` | `every name was found`, exit 0; no miss, so no line is owed |
| cases TS6CS01 | `node autobuild/steps/ts6c-checks.mjs cases TS6CS01` | ok, 0.3 s of 10 s |
| cases TS6CS02 | the same | ok, 10.0 s of 15 s (failed before the repair of `worker-lanes.test.ts`) |
| cases TS6CS03 | the same | ok, 0.6 s of 6 s |
| cases TS6CS04 | the same | ok, 0.6 s of 10 s |
| cases TS6CS05 | the same | ok, 0.4 s of 8 s |
| migrate `multi` twice | `pnpm db:migrate --target multi` | exit 0 twice, `0 file(s) applied` (already migrated, so this shows a repeat is safe, not a first run) |
| frozen | `node tools/checks/frozen.mjs` | exit 0, 53 files match; the `merge of:` line for `docs/contracts/tenancy.md` stands in docs/DECISIONS.md |
| `Verify` line | `pnpm verify` | exit 0, see above |

All rows were run again in attempt 2, after the last change of code. Not run: `pnpm kpi:k1 --gate` (the gate runs it).
`pnpm test:split packages/jobs/test` passed in attempt 1 (20 files, 172 tests) and was not repeated after the change of the setup.

## What was built

- `packages/jobs/test/lanes-multi.test.ts` (new): `database_tenants` names each tenant for its own database only (`main` and `b`). One worker whose list
  names both ids runs an event's job and a scheduled job of a tenant in each database, each once, writing through `commitChange` in that tenant's own
  database; the tenant's `hosting.tenants` row stands there and in no other. It removes its tenants, plan, schedule, worker row and scratch schemas.
- **Repair, broken by the merge:** six cases of `packages/jobs/test/worker-lanes.test.ts` failed with `DatabaseMismatchError: the database routed as "x" is database "main"`.
  The file's second database is a copy of the scratch template, which since TS6A holds its own id, `main`. The file now writes the id `x` there first. No assertion changed.
- **The repair of the setup** (`prepare()` of `tools/db/global-setup.mjs`, one line and its comment). A `multi` database migrated from empty gets `lifecycle.settings` `logs` = `v2`
  (track T11A), so writes went to the new tables while five tests of TS6A read `tenant.outbox` and `tenant.audit_log`: `hosting/retry` (2), `registry/sealed-path` (2),
  `hosting/attempts` (1). The setup now sets the flag of `erp_multi_a` and `erp_multi_b` as it does for `test` and `split`.
  Proof: both read `v2` right before the full run, both read `legacy` after it with the time of its setup (06:41:29), and the three files passed in it.
  No constant holds the two names in a form the file could import (`localDbEnv('multi')` gives URLs), so they are written out.
- Product code of TS6CS01 to TS6CS04: nothing was broken, nothing changed.

Rule 14: nothing generic in this step
Decided: three lines in docs/DECISIONS.md: the new test runs over two scratch queues (its `openQueue` is the real one with the schema of the database asked for) and includes a due schedule; a copy of the template served under another id writes that id first; the setup sets the flag `logs` of the `multi` databases

Names compared:
- `names`: every text it looks for is in the code; the differences below are ones it cannot show.
- Migration numbers `3020` and `3023` to `3029`: free in every branch of origin. No branch holds `database_touch`, `dispatch_endpoint`, `queueDatabases`, `databaseCapacityTick` or `BACKUP_PLATFORM_URL` in packages, apps or tools.
- `origin/main` (869ea4c4) does not hold TS6A yet; only its head 9b907688 is merged here.
- `inTenantTransaction` no longer knows the database: it takes the tenant's place and calls `routedTransaction`, which makes the attempts through `onDatabase(databaseId, ...)`.
- `tenantDatabaseIds` reads credentials one at a time on purpose: asked together they took all four platform connections of a process and kept them for 20 s.
- `packages/db/test/registry/grants.test.ts` has no case that says `dispatch` knows the environment alone; only registry.test.ts has one (`describe('dispatch')`).
- `job_cursor_set` overwrites without a condition, so by itself it is no compare-and-set.
- The cron job `feed-expire` now opens every database of the registry every 10 minutes (packages/server/src/feed/expire-job.ts); before the merge it knew the environment's only.
- The test platform holds rows of `platform.databases` left by other tracks' tests (11 here, 129 to 131 in TS6A's), all shared, active and without a credential (finding TS6A-F6).
- `pnpm test:split` as a whole fails nine tests, as on main (finding TS6A-F5; the same nine failed here on the merged code, 4 files, 27 other tests passed). TS6A measured 1,831 s and 1,943 s for it; its suite has a limit of 960 s.
- `kpi:k1` took 233.6 s of its 240 s in TS6A's acceptance, before this track's cases.
- `docs/HOWTO.md` line 1640 says "Until TS6C the worker reaches only databases named by `DISPATCH_TENANT_DATABASE_URL_<ID>`".

Plan changes needed:
- **TS6CS06**, Read. Old: "`inTenantTransaction`, `runWriteTransaction`, `endTenantPools`, `storageScopes`". New: "`inTenantTransaction`, `routedTransaction`, `onDatabase` (only these two know the database the transaction really ran on), `runWriteTransaction`, `endTenantPools`, `storageScopes`".
- **TS6CS07**, 3. Old: "At most 8 credentials are read at once." New: "Credentials are read one at a time, as `tenantDatabaseIds` does and for the reason written there (4 platform connections per process)."
- **TS6CS07**, Owns. Old: "in registry.test.ts and grants.test.ts only the cases that say `dispatch` knows the environment alone (say each in the report)". New: "in registry.test.ts only the case of `describe('dispatch')`, which says `dispatch` knows the environment alone (say it in the report); in grants.test.ts added cases only".
- **TS6CS08**: none. Its test already gives the second database its own `hosting.settings.database_id`; the copy says `main` until then.
- **TS6CS09a**, Out of scope. Old: "The 15-minute health pass and the hourly loops that wake a database (a known cost of the design)." New: "The 15-minute health pass, the hourly loops and the cron job `feed-expire`, which since TS6A opens every registry database every 10 minutes (a known cost)." **Worth a decision:** a host that suspends after 5 minutes is then awake about half the time whatever this track does. KDB9 counts the worker's queries only and would not show it. `feed-expire` could leave alone a dedicated database that `isAsleep`; no step owns that file.
- **TS6CS09b**, 4. Old: "A compare-and-set, so two operators lose nothing." New: "`job_cursor_set` overwrites, so read and write in one transaction behind one advisory lock; two operators then lose nothing."
- **TS6CS10**, add under "Do not change": "Tests pass `databaseIds` or use a platform of their own: the shared test platform holds rows of other tracks without a credential, and each would be a `worker_down` condition."
- **TS6CS11**, 1. Old: "up to 8 at once; at least one per call". New: "up to 2 at once (each first look also reads a credential, and a process has 4 platform connections); at least one per call".
- **TS6CS12**: none.
- **TS6CS13**, the pass. Old: "platform (take `Load:` of TS6CS08; platform calls a minute)". New: "platform (take `Load:` of TS6CS08; platform calls a minute; what `feed-expire` costs a sleeping database)".
- **TS6CS14**, 3, and `STRICT` in autobuild/steps/ts6c-checks.mjs. Old: "backup-registry,test:split,kpi:k1" (part of the `--only` list; in the checks file the entry `'test:split'`). New: "backup-registry,kpi:k1", and beside it "`pnpm test:split`, once, outside `accept:run`: only main's nine failures (finding TS6A-F5)". As it stands `accepted` asks for a pass that main does not reach either, within 960 s.
- **TS6CS14**, 2. Old: "the sum with extras is at its cap". New: "the sum with extras is 16,180 s of 16,200 s, the core sum 12,275 s of 12,600 s; `pnpm check` took 114 s on 23 December, so the seven `S09x:check` limits of 180 s can give 9 s each at most: look at other suites first. `kpi:k1` ran at 97 % of its limit before this track's cases and may need room too".
- **TS6CS14**, Done when. Old: "with main's values of K1 to K7 as numbers". New: "with the values of the commit `base` prints (TS6A's head while main does not hold it; say which commit)".
- **TS6CS15**, ARCHITECTURE. Old: "(the health pass every 15 minutes, the hourly loops, the nightly copy; the design said hourly)". New: "(the job `feed-expire` every 10 minutes, the health pass every 15 minutes, the hourly loops, the nightly copy; the design said hourly)".
- **TS6CS15**, ARCHITECTURE. Old: "One added sentence in section 20.7 that points there." New: "One added sentence in section 20.7 that points there, and one in section 20.8: schedules ask `database_tenants`; `sweep_tenants`, which the text there names, is only the fallback before migration `3022`."
- **TS6CS15**, HOWTO. Old: "one line each for the roles `dispatch` and `backup`". New: "one line each for the roles `dispatch` and `backup`, and one that the sentence 'Until TS6C the worker reaches only databases named by ...' no longer holds".

Deviations:
- `tools/db/global-setup.mjs` is a file of TS6A and other tracks. It was changed by the orchestrator's decision of 23 December 2026 on the blocker of attempt 1, and only by that line.
  Pull request 140 (head 9b907688, still open) does not hold the line, so its five tests fail on a machine with fresh databases until TS6A adds it; the same line on both sides may meet in a merge.
- `worker-lanes.test.ts` was corrected in its set-up (rule 4: the fixture was wrong for the merged code).
- The brief says TS6A is in `main`. It is not yet (`origin/main` is 869ea4c4); its head is merged into this branch, which is what `merged` checks.

Skipped: none. The step has no live check.

UI: none.
