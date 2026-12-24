# Independent reviews: keeper's repairs 1 (24 December 2026)

Branch `claude/keeper-repairs-1-c`, from main ad16bedf9. Four reviewers, none of whom saw the work being made, each under chain C's
review rule (order 231): run the tests, plant faults of their own, compare with the old test, follow every changed helper to its callers.

| Item | Verdict | What came of the findings |
|---|---|---|
| A, CI's database image | PASS | `docs/plan/STACK.md` corrected |
| B, reports and knowledge-playbooks | PASS | finding 1 repaired after the review (`casesEnded` waits for a body once); 2 to 4 stand |
| C, `feed.expire()` | PASS with two medium findings | M1, M2 and L1 repaired, seen again in the second look under D; L2 and L4 stand; L3 and L5 in FINDINGS and DECISIONS |
| D and E, drops and storage-default | FAIL, then PASS at the second look | 1, 2, 3, 5, 6 repaired; 4 is a follow-up in FINDINGS; the two low findings of the second look repaired after it, with a test that two planted faults turn red |
| F, sso/entry | nothing changed, nothing to review | main already held the repair |
| H, the restore's version | a patch outside the suite, not reviewed | whoever repairs the restore reviews it with the repair |
| I, the report on JSON casts | PASS with corrections | the corrections stand at the end of the report |

M1 of C proposed a longer hook limit. It was not taken: the hook waits 5 s at most and the drops go on without it.
Not reviewed by anyone else: the changes made after a last look, named "after" above (each small, each run).

## B: reports and knowledge-playbooks (K1)

### Review b: isolation tests of reports and knowledge-playbooks (ef1e56a1e)

Verdict: **PASS**. No attack or assertion is lost or weaker; every planted leak the old files caught, the new ones catch.
The repair is by cause: no case limit raised, nothing skipped or retried, no product code changed.

#### Findings
1. LOW, `packages/server/test/isolation/cases.ts:24-31`: a body that NEVER ends stays in `running` for good. Every later
   case then waits for it in `afterEach` and turns red with "Hook timed out", 60 s each (tried: "never ends", then two
   empty cases, all three red). One hang in the first case of knowledge-playbooks would cost about 16 minutes and 16 red
   cases, where the old file named one or two. It hides nothing. Repair: wait for a body once, then drop it from the set.
   Bodies here are bounded by the 10 s transaction and 20 s job limits, so a true hang is unlikely.
