# TUI05S01b · All other texts of the track

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Two rules of the board for every step (orders 118 and 143): every `fc.assert(...)` is awaited or returned, and every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited; the reviewer looks for both in each new or changed test. A field type this step does not know by name (main now has `legalEntity`, more will come) must never break a list, a picker, an editor or a view: it falls back to the general case, and where the step lists field types a test proves that once. Orders 159 and 160: nothing else runs beside a full verify (`tui05-checks.mjs verify` takes both heavy places). No procedure is named `bind`, `valueOf`, `toString` or `toJSON`, and `inbox.settings.bind` and `schedule.settings.bind` are not called: the oRPC client sends no request for these names. Where this step shows success after a call to the API, at least one test fakes oRPC's link under the real client, not the whole client, so that a call that sends nothing is seen.

Depends on: TUI05S01.

## Gate note

The gate runs this step's checks in `autobuild/plan.json`, not the full `pnpm verify` (1,000 s and more here; `autobuild/CHAIN_C.md`, difference 8). You run it once in full, when work and report are otherwise done:

1. `setsid nohup node autobuild/steps/tui05-checks.mjs verify TUI05S01b >/dev/null 2>&1 &`
2. Until it prints `exit <code> in <n> s`: `for k in $(seq 1 17); do tail -n 1 .tmp/TUI05S01b-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI05S01b-verify.log`
3. Exit 0: the report gets `Verify: exit 0 in <n> s`. Exit 1: `node autobuild/steps/tui05-checks.mjs verified TUI05S01b` says whether only known reds failed, and in which files: then the report gets `Verify: exit 1, known reds only: <files>`, and the same command runs them alone. Any other red: mend it, or, when your change cannot reach it, start again at 1; three full runs at most, then `STATUS: BLOCKED` with the files' names.
4. Change nothing under `packages/`, `apps/`, `tools/` or `e2e/` after 1: the gate compares every file with the start of the run.

This step has no review of its own.

**Speed:** independent commands side by side in one call; narrow test files while you build, one browser spec at a time; the full run once, at the end, in the background. The narrow commands: `pnpm test packages/i18n/test packages/formula/test/messages.test.ts`. Browser and KPI runs go through `node autobuild/steps/tui05-checks.mjs heavy <command…>` (at most two heavy runs on
this machine; `heavy --alone` for a KPI or a time you report). In a worktree, everything that starts a database, a server or a browser runs through `bash autobuild/steps/tui05-iso.sh tui05s01b <command…>` (what it writes is thrown away except `.tmp`; it has its own database cluster, so never call `pg_ctlcluster` inside it).

**In every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent. No limit raised, no test skipped, retried or loosened. Report `autobuild/reports/TUI05S01b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`. Every
default you take: one line `- TUI05S01b:` in `docs/DECISIONS.md`. A server procedure proven missing: `STATUS: BLOCKED` with file and line, do not build it. Stop every server and process you started.

## Outcome

Every later step finds its texts in place, in every language file.

## Read

- autobuild/SPEC.md sections 1, 2 (item 14)
- autobuild/steps/tui05-keys.json: every key with its English text; autobuild/steps/tui05-keys-s01.json: the 30 that are there since S01
- packages/i18n/locales/en.json, packages/i18n/src/init.ts (`NAMESPACES`), packages/i18n/test/i18n.test.ts ("has the namespaces")

## Owns

- packages/i18n/locales/en.json; ar-XB.json only by `pnpm i18n:test-language`
- packages/i18n/src/init.ts (`views` in `NAMESPACES`), packages/i18n/test/i18n.test.ts (`views` in the expected list: a new namespace, no loosening)
- docs/DECISIONS.md

## Do not change

- What the `protect` list of this step holds, and everything not under "Owns".
- The 30 texts of S01. No component, no stylesheet, no seed.
- Never by hand: `ar-XB.json` (`pnpm i18n:test-language`) and `block-catalogue.json` (`pnpm ai:catalogue`).

## Interfaces

- 275 keys (267 of the plan and 8 that S08, S09, S10 and S12 found missing while they were built ahead), texts exactly as in the JSON file; with those of S01 all 305. A dot separates levels. `views` is a new top-level namespace, last in `en.json` and in `NAMESPACES`. Keep the order and style of the file; put each group beside its neighbours, new groups at the end of their parent. A key that a unit test calls unused: report it, do not add a use. A third locale file in the checkout gets the same keys in its language.
- They were built ahead with S01 and cut from it: when they are brought in, look at the difference, generate `ar-XB.json` again and run the commands anew.

## Done when

- `node autobuild/steps/tui05-checks.mjs keys TUI05S01b` prints 275 keys and `node autobuild/steps/tui05-checks.mjs keys` 305; `pnpm i18n:test-language` run again changes nothing
- `git diff --stat` shows only the files under "Owns" and the report
- the step's commands and the full verify of the gate note pass, and their lines stand in the report

## Out of scope

- Any component.
