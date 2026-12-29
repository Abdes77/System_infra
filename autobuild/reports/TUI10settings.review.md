# Review: chunk group `settings` and the corrections of the TUI10 plan (29 December 2026)

Reviewed on: opus (claude-opus-5-6), without having seen the work.

**Verdict: accept with repairs.** Nothing is committed. One finding was serious, in the chunk group; it is reduced, not removed.

## Ran and read

- Read: the diffs of `apps/client/vite.config.ts` and `autobuild/`, `tools/bundle/report.mjs`, `apps/client/src/pwa/sw.ts`, order 185 in `docs/DECISIONS.md`, `tui10-checks.mjs`, the suites' limits and their recorded readings.
- Built the client on copies in the scratch folder: without and with the group, with two build ids, with one source file changed, with stand-ins for the seven report blocks, with other groupings; and main 5067f0a710 alone.
- After the repairs, in the tree: `pnpm test apps/client tools/bundle` 1241 passed; `pnpm test:pwa` 9 passed; `tools/bundle` and `tools/checks` tests 2190 passed; `pnpm check`, `pnpm lint` and the client's typecheck exit 0; `tui10-checks.mjs shell TUI10S13` 346.02 kB. After the client tests and `test:pwa` only two figures in a comment of `vite.config.ts` changed.
- Not run: the full `pnpm verify`, `test:e2e`, `test:a11y`.

## The chunk group

| gzip kB | without | `settings` alone (as given) | `contracts` and `settings` (now) |
| --- | --- | --- | --- |
| First load, files | 346.86, 48 | 345.60, 43 | 346.01, 44 |
| Lazy, files | 1,300.76, 113 | 1,300.51, 113 | 1,300.60, 113 |
| Loaded again, only the build id changed: first load / whole client | 32.5 / 121.5 | 30.1 / 119.1 | not measured |
| one settings file changed (tabs, form, print document) | 21 to 23 / 21 to 208 | 65 / 582 | 24 / 249 |
| a feature key added | 50 / 334 | 65 / 582 | 66 / 583 |

1. **Serious, reduced: the group worked against order 185.** A group also takes what its files import, so `settings` held the contracts of config, records, permissions and blocks and the list of feature keys, which nearly every chunk names. A change of any settings file replaced 582 kB of the client in every browser (the service worker fetches every changed file). Repair: a second group, `contracts`, before it. It costs 0.4 kB.
   **What remains:** a settings change still replaces more than without groups, and a new feature key replaces 583 kB against 334. None of the eight other groupings tried gave both the room S12 to S15 need and the old reload. If the 0.4 kB is needed later, removing `contracts` gives it back at that price.
2. **Only a rearrangement: yes.** The same 495 modules are in the first load in all three builds, none added or removed. The 14 settings files that only the lazy print blocks use stay lazy. No formula parser, report model or inner print block.
3. **No weight hidden.** The report follows static imports whatever the chunks are; first load and lazy together fell from 1,647.6 to 1,646.1 kB (now 1,646.6). The gain is compression.
4. **Order of modules, names, prefetch.** No import cycle between chunks before or after. `settings` imports only `vendor` and `contracts`, and `tools/bundle/test` proves that importing `packages/blocks/src` does nothing. `builder-<hash>.js`, the prompt for a chunk that fails, offline use and the precache pass in `test:pwa`. The lazy page `views/settings` also makes a `settings-<hash>.js`; nothing looks for that name.
5. **The regex** matches only the settings files of the two packages, takes both kinds of slash, and leaves out `.tsx` and everything outside `src`. No test file lies there.
6. **Found, not changed:** the older group `runtime` does nothing. At HEAD the build is the same without it, so its comment in `vite.config.ts` is no longer true.

## autobuild/

**No check, floor, test or limit was loosened, and none was raised to make room.** `plan.json` only gains test paths, in the checks of S12 to S15. `BEFORE` goes up (190 to 234, 29 to 45), which is stricter; `playwright test --list` of main gives 234 and 45. `MAIN` (344.25) is not in this diff; I measure 344.24.

Requirements that became weaker or narrower:

- **Closing.** The merge no longer waits for the split of the browser suite; GitHub's `e2e` in three parts is the proof of the whole. This follows `autobuild/COORDINATION.md` section on the one gate into main, and S18 and S19 must still say that one local run does not fit.
- **S12.** "The evaluation" is no longer named as loaded only for calculated columns. Right: S11 put it in `@erp/print/report/screen`, which is lazy as a whole.
- **S16.** `print.barcode` leaves the new union widget. Right: `operandBranches` already takes its three objects of one property. The widget itself must now do more (`enum` as well as `const`).

Statements that were not true, repaired:

- SPEC "Room" gave 2,109 to 2,137 s for `test:e2e` and left out that other readings of that day reached 2,354 s and that main's two newest were cut off at 2,400 s. Added.
- SPEC says the last Fable review is held also when S17 and S18 say "none", but `rights` let that case pass without it. `rights` now asks for `TUI10rights.review.md` on Fable or a line with `9b112884d4` in `autobuild/FABLE_OWED.md`. **Neither exists yet**, so S19 stays red until one does. The new line was checked for syntax only: the check stops earlier today, at the missing report of S17.
- SPEC and S13 now name both groups, and `docs/DECISIONS.md` has a line with the figures.

Checked and right: 346.87 and 345.63 kB (I read 346.86 and 345.60), the limits and floors of both suites, the size of `DECISIONS.md` and `HUMAN_TODO.md`, line 722 of the runbook, item 11.3, and most files and functions the briefs newly name.

Not confirmed: the figures of the table "Room of the first load" come from stand-ins that were not kept. My own, smaller ones give 351.57 without groups, 348.19 with one and 348.65 with two, which agrees with 352.58 and 348.37 in kind. **About 0.4 kB of the 349.25 is then left for all seven blocks:** S14 and S15 may meet the limit.