2. LOW, `reports.test.ts:189`: if the RUNNER itself throws or never goes idle on A's backlog, `beforeAll` fails and all
   five cases are skipped; the old file named cases 1 to 4. The run stays red (file failed, with the error's text), and
   k1.mjs counts such a file as a failure. A LEAK in a backlog job is named by case 3 (table, R3).
3. INFO, `reports.test.ts:365-366`: the two leak checks on `backlogOfA.printed` compare an empty list: the 57 backlog jobs
   print nothing. The old file had no more. What the 57 jobs put in mails was judged by neither file.
4. INFO, attack 9, second case: run alone with -t, no turn reads the segment before it is published, so a stale "nothing
   published" cache would show only in a run of the whole file (P1cache; there it is caught). -t alone: read, not run.

#### Answers to the questions asked
- Moved to `beforeAll`: the backlog of A is judged in case 3 against B and C, with a text that names it.
- Stored messages: A 4, B 3, C 4, D 2, exactly what attacks 4, 9, 9 and 12 take. All are alike ("Hello", new sender), so
  a red case cannot pass a wrong one on; it only leaves more. Each of the 21 cases is green alone with -t. A vitest retry
  would run out with a clear error; the configuration has none.
- `cases.ts`: a timed-out body and its `finally` are awaited; a late failure is swallowed, but the case is already red; a
  synchronous throw and a body without a promise are red.
- 60 s hooks: they contain, they do not hide. Cases 2, 3 and 4 still run export jobs inside their 5 s; only case 1's jobs
  and the backlog left a case limit. No case that ran out of time turned green.
- Tools: titles, FAULT_CASES, coverage, isolation reasons, THREAT_MODEL and findings.json name nothing that changed.

#### Planted faults (old test / new test; in a database of my own)
| Fault | Old | New |
|---|---|---|
| R1read export job builds B's output | case 3 | case 3 |
| R1claim export job marks B's output running | cases 3, 4 | cases 3, 4 |
| R1ctenant export job changes tenant C | case 3 | case 3 |
| R2 `report.ready` also to other members | case 4 | case 4 |
| R3toB a backlog job of A writes into B | cases 3, 4 | cases 1 to 4; 3 says "what of B the backlog of A changed" |
| R3toC a backlog job of A writes into C | case 3 | case 3, "what of C the backlog of A changed" |
| R3throw, R3hang the job runner breaks | cases 1 to 4 | file red in the setup, error text, no case name |
| P1draft, P1retired such a version reaches a prompt | attack 9 | attack 9, first case |
| P1unpub published never used | attacks 4, 9 | attacks 4, 9 second case |
| P1cache "nothing published" cached for ever | attack 9 | attack 9, second case |
| P2instr, P2one instruction (all, one hidden form) accepted | attack 5 (P2instr also 11) | the same |
| P2money money figure accepted | attack 5 | attack 5, money case |
| P2storedB a refused override changes B's and C's rows | attack 5 | attack 5, two cases |
| P3tenant, P3segment tenant or segment of the input used | attack 5 | attack 5, third case |
| P4all overrides of every tenant read | attacks 1 to 4, 9 | attacks 1 to 4, 9 |
| P7limit aiRequests not enforced | attack 12 | attack 12 |
P2stored (refused text stored in A) proves little: my fault ended in a 500, red in both files.

#### Assertions, old against new
None gone. Attack 5: B's and C's rows are now also compared after each group. Case 3: C compared from its creation to the
end, new. Case 1's last `runWs()` is now in `afterEach`, where an error still turns the case red.

#### Times (ms, body only; limit 5,000)
| | idle | 12 loops, 3 runs | 20 loops |
|---|---|---|---|
| new, slowest case | 541 | 1,698 (attack 5, instructions) | 1,757 (attack 6) |
| new, reports case 3 / attack 9 | 496 / 491 | 1,003 / 1,378 | under 1,757 |
| old, reports case 3 / attack 9 | 1,536 / 2,181 | 4,549 / 4,223 | both over 5,000 |
| new `beforeAll` reports / playbooks | 5,671 / 4,236 | 14,345 / 8,468 | 19,557 / 10,292 (limits 300 s / 120 s) |
No new case comes near 5,000 ms. The original red came back with 20 loops: old case 3 and attack 9 timed out and pulled
case 4 and attacks 10 and 11 red with them (1 run); new green in 3 of 3 runs. With a short time limit forced: old attack 10
red after attack 9 in 2 of 2, new only the timed-out cases red in 2 of 2.

#### WHAT I RAN
- both files as committed: 21 of 21, idle; again with the K1 configuration: 21 of 21; every case alone with -t: green.
- 21 planted faults, old and new copies side by side; 4 load runs with 26 loops gave no result (my 90 s cut-off).
- a file of 11 small cases against `cases.ts`; R3throw left no extra row in `jobs.due`.
- biome on the 3 files, `tsc` of packages/server, `pnpm check`, `findings.mjs --schema`: ok. 8 tool test files
  (k1, k1-faults, k1-verdict, vitest-projects, count, shards, floating-promises, findings): 178 of 178.
- K1 whole, by the other run, not by me: its logs show 0 leaks of 3,617 cases, three times.
- NOT run: `kpi:k1:selftest`, `pnpm verify`.
#### WHAT I READ
The commit, both files old and new, cases.ts, fresh.ts, faults.ts, whole.ts, the jobs harness and runner, reports-export,
playbooks, k1.mjs, k1-selftest.mjs, k1.vitest.config.ts, vitest's own time-out code, the documents that name the cases.
Worktree clean; my database, copies and loops are gone.

## C: tests of `feed.expire()`

### Review c: tests of feed.expire() in a copy of the scratch template (9e7489da9)

**Verdict: PASS** for tenant isolation (K1) and for the repair itself. Two medium findings (M1, M2) should be
repaired before or right after the merge: both are new risks of the copy, not a weaker check.

#### Findings
- **M1, medium. The drop of the copy has only the default hook limit of 10 s.** `packages/db/test/dated/scratch.ts:134`
  (`afterAll` without a limit), now used by five files of the normal suite; before, none of them dropped a database.
  `drop database` waits for a checkpoint. Measured beside load: up to 7.6 s (table below). A hook that ends after 10 s turns
  the file red although every case passed; proven with a hook of 10.5 s ("Hook timed out in 10000ms"). I did not see one of
  the five go red by it. Repair by cause: do not wait inside a 10 s hook (give this hook `SCRATCH_TIMEOUT_MS`, as the create has).
- **M2, medium. A copy left by a crash is never removed (claim refuted).** Killed definer-temp-types while its copy was there:
  `erp_k1definer_5d8f11b4` (28 MB) stayed, also after the next whole run with the global setup. Nothing in tools/db names these
  prefixes, and the names are random, so they add up. Neighbour helpers do clean: `registry/scratch.ts:43-51` (by age),
  `staff-roles/scratch.ts:112`. A cleanup by prefix must spare a run beside it, so by age in the name.
- **L1, low. A shared database where `feed.expire()` is missing or no longer SECURITY DEFINER is skipped in silence**,
  `definer-temp-types.test.ts`, `expiryDatabase`: `if (shared.length > 0 && ...)`. The five files are then all green (D5, D7), where
  old changes, feed-roles and expire-job were red. K1 as a whole still goes red: `lifecycle.test.ts:642` asks every tenant
  database for it. Better: ask that every tenant database has the function.
- **L2, low. Drift around the function in a shared database only is no longer noticed** (D9: two parts of the ring with another
  owner; old: three files red, new: none, nor lifecycle or tables). Not reachable by a migration, which reaches the copy too.
- **L3, low. "No test expires the shared one" is not true:** `packages/server/test/background/cron.test.ts` still calls it once
  in the shared database through the cron route (counted with a sequence in a database of mine). It cannot go red by the
  lock (the job logs it), but its waiting truncate can still hold up or deadlock another file.
- **L4, low. "A copy from an old template is impossible" holds for migrations, not for all code:** the name hashes the migrations,
  `migrate.ts` and the logs flag, not what `migrate.ts` imports (`dated-parts.ts`, `generated/apply.ts`). Older than this commit; does not touch
  `feed.expire()`, whose text is in migration 0600.
- **L5, low. Stale text:** `docs/DECISIONS.md:9341` still says both K1 files take another turn through `feed-lock.ts`, now deleted.
- Older, not of this commit: "the second call truncates nothing" (`feed-roles`) cannot fail for F4: a second truncate in the
  same transaction keeps the file. Old and new are both green.

#### Planted faults (old and new files run side by side on the same database)
F = in migration 0600, so in the shared database and in the copy. D = in the shared database only. P = product code.
| Fault | Old tests | New tests |
|---|---|---|
| F1 empties today instead of tomorrow | feed-read, feed-roles, changes red | the same three red |
| F2 also empties 13 days back | feed-read, feed-roles, changes red | the same, and expire-job red |
| F3 never empties the tick part two hours ahead | feed-roles red | feed-roles and expire-job red |
| F4 truncates without asking the size | green | green |
| F5 not SECURITY DEFINER | feed-roles, expire-job, changes red | the same, and definer red |
| F6 no pg_temp in search_path, a bare type (F-17) | definer red | definer red |
| F6b the same, only where a part is truncated | **green** | definer red |
| F7 no grant to erp_admin | green | definer red |
| F8 PUBLIC may execute | definer red | definer red |
| D1 other body | changes red, definer green | definer red, changes green |
| D2 lock_timeout, D3 owner, D4 search_path, D6 extra grant | definer green (only it was run) | definer red, each |
| D5 invoker, D7 dropped | feed-roles, expire-job, changes red | five files green; lifecycle (K1) red |
| D8 a second feed.expire(int) | definer red | definer red |
| D9 owner of two parts | feed-roles, expire-job, changes red | green |
| P1 expireFeed calls nothing | feed-read red | feed-read, expire-job red |
| P2 the job leaves out `main` | expire-job red | expire-job red |
| P3 the job's default expires nothing | green | expire-job red |
| K1 leak `policy` on a copy of mine | not run | changes red on the case the self-test pins; definer green |

#### The questions
- Same function: yes. Name, arguments, owner, settings, executors, PUBLIC and the whole definition are compared (D1 to D4, D6, D8 red).
  Only `feed.expire` is taken out of the shared visits; an entry without inputs still fails. Gap: L1.
- changes.test.ts case 5: assertions unchanged, one own tenant's row per slot; the old one asserted nothing on other tenants either.
- Assertions: none gone. feed-roles is stricter (exactly four parts), expire-job is stricter (14 and 2 parts left).
- Split: green, 52 of 52. No longer covered there: the call itself in `erp_test_tenant` and `erp_test_tenant_b`; the copy
  is one database for platform and tenant. Their definitions are still compared. The job's real call over two databases is gone too.
- K1 self-test: it names only changes.test.ts (`FAULT_CASES.policy`), for a totals case this commit does not touch; still caught.
- Hooks, ms, 8 each (load average 19 to 26, others' work included): no load of mine: create 232-490, drop 152-2653; my 8 CPU
  loops and 2 table writers: create 777-1503, drop 468-4508; three at once beside that: create 779-2267, drop 202-7587.
  Without a template the copy is migrated from empty: 2.8 to 11.8 s, inside 180 s and 150 s.
- Red again: two readers of 1.5 s in a loop, 3 runs: old red in runs 1 (feed-roles) and 3 (feed-read), 55P03; new green in all.
  The old definer and changes files did not go red in these three runs.

#### WHAT I RAN
- `pnpm test` of the five files: 52 passed; six more runs with global-setup.test.ts at load average 29: 69 passed each.
- The same with ERP_TEST_ENV=split: 52 passed. K1 configuration, one worker, changes, definer, cross-cutting, client-functions: 70 passed.
- The faults above on `erp_rcc_main`, a scratch database of mine, with an untracked configuration without the global setup.
- `pnpm check` ok; biome on the changed files ok; tsc of packages/db and packages/server: no error printed.
- vitest-projects, k1-faults, global-setup tests: 89 passed in 3 of 3 runs, but in the first one FILE failed outside its cases. I
  had cut the output, so the file and the cause are not known; two repeats were green.
- NOT run: the whole K1, `kpi:k1:selftest`, `pnpm verify`.
- Left behind: nothing. Worktree clean, my databases dropped, load stopped.

#### WHAT I READ
The commit; feed-lock.ts; the five files old and new; dated/, registry/ and staff-roles/ scratch.ts; held-conn.ts; testing.ts, env.ts,
change-feed.ts; migration 0600; expire-job.ts; global-setup.mjs, rebuild-grown.mjs; k1.mjs, k1.vitest.config.ts, k1-selftest.mjs;
faults.ts, fresh.ts; lifecycle and sealed-path tests; vitest.config.ts (in part); DECISIONS.md 9325-9360. Not reports/c.md.

## A, D and E: the CI image, the drops of scratch databases, storage-default

### Review `ade`: CI image (A), drops of scratch databases (D), storage-default (E)

**Verdict: FAIL** (two high findings and one medium). A passes. The deadlock claim of D is proved. E catches every fault, but can hide a case's own error.

#### Findings

1. **High. packages/db/test/dated/scratch.ts:15 breaks `pnpm typecheck`, so `pnpm verify` and CI's `static` job.** `@erp/server-admin#typecheck` (its tsconfig includes `test`, which imports this helper) fails: `error TS7016: Could not find a declaration file for module '../../../../tools/db/lib.mjs'`. 47 of 48 packages pass. With the helper of ad16bedf9 put back, server-admin passes, so commit f5b4d1c06 brought it.
2. **High. packages/db/test/dated/scratch.ts:135-139.** The shared helper still drops all databases of a file in one `afterAll` with Vitest's default limit of 10 s: the cause this work repaired in storage-default.test.ts ("the sum passed 10 s").
   - Red here with no planted fault and no load of mine (load of the other agents about 25): `HookTimeoutError: Hook timed out in 10000ms` at scratch.ts:135 in isolation-probe.test.ts (2 databases, part of `pnpm verify`), dated/flag.slow.test.ts (4) and lifecycle/stack.slow.test.ts (only 1).
   - Under deliberate load isolation-probe and flag.slow were red in 2 of 2 runs, and in 1 of 1 run with the old helper. So the red is older than this work, but not repaired.
   - Measured under load: one drop took 0.7 to 7.9 s; four in a row 10.6, 25.5 and 19.9 s.
   - New with this commit: the hook is cut off while it waits, so the rest is never dropped. Each red run of the new helper left 2 `erp_t11a_flag_*` databases for good; the old one left none. Nothing cleans that prefix.
   - The files on feed-copy.ts use the same hook (one drop each), so they can meet it too.
   - Repair by cause: each case drops its own database in its own time, as storage-default does, or the drops run side by side.
3. **Medium. packages/db/test/storage-default.test.ts:43-46.** `finally { await dropDatabase(name) }`: when the drop fails too, its error replaces the case's own.
   - Case: a failing `expect` and a database that cannot be dropped (I set `is_template`). New: both reports say only "cannot drop a template database"; the assertion is lost. Old: the case reports its AssertionError, the hook the drop. Keep the first error (catch the drop's error when the case failed; `standing` already lets the hook try again).
4. **Low. The synchronous drop is still in other test helpers**, so the same deadlock is possible there: server-admin/test/staff-roles/scratch.ts:105 (also used by work.test.ts), server-admin/test/restore/scratch.ts:68, db/test/generated/support.ts:307,316,341,380, db/test/registry/scratch.ts:55,73, db/test/tenant/for-each-tenant.test.ts:54,122, server/test/request-path/service-unavailable.test.ts:108 and several under tools/.
   - Clearest: server/test/isolation/knowledge-playbooks.test.ts:271 drops synchronously with its staff queue still open (I logged every open and close: this file leaves one), as work.test.ts did.
   - Such a deadlock also holds up the repaired files: an async drop in another process waited 10.5 s of a 12 s `authentication_timeout`. I did not see this red in the suite.
5. **Low. tools/db/lib.test.ts:38-57** misses two faults: `dropDatabase` not awaiting psql (add `expect(ended).toBe(false)` after the loop), and `with (force)` gone (no case has a client on the database, though the comment says "whoever is connected to it").
6. **Low.** docs/plan/STACK.md:69 still says `postgres:16` in CI and 16.15 locally (now 16.16). Outside CI, tools/backup, tools/standby (node:22) and tools/print (gotenberg) Dockerfiles, built by hand, still pull from Docker Hub.

#### What is proved
- A: `16`, `16.16` and `16-trixie` at registry-1.docker.io and `16` at mirror.gcr.io all give sha256:8c56a5f8...; the bytes hash to it. The amd64 image and config from the mirror match their digests; PG_VERSION 16.16. The mirror also still serves seven older releases (16.0 to 16.15) by digest. No workflow pulls from Docker Hub. The comment is right on version, mirror and digest; I did not see a refused pull myself.
- D, the claim: own cluster, a real `postgres` client signing in, synchronous drop: 12.0 s with `authentication_timeout` 12 s, "canceling authentication due to timeout" in the log; async drop 55 to 79 ms. With 60 s and a client signing in again and again in the worker: old run.test.ts red with the original symptom (60,776 ms, "Test timed out in 60000ms"), new green twice (3.8 s, 4.0 s).
- Every call of dropDatabase, dropLeftovers, create and psqlAsync is awaited or returned (*.slow.test.ts too).
- lib.test.ts holds a sign-in open 0.13 to 0.33 s quiet, 0.3 to 0.7 s under load; 40 repeats, never red.
- work.test.ts: closing is safe for later files: the map is cleared, the next caller opens a new queue, a queue from a test opener is not closed. The old file left a client on its dropped database (server log, every 10 s).
- Assertions: none gone or narrower in the backup tests, work.test.ts or storage-default.

#### Planted faults (own cluster, old and new tests side by side)
| Fault | Old | New |
|---|---|---|
| backup: counts not from the snapshot | caught | caught |
| backup: dump without `--snapshot` | caught | caught |
| backup: wrong checksum in the sidecar | caught (13) | caught (13) |
| backup: role without BYPASSRLS let through | caught (2) | caught (2) |
| backup: temporary dump left behind | caught | caught |
| backup: table names not quoted | caught | caught |
| restore: no sha256 check / no role check / dump left behind | caught (2 each) | same |
| restore: counts not compared / non-empty target let through | caught (1 each) | same |
| restore: missing role not named | caught (2) | caught (2) |
| verify: empties a database without marker / leaves it filled / heartbeat after a failure | caught (1, 3, 2) | same |
| 0253: always split / never split / row test for size / back to legacy / file gone / syntax error | caught (2, 1, 2, 1, 2, 4) | same; nothing left behind |
| storage-default: case fails and the drop fails | own error shown | **own error hidden** |
| storage-default: case cut off at its limit | nothing left | nothing left |
| lib: synchronous drop / no `if exists` / no quoting / failure resolved | no such test | caught |
| lib: drop not awaited / `with (force)` gone | no such test | **missed** |
| CI: live file unpinned, one job unpinned, one digit, other mirror | not run | check refuses |
| CI: both files changed alike (3 ways) | not run | check passes, its test is red |

#### WHAT I RAN
- lib.test, tools/backup, ci-workflow tests: 11 files, 217 passed.
- 15 backup faults, 6 of 0253, 6 of lib.mjs, 7 of CI, as above. The backup rig on the other port fails 2 cases without a fault, old and new alike; I left them out.
- Playbooks, rollouts, fleet, lifecycle, experiments, health, jobs and three isolation files, 2 workers: 70 files passed, 1 skipped; 856 tests.
- All users of dated/scratch.ts outside feed-copy, with slow tests, storage-default, playbooks, lib.test: 3 files failed (finding 2), 16 passed, 181 tests passed.
- isolation-probe and flag.slow under load: new red 2 of 2, old red 1 of 1 (a second old run was cut off by my time limit). An earlier run of two isolation-probe cases under load passed twice.
- `verify --only check`: ok. `--only typecheck`: FAILED (finding 1). biome on the changed folders: no errors, 5 warnings. Not run: the full `pnpm verify`.
- Left clean: faults restored, own cluster removed, my databases and folders removed, nothing committed.

#### WHAT I READ
The diffs of the four commits; tools/db/lib.mjs, setup.mjs; tools/backup/run, restore, verify and their tests; dated/scratch.ts and its users; staff-roles/scratch.ts; procedures/jobs.ts; openQueue in db/src/queue.ts; migration 0253; ci-workflow.mjs and its test; the isolation rules in vitest.config.ts. Not feed-copy's five test files, not reports/D.md.

### Second look (commit b120d6a89)

**Verdict: PASS.** Findings 1, 2, 3, 5 and 6 (STACK.md) and L1 are repaired, M1 and M2 too. Finding 4 is a follow-up, as agreed. I could not refute the choice to let drops go on. Two low findings are open:
- **Low, new: scratch.ts:178.** `conns` are ended one after the other, 5 s each at most, before the 5 s wait. One connection with a query still running gives 5 + the sweep's psql + 5, over 10 s. From reading; it needs a case already cut off, so it adds a second error and never turns a green file red. Ending them side by side would close it.
- **Low, new: scratch.ts:177-181.** No test holds the hook to its two lists: with the file's own drops, or the sweep, taken out of the hook, scratch.test.ts stays green.

#### The attempts to refute it (own cluster unless said)
| Question | Result |
|---|---|
| Does the drop survive the worker? | Yes. With a sign-in held open 14 s, Vitest ended after 8 s and two drops ran on; both databases were gone afterwards (shared and isolated workers). |
| And if psql dies? | SIGTERM or SIGKILL to the whole group: the server finishes the drop by itself. Ctrl-C (SIGINT) cancels it: the databases stay whole, for the sweep. |
| A later file of the same worker | With drops pending on a sign-in of that worker, synchronous create, alter, grant, create and drop role, vacuum of pg_database and checkpoint all ran. Only another synchronous drop would wait (finding 4). |
| isolation-probe's role drops | Safe: its scratch roles hold nothing in the copies; what it grants there goes to erp_client. |
| A run beside it | Five drops of one name at once, 6 rounds: no error. |
| Can the sweep take a database in use? | Only one of the same prefix whose name is over 2 hours old; no file runs that long. |
| Is a failing drop still noticed? | Within 5 s yes, the hook is red. Later no, but the database stays and a later run tries again. A drop that hangs is lib.test.ts's to catch. |
| Reliance on the old names | None found in packages or tools. Databases left under the old names (without a time) are not swept. |

#### Red runs repeated (shared server, 12 CPU burners)
- isolation-probe and dated/flag.slow: green 5 of 5 (before: red 2 of 2). Three to five databases stood when Vitest ended; none 12 s after the last run.
- lifecycle/stack.slow, isolation-probe and packages/db/test/dated with slow tests: green 2 of 2 (11 files, 77 tests each); none left.

#### Planted faults
| Fault | Result |
|---|---|
| storage-default: case fails and drop fails | **own error shown**, the drop's beside it from the hook |
| storage-default: case passes and drop fails / case fails and drop works | red with the drop's error / own error, nothing left |
| lib: drop not awaited / without force | **caught** 3 of 3 each (missed before) |
| dropWithin: one after the other, no limit, failure swallowed, late failure unhandled, never drops, not waited for | caught (6) |
| leftBehind: age ignored, 30 minutes, never, name not anchored | caught (4) |
| hook without its own drops / without the sweep / wait of 60 s | missed (3): the low finding above |
| L1, erp_test of my own cluster: feed.expire gone / SECURITY INVOKER | caught; the commit before passed both |
| L1: execute taken from erp_client, search_path reset | caught, before too |
| L1: gone or SECURITY INVOKER in the template as well | caught; the test of ad16bedf9 passed both |
| L1: search_path reset in the template as well | not caught, nor by the test of ad16bedf9 |

#### WHAT I RAN
- `verify --only typecheck` ok (from cache; server-admin's own `tsc` run again: ok), `--only lint` ok, `--only check` ok.
- lib.test, tools/backup, dated, storage-default, the five feed files, playbooks: 26 files, 266 tests passed.
- definer-temp-types with ERP_TEST_ENV=split: 6 passed. Not run: the full `pnpm verify`.
- Left clean: worktree, own cluster and databases removed, nothing committed.

#### WHAT I READ
The whole commit; scratch.ts, feed-copy.ts, isolation-probe.test.ts (roles, hooks, copies), expiryDatabase and its callers, Vitest's watchdog.

## I: the report on JSON casts

### Review i: autobuild/reports/keeper-repairs-1.json-casts.md (commit 32fc30e15)

Verdict: PASS, with corrections. I found no wrong verdict and no third faulty write. The later session can follow the document.

#### Findings

1. Low. Section 9 misses casts; all are right, so "Wrong: 3" stands but "235 rows / Right: 232" is not the full count.
   - packages/server/src/experiments/row.ts:126, a built mark `$n::text::jsonb` (columns versions, goals, stages, forecast).
     Platform pool: server-admin/src/experiments/store.ts:63, 137. Tenant pool: server/src/experiments/tenant-store.ts:63, 75.
     So platform.experiments, a table on the affected pool, has no row in the list for its main writes.
   - packages/records/src/store/rollup/answer.ts:62, `$n::text[]::jsonb[]`, a list of JSON texts, tenant pool.
2. Low. Section 1 and the "error" cells of section 2 (A with `$n::text::jsonb`; storeConn `$n::jsonb`; pg-boss) are wrong for the
   EMPTY array: `[]` is sent as `{}` and stored as an empty OBJECT, with no error (RUN on authDb, storeConn and driver `pg`).
   No product place passes a raw array there. It matters for the check in section 8.5 and for new code on storeConn.
3. Low. "billing.plans fails for every workspace's billing user" needs a limit: only workspaces that have `billing.self_service`;
   without it the endpoint answers 404 before it reads plans. The feature is granted by override (READ).
   One detail is worse than written: a plan saved with an EMPTY description also breaks it (the string "{}").
4. Low. Section 3, trials: "keeps the plan's own limits" leaves out that the offer's column defaults are lost too (external mail 0,
   200000 AI tokens, 1 GB storage, rate.key 60). An offer saved with limits has no trial limit at all until its row is repaired.
5. Low. Section 7, apply.ts:1017: a string in `record_type_moves.last_error` cannot exist; the table checks that it is an object.
6. Low. Section 8.6: two more comments explain the old behaviour and need new words: server/src/experiments/row.ts:125 and
   server-admin/src/config/store-conn.ts:8-10.
7. Section 4, INFERENCE: now supported. See claim 9. It can no longer be proved for that one run.

#### Claims tested

| # | Claim | Result |
|---|---|---|
| 1 | Table of section 2: authDb admin and client, connect, sql.json, storeConn, openTenantPool, withConn; 4 forms, 6 values | right, except the empty array (finding 2) |
| 2 | pg-boss row (driver `pg`, `$n::jsonb` only) | right, same exception |
| 3 | trials.ts:232 stores a string (was READ) | right, now RUN through `trials.offers.save` with an id |
| 4 | trials.ts:223 and plans.ts:204 store a string | right, RUN through the real procedures |
| 5 | A string of trial limits only adds the keys "0", "1" ... | right, RUN: billing_state, then applyTrial |
| 6 | billing.plans answers 500 with one such public, active plan | right, RUN on the real endpoint (finding 3). Private or retired plan: 200 |
| 7 | Repair `(description #>> '{}')::jsonb` | right for plans, RUN: endpoint 200 again. Same form for limits: not run |
| 8 | After the change authDb, connect and storeConn behave as described | right, RUN with both source files edited |
| 9 | The two failures of section 4 came from a neighbour's row | supported: on a database of its own the file passes with the change; with one string row planted both tests fail with 500 (and 4 others) |
| 10 | No reader breaks after the change (list 1) | right as far as run: 2013 tests green with the change |
| 11 | READ casts on the platform pool are right (lifecycle, rollouts, fleet, restore engine, staff audit, presets, experiments) | right, RUN by column type. Playbooks, oauth_states and email_domains: only read, right |
| 12 | A bare `$n` never reaches a json column | right, own search |
| 13 | List of `postgres(` calls without the types | right and complete, own search |
| 14 | 27 functions with a json argument; 39 platform columns without a type check; metadata is `text` | right, catalogue |
| 15 | List 2 (no stored difference on the migration connection) | right by reading; not run except connect itself |
| 16 | List 3 (no text meant as a JSON string on an affected connection) | right; presets store "Hi" and "Welcome" once encoded, RUN |
| 17 | What hosted databases hold; "278 columns walked"; the first traced run | not checkable here |

#### Own methods

- A trigger on every platform, tenant and meta table with a json column, in a scratch database, noted the JSON type of every
  written value, the role and the statement. 159 test files ran under it. Strings appeared only in plans.description,
  trial_offers.limits, module_setting_presets.value (legitimate) and the totals tables (legitimate).
  It cannot see a write that was rolled back; no write to knowledge_playbooks showed up.
  Restore: options, phase_cursor, report and source_ref written by erp_admin were always objects.
- With the change, the same triggers saw only objects in plans.description and trial_offers.limits.
- Text search for every `::json(b)`, every cast built from a variable, `sql.json`, json functions, operators, and each insert's
  json columns paired with their values. Compared line by line with section 9; the differences are finding 1.
- Readers: every `JSON.parse` in the platform-side folders compared with list 1. None is missing. setting-presets.ts:60 is the
  helper behind lines 76 and 94, and it would indeed fail on a bare text if `::text` were dropped.

Planted faults: not applicable, the subject is a document. The one planted row is claim 9.

#### WHAT I RAN

- Table script on scratch database erp_rev_i, unchanged and with the change.
- Unchanged code: server-admin (19 folders) and server billing, auth, sso: 159 files, 2377 tests passed.
- Unchanged code: server-admin restore and staff-roles on a template with the triggers: 20 files, 600 tests passed.
- With the types in poolOf and connect: 97 files, 2013 tests passed (plans, trials, change-sets, templates, settings-presets,
  billing, auth, sso, billing-stage, scim, two isolation files, db/test/platform).
- An earlier, wider run with the change (also fleet, rollouts, lifecycle, export-delete and others) hit my own 590 s limit and gave
  no summary. The only failure it printed was my probe, which expected the 500. Do not count it as a pass.
- Not run: `pnpm verify`, slow tests, online steps, packages/db/test outside `platform`, hosted databases.

#### WHAT I READ

The document; tenant-db.ts, platform-api.ts, migrate.ts, store-conn.ts, plans.ts, trials.ts, setting-presets.ts, allowance.ts,
billing.ts, row.ts, both experiment stores, adapter.ts, adapter-functions.ts, the platform writers of lifecycle, rollouts, restore
and playbooks, and the SQL of plans_public, billing_state, trial_offer_resolve and tenant_runtime.

Restored: source files, probe files and config removed, git status clean, my scratch databases dropped, nothing committed.
