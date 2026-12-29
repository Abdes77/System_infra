VERDICT: APPROVED
Independent review: Fable, high; the reviewer did not see the work

# TS6C, third merge of main: independent review

Merge commit 9fcefc79b (parents dd8ffdab6, the track, and 60cd040ec, main; base 3dc414200), read
through `git show --remerge-diff 9fcefc79b`, `git show --cc`, and each side's own diff from the base.
Read only: no test was run, no file changed but this report, nothing committed. While the review
ran, a repair commit was put on top (7e757f82f, "thirteen fleet rules, room for rehearse:split"); its
diff was read too and is named where it matters.

Nothing was found that loses or changes a line that matters for tenant isolation, sign-in,
permissions, grants or money. No MUST. Two SHOULD (acceptance limits, one document), neither about
isolation.

## Changed frozen contract file

`/home/user/System_infra/docs/contracts/tenancy.md` (sha256
a2958b172d09c965c2bd00774acd1c6d0206eb62c384dccb8266fba53529cc66 at 9fcefc79b and at 7e757f82f).
It is the only frozen file that differs from main (`git diff --stat 60cd040ec 9fcefc79b -- docs/contracts 'packages/*/test/contract'`);
`tools/contract-frozen.json` differs from main in that one line.

- Against main (3c8c2417...) it adds one sentence at the end of §1.7 (line 42: `erp_client` and
  `erp_admin` may read the sealed `dispatch` credential through `platform_api.dispatch_endpoint`, and
  no other role's) and three rows in §3: `database_tenants` (line 94), `database_touch` (117),
  `dispatch_endpoint` (118). Nothing else: 4 insertions, 1 deletion, word for word the track's
  clauses of 41bfae85....
- Against the track it holds every change of main: §1.7 keeps main's two new sentences (the
  `tenant.totals_*` functions from migration 3200, `tenant_fn.purge_order` and
  `purge_tenant_batch` of T11F) before the track's sentence; §3 keeps main's `experiments_open`,
  `experiment_unit_note`, `experiment_index_put`, `experiment_off` and the rest. The added and
  removed lines of each side are the same set before and after the merge, but the one §1.7 line
  both wrote, which holds both.
- Each clause matches its migration: 3020, 3022 and 3023 are `security definer`, `search_path =
  pg_catalog, platform, pg_temp`, revoked from `public`, granted to `erp_client` and `erp_admin`
  only. Read in the local platform database (`erp_test_platform`, `pg_proc.proacl` and
  `has_function_privilege`): `erp_dispatch` and `erp_finder_import` may execute none of the three
  nor `database_endpoint`; `erp_finder_import` may execute exactly 3 functions of `platform_api`
  (§1.10); no function of `platform_api` is executable by `public`.
- `node tools/checks/frozen.mjs` and `--reviewed`: ok, 54 files, at 9fcefc79b and at 7e757f82f.

## Findings

### SHOULD 1: four limits stand below 1.5 times the time the merged record holds

`tools/accept/suites.json` against `docs/acceptance/suites.json` (line numbers at 7e757f82f):

| Suite | Limit | Recorded | 1.5 times | Where the limit comes from |
| --- | --- | --- | --- | --- |
| `signin:existing-sessions` (suites.json:533) | 25 | 18.6 s, main's of 23 Dec (record :794) | 28 | track 25, main 30; "the lower one stands" |
| `signin:library-facts` (:539) | 25 | 19.8 s, main's of 23 Dec (:803) | 30 | track 25, main 30; the same |
| `kpi:fleet` (:167) | 70 | 49.9 s, this track's of 24 Dec (:494) | 75 | track 80, main 70 (on a reading of 8 Dec, 18.5 s) |
| `S095:test-packages/server/test/csv` (:315, extras) | 40 | 39.7 s, this track's of 24 Dec (:265) | 60 | track kept 60 for that reading; main's 40 came by git |

