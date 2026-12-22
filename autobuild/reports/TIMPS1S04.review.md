# Review of TIMPS1S04 · Projects and runs

No changes needed.

No code was changed, so the whole `pnpm verify` was not run again (brief, "Your full run and the gate"). No frozen contract file
is in the step's diff, and no file was copied from elsewhere.

## What was run

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/intake/projects.test.ts` | 25 of 25 passed |
| `node autobuild/steps/timps1-gate.mjs cases 1 16` | ok, exit 0 |
| `pnpm test packages/api-contract packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts` | 15 files, 1086 tests passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node autobuild/steps/timps1-gate.mjs verify TIMPS1S04`, `fences` | ok |

## What was checked by reading

- **Another member's project against an unknown id.** The owner is in the `where` of the one query that reads or locks a project, so
  a colleague's row is neither read into the answer nor locked. `get`, `update`, `remove`, `runs.get` and `runs.cancel` ask for the
  project first; `update` checks the name and options only after that. A run is searched for only inside a project of the caller.
  All refusals are the same `NotFoundError`. A malformed id is refused without a query, which tells only that it is malformed.
- **Where else a project could show.** No tenant procedure answers the workspace's audit log (staff read it; `history.ts` reads
  entries of records). The change feed writes a row only for `record.*` events and events with `feed`, and the intake's events are
  neither. Audit entries and events hold ids, a state and the names of the changed parts, never the project's name.
- **The one answer that depends on colleagues' projects** is `too_many_projects`, as design 4.3 sets it. It gives no number and no
  name, and is recorded in docs/DECISIONS.md.
- **Previews.** `FORBIDDEN` comes before any read in all four procedures with the effect `change`.
- **Races.** Creates of a workspace run one at a time under the advisory lock. Start, options, close, remove and cancel take the
  project's row before the run's. A cancel reads the run again under its lock.
- **Size of `cursor` and `progress`.** Measured by the database in the form the table's check uses, before the update.
- **`list`.** The page breaks at microseconds and id; a malformed cursor is refused before it reaches SQL.
- **Tests.** They assert database rows, audit entries and events as well as answers; nothing is mocked. The isolation cases are unchanged.
- **Deviations.** `startIntakeRun` instead of `startRun`, and `run_active` for closing, are both sound and recorded.
- **Cost of reading `done` and `total` from the cursor.** Measured on a temporary table: 50 cursors of 1 MB take about 0.1 s.

## Observations, not defects of this step

1. **Low, for S10a or the design.** Open projects of a member who left the workspace go on counting towards `intake.projects`, and
   nobody else can see or close them. Neither this step nor the brief of S10a closes them, so a workspace could stay at its limit
   until staff raise it.
2. **Low, for S06a and every later caller.** `startIntakeRun` does not look at the project's state. The caller has to check it on
   the row that `ownProjectForUpdate` answers inside the transaction; a check only before it would let a run start on a project that
   was removed in between.
3. **Very low.** Two `remove` calls at the same moment can both write the entry and the sweep's event. The sweep takes its payload
   as a hint, so the second finds nothing more to do.
