# TUI19S13a · apps/workspace: the staff workspace app with its server entry

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI19S11, TUI19S12.
Requirements: QU19.10, QU19.16. The row for `autobuild/FABLE_OWED.md` stands in SPEC section 11: repeat it in your report under "For the chain session:".

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below, `--only typecheck`, `--only lint`, `--only check` of `node tools/verify.mjs`, and holds the verify line of your report against the log and the test record of the run. You run the full verify **once**, last, when the step's own tests pass; it takes up to 50 minutes on a loaded machine. Code changed after it began: it does not count, run it again.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S13a)"` (log `.tmp/TUI19S13a-verify.log`, record `.tmp/TUI19S13a-vitest.json`)
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI19S13a-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUI19S13a-verify.log`
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S13a: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S13a: <path>, known cause: <cause>.`
   Red under load before (TUI08's baseline): `packages/server/test/inbox/send/window.test.ts` (5 s limit), `packages/permissions/test/matrix/delegation.test.ts`, `packages/ads-wire-tiktok/test/harden/answers.test.ts`.
   A red assertion never passes, also when it is about a duration (`packages/ads-wire-tiktok/test/harden/files.test.ts`: "less than a second"): repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Reviewer:** if the build's line is the `exit 1` form, read the log and write `Log read: no red case is an assertion`. If you changed code (anything but `autobuild/`, `docs/`, `*.md`), run the full verify again with `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S13a review)"` (log `.tmp/TUI19S13a-review-verify.log`) and write your own `Verify:` line after the same rules. Changed no code: no second verify.
Every `fc.assert` is awaited or returned, else the test cannot fail (board order 118). `git grep -nE '(^|[^.[:alnum:]_])fc\.assert\(' -- apps/admin apps/client apps/workspace packages/blocks packages/blocks-staff packages/i18n e2e tools` lists them: each stands behind `await` or `return`, or is the whole body of an arrow function. One that floats is repaired, and the report says whether its property then holds. You did not see the work and judge it from code and tests alone.

The checks of this step:
- `pnpm --filter @erp/workspace build`
- `pnpm test --project browser apps/workspace apps/client/test/design-tokens.test.ts apps/client/test/style-sources.test.ts apps/admin/test/style-sources.test.ts`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; flock /tmp/erp-test.lock pnpm test packages/server/test/workspace packages/server/test/isolation/workspace.test.ts`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; node tools/checks/deploy-build.mjs`
- `node tools/checks/deploy-config.mjs && node tools/checks/layout.mjs`
- `pnpm check:selftest`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S13a) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S13a.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

The staff's own workspace has an app at an address of its own, and it answers for nobody else.

## Read

