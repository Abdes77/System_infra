STATUS: BLOCKED

The step's code and tests are complete and pass. The one item that does not hold is the full `pnpm verify`: no run ended with exit 0.
Every finished run failed only in tests outside this step, by time-outs (the first by a lock timeout). There is no
`.tmp/google-verify-TIMPVGS06.json`.

## Built

- `packages/server/src/intake/sources/google-sheets-cells.ts`: `readLink`, `headerOf`, `headerText`, `sheetFields`, `sheetCell`, `currencyOf`.
- `packages/server/test/intake/sources/google-sheets-cells.test.ts`: 170 tests.
- `docs/DECISIONS.md`: four `TIMPVGS06:` lines.

## Done when

1. Table tests in `links`, `header`, `fields`, `cells`, `dates and zones`, `shown form`, `currency`, with the brief's extra cases:
   `pnpm exec vitest run packages/server/test/intake/sources/google-sheets-cells.test.ts` gave `Test Files 1 passed (1)`, `Tests 170 passed (170)`.
   The file also passed inside each of the last three full runs. It has no fast-check assertion.
2. Each regular expression under 50 ms on 100,000 characters: the timing tests in `links`, `fields`, `shown form`, `currency`, in the same run.
3. Type check of the test file (`pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS06.json`): exit 0.
   The three phases: typecheck with lint exit 0; `node tools/verify.mjs --only check` exit 0 (`check ok: layout, ... selftest`).
4. The full run: NOT met. The runs, in order:

| Run | Command | Result | Red |
| --- | --- | --- | --- |
| 1 | `pnpm verify` | exit 1, 1812 s | `server/test/isolation/definer-temp-types.test.ts` (55P03 lock timeout); 73310 tests passed, 1 failed |
| 2 | `taskset -c 0-2 pnpm verify`, after `prune-test-tenants --all` | cut off by a usage limit and a restart | no result |
| 3 | `pnpm verify` | exit 1, 2676 s | `tools/kpi/test/kpi.test.ts` (hook, 10 s), `permissions/test/matrix/delegation.test.ts` (5 s), `server/test/request-path/request-path.test.ts` (5 s); 73305 passed, 2 failed |
| 4 | `taskset -c 0-2 pnpm verify`, after prune | exit 1, 3235 s | `ads-wire-tiktok/test/harden/answers.test.ts` "createAdGroup ..." (5 s), `db/test/migrate/invalid-index.test.ts` "written with names in capitals" (5 s); 73309 passed, 2 failed |
| 5 | `taskset -c 0-2 pnpm verify` | exit 1, 3678 s | `tools/kpi/test/kpi.test.ts` (hook, 10 s), `ads-wire-tiktok/test/harden/answers.test.ts` "createAdGroup ..." (5 s); 73306 passed, 1 failed |

Red files run alone:

- After run 3, the three files together: exit 1. `delegation.test.ts` passed; `kpi.test.ts` (hook time-out) and `request-path.test.ts` (5 s) failed again.
- Those two again after `prune-test-tenants --all`: exit 0, 47 tests passed.
- The two files of run 4: exit 0, 256 tests passed.
- `definer-temp-types.test.ts` of run 1 was not run alone; it was not red in any later run.
- The red files of run 5 were not run again after it; both had passed alone as above.

No limit and no test outside the step was changed.

## For the next one

Only the proof is missing: a full run with exit 0, then `cp .tmp/verify/vitest.json .tmp/google-verify-TIMPVGS06.json` and the line
`Verify: exit 0 in <s> s` here. The run time grew from 1812 s to 3678 s on this machine, so a slow machine is the likely cause of the
time-outs; that is an inference, not something measured.

## Choices and existing code

- Choices the brief leaves open are in `docs/DECISIONS.md`: error cells do not type a column; one long text makes a text column `longText`
  (the brief's "if all agree" can be read more strictly); the shown form is kept only for untyped and number formats, and 24:00:00 is
  written 23:59:59; `kr.` counts as `kr`.
- Reused: `cellOf`, `cleanText`, `isoTime`, `columnLetters`, `zonedInstant` and `isValidTimeZone` of `@erp/scheduling`, and
  `Intl.supportedValuesOf('currency')`. No new dependency, nothing copied. The npm registry was not searched in this step; TIMPVGS01's line
  in `docs/DECISIONS.md` covers A1 ranges and serial dates.

Deviations: none beyond the choices above.

Skipped: none (the step has no live check).
