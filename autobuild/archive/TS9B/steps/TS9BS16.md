# TS9BS16 · Independent review of the whole track

## Outcome

Somebody who did not see the work has tried to make a stored total show a person something they may not see, or something that is no longer true, over the whole diff of
the track. What was found is repaired, each with a test that failed before. `docs/REQUIREMENTS.md` section 12 asks for this before a change of isolation or permissions ships.

You are that person: judge the code, not the builders' reports. Open a report only to look up a decision after you have formed your own view.

## Read

- autobuild/steps/TS9B-common.md (all of it; also doubt its section 2)
- `sed -n '/^### 5.3/,/^### 5.4/p' docs/design/part-32.md` (what the reviewer examines), docs/contracts/permissions.md §1.5, §3 and §5.2, docs/contracts/records.md §6.7
- the track's diff: `base=$(git log --format=%H --grep='^TS9BS01' | tail -1)^; git diff $base..HEAD --stat -- packages tools docs/contracts`, then the diff itself, product code first (if the first commit has another subject, find it with `git log --oneline -40`)
- CLAUDE.md "Data"

## Owns

- every file the track changed, for repairs; tests of the track may gain cases, never lose one

## Do not change

- frozen contract tests, limits, checks (a hole in `rollup-importers` may be closed)

## Examine, and write the answer to each under `Findings:`

1. **Another tenant.** Every statement on the three tables, `change_log`, records and `record_counts`: tenant set, tenant named. The jobs, the staff procedures (ids of another tenant), the swap, the measuring tool. The four SQL functions.
2. **The caller's rule.** The reduction uses the rule, scope and moment of the live query. Each node `toConstraints` accepts, against null values, types and field classes. Can a save, a rule or a formula reach a stored total (`systemReader`, `readComputed`)? A rule with `via`, a null user id, a union of roles, a preview as roles, `policy.all`, a rule a publish or a new role assignment changed a second ago.
3. **Hidden fields.** Refusals come before anything that depends on stored totals; advice, errors, timing texts, logs, audit details and events name no field, value, bucket or count they should not.
4. **Too old or half done.** The three guards when upkeep has stood still for weeks, after a restore of the database whose epoch nobody raised; a field that was computed for a while; `computedAt` under a transaction held open, a crash after each statement, two workers, the lock, a purge while an answer is read, a rollup replaced meanwhile, an epoch change, a restore, the copying state of the record layout, a changed field, clock differences between machines.
5. **Copies.** Everything that deletes, erases, restores, moves or rewrites records; the key switched off; the export; the totals memory (no stored answer in it); an open page with the change feed on.
6. **Exactness.** Money in several currencies, averages, null keys, a removed choice option, more than 1,000 groups, counts over 10,000, hour ranges in summer time, values an index or a cast refuses.
7. **Cost.** What a tenant without the key pays per request and per day; whether a hostile tenant (many publishes, many distinct values, a publish loop) can fill the queue or the disk.
8. **Duplicates.** A second implementation of something the repository has: a MUST.
9. **Honest tests.** Break the code at five places of your choice (for example the read constraint, the epoch test, the age guard, the version rule, the state read after the answer, the lock); a test must fail for each. Undo each break. Name the place and the test.

Findings are MUST (wrong number, leak, lost data) or SHOULD. Repair every MUST and every cheap SHOULD with a named test; a SHOULD left open gets a line in `autobuild/FINDINGS.md` (`TS9B-16-<n>`). A MUST that cannot be repaired here is `STATUS: BLOCKED`. Readings are taken again by TS9BS17, on the code you leave.

**Known open points.** Read these only after you have formed your own view of the nine points, then decide each one: repair it, or give it its line in `autobuild/FINDINGS.md`.

- Reported by TS9BS11: a rollup staff switched off, then switched on or created again before `totals.sync` purged it, keeps its old row with reason `staff`; when the
  new rollup later goes away, `planRollups` never makes the definition again. Proposed: the newest row of a definition decides, as `planTenant` does for returning staff rollups.
- Reported by TS9BS11: `setEnabled(false)` on a rollup that is off for `unused` or `config` changes nothing, so the plan may make it again.
- The points "seen, not changed" in autobuild/reports/TS9BS08.review.md and TS9BS09.review.md.

## Done when

- each of the nine points has its answer with file and line, also where nothing was found
- the five breaks each made a test fail, and the tree holds none of them
- `node autobuild/steps/ts9b-checks.mjs cases <group>` passes for s01, s02 and s08 to s13, and `pnpm test:rollups` passes (it contains s03 to s07; the full verify contains the rest, so run nothing of it twice)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0
- the report has `Verify: exit 0`, `Findings:`, `Duplicates:`, `Not checked:`

## Out of scope

- New features, taste, speed.

## For the reviewer

Read the repairs as new code. If a contract text (`docs/contracts/**`) changed, name each file by full path in your report: its record line points to it, and the acceptance step looks for it there.
