STATUS: BLOCKED

TIMPVGS08 is built and its tests pass. The one full `pnpm verify` was red in one timing test outside the track, so there is no green full run and no `Verify:` line. No second full run was started (gate note).

## Built

- `packages/server/src/intake/sources/google_contacts.ts` (new): the source `google_contacts` (`contacts`, `contact_groups`), with cursor, mark, ids, columns and notices as in the brief.
- `packages/server/src/intake/sources/index.ts`: its import line. `packages/server/test/intake/sources/registry.test.ts`: its one key.
- `packages/server/test/intake/sources/google-contacts.test.ts` (new, 69 tests): `sourceCases` and the describes `registered`, `columns`, `main entry`, `birthdays`, `groups`, `changes`, `sizes`, `columns stay`, `hostile answers`.
- `docs/DECISIONS.md`: four `- TIMPVGS08:` lines.
- `Connector changes:` none. `Fake changes:` none.

## Done when

1. `sourceCases(googleContacts, googleContactsFake)` with all 38 `SOURCE_CASES` and 2 `EXTRA_CASES`, `fixedFields` on both objects: `pnpm exec vitest run packages/server/test/intake/sources/google-contacts.test.ts` gave `Tests 69 passed (69)`. In the full run the file was also 69/69.
2. `.tmp/intake-sources/google_contacts.json`, as written by the full run:
   - KIMP20: `"rows": 1625, "missing": 0, "repeated": 0, "pages": 10, "stops": 10`
   - KIMP21: `"requests": 382, "badRequests": 0, "badBuilds": 0`
   - KIMP22: `"planted": 2, "found": 0`
3. The named own describes are all in the file and pass (same run as 1).
4. Three phases, run before the full run: typecheck and lint two at once, exit 0; `node tools/verify.mjs --only check` gave `verify: pnpm check ok in 80.2 s`. The separate type check of the new test file (`tsc -p .tmp/google-ts-TIMPVGS08.json`) exits 0.
5. The full run: **not green** (below).

`pnpm exec vitest run packages/server/test/intake/sources/ packages/server/test/connectors/call.test.ts`: 20 files, 1321 tests passed.

## State right before the full run (24 December 2026, UTC)

- `uptime`: `13:48:45 up 3:03, 0 user, load average: 2.68, 3.29, 2.64` (the step's own test file had just ended); two seconds later `2.46, 3.23, 2.63`.
- `free -m`: total 16087, used 763, free 14584, buff/cache 1215, available 15323, swap 0.
- `df -h /`: 252G, 12G used, 58G available, 18%.
- Databases: 14 (`select count(*) from pg_database`). Tenants in `erp_test` (`platform.tenants`): 954.
- Nothing else ran: no vitest, turbo, tsc, pnpm, playwright or node process.

## The full run

`pnpm verify`, once, in the background, to its end: **exit 1** after 3640 s.

- Typecheck, lint and check: ok.
- `pnpm test`: `Test Files 1 failed | 2193 passed | 34 skipped (2228)`, `Tests 1 failed | 89510 passed | 63 skipped (89574)`.
- The one failure, outside the track: `packages/server/test/inbox/ai/kpi.test.ts`, `KINB9 (20 conversations)`: `KINB9 over its target: expected 8276.722464999999 to be less than or equal to 8000` (p95 of a time measurement, 8.28 s against 8 s).
- The files the gate note names, from `.tmp/verify/vitest.json` of this run: `google-connectors.test.ts` 55/55, `google-sheets-cells.test.ts` 183/183, `google-sheets.test.ts` 90/90, `connectors/call.test.ts` 35/35. Also `google-contacts.test.ts` 69/69 and `registry.test.ts` 1/1.
- The red file alone, three times (`pnpm exec vitest run packages/server/test/inbox/ai/kpi.test.ts`): exit 0 each time, `Tests 1 passed (1)`. Load averages at the start of the three: 1.70, 1.35, 1.39.
- `.tmp/google-verify-TIMPVGS08.json` was not written, since the run was not green. No limit was raised and no other test changed.

What is missing for DONE: one full `pnpm verify` with exit 0. No change to this step's code is needed for it, as far as this run shows.

## What I tried against the code (in the step's tests, kept)

- Hostile ids of an entry (missing, null, empty, U+0000, a number); resource names of deleted people above 2^53, non-numeric and 100,000 digits long.
- Marks and cursors of other forms, too long, with spaces or a `{{secret:...}}` text: `cursor_expired` with no request.
- Next and sync tokens that are addresses (sent only as parameter values, to the fixed host), and tokens with dots, quotes and address signs.
- Empty 204 and 304 on first and later pages; members of the wrong shape; 1,001 rows.
- A 400, 410 and 429 with and without a token; 403, 404 and 204 on the account.

## Deviations

- A source of a person without a `type` is treated as `SOURCE_TYPE_UNSPECIFIED` (decisions line).
- A date in `events` that is not real (30 February) is left out of that entry; an event has no text column (decisions line).
- A member of the wrong shape in an answer is `bad_answer` rather than read as empty (decisions line).
- `autobuild/state.json` showed as modified before this step started; I did not touch it.
- Code search (rule 14): none. The step is our own source contract over our own connector.

## Skipped

No live check belongs to this step; nothing was checked against Google (the live check is Q40.252, a later step).
