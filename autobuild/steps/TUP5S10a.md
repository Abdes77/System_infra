# TUP5S10a · The company's page in the new shell, and the merge proven

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S10a`, which holds your full run to the source tree as it is, and `... reviewed TUP5S10a`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S10a >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S10a-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S10a-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S10a`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

**This step's full verify is also the first one on the merge of `main`.** So start with `node tools/verify.mjs --only typecheck` and the two `pnpm test` commands of "Done when", before you write anything: what is red then is the merge's.

## Outcome

The page `/settings/personal` of TUP5S10 stands in Settings of `main`'s new shell: its entry comes from the server, its route from a file. A part that staff stopped, or a feature that is off, leaves no trace, the entry included. A page that one person left open sends nothing as the next. And the track with `main` in it is proven whole for the first time.

Where it starts: TUP5S10 (704757f0d) was built on the old shell. `main` d6a2ca746 was merged as 44252030f, and S10 into that as 2c76b4e6c. Both merges were resolved by reading alone: no test ran on them. As they stand:

- S10's route is in apps/client/src/router.tsx, a route of its own (`PersonalSettingsPage`, `PersonalSettingsPending`, `personalSettingsRoute`); its entry of the old user menu is gone from views/shell.tsx. So the page opens at its address and nothing leads to it.
- **One test of S10 is expected to be red until this step**: apps/client/test/personal-settings.test.tsx, "personal settings page: the menu has the entry, and each part stands only with its own feature" (it looks for the entry in the user menu). The four cases "...: no entry, not found, no call" are green there for a poor reason: the user menu never has the entry now. Any other red test is a finding about a merge.
- page-data-chunks.test.tsx has `main`'s voice page and S10's page, "personal changes", side by side.

## Read

- docs/HOWTO.md, "Add a screen to the shell", parts 1 to 3; packages/server/src/shell/registry.ts and answer.ts whole; packages/server/src/procedures/me.ts from `toldFeatures` on; the entry `navigation` in packages/server/src/procedures/settings.ts
- apps/client/src/gate.ts, apps/client/src/screens/settings.voice.tsx, apps/client/src/own-api.ts; `ownWork` in apps/client/src/views/settings/scheduling.tsx; apps/client/src/views/settings/personal.tsx and personal-access.ts
- packages/server/test/shell/entries.test.ts and support.ts, packages/server/test/personal/me.test.ts, apps/client/test/shell-of.ts, apps/client/test/page-data-chunks.test.tsx, apps/client/test/personal-settings.test.tsx
- `git show --remerge-diff 44252030f -- apps packages`, the same for 2c76b4e6c; autobuild/reports/TUP5S10.md; docs/DECISIONS.md, the lines `K10R1` and `K11R1`

## Owns

- packages/server/src/shell/registry.ts, packages/server/src/shell/answer.ts, packages/server/src/procedures/me.ts, packages/server/src/procedures/settings.ts (one entry)
- apps/client/src/screens/settings.personal.tsx (new); apps/client/src/router.tsx, apps/client/src/views/shell.tsx (what S10 added goes out); apps/client/src/views/settings/personal.tsx, personal-access.ts
- packages/server/test/shell/personal.test.ts (new), packages/server/test/shell/entries.test.ts, packages/server/test/personal/me.test.ts (cases added); apps/client/test/shell-of.ts, page-data-chunks.test.tsx, personal-settings.test.tsx
- docs/HOWTO.md (added lines only), docs/DECISIONS.md (`- TUP5S10a:` lines)
- tools/kpi/personal/kup4.mjs: `STATEMENTS_BEFORE.me` and its comment, only by the rule under "KUP4"
- for repairs of the merge: the code of either side that the `protect` list does not name

## Do not change

The `protect` list: the wall itself (packages/server/src/personal, packages/db/src/personal.ts, the migrations, the isolation suite, the matrix), the frozen tests, the limits, `e2e`, and this track's checks. When only a change there can mend something, write `STATUS: BLOCKED` with the failing test and the line.

**Repairs of the merge.** What the merge broke is repaired here, by its cause, in the code of whichever side is wrong, within the rules of both. **Never by changing an expectation of `main`**: `surface` compares every assertion of `main`'s tests with the tree and refuses one that is gone. A line `main` removed stays removed. A test that is red on `origin/main` alone too is not this track's: name it, with that run, under `For the chain session:`. The report has a line `Merge:` with each repair, its cause and the test that was red (`none` when there was none).

## Interfaces

**The entry.** In procedures/settings.ts, beside `navigation` (order 50; `design` is 60): key `personal`, place `settings`, label `shell:personal.menu`, icon `pen-line`, address `/settings/personal`, features `personal.layout`, `personal.fields`, `personal.pages`, right `customize`, order 55. `personal.share` stays out: alone it shows nothing (C47-6).

