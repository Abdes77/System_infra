# TIMPCS07 · The whole way

## Outcome

One test walks the set-up as a client would, through the API only, and ends the same however often it is cut off: this is the track's own KPI, KIMP44.

## Read

- autobuild/SPEC.md (Q40.525, Q40.526, KPIs); docs/design/part-40-settings.md P5, 5.1; autobuild/steps/DIFFERENCES.md (D13 to D18, D32)
- packages/server/test/intake/{whole-path.test.ts,support.ts}; packages/server/test/intake/setup-{propose,save,ops,settle,revert}.test.ts (helpers to reuse)
- packages/server/src/intake/{setup,template-setup}.ts; packages/api-contract/src/contract/intake/setup.ts; templates/crm/intake/setup.json, templates/crm/template.json (`id`)

## Owns

- packages/server/test/intake/setup.test.ts, packages/server/test/intake/setup-client.ts (new: the client's steps, for TIMPCS07a and later tracks)
- Repairs of what the walk finds, each with a test, in the track's own files: packages/server/src/intake/{setup,setup-wishes,setup-settle}.ts, packages/server/src/procedures/intake/setup.ts,
  packages/api-contract/src/contract/intake/setup.ts, and `savePlan`'s member `setup` in packages/server/src/intake/store.ts

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `packages/server/src/intake-setup/**` (a defect there: report it, do not repair it), `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.
- packages/server/test/isolation/**; every other file of `procedures/` and of `packages/api-contract`

## Interfaces

- **The workspace** is on the CRM template with `intake.core`, `builder` and `builder.theme`, the person's role holds `customize`. The tables are staged with `stageTables` or `tablesCollector`, the platform's words with `addSourceInfo`. No model: `useAi` is off.
- **With the template's hints**: `testApp()` does not load `apps/client/server`, so the file calls `setTemplateSetup` with the real `setup.json` under the id in `template.json`, and undoes it at its end.
- **`KIMP44:` the whole way.** Three new record types, products, jobs and properties, with 3 fields each, one of them a reference between two of them; deals with two pipelines and 12 stages, two stages of the same label, a won and a lost one; a look. Then:
  `intake.plan.save`, `setup.propose`, `setup.save` with the look, `setup.ops`, `builder.draftApply` a batch, `builder.publish`, `setup.settle`, `intake.plan.get`. Asserted: `needs` 0, 0, 0; no issue of level error; each new field with its type, label and record type in the
  published configuration; **won and lost land on the template's own closing options**; no role changed but by the new types' rules; the person may import into the new types (`targets`). One record a new type is written through `records.create` and read back: the set-up is usable, not only valid.
- **A second round** with the same source from the start (new project, same plan): 0 `create` items, `ops` `nothing`, 0 doubled types, fields or options.
- **`cut:`** The client is a function that knows only the project's id and asks the server where it stands (`setup.get`, `setup.ops`). It is stopped after its first, second, ... last call, thrown away and started anew: each end equals the uncut one (published objects without ids and
  versions, plan, state). Also: the answer of `publish` or `settle` lost, and the same call sent twice. With an own half-applied draft it discards and starts again; with a colleague's draft it stops and says so.
- **`colleague:`** publishes something else between `ops` and `draftApply`, and between `publish` and `settle`: the first is refused and the client asks again; after the second `settle` works and `undo` is `later_version`.
- The file should end within about a minute: one workspace a case where cases do not disturb each other, and as few whole ways as the assertions need. Print one line `KIMP44: <types> types, <fields> fields, <options> options, <n> cuts, 0 open, 0 doubled`.

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` comes last and you do not wait for it**: it takes 2,300 to 4,300 s here. First everything of "Done when". Then count the tenants of `erp_test` (`platform.tenants`), run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, `vacuum analyze` the database, count again; both counts go into the report.
  Then write the report, with `Log: /tmp/TIMPCS07-verify.log` and, alone on a line, `Verify: runs`. Then start the run, with nothing heavy beside it, and end:
  `setsid nohup node autobuild/steps/timpc-checks.mjs whole TIMPCS07 > /dev/null 2>&1 &`. This is your leave for one command after the report (RULES rule 13). Change no file after it.
  The track session waits, writes `Verify: exit 0` when the log says so, and runs the gate. Never write that line yourself.
- **After a red run** you are a fresh builder and get the failing part of the log. A failure this step caused is yours to repair. A time limit outside the
  step: run that file alone and say so in the report. Then end as above, with a new whole run.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- `pnpm test packages/server/test/intake/setup.test.ts` passes with tests named `KIMP44:` (at least 3), `cut:` (one for each call), `colleague:`
- every defect the walk found is repaired with a test, or named in the report under `For the chain session:` when it lies outside the track
- `node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58` exits 0
- the report has the printed `KIMP44:` line, the seconds the file takes alone, and a section `Plan changes needed:` (RULES rule 13): briefs that no longer match the code, or "none"
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, before the whole verify; the whole verify is started last and the report says `Verify: runs`

## Out of scope

- The way back and the way without the builder (TIMPCS07a); loading rows (TIMPS); the second preview, which is TIMPS's: the plan is asserted to be ready for one.

## Note for the reviewer

Is the client honest? It may read nothing the API does not give. Take one repair of the server out and see a `cut:` test fail.
