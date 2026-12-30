# TIMPVWS02 · Projects and what is there

## Outcome

Through the API a person who may use connections makes an import project from one, sees what the platform holds, chooses, and later sees how the reading goes. Nobody else learns that the project exists, and no answer holds a text of the vendor but the labels the person asked for.

## Read

- autobuild/SPEC.md: Q40.335, Q40.336, Q40.344, cases CW42 and CW43, "Shared with other tracks", "Decisions taken by default"
- docs/design/part-40-sources.md section 5; docs/design/part-40-core.md near line 265 ("`account` is set once"); docs/HOWTO.md, how to add a procedure
- packages/server/src/intake/connected/{state,ask,reader}.ts (S01); intake/sources/{define,index}.ts (`intakeSources`, `getIntakeSource`, `openSource`); intake/store.ts (`ownProject`, `ownProjectForUpdate`, `refuseUnlessOpen`, `refuseActiveRun`, `createProject`, `startCollect`, `change`, `projectChanged`)
- packages/server/src/procedures/intake/{projects,collect}.ts (`answered`, `changing`), procedures/connections.ts (`test`: its order of checks), procedures/workflows.ts near 988 (how `FORBIDDEN` is raised), limits/hourly-slots.ts, connectors/{store,registry}.ts (`readConnection`, `connectionPin`, `hostOf`, `usableConnection`)
- packages/api-contract/src/contract/intake/{index,projects,tables,collect}.ts and contract/connections.ts (how `grant` is written)
- packages/server/test/isolation-inputs/{intake,connections}.ts; test/isolation/intake.test.ts; test/isolation/intake-cases/{every-procedure,support,projects}.ts; test/intake/support.ts; of test/intake/sources/kit.ts only `startSource`, `StartedSource`, `kitClock`, `faults`; fakes/pipedrive.ts `pipedriveFake`

## Owns

- `intake/connected/projects.ts`, `procedures/intake/sources.ts`, `contract/intake/sources.ts` (new); `test/intake/connected/sources.test.ts`, `test/isolation/intake-cases/connected.ts` (new)
- Lines in the shared files: the two `index.ts`, `assistant/rules/intake.ts` (`list`, `get`: never, PRIVATE; `create`, `objects`, `choose`: never, WRITES), `isolation-inputs/intake.ts`, `billing-stage/matrix.test.ts` (the two reads), `isolation/intake.test.ts` (one mount), `every-procedure.ts` (`WITHOUT_ID`: `list`, `create`); `procedures/intake/collect.ts` (one import, one call) and the comment of its contract
- `connectors.importErrors.<code>` in `packages/i18n/locales/en.json` and `ar-XB.json` (by `pnpm i18n:test-language`); docs/ARCHITECTURE.md: one row in the table of procedures

## Do not change

`projects.create`, `startCollect`, `procedures/intake/projects.ts` and `contract/intake/projects.ts` (other tracks); `state.ts` (frozen: a missing member is `STATUS: BLOCKED`); files of S03 and S05, built at the same time.

## Interfaces

All: `{ ...member }` (feature `intake.core`, scope tenant); all but `list` and `get` also `grant: 'config.edit.workflows'` (as `contract/connections.ts`), and `changing` (refused from a preview). A project that is not the caller's is `NOT_FOUND`, as for every other procedure of the group, before anything else is said.

