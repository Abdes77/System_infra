# TADRS01a: review

Verify: exit 0

(Run again over the reviewed code: 2,834 s; 2,487 test files passed, 34 skipped; 110,585 tests passed, 63 skipped.)

## Found and changed

1. **Medium, a test that proved less than it said.** `PS/shared-types.test.ts` joined the operations of the five wires with `&`. An intersection fits as soon as one member fits, so one wire whose operation no longer fits `AnyOperation` was hidden by the others. Shown with a planted wire operation without `build` and `parse`: `tsc` was silent with `&` and red with a union. The test now uses a union; the five wires fit it.
2. **Low, forms of `require` that the import rule missed.** `(require as ...)(...)`, `require!(...)` and `module['require'](...)` were not found, although the brief counts `require` as a value. `PS/imports.ts` now finds them; three planted cases added.
3. **Low, a suffix on a path.** `core/send.ts?again` and `managed/door.ts#again` were not recognised as the closed files. They are now; two planted cases added.

No frozen file, no contract file and none of the paths the builder could not change was touched.

## Corrections to `Fits:` of the builder's report (no code of this step changes)

The signatures were checked again with the three branches as they stand now; `tsc` finds no error. But "as it is" is true of the types only:

- **LinkedIn, names.** Its extras (`readState`, `setRun`, `setGroupTotal`, `deleteDraft`, `imageState`, `tieConversion`, `pageNames`) stand bare in `raising` and in what its speaker hears (`readState` also in `SAME_REQUEST`). `SpeakerKit.operations` and `RaisingList` want `linkedinAds.<name>`. With the bare names `raisingProblems` reports each one twice: as no operation, and as missing. The compiler cannot see this. The LinkedIn track renames them, or its kit does.
- **Meta, names.** At least `createAdOnInstagram` is heard bare; the kit wants `metaAds.<name>` and `metaInstagram.<name>`.
- **Meta, members the quoted signatures left out.** Its `Look` also has the optional `isVideo` and `clientPages`; `SpeakerLook` has neither, and without `clientPages` its manager operation about the Pages of customers throws. Its `say` also takes `retryAfterMs` and `field` with an error; `SayResult` has no place for them, so the frame cannot make Meta name a wait or a field. The brief settles these types, so nothing was added. If TADRS06b needs them, they can come as optional members.

## Limits that stay

The import rule reads one file at a time. It does not see a value passed on by another module, `require` under another name, `(0, require)(...)`, or `createRequire(...)(...)`. The first two are in the builder's report.

## Checked without a finding

- The interfaces against the brief, member by member; `raisingWord` and `raisingProblems`, also for names every object has.
- The import rule with about 35 texts beyond the tests; the allowed values of files directly in `P/`.
- `C quick PS/ packages/server/test/advertising/transport/importers.test.ts` (87 tests), `C types`, `C free`, `C scope TADRS01a`, `C verified TADRS01a`: ok.
- No secret, no copied file, nothing for `THIRD_PARTY.md`; the lines in `docs/DECISIONS.md` match the code.
