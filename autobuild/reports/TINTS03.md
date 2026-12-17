STATUS: DONE

Attempt 2. The code from attempt 1 was complete; its `pnpm verify` had passed every test (892 files, 32512 tests) but ran 919 s against the 900 s limit, a slow-machine effect (TINTS02's run took 750 s; the new mapping test file takes about 22 ms). Nothing was changed in the code this attempt; verify was run again.

Done when:
- `pnpm verify` exits 0: `verify: ok in 903.1 s` (real 15m3s, rc 0; vitest duration 900 s, 892 files passed, 32512 tests passed). The wall time is dominated by the whole repository's test suite on a loaded 4-CPU machine, not by this step.
- `pnpm test packages/server/test/integrations/mapping.test.ts`: passes (29 tests). It covers each transform (phone with and without `+`, with a `country`, an invalid phone left out; money in 0, 2 and 3 digit currencies; date and dateTime in UTC; names split), empty values left out, first entry wins, text capped, every issue code, a hidden source refused exactly like an unknown one, and prefixed targets checked against the parent object.
- `pnpm check:no-eval`: `no-eval ok: 1935 files`. `pnpm check:licences`: `licences ok: 770 packages`.

What was built: `packages/server/src/integrations/mapping.ts` (`MappingEntry`, `parseMapping`, `mappingIssues`, `applyMapping`, `payloadHash` = `definitionHash` imported from `workflows/runs.ts`), the test file, `THIRD_PARTY.md` rows (mapping half, `splitName`, test case) and the five required `docs/DECISIONS.md` lines plus one line on the choices made (hidden source checked for nothing but hiddenness; money without a transform sent in major units; `unknown_object` issue; `required.<target>` path; transform fit table; `country` must be supported by libphonenumber-js).

Deviations: none beyond the DECISIONS line above (the brief left those details open).

Skipped: none. No UI built, so nothing for `autobuild/UI_DEFERRED.md`.

Searched/used (rule 14): installed `libphonenumber-js`, `@erp/records/formula` `currencyDigits`, `@erp/formula/eval` `fromMinor`, `workflows/runs.ts` `definitionHash`, `address-keys.ts` normalizers; ported from the owner's repository only `valueAt`, `asText`, `transformValue`, `applyFieldMapping`, `MAX_FIELD_LENGTH`, `splitName`.
