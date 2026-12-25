# TIMPVHS06 · Operations for one caller, and the vendor error the runner reads

## Outcome

An operation can say which callers may use it. The `import_*` operations are for the import only: no workflow, data source or connection test reaches them, and the
app's lists do not show them. The import runner tells "limit reached" from "not allowed" when the vendor says so only in the body.

## Read

- docs/design/part-40-sources.md 6.5; autobuild/reports/TIMPVHS02.md, TIMPVHS04c.md (it changed `secretsOf` in call.ts last); packages/server/test/connectors/account-cases.ts (P01 to P08)
- packages/server/src/connectors/registry.ts (`ConnectorOperation`), call.ts (`ConnectorCallSource`, `prepare`, `detail`), types/pipedrive.ts
- packages/server/src/intake/sources/run.ts (`callVendor`, `isSourceCode`, `codeOfCall`); datasources/rows.ts (it also calls with `import`); procedures/connections.ts
- packages/server/test/intake/sources/run.test.ts (how it calls)

## Owns

- packages/server/src/connectors/registry.ts, call.ts (the source check, the moved type), index.ts, types/pipedrive.ts (`sources` only)
- packages/server/src/procedures/connections.ts (`types`: the operations); packages/server/src/intake/sources/run.ts (`callVendor`)
- packages/server/test/connectors/operation-sources.test.ts, packages/server/test/intake/sources/read-error.test.ts (new); docs/DECISIONS.md: `- TIMPVHS06: ...` (at the end of the TIMPVH section, not of the file)

Other open work on `connectors/call.ts`: `claude/chain-f-repairs-7` adds one retry after a 401 when the stored token was refreshed during the call; TIMPVG a linear
cleaning of answers (`cleanOf`, `cleanData`); TADQ (`autobuild/specs/TADQ/SPEC.md`, Q41.2301) an operation member `internal?: true`, also checked in `prepare` and left out of
`connections.types`. Keep your change there small and in a function of its own; build none of the three.

## Do not change

Every existing test, the test files of S01 to S05 and S04c, the staff list, both API contracts. In call.ts leave `secretsOf`, `cleanOf`, `cleanData` and the answer's status alone.

## Interfaces

- `ConnectorCallSource` moves to registry.ts (which may not import call.ts: registry.test.ts checks it); call.ts and index.ts export it as before.
- `sources?: readonly ConnectorCallSource[]`. Absent means every caller, as today. `defineConnector` refuses an empty list, an unknown or repeated word, and a
  `test.operation` whose list lacks `test`.
- `callConnector` answers `invalid_input` for a caller not listed, in `prepare`: before secrets, refresh and request; no call record, as for an unknown operation today.
- `connections.types` leaves an operation out when its list lacks `workflow`. The staff list shows all of them.
- Every `import_*` operation in `main` (today seven, all in pipedrive.ts; look again) gets `sources: ['import']`. `current_user`, Pipedrive's connection test, stays open.
- **Six open branches add `import_*` operations without `sources`:** TIMPVA (types/airtable.ts), TIMPVD (monday.ts), TIMPVG (google.ts), TIMPVJ (jobber.ts), TIMPVM (microsoft.ts) and TIMPVN (notion.ts). P03 walks `connectorTypes()` on purpose, so it
  turns red where they meet this track: the one that merges second adds `sources: ['import']`. The report says so in a line `For TIMPVA, TIMPVD, TIMPVG, TIMPVJ, TIMPVM and TIMPVN:`, for the pull request, and in a line `For TADQ:` that `internal` and `sources` are two members for one purpose.
- The runner: `{ error }` inside a **200** is mapped already (TIMPV1). New is only the failed call: when `result.detail` is an object with its own member `error` that
  `isSourceCode` accepts, that code is used in place of `codeOfCall(result)`. **Except `bad_answer`, which counts as no detail:** `readAnswer`, the safe reader a vendor will build its `readError` on, gives it for every error body nobody can read, and a
  passing 502 with HTML would end the import instead of waiting. Any other detail is ignored and never logged or shown. `timedOut` stays as it is.
- **Found by TIMPVD (its F8, medium), closed by the same rule:** a first page too dear for the vendor's budget and refused with **HTTP 429** is `rate_limited` today, so the same page is waited for again and again and the source may never start. With a detail
  `{ error: 'too_large' }` the loop of the slice must take its existing way for `too_large`: half the size, the pace only. One more P06 test in `read-error.test.ts`, run red first (its words in the report under `Failed before:`): a slice whose first page is refused with 429 and that detail
  asks again with half the size and then reads its rows; the same 429 without a detail still waits as today.

**Fixtures** (`account-support.ts`, as built): `accountWorkspace({ features: ['intake.pipedrive'] })` with `types()`, and `staffConnectorTypes()`, for P04; `vendor.asked` proves for P01 that
nothing was sent. `account-today.json` leaves `import_*` out of `connections.types` and keeps them in the staff list: it stays green.

Each case is one or more tests whose title starts with its id and a colon, for example `H03: a name with a dot`. P06 and P07 go into `read-error.test.ts`, all others into `operation-sources.test.ts`. P07 also has a `readError` made with
`readAnswer` and a 502, a 429 and a 403 that carry HTML or nothing: `unavailable`, `rate_limited`, `not_allowed`.

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It took 47 minutes in S02 and S03: set the command's own time limit well above that, and wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS06.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS06.md`, seconds and test counts on the next line. The gate compares times: a file under `packages` changed
  after the run began means a new run.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** never a full run. With a change, the step's tests and the three `--only` phases; the full run of the acceptance step closes.
- Type check of the new tests (`pnpm typecheck` reads only `src`), from the repository root:
  ```
  printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/connectors/operation-sources.test.ts","../packages/server/test/intake/sources/read-error.test.ts"]}' > .tmp/timpvh-ts.json
  pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json
  ```
  A new test never imports `procedures/support.ts`, `inbox/support.ts`, `isolation/world.ts` or a `tools/*.mjs`: they fail this check. Use
  `account-support.ts` and `src/testing.ts`. A helper that is missing there goes into your own test file.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- P01 to P08 have passing tests; all earlier cases still pass
- all tests of the intake, of `connections`, of the workflow step and of data sources pass unchanged
- the type check above exits 0; no contract changed
- `- TIMPVHS06:` lines: the error detail and why `bad_answer` is none, the staff list, the open branches
- the three phases and one full verify

## Review

Opus at high, by an agent that did not see the work. It lists every caller of `callConnector`, the source each passes, and whether a tenant can choose it.

## Out of scope

`readError` functions of vendors (their own tracks); hiding operations anywhere else; new source words.
