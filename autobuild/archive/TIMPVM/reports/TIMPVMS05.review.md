# Review of TIMPVMS05

No fault was found in the source, and no product code was changed. Six rules of the brief had no test that would fail without them; each has one now, all in `packages/server/test/intake/sources/microsoft-contacts.test.ts`.

## Found and changed (tests only)

How they were found: a rule was taken out of `microsoft_contacts.ts` and the step's test was run. For points 1 to 3 the whole file stayed green; points 4 and 5 were only tried without the kit cases, which may cover them.

1. **Medium: "an id twice on one page keeps the last" was not proven.** The test repeated the same row and counted rows, so keeping the first passed too. It now also sends two rows of one id with different names and expects the later one.
2. **Medium: which refusals of a call with a token are `cursor_expired`.** Nothing failed when 403 or 408 was turned into `cursor_expired`. New table: 400, 404 and 410 are `cursor_expired`; 403 `not_allowed`, 408 `refused`, 429 `rate_limited`.
3. **Low: a folder of `up` that answers 400 or 403** is passed over; only 404 was tested. New test for both.
4. **Low: more than 1,000 rows in an answer** is `bad_answer`. New test for people, folders and groups. (Tried without the kit cases.)
5. **Medium: a token of the list of groups that comes back.** The runner does not see it, since the pages of the groups stand between two pages of the list, so without the source's own check the read would go round until a limit of the runner. New test. (Tried without the kit cases.)

Point 2 holds two of the six rules (403 and 408).
With each of these rules taken out again, its new test fails. Afterwards the source was put back and compared byte for byte with the committed file.

No frozen contract file changed. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Checked by reading

- The source against each paragraph of the brief: pace, account, objects, fields, the first page with and without `home`, the walk, `up`, `folder_gone`, the notices and where they stand, empty answers, the early row, the tokens, the refusals, the groups.
- At most two calls a page, one after the other; no state in the module; no text of Microsoft in a code or a notice; ids and tokens reach a request only through the patterns of the place and of the connector.
- `isId` exported from the parts file: no change of behaviour. `registry.test.ts` is `1 0`. The four lines in docs/DECISIONS.md fit the code.
- The deviations in the builder's report are sound.

## For TIMPVMS06

- A 408 of Microsoft is `refused` for a source, not `unavailable`: `callConnector` does not count it as passing. The source keeps the code, as the brief says. Whether a 408 should be tried again is a question for the shared connector code, not for this track.
- `settle` runs before an id twice on a page is reduced to its last row. When it starts to look people up, a row and a removal of the same id on one page both reach it.
- `objects` does not count the rows of its one call of `import_groups`, since it looks at none of them.

## Run, with the changes in place

- `pnpm exec vitest run packages/server/test/intake/sources/microsoft-contacts.test.ts`: 105 passed, 0 failed (95 before)
- `pnpm exec tsc --noEmit -p .tmp/ms-ts-TIMPVMS05.json`: exit 0
- `node tools/verify.mjs --only typecheck` and `--only lint`, side by side: exit 0
- `node tools/verify.mjs --only check`: exit 0, `pnpm check ok in 100.1 s`
- Not run: all tests of the two folders (only this test file changed; the gate runs them) and the full `pnpm verify`, as the step's gate note says.
