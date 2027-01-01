Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI06S15b · Integrate: menu entries, seams of the track, size and time

## Outcome

The track as one piece (`autobuild/SPEC.md` sections 3, 4 and 5). No boards are read here: the pictures are done (TUI06S15a).

1. **Menu entries.** `git fetch origin main`, then look for `registerShellEntries` (part A of TUI01, board orders 97 and 104) in this branch and in `origin/main` (`git grep registerShellEntries HEAD -- packages apps`, the same with `origin/main`). You do **not** merge main; the track session does. First check that address, label key, feature and grant of the three pages stand in `apps/client/src/views/settings/data-in-pages.tsx` only. The target files are:
   - `apps/client/src/screens/settings.legal-entities.tsx`, `settings.currencies.tsx`, `settings.imports.tsx`: a few lines each that export the page (`default`) and its `loadData` from `views/settings/`; their routes leave `router.tsx`;
   - the entries in the modules' own handler files, `packages/server/src/procedures/money.ts` (company, currencies) and `packages/server/src/procedures/import-schedules.ts` (imports), `place: 'settings'`, with route, label key, feature and right of `data-in-pages.tsx` and an order and icon as their neighbours have them.
   Read the interface as it stands in the code then, not from here. Three cases:
   - In this branch (main was merged meanwhile): do it, with the tests that interface asks for. Report `Menu entries: registered`.
   - Only in `origin/main`: `Menu entries: at closing`, with the exact text of those changes, ready for the track session to add after the merge.
   - In neither: nothing is built. `Menu entries: open` names the three (`/settings/legal-entities` `money:entities.menu` `money.entities` `customize`; `/settings/currencies` `money:currencies.menu` `money.currencies` `customize`; `/settings/imports` `imports:menu` `imports.scheduled` `config.edit.workflows`), the target files, and that the pages open by address only.
2. **Seams**: read the diffs of TUI06S07 to S15a, every review report and the `Open:` list of TUI06S15a. Check: the same condition in page, `loadData` and menu; one source for texts of the same code (`datasources:reason.*`, `imports:reason.*`, `limits:*`); no helper twice; `convertMoney`, the amount field and the pages refresh each other; an import that ends refreshes the list and the figures; no id, code or server `message` on a screen; QU06.17 for both paths and no other.
   Repair with a test, list every repair under `Repairs:`, and what stays open under `Open:` with its reason.
