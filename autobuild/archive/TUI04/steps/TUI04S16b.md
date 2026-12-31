# TUI04S16b · A picture of every screen, looked at and repaired

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work. 
Paths: `B/` is `packages/builder/src/`, `W/` is `packages/builder/src/workflow-editor/`.
Depends on: TUI04S16. Requirements: QU04.13.

## Outcome

Every screen of the track lies as a picture at desktop and phone width for the owner's page, each was looked at beside the measures of the mock-ups, and what was wrong is repaired before the rights are reviewed and the suites are measured.

## Read

- autobuild/SPEC.md sections 4 and 8 (last lines); autobuild/steps/tui04-checks.mjs, only `SHOTS`; the reports of TUI04S10 and TUI04S16 (addresses, how a state is made)
- e2e/{workflows.ts,helpers.ts}; docs/HOWTO.md "Add a screen to the shell" part 9; e2e/pictures/{pictures.ts,tui01a.shots.ts} (how a state is made: `page.route` with the server's answer and a part changed), playwright.pictures.config.ts
- to compare, and only the lines named: autobuild/designs/vanyre/mockups/ShellDesktop.dc.html 52 to 100, BlockForm.dc.html 189 to 203, BlockDetail.dc.html 51 to 80, NavSettingsV2.dc.html 52 to 62, NavBottomMobile.dc.html 57 to 64

## Owns

- autobuild/reports/TUI04-screens/*.jpg; e2e/pictures/tui04.shots.ts (new); e2e/pictures/pictures.ts only to export `still`
- repairs of look, wording and missing states in the files of S02a to S15, each with a component test; a repaired text that a browser test names is changed there too, never a weaker assertion
- `packages/i18n/locales/en.json` (only a repaired text) and the generated `ar-XB.json` (`pnpm i18n:test-language`); lines at the end of `docs/DECISIONS.md`

## Do not change

- **Also protected, by path** (the gate restores any change there and the attempt fails, even one export): `docs/contracts/configuration.md`, `tools/contract-frozen.json`, `packages/server/src`, `packages/api-contract/src`, `tools/accept`, `tools/seed`, `e2e/helpers.ts`, `tools/contract-baseline.json`, `packages/db/migrations`, `packages/db/online`, `tools/checks`, `tools/kpi`, `tools/verify.mjs`, `tools/verify-run.mjs`, `tools/e2e-gate-allow.json`, `playwright.config.ts`, `playwright.perf.config.ts`, `playwright.pwa.config.ts`, `vitest.config.ts`, `e2e/a11y/scan.ts`, `packages/config/src/features.ts`, `packages/ui/src/layout`, `packages/ui/src/styles.css`, `packages/blocks/src/blocks/form`, `packages/blocks/src/blocks/detail`. Compare `git status --short` with this list before the full verify. What you need from there is taken as it is exported now; when the step cannot be built so: `STATUS: BLOCKED` with the file and the reason.
- What the step's `protect` list holds: the frozen contract tests, `docs/contracts`, migrations, `docs/design`, `docs/plan`, `docs/REQUIREMENTS.md`, feature keys, plans and templates, `tools/checks`, the configurations of the test runners, the shell and its tokens (TUI01), the blocks `form` and `detail` (TUI09), `autobuild/` except your report.
- The logic of the spec's 2.3 (`packages/workflow/src`, `W/{list,ops,issues,button}.ts`): use it; a second copy is refused at the review. Proven wrong there: repair it with a test that shows it, and say so.
- `packages/server/src`, `packages/api-contract/src`: nothing here decides rights.

## Interfaces

- **Blocks first** (`autobuild/RULES.md` 17): (a) an existing block with its settings on a configured page; (b) the existing block with one more setting, added to the block itself; (c) a general new block with settings, offered in the builder; (d) hand-coded only for what cannot be a block today, with the line `NOT FROM BLOCKS: <screen>: <reason>` in the report. Here: no new screen; a repair keeps the case and the line of its step.
- With `pnpm test:pictures tui04` (its own servers and a fresh `erp_e2e` with the override of `flows`), workspace `flows`, data that looks real ("Northwind Traders", "Discount over 10 %"), no ids of tests: each name of `SHOTS` as `<name>-desktop.jpg` (1440 x 900) and `<name>-phone.jpg` (390 x 844), each at most 200 kB. `picture()` of pictures.ts writes PNG at twice the pixels to `.tmp`: the script takes its `SIZES` and waits as it does (`still`, pointer away), but writes the file itself: `page.screenshot({ type: 'jpeg', quality: 65, scale: 'css', path: 'autobuild/reports/TUI04-screens/<name>-<size>.jpg' })`. A state that is hard to reach is made by answering its call in the browser.
- The dialog of the secret only with the field covered **before** the picture is taken (`address-secret-masked`).
- Look at every picture: cut texts, sideways scroll, wrong tokens, an action out of reach, a state without words. One line per name under `Pictures:`; a difference from the mock-up stays only with its reason.
- Nothing that decides who may see or do what is changed here: such a defect goes to S17 under `For S17:`.
- After a repair its pictures are taken again. No server is left running.

## Done when

- `node autobuild/steps/tui04-checks.mjs shots` exits 0
- `Pictures:` has a line for each of the names, and `Repaired:` each repair with its test
- `pnpm test apps/client/test packages/builder/test packages/i18n` passes; `node autobuild/steps/tui04-checks.mjs journeys TUI04S16b 60 e2e/workflows.spec.ts e2e/a11y/workflows.spec.ts` exits 0, with its line `Browser seconds: <n>`
- no picture holds a secret, a real address or a name of a test
- the full verify, proven as section 6 says (`verified`)

## Out of scope

- New behaviour. The rights (S17), measuring (S18), the owner's page (the planning conversation).
