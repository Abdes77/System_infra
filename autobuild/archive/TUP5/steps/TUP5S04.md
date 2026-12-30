# TUP5S04 · The caller: personalCaller, personalReader, and the attack from the next desk

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S04`, which holds your full run to the source tree as it is, and `... reviewed TUP5S04`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S04 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S04-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S04-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S04`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

One function says at the start of every procedure of the part whose rows it may touch, or refuses. A test walks every procedure of the group `personal` through every attack; it is ready before the first procedure exists and tests the caller itself in every case.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.1 (makers), Q47.2, Q47.6, Q47.13; docs/design/part-47.md section 9
- packages/server/src/personal/makers.ts, settings.ts, switch.ts
- packages/server/src/context.ts (`PREVIEW_HEADER`, `previewOptions`), packages/server/src/procedures/preview-guard.ts (`readOnlyPreview`; the spec names it without its folder), packages/server/src/middleware/context.ts, src/middleware/errors.ts lines 32 to 50 (`retryError`: how an error of the contract is thrown without a handler's `errors`)
- packages/server/src/settings-module/resolver.ts (`moduleSettingsFor`), packages/server/src/procedures/offline.ts lines 40 to 60 (`refuseWrite`)
- packages/server/test/isolation/registry.ts and test/isolation-jobs/README.md (how a folder of inputs is loaded), packages/server/test/support/staff-member.ts, packages/server/test/offline (a support session and a preview in a test: `grep -rln "supportStaffMember" packages/server/test`)

## Owns

- packages/server/src/personal/makers.ts (`personalCaller`, `personalReader`), packages/server/src/personal/caller.ts (new: the rules the two call)
- packages/server/test/personal/matrix.test.ts, rows/types.ts, rows/load.ts, rows/tup5.ts, caller.test.ts (new); docs/DECISIONS.md (`- TUP5S04:` lines)

## Do not change

The `protect` list. `ownRows`, the five makers of TUP5S01, the settings and the switch stay as they are; a mistake in one is `STATUS: BLOCKED` or, when it is one line, a repair named in the report.

## Interfaces

Names are **final**: every procedure of TUP1 to TUP4 and TAS6 starts with `personalCaller`; their rows go into `packages/server/test/personal/rows/<track id>.ts`; `matrix.test.ts` and TUP2's `canary.test.ts` load the folder and are not edited.

- **`allowedParts(ctx): Promise<{ layout, fields, pages: boolean; share: 'off' | 'users' | 'users_and_teams' }>`** in caller.ts, the one judgement: feature key on **and** the switch **and** the tenant's setting **and** the user not in `offFor` (ids compared in lower case). With none of the four keys on it answers all off and reads
  nothing (no setting, no switch). The settings come through `moduleSettingsFor(ctx)`, the switch through `personalSwitch()`.
- **`personalCaller(ctx, kind: 'read' | 'change', part: 'layout' | 'fields' | 'pages' | 'share'): Promise<PersonalUser>`** in makers.ts (only that file may import `personalUser`). The spec (Q47.6): "refuses every preview (`previewOptions(...) !== null`, also as roles); in a support session lets `read` pass and refuses
  `change` (`FORBIDDEN`); refuses when the tenant's setting, `offFor` or the stop switches the part off (`NOT_FOUND`); returns a `PersonalUser`." In that order. A preview is `FORBIDDEN` (the code the neighbours use; the spec names none). A context without a tenant, a user or with an `apiKey`: `FORBIDDEN`. The feature off: `NOT_FOUND`, though the
  request path has refused it already. The user is `ctx.user.id`: in a support session the member, never the staff id. Error bodies are the contract's plain ones and name no reason, part or id. A failed read of the settings is thrown (closed), never "allowed".
- **`personalReader(ctx): Promise<{ who: PersonalUser; can } | null>`** (the loader's, TUP5S05): "no part, never throws, null for a preview, a portal visitor or a member in `offFor`". Null too when all four are off. It gives `can` back so that the loader asks once. A failed read answers null **and is logged** as `personal.reader_failed` with the
  tenant id and the error's name only. A portal visitor has a `PortalContext` (packages/server/src/portal/context.ts) and calls no member procedure: the type keeps them out; a context without `user` is null.
- **matrix.test.ts** (Q47.2, Q47.13): "a second user of the **same** tenant with the **same** role calls every procedure of the group with the first user's ids and gets what a wrong id gets, and the first user's rows are unchanged; a control in each row shows that the owner does get it, so that a broken procedure cannot pass
  as a safe one." and "walks every procedure of the group `personal`: other tenant, colleague, support session, preview, part off, member in `offFor`, stop. A procedure without rows fails. As this track has no procedure in the group yet, it tests `personalCaller` directly in every case."
  - The procedures come from the contract (`contractToJson(contract).procedures` with a path starting `personal.`), never from a list. `rows/types.ts` types a row file: by procedure path the part, the kind, `seed(world)` that makes the owner's thing, `input(ids)`, `wrongId(ids)`, `control(answer)` and `state(world)` (what must be unchanged); optional members
    for procedures whose right answer differs (TUP4's shared pages) carry a reason. The colleague's answer is compared with the wrong id's: status, code and body.
  - A pure function names procedures without rows and rows without a procedure; a test proves both on invented lists. Seven cases a procedure; for `personalCaller` itself each case for each of the four parts and both kinds.
  - rows/tup5.ts holds the direct rows. The stop is set through `usePersonalSwitch`, never in the database; each file that calls it has a top-level `afterEach(() => usePersonalSwitch(null))` (test files of a worker share their modules). A test that makes a staff member ends with `afterAll(removeSupportStaff)`.
- Rule 14: reuse `previewOptions`, `moduleSettingsFor`, the contract walk of packages/server/test/isolation/registry.ts; build no second reader of any of them.

**Tests.** matrix.test.ts titles start `matrix <case>:` with case one of `other tenant`, `colleague`, `support session`, `preview`, `part off`, `offFor`, `stop`, and `matrix coverage:`. caller.test.ts titles start `caller` (order of the refusals; a preview as roles; a builder without preview grants is no preview; an API key; no statement with the features
off, by packages/server/test/support/statements.ts; a failed settings read; the staff id never returned) and `reader`.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/matrix.test.ts 'matrix other tenant:=1' 'matrix colleague:=1' 'matrix support session:=2' 'matrix preview:=2' 'matrix part off:=4' 'matrix offFor:=1' 'matrix stop:=4' 'matrix coverage:=2'` passes, twice in a row
- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/caller.test.ts 'caller=8' 'reader=5'` passes, twice in a row
- `pnpm test packages/server/test/settings-module` passes
- `node autobuild/steps/tup5-checks.mjs surface` passes; the report has the lines `Rule 14:` and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S04` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Faults to plant: `change` let through in a support session; `readOnlyPreview` in place of `previewOptions(...) !== null` (a live preview then passes); `offFor` not asked; the switch not asked; the staff id returned as the user; a `personal.` procedure without rows (invented in the coverage test's list). Read makers.ts line by line. Is there an input by which a
request names another user? Does any refusal tell why? Would a row file with a `control` that always answers true pass?

## Out of scope

- Any procedure, `config.resolved` (TUP5S05), other tracks' rows.

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

`PortalContext` now has config, policy and store filled for a signed-in portal user (`withPortalAccess`): a portal visitor must be told by the kind of session, never by a missing config.