- autobuild/SPEC.md: QU19.10, section 5 with its table of checks, Decisions 13 to 15
- docs/design/part-19.md 2.35 to 2.38, 4.5; packages/server/src/middleware/workspace.ts, packages/server/src/app.ts lines 81 to 130 (`AppDeps`) and 205 to 335 (`createApp`); docs/HOWTO.md lines 306 to 364 ("Build a workspace host", "Add a check"); docs/ARCHITECTURE.md lines 7681 to 7713 ("Staff workspace host (track T19W)")
- apps/client/{package.json,index.html,vite.config.ts,tailwind.ts,tsconfig.json,vercel.json,server/**}, apps/client/src/{app.tsx,env.d.ts}
- the style build, new on main: packages/ui/tailwind.ts, tools/test/style-sources.ts, apps/{client,admin}/test/style-sources.test.ts, apps/client/test/design-tokens.test.ts lines 125 to 135
- tools/checks/{layout,deploy-config,deploy-build,lib}.mjs with their fixtures; tools/build/functions.mjs; tools/dev/{lib,vite-app,stack}.mjs; .dependency-cruiser.cjs lines 1 to 93, 259 to 340 and 540 to 552

## Owns

- apps/workspace/** (new)
- tools/checks/{layout,deploy-config,deploy-build}.mjs and new cases in their fixtures, as the table in SPEC section 5 says; .dependency-cruiser.cjs: the folder and what it may import
- tools/dev/workspace.mjs, two ports in tools/dev/lib.mjs, `dev:workspace` in package.json, pnpm-lock.yaml (workspace links only), .env.example
- tools/build/functions.mjs only where it names the apps (it finds them by their `vercel.json`)
- packages/ui/tailwind.ts and tools/test/style-sources.ts: only the place where each turns the name `@erp/<name>` into a folder (see "Interfaces")
- lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- What the checks prove today for the client, the console and the portal; the shared stack; every other app's config and `vercel.json`.
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report.

## Interfaces

- Files, server entry and headers: as SPEC section 5 fixes them, with the two differences of main named below. `src/main.tsx` calls `mountClientApp({ root, register: registerWorkspaceBlocks, kind: "workspace" })`; `src` holds `main.tsx`, `index.ts`, `marker.ts` and nothing else.
- **Headers.** Since Q46.78 the client alone may ask for the microphone and play a sound made in the page, and `deploy-config.mjs` (`checkDevices`) holds every other app to `camera=()`, `microphone=()` and no `media-src`, each policy header sent by the one rule for `/(.*)`. So `apps/workspace/vercel.json` has the client's headers but the `sw.js` rule, with `microphone=()` and without `media-src`, plus `X-Robots-Tag`; the rule for `/api/pay/(.*)` stays. `checkDevices` is not widened. One line in docs/DECISIONS.md: speaking to the assistant does not work at this address.
- **Style build.** `tailwind.ts` is the same five lines as the client's (`tailwindFor(import.meta.dirname)`): the sources follow from the `dependencies` of the app's package.json. Today that throws for this app: `workspaceDependencies` in packages/ui/tailwind.ts looks for `@erp/client` under `packages/` only (`ENOENT .../packages/client/package.json`), and so does apps/client/test/design-tokens.test.ts, which reads every app with a `tailwind.ts`. Let a name with no folder under `packages/` lead to the folder under `apps/`, there and in tools/test/style-sources.ts; nothing else changes there. `@erp/client` and `@erp/blocks-staff` stand under `dependencies`, not `devDependencies`. The build works per package, so it reads all of `packages/blocks-staff/src` and not only `workspace` (SPEC section 5): class names only, no code; one line in docs/DECISIONS.md.
- `brandingColors` and `designDefault` are exported by `apps/client/server/index.ts` and by no entry of `@erp/client`: `server/index.ts` imports them from that file by its path, as packages/server/test/workspace/host.test.ts does, and the import rule names exactly that file for `apps/workspace/server/`. No copy, no change of the client.
- Catalogs: `vite.config.ts` calls the client's config and takes the plugin named `erp-locales`; it fails with a clear message when there is none. No copy, no change of the client.
- `server/hosted.ts` without `WORKSPACE_HOST` or `WORKSPACE_TENANT_HOST`: 503 `workspace-not-configured` on every path; a wrong sign-in configuration is refused as in the client. No cron.
- Ports `workspaceApp: 5175`, `workspaceApi: 3005`; `node tools/dev/workspace.mjs [--target e2e]` starts app and API, says when both answer, ends both on SIGTERM. Its API gets the environment that `tools/dev/stack.mjs` gives the client API, as that file stands now (lines 38 to 90 and `secretsEnv('client API')`): the empty keys of Resend, Stripe, Stripe Connect and Azure Speech, `STRIPE_MOCK_URL`, `FAKE_EGRESS_DIR`, `FILES_SCAN`, `PDF_RENDERER_URL`, then `envFile(target)`; so no local run reaches a real service.
- deploy-build: `/api/health` 200 at the workspace host, 404 at another; the function holds no file of the four staff packages.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- tests in apps/workspace/test (the file begins with `// @vitest-environment node`, no database): 503 on every path without each name, 404 at another host, no other host's name in an answer. That it answers for the tenant is proven by deploy-build and by S14
- apps/workspace/test/style-sources.test.ts, after the pattern of the client's: the stylesheet has every class of every package the app draws with, `client` and `blocks-staff` among them, and reads no server package; the same tests of the client and the console stay green
- deploy-config and deploy-build fail for each new fixture for its own reason (a new `deploy-config` case holds the client, the console, the portal and the workspace app whole; `client-microphone-shut` has the first three to copy and correct): a missing `X-Robots-Tag`, a cron, a rule for `sw.js`, a file of a staff package in the function
- a test that uses the support of packages/server/test/workspace registers `afterAll(removeSupportStaff)`
- `pnpm dev:workspace` answers at `work.localhost:5175` and leaves no process behind (show both in the report)
- `en.json` is served in `dev` and stands in `dist`

## Out of scope

- check:markers and the import bans (S13b). A browser suite (S14). A hosting project: docs/HUMAN_TODO.md gets its entry in S16.

## Before the full verify (chain D, 24 December 2026)

The local test database `erp_test` grows with every run and makes cases hit their time limits (`autobuild/FINDINGS.md` line 194). Directly before every full `pnpm verify`, builder and reviewer alike, with no test run and no server of this container still running, under `flock /tmp/erp-test.lock`: drop the database `erp_test` (only this one: it holds nothing but leftovers of test runs), then `pnpm db:setup` and `pnpm db:migrate`. Do it also before a red time limit is called "load". Nothing else runs beside a verify. The report gives the seconds of the verify.

## What the review of this step does (chain D, 24 December 2026)

This replaces any sentence above that lets the reviewer run nothing. The reviewer runs the tests of this step and tries to break them (takes the guard out, sees the test go red, puts it back), follows each new or changed function, procedure or operation to ALL its callers, and lists in the review what was run, with results, and which files were read. A second full `pnpm verify` is needed only when the review changed code. A review of sign-in, permissions, money or isolation that ran nothing is done again.

**Every form of this step (chain session, 24 December 2026, 12:02 UTC).** The builder tests it, the reviewer asks it again AND RUNS it, and both write the answers in their report:
1. Opened and saved without touching anything: what exactly is sent, and is it what the server does by itself for a record made without the form? (Read the server's own defaults, not the test's expectation.)
2. An edit saved untouched changes nothing: no field written, no default over a stored value, no empty over a limit, setting or filter.
3. Does the procedure read a missing or empty member as "none", "all" or "unlimited"? Then the form never sends or leaves out that member by accident (an empty choice is refused, not sent as "everybody").

**State kept on the client (order 387).** What a screen keeps in the browser (a module-level map, a store, sessionStorage or localStorage, a draft kept between visits) is never served to another staff member in the same browser: keyed by the signed-in user's id, or dropped when that id changes; customer data never goes into localStorage. A step that adds such state: the reviewer asks and runs "sign in as B in the same browser, is anything of A's shown or sent?" The gap of the shared query cache (`packages/runtime`, `apps/admin/src/api.ts`) is not ours: do not repair it.
