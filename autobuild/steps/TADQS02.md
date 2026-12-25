# TADQS02 · [free] Operations closed to workflows

- Requirement: Q41.2301. Needs TADQS01 (cases of step `TADQS02`). It decides what a workflow, a script or a data source can reach: tenant data and permissions.

## Outcome

A connector can mark an operation `internal: true`. Then no workflow, data source, import, script or inbox can call it, whoever builds the call, and
`connections.types` does not show it. Nothing changes for an operation without the mark.

## Read

- `autobuild/steps/TADQ-common.md`, sections 1 and 2; `autobuild/SPEC.md`, Q41.2301
- `packages/server/src/connectors/registry.ts` (`ConnectorOperation`, `defineConnector`), `packages/server/src/connectors/call.ts` (`prepare`, step 1 and 1b of
  `callConnector`), `packages/server/src/procedures/connections.ts` (`types`, `test`)
- not whole, both are long: in `packages/server/test/connectors/call.test.ts` the helpers `addConnection`, `call` and `callRows` and the first cases of "callConnector: refusals before any call"; in `packages/server/test/workflows/connector-step.test.ts` everything before line 359. `cases/attacks.json`
  with `cases/cases.ts` in `T`

## Owns

- `packages/server/src/connectors/{registry,call}.ts`
- `packages/server/src/procedures/connections.ts`
- `packages/server/test/connectors/internal.test.ts`
- `packages/server/test/connectors/registry.test.ts`

## Interfaces and what is settled

- `internal?: true` in `ConnectorOperation`, with one comment that says what it does. `defineConnector` refuses any other value, as it does for `raw`.
- The refusal stands in `prepare`, right where an unknown operation is refused, so it comes before `refreshConnection` and before the secret box is opened, and
  answers the same `invalid_input`: a caller cannot tell a closed operation from none.
- Allowed: source `schedule`; source `test` when the operation is the connector's own `test.operation`. Written as what is allowed, so that a source added later
  is refused. `schedule` is only used by code of ours that names its operation (`schedule/calendly*.ts`, `schedule/calendars/provider.ts`); say in the report that you looked again.
- `connections.types` leaves such operations out. The staff list (`packages/server-admin/src/procedures/connector-types.ts`) goes on showing them: staff see the kinds
  of connection, never a call. TINB2 and TINT also edit these three files: add lines, move nothing.
- The test uses a connector of its own, defined in the test file: `google_business` does not exist yet.

## Done when

- every case of step `TADQS02` runs with its id as `[<id>]` in the test's title, the first one through a real workflow run as `connector-step.test.ts` does; for each
  refused call the fake vendor saw no request, no token was renewed and no call record exists
- the allowed two work, and `connections.types` has neither the operation nor its label
- `http`, `slack` and `calendly`: a test calls each of their operations as before; `registry.test.ts` has the refusal of `internal: false`
- `node autobuild/steps/tadq-checks.mjs tests TADQS02 packages/server/test/connectors packages/server/test/workflows` exits 0
- `node autobuild/steps/tadq-checks.mjs scope TADQS02` exits 0; the report has `Rule 14:` and `Provides:`
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- The Google connector (TADQS03b); a check in the workflow editor or at publishing.

## Review

Find a way round: another source, a changed case of letters, an operation called between the first `prepare` and the second after a refresh, a data source with
`rows`. Fable looks at the same lines again in TADQS12.
