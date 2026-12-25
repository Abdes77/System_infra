# TUP5S09 · The independent review of the whole track, and hardening

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S09`, which holds your full run to the source tree as it is, and `... reviewed TUP5S09`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S09 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S09-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S09-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S09`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

Someone who built none of it has read the wall between two users of one tenant as a whole, attacked it, and repaired what was wrong, each repair with a case that was red before.

The spec's one step TUP5S09 is three here: TUP5S09a takes the readings when the source stands still, TUP5S09b writes the documents. The track session merges `main` between this step and TUP5S09a.

## Read

- autobuild/SPEC.md: "Independent review", Q47.1 to Q47.16, "Frozen clauses changed"; docs/design/part-47.md sections 3, 7 and 9
- `git diff --stat 640ee88df9e6f59d4ac883bc0384b78a09e3f355...HEAD -- . ':!autobuild'`, then **line by line**: packages/server/src/personal/makers.ts, caller.ts, load.ts, sweep.ts, forget.ts, switch.ts, packages/db/src/personal.ts, the change of packages/db/src/logs.ts, tools/checks/personal-tables.mjs, both migrations 47xx, and the screens of TUP5S10 (apps/client/src/views/settings/personal.tsx and personal-access.ts, apps/admin/src/routes/personal-switch/)
- **Only then**, when `Findings:` stands in your report: `grep -n "For the chain session:\|not repaired\|left open" autobuild/reports/TUP5S*.md`. Do not let the reports tell you where to look

## Owns

