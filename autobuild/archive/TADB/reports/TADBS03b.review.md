# Review of TADBS03b: Fixtures: creating, changing, places, phone

## Problems found

1. **`readTargets` had no fixture for three doubtful answers (medium, fixed).** The builder's report names them, but the brief of TADBS08
   does not tell its builder to read that report. Each could be read as proof that a campaign is limited when it is not, and that proof is
   what allows a campaign to be switched on. Added, all three as rules of this package:
   - `readTargets/answer-intent-not-in-force.json`: a `PeopleIn` row whose `Status` is not `Active` gives `other`.
   - `readTargets/error-row-of-unknown-kind.json`: a row whose `Type` is neither wanted nor excluded gives `unreadable`.
   - `readTargets/error-unknown-radius-unit.json`: a unit other than `Kilometers` and `Miles` gives `unreadable`.

   One line in `docs/DECISIONS.md` records the choice. The files are new, so `CORRECTIONS.md` needs no row. All have `confirmed: true`, so the
   list `Unconfirmed:` in the builder's report stays complete.

No existing fixture was changed.

## Left as it is (low)

- `addNegativeKeywords/answer-id-and-error.json` has `confirmed: true` with an outer `Code` of `null`. Its neighbours with that form have
  `confirmed: false`. Its note already says that the case is no shape of Microsoft's; the expected value is right.
- 100 keywords and 100 negative words, the most allowed, have no `build` fixture; 101 have a `throws`. TADBS07 should test 100.
- 1,000 ad groups in `setEndDay` have none either; the brief of TADBS07 asks for that test.
- Whether `{` in the name of a campaign or ad group is refused stays open for TADBS06, as the builder says.

## What was checked

- All 330 files, inputs, requests, answers and results, against the briefs of TADBS04, 06, 07 and 08, the research document and the contract.
- Against the copies of Microsoft's pages in `.tmp/ms/` (no page was fetched):
  - All of `createCampaign`, `setEndDay`, `setTargets` and `setIntent`: names and types of the fields, `Type` spellings, limits, the inclusive
    last day, 2 January 2050, whole radii as text, no bid for the intent.
  - For each other operation at least the members of the request or answer template, or the page of its object.
  - Every error code used: number, name and message. Long messages are shortened to their first sentence or sentences.
- Lengths at the limits: names of 128, 129, 256 and 257, addresses of 2,048 and 2,049 characters, pictures of 76,800 and 76,801 bytes.
- The number `+12025550142` stands in none of the files. `libphonenumber-js` takes `+12025550155` as a valid US number.
- Every fixture with `confirmed: false` stands in the builder's list.

## Commands, after the change

- `node autobuild/checks/tadb-checks.mjs fixtures <the fifteen operations>`, `changed`, `scope`: ok.
- `pnpm test packages/ads-wire-microsoft`: 4 files, 1116 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run again: the brief leaves it to the builder and TADBS14. Nothing under `src` was changed.

No frozen contract file was changed by the step or by this review. No file was copied from elsewhere.