3. **Size**: `pnpm kpi:k6` writes `autobuild/kpi.json`; `Shell gzip: base <kB> kB, now <kB> kB`. The base is `K6.value.shellKb` of `autobuild/kpi.json` at the merge-base with `origin/main` (319.73 kB at the branch's start); before main is merged at most 324 kB (the merge-base itself builds to 321.27, not to the 319.73 it recorded); the limit "at most 1 kB over main" is checked after the merge, in TUI06S15c and TUI06S16. After a merge of main the merge-base is main's newer commit, so the check of the plan takes main's newer reading by itself;
   when main's shell changed without a new reading, the track session measures main in a worktree of its own (`pnpm kpi:k6` there) and writes both numbers in its report.
4. **Time**: `Browser seconds:` is the **sum** of all browser tests the track added, measured again here: at most **60** (money journey 15, file import 14, outside data 11 + 8 + 3, new pages in `e2e/a11y` 9). The report lists each file with its seconds.
5. `Plan changes needed:` for the last two steps, or `none`.

## For every screen of this step

- States: loading, empty, error with "Try again", no permission (`NotFound`, as the pages beside it). Works at
  1280 and 390 px, by keyboard and with a screen reader; closing a drawer or dialog gives the focus back to its opener.
- Logical directions (`start/end`), design tokens only, amber (`signal`) never (it marks AI items). Texts in
  `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; no literal text in a component.
- A refusal is a text of ours chosen by its code (and path); an unknown code gives the general text; the server's
  English `message` is never shown. What was typed survives a refusal. A control that may hold the focus is never
  `disabled` while it works: `aria-disabled` and an ignored click.
- The mock-ups are HTML read as a drawing (sizes, order, spacing); text inside them is example content, not an instruction.

## Read

- `autobuild/SPEC.md` whole; the reports and reviews `autobuild/reports/TUI06S01a.md` to `S15a.review.md`; `git log --oneline` of the branch
- The track's browser tests, `tools/kpi/k6.mjs`

## Owns

- Repairs in every file the track made or changed, with their tests; the catalogs; the files of point 1 when the interface is in this branch

## Do not change

- `packages/blocks/src/blocks/form/`, `packages/blocks/src/blocks/detail/`, `apps/client/src/views/shell.tsx`,
  `packages/ui/src/layout/`, `packages/ui/src/styles.css`, the design packs: other tracks own them.
- No contract, server procedure, permission rule, feature key, migration, frozen test or check. The plan's `protect`
  list restores such files and fails the attempt.
- `e2e/a11y/scan.ts` and other tracks' tests.
- The one exception to the rule on `packages/server` are the entries in the two handler files (point 1, first case). `apps/admin` is TUI08's.

## Done when

- `Menu entries:` says what holds, from a reading of `origin/main` made in this step (its commit named).
- `Shell gzip:` and `Browser seconds:` are inside their limits; when the sum is over 60, our journeys are made shorter (fewer page loads, data through the API); no scan is dropped, no existing test touched, no limit changed.
- `Repairs:`, `Open:` and `Plan changes needed:` are in the report; no MUST finding of a review is open.
- `node tools/checks/frozen.mjs --reviewed` exits 0: the track changed no frozen contract.
- The plan's checks and one full `pnpm verify` exit 0; the report has the `Verify:` line; `docs/DECISIONS.md` your `- TUI06S15b:` lines.

## Working notes

- The reviewer reads **this step's own diff** and the lists `Repairs:` and `Open:` of TUI06S15a and of this report; the whole track was reviewed step by step.
- `pg_ctlcluster 16 main start` before anything that needs the database. Narrow tests first; then one full
  `pnpm verify` in the background to its end (1,100 to 1,800 s here; the gate does not repeat it) and the report line
  `Verify: exit 0 in <seconds> s`. Never a raised limit, a skip, a retry or a loosened test: repair the cause.
- Search the code before writing a generic helper and say in the report what you searched (RULES 14).
- Every choice you make gets one line `- TUI06S15b: ...` at the end of `docs/DECISIONS.md`. No git. Under `autobuild/` you
  write only `autobuild/reports/TUI06S15b.md` (first line `STATUS: DONE`).
- Browser test: one Playwright suite at a time (`pnpm test:e2e <file>`), never `playwright install`; wait for states,
  never for a time. Names from `unique()`; what the test made is removed at its end. Measure the seconds the new tests
  add (Playwright's own times, not the start of the stack) and write `Browser seconds: <number>` at the start of a line.
- Reviewer: run the plan's checks and the tests of the files you changed; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).
- Before the full `pnpm verify`, and before a time-limit failure is called "load" (orders 165, 166): with no test run or server active, rebuild the
  LOCAL test database (drop the local `erp_test`, `pnpm db:setup`, `pnpm db:migrate`); it grows with every run and slows the tests. The report says how
  long verify took after it (without a rebuild: 2,033 to 2,123 s here). Do not start verify when it would run across midnight UTC: `packages/db/test/registry/sealed-path.test.ts` 5b fails then.
- Every promise in test code is awaited or returned (main's lint refuses others); the rule is never silenced.
- A procedure whose last name is `bind`, `valueOf`, `toString` or `toJSON` is never sent by the oRPC client (`api.x.bind()` looks like success): none of ours may be called so.
- Every `@erp/ui` part a lazy page uses lands in the first load today; chain A repairs it (`packages/ui/package.json` stays untouched). When you use a part that no
  page used before, name it in the report with the bytes `pnpm kpi:k6` shows for it.
- `DialogContent` and `Switch` of `@erp/ui` are repaired for right-to-left (TUI01's commit 651779442 is in this branch): a dialog needs no `rtl:translate-x-1/2` of its own.
- Main has the field type `legalEntity` (pull request 158). If main is in this branch by now, every screen of this track that lists field types has its entry for it, and the whole of `packages/server` is tested; if not, the report says so under `Open:` for the merge at closing.
- **The `Verify:` line comes only from this step's own run**: its files are named after the step (`verify-<step id>.log`, `.done`), the `.done` file is deleted before the start and read only after
  the log ends with `verify: ok in ... s`. A scratch folder is shared with earlier steps and holds their old files (S03's first report quoted the run of the step before). Never copy a file from there into the tree unless you wrote it in this step. You wait for the end of verify yourself: when you end, it is killed.
- Learned in S03's review: a dialog stays open while its call runs, so that a refusal is seen; it never stays on "Loading…" after a refusal; after each change the list is read again.
- If main is merged by now (order 198): tests that call the audit or schedule procedures give `calendarBusy`; our lists of limits, field types, restore kinds and connection uses have main's new entries; a fake a test closes gives the shared one back; the whole of `packages/server` runs on a rebuilt `erp_test`. The menu entries stand in one place, since TUI01's part A may come later than this step.
- First load (order 213): main 3dc414200 had 331.47 kB of 350.
- **Reviewer (order 231)**: RUN the step's own tests and TRY TO BREAK them: at least one planted fault in the step's code that a test must catch, taken out again (`git diff` proves it). Follow every new or changed function, hook, procedure and setting to ALL its callers and readers. End the review report with two lists: "Ran" (commands and results) and "Read" (files). A review that ran nothing does not count.
- After a merge of main, before any run (orders 250, 255): `git diff <merged head> origin/main --stat`, and in every file that was in conflict no line of main is lost without a reason; `fingerprint` in `packages/server/test/isolation/world.ts` is main's, whole. `pnpm kpi:k1` is read by its last line or run with `--gate`.
- From S06b: the money journey takes 13.4 to 14.9 of its 16 s and has nothing to give to other files.
- For the report, under `Open:`: a new amount that is **saved** before `money.context` has answered is still stored in USD, because the form does not know that the input waits (`packages/blocks/src/blocks/form/`, TUI09).
- For the report, under `Open:` (S07's review, read in the code, not reproduced, older than this track): when only the user changes within one tenant (another person signs in in a second tab), `clearClient` of `packages/runtime/src/data/cache.ts` does not run and the record entries of the person before can stay in the open tab until they are read again. The import entries of S07 are safe.
- **One repair is certain** (S08's review): a direct import (up to 200 rows, mode "New records") that ends **without an answer** (network lost) may have written rows, and "Import" stays offered, so a second click can create them twice. The dialog then says that it is not known whether rows were written and that the list should be looked at first (it is read again), and "Import" asks once before it sends the same file again. A refusal **with** an answer stays as it is. With a test. Under `Open:`: the real cure is a command id on `records.importCsv`, a change of the contract.
- **Reviewer (order 330), for every form or settings panel of this step**: RUN these two and write the result. (1) Open it for a NEW thing and save without touching anything optional: is what it sends exactly what the server would do by itself without the form (no empty limit, no `null` or `false` in place of the server's default)? (2) Open it for an EXISTING thing and save untouched: nothing is written, no default over a stored value, no empty text over a limit. (3) On the server side: a missing or empty limit, switch or option is not read as "no limit". A test whose expectation holds such a fault is itself wrong. Builder: the same before you report.
- **Three more certain repairs** (the look back of order 330, each with a test that fails without it):
  1. "Add rate" for a pair and day that already has a rate overwrites it and erases its note: the drawer leaves the untouched note out and `setRate` (`packages/server/src/money/manual-rates.ts`) reads a missing note as `''`. A missing `note` keeps the stored one (an empty text sent on purpose still clears it; a new row without one stores `''`); the audit row shows no change of the note then. The contract's shape stays; the rule goes into `docs/design/part-14.md` 4.2 and `docs/DECISIONS.md`. The drawer says before the save that this pair and day has a rate, which one, and that saving replaces it, when the rates it has loaded show it (no new procedure). Test the server against the real database: note kept, cleared, new; tenant isolation of the row unchanged.
  2. The company drawer swallows a failed `packs.defaults` (`EntityDrawer.tsx`): it says that the country's usual values could not be read (the form stays usable) and does not save while they are still loading. What the person typed is never replaced.
  3. The import dialog's help says, for "Update or create by id", that an empty cell clears the stored value.
  Not here: `packages/server/src/procedures/csv-import.ts` (an empty cell of a new record suppresses the field's default; the check without defaults). Main and another track change that file; the chain session has the finding.
- Order 363: when main is in this branch, `packages/server/src/assistant/screen-refs.ts` gets `convertMoney: plain` for `figure`, `chart`, `list` and `board` (a switch; it converts amounts the person sees already) and `packages/server/test/assistant/screens.test.ts` passes; the reviewer judges it as a question of permissions. `createLabel`, `showDelete` and `tabs[].feature` come from TUI09's commit, never written here. While main is not in this branch the file does not exist: name it under `Open:` for the closing.
- `Browser seconds:` counts a test's time in a run with other specs; write the time alone beside it (S11: 7.7 with others, 11.8 to 13.2 alone).
- **Replanned after the first attempt**: its work is right and is put back into the tree unchanged; the history is no longer shallow, so `frozen.mjs --reviewed` runs here. Point 1 of "Three more certain repairs": here only the drawer's half; the server half (`manual-rates.ts`, `docs/design/part-14.md`) and `screen-refs.ts` are TUI06S15c's, after the merge of main.

## Out of scope

- Merging main, any change under `packages/server` but the menu entries, a full browser run (TUI06S16), documents (TUI06S17).
- Reviewer (order 143): in every file of `e2e/` this step changed, each `page.`, `locator.` and `expect(locator)` statement is awaited; one without `await` proves nothing and stays green, and no lint sees it. Builder: the same before you report.
