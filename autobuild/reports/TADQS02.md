STATUS: DONE

# TADQS02: Operations closed to workflows

`ConnectorOperation` has `internal?: true`. `prepare` in `packages/server/src/connectors/call.ts` refuses such an operation with
`invalid_input` right after the refusal of an unknown one, unless the source is `schedule`, or `test` with the connector's own
`test.operation`. `prepare` runs before `refreshConnection` and before the secret box is opened, and again after a refresh.
`connections.types` leaves such operations out.

## Done when

1. **Every case of `TADQS02` with its id in the title; the first through a real workflow run; nothing seen, renewed or recorded.** Holds.
   `packages/server/test/connectors/internal.test.ts`, 17 tests, 10 of them the cases. Both workflow cases run a real workflow
   (`startRun`, the jobs, the step runner): the run fails `connector_refused` with detail `invalid_input`. The data source and
   import cases go through `connectorRows` with an operation whose `rows` says yes, and then directly through `callConnector`.
   Every connection holds a token that runs out in 30 seconds. For each refused call the fake vendor has no request at all
   (`/token` included), the sealed secrets and the sign-in row are unchanged, and `tenant.connector_calls` has no row.
2. **The allowed two work; `connections.types` has neither the operation nor its label.** Holds. `[attack-schedule-may-read]` and
   `[attack-test-may-test]` (through the procedure `connections.test`) each make one read, one renewal and one call record.
   The renewal there shows that the token really was due in the refused cases.
3. **`http`, `slack`, `calendly` as before; `registry.test.ts` refuses `internal: false`.** Holds. Each of their 8 operations is called
   from each of the 7 sources; request, status, output and call record are compared with a table.
4. **`node autobuild/steps/tadq-checks.mjs tests TADQS02 packages/server/test/connectors packages/server/test/workflows`**: exit 0.
   ```
   Test Files  55 passed (55)
        Tests  1036 passed | 2 skipped (1038)
   cases asked for: 10 (those that need TADA left out)
   tadq-checks tests: ok
   ```
   The 2 skipped are in `workflows/exactly-once.test.ts` and `workflows/latency.test.ts`, which this step did not touch.
5. **`node autobuild/steps/tadq-checks.mjs scope TADQS02`**: exit 0, `scope: 6 changed files looked at`, `tadq-checks scope: ok`
   (run before this report was written).
6. **Typecheck, lint, check and the full run.** `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exit 0.
   The full run, `node autobuild/steps/tadq-checks.mjs full TADQS02`:

Verify: exit 0 in 2775 s (2491 test files, 106212 tests)

The tests bite: with the one line of the refusal taken out of `prepare`, 10 of the 17 tests failed (all 8 refused cases, the
"same answer" test and the "during a renewal" test). The line was put back before the checks above.

## Looked at again: who uses source `schedule`

A search for `source: 'schedule'` in `packages` and `apps` outside tests finds three places. Each gets its operation from a name written in our code, never
from a tenant's configuration:

- `schedule/calendly-sync.ts`: `webhook_get`, `current_user`, `webhook_delete`, `webhook_subscribe`.
- `schedule/calendly.ts`: `current_user`, `webhook_subscribe`, `webhook_delete`.
- `schedule/calendars/provider.ts` (`calendarCall`), used by `google.ts`, `microsoft.ts` and `provider.ts`: `list_calendars`,
  `create_event`, `get_event`, `delete_event`, `free_busy`.

Source `test` is used only by `connections.test`, with `def.test.operation`. Scheduled imports use source `import` and are refused.

## For the reviewer

- **Ways round that a test tries:** other spellings of the operation and of the source; a workflow call and a data source read
  while an allowed call renews the token; a data source with `rows`; a source no type knows.
- **A small difference that stays:** `connectorRows` answers `operation_not_allowed` for an operation that does not exist, and
  `invalid_input` for an internal one that also has `rows`. Nothing is called, but the two answers differ. Without `rows` both are
  `operation_not_allowed`. So the operations of TADQS03b should have no `rows`. A line in `docs/DECISIONS.md` says so.
- **Not covered by the mark:** `intake/sources/run.ts` renews a connection's token by itself before it calls. An intake source
  is our code and names its operations there, so no tenant can point it at an internal operation; its call would be refused
  (source `import`), but the token would have been renewed.
- The staff list (`packages/server-admin/src/procedures/connector-types.ts`) is unchanged and goes on showing such operations.

Rule 14: no search, the step is specific to this platform (permissions). Reused: `startFakeVendor`, `crmWorkspace`, `overrideFeatures`, `storeTokens`, `connectorRows`, and the way `connector-step.test.ts` runs a workflow.

Provides: `internal?: true` in `ConnectorOperation` (`packages/server/src/connectors/registry.ts`); callable only with source `schedule`, or `test` for the connector's own `test.operation`; every other source gets `invalid_input`.

Deviations: none.

Skipped: none.
