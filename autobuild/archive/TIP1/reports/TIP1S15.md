STATUS: DONE

TIP1S15, the runner of the industry figures: `tools/kpi/industry.mjs` (its header holds the contract in full), no figure yet.

Done when

1. Test labels (`pnpm exec vitest run tools/kpi/test/industry.test.ts tools/kpi/test/industry-files.test.ts --reporter=json`): 53 tests, none failed or skipped; passed by title `args:` 8, `folder:` 6, `contract:` 8, `judge:` 13, `written:` 9, `command:` 8, `files:` 1. In the full verify: `industry.test.ts (52 tests)`, `industry-files.test.ts (1 test)`, both green.
2. `node tools/kpi/industry.mjs` with `--only KIP999`, `--only KIP999 --gate`, `--gate`, no option (and also `--only`, `--only KIP01`, `--bogus`): each exit 1 with a sentence, e.g. `industry: no file tools/kpi/industry/KIP999.mjs; there are: none` and `industry: no figure named; use --only KIP<n>[,KIP<n>] ...`.
3. `git diff --stat autobuild/kpi.json docs/KPI_LOG.md`: empty, both unchanged.
4. The line `For the other tracks:` is below.
5. `pnpm verify`, run in the background into `.tmp/tip1s15-verify.log`: `Test Files 2374 passed | 34 skipped`, `Tests 96904 passed | 63 skipped`, `verify: ok in 2835.3 s`, last line `TIP1S15 verify exit 0`. The first run; no second one. The skipped tests are none of this step's.

Verify: exit 0
Verify time: 2835 s

For the other tracks:
1. Add one file `tools/kpi/industry/KIP<n>.mjs` exporting `id` (the file's name), `track`, `title`, `figures` (1 to 8 of `{ key, says, atMost | atLeast | exactly, unit? }`, the first is the main value) and `async measure({ root, quick, log })`; no work at import.
2. `measure` returns `{ values: { <key>: number }, detail? }` or `{ notMeasured: 'why' }`, or throws; the runner judges, and anything but a finite number inside its target, an undeclared key or an ended process is a miss.
3. Run `node tools/kpi/industry.mjs --only KIP<n> --gate` (gates of steps add `--no-write`; `--quick` for repairing; `--list` shows all).
4. The reading is stored as `<track>-KIP<n>` in autobuild/kpi.json with a row of docs/KPI_LOG.md; whoever widens a figure adds to `figures` and keeps the file's `id` and `track`.
5. Helpers go in `tools/kpi/industry/<name>/`; any other name directly in `tools/kpi/industry/` fails every run; `tools/kpi/test/industry-files.test.ts` checks each new file by itself.

Rule 14: nothing generic, no search.

Deviations:
- `main` also takes `proc` (default `process`), the process whose end it watches: tests that call `main` inside the vitest worker pass a stand-in, so the handler cannot change the worker's exit code.
- `--list` imports and checks every file (all are asked for).
- Choices the brief does not settle are in docs/DECISIONS.md (four `TIP1S15:` lines): repeated options, what counts as an unreadable answer, all asked files imported before the first is measured, and that a process ended during one figure writes that figure only (later ids keep their stored reading; the run exits 1).
- No difference from docs/design/part-48.md found.
- The tests of the real command run a copy of `industry.mjs`, `lib.mjs`, `k3.mjs` and `tools/db/lib.mjs` in a temporary root, so its fixed folder and root are the temporary ones.

Skipped: none.
