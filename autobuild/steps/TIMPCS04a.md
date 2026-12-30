# TIMPCS04a · Save the choices and the look

## Outcome

The person can change each item (add, use an existing one, leave out, rename) and give the workspace a name and a logo. Nothing of the workspace changes yet.
(A part of the spec's TIMPCS04, which was too large for one step.)

## Read

- autobuild/SPEC.md (Q40.518, Q40.521, Q40.523); autobuild/steps/DIFFERENCES.md (D2, D18, D19, D25, D33, D35); docs/design/part-40-settings.md P4, P11, P24, 4.3, 5.1 (step 3)
- packages/server/src/intake/setup.ts, procedures/intake/setup.ts, contract/intake/setup.ts (TIMPCS04); packages/server/src/intake-setup/{index,fields,match}.ts (`fitsField`, `reviseSetup`, `wantedLook`)
- packages/server/src/adapters/files.ts (`readFile`); packages/server/src/procedures/intake/projects.ts (`update`: country, currency, zone)
- packages/server/test/intake/setup-propose.test.ts; packages/server/test/isolation/intake-setup-cases/save.ts

## Owns

- packages/server/src/intake/setup.ts, packages/server/src/procedures/intake/setup.ts, packages/api-contract/src/contract/intake/setup.ts
- packages/server/test/intake/setup-save.test.ts (new); packages/server/test/isolation/intake-setup.test.ts (`BUILT`: `save`); docs/ARCHITECTURE.md (the row `intake.setup`)

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `packages/server/src/intake-setup/**` (a defect there: report it, do not repair it), `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.
- packages/server/test/isolation/intake-setup-cases/**

## Interfaces

`save` {projectId, expectedRevision, choices: {key, choice, mapTo?, label?, order?}[] (0 to 500, each key once), look?} → `SetupView`; `changing`, own project only, as `propose`.

- `CONFLICT` `version` for another revision or a changed plan, `run_active`, `already_settled` on a settled row.
- `VALIDATION` with path `choices.<n>` and `unknown_item`, `not_fitting`, `parent_left`; nothing is saved then. `not_fitting` is one answer for a target that is unknown, **hidden, read-only or
  not to be imported into** (D33: what is not in the `live` of the proposal), whose type does not fit by `fitsField`, or that a second wish of the same table already uses (D25).
- After it `reviseSetup` with `chosen`; a chosen item that comes back with another `choice` or `mapTo` leaves `chosen`. No loop on `stale`. A map without the builder is saved without `order`.
- **Look** (Q40.523): `{ appName?, logoFileId? } | null`; the file must be of kind `logo` (`readFile`), else `VALIDATION` `unknown_file`. `appName` is cleaned as a label. It is an item of kind `look`: `map` to
  the published theme when there is one (D35), else `create`. `look: null` alone removes it; `propose` keeps it.
- Found in TIMPCS04 (its two reports): (1) the look counts as one of the 500 items, which the check of the table enforces. A `save` that adds a look to a full set-up lets the last item nobody chose
  go to `more`, as `propose` does; when every item is chosen, `VALIDATION` with path `look` and `too_many`. One test each. (2) `withoutLostOptions` of `intake/setup.ts` stands before every
  `reviseSetup`, so in `save` too: a test maps to a field with options, takes the right away and saves.
- Country, currency and zone go through `intake.projects.update`, which exists: one test shows it, nothing is built.
- One commit, `change(actor, 'setup.save', 'project', id)`, the project row locked before the set-up row, a new `revision`; ids and numbers in audit and event, never a label.

**Shared with TIMPS and TIMPS2** (built at the same time elsewhere). Add single lines only, reorder and reformat nothing:
`assistant/rules/intake.ts` (`setup.save`: never, WRITES), `test/isolation-inputs/intake.ts` (`save` proposes in its `prepare`).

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

- `pnpm test packages/server/test/intake/setup-save.test.ts` passes with tests named `save:` (each choice, each refusal, two at once of which one is `CONFLICT`), `read-only:` (`mapTo` a read-only field and a
  read-only type), `without builder:`, `look:` (a workspace with a theme; one without; a file that is no logo; `null`) and `look: kept by a new proposal`
- `node autobuild/steps/timpc-checks.mjs mounted propose save` and `node autobuild/steps/timpc-checks.mjs cases 57 58` exit 0
- `pnpm test packages/server/test/intake/setup-propose.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/procedures-valid.test.ts
  packages/server/test/assistant/parity.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test/contract.test.ts` passes
- a test shows that the published configuration, the draft and its revision are equal before and after
- `pnpm contract:record` prints no line; `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, last; the report says `Verify: github`

## Out of scope

- `ops` (TIMPCS05), `settle` (TIMPCS06), `revert`, `undo` (TIMPCS06a).

## Note for the reviewer

Permissions (section 12). Compare the answers for a hidden, a read-only and an unknown target byte for byte.
