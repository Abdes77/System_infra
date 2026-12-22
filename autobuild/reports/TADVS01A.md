STATUS: DONE

# TADVS01A: cases first (event workflows, starts, who may read the report)

- **`cases.test.ts` passes** (the three files parse, ids are unique, each topic of section 4 occurs in both lists, each `caller` and
  `expect` occurs, each expected `input` holds only names of its topic): 17 tests passed. The lists hold 61 event workflows,
  73 starts and 69 report readers.
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach/cases.test.ts`: `tadv-checks tests: ok`
- `node autobuild/steps/tadv-checks.mjs free`: `tadv-checks free: ok`
- `node autobuild/steps/tadv-checks.mjs scope`: `tadv-checks scope: ok`
- `node tools/verify.mjs --only typecheck`: `verify: ok in 46.6 s`; `--only lint`: `verify: ok in 4.1 s`; `--only check`:
  `verify: ok in 78.5 s`
- `pnpm typecheck` does not read test folders, so `tsc` was also run on the two TypeScript files alone: no error.
- `node autobuild/steps/tadv-checks.mjs save TADVS01A`:

Verify: exit 0 in 1371 s (1551 test files, 59276 tests)

Of these tests 59,228 passed and 48 were skipped (26 files); none of the skipped ones is of this step.

Rule 14: nothing generic to search for (cases of our own rules); the reader uses the installed `zod`.

Deviations:
- The stage `active` of the brief is `ok` in the code (`BillingStageName`), and the cases use the code's names, with `past_due`.
- Members added to the settled forms, because a case could not say what it is about without them. `starts.json`:
  `workflows[].changedTo?` (`{ topic, where?, enabled }`, published between the match and the start) and `marks?` (texts of the
  payload that must be found nowhere). `report-readers.json`: `figures` (separates `report` from `empty`) and `role?`
  (`lost_grant`, `gained_grant`, `gone`: what happened to the role a second ago).
- Settled where the texts leave room, each with a line in `docs/DECISIONS.md`: a repeated value is reported at its list; six names
  give one issue, `trigger.where` `too_large`; without a known topic only `trigger.topic` is reported; a missing or non-text member
  is absent from `input`, an empty text stays; `where` is compared with the cut text; a published but disabled workflow writes
  nothing; a member of another tenant is always `unauthenticated`.
- The cases were typed, expectation by expectation, into a scratch script that only wrote the JSON and the long texts; the script
  is not part of the repository.

Provides: `packages/server/test/advertising/reach/cases.ts`
- `EVENT_WORKFLOW_CASES: EventWorkflowCase[]`, `START_CASES: StartCase[]`, `REPORT_READER_CASES: ReportReaderCase[]` and these types
- `checkEventWorkflows(raw: unknown)`, `checkStarts(raw: unknown)`, `checkReportReaders(raw: unknown)`: the list, or throws
- `EVENT_INPUTS: Record<topic, Record<name, member>>`: the table of section 4, to compare `WORKFLOW_EVENTS` with
- `CASE_ROLE_ID`: the role `runAs` names; the runner makes it
- For TADVS03: `issues` is sorted as `treeIssues` sorts. `stackCodes` is there exactly when `issues` is empty, and supposes that
  the role exists and the body has a first step. A `z.record` of the installed zod drops an own `__proto__` without an issue
  (cases `name-proto`, `name-proto-beside-right`), so the raw value must be looked at.
- For TADVS05A: the order inside `started` and `skipped` means nothing; both are the sum of all deliveries. `writesNothing` is there
  exactly when both are empty. The payloads of `payload-list` and `payload-text` are no objects.
- For TADVS07: `access` and `grant` say nothing for a caller who is refused earlier; `features` holds the advertising keys only.

Size: 0 + 349 lines of test code (162 `cases.ts`, 187 `cases.test.ts`) and 3,014 lines of formatted JSON.

Skipped: none; no live check belongs to this step.
