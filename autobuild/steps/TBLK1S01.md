# TBLK1S01 · The check that finds hand-coded screens, with its first list

## Outcome

`pnpm check` knows every hand-coded screen of both apps: each has one line in an allow file that says why it stays or which track converts it, and a
new one without a line turns the check red with a sentence that says what to do. Nothing changes in the product.

## Read

- autobuild/SPEC.md Q60.1, Q60.3; docs/design/part-60.md section 2 row D15 and the paragraph "May stay hand-coded" under the table, section 4.10
- docs/HOWTO.md "Add a check"; tools/checks/lib.mjs, selftest.mjs, design-colors.mjs (an allow file), literal-text.mjs lines 1 to 80 (parsing TSX)
- apps/client/src/router.tsx, apps/client/src/screens.tsx, `ls apps/client/src/screens`, apps/admin/src/router.tsx, packages/blocks/src/{standard,panels}.ts,
  packages/db/src/tenant-tables.ts lines 34 to 280; tools/checks/test/public-api.test.ts (shape of a test that runs a check in a temporary root)

## Owns

- tools/checks/blocks-first.mjs, tools/checks/blocks-first-allow.json, tools/checks/fixtures/blocks-first/**, tools/checks/test/blocks-first.test.ts
- its line in tools/checks/index.json (before `selftest`); docs/DECISIONS.md (lines at the end)

## Interfaces

The file: `{ "ceiling": { route, block, panel, table }, "alsoCounted": ["meetings"], "lines": [ { kind, name, reason, track? | stays?: true, expected?, added? } ] }`,
lines sorted by kind, then name. Names: `client /settings/members`, `admin /staff/roles` (the full address through every parent, parameters as written, no
slash at the end), the block type, `<on> <key>` of a panel, the table's name. Keep reading the tree (findings) apart from judging it against the file: TBLK1S02 adds
`--count` and the comparison with main to the same script.

- **Parser.** The spec says "the installed `typescript` parser"; version 7.0.2 has none for JavaScript. Use `parseSync` of `@swc/core`, as `literal-text` and
  `json-types` do (DECISIONS line). No new package.
- **route.** Every `createRoute` in `apps/client/src` and `apps/admin/src` (any file, tests excluded) with a `path`; a constant (`SECOND_FACTOR_PATH`) is followed
  to its literal. Since the spec was written the client also finds pages by file: each file of the folder given to `import.meta.glob('./screens/*.tsx')` is an
  address (dots are slashes, `screenPath` of screens.tsx); the one `createRoute` inside `screenRoutes` is that mechanism, not an address. A path the check
  cannot read is an error of its own, never silence.
- An address **that only redirects** (no `component`) is not counted. An address is **a configured page** when all its component draws, followed through
  functions of the same file, is `PageView` or `StandardPage` beside `NotFound` and `ModuleView` (what `/p/$pageId` does today). A component that draws anything of its own
  beside them is a finding.
- **block.** Types and settings from `packages/server/src/ai/block-catalogue.json` (the check `ai-catalogue` keeps it equal to `standard.ts`), staff types by loading
  `packages/blocks-staff/src/index.ts` with a registry that only collects. A finding: no member in the settings schema, or a first word (split at `.`, `_` and capitals)
  that is a module's name, singular or plural, with a further word. Module names: first part of each key of `packages/config/src/feature-keys.ts`, the names of
  `packages/server/src/settings-module/modules.ts` and of `packages/module-registry/src/modules/` (TBLK1S05 makes it), folders of `templates/modules/`; what is not there gives none.
- **panel.** A `registerRecordPanel` in product code whose `Component` is not `blockPanel(…)`. None today.
- **table.** Keys of `TENANT_TABLES` ending in `_settings`, `_prefs`, `_defaults`, `_policy`, `_options`, except `module_settings`.
- **Judging.** Each fails with its own sentence: a finding without a line; a line without a finding (unless `expected`); a reason under 20 characters; neither or both of `track` and
  `stays`; a name twice; a `ceiling` that is not, per kind, the number of lines with `track` (lines with `stays` are outside; `expected` lines with `track` count);
  an `expected` whose track has a folder in `autobuild/archive/` while the screen does not exist. An `expected` line whose screen exists is an ordinary line.
- Under 2 s on the repository; a fixture under 0.6 s (load `tsx` only when the root has the files that need it). `check:selftest` has 70 s for all (`tools/accept/suites.json`; the number is not changed) and takes 29 s today.

## The first list (counted by hand on 29 December 2026; where the check finds something else, the check is right and the report says so)

Write each reason yourself, from design section 2 and the tracks' rows in section 10 ("Sizes and order") and 11.

- **stays, client:** `/` (picker of workspaces; else a redirect or a sentence), `/login`, `/login/second-factor`, `/accept-invitation`, `/signup`, `/signup/done`, `/billing`,
  `/builder`, `/settings` and `/module/$key` (menu and locked module of the shell: section 11, row TUI01). **stays, admin:** `/login`, `/templates/$templateId/edit`,
  `/upgrades/review`, `/staff/roles` (autobuild/specs/TBLK11/SPEC.md Q60.206). **stays, block:** `datasource.table` (section 2, D8).
- **TBLK7:** client `/settings/` `members`, `organisation`, `groups`, `staff-access`. **TBLK8:** `email`, `domain`, `connections`, `imports`. **TBLK9:** `navigation`, `design`, `device`,
  `scheduling`, `currencies`, `legal-entities`. **TBLK12:** `voice`. **TBLK10:** blocks `inboxLeads`, `inboxConversation`, `meetings`.
- **TBLK11:** admin `/tenants`, `/tenants/$tenantId`, `/templates`, `/templates/$templateId`, `/upgrades`, `/email`, `/connectors`, `/design`, `/plans`, `/plans/$planKey`,
  `/operations`, `/credits`, `/credits/$month`, `/staff`, `/staff/users`.
- **Tables, all 13 with TBLK12** (autobuild/specs/TBLK12/SPEC.md Q60.223 looks at each once; how each is drawn: design 4.6, last paragraph).
- **expected** (address from the track's spec or its branch; track that converts it in brackets). Client: TUI02 `/settings/network`, `/settings/audit-log`, `/settings/access-explain`;
  TUI08 `/settings/modules/$module` [TBLK4], `/settings/modules`, `/settings/usage`; TUI18 `/settings/channels`, `/settings/knowledge`, `/settings/ai-replies`; TUI10 `/outputs`;
  TAS5 `/settings/shared`; TUP5 `/settings/personal`; TPREP1 `/settings/checklists`; TPREP4 `/settings/links`; TSAL15 `/settings/contacts`; TPO1 `/settings/post-channels`;
  TFIG1 `/settings/report-schedules`; TUI04 `/approvals`, `/approvals/$id`, `/settings/workflows`, `/settings/workflows/runs` [all others TBLK12]; TUI16 `/chat` and TAS5 `/shared/$shareId` [stays: the assistant and its chat].
  Admin [all TBLK11]: TUI08 `/billing-policies`, `/limits`, `/setting-presets`, `/trials`; TUI19 `/alerts`, `/catalogue`, `/upgrades/waves`, `/upgrades/waves/$rolloutId`,
  `/upgrades/change-sets`, `/upgrades/change-sets/$changeSetId`; TBUY6 `/operations/stops`; TAB6 `/text-tests`; TADY `/money`, `/money/$tenantId`; TSI1 `/automations`,
  `/automations/$key/$number`; TUP5 `/personal-switch`; TPO1 `/posts`.
  Blocks (read on the branch): TUI10 `print.document`, `print.button`, `email.document` [stays: general blocks named for what they do; `print` and `email` are also first words of feature keys].
  Tables (read on the branches) [all TBLK12]: T15I `invoicing_settings`, T18L `ledger_settings`, TADS `ads_settings`, TADC `ads_result_settings`.
- No line for tracks whose spec names no address yet (TUI03, TUI07, TUI20, TUI23, TUI24): they use the door of Q60.2 (`"track": "TBLK12", "added": "<track>"`).

By this count the ceiling is route 69 (30 stand today, 39 are planned), block 3, panel 0, table 17 (13 stand today, 4 are planned), and 15 lines stay today.

## Done when

- `node tools/checks/blocks-first.mjs` passes on the repository; the report has a line `Counted:` with the figures per kind and every difference from the list above
- fixtures, each with an expect.txt: a new `createRoute`, a new file in `screens/`, a page that draws its own content beside `PageView`, an unreadable path, a block without settings,
  `inboxLeads`-like, `x.lines`-like, a coded panel, a `…_settings` table, a dead line, a short reason, a wrong ceiling, an expected line of an archived track
- blocks-first.test.ts: passes for `calendar`, a redirect, a page that only draws `PageView`, a new `stays` line with its reason (ceiling unchanged), an expected line of a running track
- `pnpm check:selftest` passes in under 45 s here
- the gate's commands exit 0 and the full verify ran to its end (below)

## Commands

While you build, run only this step's own tests. May run together in one call: `pnpm check:selftest` and `pnpm test tools/checks/test/blocks-first.test.ts` beside `pnpm typecheck`.
Never together: two commands of the browser stack (ports 3000 and up, database `erp_e2e`: `pnpm test:e2e`, `test:a11y`), two that write
`apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`), and anything beside a full verify.
`pg_ctlcluster 16 main start` first if PostgreSQL is down.

Give long calls `timeout: 600000`. A call that is cut off does not stop the verify below.

Last, when every code file is final, one full verify: `bash autobuild/steps/tblk1.sh verify TBLK1S01`. It runs in the background (up to 75 minutes); give the
same command again until it shows `VERIFY-END`, and edit nothing meanwhile. With `exit 0` the report gets the line `Verify: exit 0 in <n> s`. After a
repair the same command starts a new run by itself (it compares the content of the code, not its times); a run that was cut off too. A test of another subject that
fails: run it alone, then verify once more with `--new`; if it fails again, `STATUS: BLOCKED` with
both outputs. Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
A line the gate looks for in the report (`Verify:`, and those named under "Done when") starts at the first column, without markup.

## For the reviewer

You did not see the work. Add a coded screen in every way you can think of (a lazy component, a renamed import, a route built by a helper, a screen file, a nested parent) and see whether the check finds it. Is a line's reason true? Is a screen that design section 2 does not name marked as staying?
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass. You do not
run the full `pnpm verify`; TBLK1S09 runs it on the final code.

## Out of scope

- The comparison with `origin/main`, `--count`, `--blocks`, the progress line (TBLK1S02); addresses inside `packages/blocks/src` (TBLK10); the portal's app; any change to a screen.
