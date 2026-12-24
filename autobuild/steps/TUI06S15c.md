Rule 16 as it stands in autobuild/RULES.md holds: this step makes no new screen; a screen it touches stays in the design of the boards.

# TUI06S15c · After the merge of main: the joins, the server half of "Add rate", size and time

## Outcome

The track session has merged main into this branch before this step. This step makes the two fit, and does what TUI06S15b could not do without main.

1. **The joins.** Read the merge commit (`git log --merges -1 --first-parent`, `git show --remerge-diff <merge>`) and hold every file that was in conflict against both sides: no line of main is lost without a reason, no line of ours is lost. Repair with a test. `fingerprint` in `packages/server/test/isolation/world.ts` is main's, whole.
   - Main's field type `legalEntity` has its entry in every list of field types of this track; main's new limits, restore kinds and connection uses are in our lists; tests that call the audit or schedule procedures give `calendarBusy`; a fake that a test closes gives the shared one back.
   - Our `sideEffects` test of `@erp/blocks` and main's `tools/bundle/test/ui-side-effects.test.ts` share their reader when that takes no more than moving it.
2. **The block settings an answer screen may set** (orders 363, 401, 406): `packages/server/src/assistant/screen-refs.ts` gets `convertMoney: plain` for `figure`, `chart`, `list` and `board` (a switch; it converts amounts the person already sees and opens no field).
   When TUI09 is not in main (`git merge-base --is-ancestor f9a35d800 origin/main` fails), take from its commit `f9a35d800` ONLY these four files' changes, joined by hand: `packages/server/src/assistant/screen-refs.ts`, `packages/server/test/assistant/screens.test.ts`, `packages/server/test/assistant/fixtures/screens/every-block.json`, `packages/runtime/test/render/answer-screen.test.tsx` (`list.createLabel` is a text; `detail.showDelete` and `tabs[].feature` are refused). Nothing else of that commit. `packages/server/test/assistant` passes whole.
3. **The server half of "Add rate"**: `setRate` in `packages/server/src/money/manual-rates.ts`: a missing `note` keeps the stored one, `''` sent on purpose clears it, a new row without one stores `''`; the audit row then shows no change of the note. The contract's shape stays. The stored note is read under the row lock the write already takes. Tests on the real database: kept, cleared, new, and that the row of another tenant is neither read nor changed.
   The rule goes into `docs/design/part-14.md` 4.2 (added words only) and `docs/DECISIONS.md`. The drawer's own way (TUI06S15b) stays as it is unless it is made simpler by this.
4. **Menu entries**: look for `registerShellEntries` once more, as point 1 of `autobuild/steps/TUI06S15b.md` says, and write `Menu entries:` with the commit of main you read.
5. **Size**: `pnpm kpi:k6`; `Shell gzip: base <kB> kB, now <kB> kB`. At most 1 kB over the recorded reading of main at the merge-base, and at most 350. TUI06S15b's trial merge gave 320.65 and, with `import-jobs.ts` loaded later, 320.19: do that when it is needed, with its tests green.
   Order 407: `pnpm kpi:k6 --gate` can be red on main through `e2e/perf/warm-start.spec.ts` alone. If that is the only red, do not repair it: write its reading and "order 407" in the report. Any other red is ours.
6. **Time**: `Browser seconds:` measured again after the merge, the sum of `e2e/money-settings.spec.ts`, the 1,000 rows of `e2e/extras/csv.spec.ts`, `e2e/data-from-outside.spec.ts` and `e2e/a11y/data-in.spec.ts` in one run together: the median of three runs, all three listed; at most 60. When it is over, our journeys get shorter; no scan is dropped.
7. **Order 449**: a procedure that answers about a DRAFT judges with the rights as the draft would give them. This track built none; confirm it by reading its diff of `packages/server` and say so. When something of ours needs it, use `draftPolicy` of `packages/server/src/procedures/formulas.ts` and write no second rule.

## Read

- `autobuild/SPEC.md`; `autobuild/reports/TUI06S15b.md` whole; the merge commit; `docs/design/part-14.md` 4.2

## Owns

