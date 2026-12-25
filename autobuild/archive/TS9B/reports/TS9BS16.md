STATUS: DONE

# TS9BS16 · Independent review of the whole track

I read the product code of the track's diff (`a0e2de495^..HEAD`, 123 files) before any report: the migration, the six files of
`packages/records/src/store/rollup/`, `totals-sql.ts`, `totals.ts`, the reduction and the matcher (`packages/records/src/rollup/`),
the three jobs, `plan-tenant.ts`, the staff procedures, the swap, the request context, the runner's `loop`, and the check
`rollup-importers`. Reports were opened only afterwards, for the known open points.

No MUST was found: I found no way to make a stored total show a person a record, a field or a number they may not see, nor a
number that is wrong and still served, except the one known case of an operator's revert or adoption (finding TS9B-16-2, decided
below). Four SHOULD were repaired, each with a test that failed before. Seven lines are left in `autobuild/FINDINGS.md`.

This is the second attempt of the step. The first was refused for one edit of `docs/ARCHITECTURE.md`; see `Deviations:` and
`For TS9BS19:`. Code and tests are those of the first attempt.

## Done when

- **Each of the nine points has its answer with file and line:** see `Findings:`.
- **The five breaks each made a test fail, and the tree holds none of them:** fourteen were made; see "Honest tests" under
  `Findings:` point 9. After the last one: `grep -rn "Date.now() < 0\|live.length < 0\|read = null;\|set('on', 'off')\|l.version > o.version\|const done = pass.horizon;" packages/records/src packages/server/src`
  gives nothing, and the five product files that were only broken, never repaired, show no difference (`git diff --stat` empty for
  `directory.ts`, `answer.ts`, `store-totals.ts`, `computed.ts`, `store/index.ts`).
- **`ts9b-checks.mjs cases` for s01, s02 and s08 to s13, and `pnpm test:rollups`:** run one after the other on the final code
  (first attempt; code and tests are unchanged since): `cases s01: ok`, `s02: ok`, `s08: ok`, `s09: ok`, `s10: ok`, `s11: ok`,
  `s12: ok`, `s13: ok` (each exit 0); `pnpm test:rollups`: exit 0, 16 files, 635 tests passed.
