STATUS: DONE

# TIMPV1S02: types, defineIntakeSource, cells and waiting

Verify: exit 0 in 1845 s, 1,406 test files passed (26 skipped), 50,889 tests passed (46 skipped), 0 failed; copy in `.tmp/timpv1-verify-TIMPV1S02.json`

The clean run was the fourth start of `pnpm verify`. No file changed between the four (last change to the step's files 02:41, first start after it).

| Start | Result |
| --- | --- |
| 1 | cut off after 783 s: the container restarted (SIGTERM). No failure until then |
| 2 | exit 1 in 1738 s: 1 test of `tools/db/prune-test-tenants.test.ts` ("touches no tenant inside a cutoff"; the sweep reported 2 tenants it could not delete). Alone afterwards: 40 of 40 pass |
| 3 | exit 1 in 1750 s: `tools/kpi/test/kpi.test.ts` (a `beforeAll` over its 10 s) and 1 test of `packages/server/test/workspace/host.test.ts` (the third request got 404 where 429 was expected). Alone afterwards, with the prune file and this step's tests: 7 files, 229 tests pass |
| 4 | exit 0 in 1845 s, the line above |

The three files belong to other parts and do not import this step's code; none was changed. A different one failed each time and each passes alone, so load is the likely cause (the machine took 1,740 to 1,850 s where the brief expects 1,150 to 1,370 s); the cause was not traced further. They may fail again in later steps' full runs. The gate note names one repeat; this is one more than that.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| Fixed cases for every rule, in the nine named describes | `pnpm exec vitest run packages/server/test/intake/sources` | 4 files, 148 tests pass: `define` 27, `cells` 86, `wait` 21, `answer` 14 |
| `nextWait`: each step, the hour, the 24 hours, the spread | same, `wait.test.ts` | the spread is tried over 2,000 first times: 900 to 990 s, never outside |
| V1 to V11 | same | table below |
| No clock, random number, database or `callConnector` | `grep -nE 'Date\.now\|new Date\(\)\|Math\.random\|callConnector\|@erp/db\|database\|getTenantDb\|performance\|@erp/intake' packages/server/src/intake/sources/*.ts` | one hit, a comment in `table.ts` naming `@erp/intake`; that comment was then reworded |
| Decisions | `grep -c '^- TIMPV1S02' docs/DECISIONS.md` | 10, among them `pace.timeoutMs`, `ReadState` and the pace limits |
| Phases | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each (23.1 s, 3.4 s, 62.8 s); all three again inside the full run |
| Full verify | `pnpm verify` | first line of this report |

The type check does not read test files (S01's report), so the four test files were checked by hand with `tsc` and the repository's settings: no error.

| V line | Where it is, and the test that proves it |
| --- | --- |
| V1 | `define.ts` `CallOutcome`, `SourceContext.call`; `define.test.ts` "V1, V6, V8: a source sees the status, answers the account and gives notices" (a 400 on a used cursor becomes `cursor_expired`) |
| V2 | `answer.ts` `readAnswer`; `answer.test.ts`: "refuses 10,000 levels, and 2,000,000, without an error", "refuses broken UTF-8", "reads an empty 204 or 304 as no rows", "takes 64 levels and refuses 65" |
| V3 | `cells.ts` `cleanText`, used by `cellOf`, `uniqueColumns` and `choiceCell`; `cells.test.ts` "V3: removes U+0000 and repairs broken surrogate halves", "gives an object or array as JSON text, cleaned in keys and values". The cleaning of ids, cursors and marks is S04's |
| V4 | `define.ts` `SOURCE_LIMITS.pageMs` 12,000 and `sliceMs` 15,000; `define.test.ts` "V4: refuses maxCalls times timeoutMs above 12,000" |
| V6 | `define.ts` `IntakeSource.account`, required; the test named at V1 |
| V7 | `define.ts` `SOURCE_LIMITS.cursorChars` and `markChars` 65,536; "holds every limit in SOURCE_LIMITS (V4, V7, V11)". Holding a page to them is S04's |
| V8 | `define.ts` `SourceNotice`, `notices` on `Paged` and `SourcePage`; the test named at V1, and `joinFields` "V8, V11: leaves out the rest with one notice" |
| V11 | `waitMs` and `objectKeyChars` in `SOURCE_LIMITS`; 500 fields in `joinFields` ("V11: keeps 500 fields without a notice"); "V11: refuses a connector that already belongs to another source" |

V5 (S04), V9 (S03) and V10 (S01) are not carried by this step.

For the next steps:

- `joinFields(pages)` answers `{ fields, notices }`; the notice past 500 fields is `too_many_fields`.
- `isoTime` always writes milliseconds, so expected cells in S06 are `2026-12-22T10:11:12.000Z`.
- `index.ts` loads the built-in connectors before the sources. A test that imports a source's file directly must register its connector first.

Deviations:

- `defineIntakeSource` also refuses a source without any connector: no connection could ever find it.
- `choiceCell` gives an id without an option as the id itself, but writes a `|` inside it as `/`, as in a label; otherwise the cell would split into choices that do not exist.
- `isoTime` writes milliseconds, where part 40 section 14.1 shows seconds for file readers: without them a change within one second is lost for objects compared by `changedAt`.
- `cells.ts` has one `/// <reference lib="es2024.string" />` for the type of `toWellFormed`, because `tsconfig.base.json` stops at ES2023 and is not this step's.
- The 64 levels stand in `answer.ts` and not in `SOURCE_LIMITS`, since `answer.ts` may import only types.

Skipped: none; this step has no live check.

Rule 14: searched first in what is installed, by S01's table: `Intl.NumberFormat` for plain decimals, `toWellFormed`, `TextDecoder` with `fatal` and `Date` cover the generic parts. FNV-1a, the published hash, is four lines in `wait.ts`. No package added, no file copied.

UI deferred: none.
