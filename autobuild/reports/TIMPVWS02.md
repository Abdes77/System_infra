STATUS: DONE

# TIMPVWS02 · Projects and what is there

New: `packages/server/src/intake/connected/projects.ts`, `packages/server/src/procedures/intake/sources.ts`, `packages/api-contract/src/contract/intake/sources.ts`, `packages/server/test/intake/connected/sources.test.ts`, `packages/server/test/isolation/intake-cases/connected.ts`. Lines in the shared files the brief names.

## Done when

1. **`sources.test.ts` with the named tests; the five isolation entries answer 200 to the owner; the existing tests of the gate's command pass.** The whole `tests` command of the plan (six files, at least 345 tests, all named texts):
   `node autobuild/steps/timpvw-gate.mjs tests --wait 1800 packages/server/test/intake/connected/sources.test.ts,…,packages/api-contract/test/contract.test.ts 345 'create:>=5' … 'CW43:>=3'` → `388 tests passed`, `timpvw-gate tests ok`, exit 0.
   - No entry has a `valid`, so `procedures-valid.test.ts` and `every-procedure.ts` accept 200 only.
2. **Cases of `intake-cases/connected.ts` mounted** in `isolation/intake.test.ts` (part of that run). Five: a colleague and an administrator; a project of another workspace; a connection of another workspace (at `create`, and in a project whose row names it); a person without the right with a project of their own; the platform's key off.
3. **Frozen clauses**: `node tools/checks/frozen.mjs` → `frozen ok: 54 frozen files match the manifest`, exit 0.
4. **static**: `node autobuild/steps/timpvw-gate.mjs static` → typecheck, lint, check each `exit 0`, `timpvw-gate static ok`.

Beyond the plan: both files of swapped ids (`procedures.test.ts`, `procedures-2.test.ts`), `collect-job`, `projects`, all of `intake/connected`, `airtable-harden`, `microsoft-notices` and `assistant/rules` → `1388 tests passed`, `timpvw-gate tests ok`. The gate's `paths` and `lines` checks → ok. No whole `pnpm verify`, as the brief asks. I did not take checks out one by one to see their tests fail; the brief gives that to the reviewer.

Rule 14: nothing outside the repository was searched (platform-specific code), no package added, no file copied. Used from here: `openSource` (the one rule of which connection can be used, also for `create`), `askPage` and `askAccount` (`ask.ts` stays the only caller of `askSource`), `readerOf`, `stateOf`, `isSwept`, `noticed`, `createProject`, `activeRunOf`, `refuseActiveRun`, `takeHourlySlot`, `answered`, `changing`, `holdsGrant`; in tests `StartedSource` and the fakes of Pipedrive and Google Sheets.

Deviations:
- `every-procedure.ts` has more than `WITHOUT_ID`: at a procedure with a grant, the member without rights is expected to get `FORBIDDEN`, for the owner's ids and for unknown ones alike. The request path asks for the grant before a handler can look for the project, so `NOT_FOUND` is not possible for that person there; the administrator still gets it.
- `intake.sources.list` has no input schema, as `connections.types`: with an empty object the assistant's parity test finds no wrong input for it. A call with `{}` works.
- A connection that was edited or signed in again while the vendor was asked refuses `choose` with `connection_busy`; one switched off or removed meanwhile with `connection_off`. The brief names no code for it.
- The check of "the same connection" compares connector, host, version, creation time and last sign-in in one statement of this file, not by `connectionPin`: the pin does not move with a new sign-in.
- A source whose key is off is `connection_unusable`, not `unknown_source`.
- `objects` is refused as `run_active` by a paused run of the project too, as `choose` is.
- `get` answers a run whose saved state is damaged with state and code and no parts, instead of an error for good.
- The first run of my test file (42 passed) was started with vitest directly, under the gate's lock (`flock`), not by the gate's command. Every result above is from the gate.
- Choices the brief left open are in `docs/DECISIONS.md`, section of the track.

For the next steps:
- `reading.lists` is `{ list, state, items, code, notices }[]`. `waitsUntil` is told only while the run is queued or running, and may lie in the past.
- Codes beside those of the brief: `VALIDATION` `objects` `required`, `too_many`, `invalid`, `repeated`; `params.<name>` `required`, `too_many`, `invalid`; `params` `unknown_param`; `cursor` `invalid`; `CONFLICT` `project_removing`. `rate_limited` comes as `VALIDATION` (our limit) and as `CONFLICT` (the vendor's).
- `connectors.importErrors` says "leads to another account than before" at `connection_off`, since a read pauses with that code for it (Q40.339).
- `autobuild/state.json` was already changed when I began; I did not touch it.

Skipped: none. Only fakes were used; there was no live check to run.
