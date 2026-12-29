# TUI19S13b · The check, both ways, of what each bundle may contain

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI19S13a.
Requirements: QU19.10, QU19.16.

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below, `--only typecheck`, `--only lint`, `--only check` of `node tools/verify.mjs`, and holds the verify line of your report against the log and the test record of the run. You run the full verify **once**, last, when the step's own tests pass; it takes up to 50 minutes on a loaded machine. Code changed after it began: it does not count, run it again.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S13b)"` (log `.tmp/TUI19S13b-verify.log`, record `.tmp/TUI19S13b-vitest.json`)
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI19S13b-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUI19S13b-verify.log`
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S13b: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S13b: <path>, known cause: <cause>.`
   Red under load before (TUI08's baseline): `packages/server/test/inbox/send/window.test.ts` (5 s limit), `packages/permissions/test/matrix/delegation.test.ts`, `packages/ads-wire-tiktok/test/harden/answers.test.ts`.
   A red assertion never passes, also when it is about a duration (`packages/ads-wire-tiktok/test/harden/files.test.ts`: "less than a second"): repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Reviewer:** if the build's line is the `exit 1` form, read the log and write `Log read: no red case is an assertion`. If you changed code (anything but `autobuild/`, `docs/`, `*.md`), run the full verify again with `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S13b review)"` (log `.tmp/TUI19S13b-review-verify.log`) and write your own `Verify:` line after the same rules. Changed no code: no second verify.
Every `fc.assert` is awaited or returned, else the test cannot fail (board order 118). `git grep -nE '(^|[^.[:alnum:]_])fc\.assert\(' -- apps/admin apps/client apps/workspace packages/blocks packages/blocks-staff packages/i18n e2e tools` lists them: each stands behind `await` or `return`, or is the whole body of an arrow function. One that floats is repaired, and the report says whether its property then holds.

The checks of this step:
- `pnpm check:markers`
- `pnpm check:selftest`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S13b) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S13b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

A check fails when a staff block reaches the customers' app, when console code reaches the staff workspace, and when the staff workspace app grows code of its own.

## Read

- autobuild/SPEC.md: QU19.10, section 5 with its table of checks, Decision 13
- tools/checks/{markers,selftest,lib}.mjs, tools/checks/fixtures/{markers,imports}; .dependency-cruiser.cjs from `const allowed` to the rule `blocks-ban`, and the rule `portal-reaches-staff` (before S13a: lines 80 to 475 and 543 to 552)
- docs/HOWTO.md lines 345 to 364 ("Add a check"); apps/workspace/src, packages/blocks-staff/src/{marker.ts,workspace}

## Owns

- tools/checks/markers.mjs, new cases in tools/checks/fixtures/{markers,imports}, tools/checks/selftest.mjs only where it lists cases (today it lists none: it finds each case by its folder and starts the check with `--no-build --no-database --dist=client-dist`, so the workspace build of a fixture stands in a folder with a fixed name of its own, such as `workspace-dist`)
- .dependency-cruiser.cjs: the bans around `apps/workspace` and `@erp/blocks-staff/workspace`
- lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- What the checks prove today; no rule is widened, no limit raised.
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report.

## Interfaces

- check:markers builds client and workspace app one after the other and fails when `STAFF_ONLY::` is in either, `STAFF_WORKSPACE::` is in the client, or `STAFF_WORKSPACE::blocks-staff::7f3a` and `STAFF_WORKSPACE::workspace::7f3a` are not in the workspace app, or `apps/workspace/src` holds a file but `main.tsx`, `index.ts`, `marker.ts`. Fixtures: `workspace-leak`, `client-has-workspace`, `workspace-marker-absent`, `workspace-own-code`.
- Import bans, a fixture each: `apps/workspace` importing `@erp/blocks-staff` or another entry of it than `/workspace`; the client importing `@erp/blocks-staff/workspace`; another app importing `apps/workspace`; `apps/workspace` importing `api-contract-admin` or `server-admin`. Its `vite.config.ts` alone may import `apps/client/vite.config.ts`, and its `server/` alone `apps/client/server/index.ts` (S13a). What the client and the console may import is every folder but those left out by name (`staff`, `serverOnly`), so a new folder is allowed to both until it is left out too.

- Standing since S13a: the import rules `workspace-client-app`, `workspace-client-build`, `workspace-client-server`, `workspace-server-only-in-entry` and `subpath:workspace->blocks-staff`, all without fixtures: this step gives each its fixture and builds none a second time. Still missing: `apps/workspace` left out of what the client and the console may import. `apps/workspace/test/app-files.test.ts` already holds `src` to its three files; the rule in check:markers is still to be built.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- `pnpm check:markers` passes, and fails for each new fixture for its own reason
- by hand, then undone: `apps/workspace/src/main.tsx` importing `@erp/blocks-staff` and `apps/client/src/app.tsx` importing the workspace blocks each make a check fail (output in the report)
- `pnpm check:selftest` stays under its 60 s; its seconds before (24.6 s last recorded, 25 December 2026) and after stand in the report. Too slow: make the new cases cheaper (fixtures as small `dist` folders, no build), never the limit larger
- the time `pnpm check` takes longer than before stands in the report; at most 30 s

## Out of scope

- A browser suite (S14). Other checks.

## Before the full verify (chain D, 24 December 2026)

The local test database `erp_test` grows with every run and makes cases hit their time limits (`autobuild/FINDINGS.md` line 194). Directly before every full `pnpm verify`, builder and reviewer alike, with no test run and no server of this container still running, under `flock /tmp/erp-test.lock`: drop the database `erp_test` (only this one: it holds nothing but leftovers of test runs), then `pnpm db:setup` and `pnpm db:migrate`. Do it also before a red time limit is called "load". Nothing else runs beside a verify. The report gives the seconds of the verify.

## What the review of this step does (chain D, 24 December 2026)

This replaces any sentence above that lets the reviewer run nothing. The reviewer runs the tests of this step and tries to break them (takes the guard out, sees the test go red, puts it back), follows each new or changed function, procedure or operation to ALL its callers, and lists in the review what was run, with results, and which files were read. A second full `pnpm verify` is needed only when the review changed code. A review of sign-in, permissions, money or isolation that ran nothing is done again.
