STATUS: DONE

Track TIP14 is measured on its final code (the branch with `main` f91b68c12): every suite and measure of the brief passes,
and the documents say how a module adds a panel.

Main: origin/main 1a94b9df1637feaa8233461ef8bfe74735854847, merge base f91b68c121d638fd5cce8a645cbe0399939a7cbc (the last commit of `main` the session merged, 6913baba3; `origin/main` has moved on since)

Verify: exit 0 in 2791 s (first run; 2,665 test files passed, 34 skipped; 114,955 tests passed, 63 skipped). Copy: `.tmp/tip14s05-verify.json`; log `.tmp/tip14s05b-verify.log`.

E2E: pass, 213 passed, 0 failed, 0 flaky, 2080.2 s of 2400 s (first run); floor raised from 199 to 213.

A11y: pass, 31 passed, 336.1 s of 566 s; floor raised from 30 to 31.

K2: pass, 100 % (23,864 of 23,864), 62.5 s of 100 s.

K5: pass, signup 4.9 s, provisioning 1.03 s.

K6: pass, navigation p95 44.1 ms, shell 325.96 kB gzip (main: 65.5 ms, 323.35 kB).

K7: pass, 70 of 70 fixtures.

Frozen: `node tools/checks/frozen.mjs --reviewed` exit 0 (54 files); `node tools/checks/e2e-gate.mjs --reviewed` exit 0; `git diff --name-status origin/main...HEAD -- 'packages/*/test/contract' docs/contracts` prints nothing.

Deleted files: none (the `--diff-filter=D` command prints nothing).

Deploy: nothing

Finding for the keeper: none

## Done when

1. Full `pnpm verify` exit 0 and `.tmp/tip14s05-verify.json` is its copy: `verify: ok in 2791.2 s`, `exit 0`. After it only documents, the recorded readings and the two raised floors changed.
2. `docs/acceptance/suites.json` has `pass` for `test:e2e`, `test:a11y` (31), `kpi:k2`, `kpi:k5`, `kpi:k6`, `kpi:k7`: `K5_STEP=TIP14S05b K6_STEP=TIP14S05b pnpm accept:run --only ... --strict`, `exit 0` (`.tmp/tip14s05b-accept.log`); `node tools/accept/run.mjs --floor --raise`, then `--floor`: `accept: floor ok`.
3. `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0; no frozen file changed, no file of `main` deleted.
4. `grep TIP14S05b docs/KPI_LOG.md`: rows K5, K6, KTIP14A (0) and KTIP14B (0).
5. ARCHITECTURE, HOWTO, BUILD_REPORT and DECISIONS have their sections; the names were read against the code (registry, block, `shown`, `AbsentBlock`/`BlockView`, `CLASS_WAIT_MS`, `lockedModules`, `PANEL_PLACES`). No module registers a panel yet, as the documents say.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
7. No server or browser is left running (`pgrep`).

Not run: K1 (no table, procedure or job), K3 (`not measured: no record path changed`; main's last reading list p95 50.6 ms, grouped total 821.5 ms), K4 (no migration or online step).

## Deviations

- The line in `autobuild/FINDINGS.md` that the brief asks for is not written (rule 11); a line in docs/DECISIONS.md says so. For the session to add under TIP14: "the detail block (older than the track) scrolls a phone page sideways when a long value cannot break (`packages/blocks/src/blocks/detail/Component.tsx`, the `dd`; the link in `fields/FieldValue.tsx`)."
- Most of the documents' text was already in HEAD; from the saved patch came the last corrections to ARCHITECTURE and HOWTO and the BUILD_REPORT section. The KPI rows and readings of the first run were replaced; BUILD_REPORT keeps one paragraph on why it was red.
- `autobuild/state.json` shows as changed in the tree; this step did not edit it.

Skipped: none.

For the chain session:

- TIP12: set the class reader with `setPanelClassReader`, once, before the first render; `undefined` only while loading, `null` for none or unreadable.
- TIP3, TIP7: a panel of the unit is registered with `on: 'unit'`; the orders are in HOWTO; a need names fields, types or the five actions the browser is told of, not a named action.
- TPREP1: `checklists`, order 30, on `unit`, `customer`, `person`, `purchase`, `work_order`; an empty panel keeps its tab.
- TWRK1: `work_orders`, order 40, on `unit`, `customer`, `person`; the order's own page puts `module_panels` with `on: 'work_order'`.
- TUI01: `lockedModules` of `@erp/config` for the menu (also for TIP8); it wraps `BlockBoundary` in `BlockView`, beside which `AbsentBlock` now stands.
- TUI05, TUI06: they share `packages/builder/src/puck/config.tsx`, the settings form and pickers with this track; keep both sides at a merge.
- TUI09, TUI10: two tab strips (`tabs` and `module_panels`) are to be made one after TUI09; the open tab's underline differs in colour between them; a narrowed window leaves the open panel tab cut until a tab is chosen.
- Part 52 (and T15Q, T10D): no quote page yet; the node is in BUILD_REPORT. The deal's page carries `sale`; TSAL2 adds the place `deal` (`autobuild/handoff/TIP14.md`).
- The printed `BlockDefinition` in docs/ARCHITECTURE.md also lacks TUI17's `ahead?`; only reported.
- The browser suite now uses 2,080 s of its 2,400 s.
- Pictures: `.tmp/tip14-pictures/` (`desktop.png`, `phone-360.png`, `ar-xb.png`, `failed.png`).
