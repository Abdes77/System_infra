# TUP5S10 · The two switch screens

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S10`, which holds your full run to the source tree as it is, and `... reviewed TUP5S10`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S10 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S10-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S10-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S10`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

An admin switches the personal layer off for the company or for single members on a page of the settings; the owner's staff stops a part for ALL companies on a page of the admin app, with a reason and a question before it. Both write through the procedures of TUP5S03. With every `personal.*` feature off a company sees no trace of it.

## Read

- docs/REQUIREMENTS.md section 23; builder rule 16 in autobuild/RULES.md. Its browser test is replaced by component tests here (ruling of the chain session: the browser suite is at its limit)
- packages/server/src/personal/settings.ts and the section `personal` of docs/SETTINGS.md (keys, limits); packages/server-admin/src/procedures/personal-switch.ts and `personalSwitch` in packages/api-contract-admin/src/contract.ts (answer, length of the reason)
- Company page, the exemplar: apps/client/src/views/settings/navigation.tsx whole; its lines in apps/client/src/router.tsx (`grep -n "NavigationSettings\|navigationSettings"`) and in the `userMenu` of apps/client/src/views/shell.tsx; picture: autobuild/designs/vanyre/mockups/NavSettingsV2.dc.html
- Staff page: apps/admin/src/routes/operations/page.tsx (the states: loading, failed, not allowed) and `useFormat` in operations/format.ts; apps/admin/src/routes/upgrades/rollback.tsx (the confirm dialog of `main`: `Dialog` of `@erp/ui`); apps/admin/src/router.tsx, apps/admin/src/views/shell.tsx (`nav`), apps/admin/src/views/shell.test.tsx
- The alerts page of track TUI19 is **not in main**. Its split is the pattern, read only: `git show origin/claude/final-build-tui19:apps/admin/src/routes/alerts/page.tsx`; for tests on the real client `renderStaffOverFetch` in `…:apps/admin/test/care-support.tsx`. Copy nothing that needs its views/page-parts.tsx or views/care/
- apps/client/test/page-data-settings.test.tsx lines 1 to 160 and 255 to 420 (the real router and shell under test)

## Owns

- apps/client/src/views/settings/personal.tsx, personal-access.ts (new); apps/client/src/router.tsx, apps/client/src/views/shell.tsx (the menu entry only); apps/client/test/personal-settings.test.tsx (new)
- apps/admin/src/routes/personal-switch/page.tsx, personal-switch-view.tsx, queries.ts (new); apps/admin/src/router.tsx, apps/admin/src/views/shell.tsx (one entry), apps/admin/src/views/shell.test.tsx; apps/admin/test/personal-switch.test.tsx (new)
- packages/i18n/locales/en.json, ar-XB.json (`pnpm i18n:test-language`); docs/DECISIONS.md (`- TUP5S10:` lines)
- autobuild/UI_DEFERRED.md: the one row `| TUP5 |` of "Part 47", nothing else. Rule 11 lets no other step do this; `surface` refuses any other line

## Do not change

The `protect` list: both procedures, the settings and `me.get` are done; a fault found there is `STATUS: BLOCKED` or a line in the report, not a repair here. Nothing under apps/admin/src/views/care/ is made, imported or named in code (branch claude/final-build-tui19).

## Interfaces

**The company's page**, `/settings/personal`, a chunk of its own with `loadData`, as `/settings/navigation` has it; no generic settings form (track TSET owns that).

- **Who.** personal-access.ts holds one pure function `personalSettingsParts(me)`, used by the menu, the loader and the page: with the feature `settings.module` and the grant `customize`, those of `layout`, `fields`, `pages` whose `personal.<part>` is in `me.features`; else none. None: no menu entry, the not-found page, no call. `me.get` leaves out what staff stopped (TUP5S05a), so a stopped part is not shown; its stored value stays.
- **Parts.** A `Switch` for each of these parts; a change is saved at once by `settings.module.set({ module: 'personal', key, value, expectedVersion })`, with the version `get` gave. What is drawn is always the server's value: after a refusal the old state stands and the failure is said (`role="alert"`); `CONFLICT` says that somebody else changed it and shows the newest values. While a save runs the controls are disabled. Afterwards `get` and `configQuery()` are read again. The page says that switching off deletes nothing.
- **`share`: not shown, not named, never sent**, also when `personal.share` is on: C47-6 is open and nothing may invite an admin to it. TUP4 adds the control.
- **`off_for`** (only with `manageMembers`, as the members in navigation.tsx): the admin's own list, a member added by a select and removed by a button. **An admin never sees whether a colleague has a personal layer**: all members are offered alike, in the order of `members.list`, with no mark, count or hint; the page calls `settings.module.get`, `settings.module.set` and `members.list` and nothing else for this; a sentence says that being listed tells nothing about what a person arranged. An id that is no member any more is drawn as "No longer a member" and can be removed, never as a bare id.
- **`keep_visible`**: menu entries only, a checkbox each ("Everyone keeps this entry"), from `configQuery()`'s `config.navigation` with the children, shown with the part `layout`. Blocks have no name a person knows outside the builder: they stay with it. Ids of the list that are not in this admin's menu are kept when saving, in their order, and counted in one line.
- Limits come from the answer's `field.maxItems`, not from a copy; a full list says so and offers no more.

