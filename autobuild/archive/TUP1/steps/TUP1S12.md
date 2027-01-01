# TUP1S12 · Together with the user's own pages

## Outcome

`main` holds track TUP3 (own pages, `/my/<id>`), and the two tracks work as one: a user can put an own page anywhere in the menu or hide it, and it is drawn once, under its own address. Who came back to the company keeps both (TUP1S11).

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything on bundle 23, which carries this head. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- No test is skipped, loosened, retried or run less often, and no limit is raised.
- Labels of the report stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S12: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- packages/runtime/src/personal/pages.ts (its comment says what is owed once `applyPersonalNav` draws the menu), usePersonal.ts, laying.ts; packages/runtime/src/nav/menu.ts and RuntimeShell.tsx; packages/runtime/src/AppRuntime.tsx
- apps/client/src/views/shell.tsx, page-data.ts, device.ts **as they stand now**: git joined shell.tsx of the two tracks without a conflict, so nobody has judged it
- `applyPersonalNav` in packages/config/src/personal/apply.ts and `PersonalOwn` in layout.ts; packages/server/src/personal/load.ts and keep.ts, parts/layout.ts and the part of the own pages
- autobuild/archive/TUP3/HANDOVER.md; autobuild/SPEC.md Q47.103
- packages/server/test/personal/return.test.ts (TUP1S11)

## Owns

- every path the steps before own (the map `OWNS` in autobuild/steps/tup1-checks.mjs)
- packages/runtime/src/personal/pages.ts and its test; packages/runtime/test/personal/own-pages-menu.test.tsx (new); apps/client/src/views/shell.tsx
- packages/server/src/personal/, packages/server/test/personal/return.test.ts

## Do not change

The `protect` list. No assertion of TUP3 or of this track is weakened: where a test of TUP3 says how its own fallback works (a menu nobody arranged), it stays true.

## What to do

1. **The merge.** The track session merged `main` before you began. Read how the shared places were joined: contract/index.ts, procedures/index.ts, assistant/rules/personal.ts, test/isolation-inputs/personal.ts, runtime index.ts and nav/RuntimeShell.tsx, db schema/tenant.ts and tenant-tables.ts, server-admin lifecycle/export.ts and restore/versions.ts, their tests and counts, and shell.tsx. Repair what one side lost, and what is there twice.
   The track session ran the tests of all shared places on the joined tree: 13,196 of 13,200 pass. Four fail, each where the two tracks' tests meet. Judge each anew; the product is repaired where it is wrong, and no expectation is loosened:
   - packages/server/test/assistant/rules.test.ts, `of the personal layer are found by none of the words that find a row of records`: the words of `pages.*` (TUP3) hold "open" and "delete". Find out with cases in find.test.ts whether "open a deal", "delete a deal", "rename a deal" and the like still find the row of `records` first. If not, TUP3's words change. If so, say in the case which rows it is about and keep it whole for `layout.*` and `admin.*`; the titles of all rows of `personal` stay free of "company".
   - packages/server-admin/test/restore/record-version.test.ts, `a row the product deleted for good ..`: `personal_layouts` and `personal_pages` come back at 5, not 4. They share the audit action `personal.changed`, so an entry of the one counts for the other (`loggedVersions`). Too high is safe, too low is not: show that it can never be too low for a page, whose entry names its version. Give the two things to two members in the test, or state the exact number with its reason.
   - apps/client/test/personal-layout.test.tsx, `client 4`: with `personal.layout` off and `personal.pages` on the menu now has the own page ("My week") behind the role's entries. That is right (point 2, the fallback); the case says so.
   - packages/server-admin/test/export-delete/personal-layer.test.ts, `holds nothing of a member's own change ..`: two cases write into one workspace, so the second sees the setting's row of the first. Give the second its own workspace, or compare with what was there before; the product is right.
2. **One menu.** Where `applyPersonalNav` draws the menu it places the own pages, and `withOwnPages` adds nothing to it: a page the user hid must not come back at the end of the menu. Where the layer's code is not there (feature `personal.layout` off, a layer that cannot be loaded), `withOwnPages` stays the fallback, unless that would show a page the user hid: then say in the report which of the two you chose and why.
3. **An own entry** has the title of the page and the address `ownPageHref` (`/my/<id>`, never `/p/<id>`), is marked as open on that address, and enters neither `openablePages` nor `landingPageOf`.
4. **Once.** Each own page stands once in the menu, also when the answer names it twice, when the layout names it twice, and while its code is loading.
5. **`isSeen`** in usePersonal.ts knows own pages: a layer that only holds own pages, or whose own pages make a visible difference, is not first drawn in the role's order for a moment. A user without any of it waits for nothing.
6. **Coming back with own pages.** TUP1S11 made who comes back count anew. Add the case `return 4: ..` to return.test.ts: the same story with an own page. It should be green at once; say so, and see it red with that repair taken back.
7. The sections of docs/ARCHITECTURE.md on own pages and on order and hiding, and docs/HOWTO.md, where the joining made a sentence untrue.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/runtime/test/personal/own-pages-menu.test.tsx 'own menu=6'` passes. The titles: `own menu 1: ..` (placed by the layer, not added again), `2` (address, title, open mark), `3` (hidden stays hidden), `4` (once), `5` (fallback without the layer), `6` (`isSeen`)
- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/return.test.ts 'return=4'` passes
- `pnpm test` over packages/runtime/test/personal, packages/runtime/test/nav, apps/client/test/personal-layout.test.tsx, the client tests of TUP3, packages/server/test/personal, packages/config/test/personal-apply.test.ts, packages/db/test/personal-users-table.test.ts and packages/db/test/tenant-tables.test.ts, the restore's record-version.test.ts and both export-delete files passes
- the first load of the client stays within its limit (`node autobuild/steps/tup1-checks.mjs shell`)
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other); `node tools/checks/frozen.mjs --reviewed` passes; `surface TUP1S12`, `surface track` and `owed` of tup1-checks.mjs pass
- The report has `Red first:` (each new case and what it said before the repair), `Joined:` (each shared place and what was looked at), `Callers:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers. (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:`, `Planted:`, `Callers:`, `Read:`. You start no whole run. This step joins two tracks' ways to change what a user sees: judge whether the join lets anyone see or change a page that is not theirs.

Faults: `withOwnPages` called again on the arranged menu; the address `/p/<id>`; `isSeen` without own pages; the own pages of the answer not cut by what the layout hides.
