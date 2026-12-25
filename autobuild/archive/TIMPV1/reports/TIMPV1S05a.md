STATUS: DONE

# TIMPV1S05a: The Pipedrive fake and connector

The connector `pipedrive` reads lists with a pasted token and has no operation that writes. Everything is proven against the fake; no live call was made. The feature `intake.pipedrive` is off.

Verify: exit 0 in 2178 s. 1,435 test files: 1,409 passed, 0 failed, 26 skipped. 51,284 tests: 51,238 passed, 0 failed, 46 skipped.

One full run, last, with `taskset -c 0-2 pnpm verify`, nothing else running, on an `erp_test` dropped and rebuilt just before (`pnpm db:setup`, `pnpm db:migrate --target test`, `--target split`). No file changed after it except this report. The copy is `.tmp/timpv1-verify-TIMPV1S05a.json`. `import-start.test.ts` passed too (9 of 9). None of the skipped files belongs to this step.

## What was taken over, what is new

The patch of TIMPV1S05 was applied without changes to its code or tests. New in this step are the three changes that blocked it, and one decision line:

| File | Change |
| --- | --- |
| `packages/api-contract/test/contract.test.ts` | `'intake.pipedrive',` in the list, and named in the test's title (2 lines added, 1 removed) |
| `packages/server/test/billing/support.ts` | the test plan leaves out `intake.*`; named in the comment |
| `packages/server/src/testing.ts` | the same for the plans of `seedTenant` |

## Done when

| Item | Command | Result |
| --- | --- | --- |
| A describe per operation through the real gate, `refuses`, `secrets`, `no request but GET` | the plan's vitest check on `pipedrive-connector.test.ts` and `registry.test.ts` | exit 0; 99 and 9 tests passed, none skipped. `import_page` 10, `import_page_v1` 7, `import_fields` 9, `import_pipelines` 2, `import_users` 1, `import_files` 1, `import_account and current_user (V6)` 2, `refuses` 3, `secrets` 3, `no request but GET` 3 |
| V2, V6, V10, V11 | same run | table below |
| `registry.test.ts` with the one added line; the feature is off | the plan's checks on `features.ts`, `types/index.ts` and `KEYS` | exit 0; test "its feature is off: known, granted to nobody, and without it nothing is called" |
| The three key lists | the plan's check on the three files; `contract.test.ts` 17 of 17 and `tools/seed/platform.test.ts` 8 of 8 in the full run | exit 0; the two files that failed in TIMPV1S05 pass |
| Texts in both catalogs | `pnpm i18n:test-language` | `ar-XB.json` unchanged by a new generation; both have `connectors.pipedrive` |
| `Not confirmed` list; no writing method in the file | the plan's grep | exit 0 |
| `call.ts`, `registry.ts`, `cases.ts` untouched | the plan's git checks | exit 0 |
| Types of the test files | `pnpm exec tsc --noEmit -p .tmp/kit-ts.json` | exit 0 |
| Decisions | `docs/DECISIONS.md` | one `- TIMPV1S05a:` line; the nine `- TIMPV1S05:` lines still hold for the connector and the fake |
| Phases | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| Full `pnpm verify` | see above | exit 0 |

| V line | Where it is, and the test that proves it |
| --- | --- |
| V2 | `types/pipedrive.ts`: every `read` goes through `readAnswer` (`reading`, `readingRows`). Describe "answers that cannot be read (V2)": broken answers for each operation; an empty 204 or 304 is no rows; a list that does not say whether it ends is `bad_answer` |
| V6 | `accountOf`, used by `import_account` and `current_user`: `company_id` and `company_name`. Describe "import_account and current_user (V6)" |
| V10 | `registry.test.ts`: the one line `'pipedrive',` in `KEYS`; 9 of 9 pass |
| V11 | `waitOf`. Describe "rate headers (V11)": rows and wait together for every operation, at most a day, no wait for a missing or odd header |
| V9 (the fake's part) | 1,120 persons: "reads 1,120 persons in three pages of the vendor's size, each once". `LISTS_BY_START`, `offsetLists`, `deleteRow`: "a row deleted between two pages moves the rest", for all four lists |

TIMPV1S05 also reports seven faults put into the connector one at a time, each caught by the tests. I did not repeat that; the connector and its tests are the same.

Kit changes: `recordsOf` and `textOf` of `kit.ts` are exported, for the describe `secrets`. Nothing else.

Deviations:

- `import_account` is added with the code of `current_user`, as the brief says; the spec's list (Q40.206) does not have it.
- `x-ratelimit-reset` is read as seconds, as the brief asks. S01 had decided never to read it, because the vendor does not state the unit. If it is milliseconds, a wait is longer than needed, at most a day.
- "Stop at half of the daily budget" is not built, because no header shows that budget. There is a decision line; S10 names it.
- `import_fields` also reads `/noteFields`, which S01 does not list. It was seen in the npm package only.
- An input that a list has no use for is refused, not ignored.
- `import_fields` and `import_pipelines` have no `limit` input; they always ask for 500.
- The fake is not a whole `SourceFake`: `pipedriveVendor` leaves out `objects`, `pipelines`, `users`, `files` and `notices`, which S06 decides.
- The patch also changed one row of `autobuild/FABLE_OWED.md` (step name `TIMPV1S05 (review)` to `TIMPV1S05a (review)`). Rule 11 keeps that file from me, so I left the change out; it is the orchestrator's to make.

For S06:

- The names of the lists are `archived_deals`, `archived_leads` and `deal_products`; ids go in as text. `next` is missing at the end; it is a text for version 2 and a number for version 1.
- `updated_since` must be sent again with each cursor; the fake finds a source that forgets it.
- The fake has one organization with `is_deleted: true`. That the vendor lists such rows is not confirmed.

Skipped: no live call, as the brief says. Its test (S09) and its `docs/HUMAN_TODO.md` entry belong to later steps, and that file is protected here.

Rule 14: nothing new was searched. TIMPV1S05 read the types of the vendor's npm package `pipedrive` 43.0.2 (MIT) outside the repository; it brings its own HTTP client, so it cannot go through the gate. Nothing was copied or installed.

UI deferred: none.
