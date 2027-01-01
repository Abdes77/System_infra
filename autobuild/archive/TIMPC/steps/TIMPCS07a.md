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

- `crmPlace()` in `setup-client.ts` always gives two administrators and the features `builder` and `builder.theme`: `without builder:` needs a parameter there, or `makePlace` directly. The hints are set in `setup.test.ts`, not in the client: this file calls `setTemplateSetup` itself and undoes it.
- Since TIMPCS07's review the client may call `propose` a second time in one way, at `not_ready`; and `ops` answers `not_ready` with `id_taken` when a colleague rolled the version back between `publish` and `settle`.

- **`taken back:`** settled, then `undo.next` is `rollback`: `builder.rollback` to `toVersion`, `undo.next` is `revert`: `setup.revert`; the plan equals the one before, the published configuration that of before (roles and theme too). Then the whole way again with a new record type.
- **`cut back:`** the client is stopped after `builder.rollback`; after `setup.revert`; and with the answer of each lost, so that it is sent again. Started anew with only the project's id it ends as the uncut one does: `state` `proposed`, `undo.next` null.
- **`colleague back:`** a colleague rolls the version back; the maker's client learns from the view that `revert` is next and ends the same. A colleague publishes something else after the set-up: `later_version`, and the client stops and says so.
- **`only a look:`** a round that changed nothing but name and logo is taken back, in a workspace with a theme and in one without: the look of before stands.
- **`load stands:`** a run of kind `load` with records written, its ledger swept: the client is told `records_stand`, and types, fields and records are still there.
  Since TIMPCS06a's review there is a third reason, `records_kept`: every load that stands was undone but its undo kept records (`counts.undo.kept` with a reason other than `gone`). The client stops and says so too; one case.
  The run rows are written as TIMPS and TIMPS2 write them: an ended load has `counts.objects` for every table and `batch_import_id` null; `undone_by_run_id` names the undo that is `done`.
- **`without builder:`** a person without the feature or the grants: maps some items, leaves the rest; `ops` answers `nothing`; `settle` works; `needs` counts exactly what was left; no version was published and no draft opened. The load with `leaveOut` belongs to TIMPS.
- The file should end within about a minute.

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- Lines for `docs/DECISIONS.md` go to the end of the section "## Final build, track TIMPC", which stands before "## Final build, track T15D"; never to the end of the file: every merge of main conflicts there.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` is GitHub's run** (board order 1031 of 29 December 2026): you start none. When everything of "Done when" holds, write the
  report with, alone on a line, `Verify: github`, and end. The build gate commits and pushes; GitHub runs static, all tests in 8 shards and the browser suite on that commit; the gate of the review passes only when every job is green.
- **After a red run** the failing part comes to a fresh agent. A failure this step caused is repaired by its cause, never by a loosened test.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- The gate counts the passed tests by the start of their names; run this as it stands, it must exit 0 (the numbers are the least; write no test only to reach one):
  `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup-back.test.ts 11 'taken back:' 'cut back:>=4' 'colleague back:>=2' 'only a look:>=2' 'load stands:' 'without builder:'`
  `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup.test.ts 13 'KIMP44:>=3' 'cut:>=7' 'colleague:>=2'`
- A test file stands alone in a fresh database: the plan `isolation` holds `intake.core` only once `createWorld` ran, so a file that makes its places with `makePlace` grants `'intake.core': true` itself
  (TIMPCS05 was red by this). Proof: delete that plan's rows from `platform.plan_features` in `erp_test`, run the file, put the rows back.
- `pnpm test packages/server/test/intake/setup-back.test.ts packages/server/test/intake/setup.test.ts` passes, with tests named `taken back:`, `cut back:` (at least 4), `colleague back:` (2), `only a look:` (2), `load stands:`, `without builder:`
- every defect found is repaired with a test, or named in the report under `For the chain session:` when it lies outside the track
- `node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58` exits 0
- the report has the seconds the file takes alone and a section `Plan changes needed:` (RULES rule 13): briefs that no longer match the code, or "none"
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, last; the report says `Verify: github`

## Out of scope

- Loading rows and `leaveOut` (TIMPS); the undo of a load (TIMPS2).

## Note for the reviewer

Is the client honest? It may read nothing the API does not give. Take the state "already rolled back" out of `undo` and see a `cut back:` test fail.
