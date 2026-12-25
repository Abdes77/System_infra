# TUI19S10c · The catalogue of businesses: put into use, changes, removed businesses

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI19S10b.
Requirements: QU19.21, QU19.17, QU19.18, QU19.13, QU19.14, QU19.16, QU19.20.

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below, `--only typecheck`, `--only lint`, `--only check` of `node tools/verify.mjs`, and holds the verify line of your report against the log and the test record of the run. You run the full verify **once**, last, when the step's own tests pass; it takes up to 50 minutes on a loaded machine. Code changed after it began: it does not count, run it again.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S10c)"` (log `.tmp/TUI19S10c-verify.log`, record `.tmp/TUI19S10c-vitest.json`)
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI19S10c-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUI19S10c-verify.log`
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S10c: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S10c: <path>, known cause: <cause>.`
   Red under load before (TUI08's baseline): `packages/server/test/inbox/send/window.test.ts` (5 s limit), `packages/permissions/test/matrix/delegation.test.ts`, `packages/ads-wire-tiktok/test/harden/answers.test.ts`.
   A red assertion never passes, also when it is about a duration (`packages/ads-wire-tiktok/test/harden/files.test.ts`: "less than a second"): repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Reviewer:** if the build's line is the `exit 1` form, read the log and write `Log read: no red case is an assertion`. If you changed code (anything but `autobuild/`, `docs/`, `*.md`), run the full verify again with `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S10c review)"` (log `.tmp/TUI19S10c-review-verify.log`) and write your own `Verify:` line after the same rules. Changed no code: no second verify.
Every `fc.assert` is awaited or returned, else the test cannot fail (board order 118). `git grep -nE '(^|[^.[:alnum:]_])fc\.assert\(' -- apps/admin apps/client apps/workspace packages/blocks packages/blocks-staff packages/i18n e2e tools` lists them: each stands behind `await` or `return`, or is the whole body of an arrow function. One that floats is repaired, and the report says whether its property then holds.

The checks of this step:
- `pnpm test --project browser apps/admin/test/catalogue.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`
- the browser run of `e2e/a11y/staff-care.spec.ts` (record `.tmp/TUI19S10c-browser.json`), at most 52 s, with the twelve states scanned (`catalogue` is new); the same with `CARE_FULL=1` (record `.tmp/TUI19S10c-full-browser.json`), with `catalogue-full`
- `node autobuild/steps/tui19-checks.mjs pictures 2800 ... catalogue`
- `node autobuild/steps/tui19-checks.mjs lazy catalogue`
- `node autobuild/steps/tui19-checks.mjs views apps/admin/src/routes/catalogue`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S10c) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S10c.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

Staff see which release of the catalogue of businesses is in use, put another one into use or take that back, and take a business out of it for every customer, and no sentence of the page promises more than the server did.

## Read

