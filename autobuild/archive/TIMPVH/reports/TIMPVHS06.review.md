No changes needed.

## Callers of `callConnector`

Listed from the source again. The source word is a constant at every call; it is never read from a request, a record or a stored row, so a tenant can choose none.

| Caller | Source | Who names the operation |
|---|---|---|
| `workflows/steps/callConnector.ts` | `workflow` | the tenant |
| `datasources/connector-kind.ts` through `datasources/rows.ts` | `datasource` | the tenant, only operations with `rows` |
| `import-schedules/fire.ts` and `procedures/import-schedules.ts` (preview) through `datasources/rows.ts` | `import` | the tenant, only operations with `rows` |
| `intake/sources/run.ts` | `import` | the source's code, from its own `import_*` list |
| `procedures/connections.ts` (`test`) | `test` | the connector's `test.operation` |
| `schedule/calendly.ts`, `schedule/calendly-sync.ts`, `schedule/calendars/provider.ts` | `schedule` | code |
| `inbox/channels/store.ts`, `inbox/channels/connector-transport.ts` | `inbox` | code |

`op.build` is called in `connectors/call.ts` only, so no path goes round the check. A tenant picks an operation under `import` only through the rows of data sources. There `rows` is asked first, no `import_*` operation has it, and P08 fails when one gets it.

## Checked without a finding

- **The check in `prepare`**: before the refresh, the secrets and the request, and once more after a refresh. No call record. In a workflow the step fails as for an unknown operation, and the reserved call is given back.
- **`defineConnector`**: empty list, no list, unknown word, prototype name, repeated word, and a tested operation closed to `test`. The compiler keeps the list of words equal to the type. `registry.ts` does not import `call.ts`.
- **`import_*` operations in `main`**: all in `pipedrive.ts`, all with `['import']`; `current_user` stays open.
- **The lists**: `connections.types` filters by `workflow`; the staff list shows all.
- **The error detail**: only an own member `error` that is a known code other than `bad_answer`; anything else gives the code of the status and is neither logged nor returned. `timedOut` is unchanged. A 429 with `too_large` halves the page, waits only the pace, and stops at size 1, so it cannot go on without end.
- **The check `connector-call-sources`** reads migrations, not the type that moved, so it still proves what it did.
- **The new tests**: both files run in `node-isolated`, so the `readError` put on the sample connector reaches no other file. With the source check and the `bad_answer` exception taken out for a moment, 9 of 39 tests failed (P01, P07). Both files were put back; `git diff HEAD -- packages` is empty.
- **Scope**: only owned paths changed. No existing test, API contract or frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row.

## Run

- Type check of the two new test files: exit 0.
- `packages/server/test/connectors`, `test/intake/sources`, `test/datasources`, `test/workflows/connector-step.test.ts`: 44 files, 1,683 tests, 0 failed.
- After the files were put back: `operation-sources.test.ts`, `test/intake`, `test/import-schedules`, `test/procedures/connections.test.ts` and `packages/server-admin/test/connector-types`: 63 files, 2,339 tests, 0 failed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No full `pnpm verify`, as the brief says for the reviewer.
