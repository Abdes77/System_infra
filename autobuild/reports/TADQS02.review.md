# Review of TADQS02 · Operations closed to workflows

The refusal is right and no way round it was found. One small fault in a test was mended; no product code was changed.

## Found and changed

1. **Low, a test that would turn red through another track's work.** The test of `connections.types` in `internal.test.ts` looked for `"key":"list_accounts"`, `"key":"list_locations"` and `"key":"get_location"` in the answer for **all** connectors. A later connector with an open operation of one of these names (TINB2 and TINT add connectors) would have failed it with nothing wrong. The keys are now compared for this connector only (exactly `open_read` is shown, as before); the labels, which name the connector, are still looked for in the whole answer. The test now also says that the closed operations are the three expected ones, so that its loop cannot be empty.

Changed after the full run: packages/server/test/connectors/internal.test.ts

## Found and left

- **Low, for TADQS03b and TADQS12.** `connectorRows` and the check at saving an import schedule (`import-schedules/definition.ts`, `callIssue`) look at `rows` before `callConnector` is reached. An internal operation that also had `rows` could therefore be told from one that does not exist (`invalid_input` against `operation_not_allowed`), and an import schedule naming it could be saved. It could never be called. Without `rows` both answers are the same. The builder recorded the first half in `docs/DECISIONS.md`; both files are outside this step. The three operations of `google_business` must have no `rows`.
- **Low.** `intake/sources/run.ts` may renew a token before a call that is then refused, as the builder's report says. Only an intake source written in our code that names an internal operation gets there; none does.

## Checked

- **Every caller of `callConnector` in `packages/*/src`:** the workflow step passes the constant `workflow`, the inbox `inbox` (two places), intake `import`, the data source kind `datasource`, the import schedules `import`, `connections.test` `test` with `def.test.operation`. No source comes from a tenant's configuration or a request.
- **Source `schedule`:** three places (`schedule/calendly.ts`, `schedule/calendly-sync.ts`, `schedule/calendars/provider.ts`); I read the call helper in each, all with the operation as an argument from our code. A workflow or an import that runs on a schedule uses `workflow` or `import`, not `schedule`.
- **Order:** the refusal stands in `prepare`, before `refreshConnection` and before `openSecrets`, and is asked again after a refresh. Operation and source are compared exactly, so another case of letters is refused.
- **`connections.types`** is the only place that lists operations to a tenant; the staff list is unchanged and shows them.
- **The tests bite.** With source `test` open to every operation, 2 of the 17 tests fail; with `connections.types` showing everything, 1 fails. Both changes were taken back; `packages/server/src` is as the builder left it.
- No frozen contract file, no file the builder may not change and no copied file (`THIRD_PARTY.md`) is touched.

Run after the change: `tadq-checks.mjs tests TADQS02 packages/server/test/connectors packages/server/test/workflows` exit 0 (55 files, 1036 passed, 2 skipped, 10 cases); `tadq-checks.mjs scope TADQS02` exit 0; typecheck, lint and check exit 0. The full `pnpm verify` was **not** run again: the change is in one test file, and the next step's full run covers it (TADQ-common, rule 10).