- Repairs in every file the track made or changed, and in the files that were in conflict, with their tests; `packages/server/src/money/manual-rates.ts` and its test; `packages/server/src/assistant/screen-refs.ts` and the three files beside it in point 2; section 4.2 of `docs/design/part-14.md`; the catalogs

## Do not change

- `packages/blocks/src/blocks/form/`, `packages/blocks/src/blocks/detail/`, `apps/client/src/views/shell.tsx`, `packages/ui/src/layout/`, `packages/ui/src/styles.css`, the design packs.
- No contract, permission rule, feature key, migration, frozen test or check, no other server file (but the two handler files of the menu entries, when the interface is there). The plan's `protect` list restores such files and fails the attempt.

## Done when

- `Joins:`, `Repairs:`, `Open:`, `Plan changes needed:`, `Menu entries:`, `Shell gzip:`, `Browser seconds:` and `Verify:` are in the report, each at the start of a line.
- The plan's checks and one full `pnpm verify` exit 0 (it holds the whole of `packages/server`); `docs/DECISIONS.md` has your `- TUI06S15c:` lines.

## Working notes

- `pg_ctlcluster 16 main start` first. Run `pnpm install` once if a package is missing after the merge.
- Narrow tests first; then, with nothing else running, drop the LOCAL `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and one full `pnpm verify` in the background to its end, waited for by you. Its files are named after this step; the `Verify: exit 0 in <seconds> s` line comes only from this step's own run, and no file but the report changes after it. Do not run it across midnight UTC (`sealed-path.test.ts` 5b).
- Never a raised limit, a skip, a retry or a loosened test: repair the cause. A test that main itself has red is named with the proof (the same test on `origin/main`), not repaired.
- Orders 448 and 450: the record store pages wrongly when sorted by `createdAt` or `updatedAt`, and a filtered list is slow without statistics. The keeper repairs both: no way round them in a screen, and no paging test over those sorts counts as proof.
- One Playwright suite at a time; never `playwright install`; every promise in test code is awaited; every server you start is stopped.
- Search the code before writing a generic helper and say what you searched (RULES 14). No git writes. Under `autobuild/` you write only `autobuild/reports/TUI06S15c.md` (first line `STATUS: DONE`) and `kpi.json` through its command.
- The merge is `a0c6b3e43` (main `b069e2035`). Typecheck, lint and `check` were green on it. In `apps/client`, `packages/{builder,runtime,blocks,i18n}`, `tools/{seed,bundle}` 4,047 tests passed and three failed; each is a join to make, never a test to loosen:
  1. `apps/client/test/import-reasons.test.ts`: main brought new codes of an import; each gets its own sentence in the catalog.
  2. `tools/bundle/test/blocks-side-effects.test.ts`: a module of `@erp/blocks` that main brought does something on import: move that work out of the import, or judge why it may stay (then `sideEffects` must name it).
  3. `tools/seed/gallery.test.ts`: the merge put main's `settings.module` and `design.packs` into `GALLERY_FEATURES`; the list the test expects gets the two.
  The rest of the suite was not run on the merge: your full verify is the first. The conflicts were joined by a script of the track session; `RuntimeDataProvider.tsx` now has main's `rereadType` beside our `refreshImported` with the same body: keep one.
- Order 476: TUI05's commit `dbf4d4098` (not in main) also changes `screen-refs.ts`, `screen-versions.ts`, `screens.ts` and the generated `block-catalogue.json`. Take nothing from it; keep our change in `screen-refs.ts` as small as point 2 says.
- The order of the steps of this branch: `git show a0c6b3e43 --remerge-diff` shows how each conflict was joined.
- **Reviewer**: you judge three things as questions of permissions and data, not of style: point 2 (can an answer screen show anybody a value or a setting they could not see before?), point 3 (tenant isolation, audit), and the merge commit itself, which no one else reviews: read `git show --remerge-diff <merge>` whole for code files. RUN the step's tests and TRY TO BREAK them: at least one planted fault a test must catch, taken out again (`git diff` proves it). Follow every changed function to all its callers. End with "Ran" and "Read". No full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).

## Out of scope

- A full browser run (TUI06S16), documents other than section 4.2 of part 14 (TUI06S17), `packages/server/src/procedures/csv-import.ts`, any outward action.
