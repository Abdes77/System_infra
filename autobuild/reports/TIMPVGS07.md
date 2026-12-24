STATUS: BLOCKED

Reason: `packages/server/src/connectors/call.ts` and `packages/server/test/connectors/call.test.ts`, both changed by this
step, are on its protect list. By the chain session's ruling the change is allowed and the orchestrator changes the plan.
Second: the one full run ended with exit 1 (two timing tests, below), so there is no green run and no
`.tmp/google-verify-TIMPVGS07.json`.

## Built

- `packages/server/src/intake/sources/google_sheets.ts`, its line in `sources/index.ts`, its line in `registry.test.ts`.
- `packages/server/test/intake/sources/google-sheets.test.ts` (83 tests: the 40 of the kit and 43 others).
- Fake changes: `fakes/google-sheets.ts` `edit` writes a `rowNumber` that is gone as `startRow: null`; proved by the kit case
  `[row-without-id]`.
- Connector changes (`connectors/types/google.ts`): none. No change in `google-sheets-cells.ts`.
- `connectors/call.ts` (outside the step's paths): see "The change of call.ts".
- `- TIMPVGS07:` lines at the end of `docs/DECISIONS.md`.

## Done when

1. `sourceCases(googleSheets, googleSheetsFake)`: all 38 + 2 cases passed in the full run
   (`google-sheets.test.ts` passed, 83 of 83). `.tmp/intake-sources/google_sheets.json`:
   - KIMP20: rows 3321, missing 0, repeated 0 (pages 12, stops 12).
   - KIMP21: requests 828, badRequests 0, badBuilds 0.
   - KIMP22: planted 2, found 0.
2. Own describes `objects`, `header search`, `changed meanwhile`, `too large`, `end of a tab`, `wide`, `hostile cursor`,
   `empty answers` (and `registered`): passed, alone and in the full run.
3. The label of the parameter is asserted against `packages/i18n/locales/en.json` (`registered`).
4. Three phases: `verify --only typecheck` 0, `--only lint` 0, `--only check` 0 before the full run; typecheck, lint and check
   were ok again inside it.
5. Full `pnpm verify`: **exit 1 after 3743 s**. Test files 2 failed, 2191 passed, 34 skipped; tests 2 failed, 89429 passed,
   63 skipped. `google-connectors.test.ts` (TIMPVGS05a) passed, 55 of 55. `google-sheets-cells.test.ts` (TIMPVGS06) did NOT:
   182 of 183.

Type check of the changed test files (`tsc -p .tmp/google-ts-TIMPVGS07.json`): 0 for `google-sheets.test.ts`,
`registry.test.ts` and the fake. With `call.test.ts` added it fails at line 140 (TS2322: the return type of the `readError` of
the test connector `calltest_bytes`). That line is not part of this step's edit, which only adds one test further down. The
gate's command would still report it if it lists that file.

## The red tests

- `packages/server/test/intake/sources/google-sheets-cells.test.ts` > currency > never throws and is quick on long text:
  `expected 92.3 to be less than 50` (ms, line 478). **A file of this track** (TIMPVGS06), which this run must hold passed.
  A wall-clock bound under the load of the full run; this step changed neither the test nor `google-sheets-cells.ts`.
- `packages/server/test/inbox/ai/kpi.test.ts` > KINB9 (p95 at most 8 s): outside the track, red after 29 s of running.

Each run alone three times after the full run: cells 183 of 183 each time; kpi 1 of 1 each time (38 to 40 s). No second full
run was started.

## Before the full run:
 11:30:51 up 45 min,  0 user,  load average: 1.77, 2.75, 2.92
               total        used        free      shared  buff/cache   available
Mem:           16087         702       13938         158        1915       15384
Swap:              0           0           0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda        252G   12G   58G  17% /
databases: 12
tenants in erp_test: 173
other processes using CPU:
  PID STAT %CPU COMMAND
10788 Sl    0.4 claude
    1 SLl   0.4 process_api
10882 Ss    0.3 postgres
   15 I     0.1 rcu_preempt
10883 Ss    0.0 postgres

## The change of call.ts

Why: the output path of `callConnector` cleaned each text of what an operation read with a search built anew each time. A page
of this source has tens of thousands of texts, and the kit's cases ran past their 5 s. It now uses `cleanData`, the existing
function that searches all texts at once, which `body.read` and `readError` already used. `cleanData` got an option
`numbers` (default off).

Callers of `cleanData` (all in `call.ts`; no other file names `cleanData` or `cleanJson`):

| Caller | `numbers` | Numbers |
|---|---|---|
| `errorDetail` (`readError`) | `true` | one that holds a cleaned value becomes null, as before |
| `body.read` path | `true` | the same, as before |
| output path (`op.read`), new caller | off | stay as they are, as with `cleanJson` before |

`cleanJson` is now called by `cleanData` only (besides its own recursion), twice: to collect the texts and to rebuild. Its
`number` argument is passed only when `numbers` is on; otherwise its default, identity, applies. `cleanResponse` and
`cleanCall` clean single strings and are unchanged.

Difference on the output path: `cleanData` throws `the cleaned texts do not fit` if the split does not give as many texts as
went in; the mark is eight random private-use characters. The new test in `call.test.ts` shows that a number holding a
cleaned value stays.

My measurement: a Node inspector CPU profile inside a throwaway vitest test (deleted), around `drive` of the fake's `Kunder`
object. Before: about 1 s per page of 769 rows (1.1 to 1.2 MB answer), about 4.8 s for the drive, of which about 3.5 s in
the function of `egress/src/replace.ts`. After: 1.1 s for the drive. Under an instrumented run, not a benchmark.

## Deviations

- `call.ts` and `call.test.ts`, as above.
- The search cursor holds an extra number `s` (filled rows passed) besides `v, a, k, o`, so that `rows_above_header` is right
  when small sizes spread the search over pages. It is no customer text.
- `google-sheets.test.ts` sets `vi.setConfig({ testTimeout: 60_000 })` for its own file, as other heavy test files do: a kit
  case takes up to about 5 s alone. No limit of another file is changed.
- Choices where the brief was silent are in `docs/DECISIONS.md` (`- TIMPVGS07:`): counting of the 20 links, 403 and 404 of
  `import_heads`, blank rows, a tab with fewer columns than the cursor asks.
- No package or file was searched for or copied: the step is the platform's own source code on the existing connector.

## Skipped

- No live check against Google: no app or account exists, as noted at the head of the connector. The brief asks for none.

## For UI_DEFERRED.md

- TIMPVG, TIMPVGS07: a screen where a person pastes 1 to 20 links of Google Sheets (parameter `spreadsheets`), sees the tabs
  found and, per link or tab, the notices (`link_<n>`, `sheet_not_found`, `tab_without_header` and so on). There is no API
  procedure for it yet; it would ask the source through `askSource` (`objects`, `fields`).