- `intake.sources.list` {} → `{ sources: { key, kind, connectors: string[], params: { name, labelKey, type, required, max }[] }[] }`: those whose keys are on for this workspace.
- `intake.sources.create` {name, options?, source, connectionId} → `{ projectId }`. `VALIDATION` with `unknown_source` or `connection_unusable` (missing, of another kind, disabled, a key off: one code, so that no colleague's connection is described).
- `intake.sources.objects` {projectId, cursor?, params?} → `{ items: { key, label, count, changes, taken }[], cursor, notices: { code, count }[] }`. One question to the vendor. `taken`: in the saved choice (S05b adds what the profile proposes).
- `intake.sources.choose` {projectId, objects, params?} → `{ account: { label } | null }`. Asks the vendor for its account once, saves `{ source, params, objects, account }`. 1 to `READ_MAX.objects` keys, each once, each clean (`cleanText(key) === key`, at most `SOURCE_LIMITS.objectKeyChars`); parameters are checked against `source.params`. Whether a key exists is found out by the read.
  **The account is set once.** With one saved that has an id, another id or none is `CONFLICT` `other_account`: another company needs a project of its own, since a link of the first would lead the second's row to the wrong record. Without an id saved, one is taken only while the project has no row in `intake_links` and no staged row; else `other_account` too.
- `intake.sources.get` {projectId} → `{ source, connectionId, account: { label } | null, params, objects, reading: { state, code, waitsUntil, objects: { key, state, rows, gone, code, notices }[], lists: … } | null }`: `reading` from `stateOf` of the newest run of the kinds `collect` and `changes`, null when `isSwept` (30 days without use); never a cursor, a mark, a host or a pin.
- **`intake.collect.start`** of a connected project answers `FORBIDDEN` to a person without `config.edit.workflows`, before anything of a new or a paused run changes: one call of `refuseReadWithoutRight(t, errors, projectId)` from `connected/projects.ts` at the head of its handler; `NOT_FOUND` first, projects of files as before.

Refusals: `CONFLICT` with `project_closed`, `run_active`, `not_a_connected_project`, `other_account`, `connection_busy` (`readerOf` names a run of another project; a paused, queued or waiting one does not count), or the `SourceErrorCode` of the vendor's refusal; `VALIDATION` `rate_limited` for the limit an hour. Every code and message a constant; the project's row is locked for a write, and no transaction is open while the vendor is asked. What is saved is checked again under the lock (state, active run, the same connection, the account rule).

- **Limit an hour**, for each connection, for `objects` and `choose` together: `takeHourlySlot` with 60 questions; `recorded` counts rows of `connector_calls` with source `import` of that hour divided by `pace.maxCalls`, and is 0 when a run of the connection moved in that hour (its own calls are not the person's).
- **Texts**: `connectors.importErrors` for the codes of `SourceErrorCode`, the slice and `too_many_items`, from the table in autobuild/handoff/TIMPVM/NOTICES.md, corrected where they say what is not true here (paused, not stopped); plain words, no vendor's name.
- **Isolation inputs.** The seeded project has files only, so `isolation-inputs/intake.ts` gets a `prepare` for the five: the project put back as seeded, then as the table's owner made a project of a Pipedrive connection of the same workspace (made there with a made-up token), its keys on, `pipedriveFake` behind the gate. Each owner's own call must answer **200**; a 409 in `valid` would make the K1 cases of these procedures prove nothing.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check; it may run beside tests.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS03, TIMPVWS05, TIMPVWS05c.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS02.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `test/intake/connected/sources.test.ts` passes with tests named `create:`, `list:`, `objects:` (two pages; a refusal of the vendor; a planted token in no answer), `choose:` (a key given twice), `get:` (a swept run among them), `preview:` (each of the three), `limit:`, `busy:`, `CW42:` (a new and a paused run: nothing of either changed), `CW43:` (another id; none; from none to one with and without staged rows)
- The cases of `isolation/intake-cases/connected.ts` are mounted: a colleague, an administrator, another workspace; a connection of another workspace; a person without the right; a key off
- The five entries of the isolation inputs answer 200 to the owner; the existing tests of the gate's command pass
- No frozen clause changed: `node tools/checks/frozen.mjs` ends well; `static` exits 0

## Out of scope

Reading rows (S03), default objects by profile (S05b), any screen (S06a, S06b), `projects.create`.

## Note for the reviewer

Isolation and permissions (docs/REQUIREMENTS.md section 12): you have not seen the work. Try to learn of a project, connection or account that is not the caller's by a code, a time or a count.
