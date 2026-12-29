# TIMPCS07a · The way back, and the way without the builder

## Outcome

A client that knows only the project's id takes a set-up back, wherever it was cut off, and can go the way again; and a person who may not change the workspace still gets to a settled plan.

## Read

- autobuild/SPEC.md (Q40.521, Q40.522, Q40.525, Q40.526); docs/design/part-40-settings.md P11, P12; autobuild/steps/DIFFERENCES.md (D13 to D18, D32, D35 to D37)
- autobuild/steps/TIMPCS06a.md ("What a client does"); packages/server/test/intake/{setup.test.ts,setup-client.ts,setup-revert.test.ts}
- packages/server/src/intake/setup.ts; packages/api-contract/src/contract/intake/setup.ts

## Owns

- packages/server/test/intake/setup-back.test.ts (new); packages/server/test/intake/setup-client.ts (the steps back)
- Repairs, each with a test, in the same files as TIMPCS07: packages/server/src/intake/{setup,setup-wishes,setup-settle}.ts, packages/server/src/procedures/intake/setup.ts,
  packages/api-contract/src/contract/intake/setup.ts, and `savePlan`'s member `setup` in packages/server/src/intake/store.ts

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `packages/server/src/intake-setup/**` (a defect there: report it, do not repair it), `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.
- packages/server/test/isolation/**; every other file of `procedures/` and of `packages/api-contract`

## Interfaces

The workspace, the hints and the client are those of TIMPCS07.

- **`taken back:`** settled, then `undo.next` is `rollback`: `builder.rollback` to `toVersion`, `undo.next` is `revert`: `setup.revert`; the plan equals the one before, the published configuration that of before (roles and theme too). Then the whole way again with a new record type.
- **`cut back:`** the client is stopped after `builder.rollback`; after `setup.revert`; and with the answer of each lost, so that it is sent again. Started anew with only the project's id it ends as the uncut one does: `state` `proposed`, `undo.next` null.
- **`colleague back:`** a colleague rolls the version back; the maker's client learns from the view that `revert` is next and ends the same. A colleague publishes something else after the set-up: `later_version`, and the client stops and says so.
- **`only a look:`** a round that changed nothing but name and logo is taken back, in a workspace with a theme and in one without: the look of before stands.
- **`load stands:`** a run of kind `load` with records written, its ledger swept: the client is told `records_stand`, and types, fields and records are still there.
- **`without builder:`** a person without the feature or the grants: maps some items, leaves the rest; `ops` answers `nothing`; `settle` works; `needs` counts exactly what was left; no version was published and no draft opened. The load with `leaveOut` belongs to TIMPS.
- The file should end within about a minute.

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` comes last and you do not wait for it**: it takes 2,300 to 4,300 s here. First everything of "Done when". Then count the tenants of `erp_test` (`platform.tenants`), run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, `vacuum analyze` the database, count again; both counts go into the report.
  Then write the report, with `Log: /tmp/TIMPCS07a-verify.log` and, alone on a line, `Verify: runs`. Then start the run, with nothing heavy beside it, and end:
  `setsid nohup node autobuild/steps/timpc-checks.mjs whole TIMPCS07a > /dev/null 2>&1 &`. This is your leave for one command after the report (RULES rule 13). Change no file after it.
  The track session waits, writes `Verify: exit 0` when the log says so, and runs the gate. Never write that line yourself.
- **After a red run** you are a fresh builder and get the failing part of the log. A failure this step caused is yours to repair. A time limit outside the
  step: run that file alone and say so in the report. Then end as above, with a new whole run.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- `pnpm test packages/server/test/intake/setup-back.test.ts packages/server/test/intake/setup.test.ts` passes, with tests named `taken back:`, `cut back:` (at least 4), `colleague back:` (2), `only a look:` (2), `load stands:`, `without builder:`
- every defect found is repaired with a test, or named in the report under `For the chain session:` when it lies outside the track
- `node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58` exits 0
- the report has the seconds the file takes alone and a section `Plan changes needed:` (RULES rule 13): briefs that no longer match the code, or "none"
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, before the whole verify; the whole verify is started last and the report says `Verify: runs`

## Out of scope

- Loading rows and `leaveOut` (TIMPS); the undo of a load (TIMPS2).

## Note for the reviewer

Is the client honest? It may read nothing the API does not give. Take the state "already rolled back" out of `undo` and see a `cut back:` test fail.