- A list in `feature` means "one of them is enough", so "and `settings.module`" cannot be said today. `ShellEntry` gets one optional member, `needs?: FeatureKey`: a feature the workspace must have besides. `shellOf` asks it for an entry that is held. An entry with both `needs` and `soldApart` is refused when it is registered: what its lock would say is not defined. locks.ts does not change. One sentence about `needs` goes into HOWTO, part 1.
- **`shellOf` judges by the features told, not by those of the context.** `buildMe` works them out once, before the shell, `customerFeatures(await toldFeatures(features))`, answers them as `features` and hands the same list to `shellOf` as a parameter of its own, after `entries`. `main`'s rights.test.ts calls `shellOf(c, {}, entries)`: these calls stay as they are. Never hand over a copied context (`{ ...ctx }`): the module settings are kept by context (docs/DECISIONS.md, TUP5S08a). `ctx.features` stays whole, and the locks go on reading it: what staff stopped must never look like something to buy.
- `me.get` costs no statement more by this, with the layer or without.

**The page.** apps/client/src/screens/settings.personal.tsx in the form of settings.voice.tsx: `loadData`, `PersonalSettingsPage as default`, `Pending = chunkPending('shell', 'personal.loading')`; no `entry`, no `access`. Out go: S10's route, chunk and pending view in router.tsx (nothing of S10 is in views/shell.tsx any more). The head comment of router.tsx names the address among those found by file, no longer among the routes of its own; that of personal-access.ts no longer speaks of the menu. The page and `loadData` go on asking `personalSettingsParts` themselves: the gate only chooses what is drawn, and a `me` without `shell` (an older answer kept on the device) must not open it.

**A page left open.** `const [work] = useState(ownWork)` in `PersonalSettingsPage`: taken once, as the page opens, not at the click. `useSave` gets it: the save goes through `work.api`, what follows it through `work.cache`; `ownCache`, `onMutate` and the fourth parameter of `onSettled` go. A refusal because somebody else is signed in is not drawn as a failed save. Queries and `loadData` stay, as in scheduling.tsx.

**KUP4.** tools/kpi/personal/kup4.mjs holds that a warm `me.get` sends 20 statements, counted at aaffa6cca. `main`'s shell can read more: the public plans (kept five minutes) and, where a module sold apart could be shown locked, one setting. Before anything is said of the number, **count it on `main` alone**: a clone of the merged `main` in the scratchpad, its packages installed offline, a temporary test there with `countStatements` (packages/server/test/support/statements.ts) that warms and counts as `statementsOf` of tools/kpi/personal/api-child.ts does, on a new database of the same kind (`onDatabase` in tools/kpi/personal/shared.mjs), because the plans of the database decide what is read. Then the same count here with the layer's features off.

- `main` alone 20: the constant stays; more statements here are this track's and are repaired.
- `main` alone another number, and here the same: the constant becomes the number of `main` alone, its comment names that commit.
- Here more than `main` alone: repaired, whatever the constant says.

Then once, with nothing beside it: `node tools/kpi/personal.mjs --only KUP4 --gate`. The report's line `KUP4:` has the count on `main` alone with the commit, the count here, and what the command printed. The other readings go stale by me.ts; TUP5S09a takes them again.

**Tests.**

