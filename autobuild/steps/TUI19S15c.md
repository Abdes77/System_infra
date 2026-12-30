# TUI19S15c · Two repairs before the documents: a view without the staff API, the menu after TUP5

Rule 16 and 17 as they stand in autobuild/RULES.md hold.

Depends on: TUI19S15a.
Requirements: QU19.4, QU19.13, QU19.16, QU19.20.

## Gate note

No full `pnpm verify` in this step. The chain session's word of 30 December 2026, 12:34 UTC (as keeper of main and builder of bundle 16): "run the touched tests and the checks only, and start no GitHub run of your own; the bundle has the whole run". The report has the one line `Whole verify: owed, run by bundle 16 on GitHub (order 1031)` and claims nothing more. The last whole green run is of a0f1752ed7 (163,002 passed).

The checks of this step stand in autobuild/plan.json. Vitest uses all but one CPU: one test run at a time; typecheck, lint and check may run side by side. Browser runs under `flock /tmp/erp-e2e.lock`.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened, no assertion dropped.
Defaults you take get a line each at the end of `docs/DECISIONS.md`. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S15c.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` and `For the chain session:`; "none" where there is nothing.

## Outcome

The views of this track get everything by props again, and the tests of the staff menu hold what the menu shows since bundle 15.

## Read

- autobuild/reports/TUI19S15b.md, "views"; autobuild/reports/TUI19merge-e7da8fba.md where it speaks of the waves
- apps/admin/src/routes/waves/wave/{targets-view.tsx,page.tsx} and who else draws `targets-view.tsx`; apps/admin/test/wave.test.tsx
- apps/admin/src/views/shell.tsx, shell.test.tsx, views/care/nav.ts, apps/admin/test/personal-switch.test.tsx

## Owns

- apps/admin/src/routes/waves/**, apps/admin/src/views/care/nav.ts, apps/admin/src/views/shell.test.tsx, apps/admin/test/{wave,waves-control,personal-switch}.test.tsx, lines at the end of docs/DECISIONS.md

## What to do

1. `targets-view.tsx` imports `errorCode` from the staff API module, which a view may not (QU19.20). The page decides and hands it in by props; what is drawn after FORBIDDEN and after any other failed refresh stays exactly as it is, in every place that draws the view. Not a move of the import behind another module.
2. `apps/admin/src/views/shell.test.tsx`, "offers the entry of advertising.read, and only that one, to a role that holds it": main's new "Money" and our catalogue of businesses both ask for `advertising.read`. The test holds the exact list a role with that permission sees, in its order, and its name says so.
3. `apps/admin/test/personal-switch.test.tsx` counts the entries in the text of `shell.tsx`; "Personal changes" (`personal-switch`, `jobs.manage`) stands in `views/care/nav.ts` now. The test must still prove what it proves: no label of an entry holds another's, over ALL entries of the menu, those of `care/nav.ts` included. Also hold (there or in shell.test.tsx): the entry is offered to a role with `jobs.manage` and to no other.

## Done when

- `node autobuild/steps/tui19-checks.mjs views` passes on all seven folders of this track's pages
- tests: the refusal and the other failure in the targets list, red when the prop is dropped; points 2 and 3, each red when its entry is taken out of the menu (tried and put back, with the output in the report)
- the component tests of apps/admin, apps/workspace, packages/blocks-staff and packages/i18n pass, typecheck, lint and check too
- both browser files of this track pass, within 52 and 22 s

## What the review of this step does

It runs the tests and tries to break them, and reads: the merge commit of main 2f26226093 (`git show --cc`) for lines lost from either side, and a0f1752ed7 (one exception more in `apps/workspace/test/app-files.test.ts`). No full verify.
