# TADGS09 · review

No changes needed.

## What was checked

- **Half a group.** `createAssetGroup` sends one `googleAds:mutate` without `partialFailure`. All links stand in one unbroken run after the texts and the group, as the
  fixtures and section 6 want. An image without a place, or a lead form or phone, is refused, never left out silently.
- **Unknown answer never a success.** `parse` gives success only when every operation sent has a `resourceName` and the asset group's name is one of this account with
  a real number. An empty, short, foreign or unreadable answer, and a 5xx, give outcome `unknown`. For the links, "there already" counts only on a link operation; for the
  form alone only when it is the sole kind of error and the status is certain. `not_applied` needs a certain error for every operation.
- **Order, types, numbers.** Read `build`, `build-same-text`, `build-paused` and the answers and errors of both folders against the code: temporary ids, order, `path1` and
  `path2`, status, `partialFailure` only with two or more operations.
- **Google's page "Asset requirements"**, opened once for this review: 3 to 15 headlines, 1 to 5 long headlines, 2 to 5 descriptions, 1 to 20 images of 1.91:1 and of 1:1,
  at most 20 of 4:5, 1 business name, 1 to 5 logos. The code has the same. Business name and logo belong on the asset group only with brand guidelines off;
  `src/create/settings.ts` sends `brandGuidelinesEnabled: false`. The short description of 60 was compared with the research document only, not with a page.
- **Input checks.** Kind, letter, same campaign, `dailyMinor`, markers, address, image numbers and ratio throw `TypeError` without a value of the input.
- **Scope.** No fixture, test tool, `wire.ts`, `ad.ts` or `ad-group.ts` changed. `links.ts` got one function. The operations are not exported yet; TADGS15a does that.
- **Tests.** Each number has a case inside and outside; the same text gives one asset with two links; `createAdGroup` and `createAd` still refuse `performance_max`. The
  tests compare whole answers and requests; none skips or mocks what it proves.
- **Deviations.** Those in the builder's report follow from the earlier reviews or are in `docs/DECISIONS.md`. Counting a repeated text or image once is sound: Google refuses
  the second link, and the whole request with it.

## Known and left

- Small: the two Demand Gen refusals and the message of `ad_not_complete` stand in `ad.ts` and again in the new files. `ad.ts` is not in "Owns", so this was not joined.
- The shapes with `confirmed: false` (partial failure JSON, code of a second link, national phone number) stay open until the live check, as the builder's report says.

## Commands

- `pnpm test packages/ads-wire-google`: 22 files, 2000 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Full `pnpm verify` not run, as the brief tells the reviewer. The builder's log `.tmp/TADGS09.log` ends with `exit 0 in 1654 s`.

Frozen contract files changed by the step: none.
