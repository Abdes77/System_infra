STATUS: DONE

# TAS10S02b · checkScreen: a screen checked for the person who asks

## Done when

1. `pnpm test packages/server/test/assistant/screens.test.ts`: `Test Files 1 passed (1)`, `Tests 162 passed (162)`, 110 of
   them in `describe('checkScreen')`:
   - **each rule**, with a case that passes and one that is refused: shape and limits, block, `v`, children and slots,
     settings, references, made ids, the size judged again;
   - **hidden equals unknown**: the type at all 6 type paths (roles `noRider`, `none`, `createOnly`), every field path of the
     table and every filter path (right side, in a list, under `not`, two hidden fields, a misused visible field before the
     hidden one). The same document with `newId()` in place of the hidden id gives deep-equal issues;
   - the create-only type; the computed field over a hidden one (`effort`); a field marked `unpublished`;
   - the flags of `FIELD_TYPES`: sum, average, column total, sort, grouping and period, each tried with every field of the
     world (all field types) against lists written by hand;
   - `v` 0, 2, `'1'`, missing, and a catalogue entry raised to 2;
   - every case of `settings-rules.json`, one test each;
   - an unknown member at every object of every block (also `__proto__` and `constructor`), a member named like a table path
     (`measure.fn`), a bad language key in every language map, `recordId.var`;
   - system fields in every place that takes one; `page.x` and `vars.x` refused;
   - one screen of all eight types accepted for `full`, and the same screen with hand-written expectations for the other
     five roles;
   - `checkScreen(result)` clean; the frozen input unchanged; garbage (`null`, a string, a list, a cycle, a `BigInt`, 100,000
     levels) gives issues and never a throw.
2. `pnpm test packages/server/test/ai`: `Test Files 14 passed (14)`, `Tests 359 passed (359)`.
3. `pnpm verify`: typecheck, lint, check and test ok; 1578 test files passed and 26 skipped, 62480 tests passed and 48
   skipped (none of the skipped are of this step). No code changed after this run.

Verify: exit 0 in 1902 s

Extra: I broke 16 rules of `screens.ts` one at a time and ran the test file. 15 are caught by the final tests; two of those
were first missed and got a test. One is not caught: giving `filterIssue` no hidden fields. It cannot be seen from outside,
because `conditionFields` has already refused every such field; the argument stays as the brief asks.

## Notes

- `screen-refs.ts`, `screen.ts`, `screens-support.ts` and the fixture files needed no repair and are unchanged.
- **For TAS10S03**: `withMadeIds(screen, blocks)` makes the ids and leaves out a slot that has no tab. The functions that say
  what a person may see (`readableType`, `visibleFieldType`, `fieldIssue`, `filterFault`, `referenceIssue`) and `leavesOf` are
  in the same file, not exported.
- **Not covered, by the brief's list of rules**: a calendar source whose `endFieldId` is a `date` while its start is a
  `dateTime` (or the other way round) is accepted. The calendar block then drops the end without a word
  (`visibleSources`). It shows nothing hidden, but the model is not told. The brief names five cross-checks to repeat and this
  is not one of them, so it was not added.

Rule 14: nothing had to be looked for: this is platform-specific permission code; no dependency, no copied file.

Reuse: `screenDraftSchema`, `screenSchema`, `SCREEN_BLOCKS`, `SCREEN_LIMITS` (`@erp/api-contract/screen`); `blockTypesOn`,
`settingsSchema` (`ai/builder-help.ts`); `SCREEN_REFS`; `conditionFields`, `ID_PATTERN`, `LANGUAGE_PATTERN` (`@erp/config`);
`filterIssue`, `parseExpr`, `FIELD_TYPES`, `SYSTEM_FIELDS` (`@erp/records`); `newId`.

Deviations:
- `checkScreenWith(ctx, input, blocks)` and `screenBlocks(features)` are exported beside `checkScreen`. The brief asks for a
  walk that takes the table and the catalogue entry as arguments; here the whole check does.
- A record type that `ctx.schema` does not hold is `not_available` too, one condition more than the brief's two.
- One place gets one issue, the first found.
- These and the other choices (paths inside slots, where `block`, `v` and `slots` issues point) are in `docs/DECISIONS.md`.

Skipped: none.

UI deferred: none; this step has no screen.
