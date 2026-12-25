# TADGS16b · review

One fault of medium weight and two small gaps, all in the new HOWTO section, all repaired with added lines in `docs/HOWTO.md`.
No behaviour changed, so no test was added.

## Found and changed

| # | Problem | How serious | Change |
| --- | --- | --- | --- |
| 1 | "Raise the Google Ads API version" could not be followed: `test/extract-fields.mjs` accepts only the document `googleads:v26` and starts from types named `GoogleAdsGoogleadsV26…`, so step 2 stops with an error for any new version | medium | step 2 says to change both in the script first |
| 2 | Step 4 did not say that `test/conformance.test.ts` also expects the end day (`apiVersionSunset`) | low | one line in step 4 |
| 3 | Step 6 asked for a new day per note, but `src/notes.ts` holds one day for all notes (in `open`), and the conformance test wants a note's day among the days of its fixtures | low | two sentences in step 6 |

## Checked

- The added lines of the five shared documents and of section 8 of the research document against `src/index.ts`, `notes.ts`,
  `request.ts`, `operation.ts`, `errors.ts`, `ids.ts`, `account-of.ts`, the gate (`packages/egress`: body limit of 262,144
  bytes, no `maxRequestBytes`), and the reports TADGS10 review, TADGS15a to TADGS16a: names, limits, codes, counts
  (25 + 3 + 4 + notification = 33), readings. No sentence found that promises a cap in force, a result counted or an account
  closed.
- The points of section 7 of the research document against TADG-1: each is covered.
- `git diff --numstat` against the step's base: no removed line in the five shared documents or the research document.
- No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands

- `pnpm test packages/ads-wire-google`: 35 files, 3,020 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/checks/findings.mjs --report`: exit 0.
- The full `pnpm verify` was not run, as the brief says.
