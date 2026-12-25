# TIMPPS07a · review

The three profiles match the brief, the vendors' notes and `timpp-noted.json`; no column goes to a wrong field. Two small things changed. No frozen contract file changed.

## Found and changed

1. **Low: the second source of an address had no test.** The brief wants Google's address "from `Formatted`, else from its parts"; Outlook has the same with the whole `Business Address`, `Home Address` and `Other Address`. In every fixture the first source is there and filled, and `timpp-noted.ts` does not demand the parts, so a wrong or missing part would have passed. The profiles turned out right. Added to `tools/seed/crm-profiles.test.ts`: six cases `second source: …` (three exports, the first source missing or empty), which hold the columns read and their order.
2. **Low: README.** It said the second source is used when the file lacks the first. It is also used when the first is there with nothing in it. Corrected under `google-contacts` and `outlook-contacts`.

Files changed: `templates/crm/intake/README.md`, `tools/seed/crm-profiles.test.ts` (tests only added).

## Checked, no change needed

- Every group of the five tables against the list and the notes: aliases, field, reason, order of the joined parts, separators, option words, marks [M] and [Own] in the README.
- By changed headers in a one-off script: `J_ID`, `Province` and `Postal Code`, the short names of Jobber's import, Google's template spelling (`Email n – …`, `Organisation …`), `Telefon (arbete)`. Each was recognised and filled the right fields, with only the issues the fixtures plan.
- Required groups: each table needs a header or a pair that the other profiles' files do not have; `apart:` and `none:` agree.
- The two `complete:` tests can fail: they compare the folder, the exports and the README. The other change in that file only moves a path; no existing test was loosened.
- The box number between street and city differs from the order of the list. The fixtures leave its place open and `docs/DECISIONS.md` has the line: accepted.

## Known, not changed

- The builder's finding on the label of `notes` (`Description` where Jobber, Google and Outlook say `Note` or `Notes`) is fair. It needs `salesforce.json` and `zoho-crm.json`, frozen in this step. TIMPPS09a owns all profiles and can change them together.
- Several e-mail addresses or numbers in one cell (usual in Jobber, `:::` in Google) give an issue and no value: the plan format cannot divide them. The README says so.
- No real export file was available; the header names stay unproven.

## Checks run

- All checks of the step in `autobuild/plan.json`: exit 0 (309 tests, every label counted). The sixth does nothing before this file exists, so its three commands were run by hand: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- KIMP1a unchanged: recognised, rows and columns 100 %, wrong 0, for all seven systems.
- The full `pnpm verify` was **not** run after these changes: TIMPP-DETAILS A tells reviewers of this track not to. The builder's `Verify: exit 0` is for the state before them; the next full run covers them.
