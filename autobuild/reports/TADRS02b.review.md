# Review of TADRS02b

Three problems found and repaired in the working tree. No frozen contract file, brief, spec, fixture or wire was changed.

## Found and changed

1. **Medium: the test hid four fixtures that do not hold.** A Google query passed with any further field, at any file, so the report could say "Not held: none". Measured over the 117 build files with a query: 89 are the same text, 24 differ only in order, and 4 lack a field the wire reads (`ad_group_criterion.negative`): `getObject/build-keyword.json`, `listObjects/build-keyword.json`, `listObjects/build-keyword-next.json`, `listObjects/build-keyword-one-ad_group.json`. The brief wants such files named with their reason, at most five. `PS/fixtures.test.ts`: only the order of fields and conditions is free now; the four stand in `ONE_FIELD_MORE` with field and reason, count towards the five, and are still compared in everything else. Tried: with one entry taken out, the test is red at that file.
2. **Low: the comments of `RecordedFixture` were wrong for 12 fixtures.** `kind` comes from the file's name, not from what is read. Three `answer.json` hold an error (Google `manager.closeAccount`, `setAccountCap`; Microsoft `findTargets`), and nine `error-*` files hold a value (Microsoft `sendResults` 5; Meta `sendResults` 2, `getLead/error-absent`, `getObject/error-absent`, both with the value null). The comments of `kind`, `value` and `error` say it now, and a test holds it. **For TADRS02c and 02d: tell a refusal by `error !== null`, never by `kind`.**
3. **Low: a long whole number was rounded without a word.** An id written as a bare number in a fixture would have been read as another id; the loaders of Meta and TikTok refuse that, the shared reader did not. It is refused now with the file's name and the number, with a test. No file of today has one.

`docs/DECISIONS.md`: two lines for 1 and 3.

## Correction to the build report

`Not held:` is four, the files of point 1 (each by one further field), not "none". The build report itself is unchanged.

## Checked, nothing found

- The reader against each package's own loader, for every fixture of Google, Microsoft, TikTok and LinkedIn: context, input, status, headers, response bytes, request and body are the same (6,882 comparisons, no difference). Meta exports no loader; there the wire itself is the proof.
- The counts of the build report for all five platforms are right.
- The reader imports no code of a wire; folders in neither list, table entries without a folder, unknown members and markers throw with the name.
- Security: test code that reads files of the repository; no secret, no tenant data. Nothing copied, so no row in `THIRD_PARTY.md`.

## Commands

- `node autobuild/steps/tadr-checks.mjs quick PS/`: ok; 7 files, 567 tests passed; typecheck, lint, check exit 0. Each wire under 0.5 s.
- `types`, `free`, `scope TADRS02b`: ok.
- The full verify was started over the reviewed code (`start TADRS02b`) just before this report was written and had not ended then; its result is not known here. `node autobuild/steps/tadr-checks.mjs wait TADRS02b` shows it.
