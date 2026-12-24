# Review of TAS10S02a

One problem found and fixed.

## Found and fixed

1. **The calendar of `every-block.json` named an end field the block does not use** (minor; test data only). The source
   started in `starts_at` (`dateTime`) and ended in `due` (`date`). The calendar block drops an end of another type than the
   start without a word (`visibleSources` in `packages/blocks/src/blocks/calendar/query.ts`, `toEntry` in `model.ts`), so the
   path `sources[].endFieldId` was set but had no effect, and the screen TAS10S06 draws would never have shown an end.
   - The type `job` of the world has a new field `ends_at` (`dateTime`, `JOB.endsAt`), entered by hand in `SEEN` for every
     role that reads jobs. The calendar ends in it, and `recordTypes` of the file has it too.
   - New test in `describe('screen world')`: an entry of the calendar ends in a field of the type it starts in.

Files changed: `packages/server/test/assistant/screens-support.ts`, `packages/server/test/assistant/screens.test.ts`,
`packages/server/test/assistant/fixtures/screens/every-block.json`. No product code, no frozen contract file.

## For TAS10S02b

`checkScreen` as its brief stands accepts a calendar source whose `endFieldId` is of another type than its `startFieldId`
(both are in the table's `types`), and the block then ignores the end silently. That is the case for which the brief refuses a
`sum` over a field that cannot be summed ("nobody else would tell the model"). Correction: answer `field_type` at
`endFieldId` when the two types differ. It is a server-only refusal, so it does not belong into `settings-rules.json`: the
block's own schema accepts such settings.

## Checked, without a finding

- **The tables:** `SEEN`, `SEEN_VIEWS` and `READABLE` are literals, not computed, and agree with the rules of the six roles.
  The test compares `SEEN` with the policy and the configuration separately.
- **The world:** resolved with the functions the brief names; the policy goes through `effectivePolicy`, as in `accessFor`.
- **The stand-in store:** the same answers and order of checks as `getMany` in `store/get.ts`; every other function throws.
- **The fixtures:** every screen and case read. A temporary test (removed) gave the five filters of `every-block.json` to
  `filterIssue`: all are accepted. Sorts, groups, totals and measures use field types that allow them.
- **The cross-checks:** each of the five has a good and a bad case, and each bad case has exactly one issue in the block.
- **Types:** `tsc` over the new test files, before my change, showed only the two older errors the builder's report names.
- **Scope and licences:** no dependency, migration, copied file or change under `packages/*/src`.

## Run by me, after the change

- `pnpm test packages/server/test/assistant/screens.test.ts packages/blocks/test/screen-settings.test.ts`: 2 files, 104
  tests passed (53 and 51).
- `pnpm kpi:k1`: exit 0, 0 leaks in 2510 cases. `pnpm kpi:k2`: exit 0, 100 % (13003 of 13003).
- `pnpm verify`: 1578 test files passed and 26 skipped, 62371 tests passed and 48 skipped.

Verify: exit 0 in 1815 s