Failure: `pnpm accept:run` stops a green suite at its limit (the csv suite has 0.3 s of room).
`docs/DECISIONS.md:11250` says the lower limit stands "except two whose newer reading is this
track's own" (`rehearse:split`, `kpi:jobs`, both put right in 7e757f82f: 440 for 290.4 s, 505 for
334.9 s); `kpi:fleet` is the same case and is not named, and for the two sign-in suites the file
kept main's slower reading beside the track's lower limit. Putting all four right costs 13 s in the
core (12,599 + 13 is over 12,600) and 20 s in the extras (15,734 of 16,200), so it needs room found
elsewhere or a new reading of the four on the merged tree. No isolation or product behaviour
depends on it.

The seven limits the merge itself lowered all keep 1.5 times the seconds it measured on the merged
tree (21:59 to 22:01 UTC, 24 Dec): `workflow-permissions` 50/33, `billing-stage:matrix` 35/23.2,
`logs:slow` 25/13.9, `rehearse:recovery` 50/33.2, `sleep` 35/18, `worker-registry` 30/17.7,
`backup-registry` 20/10.9. No suite of main or of the track is missing (110 and 107 before, 113
now), `minPassed` is 191 and 29 as on both sides, `kpiSteps` and `tools/accept/run.mjs`
(`MAX_TOTAL_SECONDS` 12600, extras 16200) equal main. Core 12,594 s and all 15,729 s at 9fcefc79b,
12,599 and 15,734 at 7e757f82f, as the DECISIONS line says.

### SHOULD 2: the text on what keeps a dedicated database awake is no longer complete

`docs/ARCHITECTURE.md:943-958` says "Fifteen run once a day" and "two features keep a database
awake all the time". With main's new schedules, none of which has `mayWait`
(`docs/DECISIONS.md:11249`):

- `totals.sync` (`packages/server/src/jobs/totals-sync.ts:383`, every 60 s, feature
  `totals.rollups`) and its loop (`:370-371`, a continuation every 15 s while a rollup is active)
  keep the dedicated database of a tenant with that feature awake all the time: a waking schedule
  and a waiting continuation both count as work less than 5 minutes away (SPEC Q30.42 a, b).
  `mayWait` on the schedule would not change it, because the continuation is a waiting job of the
  queue.
- `experiments.tenant.tick` (hourly, `experiments.core`) wakes it every hour; `totals.check`
  (daily, feature `core`, so every tenant) and `totals.plan` (daily) make the fifteen seventeen.

Failure: an operator who switches sleeping on reads that two features prevent it; a tenant with
`totals.rollups` never sleeps and nothing says so. The second merge wrote the consequence into its
DECISIONS line; this one does not. Nothing is lost or wrong in data: the database just stays awake.
The feature starts off.

### NOTE 1: one hidden conflict was left in 9fcefc79b and is repaired in 7e757f82f

`packages/server-admin/test/lifecycle/alert-rules.test.ts:324` (main's) counted 12 units of the
default `rules` part; with the track's `database_last_open` there are 13 (`FLEET_RULES` 8,
`packages/server-admin/src/fleet/alert-rules.ts:468-476`, and 5 of
`lifecycle/alert-rules.ts`). At 9fcefc79b alone that case is red. The repair sets 13, the true
count; nothing is loosened.

### NOTE 2: `kpi:k1` has no reading on the merged tree

Its limit is main's 240 s again; the record the merge keeps (`docs/acceptance/suites.json:82`) is
this track's 257.4 s of 24 Dec 04:24, taken on a tree that already held 0f71ee65, and
`autobuild/kpi.json` K1 is main's reading. That the limit is too tight is main's known matter
(FINDINGS line 444; DECISIONS 10636 names 354.8 s on main), and the merge raises nothing, which is
the rule. But K1 on the merged tree is proven only by a run of `pnpm kpi:k1 --gate` to its end,
which this review did not see.

### NOTE 3: "`autobuild/kpi.json` is main's" holds for the conflicts only