- autobuild/SPEC.md: QU19.21, QU19.13 to 19.16, QU19.20
- packages/api-contract-admin/src/finder.ts, whole: its comments are the rules of this page. It counts more than this brief: where they differ, follow the contract and name it under "Deviations"
- packages/server-admin/src/finder/{catalogue,changes,removals,kinds}.ts, packages/server-admin/src/procedures/finder.ts (which code comes when; the form of `before` and `after` of each kind)
- the pattern: apps/admin/src/views/care/{confirm.tsx,nav.ts,routes.tsx,keep-focus.tsx}, apps/admin/src/routes/change-sets/**, apps/admin/test/{care-support.tsx,change-sets.test.tsx}

## Owns

- apps/admin/src/routes/catalogue/**, one route in care/routes.tsx, one entry in care/nav.ts after "Alerts"
- apps/admin/test/catalogue.test.tsx; `admin.catalogue`
- in e2e: one part of `e2e/a11y/staff-care.spec.ts`, helpers in e2e/care-pages.ts and e2e/db.ts; docs/pictures/TUI19/catalogue-*.jpg
- lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- The other pages of the track, but for a defect you prove. No server code, no contract, no permission.
- TUI08's files `apps/admin/src/views/page-parts.tsx` (its exports: SPEC section 4) and `e2e/plan-pages.ts`: used, not copied. Changed only by adding, only with a test that fails without it, and named with its reason under "For the chain session:".
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report.

## Interfaces

- Route `/catalogue?part=releases|changes|removals` (unknown: releases), marker `care-page:catalogue`; the menu entry "Business catalogue" for `advertising.read`. Three parts of one page; each reads only when it is open.
- The page is a container and a view (QU19.20): the views get data, callbacks and link targets by props and import no api, router, query or oRPC; the check `views` proves it, helpers included.
- **Releases** (`finder.catalogue.list`, at most the newest 60, said when there are 60). Each: name, source, state in words, places, the countries with their figures, when it was imported and last used. A figure that is null reads "Not counted", never 0. "Put into use" (`advertising.manage`) for `ready` and `old`; not for the one in use, one being imported or one whose files are gone, which say why.
- **Put into use** asks through `ConfirmCare`: it holds for EVERY customer at once; the release in use now, the one that comes, their places; a reason of 3 to 500 characters. It sends `{ release, content, reason }` with the `content` of the row that was shown when the question opened, also when the list is read again behind it. The answer's `previous` equal to the release: "It was in use already. Nothing changed." `CONFLICT` `changed_since` and `VALIDATION` `files_changed`, `not_ready`: nothing was changed; the list is read again, the question closes, staff look and press again; nothing is sent again by itself.
- **Changes** (`finder.changes.list`, 50 a page, filter by kind): what, before and after in words, reason, who ("you", a name, "a colleague", as in the other pages), when, and whether it was undone or is an undo. A kind or a value nobody knows is shown as it came, as text. "Undo" only where the server says `canUndo`, asked with what will be true afterwards and a reason. `already_undone`, `changed_since`, `not_undoable`, `FORBIDDEN` each in words, and the list is read again.
- **Removed businesses** (`finder.removals.list`, 50 a page): the ids, reason, who, when; "Put back" is `changes.undo` with the row's `change` (null: no button) and says that a completed row keeps what it named before.
- **"Take a business out"** (`advertising.manage`): a drawer. First the place id AND where it lies (country as two capitals, latitude, longitude), then source and record id. In plain words: with the place id it is hidden for every customer at once; with source and record id alone it stays visible until a release imported after today is put into use; only with the position can the server say whether anything was hidden; no name, address or number belongs in the reason, because it is kept. It is asked once more before it is sent (it holds for every customer).
- What is said afterwards follows `inUse` alone: only `true` reads "hidden now, no customer gets it any more"; `false`: "On the list, but NOTHING was hidden: the release in use has no place of this id at this position. Look at the id and the position again."; `null`: "On the list. Nobody looked whether it was hidden", with the reason why (no position, no place id, or the catalogue could not be read). Without a place id also the sentence about the next import.
- Checked before anything is sent, the server's refusal at its field: a place id is a UUID in small letters; source and record id only together; at least one of both; country two capitals; latitude -90 to 90, longitude -180 to 180, both or none; a half-typed position is refused, never dropped. `invalid_position` at the position; `already_removed`, `cannot_join` in words.

- **In the browser** (SPEC section 8): the staff journey gets one `test.step`: the page opened from the menu, a release, a change and a removed business of the test's own (written by `e2e/db.ts` into `platform.finder_catalogues`, `finder_changes`, `finder_removals`, removed again whatever fails) are seen in their parts, `scan: catalogue`. Nothing is put into use there: it would hold for every customer of the stack. The file stays alone on a fresh database, at most 52 s in all; no room: names leave `fourTimes` first, no state leaves the list; still too long: `STATUS: BLOCKED` with the measured seconds.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- component tests: every state of a release and its button; null figures; the question with both releases; the `content` sent is that of the row shown when the question opened, although the list changed behind it; `previous` equal; each refusal of putting into use, with the list read again and nothing sent twice
- changes: both kinds, an unknown kind, filter, "Load more" with the focus kept, an undo and each of its refusals; no button without `canUndo`
- removals: each of the three answers of `inUse` with its exact words (a test that `false` and `null` never say "hidden now"); place id alone, record alone, all; every check of the form; `already_removed`, `cannot_join`; a completed row; putting back, and no button for `change: null`
- `advertising.read` alone reads all three parts and finds no button that writes; without it no menu entry, and the page says which permission is missing
- each of the four writing calls (activate, undo, add, put back) once on the real client with `fetch` faked, and once on two fast clicks
- the alert `finder_canary_missing` is shown on the alerts page with the server's own title and text and without a link that leads nowhere (test in `apps/admin/test/alerts.test.tsx`)
- the journey passes three times in a row by one run with `--repeat-each=3`, and alone on a fresh database; `catalogue` has no serious or critical finding, in the full run in all four combinations; the report gives the seconds of the journey; the two new pictures looked at by you: no cut text, nothing overlapping, no sideways scrolling, no control under 44 px on the phone

## Out of scope

- Importing a release (there is no procedure). Looking a business up by name (there is no staff procedure).

## Found by the review of S02a (binding for this step)

Details, with line numbers: `autobuild/reports/TUI19S02a.review.md`, "For the chain session". The page of this step must not show these faults, each with a component test that fails without the guard (`page-parts.tsx` is changed only by adding, and not where TUI08 has repaired it in the meantime):

- Point 1: the focus is lost on pages that are no StaffPage: give their h1 data-slot="page-title" tabIndex={-1}.
- Point 3: two fast clicks on Save in FormDrawer send twice: guard the page, also while the drawer fades out.
- Point 4: a bare ConfirmDialog calls twice on two fast clicks: use ConfirmCare.

## Before the full verify (chain D, 24 December 2026)

The local test database `erp_test` grows with every run and makes cases hit their time limits (`autobuild/FINDINGS.md` line 194). Directly before every full `pnpm verify`, builder and reviewer alike, with no test run and no server of this container still running, under `flock /tmp/erp-test.lock`: drop the database `erp_test` (only this one: it holds nothing but leftovers of test runs), then `pnpm db:setup` and `pnpm db:migrate`. Do it also before a red time limit is called "load". Nothing else runs beside a verify. The report gives the seconds of the verify.

## The call must really be sent (board order 160)

`@orpc/client` 1.17.3 sends no request for a procedure whose last name is `bind`, `valueOf`, `toString` or `toJSON`, and the page takes that for success; a test that fakes the whole client does not see it. Name no procedure so. For every action of this step after which the page shows success, at least one component test runs the REAL client of `apps/admin/src/api.ts` with `fetch` faked under its link, and asserts the request that was sent (path and input) as well as the message shown.

## What the review of this step does (chain D, 24 December 2026)

This replaces any sentence above that lets the reviewer run nothing. The reviewer runs the tests of this step and tries to break them (takes the guard out, sees the test go red, puts it back), follows each new or changed function, procedure or operation to ALL its callers, and lists in the review what was run, with results, and which files were read. A second full `pnpm verify` is needed only when the review changed code. A review of sign-in, permissions, money or isolation that ran nothing is done again.

**Every form of this step (chain session, 24 December 2026, 12:02 UTC).** The builder tests it, the reviewer asks it again AND RUNS it, and both write the answers in their report:
1. Opened and saved without touching anything: what exactly is sent, and is it what the server does by itself for a record made without the form? (Read the server's own defaults, not the test's expectation.)
2. An edit saved untouched changes nothing: no field written, no default over a stored value, no empty over a limit, setting or filter.
3. Does the procedure read a missing or empty member as "none", "all" or "unlimited"? Then the form never sends or leaves out that member by accident (an empty choice is refused, not sent as "everybody").

**State kept on the client (order 387).** What a screen keeps in the browser is never served to another staff member in the same browser: keyed by the signed-in user's id, or dropped when that id changes; nothing in localStorage. The gap of the shared query cache is not ours: do not repair it.

**From S10b and the merge of main (25 December 2026).**
- Main is merged: `finder.*` stands in `packages/api-contract-admin/src/finder.ts`. The reviewer of this step also reads the merge (`git show --cc <merge commit>`): what of main's was touched by hand.
- Room in the staff journey: 45 s of 52 s used. The name `restore-start` in `fourTimes` costs about 2 s and is the first to give back.
- The full run (`CARE_FULL=1`) takes 1.7 min, 1.9 with pictures, of the test's own limit of 2 min, which is not raised. So the part of this page may be a second `test` in `staff-care.spec.ts`, with a sign-in and rows of its own, standing alone; its seconds count in the 52 s of the file.
- The journey can fail when it crosses midnight UTC within seconds of writing the health rows: write them for the day the server will ask for, or name the reason why it cannot be done, without a wait.
- Small defect of S09 to repair: with a browser in UTC the question before a restore says the moment twice ("2026-12-23 22:26:55 (UTC), 2026-12-23 22:26:55 UTC"). One place (`bothZones` in `views/care/restore/`) says it once when the zone is UTC; a test for both cases.
