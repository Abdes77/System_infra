No changes needed.

# TADRS06a, review

No fault found, no file changed besides this report. So the run of the packages stands (`packaged TADRS06a`: "the review changed no code: the run of the build stands", ok).

## The two questions of the brief

- **Can the argument change what leaves? No.** `fakeAnswer` returns null before it looks at `at` when no fake is set, and a fake is only heard with `APP_ENV=test`. In `sendAsPage` the real way behind that line (`tokenRead(pageId)`, `exchange`, `cleaned`) is as before; `call` and `pageId` are not touched. The only other source changes are two types and the re-export of `ADS_APP_RATE`.
- **Can it show a token? No.** At that line no token has been read. `at` is built anew from the one field `asPage`, so nothing that stands beside it gets through. The id passed `isOwn` before (digits only, among the ids `owned` vouched for), and `sendForAccount` takes it out of the input once, before the first wait, so a callback cannot swap it after the check.

## Checked by reading

- All callers of `fakeAnswer`: `page.ts` passes the id, `connected.ts` (`sendThrough`, the way of `sendWire`, `sendDiscovery` and `sendManager`) takes the default null. That `connected.ts` is not edited meets the brief and leaves TADS nothing to join; `closedFor` is untouched.
- `at` is a new frozen object for each request. Fakes with two arguments still fit by type and at run time.
- `ADS_APP_RATE` is frozen. `importers.test.ts` still has `pacing.ts` outside the files others may import; `index.ts` was open before.
- Tests: each item of "Done when" has a case that compares whole values. The case over the samples also asks that requests passed, that alarms were noted and that Page ids occur, so it cannot pass empty. Only the three named expectations of existing tests changed (two in `fake.test.ts`, one in `managed.test.ts`); none was removed or loosened.
- The report's `Diff:` equals `git diff` of `packages/server/src`, character for character.
- No frozen contract file and no protected path changed; nothing copied from elsewhere, so no row in `THIRD_PARTY.md`.

One limit: I did not plant faults in the source to see the new cases go red; that they would is judged from their expectations.

## Commands

- `tadr-checks.mjs quick packages/server/test/advertising/transport packages/server/test/connectors`: 48 files, 2,406 tests passed; typecheck, lint and check exit 0.
- `scope TADRS06a`, `free`, `report TADRS06a 'Rule 14:' 'Provides:' 'Diff:'`, `packaged TADRS06a`: ok.
- Whole `pnpm verify`: not run. `TADR-common.md`, section 3, puts the run of the packages in its place for this step; its record is exit 0 (2,015 files, 52,338 tests passed), from the build, not repeated by me.
