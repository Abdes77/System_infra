# Review of TIP1S15 · The runner of the industry figures

One problem found and fixed.

1. **Medium, fixed: a KPI file could move its own target and pass.** The runner checked the exports after the import, then judged and wrote with the live module. A file that changed `figures` inside `measure` was judged by the changed target. Tried with the real command: count 50 against "at most 0", raised to 100 in `measure`, exited 0 with `--gate` and stored `pass: true`. A changed `export let track` also went unchecked into the id of the reading, and emptied `figures` gave a row without a target. The brief says "the runner judges, never the file".
   - `tools/kpi/industry.mjs`: the exports are copied when they pass the check (`copyOf`), and the copy is what is measured, judged and written. Two lines in the header say so.
   - `tools/kpi/test/industry.test.ts`: a new test, `judge: a file that moves its target or track in measure is judged by the checked ones`, with the fixture `industry-fixtures/moves/KIP1.mjs`.

Seen, not changed:

- A measurement ended by a signal (`SIGTERM`, `SIGKILL`) writes nothing, so an earlier stored pass stays; the command exits non-zero (143 for `SIGTERM`). Node runs no `exit` handler then, and the brief names only `process.exit` and a promise that never settles. The step that adds a figure with a time limit should know this.
- `stepTag(root, {})` instead of the brief's `stepTag(root)`: the variable `K3_STEP` of another KPI does not name the step here. It fits the brief's "the step of the run, else `manual`", but the builder's report does not list it as a deviation.
- The reviewed diff also holds `autobuild/handoff/TIP1.md` and `autobuild/state.json`. The builder's report does not mention them; they read as the orchestrator's own files, and I left them alone.

Checked:

- The options, folder and export faults, the three kinds of target, the exit handler, what is written, and the tests against each "Done when" item. I also ran the real command in a temporary root on six files of my own: a moved target, an error thrown by a timer during `measure`, `process.exit(0)` after a miss, a signal, `throw null`, and emptied figures.
- After the change, all of this step's checks from `autobuild/plan.json` exit 0: typecheck, lint, check, the labelled tests (54 passed, none skipped), the option faults, and the lines of the report and the log.
- The full `pnpm verify` was not run again, as the brief tells the reviewer. The builder's log ends with `TIP1S15 verify exit 0`; that run was before this fix.
- `autobuild/kpi.json` and `docs/KPI_LOG.md` are unchanged. No secret, no copied file, no frozen contract file and no path of the "not allowed" list was changed.