Nine readings (K5, K7, KF1, KF2, KJ1 to KJ3, KX1, KX2) are the track's of 24 Dec, kept by git where
main had not read again; 18 entries of `docs/acceptance/suites.json` likewise. No reading is
invented; the sentence at `docs/DECISIONS.md:11249` is wider than the file.

### NOTE 4: migration 3021 has a new checksum

A database that applied the old text refuses `pnpm db:migrate` with `MigrationChangedError`
(`packages/db/src/migrate.ts:540`). The local databases (`erp_dev`, `erp_test`,
`erp_test_platform`, `erp_multi_platform`, `erp_moved_platform`, `erp_rehearsal`) hold the new
checksum 6ef3053f..., and main never had the file, so no hosted database has the old one. Another
container with databases of this branch from before the merge must make them again.

### NOTE 5: limits under 1.5 times that the merge did not set

`access-scopes` 40 for 28.8 s (the merge's own reading on the merged tree, limit left alone),
`signin:takeover` 35 for 25.9 s and `kpi:k2` 100 for 90.2 s are as on main.

### NOTE 6: main's new staff loops reach a sleeping database

The hourly lifecycle parts and the rules `partitions_short` and `default_rows` read every row of
`platform.databases` once an hour; the experiments steps `mend-index` and `upkeep` open a tenant
with an index row once a day. All within what the spec leaves out (hourly loops of part 11, a known
cost); the every-tick archive slice opens a database only for a claimed run. Not in the list of
`docs/ARCHITECTURE.md:940-958`.

## The five questions

1. **Conflict resolution: nothing lost, no meaning changed.** For each of the 35 files both sides
   changed, the set of lines the merge adds and removes against main equals the track's own diff
   from the base, and against the track equals main's own, for: `packages/db/src/platform-api.ts`,
   `contract.ts`, `queue.ts`, `index.ts`, `packages/jobs/src/registry.ts`,
   `packages/server-admin/src/app.ts`, `src/index.ts`,
   `packages/server/test/isolation-inputs/platform-api.ts`,
   `packages/server/test/isolation/client-functions.test.ts`,
   `packages/db/test/registry/grants.test.ts`, `docs/THREAT_MODEL.md`, `ARCHITECTURE.md`,
   `RUNBOOK.md`, `HOWTO.md`, `HUMAN_TODO.md`, `KPI_LOG.md`, `.env.example`, `autobuild/FINDINGS.md`.
   Three differ by what they must: `client-role.extras.json` (main's list in order, then the
   track's three; 211 entries, none twice), `tenancy.md` §1.7 (above), `fleet/alert-rules.ts` (one
   comment path). `packages/db/src/tenant-db.ts` is the track's (main did not change it).
   - `packages/server/src/auth/after-answer.ts` against main: the comment at line 24, the import at
     31, and `keepAlive(done)` at 187 in place of main's two lines; `packages/db/src/keep-alive.ts`
     holds the same symbol and the same expression, called at the same place with the same promise.
     Equal in effect. No second copy of the lookup in `packages/*/src` or `apps`.
   - `app.ts`: `capacityTick` and `lifecycleTick` both stand; the route runs drain, parts, capacity
     (inside the drain's time), fleet, rollouts, lifecycle (what is left), as each side wrote it.
   - Tests: nothing weakened. `exports.test.ts` lists both `archive-drop.ts` and `capacity.ts`;
     `fleet/alert-rules.test.ts` holds both sides' rule rows and 8 units (5 + 1 + 2);
     `text.test.ts` both; the two `tick.test.ts` switch off both ticks; `expire-job.test.ts` is
     main's file with the track's `feed-expire-asleep` case added (nothing of main removed; the
     track had not changed the case main replaced). `tools/backup/test/databases.test.ts` and
     `registry.test.ts` only await main's helpers that became async.
   - Outside these: every file only one side changed is that side's, but `autobuild/PAUSED.md`
     (deleted, as its own step 4 says), migration 3021 and the two backup tests.
2. **Hidden conflicts: none that breaks isolation, permissions or the queue.**
   - `loop` continuations (`packages/jobs/src/run.ts`): the key is built in one place
     (`packages/db/src/queue.ts:861`); lanes, drain and sleep read no `n`. Effect on sleep: SHOULD 2.
   - `oldestSeconds` (`queue.ts`, the overview): only `CLAIM_DUE` (`queue.ts:1092`) moves `run_at`
     and `tries`; the track added no other writer of `jobs.due`, so main's formula holds. The
     track's sum over databases takes the maximum (`procedures/jobs.ts:347`).
   - Lifecycle tick: runs last in the cron route and as a loop of its own in the staff worker; it
     opens no queue. Its writes go through `getTenantDb(id, 'admin')` and so send the touch;
     `purgeTenantBatch` (a statement outside a transaction) sends none and needs none.
   - `erp_finder_import`: `DbRole` is unchanged; the role holds nothing on the track's functions
     (read in the database, above).
   - `tools/standby/tables.mjs`: main's change is the totals tables only. Main changed neither
     `sweep_tenants` nor the tenant states, so `database_tenants` still answers what the walk did.
   - `adsManagersJob` in the client cron list reads the platform only.
   - The reverse: `tools/backup/test/support.ts` became async (repaired in the merge); main's count
     of rules (NOTE 1). `packages/db/test/dated/scratch.ts` changed its names; the track's fixtures
     take only `psql` from it.
3. **K1: the claim is true.** Migrations 3020, 3022, 3023 each create one function and 3021 one
   index; no `create table`. `whole.ts` and `world.ts` are main's files unchanged. The three
   functions: inputs at `isolation-inputs/platform-api.ts:253`, `:1288`, `:1295`; verdicts at
   `client-functions.test.ts:62`, `:65`, `:68` (`admitted`, rows CF-TS6C-1 to 3 of
   `docs/THREAT_MODEL.md:262-264`); cases in `isolation/registry-worker.test.ts`.
4. **Migration 3021: right and complete.** `tools/checks/migrations.mjs` (main) refuses a
   concurrent index without `if not exists` unless the file is one of the two already applied on
   hosted databases; 3021 was in no main, so changing its text is the right repair
   (`node tools/checks/migrations.mjs`: ok, 203 files). The migrator's `concurrentIndex`
   (`packages/db/src/migrate.ts:351`) matches the file after its comments are taken out (tried with
   the same expression: index `tenants_database_idx`, table `platform.tenants`), so `runStatement`
   (`:386`) drops an invalid index of that name first and fails when one is left. The index is
   valid in the local platform database. See NOTE 4 for the checksum.
5. **DECISIONS and limits.**
   - The change record of 41bfae85... (`docs/DECISIONS.md:11244`): every claim holds. 41bfae85 is
     the track's file at 44b177432 and dd8ffdab6; 371461f1 is main's at 3dc414200; the clauses are
     the one sentence and the three rows; the record of 7dc79f60 stands above it; the review file
     exists in the archive and names the file; main's merge line at 10116 names 371461f1 as a
     parent. The new merge line (11248) names 41bfae85 and 3c8c2417 (main's file at 60cd040ec), each
     a parent once, and 9fcefc79b holds both in its parents. No line of main's 11,147 is missing;
     of the track's lines only that merge line changed (the other is a line main rewrote).
   - Limits: SHOULD 1 and NOTE 5. No cap raised, no `minPassed` changed, no suite dropped.

## Not checked

- No test, no `pnpm verify`, no typecheck or lint, no browser suite, no KPI was run: a full run had
  the machine and the test database. Whether other tests of main count something the track adds
  (as NOTE 1 did) is for that run to say.
- The 1,990 files only main changed were not read beyond the job, queue, cron, lifecycle, fleet and
  role code named above.
- `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md` and `autobuild/FINDINGS.md` were compared by lines kept,
  not read for sense. The figure "12,729 s" before the lowering was not recomputed.
- The hosted side: nothing was deployed or looked at.
