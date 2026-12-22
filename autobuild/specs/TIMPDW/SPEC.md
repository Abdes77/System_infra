# Spec of track TIMPDW: the import writer keeps a version, and who uses a connection

Part 40 (`docs/design/part-40.md`), two small pieces of the platform that TIMPD needs. The detailed
design is `docs/design/part-40-changes.md` ("the design" below), D10 and D17. Step ids are
`TIMPDWS01` to `TIMPDWS05`. No migration. Branch `claude/final-build-timpdw`. Needs: nothing
unmerged (T06C, the connectors, OAuth sign-in and the scheduling module are in `main`); **it can
start today**. The chain rules are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/server/src/jobs/records-import.ts` reads a stored chunk line `{ commandId, cells }`;
  `writeRow` reads the record and updates it at its present version, so an edit saved between the
  caller's decision and the write is overwritten. `procedures/csv-import.ts` (`importStart`) writes
  the lines.
- The record store merges an update with an older `expectedVersion` when other fields were changed
  since, and refuses with `ConflictError` when the same field was (`records.md` §6.9).
- `packages/server/src/procedures/connections.ts` removes a connection whatever uses it.
  `workflowRefs(body)` (`packages/workflow/src/refs.ts`) gives the connections a workflow names;
  `packages/server/src/schedule/calendly.ts` keeps one for the scheduling link.
- T09F (not started) will add its match branch to the two import files (`docs/design/part-09.md` 2.44). Keep
  the change small. Its schedules set `match_field_id` and never a version; the intake does the reverse.
- The store compares a sent value with the one stored **now** (`mergePlan`,
  `packages/records/src/store/merge.ts`): a line that repeats an old value of a field a person changed since
  is refused as `conflict`, not merged. The merge helps only for fields the line does not carry.
- On `main` at `25c73fd5` T06C's import tests fail or pass by the order of the files; pull request 103
  repairs it in five test files. Take it in with a merge of `main` before S05, change none of those files,
  and let `import-version.test.ts` switch `records.csv` on with `grantTenantFeature`.

## Requirements

- **Q40.600 A line may carry its version.** An optional whole number `version` of 1 or more on a
  stored line; anything else in its place makes the line invalid (`invalid_row`), and so does a `version`
  on a line without an id or in an import of mode `create`. The job passes it to the store as
  `expectedVersion`. `importStart` never writes it and its input does not know it.
- **Q40.601 What a version changes.** Mode `upsert`, id readable: update at that version, merged by
  the store or refused with the row error `conflict`. Id not readable or deleted: row error
  `not_found`, never a create. The same command id again: no second write.
- **Q40.602 Nothing changes without it.** Every test of T06C passes unedited; a line without
  `version` takes the code path of today.
- **Q40.603 Who uses a connection.** `packages/server/src/connectors/uses.ts`:
  `defineConnectionUse({ kind, count(ctx, connectionId) })` and `connectionUses(ctx, connectionId) →
  { kind, count }[]`, only kinds with a count above 0, no names, ids or texts of what uses it.
  Registered here, all inside `uses.ts` so that no file of another track changes: `workflow` (published and
  draft, enabled or not, by `workflowRefs`; it answers nothing for a body that fails its shape, so there
  the connection's id is looked for in the body's text), `schedule` (`tenant.schedule_calendly`) and `inbox`
  (`tenant.inbox_channels.connection_id`). The same kind twice fails at start.
- **Q40.603b None forgotten.** A test reads the catalog: a tenant table with a column `connection_id` is
  registered or on the list of exceptions (`connector_calls`, `integration_oauth`), else it fails. If TINT's
  `integration_sync_rules` is in `main`, it is registered here; if not, that track meets this test.
- **Q40.604 Removing stays as it is.** `connections.remove` keeps its behaviour and its answer.
- The documents of the acceptance step.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| No lost edit | 500 seeded cases of an edit between decision and write: 0 edits lost, 0 records created from a line with a version | `pnpm test packages/server/test/csv/import-version.test.ts` |
| K1, K2, K3 | whole; not worse than at the start | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3 --gate` |

## What changes for people using the app

Nothing.

## Independent review

Step TIMPDWS04, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines: that a line without `version` takes exactly today's path;
that a line with one can only refuse more and never write more; who can cause a stored line to be
written; that `connectionUses` stays in one workspace and tells only kinds and numbers.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- Any matching in the writer (T09F), any use of `version` (TIMPD2), a refusal of
  `connections.remove` for a connection in use (an owner's choice; a line in the report).

## Decisions taken by default

D10 and D17 of the design, with their reasons there.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPDWS01 | What exists, and its tests first | test | A report that names the lines to change and that no unmerged branch changes the two files (check again); `test/csv/import-version.test.ts` and the isolation cases (design section 9, case 10; a use in another workspace is not counted); they fail | opus, high | opus, high | Q40.600, Q40.601 |
| TIMPDWS02 | The version on a line | build | About ten added lines in `csv-import.ts` and `records-import.ts` | opus, high | opus, high | Q40.600 to Q40.602 |
| TIMPDWS03 | Who uses a connection | build | `connectors/uses.ts` with its three registrations and the test of Q40.603b | sonnet, high | opus, high | Q40.603, Q40.603b, Q40.604 |
| TIMPDWS04 | Harden: independent review | harden | Findings repaired, each with a test; K1, K2 whole | opus, high | opus, high | Q40.600 to Q40.604 |
| TIMPDWS05 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE (section 10, one sentence each), HOWTO ("Say that your module uses a connection"), BUILD_REPORT, DECISIONS; the "ready" message (nothing to deploy but code) and the deleted-files reading | sonnet, medium | opus, medium | all |

What proves each step, beside the gates below (`T` is `packages/server/test`):

| Step | Command |
| --- | --- |
| S01 | the new cases run; those for `version` fail, listed in the report |
| S02 | `pnpm test T/csv` |
| S03 | `pnpm test T/connectors` |
| S04 | `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`; `pnpm kpi:k3 --gate` |
| S05 | the commands in its row |

Order: as numbered; S03 touches no file of S02 and may run beside it. The gates of the build steps are the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the report
line `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8).