- packages/server/test/shell/personal.test.ts, titles starting `personal entry`: each of the three parts alone, with `settings.module`: the entry with its label, address and icon; without `settings.module`; with `personal.share` alone; without `customize`; **stopped by staff**: the only part the company has, and all of them, no entry in `me.get` and none in `device.open`, while one stopped part of several leaves it; a stop that cannot be read: no entry, and `me.get` answers; every other entry, the locks, the numbers and `ask` are the same with the stop as without; `needs` off hides an entry, and `needs` with `soldApart` is refused. The stop is given by `usePersonalSwitch`, never written, with `afterEach(() => usePersonalSwitch(null))` at the top level.
- **Red before:** register the entry first, with `shellOf` still judging by `ctx.features`, and see the cases of the stop red; name them on the line `Red before:`, with those of "left open by A".
- `main`'s entries.test.ts: the three keys into `KEYS`, and the word `personal` between `navigation` and `design` in each row that has it, in `OF_GRANT.customize` and in the list with label, address and icon; nothing else in a row moves. `all but settings.module` and `only settings.module` stay as they are. me.test.ts: one case more, a workspace with `settings.module`, where the stop takes the entry out beside the features and nothing else.
- personal-settings.test.tsx: `me` through `withShell` (its tuples hold one feature; this entry needs `settings.module` and one of three), also where a case changes features or grants: best inside the file's `meOf`, which every case uses. The entry is looked for in the list of `/settings`, no longer in the user menu: in "personal settings page: the menu has the entry, and each part stands only with its own feature" and in the four "no entry" cases, by one helper in the place of `menuEntries`, which first finds an entry that is there (Members) as `menuEntries` finds "Sign out". What S10 proved stays proven: its 26 cases stay with their titles, and no other expectation of them changes; "asks for nothing about a colleague" goes on naming every call after the page is opened.
- The same file, titles starting `personal settings page: left open by A`, over fetch, on the real client of src/api.ts. A has the page open; then (1) `me` names B and A's control is pressed before the page is drawn anew; (2) the same after a refused session (`unauthenticated`); (3) the same after an answered sign-out; (4) a save of A is on its way when B comes, and is then refused (S10's case "another user of this browser sees nothing of the first, whose save ends without a trace" has it stored; it stays as it is). No `settings/module/set` of A's goes out in B's name, no reading follows A's save, nothing is put into B's cache, no failed save is shown, and B's own page saves as before. What B's shell and page read as they open is not A's: tell the two apart in the test.
- page-data-chunks.test.tsx: the merge already gave S10's page its own features (`over`, `PERSONAL`, `personalWithout`), handed to `restart`. **`main`'s voice case stays as it is**: its workspace has no `settings.module`, and the voice page asks for a setting as soon as there is one; so `FEATURES` of the file stays `main`'s. Left for this step: `beforeAll` also imports screens/settings.personal.tsx, as it does for the other screens found by file, and shell-of.ts knows the entry, else the gate keeps the page closed.
- Every other test of `main` that lists the menu, the routes or the chunks passes unchanged: shell-entries, navigation, page-data-pages, page-data-settings, design-switch, home (apps/client/test), registration, rights, locks, module (packages/server/test/shell), packages/runtime/test/nav. `grep -rln "/settings/voice\|settings.voice\|settings.connections" apps packages tools e2e` shows whether one more holds a list.

**A limit to write down**, under `For the chain session:` (S10's report has it too): until this tab has read `me` again (up to a poll) nothing in it can know that B signed in in another one; a click in that time goes out with B's session, on this page as on every page of `main`.

## Done when

- `pnpm test packages/server/test/shell packages/server/test/personal packages/server/test/settings-module packages/server/test/billing packages/db/test/tenant-tables.test.ts packages/api-contract/test packages/api-contract-admin/test packages/server-admin/test/gate` passes
- `pnpm test apps/client/test apps/admin packages/runtime/test packages/i18n/test` passes
- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/shell/personal.test.ts 'personal entry=8'` and `... cases apps/client/test/personal-settings.test.tsx 'personal settings page=30' 'personal settings page: left open by A=4'` pass (S10's 26 and the 4 new ones); `... cases apps/admin/test/personal-switch.test.tsx 'personal switch page=22'` passes, unchanged
- `grep -n "personalSettings" apps/client/src/router.tsx apps/client/src/views/shell.tsx` prints nothing
- `node autobuild/steps/tup5-checks.mjs surface` and `... merges TUP5S10a 2b04f9a59` pass; `node tools/checks/frozen.mjs --reviewed` passes
- the full verify of the gate note exited 0; the report has the lines `Rule 14:`, `Merge:`, `Red before:`, `KUP4:`, `For the chain session:` and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S10a` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Which entry a member gets is permission code, and no one has reviewed the two merges: you review all of it, and you built none. Read `git show --remerge-diff 44252030f` and `git show --remerge-diff 2c76b4e6c` whole for `apps`, `packages` and `tools`. `node autobuild/steps/tup5-checks.mjs merges TUP5S10a 2b04f9a59` prints the files a merge settled by hand (13 before this step): your report names every one of them, by its full path, on lines starting `Merge read:`, each with what you looked for; the gate compares.
Faults to plant: `shellOf` judging by `ctx.features` again; `needs` not asked; `personal.share` among the features of the entry; the right `customize` dropped from the entry; the locks reading the told features; `toldFeatures` taken out of `features` alone; `ownWork()` taken at the click; the page calling `api` in place of `work.api`; `endOwnWork` not called at `unauthenticated`; `personalSettings` taken out of `MODULE_SETTINGS` (modules.ts). Follow `shellOf`, `buildMe` and `registerShellEntries` to all their callers. Then ask of each repair on the line `Merge:`: does it mend the cause, and does `main` still get what it had?
KUP4: repeat the count on `main` alone when the constant was changed.

## Out of scope

- The merges themselves; the staff's page `/personal-switch` (TUP5S10); new texts; `share` (TUP4); browser tests; the readings of TUP5S09a; the folder list of the check `personal-tables` (TUP5S09).
