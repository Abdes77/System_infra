STATUS: DONE

Second attempt, in two rounds. Round 1: the code of the first attempt was read against the brief as a critic; one fault was repaired, with a test. Round 2: the gate failed only on the literal text `sourceCases(googleContacts, googleContactsFake)`, so the test file now uses these two names for the source and the fake throughout; no behaviour changed.
No full `pnpm verify` was run in this attempt (gate note, order 159): the run of TIMPVGS09 covers it. The one full run of the first attempt was red outside the track (below).

## Built

- `packages/server/src/intake/sources/google_contacts.ts` (new): the source `google_contacts` (`contacts`, `contact_groups`), with cursor, mark, ids, columns and notices as in the brief.
- `packages/server/src/intake/sources/index.ts`: its import line. `packages/server/test/intake/sources/registry.test.ts`: its one key.
- `packages/server/test/intake/sources/google-contacts.test.ts` (new): 71 tests.
- `docs/DECISIONS.md`: four `- TIMPVGS08:` lines (first attempt, already committed; no new one).
- `Connector changes:` none. `Fake changes:` none.

## Changed in this attempt

1. **Repair, main entry of `names`.** "The first with a value" looked at `displayName`, `givenName`, `familyName` and `unstructuredName` only. So a person whose name entry (without a `primary` flag) held only a middle name, prefix or suffix lost it from the columns, and an entry with `unstructuredName` only, which fills no column, was preferred to a later one with a real name. Now the six name columns count, from one list (`NAME_PARTS`). Test: `main entry`, "of the names is the first that fills a column, whichever column it is". With the old rule put back it fails (`1 failed | 3 passed`).
2. **Test added** in `sizes`: the runner itself lowers the size after page 2, and the read ends as `cursor_expired` (the known limit). Before, only a single page asked with a smaller size was tested.
3. The comment on the hexadecimal id of `people/c<digits>` now says that it is from memory and not confirmed, as the brief does.
4. Round 2: in the test file the local `source` is now `googleContacts` (still what `getIntakeSource('google_contacts')` gives, so the registration stays proven), and `googleContactsFake` is imported under its own name.

## Done when

1. `sourceCases(googleContacts, googleContactsFake)` (line 29 of the test file) with 38 `SOURCE_CASES` and 2 `EXTRA_CASES`, `fixedFields` on both objects: `pnpm exec vitest run packages/server/test/intake/sources/google-contacts.test.ts packages/server/test/intake/sources/registry.test.ts`, on the final file: exit 0, `Test Files 2 passed (2)`, `Tests 72 passed (72)` (71 and 1). 40 of them are `source cases: google_contacts`.
2. `.tmp/intake-sources/google_contacts.json`, written by that run:
   - KIMP20: `"rows": 1625, "missing": 0, "repeated": 0, "pages": 10, "stops": 10`
   - KIMP21: `"requests": 383, "badRequests": 0, "badBuilds": 0` (382 in the runs before; I did not look into the one request more)
   - KIMP22: `"planted": 2, "found": 0`
3. Own describes, counted in round 1 (the tests are the same since): `registered` 4, `columns` 2, `main entry` 4, `birthdays` 2, `groups` 3, `changes` 6, `sizes` 4, `columns stay` 1, `hostile answers` 5. None failed, skipped or todo.
4. The three phases. Round 1, after the last change of src: typecheck and lint two at once, exit 0; `node tools/verify.mjs --only check`: `verify: pnpm check ok in 83.8 s`. Round 2, on the final file: `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 17.1 s`; the type check of the test file (`tsc --noEmit -p .tmp/google-ts-TIMPVGS08.json`): exit 0. Typecheck and check were not run again in round 2, as the coordinator asked: only names in the test file changed.

## Tried against the code in this attempt (round 1, throwaway test, deleted)

- 40,000 answers of two made-up people each, with members of wrong types, U+0000, broken surrogates, `__proto__` and unknown source types: 16,844 were read, 23,156 were `bad_answer`, none threw. No cell was anything but text or null, and no id was both a row and deleted. A first run of 60,000 answers, mostly of other shapes and with groups too, also held; how many of those were accepted was not recorded.
- A read of changes over three pages, with sizes lowered below the mark and in the middle and tokens with dots, a quote and a backslash: the sync token went with each page, the size of the first call was kept, the new mark was right.
- Callers: outside the tests a source is reached only through `intake/sources/run.ts`; nothing else in `packages`, `apps` or `tools` calls `getIntakeSource` or `intakeSources`.

The first attempt's inputs are kept as tests: ids missing, null, empty, U+0000 or a number; deleted people above 2^53, not numeric or 100,000 digits long; marks and cursors of other forms; tokens that are addresses; empty 204 and 304; 1,001 rows; 400, 410 and 429 with and without a token; 403, 404 and 204 on the account.

## The full run of the first attempt (24 December 2026), taken over from its report

Not repeated, and made before the changes above. `pnpm verify`, once: **exit 1** after 3640 s.

- Typecheck, lint and check: ok. `Test Files 1 failed | 2193 passed | 34 skipped (2228)`, `Tests 1 failed | 89510 passed | 63 skipped (89574)`.
- The one failure, outside the track: `packages/server/test/inbox/ai/kpi.test.ts`, `KINB9 (20 conversations)`: `KINB9 over its target: expected 8276.722464999999 to be less than or equal to 8000` (p95, 8.28 s against 8 s). Alone three times: exit 0 each time, `Tests 1 passed (1)`, load averages at the start 1.70, 1.35, 1.39.
- In that run: `google-connectors.test.ts` 55/55, `google-sheets-cells.test.ts` 183/183, `google-sheets.test.ts` 90/90, `connectors/call.test.ts` 35/35, `google-contacts.test.ts` 69/69, `registry.test.ts` 1/1.
- State right before it: `13:48:45 up 3:03`, load average `2.68, 3.29, 2.64`; 15,323 MB of memory available of 16,087, no swap; 58 GB of disk free; 14 databases; 954 tenants in `erp_test`; no vitest, turbo, tsc, pnpm, playwright or node process.
- `.tmp/google-verify-TIMPVGS08.json` was not written, since the run was not green. No limit was raised and no other test changed.
- Also in that attempt: all of `packages/server/test/intake/sources/` with `connectors/call.test.ts`, 20 files, 1321 tests passed. Not repeated: this attempt changed only files under `intake/sources`.

## Deviations

- A source of a person without a `type` is treated as `SOURCE_TYPE_UNSPECIFIED` (decisions line).
- A date in `events` that is not real (30 February) is left out of that entry; an event has no text column (decisions line).
- A member of the wrong shape in an answer is `bad_answer` rather than read as empty (decisions line).
- `autobuild/state.json` was modified before this attempt started; it was not touched.
- **A stray file outside the repository: `/x`, empty.** A mistyped shell line of mine made it in round 1 (a redirect with an unset variable) and hung until I ended that process. The permission system refused the removal, so it was left alone, and no builder should try again; removing it is for a person.
- Code search (rule 14): none. The step is our own source contract over our own connector.

## Skipped

No live check belongs to this step; nothing was checked against Google (the live check is Q40.252, a later step).
