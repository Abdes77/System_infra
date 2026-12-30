# TUP5S05 · The answer: the member personal of config.resolved, the parts and what is the user's own

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S05`, which holds your full run to the source tree as it is, and `... reviewed TUP5S05`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S05 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S05-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S05-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S05`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

`config.resolved` answers the role's app exactly as before and, for a tenant with one of the four features, beside it a member `personal` in its final shape. Its parts are empty; TUP1 to TUP4 each fill one without touching another's file. An error in it never keeps the app from opening.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.4, Q47.5, Q47.16; docs/design/part-47.md sections 3, 6 (the first two code blocks and paragraphs) and 10
- packages/server/src/procedures/config.ts, packages/api-contract/src/contract/config.ts, src/schemas/config.ts and src/schemas/screen.ts (form of a schema file)
- packages/server/src/personal/makers.ts and caller.ts; packages/server/src/shell/navigation.ts (`navigationOrDefault`: a read that fails nobody)
- packages/config/src/server/loader.ts (the kept answer: its key holds the roles and, since 24 December, the shape of the member's policy, never a user), packages/server/src/notifications/recipient.ts (`Recipient`)
- docs/contracts/configuration.md section 5 (its last clause and the form), docs/contracts/permissions.md section 5 (the same); docs/HOWTO.md "How to change a frozen contract"
- `grep -rln "config.resolved" packages/*/test apps/*/test` (tests that read the answer)

## Owns

- packages/api-contract/src/schemas/personal.ts (new), src/contract/config.ts, src/index.ts; packages/api-contract/test/personal-schema.test.ts (new)
- packages/config/src/personal/own.ts, packages/config/src/personal/ids.ts (new), packages/config/src/index.ts; packages/config/test/personal-ids.test.ts (new)
- packages/server/src/personal/parts.ts, packages/server/src/personal/load.ts (new), packages/server/src/procedures/config.ts; packages/server/test/personal/load.test.ts (new)
- docs/contracts/configuration.md, docs/contracts/permissions.md, tools/contract-frozen.json (`pnpm contract:record`), docs/DECISIONS.md (record lines and `- TUP5S05:` lines)

## Do not change

The `protect` list, no frozen test. Not the loader, `resolve.ts`, `context.ts`, `me.ts`, the client (TUP5S05a). `config`, `version`, `permissionsVersion`, `configVersion` and `accessDigest` never change by a personal thing.

## Interfaces

Names are **final**: TUP1 to TUP4 build on `PERSONAL_PARTS`, `PersonalOwn`, `loadOwn`, `loadPersonal` and the schema; TAS6 and TAS11 read `personal` in the answer.

- **Schema** (Q47.5), all at once: "`can: { layout, fields, pages: boolean; share: 'off' | 'users' | 'users_and_teams' }`, `layouts: Record<string, Record<string, { order: string[]; hidden: string[] }>>`, `keep: string[]` (only ids that stand in this user's app now, never the tenant's whole list),
  `fields: { id, typeId, label, type, options, position }[]`, `pages: { id, title, position }[]`. Absent: every feature off, a builder's preview, a portal visitor." `type` is a field type key, `options` as the choice options of packages/api-contract or `@erp/records` (reuse the schema). Optional in the output, so an
  older client is untouched; `node tools/checks/contract.mjs` stays green. Not `publicApi`.
- **parts.ts** (Q47.4): "`PERSONAL_PARTS`, one entry a part: `{ key: 'fields' | 'pages' | 'layout' | 'share'; feature: FeatureKey; load?(tx, who, ctx, own): Promise<unknown>; own?(loaded): Partial<PersonalOwn>; forget(tx, who): Promise<{ read: number; deleted: number }>; sweep?(input: { db, who, access: Recipient, now }): Promise<void> }`."
  Four files `packages/server/src/personal/parts/<key>.ts`, each an empty part, and parts.ts, which lists them in the order fields, pages, layout, share: a track replaces its file and never edits parts.ts. Three members are added to the input of `sweep`, because a job's run ends at 20 s (`RUN_LIMIT_MS`, packages/jobs/src/run.ts): `commit` (the
  job's `ctx.commit`), `signal` and `until` (ms, the time to stop starting batches); and `sweep` may answer `{ again: true }`: "this user is not finished". A part that answers nothing is finished, as in the spec. TUP5S07 calls them.
- **own.ts**: `PersonalOwn` (`{ fields: { id, typeId }[]; pages: { id }[] }`), types only.
- **`loadPersonal(ctx, config)`** (Q47.5, Q47.16): "with the user of `personalReader`: with every feature off no statement; else `personal_users` by key and nothing more without a row; else the parts it names, in one read transaction." "The loader loads `fields` and `pages` first, builds `own` from what they answer, and hands it to the part `layout`;
  `loadOwn(tx, who, ctx)` gives the same to `personal.layout.change`." A part is loaded only when its mark in the row **and** its `can` are on; `layout` also gets `own`. `share` has no mark in the row and adds nothing to the answer but `can.share`. A row with `gone_since` set is read like any other: the user is here.
  - The settings and the preset are read for `can` on top of `personal_users`: "nothing more" means no part. Read both side by side. If the 3 ms of KUP4 is then missed (TUP5S08a measures), a memory of the settings per tenant of at most 5 s is the allowed way out; do not build it now. `Statements:` in the report: the statements of one warm `config.resolved` (packages/server/test/support/statements.ts) (a) **on the code before the track**, 640ee88df, with the features off; (b) after, features off; (c) after, features on, no row; (d) after, one row. Count (a) before you edit config.ts:
    `git diff --stat 640ee88df -- packages/server/src/procedures/config.ts packages/server/src/context.ts packages/server/src/middleware packages/config/src/server` prints nothing then, so what runs is the old path. (a) and (b) are the same number, and TUP5S08a holds (a) as a constant.
  - `keep`: the ids of `keepVisible` that `appIds(config)` holds. `appIds` in ids.ts is pure: the ids of the navigation items and of all blocks, nested ones too, of the resolved configuration the user gets. Look first for an existing walk over blocks (`grep -rn "children\|slots" packages/config/src --include=*.ts -l`) and reuse it.
  - In a support session the answer is the member's (design D13). `can` says what features, settings and stop allow; it does not turn off for a support session, whose changes the server refuses.
  - "An error in it answers the app without `personal` and is reported: the app never fails to open because of it." Log `personal.load_failed` with tenant id, request id and the error's name, never its message: it could hold a value. **And report it**: `throttledReport(report, 'personal:load', reportableError(error, 'personal: load failed'), { requestId })` of `@erp/jobs`, as packages/server/src/routes/cron.ts does
    (`reportableError` makes a new error of fixed text with the original's name and frame lines; the original never leaves); `report` is a parameter of `loadPersonal`, `reportError` by default. A failed read inside `personalReader` answers null and is logged there (TUP5S04).
- **config.ts**: the handler awaits `loadPersonal` and adds `personal` only when it is there; the object `config` is the very one of before (`toBe`), also in the stage `restricted`.
- **Clauses**, each at the end of section 5: configuration.md **5.14** (5.13 is taken by branch T20B, which is not in `main`; a gap is right): `config.resolved` may carry the optional member `personal` for the signed-in user, `config` is unchanged by it, when it is absent, that no error in it fails the call. permissions.md **5.8** (5.7 is TAS8's): "The
  personal layer orders, hides and adds for one user. No access decision reads it. Own fields and their values are answered to their owner only, after `getMany`." Record lines name clause, reason and `autobuild/reports/TUP5S05.review.md`.
- To know: the device copy keeps the whole `['config']` answer sealed (packages/runtime/src/device/persist.ts), so `personal` is in it, as other data of the user is; it is read again after each start.

**Tests.** load.test.ts titles start `load`: features off (no statement, by test/support/statements.ts); a user without a row; a row with one mark; the order fields, pages, layout and `own` handed on (parts injected as an argument); a preview; `offFor`; the stop; a part that throws (answered without `personal`; the log line and what the reporter was given hold the fixed text and the error's name, not its message; a second failure at once is not reported again; the throttle is one for the process, so move the clock with `vi.setSystemTime`); `config` the same object;
the colleague's answer has nothing of the first user; `keep` only ids of this app; a support session. A file that calls `usePersonalSwitch` has a top-level `afterEach(() => usePersonalSwitch(null))`. personal-schema.test.ts titles `personal schema`; personal-ids.test.ts titles `app ids`.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/load.test.ts 'load=12'` passes
- `node autobuild/steps/tup5-checks.mjs cases packages/config/test/personal-ids.test.ts 'app ids=4'` and `... cases packages/api-contract/test/personal-schema.test.ts 'personal schema=3'` pass
- `pnpm test packages/api-contract packages/server/test/billing-stage packages/runtime/test apps/client/test` passes
- `node autobuild/steps/tup5-checks.mjs record docs/contracts/configuration.md TUP5S05` and `... record docs/contracts/permissions.md TUP5S05` pass
- `node autobuild/steps/tup5-checks.mjs surface` passes; the report has the lines `Rule 14:`, `Statements:` and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S05` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Your report names both frozen files by full path: `docs/contracts/configuration.md`, `docs/contracts/permissions.md`. Faults to plant: `keep` answering the whole list; `personal` put into `config` or into the kept answer of the loader; the error let through; the original error handed to the reporter; the parts loaded without the row's mark; the preview not refused. Call
`config.resolved` as two users of one role one after the other: does anything of the first reach the second? Do the two clauses say what the code does?

## Out of scope

- The contents of any part, `applyPersonal` (TUP1), the client (TUP5S05a), the sweep (TUP5S07).

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

`main` changed packages/server/src/context.ts and packages/config/src/server/loader.ts since 640ee88df: wherever this brief compares with 640ee88df, compare with aaffa6cca (this merge) and count the baseline of `Statements:` on aaffa6cca, before your first change (nothing of this track touched `config.resolved` or `me.get` before it). `resolveConfig` takes `options.audience`; `resolvedFor` has a new signature and its key also holds the audience. configuration.md 5.13 is now there, so 5.14 follows; permissions.md still ends at 5.6: take the next free number there and keep 5.7 for TAS8 as the brief says.
