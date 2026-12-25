STATUS: DONE

An operation can name its callers (`sources`); the seven `import_*` operations are the import's alone. The runner takes the code a vendor's `readError` found in the body of a failed call.

Verify: exit 0
3,276 s; 2,661 test files (34 skipped); 114,360 tests: 114,297 passed, 0 failed, 63 skipped

One full run, last and alone; its JSON is `.tmp/timpvh-verify-TIMPVHS06.json`. No file under `packages` changed after it began.

For TIMPVA, TIMPVD, TIMPVG, TIMPVJ, TIMPVM and TIMPVN: add `sources: ['import']` to your `import_*` operations. Test P03 (`operation-sources.test.ts`) walks `connectorTypes()`, so whichever of your branch and this one merges second turns red until you do.

For TADQ: your `internal?: true` and `sources` are two members for one purpose (who may use an operation); both are checked in `prepare` and leave the operation out of `connections.types`.

## Failed before:

`read-error.test.ts` against `run.ts` as it was: `Tests 7 failed | 15 passed (22)`. The seven are the P06 tests, among them:

- `P06: a 500 whose detail says signed_out is that`: received `"code": "unavailable"`
- `P06: a first page too dear, refused with 429 and too_large, is asked for with half the size`: `expected { state: 'again', ...(3) } to match object { state: 'done' }`

## Done when

- **P01 to P08 have passing tests; all earlier cases still pass.** In the full run: `operation-sources.test.ts` 17 of 17 (P01 to P05, P08), `read-error.test.ts` 22 of 22 (P06, P07), 0 failed in the whole run.
- **Intake, `connections`, workflow step, data sources, unchanged.** 126 test files of those paths in the full run, 0 failed; `git status` shows no existing test file changed.
- **Type check of the new tests.** `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`: exit 0.
- **No contract changed.** `git diff --stat -- packages/api-contract packages/api-contract-admin` is empty. No migration, no screen.
- **`- TIMPVHS06:` lines.** Three, at the end of the TIMPVH section of `docs/DECISIONS.md`: the error detail and why `bad_answer` is none, the staff list, the open branches.
- **Three phases and one full verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full verify above.

## For the reviewer

Callers of `callConnector` and the source each passes; all are constants in code, so a tenant can choose none:

| Caller | Source | Operation |
|---|---|---|
| `workflows/steps/callConnector.ts` | `workflow` | the tenant's |
| `datasources/rows.ts` (`connectorRows`), from `datasources/connector-kind.ts` | `datasource` | the tenant's, only with `rows` |
| `datasources/rows.ts`, from `import-schedules/fire.ts` and `procedures/import-schedules.ts` | `import` | the tenant's, only with `rows` |
| `intake/sources/run.ts` | `import` | the source's code |
| `procedures/connections.ts` (test) | `test` | the connector's `test.operation` |
| `schedule/calendly.ts`, `calendly-sync.ts`, `calendars/provider.ts` | `schedule` | code |
| `inbox/channels/store.ts`, `connector-transport.ts` | `inbox` | code |

The one place a tenant picks an operation under `import` is the rows of data sources. No `import_*` operation has `rows`; P08 pins that. `sources` alone would not stop a later `import_*` operation with `rows` there.

Deviations:
- `connectors/index.ts` needed no edit: its `export * from './registry.ts'` carries `mayCall`, and it still exports `ConnectorCallSource` from `call.ts`.
- Beyond the brief, `defineConnector` also refuses `sources` that is not a list.

Rule 14: no search made; this is the platform's own connector registry and runner.

Skipped: none (no live check; no vendor is in this step).

`autobuild/state.json` was modified before this step began and is not mine.