**The staff's page**, `/personal-switch`, menu entry after Design and before Operations, shown by the permission of `personalSwitch.get` (`jobs.manage`: the owner's role). page.tsx reads and writes; personal-switch-view.tsx takes everything by props.

- At its head, in plain words: this stops the personal layer for **ALL companies**, not for one; nothing is deleted; servers follow within 10 s, open browsers within about a minute, with the change feed within six. Four rows (layout, fields, pages, share), each with its state in words, not by colour alone, and one button, "Stop for all companies" or "Allow again"; above them "Stop all four". The last reason and its time; no staff id.
- **The question** (`Dialog`): its title names what is stopped or allowed, its text says ALL companies, a `Textarea` with a label takes the reason. The confirm button is disabled until the reason without the spaces around it has the contract's least length, and a help text says so. Nothing is sent before the confirm button; a second click sends nothing more; Cancel and Escape close and send nothing.
- `set` takes all four values: the three that were not asked about go as the page shows them. **A stale page must not lift a colleague's stop**: right before sending, `get` is asked again; when one of the four differs from what the question was built on, nothing is sent, the page shows the new state and says so. A failure of either call stands in the open dialog, the reason typed is kept, the page keeps the old state.
- Without the permission: no entry, the page says "not allowed" and asks for nothing. The server's refusal is tested by TUP5S03 (`personalSwitch`, no right).

**Both.** Texts from the catalog, in the existing namespaces: `shell:personal.*` beside the labels of TUP5S03, `admin:personalSwitch.*`. The menu label of both is "Personal changes". Browser tests find entries by part of their name: no label contains "Upgrades", "Operations" or the label of another entry. Every state (loading, empty, failed, not allowed) is drawn; it works at 360 px; logical directions, design tokens, parts of `@erp/ui`; every control has a visible label or an accessible name that includes the row it belongs to.

**autobuild/UI_DEFERRED.md**: the row becomes `| TUP5 | TUP5S10 | (Built on <date> by TUP5S10: …; the rest stays deferred.) …`: both screens are built; there is no generic settings page; what stays is choosing blocks of `keepVisible` by pointing at them, which belongs to the builder, and `share`, which waits for C47-6 (TUP4).

**docs/DECISIONS.md**: what the page shows of `keepVisible`; `share` not shown; component tests in place of browser tests, by whose ruling; the second reading before `set`, and that a change within the same moment is still possible, because the contract names no version.

**The handover.** Under `For the chain session:` this sentence, word for word: "when TUI19 is in main, the entry moves to views/care/nav.ts right after Alerts, and the switch uses ConfirmCare (views/care/confirm.tsx)".

**Tests.** "Over fetch" means: the real client of src/api.ts, only `fetch` faked, the body of the request read; a client faked as a whole does not see that nothing was sent.

- personal-settings.test.tsx, titles `personal settings page`: each of the three switches over fetch, with key, value and version; a failed save and a `CONFLICT`; a member added and removed, the others kept; a former member; exactly the calls named above and all members drawn alike; menu entries with a foreign id kept; `share` neither drawn nor sent, and only `personal.share` on shows no page; each condition of "Who" off (no entry, not found, no call), `manageMembers` missing (no member part); a full list; names, roles and reach by keyboard; the keys equal those of docs/SETTINGS.md.
- personal-switch.test.tsx, titles `personal switch page`: the four states, reason and time; over fetch each part stopped in turn, all four, and one allowed again, with the four values sent; nothing sent before the confirm; no reason, spaces, two characters; Cancel and Escape; two clicks, one request; a failed `set` and a failed `get`; changed meanwhile; not allowed (no call); names, focus in the dialog and back on its button, the words ALL companies on page and dialog; the label against those of all other entries, in en.json.
- apps/admin/src/views/shell.test.tsx: the entry with `jobs.manage`, its place, and that `permissionOf` of `personalSwitch.get` and `.set` is that permission. The case "does not take the manage names for the read names" gets the new address, because an entry now has that permission; no other expectation changes. Name this under `Deviations:`.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases apps/client/test/personal-settings.test.tsx 'personal settings page=14'` and `... cases apps/admin/test/personal-switch.test.tsx 'personal switch page=14'` pass
- `pnpm test apps/admin apps/client/test packages/i18n/test packages/server-admin/test/personal-switch.test.ts packages/server/test/procedures/settings-module.test.ts` passes (the last two hold the server's refusals)
- `grep -c '^| TUP5 | TUP5S10 | (Built on' autobuild/UI_DEFERRED.md` prints 1
- `node autobuild/steps/tup5-checks.mjs surface` passes; the report has the lines `Rule 14:`, `keepVisible and offFor:` (what the page shows of them and why), `For the chain session:` with the sentence of the handover, and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S10` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Faults to plant: `expectedVersion` always null; the member list replaced instead of extended; `share` drawn; the condition on `customize` dropped from personal-access.ts; foreign ids of `keep_visible` lost when saving; two of the four values swapped in the staff request; the confirm button enabled without a reason; the second reading left out; the entry shown by `jobs.read`; a failed save that shows the new state. A change of apps/admin/src/views/shell.test.tsx is not under `test/`: it needs steps 1 and 2 of the gate note. Read both pages as an admin who wants to know whether one colleague has a personal layer, and as staff who believe they stop one company only: does any word, order or timing mislead?