- **`pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0:** `K1: 0 leaks (2538 cases, 0 failed; tenant tables covered 99 of 99;
  tenant procedures covered 225 of 225; tenant jobs covered 52 of 52)`; `K2: 100% (13948 of 13948 matrix cases pass, 0 fail ...)`.
  `autobuild/kpi.json` was not changed by them.
- **The report has the four lines:** below. `node autobuild/steps/ts9b-checks.mjs fullrun TS9BS16`: ok, run after the last full
  run and after nothing else.

Verify: exit 0

The full run was made three times, each alone on the machine. First run: 58,936 passed, 1 failed, exit 1; the one failure was
`tools/db/prune-test-tenants.test.ts` ("touches no tenant inside a cutoff ... (d)", 120 s timeout), outside the track and known
(coordinator's point 5); alone it passes (40 of 40 in 24 s); line TS9B-16-8 in `autobuild/FINDINGS.md` (it says 1 of 2 runs; with
the third it is 1 of 3). Second run: 1,516 files and 58,937 tests passed, 48 skipped, exit 0. Third run, in this attempt, as the
last verify command and after the last edit of any file but this report: 1,516 files and 58,937 tests passed, 48 skipped,
`verify: ok in 1550.3 s`, exit 0. Every test of stored totals was green in all three runs.

Why a third run: in this attempt `node tools/verify.mjs --only check` was run as asked (ok in 87 s). It empties `.tmp/verify`, so
`ts9b-checks.mjs fullrun` then found no record of the full run ("the full pnpm verify must be the last verify command"). The full
verify, which contains the check, was therefore run once more and nothing after it.

Findings:

**1. Another tenant. Nothing found.**
- Every statement on the three tables names the tenant beside row-level security: `maintain.ts` (15 statements, e.g. `applyRecords`
  390 to 486, `purgeBatch` 548), `sync.ts` (9, e.g. `syncBatch` 94 to 99 on `change_log`, `checkRows`, `checkMembers` 335),
  `directory.ts:55`, `answer.ts:59`, `switch-off.ts:21`. Records are read with `r.tenant_id = $1` and the type. `plan-tenant.ts`
  reads `record_counts` and `config_state` with the tenant (127, 136).
- The four SQL functions (`3200_totals_rollups.sql`) name no table, are not `security definer`, have a fixed `search_path`, and
  `public` may not execute them. The three tables are protected with `tenant_fn.protect`.
- Jobs use the run's own `ctx.db`. Staff procedures: `tenantOf` (`totals-rollups.ts:65`) and `rollupOf` (77) read through
  `getTenantDb(tenantId, 'admin')`, so a rollup id of another tenant is `NOT_FOUND`. The swap uses the swap's own transaction
  (`swap.ts:194`). The measuring tool (`tools/kpi/totals-run.ts` 769, 848, 858) names the tenant in each statement.

**2. The caller's rule. Nothing found.**
- The reduction takes the very rule the live SQL is compiled from (`get.ts` `readAccessOrNull`: `read: rule.read`, also for
  `policy.all`), the same scope function (`ruleScope`, `condition.ts`) and one moment for rule and filter (`store-totals.ts:61`
  to 73). A rule with `via` is never reduced (70). A null user id binds as null and gives up (`constraints.ts` `constOf`).
- `toConstraints` accepts `and`, `or` of sets on one field (190), `eq` (207) and `in` (215) of a field against known constants,
  never money, and ranges on number, date and date-time (230); everything else, `not`, `ne`, `empty` and a null entry included, is
  not reduced (245). Constants are those the evaluator accepts: a date-time only in the stored form (`expr/check.ts`
  `isStoredDateTime`), so comparing them as text in `meet` is sound. A range is served only on the date field, on whole days or
  whole UTC hours (`match.ts` `align`, 228 to 262); a date-time is never a dimension (not groupable). Text is compared exactly on
  both sides (`sql/compile.ts` `test`, plain `=`).
- A union of roles is an `or` and reduces only when every branch is a set on the same field; a preview as roles is an `and`. The
  service policy's `empty(id)` is not reducible, so a run as a role is live.
- A save, a rule or a formula cannot reach a stored total: `rollups` is no member of `StoreContext`, the formula reader gets
  `liveTotals` (`store/index.ts:47`, 63). Only `withAccess` sets `fromRequest` (`context.ts:262`).
- A rule changed a second ago is reduced from the policy of the request, exactly as the live query uses it.

**3. Hidden fields. Nothing found.**
- `typeOf`, `readAccess`, the readiness of computed fields and `totalsParts` (`store-totals.ts:59` to 64) run before
  `rollupsOf` (77), so every refusal is the live one and none depends on stored totals. The filter is reduced over the visible
  fields only (72). A rule on a hidden field that is a dimension is served; grouping by it is refused before.
- Advice is one of seven words, only with `explainTotals`, which the context sets for a preview alone (`context.ts:286`).
  Log lines hold ids and an error code (`totals-sync.ts` `logRollup`, `logDataError`); audit details and events hold counts of the
  job's own work. `TotalsMismatch` (new) holds a rollup id and a count.

**4. Too old or half done. Nothing wrong found; two limits recorded.**
- The three guards are in the one statement that reads the rollups (`directory.ts:50` to 53): epoch, cursor not above the
  horizon, last pass (or creation) at most one hour old. Upkeep that stood still for weeks: live after one hour, rebuilt after 12
  days (`sync.ts` `rebuildReasonOf`, 164), the change log keeps 13.
- What a pass proves holds: horizon, time and epoch are read in one statement before the first row (`readPass`, 67), rows at or
  above the horizon are applied too, the cursor goes to the horizon only (115), and neither cursor nor time goes back
  (`greatest`). Two workers: both passes are whole in themselves, the lock is taken in every change (`totals-sync.ts:127`).
  A crash after any statement: every change is one transaction.
- `computedAt`: the pass's time when something is pending, else the transaction's time (`store-totals.ts:99`); both are the
  database's clock, as `synced_at` is, so a clock difference between machines cannot stretch the 120 s.
- A purge or a replacement while an answer is read: the state is read after the rows (`answer.ts:167`), and a rollup never becomes
  live again.
- A field computed for a while: refused as definition, and `writeComputed` switches the rollup off in its own transaction
  (`computed.ts:752`). The copying state of the record layout: maintenance and live read the same table of the transaction.
- A transaction held open: finding TS9B-16-1 (SHOULD, left open): no wrong number, but upkeep repeats its work, `fresh` is live,
  and with more changes than a slice holds no pass completes until the transaction ends.
- A restore from a dump whose epoch nobody raised, with upkeep standing still until the new transaction numbers pass the old
  cursor: finding TS9B-16-7 (accepted; the runbook asks for the epoch).

**5. Copies. One known case left open, the rest sound.**
- Writers of record rows without a change-log row were searched again (`update`, `insert`, `delete` on the record tables in
  `packages/*/src`): `writeComputed` (switch-off), the split copy and its flip (same rows and versions), the swap (rebuild in
  its transaction, `swap.ts:194`), tenant deletion (purges the three tables), and adoption or revert of a tenant without a state
  row (`packages/db/src/records-split.ts` `ADOPT_ROWS`, `REVERT_RECORDS`): finding TS9B-16-2, see the coordinator's point 3.
  Links, numbering and saves bump the version and emit a record event.
- The key off: ignored at once (`context.ts:262`), deleted by `totals.check`, whose feature is `core` (`totals-check.ts:161`,
  208). The export and the restore leave the two derived tables out (`tenant-tables.ts`, `transient`).
- The totals memory never gets a stored answer (`store-totals.ts:109` returns before `totals`, 111). An open page asks a stored
  total again every poll interval while the feed is on (`runtime/src/data/cache.ts:31`, 54).

**6. Exactness. One accepted limit.**
- Stored and live answers come from one statement (`totals-sql.ts` `totalsSql`): keys, order, money lists, the limit of 1,000
  groups and null keys are the same text. `1` and `1.0` are two stored rows and one group. A record without a date is in bucket
  `-infinity` and in no range (`answer.ts:68`). A removed choice option keeps its value and gets no position, as live. Buckets
  and periods are UTC on both sides. A count is exact and never capped (the contract says so).
- The average of a number can differ in the last digit: finding TS9B-16-3 (accepted, records.md §6.7).
- A value the database refuses sets the rollup `failed`; a damaged stored row now replaces it (repair 3).

**7. Cost.**
- A tenant without the key pays per request one `features.includes` (`context.ts:262`) and per day one platform read and one
  read of `totals_rollups` (`totals.check`); `totals.sync` and `totals.plan` are not queued for it.
- A hostile tenant: many publishes merge into one waiting plan job per tenant; many distinct values end a build as `no_saving`,
  and rows never exceed members; a publish loop rebuilds within the tenant's own slice of the bulk queue. Each change of upkeep
  writes one audit row and one event, up to four a minute while something is pending. Left open: TS9B-16-1 (held horizon),
  TS9B-16-5 (more than 8 and 24 rollups for 7 days), TS9B-16-6 (one rollup that always fails first).

**8. Duplicates.** See `Duplicates:`.

**9. Honest tests.** Each break was made alone, the named test file run, the file restored from a copy:

| Place broken | Test that failed |
|---|---|
| `store-totals.ts:71`: the read rule not reduced (`read = null`) | `store-answer.test.ts`: `role-change:`, `hidden-scope:`, `link-rule-live:`, `advice:` |
| `directory.ts:50`: the epoch test removed | `epoch-live:`, `memory-separate:` |
| `store-totals.ts` `isBehind`: the 120 s age removed | `stale-live:` |
| `answer.ts:167`: the state read after the answer ignored | `answer.test.ts`: `answer-switched-off:` (both) |
| `maintain.ts:426`: version rule `<>` made `>` | `maintain.test.ts`: `apply-version:` |
| `directory.ts:51`: the horizon guard removed | `cursor-ahead-live:` |
| `sync.ts`: `synced_at` set before the pass is complete | `sync.test.ts`: "more changes than one batch holds" |
| `sync.ts`: only rows below the horizon read | `sync-above-horizon:` and two more |
| `store-totals.ts`: `fresh` ignored | `fresh-pending-live:` |
| `store/index.ts:47`: the formula reader given stored totals | `computed-live:` |
| `sync.ts:115`: the cursor always set to the horizon | "more changes than one batch holds" |
| `answer.ts:68`: the undated bucket not excluded | `answer-no-date:`, `answer-period:` |
| `computed.ts:752`: no switch-off in `writeComputed` | `switch-off.test.ts`: `computed-toggle:`, `computed-other:` |
| `totals-sync.ts:127`: the lock not taken | `totals-sync.test.ts`: `sync-overlap:` |

## Repairs (each test failed before its repair; shown by breaking the repair again)

1. **`checkMembers` sorted every member of a rollup without statistics** (SHOULD; coordinator's point 1). It now runs through
   `forLookups` (`sync.ts:343`, `maintain.ts:353`). Test: `sync.test.ts`, "check-member: the members are compared with no sort
   where another plan exists, and the setting is put back". The time at 2,000,000 members is for TS9BS17; the TS9BS15 review
   measured 6 s against 30 ms for exactly this setting.
2. **A row staff had switched off held its definition off for good** (SHOULD; first point of TS9BS11). `planRollups` lets the
   switched-off rollup made last decide (`plan.ts:259` to 270). Tests: `plan.test.ts`, "of the switched-off rollups of a
   definition the one made last decides ..."; `server-admin/test/totals.test.ts`, "staff-switch: off, then on before the data is
   deleted ...".
3. **A damaged stored row failed every run of `totals.sync` before the tenant's other rollups** (SHOULD; TS9BS08 review).
   `TotalsMismatch` (`maintain.ts:62`) and its handling (`totals-sync.ts:223`): the rollup is replaced, the others go on. Test:
   `totals-sync.test.ts`, "a rollup whose stored rows lack what a member is taken from is replaced; ...".
4. **A hole in `rollup-importers`** (SHOULD): any file of `packages/records/src/store/` could load the maintenance code, and one
   `export ... from` there would have passed it to every importer of `@erp/records`. Only `store-totals.ts` and `switch-off.ts`
   may be loaded from there now (`tools/checks/rollup-importers.mjs:34`). Fixture `store-reexport`; `check:selftest` ok.
5. **Unstable tests** (coordinator's point 2), no case dropped, no limit of a test raised:
   - `sync-overlap:` asked whether the lock was held by taking it; the run under test could find it taken and end, after which
     nobody held it (read from the code, not reproduced). It now reads `pg_locks` (`lockHeld`), and then proves the lock is held
     by failing to take it.
   - `sync-end-to-end:` and "a transaction with more changes than a slice holds" wait until the horizon of the shared database has
     passed their last change (`horizonPast`, `test/rollup/support.ts`), up to 30 s inside their unchanged 60 s.
   - `stale-live:` no longer needs the horizon: that a pass has the save in is read from the stored answer right after the pass,
     and "nothing pending" from a tenant whose six records were there before its rollup. `caughtUp` waits for the horizon with reads
     and then makes one pass, instead of a pass every 50 ms.
   - None of the four is a fault of the product in the sense of a wrong number. The product's behaviour under a held horizon is
     real and is finding TS9B-16-1.

## The known open points, decided

- TS9BS11, a rollup switched off and on before the purge: repaired (repair 2).
- TS9BS11, `setEnabled(false)` on a rollup off for `unused` or `config`: already repaired in TS9BS11 (`holdOff`,
  `totals-rollups.ts:256`) with its test "staff-switch: off holds for a rollup the plan switched off as unused"; for `config`
  nothing is held off because the type no longer allows the definition. Nothing to do.
- TS9BS08 "seen, not changed": the failing rollup first: repaired for a damaged row (repair 3), the rest is TS9B-16-6. The
  architecture text on continuations: not changed here (the file is protected in this step); the paragraph is under
  `For TS9BS19:`.
- TS9BS09 "seen, not changed": TS9B-16-4 (publish window) and TS9B-16-5 (more than the limits for 7 days), left open.
- Coordinator 1: repaired (repair 1). `erp_perf` was not touched.
- Coordinator 2: repair 5.
- Coordinator 3, adoption or revert of a tenant without a state row: **yes, a stored answer can be wrong (too low) in that
  window**, and for longer than the earlier reports say: until the comparison of members reaches the ids of the records that
  appeared, up to (live records of the type / 2,000) days per rollup, or until staff rebuild. It needs a tenant that has the
  feature and stored totals before the online step `0250_records_split` adopted it. Not repaired: the cause is in
  `packages/db/src/records-split.ts`, outside the track's files. Finding TS9B-16-2 names the runbook lines for TS9BS19 (finish
  0250 before the key is granted; after a revert rebuild or raise the feed epoch) and a guard that could be built.
- Coordinator 4, the last digit of an average: accepted, TS9B-16-3.
- Coordinator 5: seen in the first of three full runs, TS9B-16-8; `pnpm kpi:k1 --gate` exits 0.

Duplicates:
- Found and removed: the predicate "a rollup is `building` or `live`" and its list of states stood three times (`sync.ts`,
  `totals-sync.ts`, `totals-rollups.ts`). One `isActive` and `ACTIVE` in `maintain.ts:257` to 260, exported by the entry.
- Not counted as duplicates: the local `invalid`, `notFound` and `UUID` of `totals-rollups.ts` (every staff procedure file has its
  own); `TotalsAdviceReason` in `@erp/blocks` (blocks import no API contract; the runtime's assignment ties the two at compile
  time); `forLookups` beside `readSettings` (it puts the settings back in a write transaction).
- No second statement builder, hash, canonical JSON, lock, queue, clock or policy code was found in the track's product files.
- Searched for outside code (rule 14): nothing; the repairs are platform code and small glue.

Not checked:
- The effect of repair 1 at 2,000,000 members (TS9BS17 measures it), and `checkRows` under the same condition.
- The legacy record layout: `cases <group> legacy` and `pnpm test:legacy` were not run by me; the full verify runs the split
  layout. The slow oracle (`cases s07 slow`) was not run.
- How often the repaired tests still fail: they were green in three full runs and in several runs alone, which is no proof.
  `memory-separate:` and `fresh-pending-live:` still wait for the shared horizon inside 5 s (TS9B-16-1).
- `tools/kpi/totals-run.ts` and `totals.mjs` beyond their tenant handling and their imports; the OpenAPI file, the two locale
  files and the test helpers of other packages beyond their diff stat.
- A filter value with a NUL character on a dimension: both ways end in a database error, with different codes; not run.
- That a publish refuses a changed `column` of a field was read (`packages/config/src/format/stack.ts:213`), not run.
- No browser test was run for the open page; the unit test of the runtime (`totals-stored.test.tsx`) is in `cases s10`.
- `ts9b-checks.mjs report TS9BS16` was not run: the report is the last action.

Deviations:
- The gate refused the first attempt ("The agent changed files it must not touch"): I had added one paragraph on `loop`
  continuations to `docs/ARCHITECTURE.md`, which is protected in this step and belongs to TS9BS19. The gate restored the file. In
  this attempt it is untouched (`git diff --stat -- docs/ARCHITECTURE.md` is empty); the paragraph stands under `For TS9BS19:`.
  `git status --short` was compared with what I had changed: nothing else was lost, and none of the other changed files lies in
  a path the step protects. No line of `docs/DECISIONS.md` or `autobuild/FINDINGS.md` points to the paragraph, so none was
  corrected.
- `autobuild/FINDINGS.md` got eight lines (TS9B-16-1 to -8), as the brief asks, although rule 11 names only the report.
- The check `rollup-importers` was changed (the brief allows closing a hole) and got one fixture.
- No contract text (`docs/contracts/**`) and no frozen contract test was changed by this step.
- Seven lines at the end of `docs/DECISIONS.md` (`- TS9BS16: ...`).
- The full verify ran a third time, for the reason given under the verify line above.

Skipped:
- none (no live check, no account needed).

UI deferred: none; this step built no screen.

For TS9BS19:
- `docs/ARCHITECTURE.md`, paragraph "**Continuations.**" (it still says `n + 1` only; seen by the review of TS9BS08). Add after
  its last sentence ("The handler keeps its own cursor in a durable row, so every run fits in 20 seconds."), word for word:

```
With `{ again: { loop: true } }` (track TS9B, `totals.sync`) the continuation gets the numbers 1
and 2 in turn instead of `n + 1`: the queue holds one waiting or running job per key, so a job
without an end is single per tenant, a second loop finds the other's key taken and ends, and a
scheduled start (`n` 0) beside a living loop ends the same way.
```

- `docs/RUNBOOK.md`: the two lines of finding TS9B-16-2: finish the online step `0250_records_split` before `totals.rollups` is
  granted to a tenant; after `revertTenantRecords` rebuild every rollup of the tenant (`totalsRollups.rebuild`) or raise its feed
  epoch (`bumpFeedEpoch`).

## Files changed

- Product: `packages/records/src/rollup/plan.ts`; `packages/records/src/store/rollup/{maintain,sync,index}.ts`;
  `packages/server/src/jobs/{totals-sync,totals-check}.ts`; `packages/server/src/totals/plan-tenant.ts`;
  `packages/server-admin/src/procedures/totals-rollups.ts`; `tools/checks/rollup-importers.mjs` and its fixture
  `tools/checks/fixtures/rollup-importers/store-reexport/`.
- Tests: `packages/records/test/rollup/{plan.test,store-answer.test,sync.test,support}.ts`;
  `packages/server/test/background/totals-sync.test.ts`; `packages/server-admin/test/totals.test.ts`.
- Documents: `docs/DECISIONS.md`, `autobuild/FINDINGS.md`.
