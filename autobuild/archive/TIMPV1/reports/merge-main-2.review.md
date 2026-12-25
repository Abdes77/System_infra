# TIMPV1, second merge of main (b97228fc into eaeda2c0): review

Independent review on 23 December 2026 of merge commit af23f38b9, by an agent that did not see the work.
Verdict: the merge is sound. No code or test had to change; three lines of documents were corrected.

## Findings and changes

1. **Low, fixed.** `docs/ARCHITECTURE.md`, "Reading from a connected platform", said that `'import'` is the track's
   one change of `connectors/call.ts`. Main has the word itself, and scheduled imports use it too. The sentence now
   says so and that the track changes nothing in that file.
2. **Low, fixed.** `docs/THREAT_MODEL.md`, "The workflow gap", did not speak of the two callers main added, data
   sources and scheduled imports. They refuse an operation without `ConnectorOperation.rows`
   (`datasources/rows.ts`), and no `import_*` operation has it. One sentence says so.
3. **Low, fixed.** `docs/DECISIONS.md`: a stray empty line this track had put into main's lines (before
   "T20E merge of main (2)") is gone. The track now only adds its own section there.

## What was checked

**1. `call.ts` and the runner**
- `call.ts` is byte for byte main's (`git diff --exit-code b97228fc HEAD -- packages/server/src/connectors/call.ts`).
- The source value is used in two places only, the call record and the audit detail: `'import'` allows nothing that
  `'workflow'` or `'test'` do not.
- The runner passes no `body`, and no Pipedrive operation has `raw` or `readError`, so the result has the old form:
  `detail`, `data`, `contentType` and the code `response_unreadable` cannot occur. An unknown code would be
  `unavailable` when transient, else `refused`. The refresh codes and the gate's codes are unchanged.
- The new database errors (`TENANT_MOVING`, `TENANT_MOVED`, `UNKNOWN_DATABASE`, `DATABASE_IDENTITY`,
  `TENANT_NOT_HOSTED`, `DATABASE_MISMATCH`) all have a text `code`, so the runner takes them as `unavailable` and
  waits. Read, not run.
- `defineConnector`'s new rules (`readError` a function, `raw` only `true`) hold for Pipedrive, which has neither.
- `connector_calls_source_check` holds `'import'` in both files that make it again (3612, 3723). Only
  `recentTestCount` counts calls, and only those of source `test`; retention deletes by age whatever the source; the
  tenant's list of calls takes the source as text. No daily budget counts these rows.

**2. Lists both sides changed**
- `connectors/types/index.ts`, `features.ts`, `contract.test.ts`, `testing.ts`, `billing/support.ts` and both
  catalogs: main's entries all kept, the track's added after them. By key: 2,515 texts of main unchanged plus the 18
  of Pipedrive, in both languages.
- `registry.test.ts` keeps every assertion of main. `KEYS_WITH_OAUTH` is empty, so "no oauth" still holds for every
  built-in connector, and the new case fails when that list and the registry differ.
- `intake.pipedrive` is left out of both test plans and named by no migration or plan; it starts off.
- `contract.test.ts` is not a frozen file (not under `test/contract/`). The track changes no frozen file.

**3. Network rule.** Against main the track changes nothing in `packages/api-contract/src`, in the procedures, the
routes, the sign-in code or the jobs, and nothing it adds makes or reads a session. `harden.test.ts` passes.

**4. `connectors.tsx`.** Main's two `whitespace-normal` cells and the track's repair (containment, name and tab stop
of the table, least width of the operations) are together. Its unit tests pass; the browser suite was not run here.

**5. Documents.** Compared line by line with both parents and the merge base for the eight files named, and for
`HOWTO.md`, `KPI_LOG.md`, `RUNBOOK.md` and `ACCOUNTS.md`: no line of either side is lost, no section is doubled, no
conflict mark is left. The older line "TIMPV1S10a (S4)" of `docs/DECISIONS.md` stays as history; the last line of the
track's section replaces it.

## Commands

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/connectors` | exit 0: 14 files, 263 tests |
| `pnpm test packages/server/test/intake` | exit 0: 10 files, 713 tests |
| `pnpm test packages/server/test/network` | exit 0: 5 files, 161 tests |
| `pnpm test packages/api-contract` | exit 0: 8 files, 107 tests |
| `pnpm test packages/config` | exit 0: 53 files, 1,488 tests |
| `pnpm test apps/admin/src/routes/connectors.test.tsx` | exit 0: 3 tests |
| `node tools/verify.mjs --only typecheck` | exit 0, answered from the turbo cache of the same sources |
| `node tools/verify.mjs --only lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0, 88.7 s |
| `node tools/checks/frozen.mjs --reviewed` | exit 0: 53 frozen files |

The five suites ran before the three document edits; typecheck, lint, check and frozen ran after them. Not run, left to
the orchestrator: the full `pnpm verify` and `pnpm test:e2e`.

## Open

- As the brief says, left alone: TIMPV1-F2 (still true: main cleans `data` and `detail` of the secrets a request
  carried, not `output`), the pipelines cursor, the pace of lists other than rows, an empty 204 or 304 in a cursor
  list, the limit of empty pages.
- For TIMPVW, not a defect today: while a move holds a tenant read-only, the vendor is asked and then the call record
  is refused, so that page is lost and asked for again after the runner's wait.
- For the first source that signs in and also gives rows to data sources: `connectionPin` (`connectors/store.ts`)
  does not change when somebody signs in to another account; main's comment there says so.