The form rule (chain session, 24 December 2026): ask **and run**, for both pages, with a test each that reads the request: (1) what is sent when a person opens the page and saves without touching anything, and is it exactly what the server would do by itself? (2) does an untouched save change nothing, does opening and leaving send nothing? (3) does the procedure read a missing member as "none", "off" or "unlimited"? `off_for` or `keep_visible` left out of a save must not empty the list, and the staff page opened and left stops or starts nothing. The builder writes these cases; the reviewer runs them and plants a fault for each.

## Out of scope

- The generic settings form (TSET), a control for `share` (TUP4), blocks in `keepVisible` (the builder), a version for `personalSwitch.set`, views/care/, any browser test, the documents of TUP5S09b.

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

`Dialog` and `Switch` of `@erp/ui` changed by one line each; the routers and shells did not.

Two users of one browser (chain session, the keeper's order 387; not a word of it is repaired here): `main`'s runtime keeps user A's cache for a moment after user B of the same workspace and the same role signs in in a second tab, because its cache keys hold no user. That repair is chain C's (packages/runtime): do not make it. But whatever THIS step keeps in the client (a store, a map of a module, sessionStorage, localStorage, a remembered `config`, `personal` or `me.features`) is keyed by the user id of `me.get`, or dropped when that id changes. The reviewer asks and runs, in a component test: A turns a personal switch on, B signs in in the same browser: does B see or send anything of A's, and does B's own page show B's value at the first paint (never A's)? The same for two staff members on the stop for all. The report says under `For the chain session:` whether the runtime's gap can show A's value to B until chain C's repair is in `main`.

## After the second merge of main (25 December 2026, commit cb441ab8a; this wins over the text above)

Two users of one browser: the runtime's gap is repaired in `main` (`followOwner`, `leaveTo`, `onOtherUser`, `useOwnerOf`, `ownCache`; e2e/two-users.spec.ts): the report says so instead of describing an open gap. Company page: a save that writes to the cache goes through `ownCache(queryClient)` of `@erp/runtime`, as apps/client/src/views/settings/members.tsx does. Staff page: `onMutate: sameSession` and `if (isMine())` of apps/admin/src/staff-session.ts, as apps/admin/src/routes/design/page.tsx and routes/plans/page.tsx do. Mutations of both apps have `networkMode: 'always'`: a save without a connection fails at once, and that is shown. Still not in main: TAS8's switch page, TUI19's views/care, apps/admin/src/routes/alerts, a generic settings page.

## After the third merge of main (25 December 2026, commit 117915a5c; this wins over the text above)

TUI19 is still not in `main`: no views/care, no routes/alerts, no TAS8 switch page, no generic settings page; the hand-over sentence stays as it is. The admin and client shells, routers' neighbours, staff-session.ts and `@erp/ui` that this brief names did not change.

apps/client/src/router.tsx has a new `/settings/scheduling` (a chunk of its own, with its pending view): the newest pattern to compare with. apps/client/test/page-data-chunks.test.tsx lists the settings pages that are chunks of their own: if `/settings/personal` is one, it goes in there too; this file belongs to this step's work as well. apps/client/test/page-data-settings.test.tsx grew: `mountApp` is near line 338, the first `describe` near 481; its fake API answers `schedule.settings.*` one level deeper. Line numbers above that do not fit are found by name.

For something kept beside the query client, `@erp/runtime` now has `onRuntimeCacheCleared` and `onClientLeft`.