- every file this track made or changed, for repairs; a test beside each repair, in packages/server/test/personal/attacks.test.ts (new) when it belongs to no other file
- docs/contracts/configuration.md and docs/contracts/permissions.md only when a clause does not say what the code does (then a new record line that names this step's review); docs/THREAT_MODEL.md (rows of the part, below), autobuild/FINDINGS.md (its form, new lines) for what is found, autobuild/FABLE_OWED.md (one row), docs/DECISIONS.md (`- TUP5S09:` lines)

## Do not change

The `protect` list, no frozen test, no limit, no test weaker than it was. If the work needs a change of a frozen contract test: `STATUS: BLOCKED` with the file and the reason.

## Interfaces

- **Reads**, as the spec orders: "`makers.ts` line by line, `ownRows`, `ownColumns`, `personalCaller`, the check and what it cannot see, `hiddenFromTenant`, the sweep's deletions and counts." Of the two screens: whether an admin learns from the page that a colleague has a personal layer, and whether staff can stop or allow a part unasked. For each write in the report under `Findings:` what you looked for and what you found, also when it is nothing.
- **Attacks** by the numbers of the table in design section 9 that this track carries. Four that no earlier step has are new cases of attacks.test.ts, titles starting `attack <n>` or `attack <name>`: `attack 14` (a statement that forgets the user), `attack 16` (the second user of the same role: `config.resolved` of both in turn, in one warm
  process, with rows of `personal_users` for each), `attack two companies` (a member of two tenants with a layer in one: the other shows nothing and its sweep leaves it), `attack leaver` (removed, 31 days, invited again on the day of the
  deletion). The others have cases already: 11 (a support session changes; a builder's preview reads, live, read-only and as roles), 17 (the admin reads the log, the export and a restore's row after a change written as TAS1 writes it, and after the sweep), the race (a write between the sweep's reading and its deletion, and at the final transaction of `forgetPersonal`) and
  the outage (switch, settings and membership unreadable in turn: the app opens, nothing is allowed that was off, nothing is deleted). For each write one line `Existing case: <attack> <file> "<title>", planted: <fault>, red: yes` after you planted the fault and saw it red. Where no case goes red, write one.
- **The reviews of all steps** are controlled here: `reviewed --control` names a step whose review was dropped after three tries (autobuild/state.json) or says nothing. Review that step yourself by the section "For the reviewer" of its brief and write one line `Reviewed here: <id> Ran: … Planted: … Callers: … Read: …` into your report.
- **Callers**: follow every function this track changed (`auditListQuery`, `readAuditPage`, `auditItems`, `buildMe`, `setTenantValue`, `resetTenantValue`, the handler of `config.resolved`, `registerServerJobs`) to all its callers, tools and staff side included, and list them under `Callers:`.
- **No access by the layer**: prove by search and a case that `config`, `permissionsVersion`, `configVersion` and `accessDigest` are the same with and without rows of the part.
- **What another track relies on**: read the exports named "final" in the briefs (`grep -n "final" autobuild/steps/TUP5S0*.md`) and check that each exists under that name and shape; list them under `Exports:`.
- **THREAT_MODEL.md**: rows for "a colleague at the next desk" (the wall is code: one maker, one builder, the check, the matrix, what remains) and "the admin and the audit log", in the form of the neighbours.
- **autobuild/FABLE_OWED.md**, this row at the end, with `>>`, without reading the whole file (the spec asks for this review on Fable at high; it is done on Opus at high, and the look on Fable is owed before the merge):
  ```
  | TUP5 | TUP5S09 | independent review of whose rows are whose, `personalCaller`, the quiet audit log, the sweep's deletions and the check (permissions; done on Opus at high, a look on Fable is owed before the merge) | `git log --oneline --grep '^TUP5S'` |
  ```
- A finding you do not repair needs its reason and a line under `For the chain session:`.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/attacks.test.ts 'attack 14=1' 'attack 16=2' 'attack two companies=1' 'attack leaver=2'` passes
- `pnpm test packages/server/test/personal packages/db/test/personal.test.ts packages/db/test/logs packages/server-admin/test/logs tools/checks/test/personal-tables.test.ts` passes
- `node autobuild/steps/tup5-checks.mjs reviewed --control TUP5S01 TUP5S02 TUP5S03 TUP5S04 TUP5S05 TUP5S05a TUP5S06 TUP5S07 TUP5S08 TUP5S08a TUP5S10` passes (never write into another step's review)
- `node autobuild/steps/tup5-checks.mjs owed TUP5S09` and `... surface` pass
- the report has the lines `Findings:`, `Existing case:`, `Callers:`, `Exports:`, `For the chain session:` and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S09` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
You review the repairs, the attacks and every line `Reviewed here:`, and you have seen none of them. Faults to plant: the user condition dropped from `ownRows`; `change` allowed in a support session; the count of `forget` skipped; `hiddenFromTenant` answering false. Each must turn a case of attacks.test.ts or of the matrix red. Then attack once in a way the report does not name.

## Out of scope

- The readings (TUP5S09a), the documents (TUP5S09b), the merge of `main`, new behaviour.

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

Read the track with `git diff origin/main...HEAD` (three dots), never from 640ee88df: that would show all of `main`.

Two users of one browser: read the shell and S10's pages with this question too (A's personal value kept in the client after B of the same role signed in); the runtime's own cache is chain C's repair, name it only.

## After the second merge of main (25 December 2026, commit cb441ab8a; this wins over the text above)

Two merges of `main` were made (aaffa6cca, cb441ab8a). Review as part of the track what was resolved by hand: `git show --remerge-diff cb441ab8a -- apps packages`, above all apps/client/src/api.ts (`readMe` drops a configuration held while nobody was known, `followOwner` of main empties the app's client when `me` names another user) and the export `ownerOf` in packages/runtime/src/data/index.ts. They are part of the wall between two users: plant a fault in each (the condition on `ownerOf` dropped; `followOwner` not called) and see a test go red. The runtime's gap that the text above calls chain C's repair is repaired in `main`: judge the two together. packages/db/src/platform-api.ts and packages/server/src/testing.ts also hold code of other tracks.

## After the third merge of main (25 December 2026, commit 117915a5c; this wins over the text above)

Read also `git show --remerge-diff 117915a5c -- apps packages`. Its hand-made part touches the wall and no review has read it: `main`'s restore now writes `versions` per table into its row of the tenant's log, and `withoutPersonalCounts` (packages/server/src/procedures/audit.ts) cuts those of the `personal_*` tables as it cuts their counts, else an admin would read how often members saved things of their own. Plant the fault: drop the `versions` cut and see packages/server/test/personal/audit-quiet.test.ts go red. Look for any other member of that row, or of any row a restore writes, that says something of a member's own.

The restore changed: the swap holds the tenant's records lock exclusively, replay hooks have an optional `before`, `run` writes only through its `tx` (`forgetPersonalIn(tx, who)` fits: check it); events set aside are judged by the snapshot (restore/point.ts); a save held up by those locks answers `TENANT_BUSY` (`isWriteHeldUp`): do the personal writes give it too, and does the sweep bear it?
